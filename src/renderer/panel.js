'use strict';

const api = window.proofshot;
const $ = (s) => document.querySelector(s);

let settings;
let kind = 'image';

function prettyAccel(accel, platform) {
  if (!accel) return '';
  const mac = platform === 'darwin';
  return accel
    .replace('CommandOrControl', mac ? '⌘' : 'Ctrl')
    .replace('Alt', mac ? '⌥' : 'Alt')
    .replace('Shift', mac ? '⇧' : 'Shift')
    .split('+').join(mac ? '' : '+');
}

async function render() {
  const s = settings[kind];
  document.body.classList.toggle('video', kind === 'video');
  document.querySelectorAll('#kind button').forEach((b) => b.classList.toggle('on', b.dataset.kind === kind));
  document.querySelectorAll('#mode button').forEach((b) => b.classList.toggle('on', b.dataset.mode === s.mode));
  document.querySelectorAll('.toggles').forEach((t) => { t.hidden = t.dataset.for !== kind; });
  $('#delay').value = String(s.delay);
  $('#openEditor').checked = !!settings.image.openEditor;
  $('#copy').checked = !!settings.image.copy;
  $('#mic').checked = !!settings.video.mic;
  $('#goLabel').textContent = kind === 'image' ? 'Capture' : 'Record';
  $('#shortcut').textContent = prettyAccel(settings.shortcuts[kind], await api.platform());
}

async function update(patch) {
  settings = await api.setSettings({ [kind]: patch });
  render();
}

document.querySelectorAll('#kind button').forEach((b) =>
  b.addEventListener('click', () => { kind = b.dataset.kind; render(); }));
document.querySelectorAll('#mode button').forEach((b) =>
  b.addEventListener('click', () => update({ mode: b.dataset.mode })));
$('#delay').addEventListener('change', (e) => update({ delay: Number(e.target.value) }));
$('#openEditor').addEventListener('change', (e) => update({ openEditor: e.target.checked }));
$('#copy').addEventListener('change', (e) => update({ copy: e.target.checked }));
$('#mic').addEventListener('change', (e) => update({ mic: e.target.checked }));

$('#go').addEventListener('click', () => {
  if (kind === 'image') api.captureImage(); else api.captureVideo();
});
$('#openEditorBtn').addEventListener('click', () => api.openEditor());
$('#folderBtn').addEventListener('click', () => api.openFolder());

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') $('#go').click();
});

(async () => {
  settings = await api.getSettings();
  if ((await api.platform()) !== 'darwin') document.body.classList.add('win');
  render();
})();
