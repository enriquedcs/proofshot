'use strict';

// Full-screen region selector shown over a frozen screenshot of one display.
const api = window.proofshot;
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
const help = document.getElementById('help');

let start = null;
let cur = null;
let mouse = null;
let dpr = window.devicePixelRatio || 1;

function resize() {
  dpr = window.devicePixelRatio || 1;
  canvas.width = innerWidth * dpr;
  canvas.height = innerHeight * dpr;
  canvas.style.width = innerWidth + 'px';
  canvas.style.height = innerHeight + 'px';
  draw();
}

function rect() {
  if (!start || !cur) return null;
  return {
    x: Math.min(start.x, cur.x),
    y: Math.min(start.y, cur.y),
    width: Math.abs(cur.x - start.x),
    height: Math.abs(cur.y - start.y),
  };
}

function draw() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.fillRect(0, 0, innerWidth, innerHeight);

  const r = rect();
  if (r && r.width > 0 && r.height > 0) {
    ctx.clearRect(r.x, r.y, r.width, r.height);
    ctx.strokeStyle = '#4f8cff';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.width, r.height);
    const label = `${Math.round(r.width * dpr)} × ${Math.round(r.height * dpr)}`;
    ctx.font = '12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const tw = ctx.measureText(label).width + 12;
    let lx = r.x;
    let ly = r.y - 24;
    if (ly < 4) ly = r.y + 6;
    ctx.fillStyle = 'rgba(20, 22, 28, .9)';
    ctx.fillRect(lx, ly, tw, 20);
    ctx.fillStyle = '#fff';
    ctx.fillText(label, lx + 6, ly + 14);
  } else if (mouse) {
    // crosshair guides
    ctx.strokeStyle = 'rgba(79, 140, 255, .8)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, mouse.y + 0.5); ctx.lineTo(innerWidth, mouse.y + 0.5);
    ctx.moveTo(mouse.x + 0.5, 0); ctx.lineTo(mouse.x + 0.5, innerHeight);
    ctx.stroke();
  }
}

window.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  start = { x: e.clientX, y: e.clientY };
  cur = { ...start };
  draw();
});
window.addEventListener('mousemove', (e) => {
  mouse = { x: e.clientX, y: e.clientY };
  if (start) cur = { ...mouse };
  draw();
});
window.addEventListener('mouseup', (e) => {
  if (!start) return;
  cur = { x: e.clientX, y: e.clientY };
  const r = rect();
  start = null;
  if (r.width < 4 || r.height < 4) {
    // A simple click captures the whole display.
    api.overlayDone({ full: true });
  } else {
    api.overlayDone(r);
  }
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') api.overlayDone(null);
  if (e.key === 'Enter') api.overlayDone({ full: true });
});
window.addEventListener('contextmenu', () => api.overlayDone(null));
window.addEventListener('resize', resize);

api.onOverlayInit(({ bgUrl, purpose, isCursorDisplay }) => {
  document.getElementById('bg').src = bgUrl;
  if (isCursorDisplay) {
    const what = purpose === 'video' ? 'record' : 'capture';
    help.innerHTML = `Drag to select an area to ${what} · <b>Click</b> for the whole screen · <b>Esc</b> to cancel`;
    help.hidden = false;
    setTimeout(() => { help.hidden = true; }, 3500);
  }
  resize();
});

resize();
