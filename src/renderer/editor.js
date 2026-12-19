'use strict';

const api = window.proofshot;
const $ = (s) => document.querySelector(s);

// ------------------------------------------------------------------ constants

const COLORS = ['#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#0a84ff', '#af52de', '#1c1c1e', '#ffffff'];
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

const TOOLS = [
  { id: 'select', label: 'Select', key: 'v', svg: '<path d="M5 3l13 7-6 1.5L9.5 18z"/>' },
  { id: 'crop', label: 'Crop', key: 'c', svg: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>' },
  { id: 'arrow', label: 'Arrow', key: 'a', svg: '<path d="M5 19L19 5"/><path d="M9 5h10v10"/>' },
  { id: 'line', label: 'Line', key: 'l', svg: '<path d="M5 19L19 5"/>' },
  { id: 'rect', label: 'Box', key: 'r', svg: '<rect x="3" y="5" width="18" height="14" rx="2"/>' },
  { id: 'ellipse', label: 'Oval', key: 'o', svg: '<ellipse cx="12" cy="12" rx="9" ry="7"/>' },
  { id: 'highlight', label: 'Marker', key: 'h', svg: '<path d="M4 20h9"/><path d="M8 16l9.5-9.5a2 2 0 0 1 3 3L11 19H8z"/>' },
  { id: 'text', label: 'Text', key: 't', svg: '<path d="M5 6V4h14v2"/><path d="M12 4v16"/><path d="M9 20h6"/>' },
  { id: 'step', label: 'Step', key: 'n', svg: '<circle cx="12" cy="12" r="9"/><path d="M10.5 9l2-1.5V16"/>' },
  { id: 'blur', label: 'Blur', key: 'b', svg: '<rect x="3" y="3" width="6" height="6"/><rect x="15" y="3" width="6" height="6"/><rect x="9" y="9" width="6" height="6"/><rect x="3" y="15" width="6" height="6"/><rect x="15" y="15" width="6" height="6"/>' },
];
const BOX_TYPES = new Set(['rect', 'ellipse', 'highlight', 'blur']);
const LINE_TYPES = new Set(['arrow', 'line']);

// ------------------------------------------------------------------ state

const canvas = $('#canvas');
const ctx = canvas.getContext('2d');
const textInput = $('#textInput');

const state = {
  file: null,
  kind: null, // 'image' | 'video'
  base: null, // canvas holding the (possibly cropped) image
  objects: [],
  selected: null,
  tool: 'arrow',
  style: { color: '#ff3b30', width: 6, fontSize: 36 },
  nextStep: 1,
  zoom: 1,
  fit: true,
  dirty: false,
  editingText: null, // { id|null, x, y }
};
let undoStack = [];
let redoStack = [];
let drag = null;
let draft = null;
let cropRect = null;
let propToken = null;
let idSeq = 1;

// ------------------------------------------------------------------ helpers

const clone = (o) => JSON.parse(JSON.stringify(o));
const byId = (id) => state.objects.find((o) => o.id === id);

function norm(o) {
  return {
    x: Math.min(o.x, o.x + o.w),
    y: Math.min(o.y, o.y + o.h),
    w: Math.abs(o.w),
    h: Math.abs(o.h),
  };
}

function textLines(o) { return String(o.text).split('\n'); }

function textMetrics(o) {
  ctx.save();
  ctx.font = `700 ${o.fontSize}px ${FONT}`;
  const w = Math.max(...textLines(o).map((l) => ctx.measureText(l).width), 4);
  ctx.restore();
  return { w, h: textLines(o).length * o.fontSize * 1.25 };
}

function bounds(o) {
  if (LINE_TYPES.has(o.type)) {
    return { x: Math.min(o.x1, o.x2), y: Math.min(o.y1, o.y2), w: Math.abs(o.x2 - o.x1), h: Math.abs(o.y2 - o.y1) };
  }
  if (o.type === 'text') { const m = textMetrics(o); return { x: o.x, y: o.y, w: m.w, h: m.h }; }
  if (o.type === 'step') return { x: o.x - o.r, y: o.y - o.r, w: o.r * 2, h: o.r * 2 };
  return norm(o);
}

function distToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  let t = len ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function viewScale() {
  return canvas.getBoundingClientRect().width / canvas.width || 1;
}

function toImage(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: ((e.clientX - r.left) / r.width) * canvas.width,
    y: ((e.clientY - r.top) / r.height) * canvas.height,
  };
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 1600);
}

function setDirty(v) {
  state.dirty = v;
  document.title = `${v ? '• ' : ''}${state.file ? state.file.split(/[\\/]/).pop() : 'ProofShot Editor'}`;
}

// ------------------------------------------------------------------ history

function snapshot() {
  undoStack.push({ base: state.base, objects: clone(state.objects), nextStep: state.nextStep });
  if (undoStack.length > 100) undoStack.shift();
  redoStack = [];
  propToken = null;
  setDirty(true);
}

function restore(snap) {
  const baseChanged = snap.base !== state.base;
  state.base = snap.base;
  state.objects = snap.objects;
  state.nextStep = snap.nextStep;
  state.selected = null;
  if (baseChanged) setBase(state.base, true);
  syncProps();
  render();
}

function undo() {
  if (!undoStack.length) return;
  redoStack.push({ base: state.base, objects: clone(state.objects), nextStep: state.nextStep });
  restore(undoStack.pop());
  setDirty(true);
}

function redo() {
  if (!redoStack.length) return;
  undoStack.push({ base: state.base, objects: clone(state.objects), nextStep: state.nextStep });
  restore(redoStack.pop());
  setDirty(true);
}

// ------------------------------------------------------------------ drawing

function drawArrowHead(c, x1, y1, x2, y2, width) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const len = Math.max(18, width * 4.5);
  const spread = Math.PI / 7;
  c.beginPath();
  c.moveTo(x2, y2);
  c.lineTo(x2 - len * Math.cos(angle - spread), y2 - len * Math.sin(angle - spread));
  c.lineTo(x2 - len * Math.cos(angle + spread), y2 - len * Math.sin(angle + spread));
  c.closePath();
  c.fill();
  return len * Math.cos(spread) * 0.8;
}

const pixelTmp = document.createElement('canvas');

function drawBlur(c, o) {
  const { x, y, w, h } = norm(o);
  if (w < 2 || h < 2) return;
  const block = Math.max(8, Math.round(Math.max(w, h) / 40));
  const sw = Math.max(1, Math.round(w / block));
  const sh = Math.max(1, Math.round(h / block));
  pixelTmp.width = sw;
  pixelTmp.height = sh;
  const t = pixelTmp.getContext('2d');
  t.imageSmoothingEnabled = true;
  t.drawImage(c.canvas, x, y, w, h, 0, 0, sw, sh);
  c.save();
  c.imageSmoothingEnabled = false;
  c.drawImage(pixelTmp, 0, 0, sw, sh, x, y, w, h);
  c.restore();
}

function drawObject(c, o) {
  c.save();
  c.strokeStyle = o.color;
  c.fillStyle = o.color;
  c.lineWidth = o.width;
  c.lineCap = 'round';
  c.lineJoin = 'round';

  switch (o.type) {
    case 'arrow': {
      const back = drawArrowHead(c, o.x1, o.y1, o.x2, o.y2, o.width);
      const len = Math.hypot(o.x2 - o.x1, o.y2 - o.y1) || 1;
      const ex = o.x2 - ((o.x2 - o.x1) / len) * Math.min(back, len);
      const ey = o.y2 - ((o.y2 - o.y1) / len) * Math.min(back, len);
      c.beginPath();
      c.moveTo(o.x1, o.y1);
      c.lineTo(ex, ey);
      c.stroke();
      break;
    }
    case 'line':
      c.beginPath();
      c.moveTo(o.x1, o.y1);
      c.lineTo(o.x2, o.y2);
      c.stroke();
      break;
    case 'rect': {
      const r = norm(o);
      c.strokeRect(r.x, r.y, r.w, r.h);
      break;
    }
    case 'ellipse': {
      const r = norm(o);
      c.beginPath();
      c.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2);
      c.stroke();
      break;
    }
    case 'highlight': {
      const r = norm(o);
      c.globalAlpha = 0.4;
      c.globalCompositeOperation = 'multiply';
      c.fillRect(r.x, r.y, r.w, r.h);
      break;
    }
    case 'blur':
      drawBlur(c, o);
      break;
    case 'text': {
      if (state.editingText && state.editingText.id === o.id) break;
      c.font = `700 ${o.fontSize}px ${FONT}`;
      c.textBaseline = 'top';
      c.lineWidth = Math.max(2, o.fontSize / 7);
      c.strokeStyle = isLight(o.color) ? 'rgba(0,0,0,.85)' : 'rgba(255,255,255,.95)';
      textLines(o).forEach((line, i) => {
        const ly = o.y + i * o.fontSize * 1.25;
        c.strokeText(line, o.x, ly);
        c.fillText(line, o.x, ly);
      });
      break;
    }
    case 'step': {
      c.beginPath();
      c.arc(o.x, o.y, o.r, 0, Math.PI * 2);
      c.fill();
      c.lineWidth = Math.max(2, o.r / 8);
      c.strokeStyle = '#fff';
      c.stroke();
      c.fillStyle = isLight(o.color) ? '#111' : '#fff';
      c.font = `700 ${Math.round(o.r * (String(o.n).length > 1 ? 1.0 : 1.2))}px ${FONT}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(String(o.n), o.x, o.y + o.r * 0.06);
      break;
    }
    default:
      break;
  }
  c.restore();
}

function isLight(hex) {
  const v = hex.replace('#', '');
  const r = parseInt(v.slice(0, 2), 16);
  const g = parseInt(v.slice(2, 4), 16);
  const b = parseInt(v.slice(4, 6), 16);
  return r * 0.299 + g * 0.587 + b * 0.114 > 186;
}

function handlesFor(o) {
  if (LINE_TYPES.has(o.type)) return [{ id: 'p1', x: o.x1, y: o.y1 }, { id: 'p2', x: o.x2, y: o.y2 }];
  if (BOX_TYPES.has(o.type)) {
    const r = norm(o);
    return [
      { id: 'nw', x: r.x, y: r.y }, { id: 'ne', x: r.x + r.w, y: r.y },
      { id: 'sw', x: r.x, y: r.y + r.h }, { id: 'se', x: r.x + r.w, y: r.y + r.h },
    ];
  }
  return [];
}

function render() {
  if (!state.base) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(state.base, 0, 0);
  for (const o of state.objects) drawObject(ctx, o);
  if (draft) drawObject(ctx, draft);

  const s = 1 / viewScale();
  if (cropRect) {
    const r = norm(cropRect);
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    ctx.beginPath();
    ctx.rect(0, 0, canvas.width, canvas.height);
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.fill('evenodd');
    ctx.strokeStyle = '#fff';
    ctx.setLineDash([6 * s, 4 * s]);
    ctx.lineWidth = 1.5 * s;
    ctx.strokeRect(r.x, r.y, r.w, r.h);
    ctx.restore();
  }

  const sel = byId(state.selected);
  if (sel && !draft) {
    const b = bounds(sel);
    const pad = 6 * s;
    ctx.save();
    ctx.strokeStyle = '#4f8cff';
    ctx.lineWidth = 1.5 * s;
    ctx.setLineDash([5 * s, 4 * s]);
    ctx.strokeRect(b.x - pad, b.y - pad, b.w + pad * 2, b.h + pad * 2);
    ctx.setLineDash([]);
    for (const h of handlesFor(sel)) {
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#4f8cff';
      ctx.beginPath();
      ctx.arc(h.x, h.y, 6 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
}

function exportDataUrl() {
  const out = document.createElement('canvas');
  out.width = state.base.width;
  out.height = state.base.height;
  const c = out.getContext('2d');
  c.drawImage(state.base, 0, 0);
  const editing = state.editingText;
  state.editingText = null;
  for (const o of state.objects) drawObject(c, o);
  state.editingText = editing;
  return out.toDataURL('image/png');
}

// ------------------------------------------------------------------ hit testing

function hitTest(p) {
  const tol = Math.max(8 / viewScale(), 4);
  for (let i = state.objects.length - 1; i >= 0; i--) {
    const o = state.objects[i];
    if (LINE_TYPES.has(o.type)) {
      if (distToSegment(p, { x: o.x1, y: o.y1 }, { x: o.x2, y: o.y2 }) <= Math.max(tol, o.width)) return o;
    } else {
      const b = bounds(o);
      if (p.x >= b.x - tol && p.x <= b.x + b.w + tol && p.y >= b.y - tol && p.y <= b.y + b.h + tol) return o;
    }
  }
  return null;
}

function hitHandle(p) {
  const sel = byId(state.selected);
  if (!sel) return null;
  const tol = 10 / viewScale();
  return handlesFor(sel).find((h) => Math.hypot(h.x - p.x, h.y - p.y) <= tol) || null;
}

// ------------------------------------------------------------------ shapes

function newShape(type, p) {
  const { color, width } = state.style;
  const id = idSeq++;
  if (LINE_TYPES.has(type)) return { id, type, x1: p.x, y1: p.y, x2: p.x, y2: p.y, color, width };
  const c = type === 'highlight' && color === COLORS[0] ? '#ffcc00' : color;
  return { id, type, x: p.x, y: p.y, w: 0, h: 0, color: type === 'highlight' ? c : color, width };
}

function constrain(start, p, shift, isLine) {
  if (!shift) return p;
  const dx = p.x - start.x;
  const dy = p.y - start.y;
  if (isLine) {
    const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    const len = Math.hypot(dx, dy);
    return { x: start.x + len * Math.cos(angle), y: start.y + len * Math.sin(angle) };
  }
  const size = Math.max(Math.abs(dx), Math.abs(dy));
  return { x: start.x + Math.sign(dx || 1) * size, y: start.y + Math.sign(dy || 1) * size };
}

function moveObject(o, orig, dx, dy) {
  if (LINE_TYPES.has(o.type)) {
    o.x1 = orig.x1 + dx; o.y1 = orig.y1 + dy; o.x2 = orig.x2 + dx; o.y2 = orig.y2 + dy;
  } else {
    o.x = orig.x + dx; o.y = orig.y + dy;
  }
}

function dragHandle(o, orig, handle, p) {
  if (LINE_TYPES.has(o.type)) {
    if (handle === 'p1') { o.x1 = p.x; o.y1 = p.y; } else { o.x2 = p.x; o.y2 = p.y; }
    return;
  }
  const r = norm(orig);
  let x1 = r.x; let y1 = r.y; let x2 = r.x + r.w; let y2 = r.y + r.h;
  if (handle.includes('n')) y1 = p.y;
  if (handle.includes('s')) y2 = p.y;
  if (handle.includes('w')) x1 = p.x;
  if (handle.includes('e')) x2 = p.x;
  o.x = x1; o.y = y1; o.w = x2 - x1; o.h = y2 - y1;
}

function isTooSmall(o) {
  if (LINE_TYPES.has(o.type)) return Math.hypot(o.x2 - o.x1, o.y2 - o.y1) < 5;
  return Math.abs(o.w) < 4 || Math.abs(o.h) < 4;
}

function normalizeBox(o) {
  if (!BOX_TYPES.has(o.type)) return;
  const r = norm(o);
  o.x = r.x; o.y = r.y; o.w = r.w; o.h = r.h;
}

// ------------------------------------------------------------------ crop

function applyCrop(r) {
  const x = Math.max(0, Math.round(r.x));
  const y = Math.max(0, Math.round(r.y));
  const w = Math.min(state.base.width - x, Math.round(r.w));
  const h = Math.min(state.base.height - y, Math.round(r.h));
  if (w < 8 || h < 8) return;
  snapshot();
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  out.getContext('2d').drawImage(state.base, x, y, w, h, 0, 0, w, h);
  for (const o of state.objects) {
    if (LINE_TYPES.has(o.type)) { o.x1 -= x; o.y1 -= y; o.x2 -= x; o.y2 -= y; } else { o.x -= x; o.y -= y; }
  }
  setBase(out, true);
  setTool('select');
}

// ------------------------------------------------------------------ text editing

function openTextEditor(p, existing) {
  commitText();
  const s = viewScale();
  const o = existing || { x: p.x, y: p.y, text: '', color: state.style.color, fontSize: state.style.fontSize };
  state.editingText = { id: existing ? existing.id : null, x: o.x, y: o.y, color: o.color, fontSize: o.fontSize };
  textInput.value = o.text;
  textInput.style.left = `${o.x * s}px`;
  textInput.style.top = `${o.y * s}px`;
  textInput.style.fontSize = `${o.fontSize * s}px`;
  textInput.style.color = o.color;
  textInput.hidden = false;
  autosizeText();
  render();
  setTimeout(() => textInput.focus(), 0);
}

function autosizeText() {
  const lines = textInput.value.split('\n');
  textInput.rows = Math.max(1, lines.length);
  textInput.cols = Math.max(4, ...lines.map((l) => l.length + 1));
  textInput.style.height = 'auto';
  textInput.style.width = 'auto';
  textInput.style.height = `${textInput.scrollHeight}px`;
  textInput.style.width = `${textInput.scrollWidth + 8}px`;
}

function commitText(cancel = false) {
  const ed = state.editingText;
  if (!ed) return;
  state.editingText = null;
  textInput.hidden = true;
  const text = textInput.value.replace(/\s+$/, '');
  if (!cancel) {
    if (ed.id) {
      const o = byId(ed.id);
      if (o && text !== o.text) {
        snapshot();
        const o2 = byId(ed.id);
        if (text) o2.text = text; else state.objects = state.objects.filter((x) => x.id !== ed.id);
      }
    } else if (text) {
      snapshot();
      const o = { id: idSeq++, type: 'text', x: ed.x, y: ed.y, text, color: ed.color, fontSize: ed.fontSize };
      state.objects.push(o);
      state.selected = o.id;
    }
  }
  syncProps();
  render();
}

textInput.addEventListener('input', autosizeText);
textInput.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Escape') { e.preventDefault(); commitText(true); }
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitText(); }
});
textInput.addEventListener('blur', () => commitText());

// ------------------------------------------------------------------ pointer input

canvas.addEventListener('pointerdown', (e) => {
  if (state.kind !== 'image' || e.button !== 0) return;
  if (state.editingText) { commitText(); return; }
  const p = toImage(e);
  canvas.setPointerCapture(e.pointerId);

  const handle = hitHandle(p);
  if (handle) {
    const o = byId(state.selected);
    drag = { mode: 'handle', handle: handle.id, orig: clone(o), snap: false };
    return;
  }

  switch (state.tool) {
    case 'select': {
      const hit = hitTest(p);
      state.selected = hit ? hit.id : null;
      if (hit) drag = { mode: 'move', start: p, orig: clone(hit), snap: false };
      syncProps();
      render();
      break;
    }
    case 'text': {
      const hit = hitTest(p);
      if (hit && hit.type === 'text') openTextEditor(p, hit);
      else openTextEditor(p, null);
      break;
    }
    case 'step': {
      snapshot();
      const o = { id: idSeq++, type: 'step', x: p.x, y: p.y, n: state.nextStep, r: Math.max(18, state.style.width * 4), color: state.style.color };
      state.objects.push(o);
      state.nextStep += 1;
      state.selected = o.id;
      drag = { mode: 'move', start: p, orig: clone(o), snap: true };
      syncProps();
      render();
      break;
    }
    case 'crop':
      cropRect = { x: p.x, y: p.y, w: 0, h: 0 };
      drag = { mode: 'crop', start: p };
      break;
    default:
      draft = newShape(state.tool, p);
      drag = { mode: 'draw', start: p };
      state.selected = null;
      render();
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (state.kind !== 'image') return;
  const p = toImage(e);
  if (!drag) {
    canvas.style.cursor = hitHandle(p) ? 'grab'
      : state.tool === 'select' ? (hitTest(p) ? 'move' : 'default')
        : state.tool === 'text' ? 'text' : 'crosshair';
    return;
  }
  if (drag.mode === 'draw' && draft) {
    const q = constrain(drag.start, p, e.shiftKey, LINE_TYPES.has(draft.type));
    if (LINE_TYPES.has(draft.type)) { draft.x2 = q.x; draft.y2 = q.y; } else { draft.w = q.x - draft.x; draft.h = q.y - draft.y; }
  } else if (drag.mode === 'move' || drag.mode === 'handle') {
    if (!drag.snap) { snapshot(); drag.snap = true; }
    const o = byId(state.selected);
    if (!o) return;
    if (drag.mode === 'move') moveObject(o, drag.orig, p.x - drag.start.x, p.y - drag.start.y);
    else dragHandle(o, drag.orig, drag.handle, p);
  } else if (drag.mode === 'crop') {
    const q = constrain(drag.start, p, e.shiftKey, false);
    cropRect.w = q.x - cropRect.x;
    cropRect.h = q.y - cropRect.y;
  }
  render();
});

canvas.addEventListener('pointerup', () => {
  if (!drag) return;
  if (drag.mode === 'draw' && draft) {
    if (!isTooSmall(draft)) {
      snapshot();
      normalizeBox(draft);
      state.objects.push(draft);
      state.selected = draft.id;
    }
    draft = null;
  } else if (drag.mode === 'handle') {
    normalizeBox(byId(state.selected) || {});
  } else if (drag.mode === 'crop') {
    const r = norm(cropRect);
    cropRect = null;
    if (r.w >= 8 && r.h >= 8) applyCrop(r);
  }
  drag = null;
  syncProps();
  render();
});

canvas.addEventListener('dblclick', (e) => {
  if (state.kind !== 'image') return;
  const hit = hitTest(toImage(e));
  if (hit && hit.type === 'text') openTextEditor(null, hit);
});

// ------------------------------------------------------------------ tools & props UI

function setTool(id) {
  commitText();
  state.tool = id;
  document.querySelectorAll('.tool').forEach((b) => b.classList.toggle('on', b.dataset.tool === id));
  render();
}

function buildTools() {
  const wrap = $('#tools');
  for (const t of TOOLS) {
    const b = document.createElement('button');
    b.className = 'tool';
    b.dataset.tool = t.id;
    b.title = `${t.label} (${t.key.toUpperCase()})`;
    b.innerHTML = `<svg viewBox="0 0 24 24">${t.svg}</svg><span>${t.label}</span>`;
    b.addEventListener('click', () => setTool(t.id));
    wrap.appendChild(b);
  }
  const sw = $('#swatches');
  for (const c of COLORS) {
    const b = document.createElement('button');
    b.className = 'swatch';
    b.style.background = c;
    b.dataset.color = c;
    b.title = c;
    b.addEventListener('click', () => applyStyle('color', c));
    sw.appendChild(b);
  }
}

/** Change the current style; also applies it to the selected object. */
function applyStyle(prop, value) {
  state.style[prop] = value;
  const o = byId(state.selected);
  if (o) {
    const token = `${o.id}:${prop}`;
    const applies = (prop === 'color')
      || (prop === 'width' && (LINE_TYPES.has(o.type) || o.type === 'rect' || o.type === 'ellipse' || o.type === 'step'))
      || (prop === 'fontSize' && o.type === 'text');
    if (applies) {
      if (propToken !== token) { snapshot(); propToken = token; }
      if (prop === 'width' && o.type === 'step') o.r = Math.max(18, value * 4);
      else o[prop] = value;
    }
  }
  syncProps();
  render();
}

function syncProps() {
  const o = byId(state.selected);
  const color = o && o.color ? o.color : state.style.color;
  const width = o && o.width ? o.width : state.style.width;
  const fontSize = o && o.fontSize ? o.fontSize : state.style.fontSize;
  document.querySelectorAll('.swatch').forEach((b) => b.classList.toggle('on', b.dataset.color.toLowerCase() === color.toLowerCase()));
  $('#colorInput').value = color;
  $('#width').value = width;
  $('#widthVal').textContent = `${width}px`;
  $('#fontSize').value = fontSize;
  $('#fontVal').textContent = `${fontSize}px`;
  $('#nextStep').value = state.nextStep;
  $('#selActions').hidden = !o;
  $('#undo').disabled = !undoStack.length;
  $('#redo').disabled = !redoStack.length;
}

$('#colorInput').addEventListener('input', (e) => applyStyle('color', e.target.value));
$('#width').addEventListener('input', (e) => applyStyle('width', Number(e.target.value)));
$('#fontSize').addEventListener('input', (e) => applyStyle('fontSize', Number(e.target.value)));
$('#nextStep').addEventListener('change', (e) => { state.nextStep = Math.max(1, Number(e.target.value) || 1); });
$('#deleteSel').addEventListener('click', deleteSelected);

function deleteSelected() {
  if (!state.selected) return;
  snapshot();
  state.objects = state.objects.filter((o) => o.id !== state.selected);
  state.selected = null;
  syncProps();
  render();
}

// ------------------------------------------------------------------ zoom

function applyZoom() {
  if (!state.base) return;
  const stage = $('#stage');
  if (state.fit) {
    const availW = stage.clientWidth - 40;
    const availH = stage.clientHeight - 40;
    state.zoom = Math.min(1, availW / state.base.width, availH / state.base.height);
    // Retina captures are 2x: show them at their natural on-screen size when they fit.
    const natural = 1 / (window.devicePixelRatio || 1);
    if (state.zoom > natural && state.base.width * natural > 200) state.zoom = Math.max(natural, Math.min(state.zoom, 1));
  }
  canvas.style.width = `${Math.round(state.base.width * state.zoom)}px`;
  canvas.style.height = `${Math.round(state.base.height * state.zoom)}px`;
  $('#zoomVal').textContent = `${Math.round(state.zoom * 100)}%`;
  render();
}

function zoomBy(f) {
  state.fit = false;
  state.zoom = Math.min(8, Math.max(0.05, state.zoom * f));
  applyZoom();
}

$('#zoomIn').addEventListener('click', () => zoomBy(1.25));
$('#zoomOut').addEventListener('click', () => zoomBy(0.8));
$('#zoomFit').addEventListener('click', () => { state.fit = true; applyZoom(); });
window.addEventListener('resize', () => { if (state.fit) applyZoom(); });
$('#stage').addEventListener('wheel', (e) => {
  if (!(e.ctrlKey || e.metaKey) || state.kind !== 'image') return;
  e.preventDefault();
  zoomBy(e.deltaY < 0 ? 1.1 : 0.9);
}, { passive: false });

// ------------------------------------------------------------------ files

function setBase(c, keepZoom) {
  state.base = c;
  canvas.width = c.width;
  canvas.height = c.height;
  $('#dims').textContent = `${c.width} × ${c.height}px`;
  if (!keepZoom) state.fit = true;
  applyZoom();
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext('2d').drawImage(img, 0, 0);
      resolve(c);
    };
    img.onerror = reject;
    img.src = dataUrl;
  });
}

function showView(kind) {
  state.kind = kind;
  $('#canvasWrap').hidden = kind !== 'image';
  $('#video').hidden = kind !== 'video';
  $('#empty').hidden = !!kind;
  document.body.classList.toggle('videoMode', kind === 'video');
  if (kind !== 'video') { $('#video').pause(); $('#video').removeAttribute('src'); }
}

async function openFile(file) {
  if (!file) return;
  commitText();
  // Switching captures keeps your work: annotations are saved into the current image first.
  if (state.dirty && state.kind === 'image' && file !== state.file) await save(true);
  let info;
  try {
    info = await api.readFile(file);
  } catch {
    toast('Could not open that file');
    return;
  }
  state.file = info.path;
  state.objects = [];
  state.selected = null;
  state.nextStep = 1;
  undoStack = [];
  redoStack = [];
  $('#fileName').textContent = info.name;

  if (info.kind === 'video') {
    showView('video');
    $('#video').src = info.url;
    $('#dims').textContent = '';
    $('#zoomVal').textContent = '';
  } else {
    showView('image');
    setBase(await loadImage(info.dataUrl), false);
  }
  setDirty(false);
  syncProps();
  markRecent();
}

async function save(quiet = false) {
  if (state.kind !== 'image') return;
  commitText();
  const file = await api.saveImage({ file: state.file, dataUrl: exportDataUrl() });
  state.file = file;
  setDirty(false);
  if (!quiet) toast('Saved');
}

async function saveAs() {
  if (!state.kind) return;
  commitText();
  const name = state.file ? state.file.split(/[\\/]/).pop() : 'capture.png';
  const out = state.kind === 'image'
    ? await api.saveImageAs({ dataUrl: exportDataUrl(), defaultName: name })
    : await api.saveImageAs({ srcFile: state.file, defaultName: name });
  if (out) toast('Saved a copy');
}

async function copy() {
  if (state.kind !== 'image') return;
  commitText();
  await api.copyImage(exportDataUrl());
  toast('Copied to clipboard');
}

$('#save').addEventListener('click', save);
$('#saveAs').addEventListener('click', saveAs);
$('#copy').addEventListener('click', copy);
$('#undo').addEventListener('click', undo);
$('#redo').addEventListener('click', redo);
$('#newCapture').addEventListener('click', () => api.showPanel());
$('#openFolder').addEventListener('click', () => api.openFolder());
$('#showInFolder').addEventListener('click', () => state.file && api.showInFolder(state.file));

// ------------------------------------------------------------------ recent strip

async function refreshRecent() {
  const items = await api.listCaptures();
  const wrap = $('#recent');
  wrap.textContent = '';
  for (const it of items) {
    const t = document.createElement('div');
    t.className = 'thumb';
    t.dataset.path = it.path;
    t.title = it.name;
    if (it.kind === 'video') {
      const v = document.createElement('video');
      v.src = `${it.url}#t=0.5`;
      v.muted = true;
      v.preload = 'metadata';
      t.appendChild(v);
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = '▶ video';
      t.appendChild(badge);
    } else {
      const img = document.createElement('img');
      img.loading = 'lazy';
      img.src = it.url;
      t.appendChild(img);
    }
    const del = document.createElement('button');
    del.className = 'del';
    del.textContent = '✕';
    del.title = 'Move to Trash';
    del.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (await api.deleteFile(it.path) && it.path === state.file) {
        state.file = null;
        setDirty(false);
        showView(null);
        $('#fileName').textContent = '—';
        $('#dims').textContent = '';
      }
    });
    t.appendChild(del);
    t.addEventListener('click', () => openFile(it.path));
    wrap.appendChild(t);
  }
  markRecent();
}

function markRecent() {
  document.querySelectorAll('.thumb').forEach((t) => t.classList.toggle('on', t.dataset.path === state.file));
}

// ------------------------------------------------------------------ keyboard

document.addEventListener('keydown', async (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  const mod = e.metaKey || e.ctrlKey;
  const k = e.key.toLowerCase();

  if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
  if (mod && k === 'y') { e.preventDefault(); redo(); return; }
  if (mod && k === 's') { e.preventDefault(); if (e.shiftKey) saveAs(); else save(); return; }
  if (mod && k === 'c') { e.preventDefault(); copy(); return; }
  if (mod && k === 'v') {
    e.preventDefault();
    const file = await api.pasteAsCapture();
    if (file) openFile(file); else toast('No image on the clipboard');
    return;
  }
  if (mod && (k === '=' || k === '+')) { e.preventDefault(); zoomBy(1.25); return; }
  if (mod && k === '-') { e.preventDefault(); zoomBy(0.8); return; }
  if (mod && k === '0') { e.preventDefault(); state.fit = true; applyZoom(); return; }
  if (mod) return;

  if ((e.key === 'Delete' || e.key === 'Backspace') && state.selected) { e.preventDefault(); deleteSelected(); return; }
  if (e.key === 'Escape') { state.selected = null; cropRect = null; draft = null; drag = null; syncProps(); render(); return; }
  if (state.selected && e.key.startsWith('Arrow')) {
    e.preventDefault();
    const o = byId(state.selected);
    const step = e.shiftKey ? 10 : 1;
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    if (propToken !== `${o.id}:nudge`) { snapshot(); propToken = `${o.id}:nudge`; }
    moveObject(o, clone(o), dx, dy);
    render();
    return;
  }
  const tool = TOOLS.find((t) => t.key === k);
  if (tool && state.kind === 'image') setTool(tool.id);
});

// The main process asks the user before closing when this cancels the unload.
window.addEventListener('beforeunload', (e) => {
  if (state.dirty) e.returnValue = false;
});

// ------------------------------------------------------------------ boot

(async () => {
  buildTools();
  setTool('arrow');
  syncProps();
  showView(null);
  await refreshRecent();
  api.onEditorOpen((file) => openFile(file));
  api.onCapturesChanged(refreshRecent);
})();
