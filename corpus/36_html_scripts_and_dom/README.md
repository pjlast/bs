# 36 — HTML `<script>` Blocks and DOM

Demonstrates first-class HTML `<script>` span fidelity in `bs`:

- **Exact host byte-offset spans:** Diagnostics and `// ^?` hovers inside `<script>` tags point to their exact `.html` line and column.
- **Sequential classic `<script>` scope sharing:** Globals declared in script 1 (`let appCount = 1;`) are visible and mutable in script 2.
- **Isolated `<script type="module">` with `<script type="importmap">`:** Bare specifiers (`@widget`) resolve to `./widget.js`.
- **Non-JS MIME types skipped:** `<script type="application/json">` is cleanly ignored.
- **DOM APIs (`WEB_DOM_DTS`):** `document.createElement("div")`, `window.addEventListener(...)`, and DOM crash checks like `window.innerWidth()`.
