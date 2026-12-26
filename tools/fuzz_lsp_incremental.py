#!/usr/bin/env python3
"""Layer 4: Incremental LSP <-> Cold-Check Equivalence Fuzzer.

Spawns `bs lsp` once per episode on a temporary 5-6 file workspace spanning:
  - `base.js`    (class Base, @abstract AbstractBase, @param/@returns/@throws, @typedef)
  - `a.js`       (optional cycle edge to b.js + JSDoc {import("./base.js").Base} edge)
  - `b.js`       (optional cycle edge to a.js)
  - `diamond.js` (diamond importer over a.js and b.js)
  - `entry.js`   (consumer calling across a.js, b.js, diamond.js, base.js)
  - `page.html`  (sequential classic <script> + <script type="module"> importing ./base.js)

Executes randomized edit sequences covering all 6 mutation operators from
docs/SOUNDNESS_VERIFICATION_PLAN.md §3.4:
  1. textDocument/didOpen
  2. textDocument/didChange (body-only early-cutoff edits; full & incremental UTF-16 ranges)
  3. textDocument/didChange (signature/JSDoc/throw-changing edits)
  4. textDocument/didChange (adding/removing import edges to form or break a.js <-> b.js cycle)
  5. Creating previously-missing ./extra.js on disk + didOpen/didChange (has_unresolved_imports recovery)
  6. textDocument/didClose after unsaved overlay edits (revert-to-disk recheck)

Every N steps and at episode end, compares `textDocument/publishDiagnostics`
against a cold `bs check --format=json <oracle_dir>` over the effective workspace state.
"""

from __future__ import annotations

import argparse
import collections
import dataclasses
import json
import os
import random
import subprocess
import sys
import tempfile
import urllib.parse
from typing import Any, Dict, List, Optional, Tuple


# ---------------------------------------------------------------------------
# URI & UTF-16 position helpers
# ---------------------------------------------------------------------------

def path_to_uri(path: str) -> str:
    norm = os.path.abspath(path).replace("\\", "/")
    return "file://" + urllib.parse.quote(norm, safe="/:@!$&'()*+,;=-._~")


def uri_to_path(uri: str) -> str:
    parsed = urllib.parse.urlparse(uri)
    if parsed.scheme != "file":
        return uri
    return os.path.abspath(urllib.parse.unquote(parsed.path))


def byte_offset_to_utf16_pos(text: str, byte_offset: int) -> Tuple[int, int]:
    """Convert a UTF-8 byte offset in `text` to 0-based (line, utf16_col)."""
    raw = text.encode("utf-8")
    clamped = max(0, min(byte_offset, len(raw)))
    prefix = raw[:clamped].decode("utf-8", errors="ignore")
    line = prefix.count("\n")
    last_nl = prefix.rfind("\n")
    line_text = prefix if last_nl == -1 else prefix[last_nl + 1:]
    utf16_col = len(line_text.encode("utf-16-le")) // 2
    return (line, utf16_col)


def char_range_to_lsp_range(text: str, start_idx: int, end_idx: int) -> Dict[str, Dict[str, int]]:
    s_bytes = len(text[:start_idx].encode("utf-8"))
    e_bytes = len(text[:end_idx].encode("utf-8"))
    sl, sc = byte_offset_to_utf16_pos(text, s_bytes)
    el, ec = byte_offset_to_utf16_pos(text, e_bytes)
    return {
        "start": {"line": sl, "character": sc},
        "end": {"line": el, "character": ec},
    }


def make_incremental_change(old_text: str, new_text: str) -> Dict[str, Any]:
    """Compute a minimal single-range UTF-16 incremental TextDocumentContentChangeEvent."""
    if old_text == new_text:
        return {"text": new_text}
    min_len = min(len(old_text), len(new_text))
    prefix = 0
    while prefix < min_len and old_text[prefix] == new_text[prefix]:
        prefix += 1
    old_suffix = len(old_text)
    new_suffix = len(new_text)
    while old_suffix > prefix and new_suffix > prefix and old_text[old_suffix - 1] == new_text[new_suffix - 1]:
        old_suffix -= 1
        new_suffix -= 1
    return {
        "range": char_range_to_lsp_range(old_text, prefix, old_suffix),
        "text": new_text[prefix:new_suffix],
    }


# ---------------------------------------------------------------------------
# Stdio JSON-RPC 2.0 LSP Client
# ---------------------------------------------------------------------------

class LspProtocolError(RuntimeError):
    pass


class LspClient:
    def __init__(self, bs_bin: str, root_dir: str) -> None:
        self.bs_bin = bs_bin
        self.root_dir = os.path.abspath(root_dir)
        self.proc = subprocess.Popen(
            [bs_bin, "lsp"],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            bufsize=0,
        )
        self._buf = bytearray()
        self._next_id = 1
        self.published: Dict[str, List[Dict[str, Any]]] = {}
        self.versions: Dict[str, int] = {}
        self.open_files: Dict[str, str] = {}
        self.stderr_chunks: List[str] = []

    def _send(self, payload: Dict[str, Any]) -> None:
        assert self.proc.stdin is not None
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        header = f"Content-Length: {len(body)}\r\n\r\n".encode("ascii")
        try:
            self.proc.stdin.write(header + body)
            self.proc.stdin.flush()
        except BrokenPipeError as exc:
            raise LspProtocolError(f"bs lsp closed stdin unexpectedly: {exc}") from exc

    def _read_exact_frame(self) -> Dict[str, Any]:
        assert self.proc.stdout is not None
        while True:
            sep = self._buf.find(b"\r\n\r\n")
            if sep != -1:
                header_bytes = bytes(self._buf[:sep])
                content_length: Optional[int] = None
                for line in header_bytes.decode("ascii", errors="replace").split("\r\n"):
                    if line.lower().startswith("content-length:"):
                        content_length = int(line.split(":", 1)[1].strip())
                        break
                if content_length is None:
                    raise LspProtocolError(f"Missing Content-Length header: {header_bytes!r}")
                frame_end = sep + 4 + content_length
                if len(self._buf) >= frame_end:
                    body = bytes(self._buf[sep + 4:frame_end])
                    del self._buf[:frame_end]
                    return json.loads(body.decode("utf-8"))
            chunk = os.read(self.proc.stdout.fileno(), 65536)
            if not chunk:
                rc = self.proc.poll()
                stderr_out = self._drain_stderr()
                raise LspProtocolError(
                    f"Unexpected EOF from bs lsp (returncode={rc}, stderr={stderr_out!r})"
                )
            self._buf.extend(chunk)

    def _drain_stderr(self) -> str:
        if self.proc.stderr is None:
            return ""
        try:
            data = self.proc.stderr.read()
            if data:
                return data.decode("utf-8", errors="replace")
        except Exception:
            pass
        return ""

    def _record_notification(self, msg: Dict[str, Any]) -> None:
        if msg.get("method") == "textDocument/publishDiagnostics":
            params = msg.get("params") or {}
            uri = params.get("uri", "")
            path = uri_to_path(uri)
            self.published[path] = list(params.get("diagnostics") or [])

    def request(self, method: str, params: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        req_id = self._next_id
        self._next_id += 1
        msg: Dict[str, Any] = {"jsonrpc": "2.0", "id": req_id, "method": method}
        if params is not None:
            msg["params"] = params
        self._send(msg)
        while True:
            resp = self._read_exact_frame()
            if "id" in resp and resp["id"] == req_id:
                if "error" in resp:
                    raise LspProtocolError(f"LSP error for {method}: {resp['error']}")
                return resp
            if "method" in resp and "id" not in resp:
                self._record_notification(resp)

    def initialize(self) -> Dict[str, Any]:
        return self.request("initialize", {"rootUri": path_to_uri(self.root_dir)})

    def did_open(self, path: str, text: str) -> None:
        abs_path = os.path.abspath(path)
        self.versions[abs_path] = 1
        self.open_files[abs_path] = text
        lang = "html" if abs_path.endswith(".html") else "javascript"
        self._send({
            "jsonrpc": "2.0",
            "method": "textDocument/didOpen",
            "params": {
                "textDocument": {
                    "uri": path_to_uri(abs_path),
                    "languageId": lang,
                    "version": 1,
                    "text": text,
                }
            },
        })

    def did_change(self, path: str, new_text: str, incremental: bool = False) -> None:
        abs_path = os.path.abspath(path)
        old_text = self.open_files[abs_path]
        ver = self.versions.get(abs_path, 1) + 1
        self.versions[abs_path] = ver
        self.open_files[abs_path] = new_text
        if incremental:
            change = make_incremental_change(old_text, new_text)
        else:
            change = {"text": new_text}
        self._send({
            "jsonrpc": "2.0",
            "method": "textDocument/didChange",
            "params": {
                "textDocument": {
                    "uri": path_to_uri(abs_path),
                    "version": ver,
                },
                "contentChanges": [change],
            },
        })

    def did_close(self, path: str) -> None:
        abs_path = os.path.abspath(path)
        self.open_files.pop(abs_path, None)
        self._send({
            "jsonrpc": "2.0",
            "method": "textDocument/didClose",
            "params": {
                "textDocument": {
                    "uri": path_to_uri(abs_path),
                }
            },
        })

    def sync(self) -> None:
        """Send a synchronous hover request to flush all preceding notifications."""
        target_path = next(iter(self.open_files.keys()), os.path.join(self.root_dir, "__sync__.js"))
        self.request("textDocument/hover", {
            "textDocument": {"uri": path_to_uri(target_path)},
            "position": {"line": 0, "character": 0},
        })

    def sanity_probe(self, path: str) -> None:
        """Run lightweight hover + definition sanity checks on an open file."""
        abs_path = os.path.abspath(path)
        text = self.open_files.get(abs_path, "")
        lines = text.splitlines()
        line_idx = min(1, max(0, len(lines) - 1))
        col_idx = min(8, len(lines[line_idx])) if lines else 0
        uri = path_to_uri(abs_path)
        h = self.request("textDocument/hover", {
            "textDocument": {"uri": uri},
            "position": {"line": line_idx, "character": col_idx},
        })
        if "result" not in h:
            raise LspProtocolError(f"hover missing result: {h}")
        d = self.request("textDocument/definition", {
            "textDocument": {"uri": uri},
            "position": {"line": line_idx, "character": col_idx},
        })
        if "result" not in d:
            raise LspProtocolError(f"definition missing result: {d}")

    def shutdown_and_exit(self) -> Tuple[int, str]:
        self.request("shutdown")
        self._send({"jsonrpc": "2.0", "method": "exit"})
        if self.proc.stdin is not None:
            try:
                self.proc.stdin.close()
            except OSError:
                pass
        rc = self.proc.wait(timeout=10)
        stderr_out = self._drain_stderr()
        return (rc, stderr_out)

    def force_kill(self) -> None:
        if self.proc.poll() is None:
            self.proc.kill()
            self.proc.wait(timeout=5)


# ---------------------------------------------------------------------------
# Parametric Workspace Model (6 files + optional extra.js)
# ---------------------------------------------------------------------------

@dataclasses.dataclass
class FileParams:
    # base.js
    base_value_expr: str = "42"
    base_body_noise: int = 0
    base_readonly: bool = False
    base_private_helper: bool = False
    base_abstract_cls: bool = False
    base_throws: bool = False
    base_jsdoc_strict_param: bool = False

    # a.js
    a_import_b: bool = False
    a_import_extra: bool = False
    a_return_mode: str = "fn"       # "fn" | "num" | "null"
    a_body_noise: int = 0
    a_throws: bool = False
    a_jsdoc_returns_str: bool = False

    # b.js
    b_import_a: bool = False
    b_import_extra: bool = False
    b_return_mode: str = "num"      # "num" | "null" | "fn"
    b_body_noise: int = 0
    b_throws: bool = False

    # diamond.js
    d_body_noise: int = 0
    d_throws: bool = False

    # entry.js
    entry_call_a_result: bool = True
    entry_pass_str_to_base: bool = False
    entry_mutate_readonly: bool = False
    entry_new_abstract: bool = False
    entry_body_noise: int = 0

    # page.html
    html_body_noise: int = 0
    html_bad_call: bool = False
    html_use_base_val: bool = True

    # extra.js (created lazily on disk)
    extra_exists: bool = False
    extra_throws: bool = False
    extra_body_noise: int = 0


def render_base_js(p: FileParams) -> str:
    ro = "  /** @readonly */\n" if p.base_readonly else ""
    priv = "  /** @private */\n" if p.base_private_helper else ""
    abs_tag = "/** @abstract */\n" if p.base_abstract_cls else ""
    throw_stmt = '  if (x === 0) throw new RangeError("boom");\n' if p.base_throws else ""
    param_doc = "/** @param {number} x @returns {number} */\n" if p.base_jsdoc_strict_param else "/** @param {any} x */\n"
    return (
        "/**\n"
        " * @typedef {{ id: number, label: string }} BaseInfo\n"
        " */\n"
        "export class Base {\n"
        f"{ro}"
        "  value = 1;\n"
        f"{priv}"
        "  secret() {\n"
        f"    return {p.base_body_noise};\n"
        "  }\n"
        "}\n"
        f"{abs_tag}"
        "export class AbstractBase {\n"
        "  run() { return 1; }\n"
        "}\n"
        f"{param_doc}"
        "export function baseFn(x) {\n"
        f"  const _noise = {p.base_body_noise};\n"
        f"{throw_stmt}"
        f"  return {p.base_value_expr} + _noise - _noise;\n"
        "}\n"
        "export function getBaseHandler() {\n"
        f"  const _k = {p.base_body_noise};\n"
        f"  return { '() => _k + 42' if p.base_value_expr == '42' else 'null' };\n"
        "}\n"
    )


def render_a_js(p: FileParams) -> str:
    imp_b = 'import { helperB } from "./b.js";\n' if p.a_import_b else ""
    imp_extra = 'import { helper as extraHelperA } from "./extra.js";\n' if p.a_import_extra else ""
    ret_expr = {
        "fn": "() => 42",
        "num": "42",
        "null": "null",
    }[p.a_return_mode]
    throw_stmt = '  if (x === 0) throw new RangeError("boomA");\n' if p.a_throws else ""
    ret_doc = " * @returns {string}\n" if p.a_jsdoc_returns_str else ""
    call_b = "helperB(x)" if p.a_import_b else "x"
    call_extra = "extraHelperA(x)" if p.a_import_extra else "0"
    return (
        'import { Base, baseFn } from "./base.js";\n'
        f"{imp_b}"
        f"{imp_extra}"
        "/**\n"
        ' * @param {import("./base.js").Base} inst\n'
        f"{ret_doc}"
        " */\n"
        "export function useBaseA(inst) {\n"
        f"  const _n = {p.a_body_noise};\n"
        "  return inst.value + _n - _n;\n"
        "}\n"
        "export function getHandlerA() {\n"
        f"  const _n = {p.a_body_noise};\n"
        f"  return {ret_expr};\n"
        "}\n"
        "export function computeA(x) {\n"
        f"{throw_stmt}"
        f"  return baseFn(x) + {call_b} + {call_extra};\n"
        "}\n"
    )


def render_b_js(p: FileParams) -> str:
    imp_a = 'import { getHandlerA } from "./a.js";\n' if p.b_import_a else ""
    imp_extra = 'import { helper as extraHelperB } from "./extra.js";\n' if p.b_import_extra else ""
    throw_stmt = '  if (x === 0) throw new RangeError("boomB");\n' if p.b_throws else ""
    ret_expr = {
        "num": "x + 1",
        "null": "null",
        "fn": "() => x + 1",
    }[p.b_return_mode]
    call_a = "const _ha = getHandlerA();\n" if p.b_import_a else ""
    call_extra = "  const _ex = extraHelperB(x);\n" if p.b_import_extra else ""
    return (
        'import { Base, baseFn } from "./base.js";\n'
        f"{imp_a}"
        f"{imp_extra}"
        "export function helperB(x) {\n"
        f"  const _n = {p.b_body_noise};\n"
        f"{throw_stmt}"
        f"{call_a}"
        f"{call_extra}"
        f"  return {ret_expr};\n"
        "}\n"
        "export function useBaseB(inst) {\n"
        f"  const _n = {p.b_body_noise};\n"
        "  return baseFn(inst.value) + _n - _n;\n"
        "}\n"
    )


def render_diamond_js(p: FileParams) -> str:
    throw_stmt = '  if (n === 0) throw new RangeError("boomD");\n' if p.d_throws else ""
    return (
        'import { useBaseA, getHandlerA, computeA } from "./a.js";\n'
        'import { useBaseB, helperB } from "./b.js";\n'
        'import { Base } from "./base.js";\n'
        "export function runDiamond(n) {\n"
        f"  const _noise = {p.d_body_noise};\n"
        f"{throw_stmt}"
        "  const inst = new Base();\n"
        "  const aVal = useBaseA(inst);\n"
        "  const bVal = useBaseB(inst);\n"
        "  const cVal = computeA(n);\n"
        "  const hVal = helperB(n);\n"
        "  return aVal + bVal + cVal + (hVal || 0) + _noise - _noise;\n"
        "}\n"
        "export function forwardHandler() {\n"
        "  return getHandlerA();\n"
        "}\n"
    )


def render_entry_js(p: FileParams) -> str:
    call_h = "const fn = forwardHandler();\nconst called = fn();\n" if p.entry_call_a_result else "const fn = forwardHandler();\n"
    arg_base = '"bad"' if p.entry_pass_str_to_base else "5"
    mut_ro = "inst.value = 99;\n" if p.entry_mutate_readonly else ""
    new_abs = "const ab = new AbstractBase();\n" if p.entry_new_abstract else ""
    return (
        'import { Base, AbstractBase, baseFn } from "./base.js";\n'
        'import { runDiamond, forwardHandler } from "./diamond.js";\n'
        f"const _noise = {p.entry_body_noise};\n"
        "const inst = new Base();\n"
        f"{mut_ro}"
        f"{new_abs}"
        f"const bv = baseFn({arg_base});\n"
        "const dv = runDiamond(2);\n"
        f"{call_h}"
    )


def render_page_html(p: FileParams) -> str:
    bad_call = "  const _bad = baseFn(0);\n" if p.html_bad_call else ""
    use_val = "  const _bv = baseFn(3);\n" if p.html_use_base_val else ""
    return (
        "<!doctype html>\n"
        "<html>\n"
        "<head><title>LSP Equivalence Page</title></head>\n"
        "<body>\n"
        "<script>\n"
        f"  const PAGE_NOISE = {p.html_body_noise};\n"
        "  function pageLocal(x) { return x + PAGE_NOISE; }\n"
        "</script>\n"
        '<script type="module">\n'
        '  import { baseFn } from "./base.js";\n'
        f"{use_val}"
        f"{bad_call}"
        f"  const _h = {p.html_body_noise};\n"
        "</script>\n"
        "</body>\n"
        "</html>\n"
    )


def render_extra_js(p: FileParams) -> str:
    throw_stmt = '  if (x === 0) throw new RangeError("extraBoom");\n' if p.extra_throws else ""
    return (
        "export function helper(x) {\n"
        f"  const _n = {p.extra_body_noise};\n"
        f"{throw_stmt}"
        "  return x + _n - _n + 1;\n"
        "}\n"
    )


def render_file(name: str, p: FileParams) -> str:
    if name == "base.js":
        return render_base_js(p)
    if name == "a.js":
        return render_a_js(p)
    if name == "b.js":
        return render_b_js(p)
    if name == "diamond.js":
        return render_diamond_js(p)
    if name == "entry.js":
        return render_entry_js(p)
    if name == "page.html":
        return render_page_html(p)
    if name == "extra.js":
        return render_extra_js(p)
    raise ValueError(f"Unknown file: {name}")


CORE_FILES = ["base.js", "a.js", "b.js", "diamond.js", "entry.js", "page.html"]


# ---------------------------------------------------------------------------
# Diagnostic Normalization & Cold Oracle
# ---------------------------------------------------------------------------

DiagKey = Tuple[int, int, int, int, int, str]


def normalize_lsp_diags(diags: List[Dict[str, Any]]) -> collections.Counter:
    counter: collections.Counter = collections.Counter()
    for d in diags:
        rng = d.get("range") or {}
        st = rng.get("start") or {}
        en = rng.get("end") or {}
        key: DiagKey = (
            int(d.get("severity", 1)),
            int(st.get("line", 0)),
            int(st.get("character", 0)),
            int(en.get("line", 0)),
            int(en.get("character", 0)),
            str(d.get("message", "")),
        )
        counter[key] += 1
    return counter


def normalize_oracle_diags(
    raw_items: List[Dict[str, Any]],
    oracle_dir: str,
    file_texts: Dict[str, str],
) -> Dict[str, collections.Counter]:
    by_rel: Dict[str, collections.Counter] = collections.defaultdict(collections.Counter)
    oracle_abs = os.path.abspath(oracle_dir)
    for item in raw_items:
        f_path = os.path.abspath(str(item.get("file", "")))
        try:
            rel = os.path.relpath(f_path, oracle_abs)
        except ValueError:
            rel = os.path.basename(f_path)
        text = file_texts.get(rel, "")
        span = item.get("span") or {}
        s_off = int(span.get("start", 0))
        e_off = int(span.get("end", s_off))
        if text:
            sl, sc = byte_offset_to_utf16_pos(text, s_off)
            el, ec = byte_offset_to_utf16_pos(text, e_off)
        else:
            sl = max(0, int(item.get("line", 1)) - 1)
            sc = max(0, int(item.get("column", 1)) - 1)
            el, ec = sl, sc
        sev_str = str(item.get("severity", "error")).lower()
        sev = 1 if sev_str == "error" else 2
        key: DiagKey = (sev, sl, sc, el, ec, str(item.get("message", "")))
        by_rel[rel][key] += 1
    return by_rel


def run_cold_oracle(
    bs_bin: str,
    effective_files: Dict[str, str],
) -> Dict[str, collections.Counter]:
    with tempfile.TemporaryDirectory(prefix="bs_lsp_oracle_") as oracle_dir:
        for rel, content in effective_files.items():
            full = os.path.join(oracle_dir, rel)
            os.makedirs(os.path.dirname(full), exist_ok=True)
            with open(full, "w", encoding="utf-8") as f:
                f.write(content)
        proc = subprocess.run(
            [bs_bin, "check", "--format=json", oracle_dir],
            capture_output=True,
            text=True,
            timeout=30,
        )
        if proc.returncode not in (0, 1):
            raise RuntimeError(
                f"Cold oracle failed (rc={proc.returncode}): stdout={proc.stdout!r}, stderr={proc.stderr!r}"
            )
        raw_out = proc.stdout.strip()
        items = json.loads(raw_out) if raw_out else []
        return normalize_oracle_diags(items, oracle_dir, effective_files)


# ---------------------------------------------------------------------------
# Episode Runner
# ---------------------------------------------------------------------------

@dataclasses.dataclass
class Divergence:
    episode: int
    seed: int
    step: int
    rel_file: str
    kind: str  # "mismatch" | "stale_closed" | "protocol_error" | "exit_error"
    lsp_only: List[DiagKey]
    oracle_only: List[DiagKey]
    trace: List[str]
    detail: str = ""


def format_diag_key(k: DiagKey) -> str:
    sev, sl, sc, el, ec, msg = k
    sev_s = "err" if sev == 1 else "warn"
    return f"{sev_s} {sl}:{sc}-{el}:{ec} {msg!r}"


def run_episode(
    episode_idx: int,
    seed: int,
    steps_per_episode: int,
    oracle_interval: int,
    bs_bin: str,
    verbose: bool = False,
) -> Tuple[List[Divergence], int, Dict[str, int]]:
    rng = random.Random(seed)
    divergences: List[Divergence] = []
    oracle_checks = 0
    op_counts: Dict[str, int] = collections.Counter()
    trace: List[str] = []

    with tempfile.TemporaryDirectory(prefix=f"bs_lsp_ep{episode_idx}_") as ws_dir:
        ws_dir = os.path.abspath(ws_dir)
        disk_params = FileParams(
            a_import_b=rng.random() < 0.35,
            b_import_a=rng.random() < 0.35,
        )
        overlay_params = dataclasses.replace(disk_params)
        disk_texts: Dict[str, str] = {}
        for name in CORE_FILES:
            txt = render_file(name, disk_params)
            disk_texts[name] = txt
            with open(os.path.join(ws_dir, name), "w", encoding="utf-8") as f:
                f.write(txt)

        client = LspClient(bs_bin, ws_dir)
        try:
            client.initialize()
            trace.append("initialize")

            # Start by opening entry.js and 1-2 other files so dependents exist immediately.
            initial_open = ["entry.js", "base.js"]
            if rng.random() < 0.5:
                initial_open.append("a.js")
            if rng.random() < 0.5:
                initial_open.append("page.html")
            for name in initial_open:
                full = os.path.join(ws_dir, name)
                client.did_open(full, disk_texts[name])
                trace.append(f"init:didOpen({name})")

            def available_files() -> List[str]:
                files = list(CORE_FILES)
                if disk_params.extra_exists:
                    files.append("extra.js")
                return files

            def effective_workspace_texts() -> Dict[str, str]:
                eff = dict(disk_texts)
                for abs_p, text in client.open_files.items():
                    rel = os.path.relpath(abs_p, ws_dir)
                    eff[rel] = text
                return eff

            def check_oracle(step_num: int) -> None:
                nonlocal oracle_checks
                oracle_checks += 1
                client.sync()
                eff = effective_workspace_texts()
                oracle_by_rel = run_cold_oracle(bs_bin, eff)

                # Compare every open file strictly.
                for abs_p in sorted(client.open_files.keys()):
                    rel = os.path.relpath(abs_p, ws_dir)
                    lsp_diags = normalize_lsp_diags(client.published.get(abs_p, []))
                    orc_diags = oracle_by_rel.get(rel, collections.Counter())
                    if lsp_diags != orc_diags:
                        lsp_only = list((lsp_diags - orc_diags).elements())
                        orc_only = list((orc_diags - lsp_diags).elements())
                        divergences.append(Divergence(
                            episode=episode_idx,
                            seed=seed,
                            step=step_num,
                            rel_file=rel,
                            kind="mismatch",
                            lsp_only=lsp_only,
                            oracle_only=orc_only,
                            trace=list(trace),
                        ))
                        if verbose:
                            print(f"  [DIV] ep={episode_idx} seed={seed} step={step_num} file={rel}")
                            for k in lsp_only:
                                print(f"    +LSP: {format_diag_key(k)}")
                            for k in orc_only:
                                print(f"    -ORC: {format_diag_key(k)}")

                # Verify closed files have no stale non-empty published diagnostics.
                for abs_p, raw_list in sorted(client.published.items()):
                    if abs_p not in client.open_files and raw_list:
                        rel = os.path.relpath(abs_p, ws_dir)
                        divergences.append(Divergence(
                            episode=episode_idx,
                            seed=seed,
                            step=step_num,
                            rel_file=rel,
                            kind="stale_closed",
                            lsp_only=list(normalize_lsp_diags(raw_list).elements()),
                            oracle_only=[],
                            trace=list(trace),
                        ))

            for step in range(1, steps_per_episode + 1):
                open_rels = [os.path.relpath(p, ws_dir) for p in sorted(client.open_files.keys())]
                closed_rels = [n for n in available_files() if n not in open_rels]

                # Weighted operator selection across all 6 operators.
                candidates: List[Tuple[str, int]] = []
                if closed_rels:
                    candidates.append(("didOpen", 18))
                if open_rels:
                    candidates.append(("didChange_body", 24))
                    candidates.append(("didChange_sig", 26))
                    if "a.js" in open_rels or "b.js" in open_rels:
                        candidates.append(("didChange_cycle", 16))
                    if len(open_rels) > 1:
                        candidates.append(("didClose_revert", 14))
                candidates.append(("extra_js", 12))

                ops, weights = zip(*candidates)
                op = rng.choices(ops, weights=weights, k=1)[0]
                op_counts[op] += 1

                if op == "didOpen":
                    target = rng.choice(closed_rels)
                    full = os.path.join(ws_dir, target)
                    client.did_open(full, disk_texts[target])
                    trace.append(f"s{step}:didOpen({target})")

                elif op == "didChange_body":
                    target = rng.choice(open_rels)
                    if target == "base.js":
                        overlay_params.base_body_noise += 1
                    elif target == "a.js":
                        overlay_params.a_body_noise += 1
                    elif target == "b.js":
                        overlay_params.b_body_noise += 1
                    elif target == "diamond.js":
                        overlay_params.d_body_noise += 1
                    elif target == "entry.js":
                        overlay_params.entry_body_noise += 1
                    elif target == "page.html":
                        overlay_params.html_body_noise += 1
                    elif target == "extra.js":
                        overlay_params.extra_body_noise += 1
                    new_text = render_file(target, overlay_params)
                    incremental = rng.random() < 0.5
                    client.did_change(os.path.join(ws_dir, target), new_text, incremental=incremental)
                    mode = "inc" if incremental else "full"
                    trace.append(f"s{step}:didChange_body[{mode}]({target})")

                elif op == "didChange_sig":
                    target = rng.choice(open_rels)
                    desc = ""
                    if target == "base.js":
                        choice = rng.choice([
                            "value", "readonly", "private", "abstract", "throws", "param"
                        ])
                        if choice == "value":
                            overlay_params.base_value_expr = "null" if overlay_params.base_value_expr == "42" else "42"
                            desc = f"val={overlay_params.base_value_expr}"
                        elif choice == "readonly":
                            overlay_params.base_readonly = not overlay_params.base_readonly
                            desc = f"ro={overlay_params.base_readonly}"
                        elif choice == "private":
                            overlay_params.base_private_helper = not overlay_params.base_private_helper
                            desc = f"priv={overlay_params.base_private_helper}"
                        elif choice == "abstract":
                            overlay_params.base_abstract_cls = not overlay_params.base_abstract_cls
                            desc = f"abs={overlay_params.base_abstract_cls}"
                        elif choice == "throws":
                            overlay_params.base_throws = not overlay_params.base_throws
                            desc = f"throws={overlay_params.base_throws}"
                        else:
                            overlay_params.base_jsdoc_strict_param = not overlay_params.base_jsdoc_strict_param
                            desc = f"strictParam={overlay_params.base_jsdoc_strict_param}"
                    elif target == "a.js":
                        choice = rng.choice(["ret", "throws", "jsdoc_ret"])
                        if choice == "ret":
                            overlay_params.a_return_mode = rng.choice(["fn", "num", "null"])
                            desc = f"ret={overlay_params.a_return_mode}"
                        elif choice == "throws":
                            overlay_params.a_throws = not overlay_params.a_throws
                            desc = f"throws={overlay_params.a_throws}"
                        else:
                            overlay_params.a_jsdoc_returns_str = not overlay_params.a_jsdoc_returns_str
                            desc = f"retStr={overlay_params.a_jsdoc_returns_str}"
                    elif target == "b.js":
                        choice = rng.choice(["ret", "throws"])
                        if choice == "ret":
                            overlay_params.b_return_mode = rng.choice(["num", "null", "fn"])
                            desc = f"ret={overlay_params.b_return_mode}"
                        else:
                            overlay_params.b_throws = not overlay_params.b_throws
                            desc = f"throws={overlay_params.b_throws}"
                    elif target == "diamond.js":
                        overlay_params.d_throws = not overlay_params.d_throws
                        desc = f"throws={overlay_params.d_throws}"
                    elif target == "entry.js":
                        choice = rng.choice(["call_a", "pass_str", "mut_ro", "new_abs"])
                        if choice == "call_a":
                            overlay_params.entry_call_a_result = not overlay_params.entry_call_a_result
                            desc = f"callA={overlay_params.entry_call_a_result}"
                        elif choice == "pass_str":
                            overlay_params.entry_pass_str_to_base = not overlay_params.entry_pass_str_to_base
                            desc = f"passStr={overlay_params.entry_pass_str_to_base}"
                        elif choice == "mut_ro":
                            overlay_params.entry_mutate_readonly = not overlay_params.entry_mutate_readonly
                            desc = f"mutRo={overlay_params.entry_mutate_readonly}"
                        else:
                            overlay_params.entry_new_abstract = not overlay_params.entry_new_abstract
                            desc = f"newAbs={overlay_params.entry_new_abstract}"
                    elif target == "page.html":
                        overlay_params.html_bad_call = not overlay_params.html_bad_call
                        desc = f"badCall={overlay_params.html_bad_call}"
                    elif target == "extra.js":
                        overlay_params.extra_throws = not overlay_params.extra_throws
                        desc = f"throws={overlay_params.extra_throws}"
                    new_text = render_file(target, overlay_params)
                    incremental = rng.random() < 0.35
                    client.did_change(os.path.join(ws_dir, target), new_text, incremental=incremental)
                    mode = "inc" if incremental else "full"
                    trace.append(f"s{step}:didChange_sig[{mode}]({target}:{desc})")

                elif op == "didChange_cycle":
                    cycle_targets = [t for t in ("a.js", "b.js") if t in open_rels]
                    target = rng.choice(cycle_targets)
                    if target == "a.js":
                        overlay_params.a_import_b = not overlay_params.a_import_b
                        state = f"impB={overlay_params.a_import_b}"
                    else:
                        overlay_params.b_import_a = not overlay_params.b_import_a
                        state = f"impA={overlay_params.b_import_a}"
                    new_text = render_file(target, overlay_params)
                    client.did_change(os.path.join(ws_dir, target), new_text, incremental=rng.random() < 0.3)
                    trace.append(f"s{step}:didChange_cycle({target}:{state})")

                elif op == "extra_js":
                    if not disk_params.extra_exists:
                        # Either add unresolved import first, or create extra.js on disk.
                        if not overlay_params.a_import_extra and "a.js" in open_rels and rng.random() < 0.6:
                            overlay_params.a_import_extra = True
                            new_text = render_file("a.js", overlay_params)
                            client.did_change(os.path.join(ws_dir, "a.js"), new_text, incremental=False)
                            trace.append(f"s{step}:add_unresolved_import(a.js->extra.js)")
                        else:
                            disk_params.extra_exists = True
                            overlay_params.extra_exists = True
                            extra_txt = render_extra_js(disk_params)
                            disk_texts["extra.js"] = extra_txt
                            extra_path = os.path.join(ws_dir, "extra.js")
                            with open(extra_path, "w", encoding="utf-8") as f:
                                f.write(extra_txt)
                            client.did_open(extra_path, extra_txt)
                            trace.append(f"s{step}:create_and_open(extra.js)")
                    else:
                        extra_path = os.path.join(ws_dir, "extra.js")
                        if "extra.js" in open_rels:
                            overlay_params.extra_throws = not overlay_params.extra_throws
                            client.did_change(extra_path, render_extra_js(overlay_params), incremental=False)
                            trace.append(f"s{step}:didChange(extra.js:throws={overlay_params.extra_throws})")
                        else:
                            client.did_open(extra_path, disk_texts["extra.js"])
                            trace.append(f"s{step}:didOpen(extra.js)")

                elif op == "didClose_revert":
                    # Prefer closing a file with unsaved overlay edits to stress revert-to-disk.
                    dirty = [n for n in open_rels if client.open_files[os.path.join(ws_dir, n)] != disk_texts.get(n)]
                    target = rng.choice(dirty if dirty else open_rels)
                    client.did_close(os.path.join(ws_dir, target))
                    # Revert overlay params for this file back to disk params so future edits match disk.
                    if target == "base.js":
                        overlay_params.base_value_expr = disk_params.base_value_expr
                        overlay_params.base_body_noise = disk_params.base_body_noise
                        overlay_params.base_readonly = disk_params.base_readonly
                        overlay_params.base_private_helper = disk_params.base_private_helper
                        overlay_params.base_abstract_cls = disk_params.base_abstract_cls
                        overlay_params.base_throws = disk_params.base_throws
                        overlay_params.base_jsdoc_strict_param = disk_params.base_jsdoc_strict_param
                    elif target == "a.js":
                        overlay_params.a_import_b = disk_params.a_import_b
                        overlay_params.a_import_extra = disk_params.a_import_extra
                        overlay_params.a_return_mode = disk_params.a_return_mode
                        overlay_params.a_body_noise = disk_params.a_body_noise
                        overlay_params.a_throws = disk_params.a_throws
                        overlay_params.a_jsdoc_returns_str = disk_params.a_jsdoc_returns_str
                    elif target == "b.js":
                        overlay_params.b_import_a = disk_params.b_import_a
                        overlay_params.b_import_extra = disk_params.b_import_extra
                        overlay_params.b_return_mode = disk_params.b_return_mode
                        overlay_params.b_body_noise = disk_params.b_body_noise
                        overlay_params.b_throws = disk_params.b_throws
                    elif target == "diamond.js":
                        overlay_params.d_body_noise = disk_params.d_body_noise
                        overlay_params.d_throws = disk_params.d_throws
                    elif target == "entry.js":
                        overlay_params.entry_call_a_result = disk_params.entry_call_a_result
                        overlay_params.entry_pass_str_to_base = disk_params.entry_pass_str_to_base
                        overlay_params.entry_mutate_readonly = disk_params.entry_mutate_readonly
                        overlay_params.entry_new_abstract = disk_params.entry_new_abstract
                        overlay_params.entry_body_noise = disk_params.entry_body_noise
                    elif target == "page.html":
                        overlay_params.html_body_noise = disk_params.html_body_noise
                        overlay_params.html_bad_call = disk_params.html_bad_call
                        overlay_params.html_use_base_val = disk_params.html_use_base_val
                    elif target == "extra.js":
                        overlay_params.extra_throws = disk_params.extra_throws
                        overlay_params.extra_body_noise = disk_params.extra_body_noise
                    trace.append(f"s{step}:didClose_revert({target},dirty={target in dirty})")

                # Periodic hover/definition sanity probe.
                if step % 7 == 0 and client.open_files:
                    probe_path = rng.choice(sorted(client.open_files.keys()))
                    client.sanity_probe(probe_path)

                if step % oracle_interval == 0 or step == steps_per_episode:
                    check_oracle(step)

            rc, stderr_out = client.shutdown_and_exit()
            if rc != 0 or "panic" in stderr_out.lower() or "trap" in stderr_out.lower():
                divergences.append(Divergence(
                    episode=episode_idx,
                    seed=seed,
                    step=steps_per_episode,
                    rel_file="<process>",
                    kind="exit_error",
                    lsp_only=[],
                    oracle_only=[],
                    trace=list(trace),
                    detail=f"rc={rc}, stderr={stderr_out!r}",
                ))
        except Exception as exc:
            divergences.append(Divergence(
                episode=episode_idx,
                seed=seed,
                step=len(trace),
                rel_file="<protocol>",
                kind="protocol_error",
                lsp_only=[],
                oracle_only=[],
                trace=list(trace),
                detail=repr(exc),
            ))
            client.force_kill()

    return divergences, oracle_checks, op_counts


def main() -> int:
    ap = argparse.ArgumentParser(description="Incremental LSP <-> Cold-Check Equivalence Fuzzer")
    ap.add_argument("--seed", type=int, default=42, help="Base PRNG seed")
    ap.add_argument("--episodes", type=int, default=200, help="Number of episodes to run")
    ap.add_argument("--steps-per-episode", type=int, default=25, help="Randomized edit steps per episode")
    ap.add_argument("--oracle-interval", type=int, default=5, help="Steps between cold bs check comparisons")
    ap.add_argument("--bs-bin", type=str, default="/home/pjlast/Developer/bs/bs", help="Path to bs binary")
    ap.add_argument("--verbose", action="store_true", help="Print divergences as they happen")
    ap.add_argument("--max-print", type=int, default=15, help="Max divergences to print in detail")
    ap.add_argument("--json-report", type=str, default="", help="Optional path to write JSON report")
    args = ap.parse_args()

    if not os.path.isfile(args.bs_bin) or not os.access(args.bs_bin, os.X_OK):
        print(f"error: bs binary not executable: {args.bs_bin}", file=sys.stderr)
        return 2

    all_divs: List[Divergence] = []
    failing_episodes: set = set()
    total_oracle_checks = 0
    total_ops: Dict[str, int] = collections.Counter()

    print(
        f"Running {args.episodes} episodes x {args.steps_per_episode} steps "
        f"(oracle every {args.oracle_interval}, seed={args.seed}, bin={args.bs_bin})"
    )
    for ep in range(args.episodes):
        ep_seed = args.seed + ep * 1009
        divs, checks, op_counts = run_episode(
            episode_idx=ep,
            seed=ep_seed,
            steps_per_episode=args.steps_per_episode,
            oracle_interval=args.oracle_interval,
            bs_bin=args.bs_bin,
            verbose=args.verbose,
        )
        total_oracle_checks += checks
        total_ops.update(op_counts)
        if divs:
            failing_episodes.add(ep)
            all_divs.extend(divs)
        if (ep + 1) % 25 == 0 or ep + 1 == args.episodes:
            print(
                f"  progress: {ep + 1}/{args.episodes} episodes, "
                f"{total_oracle_checks} oracle checks, "
                f"{len(failing_episodes)} failing episodes, {len(all_divs)} total divergences"
            )

    print("\n=== Incremental LSP Equivalence Summary ===")
    print(f"Episodes:         {args.episodes}")
    print(f"Oracle checks:    {total_oracle_checks}")
    print(f"Failing episodes: {len(failing_episodes)}")
    print(f"Total divergences:{len(all_divs)}")
    print(f"Operators:        {dict(sorted(total_ops.items()))}")

    if all_divs:
        by_kind = collections.Counter(d.kind for d in all_divs)
        by_file = collections.Counter(d.rel_file for d in all_divs)
        print(f"By kind:          {dict(by_kind)}")
        print(f"By file:          {dict(by_file)}")
        print(f"\nFirst {min(args.max_print, len(all_divs))} divergences:")
        for d in all_divs[:args.max_print]:
            print(f"\n--- ep={d.episode} seed={d.seed} step={d.step} file={d.rel_file} kind={d.kind} ---")
            if d.detail:
                print(f"  detail: {d.detail}")
            for k in d.lsp_only:
                print(f"  +LSP: {format_diag_key(k)}")
            for k in d.oracle_only:
                print(f"  -ORC: {format_diag_key(k)}")
            print(f"  trace ({len(d.trace)}): " + " -> ".join(d.trace))

    if args.json_report:
        report = {
            "episodes": args.episodes,
            "steps_per_episode": args.steps_per_episode,
            "oracle_checks": total_oracle_checks,
            "failing_episodes": len(failing_episodes),
            "total_divergences": len(all_divs),
            "operators": dict(total_ops),
            "divergences": [
                {
                    "episode": d.episode,
                    "seed": d.seed,
                    "step": d.step,
                    "rel_file": d.rel_file,
                    "kind": d.kind,
                    "detail": d.detail,
                    "lsp_only": [format_diag_key(k) for k in d.lsp_only],
                    "oracle_only": [format_diag_key(k) for k in d.oracle_only],
                    "trace": d.trace,
                }
                for d in all_divs
            ],
        }
        with open(args.json_report, "w", encoding="utf-8") as f:
            json.dump(report, f, indent=2)

    return 0 if not all_divs else 1


if __name__ == "__main__":
    raise SystemExit(main())
