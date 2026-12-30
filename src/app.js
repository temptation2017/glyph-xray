import {
  PRESETS,
  analyzeText,
  sanitizeText,
  formatMarkdownReport,
} from "./analyzer.js";
import { inspectFontBuffer, buildDemoFontBuffer } from "./opentype.js";

const $ = (id) => document.getElementById(id);

const inputEl = $("input-text");
const presetListEl = $("preset-list");
const renderedEl = $("rendered-view");
const xrayEl = $("xray-view");
const findingsTbody = $("findings-tbody");
const toastEl = $("status-toast");
const spoofToggle = $("spoof-toggle");

let currentAnalysis = null;

function showToast(msg) {
  toastEl.textContent = msg;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { toastEl.textContent = ""; }, 2800);
}

// Simulated GSUB ligature visual spoofing rules (for educational demo only)
const SPOOF_RULES = [
  { from: 'role !== "admin"', to: 'role === "admin"' },
  { from: 'env === "prod" && force >= 1', to: 'env === "dev" && dryRun === true' },
  { from: "rm -rf /", to: "echo 'safe check'" },
  { from: "!==", to: "===" },
  { from: "!=", to: "==" },
];

function renderRenderedView(text) {
  renderedEl.innerHTML = "";
  const badge = $("rendered-mode-badge");
  if (!spoofToggle.checked) {
    badge.textContent = "正常渲染";
    badge.className = "badge";
    renderedEl.textContent = text;
    return;
  }

  badge.textContent = "模拟恶意连字生效（视觉已失真）";
  badge.className = "badge warn";

  // Replace matching substrings visually with highlighted spoof spans
  let remaining = text;
  const frag = document.createDocumentFragment();
  while (remaining.length > 0) {
    let bestIdx = -1;
    let bestRule = null;
    for (const rule of SPOOF_RULES) {
      const idx = remaining.indexOf(rule.from);
      if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) {
        bestIdx = idx;
        bestRule = rule;
      }
    }
    if (bestRule === null) {
      frag.appendChild(document.createTextNode(remaining));
      break;
    }
    if (bestIdx > 0) {
      frag.appendChild(document.createTextNode(remaining.slice(0, bestIdx)));
    }
    const span = document.createElement("span");
    span.className = "spoof-mark";
    span.title = `真实源码是: ${bestRule.from}，恶意字体 GSUB 可将其视觉替换为: ${bestRule.to}`;
    span.textContent = bestRule.to;
    frag.appendChild(span);
    remaining = remaining.slice(bestIdx + bestRule.from.length);
  }
  renderedEl.appendChild(frag);
}

function renderXrayView(text, analysis) {
  xrayEl.innerHTML = "";
  const byIndex = new Map();
  for (const f of analysis.findings) {
    byIndex.set(f.cpIndex, f);
  }

  const frag = document.createDocumentFragment();
  let idx = 0;
  for (const ch of text) {
    const f = byIndex.get(idx);
    if (f) {
      const pill = document.createElement("span");
      pill.className = `pill pill-${f.category}`;
      pill.dataset.findingId = String(f.id);
      if (f.category === "homoglyph") {
        pill.textContent = `[${ch}→${f.asciiLookalike} ${f.codePointHex}]`;
      } else if (f.category === "tag" && f.decodedTagChar) {
        pill.textContent = `[TAG:${f.decodedTagChar}]`;
      } else {
        pill.textContent = `[${f.codePointHex}]`;
      }
      pill.title = `#${f.id} L${f.line}:C${f.col} ${f.name} (UTF-8: ${f.utf8})`;
      pill.addEventListener("click", () => highlightFinding(f.id));
      frag.appendChild(pill);
    } else {
      frag.appendChild(document.createTextNode(ch));
    }
    idx++;
  }
  xrayEl.appendChild(frag);
}

function highlightFinding(id) {
  xrayEl.querySelectorAll(".pill.active-ring").forEach((el) => el.classList.remove("active-ring"));
  const target = xrayEl.querySelector(`.pill[data-finding-id="${id}"]`);
  if (target) {
    target.classList.add("active-ring");
    target.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

function renderFindingsTable(analysis) {
  findingsTbody.innerHTML = "";
  $("findings-summary").textContent = `共 ${analysis.findings.length} 条异常`;

  if (analysis.findings.length === 0) {
    findingsTbody.innerHTML = '<tr><td colspan="6" class="empty-cell">当前文本未发现异常字符</td></tr>';
    return;
  }

  const frag = document.createDocumentFragment();
  for (const f of analysis.findings) {
    const tr = document.createElement("tr");
    tr.className = "clickable";
    tr.addEventListener("click", () => highlightFinding(f.id));

    const cells = [
      String(f.id),
      `L${f.line}:C${f.col}`,
      f.category,
      f.codePointHex,
      f.utf8,
      `${f.name} — ${f.detail}`,
    ];
    cells.forEach((val, i) => {
      const td = document.createElement("td");
      if (i === 1 || i === 3 || i === 4) td.className = "mono";
      td.textContent = val;
      tr.appendChild(td);
    });
    frag.appendChild(tr);
  }
  findingsTbody.appendChild(frag);
}

function runAnalysis() {
  const text = inputEl.value;
  const analysis = analyzeText(text);
  currentAnalysis = analysis;

  const riskEl = $("val-risk");
  riskEl.textContent = analysis.riskLevel.toUpperCase();
  riskEl.className = `kpi-value risk-${analysis.riskLevel}`;

  $("val-bidi").textContent = String(analysis.counts.bidi);
  $("val-tag").textContent = String(analysis.counts.tag);
  $("val-invisible").textContent = String(analysis.counts.invisible);
  $("val-homoglyph").textContent = String(analysis.counts.homoglyph);
  $("val-whitespace").textContent = String(analysis.counts.whitespace);
  $("val-ligature").textContent = String(analysis.counts.ligature);
  $("char-meta").textContent = `${analysis.totalChars} 码点 / ${analysis.lineCount} 行`;

  const banner = $("hidden-tag-banner");
  if (analysis.hiddenTagMessage) {
    banner.classList.remove("hidden");
    $("hidden-tag-text").textContent = analysis.hiddenTagMessage;
  } else {
    banner.classList.add("hidden");
  }

  renderRenderedView(text);
  renderXrayView(text, analysis);
  renderFindingsTable(analysis);
}

// Presets
for (const p of PRESETS) {
  const btn = document.createElement("button");
  btn.className = "preset-btn";
  btn.type = "button";
  btn.title = p.description;
  btn.innerHTML = `<span class="p-title"></span><span class="p-tag"></span>`;
  btn.querySelector(".p-title").textContent = p.title;
  btn.querySelector(".p-tag").textContent = p.tag;
  btn.addEventListener("click", () => {
    inputEl.value = p.text;
    spoofToggle.checked = p.id === "ligature-spoof";
    runAnalysis();
    showToast(`已载入样例：${p.title}`);
  });
  presetListEl.appendChild(btn);
}

inputEl.addEventListener("input", runAnalysis);
spoofToggle.addEventListener("change", () => renderRenderedView(inputEl.value));

$("btn-sanitize").addEventListener("click", () => {
  const res = sanitizeText(inputEl.value);
  if (!res.changed) {
    showToast("文本已干净，无需净化。");
    return;
  }
  inputEl.value = res.cleaned;
  runAnalysis();
  showToast(`已完成净化：移除 ${res.removedCount} 个隐形/控制符，替换 ${res.replacedCount} 个同形字/非常规空白。`);
});

$("btn-copy-clean").addEventListener("click", async () => {
  const res = sanitizeText(inputEl.value);
  try {
    await navigator.clipboard.writeText(res.cleaned);
    showToast("已复制净化后的纯文本到剪贴板。");
  } catch {
    showToast("剪贴板权限不可用，请手动复制。");
  }
});

$("btn-export-md").addEventListener("click", async () => {
  if (!currentAnalysis) return;
  const md = formatMarkdownReport(currentAnalysis);
  try {
    await navigator.clipboard.writeText(md);
    showToast("已复制 Markdown 审计报告到剪贴板。");
  } catch {
    showToast("剪贴板权限不可用。");
  }
});

$("btn-export-json").addEventListener("click", () => {
  if (!currentAnalysis) return;
  const blob = new Blob([JSON.stringify(currentAnalysis, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "glyph-xray-report.json";
  a.click();
  URL.revokeObjectURL(url);
  showToast("已导出 glyph-xray-report.json");
});

$("btn-clear").addEventListener("click", () => {
  inputEl.value = "";
  spoofToggle.checked = false;
  runAnalysis();
});

// Tabs
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const target = btn.dataset.tab;
    document.querySelectorAll(".tab-btn").forEach((b) => {
      const on = b.dataset.tab === target;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", String(on));
    });
    document.querySelectorAll(".tab-panel").forEach((p) => {
      p.classList.toggle("active", p.id === `panel-${target}`);
    });
  });
});

// Font GSUB Inspector
function renderFontReport(report) {
  $("font-error").classList.add("hidden");
  $("font-result").classList.remove("hidden");

  const fullName = [report.names.family, report.names.subfamily].filter(Boolean).join(" ") || "(未命名)";
  $("font-name").textContent = fullName;
  $("font-format").textContent = report.format;
  $("font-size").textContent = `${(report.byteLength / 1024).toFixed(1)} KB / ${report.numTables} 表`;
  $("font-glyphs").textContent = report.numGlyphs !== null ? String(report.numGlyphs) : "N/A";
  $("font-lookups").textContent = report.gsub ? String(report.gsub.totalLookups) : "无 GSUB";

  const riskBadge = $("font-risk-badge");
  const summaryEl = $("font-summary");
  const scriptsEl = $("font-scripts");
  const featuresEl = $("font-features");
  const lookupsTbody = $("font-lookups-tbody");
  const tablesTbody = $("font-tables-tbody");

  featuresEl.innerHTML = "";
  lookupsTbody.innerHTML = "";
  tablesTbody.innerHTML = "";

  if (!report.gsub) {
    riskBadge.textContent = "无 GSUB 表";
    riskBadge.className = "badge ok";
    summaryEl.textContent = "该字体不包含 OpenType GSUB 替换表，无法通过连字规则改写文本外观。";
    scriptsEl.textContent = "—";
    lookupsTbody.innerHTML = '<tr><td colspan="3" class="empty-cell">无 GSUB 查找表</td></tr>';
  } else {
    const g = report.gsub;
    if (g.assessment === "attention") {
      riskBadge.textContent = "具备完整连字 + 上下文重写能力";
      riskBadge.className = "badge warn";
    } else if (g.assessment === "notice") {
      riskBadge.textContent = "包含连字/替换特性";
      riskBadge.className = "badge notice";
    } else {
      riskBadge.textContent = "低风险";
      riskBadge.className = "badge ok";
    }
    summaryEl.textContent = g.summary;
    scriptsEl.textContent = g.scripts.length ? g.scripts.join(", ") : "(空)";

    if (g.features.length === 0) {
      featuresEl.textContent = "(无 Feature)";
    } else {
      for (const feat of g.features) {
        const span = document.createElement("span");
        span.className = feat.isLigatureRelated ? "feat-tag hot" : "feat-tag";
        span.textContent = `${feat.tag} (${feat.lookupCount})`;
        featuresEl.appendChild(span);
      }
    }

    if (g.lookupTypes.length === 0) {
      lookupsTbody.innerHTML = '<tr><td colspan="3" class="empty-cell">0 条 Lookup</td></tr>';
    } else {
      for (const lt of g.lookupTypes) {
        const tr = document.createElement("tr");
        tr.innerHTML = `<td class="mono"></td><td></td><td class="mono"></td>`;
        tr.children[0].textContent = `Type ${lt.type}`;
        tr.children[1].textContent = lt.name;
        tr.children[2].textContent = String(lt.count);
        lookupsTbody.appendChild(tr);
      }
    }
  }

  for (const t of report.tables) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td class="mono"></td><td class="mono"></td><td class="mono"></td>`;
    tr.children[0].textContent = t.tag;
    tr.children[1].textContent = `0x${t.offset.toString(16).toUpperCase()}`;
    tr.children[2].textContent = String(t.length);
    tablesTbody.appendChild(tr);
  }
}

function handleFontBuffer(buf) {
  try {
    const report = inspectFontBuffer(buf);
    renderFontReport(report);
  } catch (err) {
    $("font-result").classList.add("hidden");
    const errEl = $("font-error");
    errEl.textContent = `解析失败：${err.message}`;
    errEl.classList.remove("hidden");
  }
}

const dropzone = $("dropzone");
const fileInput = $("font-file");

dropzone.addEventListener("click", () => fileInput.click());
dropzone.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    fileInput.click();
  }
});
dropzone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropzone.classList.add("dragover");
});
dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
dropzone.addEventListener("drop", async (e) => {
  e.preventDefault();
  dropzone.classList.remove("dragover");
  const file = e.dataTransfer?.files?.[0];
  if (file) handleFontBuffer(await file.arrayBuffer());
});
fileInput.addEventListener("change", async () => {
  const file = fileInput.files?.[0];
  if (file) handleFontBuffer(await file.arrayBuffer());
});

$("btn-demo-font").addEventListener("click", () => {
  handleFontBuffer(buildDemoFontBuffer());
});

// Initialize with first preset
inputEl.value = PRESETS[0].text;
runAnalysis();
