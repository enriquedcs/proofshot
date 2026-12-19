'use strict';

const api = window.proofshot;
const grid = document.getElementById('grid');

document.getElementById('cancel').addEventListener('click', () => api.pickWindow(null));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') api.pickWindow(null); });

(async () => {
  const wins = await api.listWindows();
  grid.textContent = '';
  if (!wins.length) {
    const d = document.createElement('div');
    d.className = 'empty';
    d.textContent = 'No windows found. Check the Screen Recording permission.';
    grid.appendChild(d);
    return;
  }
  for (const w of wins) {
    const item = document.createElement('div');
    item.className = 'item';
    item.tabIndex = 0;

    const thumb = document.createElement('div');
    thumb.className = 'thumb';
    const img = document.createElement('img');
    img.src = w.thumb;
    thumb.appendChild(img);

    const name = document.createElement('div');
    name.className = 'name';
    if (w.icon) {
      const ic = document.createElement('img');
      ic.src = w.icon;
      name.appendChild(ic);
    }
    name.appendChild(document.createTextNode(w.name));
    name.title = w.name;

    item.append(thumb, name);
    item.addEventListener('click', () => api.pickWindow(w.id));
    item.addEventListener('keydown', (e) => { if (e.key === 'Enter') api.pickWindow(w.id); });
    grid.appendChild(item);
  }
})();
