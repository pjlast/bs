#!/usr/bin/env node
// End-to-end verification of the static GitHub Pages tutorial bundle (`site/`):
// 1. Verifies all vendored & site ES modules import cleanly with zero external network deps.
// 2. Instantiates `site/wasm/bs.wasm` via `BsWasmClient`.
// 3. Executes all 36 chapters and all 64 presets through WebAssembly:
//    - Every `showcase` preset must succeed with 0 hard errors and 100% passing `// ^?` pills.
//    - Every `errors` preset must produce >= 1 Tier-1 hard error.
//    - Every `strict` preset must flag potential throws under `strict_throws: true` and 0 errors under `false`.
// 4. Simulates live interactive editing, `bs explain`, and CFG inspection.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as cm from "../site/vendor/codemirror.js";
import { CURRICULUM } from "../site/data/curriculum.js";
import { BsWasmClient } from "../site/js/wasm_client.js";
import { renderMarkdown } from "../site/js/markdown.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SITE_DIR = path.join(ROOT, "site");
const WASM_PATH = path.join(SITE_DIR, "wasm", "bs.wasm");

function verifyStaticSiteIntegrity() {
  const indexHtml = fs.readFileSync(path.join(SITE_DIR, "index.html"), "utf8");
  const appJs = fs.readFileSync(path.join(SITE_DIR, "js", "app.js"), "utf8");

  if (!fs.existsSync(path.join(SITE_DIR, ".nojekyll"))) {
    throw new Error("Missing site/.nojekyll required for GitHub Pages");
  }

  // Ensure no root-absolute asset references (`href="/..."` or `src="/..."`) break GitHub Pages `/<repo>/` subpaths.
  const badRootAsset = indexHtml.match(/\b(?:href|src)="\/[^"]*"/);
  if (badRootAsset) {
    throw new Error(`Root-relative URL in site/index.html breaks GitHub Pages subpaths: ${badRootAsset[0]}`);
  }

  // Ensure every `document.getElementById("...")` in `site/js/app.js` exists in `site/index.html`.
  const htmlIds = new Set(Array.from(indexHtml.matchAll(/\bid="([^"]+)"/g), (m) => m[1]));
  for (const m of appJs.matchAll(/getElementById\("([^"]+)"\)/g)) {
    if (!htmlIds.has(m[1])) {
      throw new Error(`site/js/app.js references #${m[1]} missing from site/index.html`);
    }
  }

  // Ensure ES module imports in `site/js/*.js` never shadow browser `window` globals (`history`, `location`, `navigator`, `document`).
  const forbiddenBindings = new Set(["history", "location", "navigator", "document", "window"]);
  for (const m of appJs.matchAll(/import\s*\{([^}]+)\}\s*from/g)) {
    for (const part of m[1].split(",")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const localName = trimmed.includes(" as ")
        ? trimmed.split(/\s+as\s+/)[1].trim()
        : trimmed;
      if (forbiddenBindings.has(localName)) {
        throw new Error(`site/js/app.js import '${localName}' shadows browser global window.${localName}`);
      }
    }
  }
}

async function main() {
  verifyStaticSiteIntegrity();
  if (typeof cm.EditorView !== "function" || typeof cm.javascript !== "function" || typeof cm.html !== "function") {
    throw new Error("Vendored CodeMirror 6 bundle is missing required exports");
  }
  if (!fs.existsSync(WASM_PATH)) {
    throw new Error(`Missing WebAssembly binary at ${WASM_PATH}`);
  }
  if (CURRICULUM.chapters.length !== 36) {
    throw new Error(`Expected 36 chapters in CURRICULUM, got ${CURRICULUM.chapters.length}`);
  }

  const wasmBytes = fs.readFileSync(WASM_PATH);
  const client = await BsWasmClient.load(wasmBytes);

  let presetCount = 0;
  let pillCount = 0;
  let totalMs = 0;
  const failures = [];

  for (const ch of CURRICULUM.chapters) {
    const rendered = renderMarkdown(ch.markdown);
    if (!rendered || rendered.includes("<script")) {
      failures.push(`${ch.id}: markdown rendering failed or leaked unescaped <script>`);
    }

    for (const preset of ch.presets) {
      presetCount++;
      const req = {
        files: preset.files.map((f) => ({ path: f.path, content: f.content })),
        active_path: preset.activePath,
        source_type: preset.files.length > 1 ? "auto" : preset.sourceType,
        strict_throws: Boolean(preset.strictThrows),
        explain_line: 1,
        explain_col: 1,
        include_cfg: false,
      };

      const { response: resp, elapsedMs } = client.analyze(req);
      totalMs += elapsedMs;

      if (!resp.ok) {
        failures.push(`${ch.id}:${preset.id}: analyzer returned ok=false (${resp.error})`);
        continue;
      }

      if (preset.kind === "showcase") {
        if (resp.stats.error_count !== 0) {
          const msgs = (resp.diagnostics || [])
            .filter((d) => d.severity === "error")
            .map((d) => `${d.file}:${d.start.line + 1}: ${d.message}`)
            .join("; ");
          failures.push(`${ch.id}:${preset.id}: expected 0 errors, got ${resp.stats.error_count} (${msgs})`);
        }
        for (const pill of resp.twoslash || []) {
          pillCount++;
          if (!pill.ok) {
            failures.push(
              `${ch.id}:${preset.id} line ${pill.annotation_line}: twoslash mismatch expected '${pill.expected}', got '${pill.actual}'`
            );
          }
        }
      } else if (preset.kind === "errors") {
        if (resp.stats.error_count < 1) {
          failures.push(`${ch.id}:${preset.id}: expected >= 1 hard error, got 0`);
        }
      } else if (preset.kind === "strict") {
        if ((resp.diagnostics || []).length < 1) {
          failures.push(`${ch.id}:${preset.id}: expected >= 1 diagnostic under strict_throws`);
        }
        for (const pill of resp.twoslash || []) {
          pillCount++;
          if (!pill.ok) {
            failures.push(
              `${ch.id}:${preset.id} line ${pill.annotation_line}: twoslash mismatch expected '${pill.expected}', got '${pill.actual}'`
            );
          }
        }
        const { response: relaxed } = client.analyze({ ...req, strict_throws: false });
        if (relaxed.stats.error_count !== 0) {
          failures.push(`${ch.id}:${preset.id}: expected 0 hard errors when strict_throws=false`);
        }
      }
    }
  }

  // Simulate live interactive editing + bare `// ^?` query + constraint propagation + `bs explain` + `CFG`
  const liveEdit = client.analyze({
    files: [
      {
        path: "/live.js",
        content: [
          "function add(a, b) { return a + b; }",
          "const sum = add(19, 23);",
          "//    ^?",
          "const str = add('bs-', 'wasm');",
          "//    ^?",
          "const x = Math.random();",
          "if (x > 5) {",
          "  x;",
          "//^?",
          "}",
          "/**",
          " * A function",
          " *",
          " * @param {number} p - The number",
          " */",
          "function doStuff(p) {",
          "  if (p > 5) {",
          "    p;",
          "//  ^?",
          "  }",
          "}",
        ].join("\n"),
      },
    ],
    active_path: "/live.js",
    source_type: "module",
    strict_throws: false,
    explain_line: 2,
    explain_col: 7,
    include_cfg: true,
  });

  const hasFnDocHover = (liveEdit.response.hovers || []).some(
    (h) => h.doc && h.doc.includes("A function") && h.doc.includes("The number") && h.ty.includes("number) => undefined")
  );
  const hasParamDocHover = (liveEdit.response.hovers || []).some(
    (h) => h.doc && h.doc.includes("The number") && h.ty === "number (p > 5)"
  );

  if (
    !liveEdit.response.ok ||
    liveEdit.response.twoslash.length !== 4 ||
    liveEdit.response.twoslash[0].actual !== "number: 42" ||
    liveEdit.response.twoslash[1].actual !== "string" ||
    liveEdit.response.twoslash[2].actual !== "number (x > 5)" ||
    liveEdit.response.twoslash[3].actual !== "number (p > 5)" ||
    !hasFnDocHover ||
    !hasParamDocHover ||
    !liveEdit.response.explain_text.includes("explain 2:7") ||
    !liveEdit.response.explain_text.includes("positive: number: 42") ||
    !liveEdit.response.cfg_text.includes("cfg function add")
  ) {
    failures.push(`live edit simulation failed: ${JSON.stringify(liveEdit.response)}`);
  }

  if (failures.length > 0) {
    console.error("Site Wasm verification FAILED:");
    for (const f of failures) {
      console.error("  -", f);
    }
    process.exit(1);
  }

  const avgMs = (totalMs / presetCount).toFixed(2);
  console.log(
    `verified site bundle (${client.version}): ${CURRICULUM.chapters.length} chapters, ${presetCount} presets, ${pillCount} live twoslash pills, 0 failures (avg ${avgMs} ms/preset)`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
