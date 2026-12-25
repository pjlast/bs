// Interactive Svelte-tutorial-style workbench powering `bs` on GitHub Pages.
//
// Connects CodeMirror 6 directly to `site/wasm/bs.wasm` (`pkg/wasm`) across all
// 36 progressive JavaScript & HTML `<script>` specification chapters.

import {
  EditorState,
  StateField,
  StateEffect,
  Compartment,
  RangeSetBuilder,
  EditorView,
  Decoration,
  WidgetType,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  drawSelection,
  dropCursor,
  rectangularSelection,
  crosshairCursor,
  hoverTooltip,
  history as cmHistory,
  defaultKeymap,
  historyKeymap,
  indentWithTab,
  syntaxHighlighting,
  HighlightStyle,
  bracketMatching,
  indentOnInput,
  closeBrackets,
  closeBracketsKeymap,
  javascript,
  html,
  tags,
} from "../vendor/codemirror.js";

import { CURRICULUM } from "../data/curriculum.js";
import { BsWasmClient } from "./wasm_client.js";
import { renderMarkdown, escapeHtml } from "./markdown.js";

// --- CodeMirror Syntax Highlight Styles (Dark & Light) ---

const darkHighlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.controlKeyword, tags.moduleKeyword, tags.operatorKeyword], color: "#bc8cff", fontWeight: "600" },
  { tag: [tags.string, tags.special(tags.string)], color: "#7ee787" },
  { tag: [tags.number, tags.bool, tags.null], color: "#f2cc60" },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: "#6e7f96", fontStyle: "italic" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: "#79c0ff" },
  { tag: [tags.className, tags.typeName], color: "#ffa657" },
  { tag: [tags.propertyName], color: "#d2a8ff" },
  { tag: [tags.tagName], color: "#7ee787" },
  { tag: [tags.attributeName], color: "#79c0ff" },
  { tag: [tags.variableName], color: "#e6edf3" },
  { tag: [tags.operator, tags.punctuation], color: "#9ba8ba" },
]);

const lightHighlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.controlKeyword, tags.moduleKeyword, tags.operatorKeyword], color: "#8250df", fontWeight: "600" },
  { tag: [tags.string, tags.special(tags.string)], color: "#116329" },
  { tag: [tags.number, tags.bool, tags.null], color: "#953800" },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: "#6e7781", fontStyle: "italic" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: "#0550ae" },
  { tag: [tags.className, tags.typeName], color: "#953800" },
  { tag: [tags.propertyName], color: "#6639ba" },
  { tag: [tags.tagName], color: "#116329" },
  { tag: [tags.attributeName], color: "#0550ae" },
  { tag: [tags.variableName], color: "#17202c" },
  { tag: [tags.operator, tags.punctuation], color: "#4a5768" },
]);

function makeCmUiTheme(isDark) {
  return EditorView.theme(
    {
      "&": {
        color: isDark ? "#e6edf3" : "#17202c",
        backgroundColor: isDark ? "#0d121a" : "#f4f6f9",
      },
      ".cm-content": {
        caretColor: isDark ? "#58a6ff" : "#0969da",
        padding: "10px 0 28px",
      },
      ".cm-cursor, .cm-dropCursor": {
        borderLeftColor: isDark ? "#58a6ff" : "#0969da",
        borderLeftWidth: "2px",
      },
      "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
        backgroundColor: isDark ? "rgba(88, 166, 255, 0.22)" : "rgba(9, 105, 218, 0.18)",
      },
      ".cm-gutters": {
        backgroundColor: isDark ? "#0d121a" : "#f4f6f9",
        color: isDark ? "#4e5c70" : "#8c959f",
        borderRight: isDark ? "1px solid #1b2433" : "1px solid #d8dee6",
        paddingRight: "4px",
      },
      ".cm-activeLineGutter": {
        backgroundColor: isDark ? "#141c29" : "#e8eef5",
        color: isDark ? "#9ba8ba" : "#24292f",
      },
      ".cm-activeLine": {
        backgroundColor: isDark ? "rgba(30, 39, 56, 0.45)" : "rgba(208, 215, 222, 0.32)",
      },
      ".cm-matchingBracket": {
        backgroundColor: isDark ? "rgba(88, 166, 255, 0.25)" : "rgba(9, 105, 218, 0.2)",
        outline: isDark ? "1px solid rgba(88, 166, 255, 0.5)" : "1px solid rgba(9, 105, 218, 0.45)",
      },
    },
    { dark: isDark }
  );
}

// --- Coordinate Helpers (UTF-16 0-based Pos <-> CodeMirror Doc Offset) ---

function posToOffset(doc, pos) {
  if (!pos || doc.lines === 0) return 0;
  const lineNo = Math.min(Math.max(1, (pos.line ?? 0) + 1), doc.lines);
  const lineObj = doc.line(lineNo);
  return Math.min(lineObj.from + Math.max(0, pos.col ?? 0), lineObj.to);
}

function clampNonEmptyRange(doc, from, to) {
  if (from < to) return [from, to];
  const lineObj = doc.lineAt(from);
  if (from < lineObj.to) return [from, from + 1];
  if (from > lineObj.from) return [from - 1, from];
  return [from, to];
}

function offsetToOneBasedLC(doc, offset) {
  const clamped = Math.min(Math.max(0, offset), doc.length);
  const lineObj = doc.lineAt(clamped);
  return {
    line: lineObj.number,
    col: clamped - lineObj.from + 1,
  };
}

function posContains(start, end, lineZero, colZero) {
  if (lineZero < start.line || lineZero > end.line) return false;
  if (lineZero === start.line && colZero < start.col) return false;
  if (lineZero === end.line && colZero > end.col) return false;
  return true;
}

// --- Live Inline Twoslash (`// ^?` and `// @throws:`) Pill Widget ---

class TwoslashPillWidget extends WidgetType {
  constructor(pill) {
    super();
    this.pill = pill;
  }

  eq(other) {
    const a = this.pill;
    const b = other.pill;
    return (
      a.kind === b.kind &&
      a.expected === b.expected &&
      a.actual === b.actual &&
      a.ok === b.ok
    );
  }

  toDOM() {
    const span = document.createElement("span");
    const { kind, expected, actual, ok } = this.pill;
    const prefix = kind === "throws" ? "throws " : "";
    if (!expected) {
      span.className = "cm-twoslash-pill is-query";
      span.textContent = `⇒ ${prefix}${actual}`;
    } else if (ok) {
      span.className = "cm-twoslash-pill is-pass";
      span.textContent = `✓ ${prefix}${actual}`;
    } else {
      span.className = "cm-twoslash-pill is-changed";
      span.textContent = `⇒ ${prefix}${actual} (expected ${expected})`;
    }
    return span;
  }

  ignoreEvent() {
    return true;
  }
}

// --- CodeMirror Analysis Decoration StateField ---

const setAnalysisEffect = StateEffect.define();

function buildDecorations(doc, payload) {
  if (!payload) return Decoration.none;
  const items = [];
  const { activePath, diagnostics = [], twoslash = [], flashRange = null } = payload;

  for (const d of diagnostics) {
    if (d.file === activePath) {
      const rawFrom = posToOffset(doc, d.start);
      const rawTo = posToOffset(doc, d.end);
      const [from, to] = clampNonEmptyRange(doc, rawFrom, rawTo);
      if (from < to) {
        const cls = d.severity === "error" ? "cm-bs-error" : "cm-bs-warning";
        items.push({ from, to, deco: Decoration.mark({ class: cls }) });
      }
    }
    for (const n of d.notes || []) {
      if (n.file === activePath) {
        const rawFrom = posToOffset(doc, n.start);
        const rawTo = posToOffset(doc, n.end);
        const [from, to] = clampNonEmptyRange(doc, rawFrom, rawTo);
        if (from < to) {
          items.push({ from, to, deco: Decoration.mark({ class: "cm-bs-note" }) });
        }
      }
    }
  }

  if (flashRange && flashRange.file === activePath) {
    const [from, to] = clampNonEmptyRange(doc, flashRange.from, flashRange.to);
    if (from < to) {
      items.push({ from, to, deco: Decoration.mark({ class: "cm-bs-flash" }) });
    }
  }

  for (const pill of twoslash) {
    if (pill.annotation_line >= 1 && pill.annotation_line <= doc.lines) {
      const lineEnd = doc.line(pill.annotation_line).to;
      items.push({
        from: lineEnd,
        to: lineEnd,
        deco: Decoration.widget({
          widget: new TwoslashPillWidget(pill),
          side: 1,
        }),
      });
    }
  }

  items.sort((a, b) => a.from - b.from || a.to - b.to);
  const builder = new RangeSetBuilder();
  for (const it of items) {
    builder.add(it.from, it.to, it.deco);
  }
  return builder.finish();
}

const analysisDecoField = StateField.define({
  create() {
    return { payload: null, decos: Decoration.none };
  },
  update(val, tr) {
    for (const ef of tr.effects) {
      if (ef.is(setAnalysisEffect)) {
        return {
          payload: ef.value,
          decos: buildDecorations(tr.state.doc, ef.value),
        };
      }
    }
    if (tr.docChanged) {
      return {
        payload: val.payload,
        decos: val.decos.map(tr.changes),
      };
    }
    return val;
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.decos),
});

// --- Application State ---

const state = {
  wasm: null,
  theme: localStorage.getItem("bs-tutorial-theme") || "dark",
  chapterIndex: 0,
  presetId: "showcase",
  strictThrows: false,
  files: [], // [{ path, content, userAdded }]
  activePath: "/examples.js",
  sourceType: "module",
  inspectorTab: "diagnostics",
  cursorLC: { line: 1, col: 1 },
  lastResponse: null,
  lastElapsedMs: 0,
  flashRange: null,
  flashTimer: null,
  analyzeTimer: null,
  fileEditorStates: new Map(), // path -> EditorState
};

const langCompartment = new Compartment();
const themeCompartment = new Compartment();
let editorView = null;

// --- DOM Elements ---

const el = {
  wasmStatus: document.getElementById("wasm-status"),
  wasmStatusText: document.getElementById("wasm-status-text"),
  btnPrev: document.getElementById("btn-prev"),
  btnNext: document.getElementById("btn-next"),
  btnCurriculum: document.getElementById("btn-curriculum"),
  currentChapterPill: document.getElementById("current-chapter-pill"),
  toggleStrict: document.getElementById("toggle-strict-throws"),
  btnReset: document.getElementById("btn-reset"),
  btnTheme: document.getElementById("btn-theme"),
  themeIcon: document.getElementById("theme-icon"),

  drawerBackdrop: document.getElementById("curriculum-backdrop"),
  drawer: document.getElementById("curriculum-drawer"),
  btnCloseDrawer: document.getElementById("btn-close-drawer"),
  drawerSearch: document.getElementById("curriculum-search"),
  curriculumList: document.getElementById("curriculum-list"),

  guideScroll: document.getElementById("guide-scroll"),
  tierBadge: document.getElementById("lesson-tier-badge"),
  lessonTitle: document.getElementById("lesson-title"),
  lessonFocus: document.getElementById("lesson-focus"),
  presetBar: document.getElementById("preset-bar"),
  presetCallout: document.getElementById("preset-callout"),
  lessonProse: document.getElementById("lesson-prose"),
  lessonFooterNav: document.getElementById("lesson-footer-nav"),

  fileTabs: document.getElementById("file-tabs"),
  btnAddFile: document.getElementById("btn-add-file"),
  newFileBar: document.getElementById("new-file-bar"),
  newFileInput: document.getElementById("new-file-input"),
  btnCancelNewFile: document.getElementById("btn-cancel-new-file"),
  summaryBadges: document.getElementById("editor-summary-badges"),
  editorMount: document.getElementById("editor-mount"),

  badgeDiags: document.getElementById("badge-diags"),
  badgeSymbols: document.getElementById("badge-symbols"),
  explainCursorPos: document.getElementById("explain-cursor-pos"),
  inspectorBody: document.getElementById("inspector-body"),
  inspectorTabs: Array.from(document.querySelectorAll(".inspector-tab")),

  workbench: document.getElementById("workbench"),
  paneGuide: document.getElementById("pane-guide"),
  sectionEditor: document.getElementById("section-editor"),
  splitterH: document.getElementById("splitter-h"),
  splitterV: document.getElementById("splitter-v"),
};

// --- Language & Theme Helpers ---

function languageExtensionForPath(path) {
  if (/\.html?$/i.test(path)) {
    return html();
  }
  if (/\.d\.ts$/i.test(path)) {
    return javascript({ typescript: true });
  }
  return javascript();
}

function themeExtensionForCurrent() {
  const isDark = state.theme === "dark";
  return [
    makeCmUiTheme(isDark),
    syntaxHighlighting(isDark ? darkHighlight : lightHighlight),
  ];
}

function applyTheme(theme) {
  state.theme = theme === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", state.theme);
  localStorage.setItem("bs-tutorial-theme", state.theme);
  el.themeIcon.textContent = state.theme === "dark" ? "☀" : "☾";
  if (editorView) {
    editorView.dispatch({
      effects: themeCompartment.reconfigure(themeExtensionForCurrent()),
    });
  }
}

// --- Hover Tooltip Extension ---

const bsHoverExtension = hoverTooltip((view, pos) => {
  const resp = state.lastResponse;
  if (!resp || !resp.ok) return null;
  const doc = view.state.doc;
  const lineObj = doc.lineAt(pos);
  const lineZero = lineObj.number - 1;
  const colZero = pos - lineObj.from;

  let bestHover = null;
  for (const h of resp.hovers || []) {
    if (posContains(h.start, h.end, lineZero, colZero)) {
      if (!bestHover || h.byte_len < bestHover.byte_len) {
        bestHover = h;
      }
    }
  }

  const matchingDiags = (resp.diagnostics || []).filter(
    (d) =>
      d.file === state.activePath &&
      posContains(d.start, d.end, lineZero, colZero)
  );

  if (!bestHover && matchingDiags.length === 0) {
    return null;
  }

  const from = bestHover
    ? posToOffset(doc, bestHover.start)
    : posToOffset(doc, matchingDiags[0].start);
  const to = bestHover
    ? posToOffset(doc, bestHover.end)
    : posToOffset(doc, matchingDiags[0].end);

  return {
    pos: from,
    end: Math.max(from, to),
    above: true,
    create() {
      const dom = document.createElement("div");
      dom.className = "cm-bs-tooltip";
      if (bestHover) {
        const tyDiv = document.createElement("div");
        tyDiv.className = "bs-tip-type";
        tyDiv.textContent = bestHover.ty;
        dom.appendChild(tyDiv);

        if (bestHover.throws && bestHover.throws !== "never") {
          const thrDiv = document.createElement("div");
          thrDiv.className = "bs-tip-throws";
          thrDiv.textContent = `throws ${bestHover.throws}`;
          dom.appendChild(thrDiv);
        }

        if (bestHover.doc) {
          const docDiv = document.createElement("div");
          docDiv.className = "bs-tip-doc";
          docDiv.innerHTML = renderMarkdown(bestHover.doc);
          dom.appendChild(docDiv);
        }
      }
      for (const d of matchingDiags) {
        const dDiv = document.createElement("div");
        dDiv.className = `bs-tip-diag ${d.severity === "warning" ? "is-warning" : ""}`;
        dDiv.textContent = `${d.severity}: ${d.message}`;
        dom.appendChild(dDiv);
      }
      return { dom };
    },
  };
});

// --- Editor State Construction ---

function createEditorStateForFile(path, content) {
  return EditorState.create({
    doc: content,
    extensions: [
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      cmHistory(),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      indentOnInput(),
      bracketMatching(),
      closeBrackets(),
      rectangularSelection(),
      crosshairCursor(),
      highlightActiveLine(),
      EditorView.contentAttributes.of({ "aria-label": `Code editor (${path})` }),
      keymap.of([
        ...closeBracketsKeymap,
        ...defaultKeymap,
        ...historyKeymap,
        indentWithTab,
      ]),
      langCompartment.of(languageExtensionForPath(path)),
      themeCompartment.of(themeExtensionForCurrent()),
      analysisDecoField,
      bsHoverExtension,
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          const newText = update.state.doc.toString();
          const entry = state.files.find((f) => f.path === state.activePath);
          if (entry) entry.content = newText;
          const head = update.state.selection.main.head;
          state.cursorLC = offsetToOneBasedLC(update.state.doc, head);
          updateCursorBadge();
          scheduleAnalyze(12);
        } else if (update.selectionSet) {
          const head = update.state.selection.main.head;
          const nextLC = offsetToOneBasedLC(update.state.doc, head);
          if (
            nextLC.line !== state.cursorLC.line ||
            nextLC.col !== state.cursorLC.col
          ) {
            state.cursorLC = nextLC;
            updateCursorBadge();
            if (state.inspectorTab === "explain") {
              scheduleAnalyze(24);
            }
          }
        }
      }),
    ],
  });
}

function updateCursorBadge() {
  const shortFile = state.activePath.replace(/^\//, "");
  el.explainCursorPos.textContent = `${shortFile}:${state.cursorLC.line}:${state.cursorLC.col}`;
}

// --- Chapter & Preset Loading ---

function currentChapter() {
  return CURRICULUM.chapters[state.chapterIndex];
}

function currentPreset() {
  const ch = currentChapter();
  return ch.presets.find((p) => p.id === state.presetId) || ch.presets[0];
}

function formatTitleHtml(rawTitle) {
  return escapeHtml(rawTitle).replace(/`([^`]+)`/g, "<code>$1</code>");
}

function syncUrlHash() {
  const ch = currentChapter();
  const suffix = state.presetId !== "showcase" ? `:${state.presetId}` : "";
  const desired = `#${ch.id}${suffix}`;
  if (window.location.hash !== desired) {
    window.history.replaceState(null, "", desired);
  }
}

function parseUrlHash() {
  const raw = window.location.hash.replace(/^#/, "").trim();
  if (!raw) return null;
  const [slugPart, presetPart] = raw.split(":");
  const idx = CURRICULUM.chapters.findIndex(
    (c) => c.id === slugPart || c.number === slugPart
  );
  if (idx < 0) return null;
  return { chapterIndex: idx, presetId: presetPart || "showcase" };
}

function loadChapter(chapterIndex, presetId = "showcase", { scrollTop = true } = {}) {
  state.chapterIndex = Math.min(
    Math.max(0, chapterIndex),
    CURRICULUM.chapters.length - 1
  );
  const ch = currentChapter();
  const preset = ch.presets.find((p) => p.id === presetId) || ch.presets[0];
  state.presetId = preset.id;

  syncUrlHash();

  // Top bar controls
  el.btnPrev.disabled = state.chapterIndex === 0;
  el.btnNext.disabled = state.chapterIndex === CURRICULUM.chapters.length - 1;
  el.currentChapterPill.textContent = `${ch.number} / ${CURRICULUM.chapters.length} · ${ch.title.replace(/`/g, "")}`;

  // Guide header & prose
  el.tierBadge.textContent = `${ch.tierShort} · ${ch.tierTitle}`;
  el.lessonTitle.innerHTML = `${escapeHtml(ch.number)} — ${formatTitleHtml(ch.title)}`;
  el.lessonFocus.textContent = ch.focus;
  el.lessonProse.innerHTML = renderMarkdown(ch.markdown, { skipFirstH1: true });

  renderPresetBar(ch);
  renderFooterNav();
  renderCurriculumList(el.drawerSearch.value);
  if (scrollTop) {
    el.guideScroll.scrollTop = 0;
  }

  loadPresetFiles(preset);
}

function renderPresetBar(ch) {
  el.presetBar.innerHTML = "";
  for (const p of ch.presets) {
    const isActive = p.id === state.presetId;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", isActive ? "true" : "false");
    btn.className = `preset-btn ${isActive ? "is-active" : ""}`;
    btn.dataset.kind = p.kind;
    const icon =
      p.kind === "errors" ? "⚠" : p.kind === "strict" ? "⚡" : "✓";
    btn.textContent = `${icon} ${p.label}`;
    btn.addEventListener("click", () => {
      if (state.presetId !== p.id) {
        state.presetId = p.id;
        syncUrlHash();
        renderPresetBar(ch);
        loadPresetFiles(p);
      }
    });
    el.presetBar.appendChild(btn);
  }
}

function renderFooterNav() {
  el.lessonFooterNav.innerHTML = "";
  const prev = CURRICULUM.chapters[state.chapterIndex - 1];
  const next = CURRICULUM.chapters[state.chapterIndex + 1];

  if (prev) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "footer-nav-card";
    btn.innerHTML = `<span class="footer-nav-dir">← Previous</span><span class="footer-nav-title">${escapeHtml(
      prev.number
    )} · ${formatTitleHtml(prev.title)}</span>`;
    btn.addEventListener("click", () => loadChapter(state.chapterIndex - 1));
    el.lessonFooterNav.appendChild(btn);
  } else {
    el.lessonFooterNav.appendChild(document.createElement("div"));
  }

  if (next) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "footer-nav-card is-next";
    btn.innerHTML = `<span class="footer-nav-dir">Next →</span><span class="footer-nav-title">${escapeHtml(
      next.number
    )} · ${formatTitleHtml(next.title)}</span>`;
    btn.addEventListener("click", () => loadChapter(state.chapterIndex + 1));
    el.lessonFooterNav.appendChild(btn);
  }
}

function loadPresetFiles(preset) {
  state.files = preset.files.map((f) => ({
    path: f.path,
    content: f.content,
    userAdded: false,
  }));
  state.activePath = preset.activePath || state.files[0].path;
  state.sourceType = preset.sourceType || "module";
  state.strictThrows = Boolean(preset.strictThrows);
  el.toggleStrict.checked = state.strictThrows;
  state.flashRange = null;
  state.fileEditorStates.clear();

  for (const f of state.files) {
    state.fileEditorStates.set(
      f.path,
      createEditorStateForFile(f.path, f.content)
    );
  }

  mountActiveFileState();
  runAnalyzeNow();
}

function mountActiveFileState() {
  let st = state.fileEditorStates.get(state.activePath);
  if (!st) {
    const f = state.files.find((x) => x.path === state.activePath) || state.files[0];
    state.activePath = f.path;
    st = createEditorStateForFile(f.path, f.content);
    state.fileEditorStates.set(f.path, st);
  }

  if (!editorView) {
    editorView = new EditorView({
      state: st,
      parent: el.editorMount,
    });
  } else {
    editorView.setState(st);
    editorView.dispatch({
      effects: [
        langCompartment.reconfigure(languageExtensionForPath(state.activePath)),
        themeCompartment.reconfigure(themeExtensionForCurrent()),
      ],
    });
  }

  const head = editorView.state.selection.main.head;
  state.cursorLC = offsetToOneBasedLC(editorView.state.doc, head);
  updateCursorBadge();
  renderFileTabs();
}

function switchActiveFile(path) {
  if (path === state.activePath) return;
  if (editorView) {
    state.fileEditorStates.set(state.activePath, editorView.state);
  }
  state.activePath = path;
  mountActiveFileState();
  runAnalyzeNow();
}

// --- File Tabs & Adding Virtual Files ---

function renderFileTabs() {
  el.fileTabs.innerHTML = "";
  const respFiles = new Map();
  if (state.lastResponse && state.lastResponse.files) {
    for (const rf of state.lastResponse.files) {
      respFiles.set(rf.path, rf);
    }
  }

  for (const f of state.files) {
    const isActive = f.path === state.activePath;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", isActive ? "true" : "false");
    btn.className = `file-tab ${isActive ? "is-active" : ""}`;
    const label = document.createElement("span");
    label.textContent = f.path.replace(/^\//, "");
    btn.appendChild(label);

    const rf = respFiles.get(f.path);
    if (rf && rf.error_count > 0) {
      const b = document.createElement("span");
      b.className = "file-tab-badge is-err";
      b.textContent = String(rf.error_count);
      btn.appendChild(b);
    } else if (rf && rf.warning_count > 0) {
      const b = document.createElement("span");
      b.className = "file-tab-badge is-warn";
      b.textContent = String(rf.warning_count);
      btn.appendChild(b);
    }

    if (f.userAdded && state.files.length > 1) {
      const close = document.createElement("span");
      close.className = "file-tab-close";
      close.textContent = "×";
      close.title = "Remove virtual file";
      close.addEventListener("click", (ev) => {
        ev.stopPropagation();
        removeVirtualFile(f.path);
      });
      btn.appendChild(close);
    }

    btn.addEventListener("click", () => switchActiveFile(f.path));
    el.fileTabs.appendChild(btn);
  }
}

function removeVirtualFile(path) {
  state.files = state.files.filter((f) => f.path !== path);
  state.fileEditorStates.delete(path);
  if (state.activePath === path) {
    state.activePath = state.files[0].path;
    mountActiveFileState();
  }
  runAnalyzeNow();
}

// --- Wasm Analysis Loop ---

function scheduleAnalyze(delayMs = 15) {
  if (state.analyzeTimer) clearTimeout(state.analyzeTimer);
  state.analyzeTimer = setTimeout(() => {
    state.analyzeTimer = null;
    runAnalyzeNow();
  }, delayMs);
}

function runAnalyzeNow() {
  if (!state.wasm) return;
  const req = {
    files: state.files.map((f) => ({ path: f.path, content: f.content })),
    active_path: state.activePath,
    source_type: state.files.length > 1 ? "auto" : state.sourceType,
    strict_throws: state.strictThrows,
    explain_line: state.cursorLC.line,
    explain_col: state.cursorLC.col,
    include_cfg: state.inspectorTab === "cfg",
  };

  try {
    const { response, elapsedMs } = state.wasm.analyze(req);
    state.lastResponse = response;
    state.lastElapsedMs = elapsedMs;

    el.wasmStatus.className = "wasm-badge";
    el.wasmStatusText.textContent = `${state.wasm.version} · wasm32 · ${elapsedMs.toFixed(1)} ms`;

    if (editorView) {
      editorView.dispatch({
        effects: setAnalysisEffect.of({
          activePath: state.activePath,
          diagnostics: response.diagnostics || [],
          twoslash: response.twoslash || [],
          flashRange: state.flashRange,
        }),
      });
    }

    renderFileTabs();
    renderSummaryBadges(response);
    renderPresetCallout(response);
    renderInspector(response);
  } catch (err) {
    console.error("bs.wasm analyze error:", err);
    el.wasmStatus.className = "wasm-badge is-error";
    el.wasmStatusText.textContent = "bs.wasm trap — click Reset";
  }
}

function renderSummaryBadges(resp) {
  el.summaryBadges.innerHTML = "";
  if (!resp || !resp.ok) return;

  const errs = resp.stats.error_count;
  const warns = resp.stats.warning_count;

  const statusPill = document.createElement("span");
  if (errs > 0) {
    statusPill.className = "summary-pill is-err";
    statusPill.textContent = `✕ ${errs} ${errs === 1 ? "error" : "errors"}`;
  } else {
    statusPill.className = "summary-pill is-ok";
    statusPill.textContent = "✓ 0 errors";
  }
  el.summaryBadges.appendChild(statusPill);

  if (warns > 0) {
    const warnPill = document.createElement("span");
    warnPill.className = "summary-pill is-warn";
    warnPill.textContent = `⚠ ${warns} ${warns === 1 ? "warning" : "warnings"}`;
    el.summaryBadges.appendChild(warnPill);
  }

  const pills = resp.twoslash || [];
  if (pills.length > 0) {
    const okCount = pills.filter((p) => p.ok).length;
    const tsPill = document.createElement("span");
    tsPill.className = `summary-pill ${okCount === pills.length ? "is-info" : "is-warn"}`;
    tsPill.textContent = `^? ${okCount}/${pills.length}`;
    tsPill.title = "Live inline // ^? and // @throws: annotations in the active file";
    el.summaryBadges.appendChild(tsPill);
  }
}

function renderPresetCallout(resp) {
  const preset = currentPreset();
  if (!resp || !resp.ok || !preset) {
    el.presetCallout.hidden = true;
    return;
  }
  if (preset.kind === "errors") {
    el.presetCallout.hidden = false;
    const errs = resp.stats.error_count;
    if (errs > 0) {
      el.presetCallout.className = "preset-callout";
      el.presetCallout.innerHTML = `<strong>Caught Bugs &amp; Crashes (${errs} guaranteed ${
        errs === 1 ? "crash" : "crashes"
      }):</strong> Every diagnostic on the right is a provable runtime exception verified against V8/Node. Click any diagnostic or provenance note to jump to its origin, or edit the code to fix them all!`;
    } else {
      el.presetCallout.className = "preset-callout is-solved";
      el.presetCallout.innerHTML = `<strong>✓ All crashes resolved — 0 Tier-1 errors!</strong> Click <em>Reset</em> in the top bar anytime to restore the original crash cases.`;
    }
  } else if (preset.kind === "strict") {
    el.presetCallout.hidden = false;
    el.presetCallout.className = "preset-callout is-strict";
    el.presetCallout.innerHTML = `<strong>Strict Throws Mode (<code>--strict-throws</code>):</strong> Guarded calls where <code>x &gt; 0</code> or <code>x !== 0</code> disjointly exclude <code>b === 0</code> prune their exception row to <code>never</code>, while unguarded <code>x &gt;= 0</code> is flagged!`;
  } else {
    el.presetCallout.hidden = true;
  }
}

// --- Jumping & Flashing Locations Across Multi-File Tabs ---

function jumpToLocation(filePath, startPos, endPos) {
  const targetFile = state.files.find((f) => f.path === filePath)
    ? filePath
    : state.activePath;

  if (targetFile !== state.activePath) {
    if (editorView) {
      state.fileEditorStates.set(state.activePath, editorView.state);
    }
    state.activePath = targetFile;
    mountActiveFileState();
  }

  if (!editorView) return;
  const doc = editorView.state.doc;
  const from = posToOffset(doc, startPos);
  const to = posToOffset(doc, endPos || startPos);
  const [fFrom, fTo] = clampNonEmptyRange(doc, from, to);

  state.cursorLC = offsetToOneBasedLC(doc, from);
  updateCursorBadge();
  state.flashRange = { file: state.activePath, from: fFrom, to: fTo };

  editorView.dispatch({
    selection: { anchor: from },
    effects: EditorView.scrollIntoView(from, { y: "center" }),
  });
  editorView.focus();
  runAnalyzeNow();

  if (state.flashTimer) clearTimeout(state.flashTimer);
  state.flashTimer = setTimeout(() => {
    state.flashRange = null;
    if (editorView && state.lastResponse) {
      editorView.dispatch({
        effects: setAnalysisEffect.of({
          activePath: state.activePath,
          diagnostics: state.lastResponse.diagnostics || [],
          twoslash: state.lastResponse.twoslash || [],
          flashRange: null,
        }),
      });
    }
  }, 1300);
}

// --- Bottom 4-Tab Live Analyzer Inspector ---

function renderInspector(resp) {
  if (!resp || !resp.ok) {
    el.inspectorBody.innerHTML = `<pre class="explain-box">${escapeHtml(
      resp ? resp.error : "Waiting for bs.wasm…"
    )}</pre>`;
    return;
  }

  const diags = resp.diagnostics || [];
  const errs = resp.stats.error_count;
  const warns = resp.stats.warning_count;
  el.badgeDiags.textContent = String(diags.length);
  el.badgeDiags.className = `tab-count ${
    errs > 0 ? "is-err" : warns > 0 ? "is-warn" : "is-ok"
  }`;

  const syms = resp.bindings || [];
  el.badgeSymbols.textContent = String(syms.length);

  if (state.inspectorTab === "diagnostics") {
    renderDiagnosticsTab(diags);
  } else if (state.inspectorTab === "explain") {
    renderExplainTab(resp.explain_text);
  } else if (state.inspectorTab === "symbols") {
    renderSymbolsTab(syms);
  } else if (state.inspectorTab === "cfg") {
    renderCfgAndStatsTab(resp);
  }
}

function formatLocLabel(file, pos) {
  const short = file.replace(/^\//, "");
  return `${short}:${(pos?.line ?? 0) + 1}:${(pos?.col ?? 0) + 1}`;
}

function renderDiagnosticsTab(diags) {
  if (diags.length === 0) {
    const hasErrorsPreset = currentChapter().presets.some((p) => p.kind === "errors");
    const tip =
      hasErrorsPreset && currentPreset().kind !== "errors"
        ? `Switch to "⚠ Caught Bugs & Crashes" in the left panel or introduce a bug in the editor to watch multi-span blame in action.`
        : `Edit any expression above (e.g. call a number, read a property on null, or pass 0 to a guarded thrower) to see instant verification.`;
    el.inspectorBody.innerHTML = `
      <div class="empty-diags">
        <div>
          <div class="empty-diags-title">✓ Zero Guaranteed Crashes · Zero Uncaught Throws</div>
          <div class="empty-diags-sub">${escapeHtml(tip)}</div>
        </div>
      </div>
    `;
    return;
  }

  const list = document.createElement("div");
  list.className = "diag-list";

  for (const d of diags) {
    const isWarn = d.severity === "warning";
    const card = document.createElement("div");
    card.className = `diag-card ${isWarn ? "is-warning" : ""}`;

    const header = document.createElement("div");
    header.className = "diag-header";

    const badges = document.createElement("div");
    badges.className = "diag-badges";
    const sev = document.createElement("span");
    sev.className = `sev-badge ${isWarn ? "is-warning" : ""}`;
    sev.textContent = d.severity;
    badges.appendChild(sev);

    if (d.code) {
      const codeEl = document.createElement("span");
      codeEl.className = "diag-code";
      codeEl.textContent = `[${d.code}]`;
      badges.appendChild(codeEl);
    }
    header.appendChild(badges);

    const jumpBtn = document.createElement("button");
    jumpBtn.type = "button";
    jumpBtn.className = "loc-btn";
    jumpBtn.textContent = formatLocLabel(d.file, d.start);
    jumpBtn.addEventListener("click", () => jumpToLocation(d.file, d.start, d.end));
    header.appendChild(jumpBtn);

    card.appendChild(header);

    const msg = document.createElement("div");
    msg.className = "diag-msg";
    msg.textContent = d.message;
    card.appendChild(msg);

    if (d.notes && d.notes.length > 0) {
      const notesWrap = document.createElement("div");
      notesWrap.className = "diag-notes";
      for (const n of d.notes) {
        const row = document.createElement("div");
        row.className = "diag-note-row";

        const tag = document.createElement("span");
        tag.className = "note-tag";
        tag.textContent = "origin";
        row.appendChild(tag);

        const nBtn = document.createElement("button");
        nBtn.type = "button";
        nBtn.className = "loc-btn";
        nBtn.textContent = formatLocLabel(n.file, n.start);
        nBtn.addEventListener("click", () => jumpToLocation(n.file, n.start, n.end));
        row.appendChild(nBtn);

        const nMsg = document.createElement("span");
        nMsg.textContent = n.message;
        row.appendChild(nMsg);

        notesWrap.appendChild(row);
      }
      card.appendChild(notesWrap);
    }

    list.appendChild(card);
  }

  el.inspectorBody.innerHTML = "";
  el.inspectorBody.appendChild(list);
}

function colorizeExplain(raw) {
  let htmlStr = escapeHtml(raw || "Click any token in the editor to inspect its provenance graph.");
  htmlStr = htmlStr.replace(
    /^(\s*)(explain|target|type_id|positive|negative|lower_bounds|upper_bounds|watchers|alloc|diagnostics|diagnostic \[error\]|diagnostic \[warning\]|truncations)(:?)/gm,
    "$1<span class=\"exp-key\">$2$3</span>"
  );
  htmlStr = htmlStr.replace(/(\$[0-9]+|#[0-9]+)/g, "<span class=\"exp-var\">$1</span>");
  htmlStr = htmlStr.replace(/\b(REACHABLE|UniqueLocal|total=0)\b/g, "<span class=\"exp-ok\">$1</span>");
  htmlStr = htmlStr.replace(/\b(PRUNED|AliasedOrEscaped)\b/g, "<span class=\"exp-err\">$1</span>");
  return htmlStr;
}

function renderExplainTab(explainText) {
  el.inspectorBody.innerHTML = `<pre class="explain-box">${colorizeExplain(explainText)}</pre>`;
}

function renderSymbolsTab(syms) {
  if (syms.length === 0) {
    el.inspectorBody.innerHTML = `<pre class="explain-box">No lexical or module bindings in ${escapeHtml(
      state.activePath
    )}.</pre>`;
    return;
  }

  const table = document.createElement("table");
  table.className = "sym-table";
  table.innerHTML = `
    <thead>
      <tr>
        <th>Binding</th>
        <th>Line</th>
        <th>Inferred Type</th>
        <th>Throws Row</th>
        <th>Effects</th>
      </tr>
    </thead>
  `;
  const tbody = document.createElement("tbody");
  for (const s of syms) {
    const tr = document.createElement("tr");
    tr.className = "sym-row";
    const thr = s.throws || "—";
    const isNever = thr === "—" || thr === "never";
    tr.innerHTML = `
      <td class="sym-name">${escapeHtml(s.name)}</td>
      <td class="diag-code">${s.start.line + 1}:${s.start.col + 1}</td>
      <td class="sym-type">${escapeHtml(s.ty)}</td>
      <td class="sym-throws ${isNever ? "is-never" : ""}">${escapeHtml(thr)}</td>
      <td class="sym-fx">${escapeHtml(s.effects || "—")}</td>
    `;
    tr.addEventListener("click", () => jumpToLocation(state.activePath, s.start, s.end));
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  el.inspectorBody.innerHTML = "";
  el.inspectorBody.appendChild(table);
}

function renderCfgAndStatsTab(resp) {
  const st = resp.stats;
  const denom = Math.max(
    1,
    st.concrete_exprs + st.unknown_exprs + st.mixed_exprs + st.dynamic_exprs
  );
  const pct = (n) => ((n / denom) * 100).toFixed(1);

  const cfgDump =
    resp.cfg_text ||
    "(Lowered CFG unavailable for declaration-only files)";

  el.inspectorBody.innerHTML = `
    <div class="epistemic-card">
      <div class="epistemic-header">
        <strong>Epistemic Lattice Coverage (${st.files_checked} ${
    st.files_checked === 1 ? "file" : "files"
  }, ${st.scc_count} ${st.scc_count === 1 ? "SCC" : "SCCs"})</strong>
        <span class="diag-code">Concrete calls: ${st.concrete_calls}/${st.total_calls} · Budget truncations: ${st.truncations_total}</span>
      </div>
      <div class="epistemic-bar">
        <div class="ep-seg-concrete" style="width:${pct(st.concrete_exprs)}%" title="Concrete"></div>
        <div class="ep-seg-unknown" style="width:${pct(st.unknown_exprs)}%" title="Open Polymorphic Unknown"></div>
        <div class="ep-seg-mixed" style="width:${pct(st.mixed_exprs)}%" title="Mixed"></div>
        <div class="ep-seg-dynamic" style="width:${pct(st.dynamic_exprs)}%" title="Explicit Dynamic Boundary"></div>
      </div>
      <div class="epistemic-legend">
        <span><i class="legend-dot ep-seg-concrete"></i>Concrete: ${st.concrete_exprs} (${pct(st.concrete_exprs)}%)</span>
        <span><i class="legend-dot ep-seg-unknown"></i>Polymorphic Unknown: ${st.unknown_exprs} (${pct(st.unknown_exprs)}%)</span>
        <span><i class="legend-dot ep-seg-mixed"></i>Mixed: ${st.mixed_exprs} (${pct(st.mixed_exprs)}%)</span>
        <span><i class="legend-dot ep-seg-dynamic"></i>Opaque Dynamic: ${st.dynamic_exprs} (${pct(st.dynamic_exprs)}%)</span>
      </div>
    </div>
    <pre class="explain-box">${escapeHtml(cfgDump)}</pre>
  `;
}

// --- Curriculum Drawer & Search ---

function openDrawer() {
  el.drawerBackdrop.hidden = false;
  el.drawer.hidden = false;
  renderCurriculumList(el.drawerSearch.value);
  el.drawerSearch.focus();
  el.drawerSearch.select();
}

function closeDrawer() {
  el.drawerBackdrop.hidden = true;
  el.drawer.hidden = true;
}

function renderCurriculumList(query = "") {
  const q = query.trim().toLowerCase();
  el.curriculumList.innerHTML = "";

  for (const tier of CURRICULUM.tiers) {
    const matching = CURRICULUM.chapters
      .map((ch, idx) => ({ ch, idx }))
      .filter(({ ch }) => {
        if (ch.tierIndex !== tier.index) return false;
        if (!q) return true;
        return (
          ch.number.includes(q) ||
          ch.id.toLowerCase().includes(q) ||
          ch.title.toLowerCase().includes(q) ||
          ch.focus.toLowerCase().includes(q)
        );
      });

    if (matching.length === 0) continue;

    const group = document.createElement("div");
    group.className = "tier-group";

    const hdr = document.createElement("div");
    hdr.className = "tier-group-header";
    hdr.textContent = `${tier.short} — ${tier.title}`;
    group.appendChild(hdr);

    for (const { ch, idx } of matching) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `chapter-item ${idx === state.chapterIndex ? "is-active" : ""}`;

      const tagsHtml = [];
      if (ch.presets[0].files.length > 1) {
        tagsHtml.push(`<span class="mini-tag">${ch.presets[0].files.length} files</span>`);
      }
      if (ch.id.includes("html")) {
        tagsHtml.push(`<span class="mini-tag">HTML + DOM</span>`);
      }
      if (ch.presets.some((p) => p.kind === "errors")) {
        tagsHtml.push(`<span class="mini-tag">crashes</span>`);
      }

      btn.innerHTML = `
        <span class="chapter-num">${escapeHtml(ch.number)}</span>
        <div class="chapter-item-body">
          <div class="chapter-item-title">
            <span>${formatTitleHtml(ch.title)}</span>
            ${tagsHtml.join("")}
          </div>
          <div class="chapter-item-focus">${escapeHtml(ch.focus)}</div>
        </div>
      `;
      btn.addEventListener("click", () => {
        closeDrawer();
        loadChapter(idx);
      });
      group.appendChild(btn);
    }

      el.curriculumList.appendChild(group);
  }

  if (el.curriculumList.childElementCount === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = `No chapters matching "${filterText.trim()}".`;
    el.curriculumList.appendChild(empty);
  }
}

// --- Resizable Splitters ---

function setupSplitters() {
  let draggingH = false;
  let draggingV = false;

  el.splitterH.addEventListener("pointerdown", (ev) => {
    draggingH = true;
    el.splitterH.classList.add("is-dragging");
    el.splitterH.setPointerCapture(ev.pointerId);
  });

  el.splitterH.addEventListener("pointermove", (ev) => {
    if (!draggingH) return;
    const rect = el.workbench.getBoundingClientRect();
    const pct = Math.min(70, Math.max(24, ((ev.clientX - rect.left) / rect.width) * 100));
    document.documentElement.style.setProperty("--guide-w", `${pct.toFixed(1)}%`);
  });

  el.splitterH.addEventListener("pointerup", () => {
    draggingH = false;
    el.splitterH.classList.remove("is-dragging");
  });

  el.splitterV.addEventListener("pointerdown", (ev) => {
    draggingV = true;
    el.splitterV.classList.add("is-dragging");
    el.splitterV.setPointerCapture(ev.pointerId);
  });

  el.splitterV.addEventListener("pointermove", (ev) => {
    if (!draggingV) return;
    const paneRect = el.sectionEditor.parentElement.getBoundingClientRect();
    const pct = Math.min(82, Math.max(25, ((ev.clientY - paneRect.top) / paneRect.height) * 100));
    document.documentElement.style.setProperty("--editor-h", `${pct.toFixed(1)}%`);
  });

  el.splitterV.addEventListener("pointerup", () => {
    draggingV = false;
    el.splitterV.classList.remove("is-dragging");
  });
}

// --- Event Wiring & Boot ---

function wireEvents() {
  el.btnPrev.addEventListener("click", () => {
    if (state.chapterIndex > 0) loadChapter(state.chapterIndex - 1);
  });

  el.btnNext.addEventListener("click", () => {
    if (state.chapterIndex + 1 < CURRICULUM.chapters.length) {
      loadChapter(state.chapterIndex + 1);
    }
  });

  el.btnCurriculum.addEventListener("click", () => {
    if (el.drawer.hidden) openDrawer();
    else closeDrawer();
  });

  el.btnCloseDrawer.addEventListener("click", closeDrawer);
  el.drawerBackdrop.addEventListener("click", closeDrawer);
  el.drawerSearch.addEventListener("input", () => {
    renderCurriculumList(el.drawerSearch.value);
  });

  el.toggleStrict.addEventListener("change", () => {
    state.strictThrows = el.toggleStrict.checked;
    runAnalyzeNow();
  });

  el.btnReset.addEventListener("click", () => {
    loadPresetFiles(currentPreset());
  });

  el.btnTheme.addEventListener("click", () => {
    applyTheme(state.theme === "dark" ? "light" : "dark");
  });

  // Add virtual file bar
  el.btnAddFile.addEventListener("click", () => {
    el.newFileBar.hidden = false;
    el.newFileInput.value = `/helper${state.files.length}.js`;
    el.newFileInput.focus();
    el.newFileInput.select();
  });

  el.btnCancelNewFile.addEventListener("click", () => {
    el.newFileBar.hidden = true;
  });

  el.newFileBar.addEventListener("submit", (ev) => {
    ev.preventDefault();
    let raw = el.newFileInput.value.trim();
    if (!raw) return;
    if (!raw.startsWith("/")) raw = `/${raw}`;
    if (!/\.(m?js|cjs|d\.ts|html?)$/i.test(raw)) {
      raw += ".js";
    }
    el.newFileBar.hidden = true;
    const existing = state.files.find((f) => f.path === raw);
    if (existing) {
      switchActiveFile(raw);
      return;
    }
    const starter = raw.endsWith(".d.ts")
      ? "export declare function helper(x: number): string;\n"
      : raw.endsWith(".cjs")
      ? 'module.exports = { tag: "helper" };\n'
      : /\.html?$/i.test(raw)
      ? '<!doctype html>\n<html>\n<body>\n<script type="module">\nconst msg = "hello";\n//    ^? string\n</script>\n</body>\n</html>\n'
      : "export function helper(x) {\n  return x;\n}\n";
    state.files.push({ path: raw, content: starter, userAdded: true });
    state.fileEditorStates.set(raw, createEditorStateForFile(raw, starter));
    switchActiveFile(raw);
  });

  // Inspector tabs
  for (const tabBtn of el.inspectorTabs) {
    tabBtn.addEventListener("click", () => {
      const nextTab = tabBtn.dataset.tab;
      if (nextTab === state.inspectorTab) return;
      state.inspectorTab = nextTab;
      for (const b of el.inspectorTabs) {
        const active = b.dataset.tab === nextTab;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-selected", active ? "true" : "false");
      }
      if (nextTab === "cfg" && (!state.lastResponse || !state.lastResponse.cfg_text)) {
        runAnalyzeNow();
      } else {
        renderInspector(state.lastResponse);
      }
    });
  }

  // Global keyboard shortcuts
  window.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") {
      if (!el.drawer.hidden) {
        closeDrawer();
        ev.preventDefault();
      } else if (!el.newFileBar.hidden) {
        el.newFileBar.hidden = true;
        ev.preventDefault();
      }
      return;
    }
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "k") {
      ev.preventDefault();
      if (el.drawer.hidden) openDrawer();
      else closeDrawer();
      return;
    }
    const tag = document.activeElement?.tagName || "";
    const inEditorOrInput =
      tag === "INPUT" ||
      tag === "TEXTAREA" ||
      document.activeElement?.closest(".cm-editor");
    if (!inEditorOrInput && ev.key === "/") {
      ev.preventDefault();
      openDrawer();
      return;
    }
    if (ev.altKey && ev.key === "ArrowLeft" && state.chapterIndex > 0) {
      ev.preventDefault();
      loadChapter(state.chapterIndex - 1);
    } else if (
      ev.altKey &&
      ev.key === "ArrowRight" &&
      state.chapterIndex + 1 < CURRICULUM.chapters.length
    ) {
      ev.preventDefault();
      loadChapter(state.chapterIndex + 1);
    }
  });

  window.addEventListener("hashchange", () => {
    const parsed = parseUrlHash();
    if (
      parsed &&
      (parsed.chapterIndex !== state.chapterIndex ||
        parsed.presetId !== state.presetId)
    ) {
      loadChapter(parsed.chapterIndex, parsed.presetId);
    }
  });
}

async function boot() {
  applyTheme(state.theme);
  setupSplitters();
  wireEvents();

  const initial = parseUrlHash() || { chapterIndex: 0, presetId: "showcase" };
  loadChapter(initial.chapterIndex, initial.presetId);

  try {
    const wasmUrl = new URL("../wasm/bs.wasm", import.meta.url);
    state.wasm = await BsWasmClient.load(wasmUrl);
    runAnalyzeNow();
  } catch (err) {
    console.error("Failed to load bs.wasm:", err);
    el.wasmStatus.className = "wasm-badge is-error";
    el.wasmStatusText.textContent = "Failed to load bs.wasm";
    el.inspectorBody.innerHTML = `<pre class="explain-box">Failed to initialize site/wasm/bs.wasm:\n${escapeHtml(
      String(err)
    )}\n\nRun ./tools/build_site.sh and serve site/ over HTTP (e.g. python3 -m http.server -d site 8080).</pre>`;
  }
}

boot();
