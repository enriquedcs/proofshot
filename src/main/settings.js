'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  capturesDir: null, // null = <Pictures>/ProofShot
  image: { mode: 'region', delay: 0, copy: true, openEditor: true },
  video: { mode: 'region', delay: 3, mic: false },
  shortcuts: {
    image: 'CommandOrControl+Alt+S',
    video: 'CommandOrControl+Alt+V',
  },
};

let file = null;

function isObject(v) {
  return v && typeof v === 'object' && !Array.isArray(v);
}

function merge(base, patch) {
  const out = { ...base };
  for (const [k, v] of Object.entries(patch || {})) {
    out[k] = isObject(v) && isObject(base[k]) ? merge(base[k], v) : v;
  }
  return out;
}

function load(userDataDir) {
  file = path.join(userDataDir, 'settings.json');
  try {
    return merge(DEFAULTS, JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    return merge(DEFAULTS, {});
  }
}

function save(settings) {
  if (file) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(settings, null, 2));
  }
  return settings;
}

module.exports = { DEFAULTS, merge, load, save };
