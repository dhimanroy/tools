'use strict';
/* =====================================================================
   plotStudio — zero-backend figure composer
   ===================================================================== */

// ---------------------------------------------------------------- constants
const EX_RATIO = 0.5;      // 1ex = 0.5em (MathJax default metric)
const EXPX = 48;           // intrinsic px per ex when rasterising SVG (oversampled; drawn scaled)
const NUDGE = 0.004, NUDGE_BIG = 0.02;
const FONT_STACK = {
  'Inter': "Inter, system-ui, sans-serif",
  'Helvetica': "Helvetica, Arial, sans-serif",
  'Times': "'Tinos', 'Times New Roman', Times, 'STIX Two Text', serif",
  'Latin Modern': "'Latin Modern Roman', 'CMU Serif', 'Times New Roman', serif",
  'JetBrains Mono': "'JetBrains Mono', ui-monospace, monospace",
};
const DASHES = ['solid', 'dashed', 'dotted', 'dashdot'];
const FITS = ['contain', 'cover', 'stretch'];
const TYPES = ['arrow', 'callout', 'swatch', 'badge', 'shape'];
const TYPE_ICON = { arrow: '↗', callout: 'T', swatch: '━', badge: '▭', shape: '⬔' };
const PICK_ICON = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M10.5 2.5l3 3-1.6 1.6-3-3 1.6-1.6z"/><path d="M9.7 6.3L4.2 11.8l-1.7.7.7-1.7 5.5-5.5"/><path d="M7.5 4.5l4 4"/></svg>';
const SHAPES = ['rect', 'ellipse'];
const IMG_RE = /\.(png|jpe?g|webp)$/i;
const SPEC_RE = /\.(ya?ml|json)$/i;
const DEFAULT_LAYOUT = { rows: 1, cols: 1, width: 820, height: 660, margin: 36, colGap: 24, rowGap: 24, backgroundColor: '#ffffff' };
const DEFAULTS = {
  arrow: { x1: 0.40, y1: 0.40, x2: 0.50, y2: 0.47, color: '#dc2626', width: 2.2, headSize: 20, headAngle: 15, dash: 'solid' },
  callout: {
    text: '$Re_\\tau$', x: 0.42, y: 0.42, fontSize: 24, fontFamily: 'Times', color: '#0f172a', bold: false, italic: false,
    boxEnabled: true, boxColor: '#ffffff', boxBorderColor: '#94a3b8', boxBorderWidth: 1, boxRadius: 4, boxPadding: 5
  },
  swatch: { x1: 0.44, y1: 0.50, x2: 0.49, y2: 0.50, color: '#2563eb', width: 3, dash: 'solid' },
  badge: {
    label: 'a) Panel', x: 0.44, y: 0.44, w: 0.20, h: 0.034, fillColor: '#ffffff', strokeColor: '#0f172a', strokeWidth: 1,
    textColor: '#0f172a', fontSize: 14, fontFamily: 'Times', bold: false, italic: false, padding: 6, radius: 3
  },
  shape: {
    shape: 'rect', x: 0.35, y: 0.35, w: 0.22, h: 0.16, fillColor: '#38bdf8', fillOpacity: 0.18, strokeColor: '#0284c7',
    strokeWidth: 2, dash: 'solid', radius: 0
  },
};

// ---------------------------------------------------------------- utils
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clone = o => JSON.parse(JSON.stringify(o));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const uid = t => `ann_${t}_${Math.random().toString(36).slice(2, 7)}`;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = v => (typeof v === 'number' && isFinite(v)) ? String(+v.toFixed(4)) : v;
const isHex = v => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v);
const toHex = v => /^#[0-9a-f]{6}$/i.test(v) ? v : (/^#[0-9a-f]{3}$/i.test(v) ? '#' + [...v.slice(1)].map(c => c + c).join('') : '#000000');
const safeName = n => (String(n || 'figure').trim().replace(/\.(ya?ml|json)$/i, '').replace(/[^\w.\-]+/g, '_') || 'figure');
const isTransparent = c => !c || c === 'transparent' || c === 'none';
const roundDeep = o => Array.isArray(o) ? o.map(roundDeep) : (o && typeof o === 'object')
  ? Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('_')).map(([k, v]) => [k, roundDeep(v)]))
  : (typeof o === 'number' ? +o.toFixed(4) : o);

function toast(msg, kind = '') {
  const t = document.createElement('div'); t.className = 'toast ' + kind; t.textContent = msg;
  $('#toasts').appendChild(t); setTimeout(() => t.remove(), kind === 'err' ? 6000 : 3200);
}
function log(msg, kind = '') {
  const el = $('#log'); const d = document.createElement('div'); d.className = kind;
  d.textContent = `${new Date().toLocaleTimeString([], { hour12: false })}  ${msg}`; el.appendChild(d); el.scrollTop = el.scrollHeight;
}

// ---------------------------------------------------------------- YAML / JSON serialization
const Y = {
  dump(o) { return window.jsyaml ? jsyaml.dump(o, { lineWidth: -1, noRefs: true, quotingType: '"' }) : JSON.stringify(o, null, 2); },
  parse(t) { if (window.jsyaml) return jsyaml.load(t); return JSON.parse(t); },
};

// ---------------------------------------------------------------- state
let S = { name: 'figure_01', outputName: 'figure_01.png', _customOut: false, layout: { ...DEFAULT_LAYOUT }, slots: [], annotations: [] };
const PROJ = { figures: [S], cur: 0, fileHandle: null, fileName: 'figure_01.yaml', format: 'yaml', isBundle: false, outputDir: 'output' };
const IMG = new Map();     // relPath -> { src (ImageBitmap|canvas|img), w, h, origin, handle, path, lastModified, size }
let sel = new Set();
let clipboard = [];
let pickColor = null;
const FS = { root: null, ann: null, out: null, specs: [], memSpecs: [], watchTimer: null, busy: false };
const hasFSA = typeof window.showDirectoryPicker === 'function';

function normRelPath(p) {
  const parts = [];
  for (const seg of String(p || '').replace(/\\/g, '/').split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') { if (parts.length && parts[parts.length - 1] !== '..') parts.pop(); }
    else parts.push(seg);
  }
  return parts.join('/');
}
function findImage(ref) {
  if (!ref) return null;
  if (IMG.has(ref)) return IMG.get(ref);
  const nr = normRelPath(ref);
  if (IMG.has(nr)) return IMG.get(nr);
  for (const im of IMG.values()) {
    const ip = normRelPath(im.path);
    if (ip === nr || ip.endsWith('/' + nr)) return im;
  }
  const base = nr.split('/').pop();
  if (IMG.has(base)) return IMG.get(base);
  for (const im of IMG.values()) {
    if (normRelPath(im.path).split('/').pop() === base) return im;
  }
  return null;
}
function defaultOutputName(spec) {
  const L = spec.layout;
  const filled = spec.slots.filter(s => s.filename);
  if (L.rows === 1 && L.cols === 1 && filled.length === 1) {
    const base = filled[0].filename.replace(/\\/g, '/').split('/').pop();
    return base.replace(/\.[^.]+$/, '') + '.png';
  }
  return `${safeName(spec.name || 'figure')}_combined.png`;
}
const safeOutName = s => {
  const b = (String(s || '').trim() || 'figure.png').replace(/[<>:"/\\|?*]+/g, '_');
  return /\.png$/i.test(b) ? b : b + '.png';
};

function normAnn(a) {
  if (!a || !DEFAULTS[a.type]) return null;
  const o = Object.assign({ id: '', type: a.type }, clone(DEFAULTS[a.type]), a);
  for (const k of Object.keys(DEFAULTS[a.type])) if (typeof DEFAULTS[a.type][k] === 'number') o[k] = Number(o[k]);
  if (o.headAngle != null) o.headAngle = clamp(o.headAngle, 5, 85);
  if (!DASHES.includes(o.dash) && 'dash' in o) o.dash = 'solid';
  if (o.type === 'shape') {
    if (!SHAPES.includes(o.shape)) o.shape = 'rect';
    o.fillOpacity = clamp(Number.isFinite(o.fillOpacity) ? o.fillOpacity : 0.18, 0, 1);
  }
  if (o.text != null) o.text = String(o.text); if (o.label != null) o.label = String(o.label);
  if (!o.id) o.id = uid(o.type);
  return o;
}
function normSpec(obj, name) {
  obj = obj && typeof obj === 'object' ? obj : {};
  const L = Object.assign({}, DEFAULT_LAYOUT, obj.layout || {});
  for (const k of ['rows', 'cols', 'width', 'height', 'margin', 'colGap', 'rowGap']) L[k] = Number(L[k]);
  for (const k of Object.keys(DEFAULT_LAYOUT)) if (k !== 'backgroundColor' && !isFinite(L[k])) L[k] = DEFAULT_LAYOUT[k];
  L.rows = clamp(Math.round(L.rows), 1, 6); L.cols = clamp(Math.round(L.cols), 1, 6);
  L.width = clamp(L.width, 50, 12000); L.height = clamp(L.height, 50, 12000);
  L.backgroundColor = String(L.backgroundColor || '#ffffff');
  const n = L.rows * L.cols;
  const slots = Array.from({ length: n }, (_, i) => ({ slotIndex: i, filename: '', fitMode: 'contain', scale: 1 }));
  (Array.isArray(obj.slots) ? obj.slots : []).forEach((s, k) => {
    if (!s) return; const i = Number.isInteger(s.slotIndex) ? s.slotIndex : k;
    const sc = Number(s.scale);
    if (i >= 0 && i < n) slots[i] = { slotIndex: i, filename: String(s.filename || ''), fitMode: FITS.includes(s.fitMode) ? s.fitMode : 'contain', scale: isFinite(sc) && sc > 0 ? clamp(sc, 0.05, 10) : 1 };
  });
  const seen = new Set();
  const annotations = (Array.isArray(obj.annotations) ? obj.annotations : []).map(normAnn).filter(Boolean).map(a => {
    if (seen.has(a.id)) a.id = uid(a.type); seen.add(a.id); return a;
  });
  const fig = { name: safeName(name || obj.name || 'figure'), layout: L, slots, annotations };
  fig.outputName = obj.outputName ? safeOutName(obj.outputName) : defaultOutputName(fig);
  fig._customOut = !!obj.outputName;
  return fig;
}
function specToObj(spec) {
  return roundDeep({
    version: '1.0',
    name: spec.name,
    outputName: spec.outputName || defaultOutputName(spec),
    layout: { ...spec.layout },
    slots: spec.slots.filter(s => s.filename).map(s => {
      const o = { slotIndex: s.slotIndex, filename: s.filename, fitMode: s.fitMode };
      if (s.scale != null && Math.abs(s.scale - 1) > 1e-4) o.scale = s.scale;
      return o;
    }),
    annotations: spec.annotations.map(a => { const { id, type, ...rest } = a; return { id, type, ...rest }; }),
  });
}
function serializeProject() {
  const isMulti = PROJ.isBundle || PROJ.figures.length > 1;
  const obj = isMulti
    ? { version: '1.0', outputDir: PROJ.outputDir || 'output', figures: PROJ.figures.map(specToObj) }
    : specToObj(S);
  return PROJ.format === 'json' ? JSON.stringify(obj, null, 2) : Y.dump(obj);
}
function resizeSlots() {
  const n = S.layout.rows * S.layout.cols;
  S.slots = Array.from({ length: n }, (_, i) => S.slots[i] ? { ...S.slots[i], slotIndex: i } : { slotIndex: i, filename: '', fitMode: 'contain' });
}
const getAnn = id => S.annotations.find(a => a.id === id);
const selected = () => S.annotations.filter(a => sel.has(a.id));

// ---------------------------------------------------------------- history
const HIST = { u: [], r: [] };
const snap = () => JSON.stringify({ name: S.name, outputName: S.outputName, _customOut: S._customOut, layout: S.layout, slots: S.slots, annotations: S.annotations });
function pushHistory() {
  const s = snap(); if (HIST.u[HIST.u.length - 1] === s) return;
  HIST.u.push(s); if (HIST.u.length > 250) HIST.u.shift(); HIST.r.length = 0; updateUndoUI();
}
function undo() {
  const cur = snap();
  while (HIST.u.length && HIST.u[HIST.u.length - 1] === cur) HIST.u.pop();
  if (!HIST.u.length) return;
  HIST.r.push(cur); restore(HIST.u.pop());
}
function redo() { if (!HIST.r.length) return; HIST.u.push(snap()); restore(HIST.r.pop()); }
function restore(s) { S = JSON.parse(s); PROJ.figures[PROJ.cur] = S; sel = new Set([...sel].filter(getAnn)); syncAllUI(); }
function updateUndoUI() { $('#btnUndo').disabled = !HIST.u.length; $('#btnRedo').disabled = !HIST.r.length; }

// ---------------------------------------------------------------- grid geometry
function cells(L) {
  const cw = (L.width - 2 * L.margin - (L.cols - 1) * L.colGap) / L.cols;
  const ch = (L.height - 2 * L.margin - (L.rows - 1) * L.rowGap) / L.rows;
  const out = [];
  for (let r = 0; r < L.rows; r++) for (let c = 0; c < L.cols; c++)
    out.push({ x: L.margin + c * (cw + L.colGap), y: L.margin + r * (ch + L.rowGap), w: Math.max(1, cw), h: Math.max(1, ch), r, c });
  return out;
}

/* =====================================================================
   LaTeX: MathJax SVG pipeline + synchronous fallback tokenizer
   ===================================================================== */
let mjReady = false;
const MATH = new Map();
window.__onMathJaxReady = () => {
  mjReady = true; MATH.clear();
  $('#mjStatus').textContent = 'MathJax: ready (SVG)'; $('#mjStatus').style.color = '#34d399';
  if (!sel.size) renderInspector();
  requestRender();
};
window.__onMathJaxFail = () => { $('#mjStatus').textContent = 'MathJax: offline → fallback tokenizer'; $('#mjStatus').style.color = '#fbbf24'; };

function getMath(tex, display, color) {
  if (!mjReady) return null;
  const key = tex + '\u0001' + display + '\u0001' + color;
  let e = MATH.get(key); if (e) return e;
  e = { error: false };
  try {
    const node = MathJax.tex2svg(tex, { display });
    const svg = node.querySelector('svg');
    if (!svg || svg.querySelector('[data-mml-node="merror"]')) throw new Error('TeX error');
    const wEx = parseFloat(svg.getAttribute('width')), hEx = parseFloat(svg.getAttribute('height'));
    if (!(wEx > 0 && hEx > 0)) throw new Error('bad size');
    const vaEx = parseFloat(svg.style.verticalAlign) || 0;
    svg.setAttribute('width', (wEx * EXPX).toFixed(2));
    svg.setAttribute('height', (hEx * EXPX).toFixed(2));
    svg.removeAttribute('style');
    svg.setAttribute('color', color);
    const str = new XMLSerializer().serializeToString(svg).replace(/currentColor/g, color);
    const img = new Image();
    img.onload = () => requestRender();
    img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(str)));
    Object.assign(e, { wEx, hEx, vaEx, img });
  } catch (err) { e.error = true; }
  if (MATH.size > 4000) MATH.delete(MATH.keys().next().value);
  MATH.set(key, e);
  return e;
}

// --- fallback tokenizer: sub/superscripts, greek, accents, common operators ---
const SYM = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ',
  lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', varpi: 'ϖ', rho: 'ρ', varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ', phi: 'ϕ', varphi: 'φ',
  chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  approx: '≈', sim: '∼', simeq: '≃', equiv: '≡', neq: '≠', ne: '≠', leq: '≤', le: '≤', geq: '≥', ge: '≥', ll: '≪', gg: '≫', times: '×', cdot: '·', pm: '±', mp: '∓',
  infty: '∞', partial: '∂', nabla: '∇', propto: '∝', to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒', leftrightarrow: '↔', uparrow: '↑', downarrow: '↓',
  langle: '⟨', rangle: '⟩', ell: 'ℓ', prime: '′', circ: '∘', degree: '°', sum: '∑', int: '∫', oint: '∮', prod: '∏', ldots: '…', cdots: '⋯', dots: '…', in: '∈',
  star: '⋆', ast: '∗', vert: '|', mid: '|', lbrace: '{', rbrace: '}', hbar: 'ℏ', Re: 'ℜ', Im: 'ℑ', forall: '∀', exists: '∃',
  quad: ' ', qquad: '  ', ',': ' ', ';': ' ', ':': ' ', '!': '', ' ': ' ', '%': '%', '$': '$', '{': '{', '}': '}', '_': '_', '&': '&', '#': '#', '|': '‖',
};
const ACCENT = { overline: '̅', bar: '̄', hat: '̂', widehat: '̂', tilde: '̃', widetilde: '̃', vec: '⃗', dot: '̇', ddot: '̈', underline: '̲' };
const UPRIGHT = new Set(['mathrm', 'text', 'textrm', 'textit', 'operatorname', 'mathbf', 'textbf', 'mathsf', 'mathtt', 'mbox', 'rm']);
const IGNORE = new Set(['left', 'right', 'big', 'Big', 'bigg', 'Bigg', 'displaystyle', 'textstyle', 'scriptstyle', 'limits', 'nolimits', 'mathit', 'boldsymbol', 'bm']);

function texRuns(src, level = 0, upright = false, accent = '', out = [], keepSpace = false) {
  let i = 0;
  const group = () => {
    while (src[i] === ' ') i++;
    if (src[i] === '{') {
      let d = 1, j = i + 1;
      while (j < src.length && d) { if (src[j] === '\\') { j += 2; continue; } if (src[j] === '{') d++; else if (src[j] === '}') d--; j++; }
      const g = src.slice(i + 1, j - 1); i = j; return g;
    }
    if (src[i] === '\\') {
      let j = i + 1;
      if (/[a-zA-Z]/.test(src[j] || '')) while (j < src.length && /[a-zA-Z]/.test(src[j])) j++; else j++;
      const g = src.slice(i, j); i = j; return g;
    }
    return src[i++] || '';
  };
  const push = (s, italic) => {
    if (!s) return;
    if (accent) s = [...s].map(c => c === ' ' ? c : c + accent).join('');
    const last = out[out.length - 1];
    if (last && last.level === level && last.italic === italic) last.str += s; else out.push({ str: s, level, italic });
  };
  const wrap = g => (g.replace(/\\[a-zA-Z]+|[{}\s]/g, 'x').length > 1 ? `(${g})` : g);
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\') {
      i++; let name;
      if (/[a-zA-Z]/.test(src[i] || '')) { let j = i; while (j < src.length && /[a-zA-Z]/.test(src[j])) j++; name = src.slice(i, j); i = j; }
      else name = src[i++] || '';
      if (IGNORE.has(name)) { if (name === 'mathit' || name === 'boldsymbol' || name === 'bm') texRuns(group(), level, false, accent, out, keepSpace); continue; }
      if (ACCENT[name]) { texRuns(group(), level, upright, ACCENT[name], out, keepSpace); continue; }
      if (UPRIGHT.has(name)) { texRuns(group(), level, true, accent, out, name.startsWith('text') || name === 'mbox'); continue; }
      if (name === 'frac' || name === 'dfrac' || name === 'tfrac') { const a = group(), b = group(); texRuns(wrap(a), level, upright, accent, out); push('/', false); texRuns(wrap(b), level, upright, accent, out); continue; }
      if (name === 'sqrt') { push('√', false); const a = group(); texRuns(wrap(a).length > 1 ? `(${a})` : a, level, upright, accent, out); continue; }
      if (SYM[name] !== undefined) { const c = SYM[name]; push(c, !upright && /[α-ωϵϑϕϱϖς]/.test(c)); continue; }
      push(name, false); continue;
    }
    if (ch === '^' || ch === '_') { i++; texRuns(group(), level + (ch === '^' ? 1 : -1), upright, accent, out, keepSpace); continue; }
    if (ch === '{') { texRuns(group(), level, upright, accent, out, keepSpace); continue; }
    if (ch === '}') { i++; continue; }
    if (ch === ' ' && !keepSpace) { i++; continue; }
    if (ch === "'") { push('′', false); i++; continue; }
    if (ch === '~') { push(' ', false); i++; continue; }
    if (ch === '-') { push('−', false); i++; continue; }
    push(ch, !upright && /[a-zA-Z]/.test(ch)); i++;
  }
  return out;
}

/* ---------------------------------------------------------------- rich text layout */
const MCTX = document.createElement('canvas').getContext('2d');
const fontStr = (size, bold, italic, family) => `${italic ? 'italic ' : ''}${bold ? 700 : 400} ${size}px ${FONT_STACK[family] || family || FONT_STACK.Times}`;

function parseSegs(text) {
  const out = []; const s = String(text ?? '').replace(/\\\$/g, '\u0000');
  const re = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$([^$]+?)\$/g;
  let last = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ t: 'text', s: s.slice(last, m.index) });
    if (m[1] != null || m[2] != null) out.push({ t: 'math', tex: m[1] ?? m[2], display: true });
    else out.push({ t: 'math', tex: m[3] ?? m[4], display: false });
    last = re.lastIndex;
  }
  if (last < s.length) out.push({ t: 'text', s: s.slice(last) });
  for (const o of out) { if (o.t === 'text') o.s = o.s.replace(/\u0000/g, '$'); else o.tex = o.tex.replace(/\u0000/g, '\\$'); }
  return out;
}
function textItem(ctx, str, fs, bold, italic, family, dy) {
  const font = fontStr(fs, bold, italic, family); ctx.font = font;
  return { k: 't', str, font, dy, w: ctx.measureText(str).width, asc: fs * 0.78 - dy, desc: fs * 0.22 + dy };
}
function mathItems(ctx, seg, o) {
  const e = getMath(seg.tex, seg.display, o.color);
  if (e && !e.error) {
    const ex = o.fs * EX_RATIO, w = e.wEx * ex, h = e.hEx * ex, below = -e.vaEx * ex;
    const pad = seg.display ? o.fs * 0.2 : 0;
    return [{ k: 'm', e, x0: pad, w: w + 2 * pad, iw: w, h, asc: h - below, desc: below }];
  }
  // fallback tokens
  return texRuns(seg.tex).map(r => {
    const lv = clamp(r.level, -2, 2), f = Math.pow(0.7, Math.abs(lv)), fs = o.fs * f;
    const dy = lv > 0 ? -o.fs * 0.36 * lv : lv < 0 ? o.fs * 0.17 * -lv : 0;
    return textItem(ctx, r.str, fs, o.bold, r.italic, 'Times', dy);
  });
}
function parseStyledRuns(str, baseBold, baseItalic) {
  const runs = [];
  let b = 0, it = 0;
  for (const tok of str.split(/(<\/?(?:i|em|b|strong)>)/gi)) {
    if (!tok) continue;
    const low = tok.toLowerCase();
    if (low === '<i>' || low === '<em>') { it++; continue; }
    if (low === '</i>' || low === '</em>') { it = Math.max(0, it - 1); continue; }
    if (low === '<b>' || low === '<strong>') { b++; continue; }
    if (low === '</b>' || low === '</strong>') { b = Math.max(0, b - 1); continue; }
    runs.push({ str: tok, bold: baseBold || b > 0, italic: baseItalic || it > 0 });
  }
  return runs;
}
function layoutRich(ctx, text, o) {
  ctx.save();
  const lines = [[]];
  for (const seg of parseSegs(text)) {
    if (seg.t === 'text') {
      seg.s.split('\n').forEach((p, k) => {
        if (k > 0) lines.push([]);
        if (p) for (const r of parseStyledRuns(p, o.bold, o.italic)) lines[lines.length - 1].push(textItem(ctx, r.str, o.fs, r.bold, r.italic, o.family, 0));
      });
    } else lines[lines.length - 1].push(...mathItems(ctx, seg, o));
  }
  ctx.restore();
  const gap = o.fs * 0.22; let W = 0, H = 0;
  const L = lines.map((items, k) => {
    let w = 0, asc = o.fs * 0.78, desc = o.fs * 0.22;
    for (const it of items) { w += it.w; asc = Math.max(asc, it.asc); desc = Math.max(desc, it.desc); }
    W = Math.max(W, w); H += asc + desc + (k ? gap : 0);
    return { items, w, asc, desc };
  });
  return { w: W, h: H, lines: L, gap };
}
function drawRich(ctx, lay, x, y, color) {
  ctx.save(); ctx.fillStyle = color; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  let cy = y;
  lay.lines.forEach((ln, k) => {
    if (k) cy += lay.gap;
    const base = cy + ln.asc; let cx = x;
    for (const it of ln.items) {
      if (it.k === 't') { ctx.font = it.font; ctx.fillText(it.str, cx, base + it.dy); }
      else { const img = it.e.img; if (img && img.complete && img.naturalWidth) ctx.drawImage(img, cx + it.x0, base - it.asc, it.iw, it.h); }
      cx += it.w;
    }
    cy += ln.asc + ln.desc;
  });
  ctx.restore();
}

/* =====================================================================
   Figure renderer (shared by editor + export)
   ===================================================================== */
function setDash(ctx, dash, w) {
  const u = Math.max(w, 1); ctx.lineCap = 'butt';
  switch (dash) {
    case 'dashed': ctx.setLineDash([5 * u, 3 * u]); break;
    case 'dotted': ctx.setLineDash([0.001, 2.4 * u]); ctx.lineCap = 'round'; break;
    case 'dashdot': ctx.setLineDash([6 * u, 2.6 * u, 0.001, 2.6 * u]); ctx.lineCap = 'round'; break;
    default: ctx.setLineDash([]);
  }
}
function rrect(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function calloutMetrics(ctx, a, s) {
  const lay = layoutRich(ctx, a.text, { fs: a.fontSize * s, bold: a.bold, italic: a.italic, family: a.fontFamily, color: a.color });
  const pad = (a.boxEnabled ? a.boxPadding : 0) * s;
  return { lay, pad, bw: lay.w + 2 * pad, bh: lay.h + 2 * pad };
}
function drawAnn(ctx, a, L, s) {
  const W = L.width * s, H = L.height * s;
  ctx.save();
  if (a.type === 'arrow' || a.type === 'swatch') {
    const X1 = a.x1 * W, Y1 = a.y1 * H, X2 = a.x2 * W, Y2 = a.y2 * H;
    const dx = X2 - X1, dy = Y2 - Y1, len = Math.hypot(dx, dy);
    const lw = a.width * s; let ex = X2, ey = Y2;
    let head = null;
    if (a.type === 'arrow' && a.headSize > 0 && len > 1e-6) {
      const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
      const th = clamp(a.headAngle, 5, 85) * Math.PI / 180, Lh = a.headSize * s;
      const back = Lh * Math.cos(th), half = Lh * Math.sin(th);
      head = [[X2, Y2], [X2 - ux * back + nx * half, Y2 - uy * back + ny * half], [X2 - ux * back - nx * half, Y2 - uy * back - ny * half]];
      const cut = Math.min(back * 0.9, len); ex = X2 - ux * cut; ey = Y2 - uy * cut;
    }
    ctx.strokeStyle = a.color; ctx.lineWidth = lw; setDash(ctx, a.dash, lw); ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(X1, Y1); ctx.lineTo(ex, ey); ctx.stroke();
    if (head) {
      ctx.setLineDash([]); ctx.fillStyle = a.color; ctx.lineWidth = Math.min(lw, a.headSize * s * 0.15);
      ctx.beginPath(); ctx.moveTo(...head[0]); ctx.lineTo(...head[1]); ctx.lineTo(...head[2]); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
  } else if (a.type === 'callout') {
    const m = calloutMetrics(ctx, a, s), X = a.x * W, Y = a.y * H;
    if (a.boxEnabled) {
      rrect(ctx, X, Y, m.bw, m.bh, a.boxRadius * s);
      if (!isTransparent(a.boxColor)) { ctx.fillStyle = a.boxColor; ctx.fill(); }
      if (a.boxBorderWidth > 0 && !isTransparent(a.boxBorderColor)) { ctx.strokeStyle = a.boxBorderColor; ctx.lineWidth = a.boxBorderWidth * s; ctx.stroke(); }
    }
    drawRich(ctx, m.lay, X + m.pad, Y + m.pad, a.color);
  } else if (a.type === 'badge') {
    const X = a.x * W, Y = a.y * H, bw = a.w * W, bh = a.h * H;
    rrect(ctx, X, Y, bw, bh, a.radius * s);
    if (!isTransparent(a.fillColor)) { ctx.fillStyle = a.fillColor; ctx.fill(); }
    if (a.strokeWidth > 0 && !isTransparent(a.strokeColor)) { ctx.strokeStyle = a.strokeColor; ctx.lineWidth = a.strokeWidth * s; ctx.stroke(); }
    const lay = layoutRich(ctx, a.label, { fs: a.fontSize * s, bold: a.bold, italic: a.italic, family: a.fontFamily, color: a.textColor });
    drawRich(ctx, lay, X + a.padding * s, Y + (bh - lay.h) / 2, a.textColor);
  } else if (a.type === 'shape') {
    const X = a.x * W, Y = a.y * H, bw = a.w * W, bh = a.h * H;
    if (a.shape === 'ellipse') {
      ctx.beginPath(); ctx.ellipse(X + bw / 2, Y + bh / 2, Math.max(0, bw / 2), Math.max(0, bh / 2), 0, 0, Math.PI * 2);
    } else {
      rrect(ctx, X, Y, bw, bh, (a.radius || 0) * s);
    }
    const op = clamp(a.fillOpacity ?? 1, 0, 1);
    if (op > 0 && !isTransparent(a.fillColor)) {
      ctx.save(); ctx.globalAlpha *= op; ctx.fillStyle = a.fillColor; ctx.fill(); ctx.restore();
    }
    if (a.strokeWidth > 0 && !isTransparent(a.strokeColor)) {
      ctx.strokeStyle = a.strokeColor; ctx.lineWidth = a.strokeWidth * s; setDash(ctx, a.dash, a.strokeWidth * s); ctx.stroke();
    }
  }
  ctx.restore();
}
function drawFit(ctx, im, c, slot, s) {
  const dx = c.x * s, dy = c.y * s, dw = c.w * s, dh = c.h * s;
  const fit = slot.fitMode || 'contain', sc = clamp(slot.scale ?? 1, 0.05, 10);
  ctx.save(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  let w, h;
  if (fit === 'stretch') { w = dw * sc; h = dh * sc; }
  else {
    const r = fit === 'cover' ? Math.max(dw / im.w, dh / im.h) : Math.min(dw / im.w, dh / im.h);
    w = im.w * r * sc; h = im.h * r * sc;
  }
  if (fit === 'cover' || sc !== 1) { ctx.beginPath(); ctx.rect(dx, dy, dw, dh); ctx.clip(); }
  ctx.drawImage(im.src, dx + (dw - w) / 2, dy + (dh - h) / 2, w, h);
  ctx.restore();
}
function drawFigure(ctx, spec, s, editor) {
  const L = spec.layout;
  ctx.save();
  if (!isTransparent(L.backgroundColor)) { ctx.fillStyle = L.backgroundColor; ctx.fillRect(0, 0, L.width * s, L.height * s); }
  cells(L).forEach((c, i) => {
    const slot = spec.slots[i]; const im = slot && slot.filename && findImage(slot.filename);
    if (im) drawFit(ctx, im, c, slot, s);
    else if (editor && showGuides) {
      ctx.save(); ctx.strokeStyle = slot && slot.filename ? '#ef4444' : '#94a3b8'; ctx.setLineDash([6 * s / zoom, 4 * s / zoom]);
      ctx.lineWidth = s / zoom; ctx.strokeRect(c.x * s + .5, c.y * s + .5, c.w * s - 1, c.h * s - 1);
      ctx.fillStyle = slot && slot.filename ? '#ef4444' : '#94a3b8'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `600 ${13 * s / zoom}px Inter, sans-serif`;
      ctx.fillText(slot && slot.filename ? `⚠ missing: ${slot.filename}` : `Slot R${c.r + 1}C${c.c + 1} — drop a PNG`, (c.x + c.w / 2) * s, (c.y + c.h / 2) * s);
      ctx.restore();
    }
  });
  for (const a of spec.annotations) drawAnn(ctx, a, L, s);
  ctx.restore();
}

/* ---------------------------------------------------------------- geometry of annotations (figure px, scale 1) */
function annBoxPx(a) {
  const W = S.layout.width, H = S.layout.height;
  switch (a.type) {
    case 'arrow': case 'swatch':
      return { x0: Math.min(a.x1, a.x2) * W, y0: Math.min(a.y1, a.y2) * H, x1: Math.max(a.x1, a.x2) * W, y1: Math.max(a.y1, a.y2) * H };
    case 'callout': { const m = calloutMetrics(MCTX, a, 1); return { x0: a.x * W, y0: a.y * H, x1: a.x * W + m.bw, y1: a.y * H + m.bh }; }
    case 'badge': case 'shape': return { x0: a.x * W, y0: a.y * H, x1: (a.x + a.w) * W, y1: (a.y + a.h) * H };
  }
}
function annBoxN(a) { const b = annBoxPx(a), W = S.layout.width, H = S.layout.height; return { x0: b.x0 / W, y0: b.y0 / H, x1: b.x1 / W, y1: b.y1 / H }; }
function segDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / l2, 0, 1) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
function hitAnn(a, p, tol) {
  const W = S.layout.width, H = S.layout.height;
  if (a.type === 'arrow' || a.type === 'swatch')
    return segDist(p, { x: a.x1 * W, y: a.y1 * H }, { x: a.x2 * W, y: a.y2 * H }) <= tol + a.width / 2 + (a.type === 'arrow' ? a.headSize * 0.3 : 0);
  if (a.type === 'shape' && a.shape === 'ellipse') {
    const rx = (a.w * W) / 2 + tol, ry = (a.h * H) / 2 + tol, cx = (a.x + a.w / 2) * W, cy = (a.y + a.h / 2) * H;
    return rx > 0 && ry > 0 && ((p.x - cx) / rx) ** 2 + ((p.y - cy) / ry) ** 2 <= 1;
  }
  const b = annBoxPx(a); return p.x >= b.x0 - tol && p.x <= b.x1 + tol && p.y >= b.y0 - tol && p.y <= b.y1 + tol;
}
function hitTest(p, tol) { for (let i = S.annotations.length - 1; i >= 0; i--) if (hitAnn(S.annotations[i], p, tol)) return S.annotations[i]; return null; }
function handlesOf(a) {
  const W = S.layout.width, H = S.layout.height;
  if (a.type === 'arrow' || a.type === 'swatch') return [{ h: 'p1', x: a.x1 * W, y: a.y1 * H }, { h: 'p2', x: a.x2 * W, y: a.y2 * H }];
  if (a.type === 'badge' || a.type === 'shape') return [{ h: 'br', x: (a.x + a.w) * W, y: (a.y + a.h) * H }];
  return [];
}
function translate(a, dx, dy) {
  if (a.type === 'arrow' || a.type === 'swatch') { a.x1 += dx; a.x2 += dx; a.y1 += dy; a.y2 += dy; }
  else { a.x += dx; a.y += dy; }
}

/* =====================================================================
   Align & distribute (PowerPoint semantics; group bounding box)
   ===================================================================== */
function align(mode) {
  const items = selected(); if (items.length < 2) return toast('Select at least 2 objects to align', 'warn');
  pushHistory();
  const B = items.map(a => ({ a, b: annBoxN(a) }));
  const minX = Math.min(...B.map(o => o.b.x0)), maxX = Math.max(...B.map(o => o.b.x1));
  const minY = Math.min(...B.map(o => o.b.y0)), maxY = Math.max(...B.map(o => o.b.y1));
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  for (const { a, b } of B) {
    let dx = 0, dy = 0;
    switch (mode) {
      case 'left': dx = minX - b.x0; break;
      case 'center': dx = cx - (b.x0 + b.x1) / 2; break;
      case 'right': dx = maxX - b.x1; break;
      case 'top': dy = minY - b.y0; break;
      case 'middle': dy = cy - (b.y0 + b.y1) / 2; break;
      case 'bottom': dy = maxY - b.y1; break;
    }
    translate(a, dx, dy);
  }
  onStateChanged();
}
function distribute(axis) {
  const items = selected(); if (items.length < 3) return toast('Select at least 3 objects to distribute', 'warn');
  pushHistory();
  const k0 = axis === 'h' ? 'x0' : 'y0', k1 = axis === 'h' ? 'x1' : 'y1';
  const B = items.map(a => ({ a, b: annBoxN(a) })).sort((p, q) => (p.b[k0] + p.b[k1]) - (q.b[k0] + q.b[k1]));
  const start = Math.min(...B.map(o => o.b[k0])), end = Math.max(...B.map(o => o.b[k1]));
  const total = B.reduce((s, o) => s + (o.b[k1] - o.b[k0]), 0);
  const gap = (end - start - total) / (B.length - 1);
  let pos = start;
  for (const { a, b } of B) {
    const d = pos - b[k0];
    axis === 'h' ? translate(a, d, 0) : translate(a, 0, d);
    pos += (b[k1] - b[k0]) + gap;
  }
  onStateChanged();
}

/* =====================================================================
   Editor canvas: render loop, zoom, interaction
   ===================================================================== */
const canvas = $('#cv'), cctx = canvas.getContext('2d');
let zoom = 1, zoomFit = true, rafPending = false, showGuides = true, drag = null, hoverId = null;

function requestRender() { if (!rafPending) { rafPending = true; requestAnimationFrame(() => { rafPending = false; renderEditor(); }); } }
function renderEditor() {
  const L = S.layout, dpr = window.devicePixelRatio || 1, s = zoom * dpr;
  const w = Math.max(1, Math.round(L.width * s)), h = Math.max(1, Math.round(L.height * s));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  canvas.style.width = (L.width * zoom) + 'px'; canvas.style.height = (L.height * zoom) + 'px';
  cctx.setTransform(1, 0, 0, 1, 0, 0); cctx.clearRect(0, 0, w, h);
  drawFigure(cctx, S, s, true);
  drawOverlay(cctx, s, dpr);
  $('#zoomLbl').textContent = Math.round(zoom * 100) + '%';
}
function drawOverlay(ctx, s, dpr) {
  ctx.save();
  const px = dpr; // one screen pixel
  const items = selected();
  for (const a of S.annotations) {
    const isSel = sel.has(a.id); if (!isSel && a.id !== hoverId) continue;
    const b = annBoxPx(a), pad = 4 / zoom;
    ctx.strokeStyle = isSel ? '#38bdf8' : 'rgba(56,189,248,.55)'; ctx.lineWidth = 1.25 * px;
    ctx.setLineDash(isSel ? [5 * px, 3 * px] : [2 * px, 3 * px]);
    ctx.strokeRect((b.x0 - pad) * s, (b.y0 - pad) * s, (b.x1 - b.x0 + 2 * pad) * s, (b.y1 - b.y0 + 2 * pad) * s);
  }
  if (items.length > 1) {
    const bs = items.map(annBoxPx);
    const x0 = Math.min(...bs.map(b => b.x0)), y0 = Math.min(...bs.map(b => b.y0)), x1 = Math.max(...bs.map(b => b.x1)), y1 = Math.max(...bs.map(b => b.y1));
    const pad = 9 / zoom;
    ctx.strokeStyle = 'rgba(245,158,11,.8)'; ctx.setLineDash([2 * px, 4 * px]); ctx.lineWidth = px;
    ctx.strokeRect((x0 - pad) * s, (y0 - pad) * s, (x1 - x0 + 2 * pad) * s, (y1 - y0 + 2 * pad) * s);
  }
  if (items.length === 1) {
    ctx.setLineDash([]);
    for (const hd of handlesOf(items[0])) {
      ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#0284c7'; ctx.lineWidth = 2 * px;
      ctx.beginPath();
      if (hd.h === 'br') ctx.rect(hd.x * s - 5 * px, hd.y * s - 5 * px, 10 * px, 10 * px);
      else ctx.arc(hd.x * s, hd.y * s, 5.5 * px, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
    }
  }
  if (drag && drag.mode === 'marquee') {
    const r = normRect(drag.start, drag.cur);
    ctx.setLineDash([4 * px, 3 * px]); ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = px; ctx.fillStyle = 'rgba(56,189,248,.10)';
    ctx.fillRect(r.x0 * s, r.y0 * s, (r.x1 - r.x0) * s, (r.y1 - r.y0) * s);
    ctx.strokeRect(r.x0 * s, r.y0 * s, (r.x1 - r.x0) * s, (r.y1 - r.y0) * s);
  }
  if (pickColor && pickColor.cx != null) {
    const cx = pickColor.cx, cy = pickColor.cy, N = 9, cell = 9 * px, sz = N * cell, half = Math.floor(N / 2);
    const lx = cx + sz + 18 * px < canvas.width ? cx + 16 * px : Math.max(6 * px, cx - sz - 16 * px);
    const ly = cy - sz - 24 * px > 6 * px ? cy - sz - 16 * px : Math.min(canvas.height - sz - 26 * px, cy + 16 * px);
    ctx.save();
    ctx.fillStyle = '#0f172a'; ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.5 * px;
    rrect(ctx, lx - 2 * px, ly - 2 * px, sz + 4 * px, sz + 4 * px, 6 * px); ctx.fill(); ctx.stroke();
    ctx.save(); rrect(ctx, lx, ly, sz, sz, 4 * px); ctx.clip();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(canvas, cx - half, cy - half, N, N, lx, ly, sz, sz);
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = px;
    ctx.strokeRect(lx + half * cell, ly + half * cell, cell, cell);
    ctx.strokeStyle = 'rgba(15,23,42,.85)';
    ctx.strokeRect(lx + half * cell + px, ly + half * cell + px, cell - 2 * px, cell - 2 * px);
    ctx.restore();
    if (pickColor.hex) {
      ctx.font = `600 ${11 * px}px "JetBrains Mono", monospace`;
      const tw = ctx.measureText(pickColor.hex).width + 22 * px, ph = 20 * px, py = ly + sz + 4 * px;
      ctx.fillStyle = '#0f172a'; ctx.strokeStyle = '#334155'; ctx.lineWidth = px;
      rrect(ctx, lx, py, tw, ph, 4 * px); ctx.fill(); ctx.stroke();
      ctx.fillStyle = pickColor.hex; ctx.fillRect(lx + 5 * px, py + 5 * px, 10 * px, 10 * px);
      ctx.fillStyle = '#f1f5f9'; ctx.textBaseline = 'middle'; ctx.fillText(pickColor.hex, lx + 19 * px, py + ph / 2);
    }
    ctx.restore();
  }
  ctx.restore();
}
const normRect = (a, b) => ({ x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) });

function setZoom(z, fit = false) {
  zoomFit = fit; zoom = clamp(z, 0.05, 8); requestRender();
}
function fitZoom() {
  const vp = $('#viewport');
  setZoom(Math.min((vp.clientWidth - 56) / S.layout.width, (vp.clientHeight - 56) / S.layout.height), true);
}
new ResizeObserver(() => { if (zoomFit) fitZoom(); }).observe($('#viewport'));
$('#zoomIn').onclick = () => setZoom(zoom * 1.2);
$('#zoomOut').onclick = () => setZoom(zoom / 1.2);
$('#zoomLbl').onclick = fitZoom;
$('#zoom100').onclick = () => setZoom(1);
$('#viewport').addEventListener('wheel', e => {
  if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault();
  setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
}, { passive: false });
$('#showGuides').onchange = e => { showGuides = e.target.checked; requestRender(); };

function toFig(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width * S.layout.width, y: (e.clientY - r.top) / r.height * S.layout.height };
}
const pxTol = () => 6 / (canvas.getBoundingClientRect().width / S.layout.width);

canvas.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  if (pickColor) {
    e.preventDefault();
    const hex = sampleCanvasHex(e);
    if (pickColor.bg) {
      pushHistory(); S.layout.backgroundColor = hex; syncLayoutUI();
    } else if (pickColor.flow) {
      DEFAULTS.swatch.color = hex; DEFAULTS.arrow.color = hex;
      $('#btnPickFlow').style.borderColor = hex;
    } else {
      pushHistory();
      if (pickColor.multi) {
        for (const a of selected()) { if ('color' in a) a.color = hex; if ('textColor' in a) a.textColor = hex; }
      } else {
        const a = selected()[0];
        if (a) a[pickColor.key] = hex;
      }
    }
    stopColorPick();
    onStateChanged();
    toast('Picked ' + hex, 'ok');
    return;
  }
  canvas.setPointerCapture(e.pointerId);
  const p = toFig(e), tol = pxTol(), additive = e.shiftKey || e.metaKey || e.ctrlKey;
  if (sel.size === 1 && !additive) {
    const a = selected()[0];
    const hd = handlesOf(a).find(h => Math.hypot(h.x - p.x, h.y - p.y) <= tol * 1.6);
    if (hd) { pushHistory(); drag = { mode: 'handle', id: a.id, handle: hd.h }; return; }
  }
  const hit = hitTest(p, tol);
  if (hit) {
    if (additive) {
      sel.has(hit.id) ? sel.delete(hit.id) : sel.add(hit.id); selectionChanged();
      if (!sel.has(hit.id)) { drag = null; return; }
    } else if (!sel.has(hit.id)) { sel = new Set([hit.id]); selectionChanged(); }
    pushHistory();
    drag = { mode: 'move', start: p, orig: new Map(selected().map(a => [a.id, clone(a)])) };
  } else {
    if (!additive && sel.size) { sel.clear(); selectionChanged(); }
    drag = { mode: 'marquee', start: p, cur: p, base: new Set(sel) };
  }
});
canvas.addEventListener('pointermove', e => {
  if (pickColor) {
    const hex = sampleCanvasHex(e);
    canvas.style.cursor = 'crosshair';
    $('#cursorPos').innerHTML = `<span style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${hex};border:1px solid #475569;vertical-align:-1px;margin-right:4px"></span>${hex} · click to pick`;
    requestRender();
    return;
  }
  const p = toFig(e);
  $('#cursorPos').textContent = `x ${(p.x / S.layout.width).toFixed(3)}  y ${(p.y / S.layout.height).toFixed(3)}`;
  if (!drag) {
    const tol = pxTol(); let cur = 'default';
    if (sel.size === 1) { const hd = handlesOf(selected()[0]).find(h => Math.hypot(h.x - p.x, h.y - p.y) <= tol * 1.6); if (hd) cur = hd.h === 'br' ? 'nwse-resize' : 'crosshair'; }
    const hit = hitTest(p, tol);
    if (cur === 'default' && hit) cur = 'move';
    canvas.style.cursor = cur;
    const nh = hit ? hit.id : null; if (nh !== hoverId) { hoverId = nh; requestRender(); }
    return;
  }
  const W = S.layout.width, H = S.layout.height;
  if (drag.mode === 'move') {
    let dx = (p.x - drag.start.x) / W, dy = (p.y - drag.start.y) / H;
    if (e.shiftKey) { if (Math.abs(dx * W) > Math.abs(dy * H)) dy = 0; else dx = 0; }
    for (const [id, o] of drag.orig) { const a = getAnn(id); if (!a) continue; Object.assign(a, o); translate(a, dx, dy); }
    onStateChanged({ light: true });
  } else if (drag.mode === 'handle') {
    const a = getAnn(drag.id); if (!a) return;
    let nx = p.x / W, ny = p.y / H;
    if (drag.handle === 'br') {
      if (e.shiftKey && a.type === 'shape') {
        const side = Math.max(0.005 * W, (nx - a.x) * W, (ny - a.y) * H);
        a.w = side / W; a.h = side / H;
      } else { a.w = Math.max(0.005, nx - a.x); a.h = Math.max(0.005, ny - a.y); }
    }
    else {
      const [kx, ky, ox, oy] = drag.handle === 'p1' ? ['x1', 'y1', 'x2', 'y2'] : ['x2', 'y2', 'x1', 'y1'];
      if (e.shiftKey) { // snap to 15° increments
        const ang = Math.atan2((ny - a[oy]) * H, (nx - a[ox]) * W), len = Math.hypot((ny - a[oy]) * H, (nx - a[ox]) * W);
        const sn = Math.round(ang / (Math.PI / 12)) * (Math.PI / 12);
        nx = a[ox] + Math.cos(sn) * len / W; ny = a[oy] + Math.sin(sn) * len / H;
      }
      a[kx] = nx; a[ky] = ny;
    }
    onStateChanged({ light: true });
  } else if (drag.mode === 'marquee') {
    drag.cur = p; const r = normRect(drag.start, p);
    sel = new Set(drag.base);
    for (const a of S.annotations) { const b = annBoxPx(a); if (b.x1 >= r.x0 && b.x0 <= r.x1 && b.y1 >= r.y0 && b.y0 <= r.y1) sel.add(a.id); }
    requestRender();
  }
});
canvas.addEventListener('pointerup', () => {
  if (!drag) return;
  const m = drag.mode; drag = null;
  if (m === 'marquee') selectionChanged(); else onStateChanged();
});
canvas.addEventListener('pointerleave', () => { if (hoverId) { hoverId = null; requestRender(); } });
canvas.addEventListener('dblclick', e => {
  const hit = hitTest(toFig(e), pxTol()); if (!hit) return;
  sel = new Set([hit.id]); selectionChanged(); switchTab('inspector');
  const t = $('#insp-text'); if (t) { t.focus(); t.select(); } else { const f = $('#insp [data-k]'); f && f.focus(); }
});

// drag & drop onto canvas: library thumbnails -> slots; OS files -> images/specs
const vp = $('#viewport');
vp.addEventListener('dragover', e => { e.preventDefault(); vp.classList.add('dropping'); });
vp.addEventListener('dragleave', e => { if (e.target === vp) vp.classList.remove('dropping'); });
vp.addEventListener('drop', async e => {
  e.preventDefault(); vp.classList.remove('dropping');
  const p = toFig(e);
  const idx = cells(S.layout).findIndex(c => p.x >= c.x && p.x <= c.x + c.w && p.y >= c.y && p.y <= c.y + c.h);
  const libName = e.dataTransfer.getData('text/x-plotlayout');
  if (libName) { if (idx >= 0) assignSlot(idx, libName); else toast('Drop onto a grid cell', 'warn'); return; }
  const files = [...e.dataTransfer.files]; if (!files.length) return;
  const imgs = files.filter(f => IMG_RE.test(f.name)), specs = files.filter(f => SPEC_RE.test(f.name));
  for (const f of imgs) await addImageFile(f, { origin: 'memory' });
  if (imgs.length) {
    renderLibrary(); renderSlots();
    if (imgs.length === 1) {
      if (idx >= 0) assignSlot(idx, imgs[0].name);
      else if (S.layout.rows === 1 && S.layout.cols === 1 && !S.slots[0].filename) assignSlot(0, imgs[0].name);
      else requestRender();
    } else requestRender();
    toast(`Loaded ${imgs.length} image(s)`, 'ok');
  }
  if (specs[0]) openSpecText(await specs[0].text(), specs[0].name);
});

/* ---------------------------------------------------------------- keyboard */
document.addEventListener('keydown', e => {
  const t = e.target, typing = t.matches && t.matches('input, textarea, select, [contenteditable]');
  const mod = e.metaKey || e.ctrlKey, k = e.key;
  if (mod && k.toLowerCase() === 's') { e.preventDefault(); saveYaml(); return; }
  if (typing) { if (k === 'Escape') t.blur(); return; }
  if (mod && k.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && k.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (mod && k.toLowerCase() === 'a') { e.preventDefault(); sel = new Set(S.annotations.map(a => a.id)); selectionChanged(); return; }
  if (mod && k.toLowerCase() === 'd') { e.preventDefault(); duplicateSel(); return; }
  if (mod && k.toLowerCase() === 'c') { clipboard = selected().map(clone); return; }
  if (mod && k.toLowerCase() === 'v') { if (clipboard.length) pasteObjs(clipboard); return; }
  if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); deleteSel(); return; }
  if (k === 'Escape') { if (pickColor) { stopColorPick(); return; } sel.clear(); selectionChanged(); return; }
  if (k.startsWith('Arrow') && sel.size) {
    e.preventDefault(); pushHistory();
    const st = e.shiftKey ? NUDGE_BIG : NUDGE;
    const dx = k === 'ArrowLeft' ? -st : k === 'ArrowRight' ? st : 0, dy = k === 'ArrowUp' ? -st : k === 'ArrowDown' ? st : 0;
    selected().forEach(a => translate(a, dx, dy)); onStateChanged(); return;
  }
  if (!mod && !e.altKey) {
    const map = { a: ['arrow'], t: ['callout'], s: ['swatch'], b: ['badge'], r: ['shape', { shape: 'rect' }], o: ['shape', { shape: 'ellipse' }] };
    if (map[k.toLowerCase()]) { addAnnotation(...map[k.toLowerCase()]); return; }
    if (k.toLowerCase() === 'i') { startFlowPick(); return; }
    if (k === '0') fitZoom(); if (k === '+' || k === '=') setZoom(zoom * 1.2); if (k === '-') setZoom(zoom / 1.2);
  }
});

/* =====================================================================
   Annotation CRUD
   ===================================================================== */
let addCascade = 0;
function addAnnotation(type, extra = {}) {
  pushHistory();
  const a = normAnn({ type, ...clone(DEFAULTS[type]), ...extra }); a.id = uid(type);
  const off = (addCascade++ % 6) * 0.02;
  translate(a, off, off);
  S.annotations.push(a); sel = new Set([a.id]);
  onStateChanged({ layers: true }); selectionChanged();
}
function deleteSel() {
  if (!sel.size) return; pushHistory();
  S.annotations = S.annotations.filter(a => !sel.has(a.id)); sel.clear();
  onStateChanged({ layers: true }); selectionChanged();
}
function pasteObjs(objs) {
  pushHistory(); const ids = [];
  for (const o of objs) { const a = clone(o); a.id = uid(a.type); translate(a, 0.02, 0.02); S.annotations.push(a); ids.push(a.id); }
  sel = new Set(ids); onStateChanged({ layers: true }); selectionChanged();
}
function duplicateSel() { if (sel.size) pasteObjs(selected()); }
function zOrder(id, dir) {
  const i = S.annotations.findIndex(a => a.id === id); if (i < 0) return;
  pushHistory(); const [a] = S.annotations.splice(i, 1);
  const j = dir === 'up' ? Math.min(i + 1, S.annotations.length) : dir === 'down' ? Math.max(i - 1, 0) : dir === 'front' ? S.annotations.length : 0;
  S.annotations.splice(j, 0, a); onStateChanged({ layers: true });
}

/* =====================================================================
   State change fan-out
   ===================================================================== */
let yamlTimer = null, thumbTimer = null;
function onStateChanged(opts = {}) {
  requestRender();
  clearTimeout(yamlTimer); yamlTimer = setTimeout(() => refreshYaml(), opts.light ? 250 : 60);
  clearTimeout(thumbTimer); thumbTimer = setTimeout(() => updateActiveThumb(), opts.light ? 300 : 80);
  if (!opts.skipInspector) syncInspector();
  if (opts.layers) renderLayers();
}
function selectionChanged() { if (pickColor) stopColorPick(); renderInspector(); renderLayers(); updateToolbar(); requestRender(); }
function updateToolbar() {
  $$('[data-align]').forEach(b => b.disabled = sel.size < 2);
  $$('[data-dist]').forEach(b => b.disabled = sel.size < 3);
  $('#btnDup').disabled = $('#btnDel').disabled = !sel.size;
}
function syncAllUI(opts = {}) {
  syncLayoutUI(); $('#figName').value = S.name; $('#figOutput').value = S.outputName || defaultOutputName(S);
  $('#outDirInput').value = PROJ.outputDir || 'output';
  renderSlots(); renderLibrary(); renderSpecs(); renderInspector(); renderLayers(); updateToolbar(); updateUndoUI();
  if (!opts.noYaml) refreshYaml(true);
  if (zoomFit) fitZoom(); else requestRender();
}

/* =====================================================================
   Left panel: layout controls, slots, library, specs
   ===================================================================== */
const LY = { lyRows: 'rows', lyCols: 'cols', lyW: 'width', lyH: 'height', lyMargin: 'margin', lyColGap: 'colGap', lyRowGap: 'rowGap' };
function syncLayoutUI() {
  for (const [id, k] of Object.entries(LY)) if (document.activeElement !== $('#' + id)) $('#' + id).value = S.layout[k];
  $('#lyBg').value = toHex(S.layout.backgroundColor);
  if (document.activeElement !== $('#lyBgHex')) $('#lyBgHex').value = S.layout.backgroundColor;
  $('#btnNoneBg').classList.toggle('active', isTransparent(S.layout.backgroundColor));
  $('#lySummary').textContent = `${S.layout.rows}×${S.layout.cols} · ${Math.round(S.layout.width)}×${Math.round(S.layout.height)}`;
  $$('#presets [data-preset]').forEach(b => b.classList.toggle('active', b.dataset.preset === `${S.layout.rows},${S.layout.cols}`));
}
for (const [id, k] of Object.entries(LY)) {
  const el = $('#' + id);
  el.addEventListener('focus', pushHistory);
  el.addEventListener('input', () => {
    let v = parseFloat(el.value); if (!isFinite(v)) return;
    if (k === 'rows' || k === 'cols') v = clamp(Math.round(v), 1, 6);
    if (k === 'width' || k === 'height') { v = clamp(v, 50, 12000); }
    if (v < 0) v = 0;
    S.layout[k] = v;
    if (k === 'rows' || k === 'cols') {
      resizeSlots();
      if (!S._customOut) { S.outputName = defaultOutputName(S); $('#figOutput').value = S.outputName; }
      renderSlots(); syncLayoutUI();
    }
    if ((k === 'width' || k === 'height') && zoomFit) fitZoom();
    onStateChanged();
  });
}
$('#lyBg').addEventListener('focus', pushHistory);
$('#lyBg').addEventListener('input', e => { S.layout.backgroundColor = e.target.value; $('#lyBgHex').value = e.target.value; $('#btnNoneBg').classList.remove('active'); onStateChanged(); });
$('#lyBgHex').addEventListener('focus', pushHistory);
$('#lyBgHex').addEventListener('input', e => { S.layout.backgroundColor = e.target.value.trim(); if (isHex(e.target.value)) $('#lyBg').value = toHex(e.target.value); $('#btnNoneBg').classList.toggle('active', isTransparent(S.layout.backgroundColor)); onStateChanged(); });
$('#btnNoneBg').onclick = () => { pushHistory(); S.layout.backgroundColor = 'none'; syncLayoutUI(); onStateChanged(); };
$('#btnPickBg').innerHTML = PICK_ICON;
$('#btnPickBg').onclick = () => startColorPick('__bg__');
$('#btnPickFlow').onclick = startFlowPick;
$('#presets').addEventListener('click', e => {
  const b = e.target.closest('[data-preset]'); if (!b) return;
  pushHistory(); const [r, c] = b.dataset.preset.split(',').map(Number);
  S.layout.rows = r; S.layout.cols = c; resizeSlots();
  if (!S._customOut) { S.outputName = defaultOutputName(S); $('#figOutput').value = S.outputName; }
  syncLayoutUI(); renderSlots(); onStateChanged();
});
$('#figName').addEventListener('change', e => {
  pushHistory(); S.name = safeName(e.target.value); e.target.value = S.name;
  if (!S._customOut) { S.outputName = defaultOutputName(S); $('#figOutput').value = S.outputName; }
  renderSpecs();
});
$('#figOutput').addEventListener('change', e => {
  pushHistory(); S.outputName = safeOutName(e.target.value); S._customOut = true; e.target.value = S.outputName;
  renderSpecs(); refreshYaml(true);
});
$('#outDirInput').addEventListener('change', e => {
  PROJ.outputDir = normRelPath(e.target.value) || 'output'; e.target.value = PROJ.outputDir;
  refreshYaml(true);
});

function fitCanvasToImage(filename) {
  const im = findImage(filename); if (!im) return false;
  const L = S.layout;
  if (L.rows === 1 && L.cols === 1) {
    L.margin = 0;
    L.width = clamp(Math.round(im.w), 50, 12000);
    L.height = clamp(Math.round(im.h), 50, 12000);
  } else {
    L.width = clamp(Math.round(im.w * L.cols + 2 * L.margin + Math.max(0, L.cols - 1) * L.colGap), 50, 12000);
    L.height = clamp(Math.round(im.h * L.rows + 2 * L.margin + Math.max(0, L.rows - 1) * L.rowGap), 50, 12000);
  }
  syncLayoutUI();
  if (zoomFit) fitZoom();
  return true;
}
$('#btnFitImg').onclick = () => {
  const s = S.slots.find(x => x.filename && findImage(x.filename));
  if (!s) return toast('Assign an image to a slot first', 'warn');
  pushHistory(); fitCanvasToImage(s.filename); onStateChanged();
  toast(`Canvas set to ${S.layout.width}×${S.layout.height}px`, 'ok');
};
function assignSlot(i, filename) {
  pushHistory();
  const wasEmpty = S.layout.rows === 1 && S.layout.cols === 1 && i === 0 && !S.slots[0].filename && !S.annotations.length;
  S.slots[i].filename = filename;
  if (wasEmpty && filename) fitCanvasToImage(filename);
  if (!S._customOut) { S.outputName = defaultOutputName(S); $('#figOutput').value = S.outputName; }
  renderSlots(); onStateChanged();
}
function renderSlots() {
  const names = [...IMG.keys()].sort();
  const cs = cells(S.layout);
  $('#slotCount').textContent = `${S.slots.filter(s => s.filename).length}/${cs.length}`;
  $('#slots').innerHTML = cs.map((c, i) => {
    const s = S.slots[i]; const im = s.filename && findImage(s.filename); const missing = s.filename && !im;
    const matchedKey = im ? (IMG.has(s.filename) ? s.filename : im.path) : s.filename;
    return `<div class="slot-row ${missing ? 'missing' : ''}">
      <span class="slot-tag" title="slotIndex ${i}">R${c.r + 1}C${c.c + 1}</span>
      <select class="inp" data-slot-file="${i}" title="${esc(s.filename)}">
        <option value="">— empty —</option>
        ${names.map(n => `<option value="${esc(n)}" ${n === matchedKey ? 'selected' : ''}>${esc(n)}</option>`).join('')}
        ${missing ? `<option value="${esc(s.filename)}" selected>⚠ ${esc(s.filename)}</option>` : ''}
      </select>
      <select class="inp" data-slot-fit="${i}">${FITS.map(f => `<option ${f === s.fitMode ? 'selected' : ''}>${f}</option>`).join('')}</select>
      <button class="btn sm icon" data-slot-swap="${i}" title="Swap PNG for this slot (annotations untouched)">⇄</button>
    </div>${im ? `<div class="slot-sub">
      <span class="mono">${im.w}×${im.h}</span>
      <span style="margin-left:auto">Scale</span>
      <input class="inp" type="number" min="10" max="500" step="5" data-slot-scale="${i}" value="${Math.round((s.scale ?? 1) * 100)}" title="Imported image scale (%)">
      <span>%</span>
      <button class="btn sm icon" data-slot-fit-canvas="${i}" title="Fit canvas to this image">⊡</button>
    </div>` : ''}`;
  }).join('');
}
$('#slots').addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.slotFile != null) assignSlot(+t.dataset.slotFile, t.value);
  if (t.dataset.slotFit != null) { pushHistory(); S.slots[+t.dataset.slotFit].fitMode = t.value; onStateChanged(); }
  if (t.dataset.slotScale != null) {
    const pct = clamp(parseFloat(t.value) || 100, 10, 500); t.value = Math.round(pct);
    pushHistory(); S.slots[+t.dataset.slotScale].scale = pct / 100; onStateChanged();
  }
});
let swapIndex = -1;
$('#slots').addEventListener('click', async e => {
  const fc = e.target.closest('[data-slot-fit-canvas]');
  if (fc) {
    const s = S.slots[+fc.dataset.slotFitCanvas];
    if (s && s.filename) { pushHistory(); fitCanvasToImage(s.filename); onStateChanged(); toast(`Canvas set to ${S.layout.width}×${S.layout.height}px`, 'ok'); }
    return;
  }
  const b = e.target.closest('[data-slot-swap]'); if (!b) return;
  swapIndex = +b.dataset.slotSwap;
  if (typeof window.showOpenFilePicker === 'function') {
    try {
      const [h] = await window.showOpenFilePicker({ types: [{ description: 'Plot images', accept: { 'image/*': ['.png', '.jpg', '.jpeg', '.webp'] } }], startIn: FS.root || undefined });
      const f = await h.getFile();
      await addImageFile(f, { origin: FS.root ? 'disk' : 'file', handle: h, path: f.name });
      renderLibrary(); assignSlot(swapIndex, f.name); toast(`Slot ${swapIndex} ← ${f.name}`, 'ok');
      return;
    } catch (err) { if (err.name === 'AbortError') return; }
  }
  $('#fileSwap').click();
});
$('#fileSwap').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f || swapIndex < 0) return;
  await addImageFile(f, { origin: 'memory' }); renderLibrary(); assignSlot(swapIndex, f.name); toast(`Slot ${swapIndex} ← ${f.name}`, 'ok');
});

function renderLibrary() {
  const el = $('#lib'); el.innerHTML = '';
  const names = [...IMG.keys()].sort();
  $('#libCount').textContent = names.length;
  if (!names.length) { el.innerHTML = '<div class="hint" style="grid-column:1/-1">No images yet — open a workspace folder or add PNGs.</div>'; return; }
  for (const n of names) {
    const im = IMG.get(n);
    const d = document.createElement('div'); d.className = 'lib-item'; d.draggable = true; d.title = `${im.path || n}\n${im.w}×${im.h}px\nClick → first empty slot · drag → canvas cell`;
    const c = document.createElement('canvas'); const tw = 180, th = Math.round(tw * Math.min(1, im.h / im.w));
    c.width = tw; c.height = th; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im.src, 0, 0, tw, th);
    d.appendChild(c);
    d.insertAdjacentHTML('beforeend', `<div class="nm">${esc(n)}</div><div class="meta"><span>${im.w}×${im.h}</span><span class="src ${im.origin}">${im.origin}</span></div>`);
    d.addEventListener('dragstart', ev => { ev.dataTransfer.setData('text/x-plotlayout', n); ev.dataTransfer.effectAllowed = 'copy'; });
    d.addEventListener('click', () => {
      const i = S.slots.findIndex(s => !s.filename || !findImage(s.filename));
      if (i < 0) return toast('All slots are filled — drag onto a cell to replace', 'warn');
      assignSlot(i, n);
    });
    el.appendChild(d);
  }
}
function drawThumb(canvasEl, fig) {
  const tw = 160, th = 104, dpr = Math.min(2, window.devicePixelRatio || 1);
  canvasEl.width = tw * dpr; canvasEl.height = th * dpr;
  const g = canvasEl.getContext('2d');
  g.fillStyle = '#0f172a'; g.fillRect(0, 0, canvasEl.width, canvasEl.height);
  const s = Math.min((canvasEl.width - 6) / fig.layout.width, (canvasEl.height - 6) / fig.layout.height);
  const ox = (canvasEl.width - fig.layout.width * s) / 2, oy = (canvasEl.height - fig.layout.height * s) / 2;
  g.save(); g.translate(ox, oy);
  const prev = S; S = fig;
  try { drawFigure(g, fig, s, false); } finally { S = prev; }
  g.restore();
}
function updateActiveThumb() {
  const c = $(`#specs .fig-card[data-fig-idx="${PROJ.cur}"] canvas`);
  if (c) drawThumb(c, S);
}
function selectFigure(idx) {
  if (idx < 0 || idx >= PROJ.figures.length || idx === PROJ.cur) return;
  PROJ.cur = idx; S = PROJ.figures[idx]; sel.clear(); syncAllUI(); fitZoom();
}
function renderSpecs() {
  const el = $('#specs');
  const wsList = FS.ann ? FS.specs.map(s => s.name) : FS.memSpecs.map(s => s.name);
  $('#specCount').textContent = PROJ.figures.length + (wsList.length ? ` · ${wsList.length} file(s)` : '');
  el.innerHTML = '';
  const grid = document.createElement('div'); grid.className = 'fig-list';
  PROJ.figures.forEach((fig, idx) => {
    const card = document.createElement('div');
    card.className = 'fig-card' + (idx === PROJ.cur ? ' cur' : '');
    card.dataset.figIdx = idx;
    const c = document.createElement('canvas');
    drawThumb(c, fig);
    card.appendChild(c);
    card.insertAdjacentHTML('beforeend',
      `<div class="fnm" title="${esc(fig.name)}">${esc(fig.name)}</div>` +
      `<div class="fmeta" title="${esc(fig.outputName || defaultOutputName(fig))}">${fig.layout.rows}×${fig.layout.cols} · ${esc(fig.outputName || defaultOutputName(fig))}</div>` +
      (PROJ.figures.length > 1 ? `<button class="fdel" data-fig-del="${idx}" title="Remove figure">✕</button>` : ''));
    grid.appendChild(card);
  });
  el.appendChild(grid);
  if (wsList.length) {
    el.insertAdjacentHTML('beforeend',
      `<div class="hint" style="margin:4px 0">Workspace specs:</div>` +
      wsList.map(n => `<div class="spec-item ${n === S.name ? 'cur' : ''}" data-spec="${esc(n)}"><span style="color:#f59e0b">◆</span>${esc(n)}.yaml</div>`).join(''));
  }
}
$('#specs').addEventListener('click', async e => {
  const del = e.target.closest('[data-fig-del]');
  if (del) {
    e.stopPropagation();
    const idx = +del.dataset.figDel;
    if (PROJ.figures.length <= 1) return;
    PROJ.figures.splice(idx, 1);
    if (PROJ.cur >= PROJ.figures.length) PROJ.cur = PROJ.figures.length - 1;
    S = PROJ.figures[PROJ.cur]; sel.clear(); syncAllUI(); return;
  }
  const card = e.target.closest('[data-fig-idx]');
  if (card) return selectFigure(+card.dataset.figIdx);
  const it = e.target.closest('[data-spec]'); if (!it) return;
  const name = it.dataset.spec;
  try {
    let text, fh = null;
    if (FS.ann) { const s = FS.specs.find(x => x.name === name); fh = s.handle; text = await (await fh.getFile()).text(); }
    else text = FS.memSpecs.find(x => x.name === name).text;
    await openSpecText(text, name + '.yaml', fh);
  } catch (err) { toast('Could not open spec: ' + err.message, 'err'); }
});
async function resolveRelativeFile(rootDir, relPath) {
  const parts = normRelPath(relPath).split('/').filter(Boolean);
  if (!parts.length) return false;
  let dir = rootDir;
  for (let i = 0; i < parts.length - 1; i++) dir = await dir.getDirectoryHandle(parts[i]);
  const fh = await dir.getFileHandle(parts[parts.length - 1]);
  const file = await fh.getFile();
  const key = parts.join('/');
  await addImageFile(file, { name: key, origin: 'disk', handle: fh, path: key });
  return true;
}
async function ensureProjectImages() {
  const missing = new Set();
  for (const fig of PROJ.figures) for (const sl of fig.slots) if (sl.filename && !findImage(sl.filename)) missing.add(sl.filename);
  if (!missing.size) return 0;
  let resolved = 0;
  if (FS.root) {
    for (const ref of [...missing]) {
      try { if (await resolveRelativeFile(FS.root, ref)) { missing.delete(ref); resolved++; } } catch { }
    }
    if (resolved) { renderLibrary(); renderSlots(); requestRender(); }
  }
  return missing.size;
}
async function openSpecText(text, fileName = 'figure_01.yaml', fileHandle = null) {
  try {
    const obj = Y.parse(text); if (!obj || typeof obj !== 'object') throw new Error('not a mapping');
    const isJson = /\.json$/i.test(fileName);
    const list = Array.isArray(obj) ? obj : Array.isArray(obj.figures) ? obj.figures : null;
    if (list && list.length) {
      PROJ.isBundle = true;
      PROJ.figures = list.map((f, i) => normSpec(f, f.name || `figure_${String(i + 1).padStart(2, '0')}`));
      if (obj.outputDir) PROJ.outputDir = normRelPath(obj.outputDir) || 'output';
    } else {
      PROJ.isBundle = false;
      PROJ.figures = [normSpec(obj, fileName.replace(SPEC_RE, ''))];
    }
    PROJ.cur = 0; S = PROJ.figures[0];
    PROJ.fileHandle = fileHandle || null;
    PROJ.fileName = SPEC_RE.test(fileName) ? fileName : fileName + (isJson ? '.json' : '.yaml');
    PROJ.format = isJson ? 'json' : 'yaml';
    sel.clear();
    const miss = await ensureProjectImages();
    syncAllUI(); fitZoom();
    if (miss && !FS.root) toast(`Loaded ${PROJ.figures.length} figure(s) — click 📂 Open Folder to resolve ${miss} relative image path(s)`, 'warn');
    else toast(`Opened ${PROJ.fileName} (${PROJ.figures.length} figure(s))` + (miss ? ` — ${miss} missing image(s)` : ''), miss ? 'warn' : 'ok');
  } catch (err) { toast('Spec parse error: ' + err.message, 'err'); }
}
$('#btnNewFig').onclick = () => {
  pushHistory();
  let n = 1; const names = new Set([...PROJ.figures.map(f => f.name), ...FS.specs.map(s => s.name), ...FS.memSpecs.map(s => s.name)]);
  while (names.has(`figure_${String(n).padStart(2, '0')}`)) n++;
  const nf = normSpec({ layout: { ...DEFAULT_LAYOUT } }, `figure_${String(n).padStart(2, '0')}`);
  PROJ.figures.push(nf); PROJ.cur = PROJ.figures.length - 1; S = nf;
  sel.clear(); syncAllUI();
};
$('#btnOpenYaml').onclick = async () => {
  if (typeof window.showOpenFilePicker === 'function') {
    try {
      const [fh] = await window.showOpenFilePicker({ types: [{ description: 'YAML / JSON spec', accept: { 'text/yaml': ['.yaml', '.yml'], 'application/json': ['.json'] } }], startIn: FS.root || undefined });
      const f = await fh.getFile();
      await openSpecText(await f.text(), f.name, fh);
      return;
    } catch (err) { if (err.name === 'AbortError') return; }
  }
  $('#fileYaml').click();
};
$('#fileYaml').addEventListener('change', async e => { const f = e.target.files[0]; e.target.value = ''; if (f) await openSpecText(await f.text(), f.name); });

/* =====================================================================
   Disk I/O — File System Access API (+ read-only / download fallback)
   ===================================================================== */
async function decodeFile(file) {
  try { const bmp = await createImageBitmap(file); return { src: bmp, w: bmp.width, h: bmp.height }; }
  catch (e) {
    const url = URL.createObjectURL(file); const img = new Image(); img.src = url; await img.decode();
    return { src: img, w: img.naturalWidth, h: img.naturalHeight };
  }
}
async function addImageFile(file, meta = {}) {
  const d = await decodeFile(file);
  const name = meta.name || file.name;
  IMG.set(name, { ...d, origin: meta.origin || 'memory', handle: meta.handle || null, path: meta.path || file.webkitRelativePath || name, lastModified: file.lastModified, size: file.size });
}

async function scanImages(dir, path = '', depth = 0, out = []) {
  for await (const [name, h] of dir.entries()) {
    if (name.startsWith('.')) continue;
    if (h.kind === 'directory') {
      if (depth < 4 && !['output', 'annotations', 'node_modules', '__pycache__'].includes(name.toLowerCase())) await scanImages(h, path + name + '/', depth + 1, out);
    } else if (IMG_RE.test(name)) out.push({ name, path: path + name, handle: h });
  }
  return out;
}
const pathRank = p => /^panels\//i.test(p) ? 0 : /^raw\//i.test(p) ? 1 : p.includes('/') ? 3 : 2;

async function reloadImages({ force = false, silent = false } = {}) {
  if (FS.busy) return 0; FS.busy = true;
  let changed = 0;
  try {
    const items = [];
    if (FS.root) {
      const found = (await scanImages(FS.root)).sort((a, b) => pathRank(a.path) - pathRank(b.path));
      const seen = new Set();
      for (const f of found) { if (seen.has(f.name)) continue; seen.add(f.name); items.push({ ...f, origin: 'disk' }); }
    }
    for (const [n, v] of IMG) if (v.handle && v.origin === 'file') items.push({ name: n, path: v.path, handle: v.handle, origin: 'file' });
    for (const f of items) {
      try {
        const file = await f.handle.getFile(); const ex = IMG.get(f.name);
        if (force || !ex || ex.lastModified !== file.lastModified || ex.size !== file.size) {
          await addImageFile(file, { name: f.path, origin: f.origin, handle: f.handle, path: f.path }); changed++;
          if (ex && !force) log(`↻ ${f.path} changed on disk`, 'warn');
        }
      } catch (err) { if (!silent) log(`✗ ${f.path}: ${err.message}`, 'err'); }
    }
    if (!FS.root && !items.length && !silent) toast('No linked folder — use Open Folder (or re-import the folder).', 'warn');
    else if (!silent) toast(changed ? `Reloaded ${changed} image(s)` : 'All images up to date', changed ? 'ok' : '');
    if (changed) { renderLibrary(); renderSlots(); requestRender(); }
  } finally { FS.busy = false; }
  return changed;
}
async function refreshSpecs() {
  FS.specs = [];
  if (FS.ann) {
    for await (const [name, h] of FS.ann.entries()) if (h.kind === 'file' && SPEC_RE.test(name)) FS.specs.push({ name: name.replace(SPEC_RE, ''), file: name, handle: h });
    FS.specs.sort((a, b) => a.name.localeCompare(b.name));
  }
  renderSpecs();
}
async function openWorkspace() {
  if (!hasFSA) { toast('File System Access API unavailable in this browser — using read-only import + downloads.', 'warn'); $('#fileDir').click(); return; }
  let dir;
  try { dir = await window.showDirectoryPicker({ id: 'plotlayout-ws', mode: 'readwrite' }); }
  catch (err) {
    if (err.name === 'AbortError') return;
    toast(`Directory access blocked (${err.message}). Falling back to read-only import.`, 'warn'); $('#fileDir').click(); return;
  }
  try {
    if (dir.requestPermission && (await dir.requestPermission({ mode: 'readwrite' })) !== 'granted') throw new Error('write permission denied');
    FS.root = dir;
    FS.ann = await dir.getDirectoryHandle('annotations', { create: true });
    FS.out = await dir.getDirectoryHandle('output', { create: true });
    FS.memSpecs = [];
    await reloadImages({ force: true, silent: true });
    await refreshSpecs();
    updateDiskUI();
    log(`Linked ${dir.name}/ · ${IMG.size} image(s) · ${FS.specs.length} spec(s)`, 'ok');
    const hadLoaded = PROJ.fileHandle || PROJ.figures.length > 1 || PROJ.figures[0].slots.some(s => s.filename);
    if (hadLoaded) {
      const miss = await ensureProjectImages();
      syncAllUI();
      toast(`Linked ${dir.name}/` + (miss ? ` — ${miss} missing image(s)` : ' — relative paths resolved'), miss ? 'warn' : 'ok');
    } else if (FS.specs.length) {
      const s = FS.specs[0]; await openSpecText(await (await s.handle.getFile()).text(), s.file, s.handle);
    } else {
      pushHistory();
      const names = [...IMG.keys()].sort();
      S = normSpec({ layout: { ...S.layout }, slots: names.slice(0, S.layout.rows * S.layout.cols).map((n, i) => ({ slotIndex: i, filename: n })) }, S.name);
      PROJ.figures = [S]; PROJ.cur = 0;
      sel.clear(); syncAllUI();
      toast(`Linked ${dir.name}/ — ${names.length} PNG(s) auto-assigned`, 'ok');
    }
  } catch (err) { toast('Workspace error: ' + err.message, 'err'); }
}
function updateDiskUI() {
  const p = $('#diskPill');
  if (FS.root) { p.className = 'pill disk'; p.textContent = `● DISK  ${FS.root.name}/`; $('#wsName').textContent = `${FS.root.name}/`; }
  else if (FS.memSpecs.length || [...IMG.values()].some(v => v.origin === 'memory')) { p.className = 'pill'; p.textContent = '◌ MEMORY · downloads'; $('#wsName').textContent = ''; }
  else { p.className = 'pill'; p.textContent = '◌ MEMORY'; }
  $('#btnSaveYaml').textContent = PROJ.fileHandle ? `⤓ Save (${PROJ.fileName})` : FS.ann ? '⤓ Save → disk' : '⤓ Save';
}
async function writeFile(dir, name, data) {
  const fh = await dir.getFileHandle(name, { create: true }); const w = await fh.createWritable();
  await w.write(data); await w.close();
  return fh;
}
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function saveYaml() {
  const text = serializeProject(), mime = PROJ.format === 'json' ? 'application/json' : 'text/yaml';
  try {
    if (PROJ.fileHandle) {
      const w = await PROJ.fileHandle.createWritable(); await w.write(text); await w.close();
      log(`Saved ${PROJ.fileName}`, 'ok'); toast(`Saved ${PROJ.fileName}`, 'ok');
    } else if (FS.ann) {
      const fn = PROJ.fileName || (safeName(S.name) + '.yaml');
      PROJ.fileHandle = await writeFile(FS.ann, fn, text); PROJ.fileName = fn;
      await refreshSpecs(); updateDiskUI();
      log(`Saved annotations/${fn}`, 'ok'); toast(`Saved annotations/${fn}`, 'ok');
    } else {
      const fn = PROJ.fileName || (safeName(S.name) + (PROJ.format === 'json' ? '.json' : '.yaml'));
      download(new Blob([text], { type: mime }), fn); toast(`Downloaded ${fn}`, 'ok');
    }
  } catch (err) { toast('Save failed: ' + err.message, 'err'); }
}
async function saveAsYaml() {
  if (typeof window.showSaveFilePicker === 'function') {
    try {
      const fh = await window.showSaveFilePicker({
        suggestedName: PROJ.fileName || (safeName(S.name) + '.yaml'),
        types: [{ description: 'YAML / JSON spec', accept: { 'text/yaml': ['.yaml', '.yml'], 'application/json': ['.json'] } }],
        startIn: FS.root || undefined,
      });
      PROJ.fileHandle = fh; PROJ.fileName = fh.name; PROJ.format = /\.json$/i.test(fh.name) ? 'json' : 'yaml';
      const w = await fh.createWritable(); await w.write(serializeProject()); await w.close();
      updateDiskUI(); log(`Saved as ${fh.name}`, 'ok'); toast(`Saved as ${fh.name}`, 'ok');
      return;
    } catch (err) { if (err.name === 'AbortError') return; toast('Save As failed: ' + err.message, 'err'); return; }
  }
  const fn = prompt('Save as filename (.yaml or .json):', PROJ.fileName || (safeName(S.name) + '.yaml'));
  if (!fn) return;
  PROJ.fileName = fn; PROJ.format = /\.json$/i.test(fn) ? 'json' : 'yaml';
  download(new Blob([serializeProject()], { type: PROJ.format === 'json' ? 'application/json' : 'text/yaml' }), fn);
  toast(`Downloaded ${fn}`, 'ok');
}

// ---- off-screen export ----
async function waitMathJax(timeout = 8000) {
  if (mjReady || !window.MathJax || !document.getElementById('mathjax-script')) return;
  const t0 = performance.now();
  while (!mjReady && performance.now() - t0 < timeout) {
    if (window.MathJax.startup && window.MathJax.startup.promise) { await Promise.race([window.MathJax.startup.promise, new Promise(r => setTimeout(r, 300))]); }
    else await new Promise(r => setTimeout(r, 120));
  }
}
async function prepareMath(spec) {
  const jobs = [];
  for (const a of spec.annotations) {
    const txt = a.type === 'callout' ? a.text : a.type === 'badge' ? a.label : null; if (!txt) continue;
    const color = a.type === 'callout' ? a.color : a.textColor;
    for (const seg of parseSegs(txt)) if (seg.t === 'math') { const e = getMath(seg.tex, seg.display, color); if (e && e.img) jobs.push(e.img.decode().catch(() => { })); }
  }
  await Promise.all(jobs);
}
async function renderSpecToBlob(spec, scale) {
  await (document.fonts ? document.fonts.ready : Promise.resolve());
  await waitMathJax(); await prepareMath(spec);
  const prev = S; S = spec; // geometry helpers read S.layout
  try {
    const c = document.createElement('canvas');
    c.width = Math.round(spec.layout.width * scale); c.height = Math.round(spec.layout.height * scale);
    drawFigure(c.getContext('2d'), spec, scale, false);
    return await new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('toBlob failed')), 'image/png'));
  } finally { S = prev; }
}
async function getOutDirHandle() {
  if (!FS.root) return null;
  let dir = FS.root;
  for (const part of normRelPath(PROJ.outputDir || 'output').split('/').filter(Boolean)) {
    dir = await dir.getDirectoryHandle(part, { create: true });
  }
  return dir;
}
async function exportPng() {
  const sc = +$('#expScale').value, fn = safeOutName(S.outputName || defaultOutputName(S));
  const miss = S.slots.filter(s => s.filename && !findImage(s.filename)).map(s => s.filename);
  if (miss.length) toast(`Warning: missing ${miss.join(', ')}`, 'warn');
  try {
    const blob = await renderSpecToBlob(S, sc), outDir = await getOutDirHandle(), odName = normRelPath(PROJ.outputDir || 'output') || 'output';
    if (outDir) { await writeFile(outDir, fn, blob); log(`Wrote ${odName}/${fn} (${(blob.size / 1024).toFixed(0)} KB)`, 'ok'); toast(`Wrote ${odName}/${fn}`, 'ok'); }
    else { download(blob, fn); toast(`Downloaded ${fn}`, 'ok'); }
  } catch (err) { toast('Export failed: ' + err.message, 'err'); }
}
async function batchExport() {
  const sc = +$('#expScale').value;
  let specs = PROJ.figures.slice();
  if (specs.length <= 1 && FS.ann && FS.specs.length > 1) {
    try {
      await reloadImages({ silent: true }); await refreshSpecs();
      specs = [];
      for (const s of FS.specs) {
        const obj = Y.parse(await (await s.handle.getFile()).text());
        specs.push(normSpec(obj, s.name));
      }
    } catch (err) { return toast('Export All: could not read specs — ' + err.message, 'err'); }
  }
  if (!specs.length) return toast('No figures to export', 'warn');
  const btn = $('#btnBatch'); btn.disabled = true;
  let ok = 0;
  const outDir = await getOutDirHandle(), odName = normRelPath(PROJ.outputDir || 'output') || 'output';
  log(`Export All · ${specs.length} figure(s) @ ${sc}× → ${odName}/`);
  for (const [i, spec] of specs.entries()) {
    btn.textContent = `⬇ ${i + 1}/${specs.length}`;
    try {
      const miss = spec.slots.filter(s => s.filename && !findImage(s.filename)).map(s => s.filename);
      if (miss.length) log(`  ⚠ ${spec.name}: missing ${miss.join(', ')}`, 'warn');
      const blob = await renderSpecToBlob(spec, sc), fn = safeOutName(spec.outputName || defaultOutputName(spec));
      if (outDir) await writeFile(outDir, fn, blob); else download(blob, fn);
      log(`  ✓ ${outDir ? odName + '/' : ''}${fn}`, 'ok'); ok++;
    } catch (err) { log(`  ✗ ${spec.name}: ${err.message}`, 'err'); }
  }
  btn.disabled = false; btn.textContent = '⬇ Export All';
  toast(`Exported ${ok}/${specs.length} figure(s)` + (outDir ? ` to ${odName}/` : ''), ok === specs.length ? 'ok' : 'warn');
}

$('#btnOpenDir').onclick = openWorkspace;
$('#btnReload').onclick = () => reloadImages({ silent: false });
$('#btnAddImages').onclick = () => $('#fileImages').click();
$('#btnLoadDirRO').onclick = () => $('#fileDir').click();
$('#btnSaveYaml').onclick = saveYaml;
$('#btnSaveAs').onclick = saveAsYaml;
$('#btnExport').onclick = exportPng;
$('#btnBatch').onclick = batchExport;
$('#btnUndo').onclick = undo; $('#btnRedo').onclick = redo;
$('#autoWatch').onchange = e => {
  clearInterval(FS.watchTimer); FS.watchTimer = null;
  if (e.target.checked) {
    if (!FS.root && ![...IMG.values()].some(v => v.handle)) { toast('Auto-watch needs a linked folder (Open Folder)', 'warn'); e.target.checked = false; return; }
    FS.watchTimer = setInterval(() => reloadImages({ silent: true }), 1500); log('Auto-watch on — polling disk every 1.5 s');
  } else log('Auto-watch off');
};
$('#fileImages').addEventListener('change', async e => {
  const files = [...e.target.files].filter(f => IMG_RE.test(f.name)); e.target.value = '';
  for (const f of files) await addImageFile(f, { origin: 'memory' });
  renderLibrary(); renderSlots();
  if (files.length === 1 && S.layout.rows === 1 && S.layout.cols === 1 && !S.slots[0].filename) assignSlot(0, files[0].name);
  else requestRender();
  updateDiskUI(); toast(`Added ${files.length} image(s)`, 'ok');
});
$('#fileDir').addEventListener('change', async e => {
  const files = [...e.target.files]; e.target.value = ''; if (!files.length) return;
  FS.memSpecs = [];
  let n = 0; const imgs = [];
  for (const f of files) {
    const p = f.webkitRelativePath || f.name;
    if (/(^|\/)(output)\//i.test(p)) continue;
    if (IMG_RE.test(f.name)) imgs.push({ f, p });
    else if (SPEC_RE.test(f.name) && /(^|\/)annotations\//i.test(p)) FS.memSpecs.push({ name: f.name.replace(SPEC_RE, ''), text: await f.text() });
  }
  imgs.sort((a, b) => pathRank(a.p.split('/').slice(1).join('/')) - pathRank(b.p.split('/').slice(1).join('/')));
  for (const { f, p } of imgs) { if (IMG.has(f.name) && IMG.get(f.name).origin === 'memory' && n) continue; await addImageFile(f, { origin: 'memory', path: p }); n++; }
  FS.memSpecs.sort((a, b) => a.name.localeCompare(b.name));
  updateDiskUI(); renderLibrary(); renderSlots(); renderSpecs(); requestRender();
  log(`Imported (read-only) ${n} image(s), ${FS.memSpecs.length} spec(s) — saves/exports will download`, 'warn');
  if (FS.memSpecs.length) openSpecText(FS.memSpecs[0].text, FS.memSpecs[0].name);
});

/* =====================================================================
   Right panel: tabs, inspector, layers, YAML
   ===================================================================== */
function switchTab(name) {
  $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  $$('.pane').forEach(p => p.classList.toggle('active', p.id === 'pane-' + name));
  if (name === 'yaml') refreshYaml(true);
}
$$('.tab').forEach(t => t.onclick = () => switchTab(t.dataset.tab));

const F = {
  arrow: [
    ['#', 'Endpoints (normalized 0–1)'], ['x1', 'n', 'x₁ (tail)', { step: .001 }], ['y1', 'n', 'y₁', { step: .001 }], ['x2', 'n', 'x₂ (tip)', { step: .001 }], ['y2', 'n', 'y₂', { step: .001 }],
    ['#', 'Stroke'], ['color', 'c', 'Color'], ['width', 'n', 'Width (px)', { step: .1, min: 0 }], ['dash', 'd', 'Dash'],
    ['#', 'Arrow head'], ['headSize', 'n', 'Head length (px)', { step: .5, min: 0 }], ['headAngle', 'a', 'Head half-angle θ'],
  ],
  swatch: [
    ['#', 'Endpoints (normalized 0–1)'], ['x1', 'n', 'x₁', { step: .001 }], ['y1', 'n', 'y₁', { step: .001 }], ['x2', 'n', 'x₂', { step: .001 }], ['y2', 'n', 'y₂', { step: .001 }],
    ['#', 'Line'], ['color', 'c', 'Color'], ['width', 'n', 'Thickness (px)', { step: .1, min: 0 }], ['dash', 'd', 'Dash'],
  ],
  callout: [
    ['#', 'Text — plain + $inline$ / $$display$$ LaTeX'], ['text', 't', ''],
    ['#', 'Position (top-left, normalized)'], ['x', 'n', 'x', { step: .001 }], ['y', 'n', 'y', { step: .001 }],
    ['#', 'Font'], ['fontFamily', 'f', 'Family'], ['fontSize', 'n', 'Size (px)', { step: .5, min: 4 }], ['color', 'c', 'Text color'], ['bold', 'b', 'Bold'], ['italic', 'b', 'Italic'],
    ['#', 'Container box'], ['boxEnabled', 'b', 'Box enabled'], ['boxRadius', 'n', 'Corner radius', { step: .5, min: 0 }], ['boxColor', 'c', 'Box fill'], ['boxBorderColor', 'c', 'Box border'],
    ['boxBorderWidth', 'n', 'Border width', { step: .25, min: 0 }], ['boxPadding', 'n', 'Padding (px)', { step: .5, min: 0 }],
  ],
  badge: [
    ['#', 'Label — plain + $LaTeX$'], ['label', 't', ''],
    ['#', 'Bounds (normalized)'], ['x', 'n', 'x', { step: .001 }], ['y', 'n', 'y', { step: .001 }], ['w', 'n', 'w', { step: .001, min: 0 }], ['h', 'n', 'h', { step: .001, min: 0 }],
    ['#', 'Box'], ['fillColor', 'c', 'Fill'], ['strokeColor', 'c', 'Stroke'], ['strokeWidth', 'n', 'Stroke width', { step: .25, min: 0 }], ['radius', 'n', 'Corner radius', { step: .5, min: 0 }], ['padding', 'n', 'Padding (px)', { step: .5, min: 0 }],
    ['#', 'Font'], ['fontFamily', 'f', 'Family'], ['fontSize', 'n', 'Size (px)', { step: .5, min: 4 }], ['textColor', 'c', 'Text color'], ['bold', 'b', 'Bold'], ['italic', 'b', 'Italic'],
  ],
  shape: [
    ['#', 'Geometry (Shift-drag handle for 1:1)'], ['shape', 'sh', 'Shape'], ['radius', 'n', 'Corner radius', { step: .5, min: 0 }],
    ['x', 'n', 'x', { step: .001 }], ['y', 'n', 'y', { step: .001 }], ['w', 'n', 'w', { step: .001, min: 0 }], ['h', 'n', 'h', { step: .001, min: 0 }],
    ['#', 'Fill / Patch'], ['fillColor', 'c', 'Fill color'], ['fillOpacity', 'n', 'Fill opacity', { step: .05, min: 0, max: 1 }],
    ['#', 'Stroke'], ['strokeColor', 'c', 'Stroke color'], ['strokeWidth', 'n', 'Stroke width', { step: .25, min: 0 }], ['dash', 'd', 'Dash'],
  ],
};
function sampleCanvasHex(e) {
  const r = canvas.getBoundingClientRect();
  const cx = clamp(Math.floor((e.clientX - r.left) / r.width * canvas.width), 0, canvas.width - 1);
  const cy = clamp(Math.floor((e.clientY - r.top) / r.height * canvas.height), 0, canvas.height - 1);
  const d = cctx.getImageData(cx, cy, 1, 1).data;
  const hex = '#' + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join('');
  if (pickColor) { pickColor.cx = cx; pickColor.cy = cy; pickColor.hex = hex; }
  return hex;
}
function startFlowPick() {
  const items = selected();
  if (items.length > 1) return startColorPick('__multi__');
  if (items.length === 1) {
    const a = items[0];
    const k = 'color' in a ? 'color' : 'strokeColor' in a ? 'strokeColor' : 'textColor' in a ? 'textColor' : '__flow__';
    return startColorPick(k);
  }
  return startColorPick('__flow__');
}
function startColorPick(key) {
  if (pickColor && pickColor.key === key) { stopColorPick(); return; }
  pickColor = { key, multi: key === '__multi__', bg: key === '__bg__', flow: key === '__flow__', cx: null, cy: null, hex: null };
  $$('[data-pick]').forEach(b => b.classList.toggle('active', b.dataset.pick === key));
  $('#btnPickFlow').classList.toggle('active', key === '__flow__' || (!pickColor.bg && !$$('#insp [data-pick].active').length));
  canvas.style.cursor = 'crosshair';
  toast('Click on a plot line to pick its color (Esc to cancel)');
}
function stopColorPick() {
  pickColor = null;
  $$('[data-pick]').forEach(b => b.classList.remove('active'));
  $('#btnPickFlow').classList.remove('active');
  canvas.style.cursor = 'default';
  requestRender();
}
function fieldHTML(a, [k, kind, label, opt = {}]) {
  if (k === '#') return `<div class="insp-sec">${esc(kind)}</div>`;
  const v = a[k], lab = label ? `<label class="lbl">${esc(label)}</label>` : '';
  switch (kind) {
    case 'n': return `<div>${lab}<input class="inp" type="number" data-k="${k}" data-kind="n" step="${opt.step ?? 1}" ${opt.min != null ? `min="${opt.min}"` : ''} ${opt.max != null ? `max="${opt.max}"` : ''} value="${fmt(v)}"></div>`;
    case 'sh': return `<div>${lab}<select class="inp" data-k="${k}" data-kind="s">${SHAPES.map(sh => `<option ${sh === v ? 'selected' : ''}>${sh}</option>`).join('')}</select></div>`;
    case 'c': return `<div class="span2">${lab}<div class="row" style="gap:4px"><input type="color" class="clr" data-k="${k}" data-kind="cp" value="${toHex(v)}"><input class="inp" data-k="${k}" data-kind="c" value="${esc(v)}" spellcheck="false" placeholder="#rrggbb | none"><button type="button" class="btn sm icon${pickColor && pickColor.key === k ? ' active' : ''}" data-pick="${k}" title="Pick color from plot">${PICK_ICON}</button><button type="button" class="btn sm icon${isTransparent(v) ? ' active' : ''}" data-none="${k}" title="None (transparent)">⊘</button></div></div>`;
    case 'b': return `<div><label class="chk" style="height:28px"><input type="checkbox" data-k="${k}" data-kind="b" ${v ? 'checked' : ''}> ${esc(label)}</label></div>`;
    case 'd': return `<div>${lab}<select class="inp" data-k="${k}" data-kind="s">${DASHES.map(d => `<option ${d === v ? 'selected' : ''}>${d}</option>`).join('')}</select></div>`;
    case 'f': return `<div>${lab}<select class="inp" data-k="${k}" data-kind="s">${[...new Set([...Object.keys(FONT_STACK), v])].map(f => `<option ${f === v ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select></div>`;
    case 't': return `<div class="span2">${lab}<textarea id="insp-text" class="inp" rows="3" data-k="${k}" data-kind="t" spellcheck="false">${esc(v)}</textarea></div>`;
    case 'a': return `<div class="span2">${lab}<div class="row"><input type="range" min="5" max="85" step="0.5" data-k="${k}" data-kind="a" value="${v}"><input class="inp" style="width:72px" type="number" min="5" max="85" step="0.5" data-k="${k}" data-kind="a" value="${fmt(v)}"><span class="hint">°</span></div></div>`;
  }
  return '';
}
const ALIGN_ICONS = {
  left: '<path d="M2 1v14"/><rect x="4" y="3" width="10" height="3.5" rx=".7"/><rect x="4" y="9.5" width="6" height="3.5" rx=".7"/>',
  center: '<path d="M8 1v14"/><rect x="3" y="3" width="10" height="3.5" rx=".7"/><rect x="5" y="9.5" width="6" height="3.5" rx=".7"/>',
  right: '<path d="M14 1v14"/><rect x="2" y="3" width="10" height="3.5" rx=".7"/><rect x="6" y="9.5" width="6" height="3.5" rx=".7"/>',
  top: '<path d="M1 2h14"/><rect x="3" y="4" width="3.5" height="10" rx=".7"/><rect x="9.5" y="4" width="3.5" height="6" rx=".7"/>',
  middle: '<path d="M1 8h14"/><rect x="3" y="3" width="3.5" height="10" rx=".7"/><rect x="9.5" y="5" width="3.5" height="6" rx=".7"/>',
  bottom: '<path d="M1 14h14"/><rect x="3" y="2" width="3.5" height="10" rx=".7"/><rect x="9.5" y="6" width="3.5" height="6" rx=".7"/>',
  h: '<path d="M1 1v14M15 1v14"/><rect x="3" y="4" width="2.5" height="8" rx=".6"/><rect x="6.75" y="4" width="2.5" height="8" rx=".6"/><rect x="10.5" y="4" width="2.5" height="8" rx=".6"/>',
  v: '<path d="M1 1h14M1 15h14"/><rect x="4" y="3" width="8" height="2.5" rx=".6"/><rect x="4" y="6.75" width="8" height="2.5" rx=".6"/><rect x="4" y="10.5" width="8" height="2.5" rx=".6"/>',
};
const icon = k => `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3">${ALIGN_ICONS[k]}</svg>`;
$$('[data-align]').forEach(b => b.innerHTML = icon(b.dataset.align));
$$('[data-dist]').forEach(b => b.innerHTML = icon(b.dataset.dist));
document.addEventListener('click', e => {
  const al = e.target.closest('[data-align]'); if (al && !al.disabled) return align(al.dataset.align);
  const di = e.target.closest('[data-dist]'); if (di && !di.disabled) return distribute(di.dataset.dist);
  const ad = e.target.closest('[data-add]'); if (ad) return addAnnotation(ad.dataset.add, ad.dataset.shape ? { shape: ad.dataset.shape } : {});
});
$('#btnDup').onclick = duplicateSel; $('#btnDel').onclick = deleteSel;

function alignBlock(n) {
  return `<div class="insp-sec">Align (${n} selected)</div>
    <div class="row" style="gap:4px;flex-wrap:wrap">
      ${['left', 'center', 'right', 'top', 'middle', 'bottom'].map(k => `<button class="btn sm icon" data-align="${k}" title="Align ${k}">${icon(k)}</button>`).join('')}
      <span class="vsep"></span>
      <button class="btn sm icon" data-dist="h" ${n < 3 ? 'disabled' : ''} title="Distribute horizontally">${icon('h')}</button>
      <button class="btn sm icon" data-dist="v" ${n < 3 ? 'disabled' : ''} title="Distribute vertically">${icon('v')}</button>
    </div>`;
}
function renderInspector() {
  const el = $('#insp'), items = selected();
  if (!items.length) {
    const L = S.layout;
    el.innerHTML = `<div class="sec-title">Inspector</div>
      <div class="hint" style="line-height:1.6">Nothing selected. Click an object, drag a marquee across empty canvas, or add one from the toolbar
      (<kbd>A</kbd> arrow · <kbd>T</kbd> callout · <kbd>S</kbd> swatch · <kbd>B</kbd> badge).</div>
      <div class="card mono" style="margin-top:10px;font-size:11px;line-height:1.7;background:#0b1220;border:1px solid #1e293b;border-radius:8px;padding:8px 10px">
        <div><span style="color:#64748b">figure</span> ${esc(S.name)}</div>
        <div><span style="color:#64748b">canvas</span> ${L.width}×${L.height}px · ${L.rows}×${L.cols}</div>
        <div><span style="color:#64748b">objects</span> ${S.annotations.length}</div>
        <div><span style="color:#64748b">latex</span> ${mjReady ? 'MathJax SVG' : 'fallback tokenizer'}</div>
      </div>`;
    return;
  }
  if (items.length > 1) {
    const counts = TYPES.map(t => [t, items.filter(a => a.type === t).length]).filter(x => x[1]);
    el.innerHTML = `<div class="sec-title">Inspector · multi-selection</div>
      <div class="row" style="gap:6px;flex-wrap:wrap">${counts.map(([t, n]) => `<span class="pill"><span class="ltype t-${t}" style="display:inline-grid;width:14px;height:14px;margin-right:4px">${TYPE_ICON[t]}</span>${n} ${t}</span>`).join('')}</div>
      ${alignBlock(items.length)}
      <div class="insp-sec">Batch properties</div>
      <div class="g2">
        <div class="span2"><label class="lbl">Color (stroke / text)</label><div class="row" style="gap:4px"><input type="color" class="clr" id="multiColor" value="${toHex(items[0].color || items[0].textColor)}"><button type="button" class="btn sm icon${pickColor && pickColor.multi ? ' active' : ''}" data-pick="__multi__" title="Pick color from plot">${PICK_ICON}</button><span class="hint">applies to all selected</span></div></div>
      </div>
      <div class="row" style="margin-top:12px;gap:6px"><button class="btn sm" data-act="dup">⧉ Duplicate</button><button class="btn sm" data-act="del">🗑 Delete</button></div>`;
    return;
  }
  const a = items[0];
  el.innerHTML = `<div class="row" style="margin-bottom:10px;gap:8px">
      <span class="ltype t-${a.type}">${TYPE_ICON[a.type]}</span>
      <div style="flex:1;min-width:0"><div style="font-weight:600;color:#f1f5f9;text-transform:capitalize">${a.type}</div>
      <input class="inp" data-k="id" data-kind="id" value="${esc(a.id)}" style="height:22px;font-size:10.5px;margin-top:2px" spellcheck="false" title="Annotation id"></div>
    </div>
    <div class="row" style="gap:4px;margin-bottom:6px;flex-wrap:wrap">
      <button class="btn sm" data-act="front" title="Bring to front">⤒ Front</button><button class="btn sm" data-act="up" title="Forward">↑</button>
      <button class="btn sm" data-act="down" title="Backward">↓</button><button class="btn sm" data-act="back" title="Send to back">⤓ Back</button>
      <button class="btn sm" data-act="dup" style="margin-left:auto" title="Duplicate">⧉</button><button class="btn sm" data-act="del" title="Delete">🗑</button>
    </div>
    <div class="g2">${F[a.type].map(f => fieldHTML(a, f)).join('')}</div>`;
}
function syncInspector() {
  const items = selected(); if (items.length !== 1) return;
  const a = items[0];
  $$('#insp [data-k]').forEach(el => {
    if (el === document.activeElement) return;
    const v = a[el.dataset.k]; if (v === undefined) return;
    if (el.type === 'checkbox') el.checked = !!v;
    else if (el.dataset.kind === 'cp') el.value = toHex(v);
    else if (el.type === 'number') el.value = fmt(v);
    else if (el.value !== String(v)) el.value = v;
  });
}
const insp = $('#insp');
insp.addEventListener('focusin', e => { if (e.target.dataset.k || e.target.id === 'multiColor') pushHistory(); });
insp.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'multiColor') { for (const a of selected()) { if ('color' in a) a.color = t.value; if ('textColor' in a) a.textColor = t.value; } onStateChanged({ skipInspector: true }); return; }
  const k = t.dataset.k; if (!k) return;
  const a = selected()[0]; if (!a) return;
  let v;
  switch (t.dataset.kind) {
    case 'n': v = parseFloat(t.value); if (!isFinite(v)) return; if (t.min !== '' && v < +t.min) v = +t.min; if (t.max !== '' && v > +t.max) v = +t.max; break;
    case 'a': v = parseFloat(t.value); if (!isFinite(v)) return; v = clamp(v, 5, 85); break;
    case 'b': v = t.checked; break;
    case 'id': return;
    default: v = t.value;
  }
  a[k] = v;
  $$(`#insp [data-k="${k}"]`).forEach(o => {
    if (o === t) return;
    if (o.dataset.kind === 'cp') { if (isHex(v)) o.value = toHex(v); }
    else if (o.type === 'checkbox') o.checked = !!v;
    else o.value = typeof v === 'number' ? fmt(v) : v;
  });
  const nb = $(`#insp [data-none="${k}"]`); if (nb) nb.classList.toggle('active', isTransparent(v));
  onStateChanged({ skipInspector: true, layers: k === 'text' || k === 'label' });
});
insp.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.kind === 'id') {
    const a = selected()[0]; const v = t.value.trim().replace(/\s+/g, '_');
    if (!v || (v !== a.id && getAnn(v))) { t.value = a.id; return toast('Id must be unique and non-empty', 'warn'); }
    sel = new Set([v]); a.id = v; onStateChanged({ layers: true });
  }
});
insp.addEventListener('click', e => {
  const pk = e.target.closest('[data-pick]'); if (pk) return startColorPick(pk.dataset.pick);
  const nn = e.target.closest('[data-none]');
  if (nn) {
    const a = selected()[0], k = nn.dataset.none;
    if (a) { pushHistory(); a[k] = 'none'; onStateChanged(); }
    return;
  }
  const b = e.target.closest('[data-act]'); if (!b) return;
  const act = b.dataset.act, a = selected()[0];
  if (act === 'dup') duplicateSel(); else if (act === 'del') deleteSel(); else if (a) zOrder(a.id, act);
});

function annLabel(a) {
  if (a.type === 'callout') return a.text.replace(/\s+/g, ' ');
  if (a.type === 'badge') return a.label.replace(/\s+/g, ' ');
  if (a.type === 'shape') return `${a.shape} · ${a.id}`;
  return a.id;
}
function renderLayers() {
  const arr = S.annotations; $('#layerCount').textContent = arr.length;
  $('#layers').innerHTML = arr.length ? arr.slice().reverse().map(a => `
    <div class="layer ${sel.has(a.id) ? 'on' : ''}" data-id="${esc(a.id)}" title="${esc(a.id)}">
      <span class="ltype t-${a.type}">${TYPE_ICON[a.type]}</span>
      <span class="lname">${esc(annLabel(a))}</span>
      <button data-z="up" title="Forward">▲</button><button data-z="down" title="Backward">▼</button><button data-z="del" title="Delete">✕</button>
    </div>`).join('') : '<div class="hint">No annotations yet.</div>';
}
$('#layers').addEventListener('click', e => {
  const row = e.target.closest('[data-id]'); if (!row) return;
  const id = row.dataset.id, z = e.target.closest('[data-z]');
  if (z) {
    if (z.dataset.z === 'del') { pushHistory(); S.annotations = S.annotations.filter(a => a.id !== id); sel.delete(id); onStateChanged({ layers: true }); selectionChanged(); }
    else zOrder(id, z.dataset.z);
    return;
  }
  if (e.shiftKey || e.metaKey || e.ctrlKey) sel.has(id) ? sel.delete(id) : sel.add(id); else sel = new Set([id]);
  selectionChanged();
});

// ---- live YAML (bi-directional) ----
const ta = $('#yaml');
function setYStatus(txt, kind) { const s = $('#yStatus'); s.textContent = txt; s.className = 'ystat ' + kind; }
function refreshYaml(force) {
  if (!force && document.activeElement === ta) return;
  const txt = PROJ.format === 'json' ? JSON.stringify(specToObj(S), null, 2) : Y.dump(specToObj(S));
  if (ta.value !== txt) ta.value = txt;
  setYStatus(window.jsyaml ? '● synced' : '● synced (JSON mode)', 'ok');
}
let yEditTimer = null;
ta.addEventListener('input', () => { setYStatus('● editing…', 'edit'); clearTimeout(yEditTimer); yEditTimer = setTimeout(applyYaml, 600); });
ta.addEventListener('blur', () => { clearTimeout(yEditTimer); if ($('#yStatus').classList.contains('edit')) applyYaml(); if (!$('#yStatus').classList.contains('err')) refreshYaml(true); });
ta.addEventListener('keydown', e => {
  if (e.key === 'Tab') { e.preventDefault(); const s = ta.selectionStart; ta.setRangeText('  ', s, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); }
});
function applyYaml() {
  try {
    const obj = Y.parse(ta.value);
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('spec must be a mapping with layout / slots / annotations');
    pushHistory();
    const keep = sel; S = normSpec(obj, S.name); PROJ.figures[PROJ.cur] = S; sel = new Set([...keep].filter(getAnn));
    syncAllUI({ noYaml: true });
    setYStatus('● applied', 'ok');
  } catch (err) { setYStatus('✗ ' + String(err.message || err).split('\n')[0].slice(0, 70), 'err'); }
}
$('#yApply').onclick = applyYaml;
$('#yCopy').onclick = async () => { try { await navigator.clipboard.writeText(ta.value); toast('YAML copied', 'ok'); } catch { ta.select(); document.execCommand('copy'); } };
$('#yLoad').onclick = () => $('#fileYaml').click();
$('#yDownload').onclick = () => download(new Blob([ta.value], { type: 'text/yaml' }), safeName(S.name) + '.yaml');

/* ---------------------------------------------------------------- boot */
(function boot() {
  $('#fsaNote').innerHTML = hasFSA
    ? 'File System Access API available — specs save to <span class="mono">annotations/</span>, renders to <span class="mono">output/</span>.'
    : '<span style="color:#fbbf24">File System Access API not available</span> (use Chrome/Edge). Read-only import; saves &amp; exports download instead.';
  if (!window.MathJax || !window.MathJax.version) {
    // MathJax may still be loading (async); status updates via __onMathJaxReady / __onMathJaxFail.
  }
  S = normSpec({}, 'figure_01');
  PROJ.figures = [S]; PROJ.cur = 0;
  updateDiskUI();
  syncAllUI();
  requestAnimationFrame(fitZoom);
  if (document.fonts) document.fonts.ready.then(requestRender);
})();
