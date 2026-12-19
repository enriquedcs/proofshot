'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);
const on = (channel) => (fn) => {
  const listener = (_e, ...args) => fn(...args);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld('proofshot', {
  // settings
  getSettings: invoke('settings:get'),
  setSettings: invoke('settings:set'),

  // capture
  captureImage: invoke('capture:image'),
  captureVideo: invoke('capture:video'),

  // app
  showPanel: invoke('app:showPanel'),
  openEditor: invoke('app:openEditor'),
  openFolder: invoke('app:openFolder'),
  platform: invoke('app:platform'),

  // files
  listCaptures: invoke('captures:list'),
  readFile: invoke('file:read'),
  showInFolder: invoke('file:showInFolder'),
  deleteFile: invoke('file:delete'),
  saveImage: invoke('image:save'),
  saveImageAs: invoke('image:saveAs'),
  copyImage: invoke('clipboard:writeImage'),
  pasteAsCapture: invoke('clipboard:pasteAsCapture'),

  // region overlay
  onOverlayInit: on('overlay:init'),
  overlayDone: (rect) => ipcRenderer.send('overlay:done', rect),

  // window picker
  listWindows: invoke('picker:list'),
  pickWindow: (id) => ipcRenderer.send('picker:choose', id),

  // recorder
  onRecorderInit: on('recorder:init'),
  onRecorderStop: on('recorder:stop'),
  saveRecording: invoke('recorder:save'),
  closeRecorder: invoke('recorder:close'),

  // editor
  onEditorOpen: on('editor:open'),
  onCapturesChanged: on('captures:changed'),
});
