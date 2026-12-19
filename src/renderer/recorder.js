'use strict';

// Recording control bar. It also owns the MediaRecorder. The main process answers
// getDisplayMedia() with the screen or window the user picked.
const api = window.proofshot;
const $ = (s) => document.querySelector(s);

let recorder = null;
let chunks = [];
let streams = [];
let timer = null;
let elapsed = 0;
let cancelled = false;
let stopRequested = false;
let mimeType = '';
let cropLoop = null;

const MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

function fmt(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function setStatus(text) { $('#status').textContent = text; }

async function countdown(seconds) {
  for (let i = seconds; i > 0; i--) {
    if (stopRequested) return false;
    setStatus(`Starting in ${i}…`);
    $('#time').textContent = String(i);
    await new Promise((r) => setTimeout(r, 1000));
  }
  return !stopRequested;
}

/** Crop a display stream to a region (DIP rect) by drawing it to a canvas. */
async function cropStream(stream, crop, displaySize) {
  const video = document.createElement('video');
  video.srcObject = stream;
  video.muted = true;
  await video.play();
  const scale = video.videoWidth / displaySize.width;
  const sx = Math.round(crop.x * scale);
  const sy = Math.round(crop.y * scale);
  // Even dimensions keep H.264 encoders happy.
  const sw = Math.round(crop.width * scale) & ~1;
  const sh = Math.round(crop.height * scale) & ~1;
  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d');
  const draw = () => ctx.drawImage(video, sx, sy, sw, sh, 0, 0, sw, sh);
  draw();
  cropLoop = setInterval(draw, 1000 / 30);
  return canvas.captureStream(30);
}

async function start(init) {
  try {
    if (init.delay > 0 && !(await countdown(init.delay))) return finish();

    const display = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 30, max: 30 } },
      audio: false,
    });
    streams.push(display);
    // If the source goes away (window closed), stop cleanly.
    display.getVideoTracks()[0].addEventListener('ended', () => stop());

    let videoStream = display;
    if (init.crop) {
      videoStream = await cropStream(display, init.crop, init.displaySize);
      streams.push(videoStream);
    }

    const tracks = [...videoStream.getVideoTracks()];
    if (init.mic) {
      try {
        const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        streams.push(mic);
        tracks.push(...mic.getAudioTracks());
      } catch (e) {
        console.warn('Microphone unavailable:', e);
      }
    }

    mimeType = MIME_CANDIDATES.find((t) => MediaRecorder.isTypeSupported(t)) || '';
    recorder = new MediaRecorder(new MediaStream(tracks), {
      mimeType: mimeType || undefined,
      videoBitsPerSecond: 8_000_000,
    });
    recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    recorder.onstop = save;
    recorder.start(1000);

    if (stopRequested) return stop();

    $('#bar').classList.add('live');
    $('#pause').disabled = false;
    setStatus(init.mic ? 'Recording with mic' : 'Recording');
    $('#time').textContent = fmt(0);
    timer = setInterval(() => {
      if (recorder && recorder.state === 'recording') {
        elapsed++;
        $('#time').textContent = fmt(elapsed);
      }
    }, 1000);
  } catch (e) {
    cleanup();
    api.closeRecorder(`Could not start recording: ${e.message || e}`);
  }
}

function cleanup() {
  clearInterval(timer);
  clearInterval(cropLoop);
  for (const s of streams) s.getTracks().forEach((t) => t.stop());
  streams = [];
}

async function save() {
  cleanup();
  if (cancelled || !chunks.length) return finish();
  setStatus('Saving…');
  const type = mimeType.split(';')[0] || 'video/webm';
  const blob = new Blob(chunks, { type });
  const buffer = await blob.arrayBuffer();
  await api.saveRecording({ buffer, ext: type.includes('mp4') ? 'mp4' : 'webm' });
}

function finish() {
  cleanup();
  api.closeRecorder(null);
}

function stop() {
  stopRequested = true;
  if (recorder && recorder.state !== 'inactive') recorder.stop();
  else if (!recorder) finish();
}

$('#stop').addEventListener('click', stop);
$('#pause').addEventListener('click', () => {
  if (!recorder) return;
  if (recorder.state === 'recording') {
    recorder.pause();
    $('#pause').textContent = 'Resume';
    $('#bar').classList.add('paused');
    setStatus('Paused');
  } else if (recorder.state === 'paused') {
    recorder.resume();
    $('#pause').textContent = 'Pause';
    $('#bar').classList.remove('paused');
    setStatus('Recording');
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { cancelled = true; stop(); }
});

api.onRecorderStop(stop);
api.onRecorderInit(start);
