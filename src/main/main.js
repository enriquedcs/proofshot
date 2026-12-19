'use strict';

const {
  app, BrowserWindow, ipcMain, desktopCapturer, screen, clipboard, nativeImage,
  globalShortcut, Tray, Menu, dialog, shell, systemPreferences, session, ClipboardItem,
} = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { pathToFileURL } = require('url');
const settingsStore = require('./settings');

const isMac = process.platform === 'darwin';
const RENDERER = path.join(__dirname, '..', 'renderer');
const ASSETS = path.join(__dirname, '..', '..', 'assets');
const PRELOAD = path.join(__dirname, 'preload.js');

let settings;
let panelWin = null;
let editorWin = null;
let recorderWin = null;
let pickerWin = null;
let tray = null;
let pendingSourceId = null;
let isQuitting = false;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- files

function capturesDir() {
  const dir = settings.capturesDir || path.join(app.getPath('pictures'), 'ProofShot');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function newCapturePath(ext) {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
  let file = path.join(capturesDir(), `ProofShot_${stamp}.${ext}`);
  let i = 2;
  while (fs.existsSync(file)) file = path.join(capturesDir(), `ProofShot_${stamp}_${i++}.${ext}`);
  return file;
}

function listCaptures(limit = 40) {
  const dir = capturesDir();
  const exts = new Set(['.png', '.jpg', '.jpeg', '.mp4', '.webm']);
  return fs.readdirSync(dir)
    .filter((f) => exts.has(path.extname(f).toLowerCase()))
    .map((f) => {
      const full = path.join(dir, f);
      const st = fs.statSync(full);
      const ext = path.extname(f).toLowerCase();
      return {
        path: full,
        name: f,
        url: pathToFileURL(full).href + `?t=${st.mtimeMs}`,
        kind: ext === '.mp4' || ext === '.webm' ? 'video' : 'image',
        mtime: st.mtimeMs,
      };
    })
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, limit);
}

function notifyCapturesChanged() {
  if (editorWin && !editorWin.isDestroyed()) editorWin.webContents.send('captures:changed');
}

// ---------------------------------------------------------------- clipboard
// Electron's clipboard is asynchronous and follows the W3C ClipboardItem model.

async function copyPngToClipboard(png) {
  await clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })]);
}

async function readClipboardPng() {
  const items = await clipboard.read();
  for (const item of items) {
    if (item.types.includes('image/png')) {
      const blob = await item.getType('image/png');
      return Buffer.from(await blob.arrayBuffer());
    }
  }
  return null;
}

// ---------------------------------------------------------------- permissions

async function ensureScreenPermission() {
  if (!isMac) return true;
  if (systemPreferences.getMediaAccessStatus('screen') === 'granted') return true;
  // Asking for sources triggers the macOS prompt the first time.
  await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }).catch(() => {});
  if (systemPreferences.getMediaAccessStatus('screen') === 'granted') return true;
  const r = await dialog.showMessageBox({
    type: 'warning',
    message: 'ProofShot needs Screen Recording permission',
    detail:
      'Open System Settings > Privacy & Security > Screen & System Audio Recording, turn on ProofShot ' +
      '(or "Electron" while running from source), then quit and reopen ProofShot.',
    buttons: ['Open System Settings', 'Cancel'],
    defaultId: 0,
  });
  if (r.response === 0) {
    shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
  }
  return false;
}

// ---------------------------------------------------------------- screen grabbing

async function grabDisplays() {
  const displays = screen.getAllDisplays();
  const maxW = Math.max(...displays.map((d) => Math.round(d.size.width * d.scaleFactor)));
  const maxH = Math.max(...displays.map((d) => Math.round(d.size.height * d.scaleFactor)));
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: maxW, height: maxH } });
  return displays
    .map((display, i) => {
      const source = sources.find((s) => String(s.display_id) === String(display.id)) || sources[i];
      return source ? { display, source } : null;
    })
    .filter(Boolean);
}

function cursorDisplayShot(shots) {
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  return shots.find((s) => s.display.id === d.id) || shots[0];
}

/** Crop a display shot to a rect given in display DIPs (rect null = whole display). */
function cropShot(shot, rect) {
  const img = shot.source.thumbnail;
  if (!rect) return img;
  const size = img.getSize();
  const sf = size.width / shot.display.bounds.width;
  const x = Math.max(0, Math.round(rect.x * sf));
  const y = Math.max(0, Math.round(rect.y * sf));
  const width = Math.min(size.width - x, Math.round(rect.width * sf));
  const height = Math.min(size.height - y, Math.round(rect.height * sf));
  return img.crop({ x, y, width, height });
}

// ---------------------------------------------------------------- region overlay

/**
 * Shows a full-screen overlay on every display with a frozen screenshot and lets the user drag a
 * rectangle. Resolves { shot, rect } (rect null = whole display clicked) or null if cancelled.
 */
function selectRegion(shots, purpose) {
  return new Promise((resolve) => {
    const wins = [];
    let finished = false;
    const tmpFiles = [];

    const finish = (result) => {
      if (finished) return;
      finished = true;
      ipcMain.removeListener('overlay:done', onDone);
      for (const w of wins) if (!w.isDestroyed()) w.destroy();
      for (const f of tmpFiles) fs.promises.unlink(f).catch(() => {});
      resolve(result);
    };

    const onDone = (event, rect) => {
      const idx = wins.findIndex((w) => !w.isDestroyed() && w.webContents === event.sender);
      if (idx === -1) return;
      finish(rect === null ? null : { shot: shots[idx], rect: rect.full ? null : rect });
    };
    ipcMain.on('overlay:done', onDone);

    shots.forEach((shot, i) => {
      const { bounds } = shot.display;
      const bgFile = path.join(os.tmpdir(), `proofshot-overlay-${process.pid}-${Date.now()}-${i}.jpg`);
      fs.writeFileSync(bgFile, shot.source.thumbnail.toJPEG(85));
      tmpFiles.push(bgFile);

      const win = new BrowserWindow({
        x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height,
        frame: false, show: false, resizable: false, movable: false, minimizable: false,
        maximizable: false, fullscreenable: false, skipTaskbar: true, hasShadow: false,
        enableLargerThanScreen: true, alwaysOnTop: true, backgroundColor: '#000000',
        webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true },
      });
      win.setAlwaysOnTop(true, 'screen-saver');
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      win.setBounds(bounds);
      win.loadFile(path.join(RENDERER, 'overlay.html'));
      win.webContents.once('did-finish-load', () => {
        win.webContents.send('overlay:init', {
          bgUrl: pathToFileURL(bgFile).href,
          purpose,
          isCursorDisplay: shot === cursorDisplayShot(shots),
        });
        win.show();
        if (shot === cursorDisplayShot(shots)) win.focus();
      });
      win.on('closed', () => { if (!finished) finish(null); });
      wins.push(win);
    });
  });
}

// ---------------------------------------------------------------- window picker

async function listWindows() {
  const sources = await desktopCapturer.getSources({
    types: ['window'], thumbnailSize: { width: 360, height: 220 }, fetchWindowIcons: true,
  });
  return sources
    .filter((s) => s.name && !/^ProofShot/.test(s.name) && !s.thumbnail.isEmpty())
    .map((s) => ({
      id: s.id,
      name: s.name,
      thumb: s.thumbnail.toDataURL(),
      icon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : null,
    }));
}

function pickWindow(purpose) {
  return new Promise((resolve) => {
    if (pickerWin && !pickerWin.isDestroyed()) pickerWin.destroy();
    let done = false;
    const finish = (id) => {
      if (done) return;
      done = true;
      ipcMain.removeListener('picker:choose', onChoose);
      if (pickerWin && !pickerWin.isDestroyed()) pickerWin.destroy();
      pickerWin = null;
      resolve(id);
    };
    const onChoose = (_e, id) => finish(id || null);
    ipcMain.on('picker:choose', onChoose);

    pickerWin = new BrowserWindow({
      width: 820, height: 560, title: purpose === 'video' ? 'Choose a window to record' : 'Choose a window to capture',
      alwaysOnTop: true, backgroundColor: '#14161c', autoHideMenuBar: true,
      webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true },
    });
    pickerWin.loadFile(path.join(RENDERER, 'picker.html'));
    pickerWin.on('closed', () => finish(null));
  });
}

async function grabWindow(id) {
  const displays = screen.getAllDisplays();
  const maxW = Math.max(...displays.map((d) => Math.round(d.size.width * d.scaleFactor)));
  const maxH = Math.max(...displays.map((d) => Math.round(d.size.height * d.scaleFactor)));
  const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: maxW, height: maxH } });
  const src = sources.find((s) => s.id === id);
  return src ? src.thumbnail : null;
}

// ---------------------------------------------------------------- image capture

function hidePanel() {
  if (panelWin && !panelWin.isDestroyed() && panelWin.isVisible()) panelWin.hide();
}

async function captureImage(opts = {}) {
  const o = { ...settings.image, ...opts };
  if (recorderWin) return;
  if (!(await ensureScreenPermission())) return;
  hidePanel();

  let image = null;
  if (o.mode === 'window') {
    const id = await pickWindow('image');
    if (!id) return;
    await sleep(250 + o.delay * 1000);
    image = await grabWindow(id);
  } else {
    await sleep(250 + o.delay * 1000); // let our own windows disappear
    const shots = await grabDisplays();
    if (!shots.length) return;
    if (o.mode === 'fullscreen') {
      image = cropShot(cursorDisplayShot(shots), null);
    } else {
      const sel = await selectRegion(shots, 'image');
      if (!sel) return;
      image = cropShot(sel.shot, sel.rect);
    }
  }
  if (!image || image.isEmpty()) {
    dialog.showErrorBox('Capture failed', 'The capture came back empty. Check the Screen Recording permission.');
    return;
  }

  const file = newCapturePath('png');
  const png = image.toPNG();
  fs.writeFileSync(file, png);
  if (o.copy) await copyPngToClipboard(png).catch((e) => console.warn('Clipboard copy failed:', e));
  notifyCapturesChanged();
  if (o.openEditor) openEditor(file);
}

// ---------------------------------------------------------------- video capture

async function captureVideo(opts = {}) {
  const o = { ...settings.video, ...opts };
  if (recorderWin) { stopRecording(); return; }
  if (!(await ensureScreenPermission())) return;
  hidePanel();

  let sourceId = null;
  let crop = null;
  let display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());

  if (o.mode === 'window') {
    sourceId = await pickWindow('video');
    if (!sourceId) return;
  } else {
    await sleep(250);
    const shots = await grabDisplays();
    if (!shots.length) return;
    let shot = cursorDisplayShot(shots);
    if (o.mode === 'region') {
      const sel = await selectRegion(shots, 'video');
      if (!sel) return;
      shot = sel.shot;
      crop = sel.rect;
    }
    display = shot.display;
    sourceId = shot.source.id;
  }

  if (o.mic && isMac && systemPreferences.getMediaAccessStatus('microphone') !== 'granted') {
    await systemPreferences.askForMediaAccess('microphone');
  }

  pendingSourceId = sourceId;
  openRecorder(display, {
    crop,
    displaySize: { width: display.bounds.width, height: display.bounds.height },
    mic: !!o.mic,
    delay: o.delay,
  });
}

function openRecorder(display, init) {
  const W = 360;
  const H = 56;
  const wa = display.workArea;
  recorderWin = new BrowserWindow({
    x: Math.round(wa.x + (wa.width - W) / 2), y: Math.round(wa.y + wa.height - H - 24),
    width: W, height: H, frame: false, resizable: false, maximizable: false, minimizable: false,
    fullscreenable: false, alwaysOnTop: true, skipTaskbar: true, transparent: true, hasShadow: true,
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  recorderWin.setAlwaysOnTop(true, 'screen-saver');
  recorderWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // Keep the control bar out of the recording itself.
  recorderWin.setContentProtection(true);
  recorderWin.loadFile(path.join(RENDERER, 'recorder.html'));
  recorderWin.webContents.once('did-finish-load', () => recorderWin.webContents.send('recorder:init', init));
  recorderWin.on('closed', () => { recorderWin = null; pendingSourceId = null; updateTrayMenu(); });
  updateTrayMenu();
}

function stopRecording() {
  if (recorderWin && !recorderWin.isDestroyed()) recorderWin.webContents.send('recorder:stop');
}

// ---------------------------------------------------------------- windows

function showPanel() {
  if (panelWin && !panelWin.isDestroyed()) {
    panelWin.show();
    panelWin.focus();
    return;
  }
  panelWin = new BrowserWindow({
    width: 520, height: 300, resizable: false, maximizable: false, fullscreenable: false,
    title: 'ProofShot', backgroundColor: '#14161c', autoHideMenuBar: true,
    titleBarStyle: isMac ? 'hiddenInset' : 'default', show: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true },
  });
  panelWin.loadFile(path.join(RENDERER, 'panel.html'));
  panelWin.once('ready-to-show', () => panelWin.show());
  panelWin.on('close', (e) => {
    if (!isQuitting) { e.preventDefault(); panelWin.hide(); }
  });
}

function openEditor(file) {
  if (editorWin && !editorWin.isDestroyed()) {
    if (file) editorWin.webContents.send('editor:open', file);
    if (editorWin.isMinimized()) editorWin.restore();
    editorWin.show();
    editorWin.focus();
    return;
  }
  const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  editorWin = new BrowserWindow({
    width: Math.min(1400, wa.width - 80), height: Math.min(920, wa.height - 60),
    minWidth: 900, minHeight: 560, title: 'ProofShot Editor', backgroundColor: '#1b1e26',
    autoHideMenuBar: true, show: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true },
  });
  editorWin.loadFile(path.join(RENDERER, 'editor.html'));
  editorWin.webContents.once('did-finish-load', () => {
    const latest = file || (listCaptures(1)[0] || {}).path;
    if (latest) editorWin.webContents.send('editor:open', latest);
  });
  editorWin.once('ready-to-show', () => editorWin.show());
  editorWin.webContents.on('will-prevent-unload', (e) => {
    const choice = dialog.showMessageBoxSync(editorWin, {
      type: 'question', buttons: ['Discard changes', 'Cancel'], defaultId: 1, cancelId: 1,
      message: 'You have unsaved changes in the editor.',
      detail: 'Close the editor and discard them?',
    });
    if (choice === 0) e.preventDefault();
  });
  editorWin.on('closed', () => { editorWin = null; });
}

// ---------------------------------------------------------------- tray, menu, shortcuts

function updateTrayMenu() {
  if (!tray) return;
  const recording = !!recorderWin;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Capture region', accelerator: settings.shortcuts.image, click: () => captureImage({ mode: 'region' }) },
    { label: 'Capture window…', click: () => captureImage({ mode: 'window' }) },
    { label: 'Capture full screen', click: () => captureImage({ mode: 'fullscreen' }) },
    { type: 'separator' },
    recording
      ? { label: 'Stop recording', accelerator: settings.shortcuts.video, click: stopRecording }
      : { label: 'Record screen…', accelerator: settings.shortcuts.video, click: () => captureVideo() },
    { type: 'separator' },
    { label: 'Show capture panel', click: showPanel },
    { label: 'Open editor', click: () => openEditor() },
    { label: 'Open captures folder', click: () => shell.openPath(capturesDir()) },
    { type: 'separator' },
    { label: 'Quit ProofShot', role: 'quit' },
  ]));
  tray.setToolTip(recording ? 'ProofShot (recording)' : 'ProofShot');
}

function createTray() {
  const icon = isMac
    ? nativeImage.createFromPath(path.join(ASSETS, 'trayTemplate.png'))
    : nativeImage.createFromPath(path.join(ASSETS, 'tray.png'));
  if (isMac) icon.setTemplateImage(true);
  tray = new Tray(icon);
  if (!isMac) tray.on('click', showPanel);
  updateTrayMenu();
}

function registerShortcuts() {
  globalShortcut.unregisterAll();
  const bind = (accel, fn) => {
    if (!accel) return;
    try {
      if (!globalShortcut.register(accel, fn)) console.warn(`Shortcut ${accel} is taken by another app`);
    } catch (e) {
      console.warn(`Invalid shortcut ${accel}: ${e.message}`);
    }
  };
  bind(settings.shortcuts.image, () => captureImage({ mode: 'region' }));
  bind(settings.shortcuts.video, () => captureVideo());
}

function buildAppMenu() {
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'Capture',
      submenu: [
        { label: 'Capture region', click: () => captureImage({ mode: 'region' }) },
        { label: 'Capture window…', click: () => captureImage({ mode: 'window' }) },
        { label: 'Capture full screen', click: () => captureImage({ mode: 'fullscreen' }) },
        { type: 'separator' },
        { label: 'Record screen…', click: () => captureVideo() },
        { type: 'separator' },
        { label: 'Show capture panel', click: showPanel },
        { label: 'Open editor', click: () => openEditor() },
      ],
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------------------------------------------------------------- IPC

function registerIpc() {
  ipcMain.handle('settings:get', () => settings);
  ipcMain.handle('settings:set', (_e, patch) => {
    settings = settingsStore.save(settingsStore.merge(settings, patch || {}));
    registerShortcuts();
    updateTrayMenu();
    return settings;
  });

  ipcMain.handle('capture:image', (_e, opts) => captureImage(opts));
  ipcMain.handle('capture:video', (_e, opts) => captureVideo(opts));
  ipcMain.handle('picker:list', () => listWindows());

  ipcMain.handle('app:showPanel', () => showPanel());
  ipcMain.handle('app:openEditor', (_e, file) => openEditor(file));
  ipcMain.handle('app:openFolder', () => shell.openPath(capturesDir()));
  ipcMain.handle('app:platform', () => process.platform);

  ipcMain.handle('captures:list', () => listCaptures());
  ipcMain.handle('file:read', (_e, file) => {
    const ext = path.extname(file).toLowerCase();
    const isVideo = ext === '.mp4' || ext === '.webm';
    if (isVideo) return { kind: 'video', url: pathToFileURL(file).href, path: file, name: path.basename(file) };
    const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png';
    return {
      kind: 'image',
      dataUrl: `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`,
      path: file,
      name: path.basename(file),
    };
  });
  ipcMain.handle('file:showInFolder', (_e, file) => shell.showItemInFolder(file));
  ipcMain.handle('file:delete', async (_e, file) => {
    const r = await dialog.showMessageBox(BrowserWindow.fromWebContents(_e.sender), {
      type: 'question', buttons: ['Move to Trash', 'Cancel'], defaultId: 1,
      message: `Move "${path.basename(file)}" to the Trash?`,
    });
    if (r.response !== 0) return false;
    await shell.trashItem(file);
    notifyCapturesChanged();
    return true;
  });

  ipcMain.handle('image:save', (_e, { file, dataUrl }) => {
    const target = file || newCapturePath('png');
    fs.writeFileSync(target, nativeImage.createFromDataURL(dataUrl).toPNG());
    notifyCapturesChanged();
    return target;
  });
  ipcMain.handle('image:saveAs', async (e, { dataUrl, srcFile, defaultName }) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const ext = srcFile ? path.extname(srcFile).slice(1) : 'png';
    const r = await dialog.showSaveDialog(win, {
      defaultPath: path.join(app.getPath('desktop'), defaultName || `capture.${ext}`),
      filters: srcFile
        ? [{ name: ext.toUpperCase(), extensions: [ext] }]
        : [{ name: 'PNG image', extensions: ['png'] }, { name: 'JPEG image', extensions: ['jpg', 'jpeg'] }],
    });
    if (r.canceled || !r.filePath) return null;
    if (srcFile) {
      fs.copyFileSync(srcFile, r.filePath);
    } else {
      const img = nativeImage.createFromDataURL(dataUrl);
      const isJpg = /\.jpe?g$/i.test(r.filePath);
      fs.writeFileSync(r.filePath, isJpg ? img.toJPEG(92) : img.toPNG());
    }
    return r.filePath;
  });
  ipcMain.handle('clipboard:writeImage', async (_e, dataUrl) => {
    await copyPngToClipboard(nativeImage.createFromDataURL(dataUrl).toPNG());
    return true;
  });
  ipcMain.handle('clipboard:pasteAsCapture', async () => {
    const png = await readClipboardPng().catch(() => null);
    if (!png) return null;
    const file = newCapturePath('png');
    fs.writeFileSync(file, png);
    notifyCapturesChanged();
    return file;
  });

  ipcMain.handle('recorder:save', (_e, { buffer, ext }) => {
    const file = newCapturePath(ext === 'mp4' ? 'mp4' : 'webm');
    fs.writeFileSync(file, Buffer.from(buffer));
    if (recorderWin && !recorderWin.isDestroyed()) recorderWin.destroy();
    notifyCapturesChanged();
    openEditor(file);
    return file;
  });
  ipcMain.handle('recorder:close', (_e, errorMessage) => {
    if (recorderWin && !recorderWin.isDestroyed()) recorderWin.destroy();
    if (errorMessage) dialog.showErrorBox('Recording failed', errorMessage);
  });
}

// ---------------------------------------------------------------- lifecycle

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showPanel);

  app.whenReady().then(() => {
    settings = settingsStore.load(app.getPath('userData'));
    if (isMac && app.dock) app.dock.setIcon(nativeImage.createFromPath(path.join(ASSETS, 'icon.png')));

    // getDisplayMedia() in the recorder window is answered with the source the user chose.
    session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
      try {
        const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } });
        const src = sources.find((s) => s.id === pendingSourceId);
        callback(src ? { video: src } : null);
      } catch {
        callback(null);
      }
    });

    registerIpc();
    buildAppMenu();
    createTray();
    registerShortcuts();
    showPanel();

    app.on('activate', showPanel);
  });

  app.on('before-quit', () => { isQuitting = true; });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  // Stay alive in the tray / menu bar when all windows are closed.
  app.on('window-all-closed', () => {});
}
