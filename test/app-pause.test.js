import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { PresenceTrigger } from '../public/presence.js';
import { hasNearbyFaceInFrame } from '../public/photo-frame.js';

const source = (await readFile(new URL('../public/app.js', import.meta.url), 'utf8'))
  .replace(/^import .*;\n/gm, '').replace(/startCamera\(\);\s*$/, '');

function setup() {
  const elements = new Map();
  const timers = new Map();
  const state = { now: 0, detects: 0, draws: 0, uploads: 0, nextTimer: 0 };
  const classes = () => {
    const values = new Set();
    return { add: value => values.add(value), remove: value => values.delete(value),
      contains: value => values.has(value), toggle: (value, enabled) => enabled ? values.add(value) : values.delete(value) };
  };
  function element(id) {
    if (!elements.has(id)) {
      const listeners = {};
      elements.set(id, { hidden: id === 'countdown', disabled: false, open: false,
        classList: classes(), attributes: {}, textContent: '',
        addEventListener: (event, callback) => { listeners[event] = callback; },
        setAttribute(name, value) { this.attributes[name] = value; },
        showModal() { this.open = true; },
        close() { this.open = false; listeners.close?.(); },
        replaceChildren() {}, decode: async () => {}, click: () => listeners.click?.() });
    }
    return elements.get(id);
  }
  Object.assign(element('camera'), { videoWidth: 1920, videoHeight: 1080, readyState: 2, currentTime: 1 });
  const track = { readyState: 'live', getSettings: () => ({ deviceId: 'test' }) };
  const context = vm.createContext({
    PresenceTrigger, hasNearbyFaceInFrame, AbortController, console,
    prepareDetectionFrame: video => ({ width: video.videoWidth, height: video.videoHeight }),
    performance: { now: () => state.now },
    document: { getElementById: element, createElement: () => ({}), body: { classList: classes() }, hidden: false, addEventListener() {} },
    window: { addEventListener() {} }, navigator: { mediaDevices: { addEventListener() {}, enumerateDevices: async () => [] } },
    Option: class {}, requestAnimationFrame: callback => callback(),
    setTimeout: (callback, ms) => { const id = ++state.nextTimer; timers.set(id, { callback, ms }); return id; },
    clearTimeout: id => timers.delete(id),
    setInterval: callback => { const id = ++state.nextTimer; timers.set(id, { callback, interval: true }); return id; },
    clearInterval: id => timers.delete(id),
    drawFramedPhoto: () => { state.draws++; return { toBlob: callback => callback('photo-blob') }; },
    fetch: async () => { state.uploads++; return state.response ? await state.response() : { ok: true,
      json: async () => ({ imageUrl: '/photos/test.jpg', qrDataUrl: 'qr', url: '/f/test', accessMode: 'internet' }) }; },
    mockStream: { getVideoTracks: () => [track] },
    mockDetector: { detectForVideo: () => { state.detects++; return {
      detections: [{ boundingBox: { originX: 820, originY: 400, width: 180, height: 200 } }] }; } }
  });
  vm.runInContext(source, context);
  const app = vm.runInContext(`stream = mockStream; detector = mockDetector;
    ({ takePhoto, detectionLoop, presence, get paused() { return paused; }, get pendingPhoto() { return pendingPhoto; } })`, context);
  const flush = async () => { for (let i = 0; i < 15; i++) await Promise.resolve(); };
  return { app, state, element, flush, timers,
    pause: () => element('pause').click(),
    tick: now => { state.now = now; element('camera').currentTime++; app.detectionLoop(); },
    runInterval: () => {
      const timer = [...timers.values()].find(timer => timer.interval);
      assert.ok(timer, 'Existe el contador del resultado');
      timer.callback();
    },
    runTimer: ms => {
      const entry = [...timers].find(([, timer]) => timer.ms === ms);
      assert.ok(entry, `Existe temporizador de ${ms} ms`);
      timers.delete(entry[0]); entry[1].callback();
    }
  };
}

test('la pausa cancela la cuenta, bloquea solo la captura automática y reanuda con cuenta nueva', async () => {
  const h = setup();
  h.tick(0); h.tick(1000);
  assert.equal(h.element('countdown').hidden, false);
  h.pause();
  assert.equal(h.element('countdown').hidden, true);
  assert.equal(h.element('presence-status').textContent, 'EN PAUSA');
  assert.equal(h.element('capture').disabled, false);
  assert.equal(h.element('pause-result').attributes['aria-pressed'], 'true');
  const detects = h.state.detects;
  h.tick(10000);
  await h.app.takePhoto({ automatic: true });
  assert.equal(h.state.detects, detects);
  assert.equal(h.state.draws, 0);
  h.pause();
  h.tick(11000);
  assert.equal(h.element('countdown').hidden, true);
  h.tick(12000);
  assert.equal(h.element('countdown-number').textContent, 3);
  assert.equal(h.element('capture').disabled, false);
});

test('pausar y reanudar durante la iluminación cancela la captura automática sin guardarla', async () => {
  const h = setup();
  const capture = h.app.takePhoto({ automatic: true });
  await h.flush();
  assert.equal(h.element('flash').classList.contains('illuminating'), true);
  h.pause(); h.pause();
  await capture;
  h.runTimer(1000);
  await h.flush();
  assert.equal(h.element('flash').classList.contains('illuminating'), false);
  assert.equal(h.state.draws, 0);
  assert.equal(h.state.uploads, 0);
  assert.equal(h.element('capture').disabled, false);
});

test('la pausa cancela la captura automática al esperar un fotograma nuevo', async () => {
  const h = setup();
  let nextFrame;
  h.element('camera').requestVideoFrameCallback = callback => { nextFrame = callback; return 1; };
  h.element('camera').cancelVideoFrameCallback = () => {};
  const capture = h.app.takePhoto({ automatic: true });
  await h.flush(); h.runTimer(1000); await h.flush();
  assert.equal(typeof nextFrame, 'function');
  h.pause();
  await capture;
  nextFrame();
  await h.flush();
  assert.equal(h.state.draws, 0);
  assert.equal(h.state.uploads, 0);
});

test('la foto ya capturada termina de guardarse y cerrar el QR mantiene la pausa', async () => {
  const h = setup();
  let finishUpload;
  h.state.response = () => new Promise(resolve => { finishUpload = resolve; });
  const capture = h.app.takePhoto();
  await h.flush(); h.runTimer(1000); await h.flush();
  assert.equal(h.state.draws, 1);
  h.pause();
  finishUpload({ ok: true, json: async () => ({ imageUrl: '/photo.jpg', qrDataUrl: 'qr', url: '/f/test' }) });
  await capture;
  assert.equal(h.element('result').open, true);
  assert.equal(h.element('qr').src, 'qr');
  assert.equal(h.element('again').disabled, false);
  h.element('again').click();
  assert.equal(h.app.paused, true);
  assert.equal(h.element('presence-status').textContent, 'EN PAUSA');
  assert.equal(h.element('capture').disabled, false);
  h.element('pause-result').click();
  assert.equal(h.app.paused, false);
});

test('un guardado fallido se puede reintentar durante la pausa sin volver a capturar', async () => {
  const h = setup();
  h.state.response = async () => ({ ok: false, json: async () => ({ error: 'Error de disco' }) });
  const capture = h.app.takePhoto();
  await h.flush(); h.runTimer(1000); await capture;
  assert.equal(h.app.pendingPhoto, 'photo-blob');
  h.pause();
  assert.equal(h.element('capture').disabled, false);
  h.state.response = undefined;
  await h.app.takePhoto();
  assert.equal(h.state.draws, 1);
  assert.equal(h.state.uploads, 2);
  assert.equal(h.app.pendingPhoto, undefined);
  assert.equal(h.app.paused, true);
});

test('el botón toma fotos con iluminación, guardado y QR durante la pausa sin reactivar el automático', async () => {
  const h = setup();
  h.pause();
  const capture = h.element('capture').click();
  await h.flush();
  assert.equal(h.element('capture').disabled, true);
  assert.equal(h.element('flash').classList.contains('illuminating'), true);
  assert.match(h.element('status').textContent, /Mantén tu pose/);
  await h.app.takePhoto(); // No aceptar un segundo disparo mientras se está capturando.
  h.runTimer(1000);
  await capture;
  assert.equal(h.state.draws, 1);
  assert.equal(h.state.uploads, 1);
  assert.equal(h.element('result').open, true);
  assert.equal(h.element('qr').src, 'qr');
  assert.equal(h.app.paused, true);
  h.element('again').click();
  h.tick(10000); h.tick(20000);
  assert.equal(h.state.detects, 0);
  assert.equal(h.element('capture').disabled, false);
  assert.equal(h.element('presence-status').textContent, 'EN PAUSA');
  const second = h.element('capture').click();
  await h.flush(); h.runTimer(1000); await second;
  assert.equal(h.state.draws, 2);
  assert.equal(h.app.paused, true);
});

test('activar la pausa durante una foto manual permite terminarla', async () => {
  const h = setup();
  const capture = h.app.takePhoto();
  await h.flush();
  h.pause();
  assert.equal(h.element('flash').classList.contains('illuminating'), true);
  h.runTimer(1000);
  await capture;
  assert.equal(h.state.draws, 1);
  assert.equal(h.state.uploads, 1);
  assert.equal(h.app.paused, true);
});

test('la barra del QR se vacía en 15 segundos y vuelve a empezar en cada foto', async () => {
  const h = setup();
  const capture = h.app.takePhoto();
  await h.flush(); h.runTimer(1000); await capture;
  assert.equal(h.element('result-timer').value, 15);
  h.state.now = 7500; h.runInterval();
  assert.equal(h.element('result-timer').value, 7.5);
  h.state.now = 14950; h.runInterval();
  assert.equal(h.element('result-timer').value, 0.05);
  assert.equal(h.element('result').open, true);
  h.state.now = 15000; h.runInterval();
  assert.equal(h.element('result-timer').value, 0);
  assert.equal(h.element('result').open, false);
  assert.equal([...h.timers.values()].some(timer => timer.interval), false);
  const nextCapture = h.app.takePhoto();
  await h.flush(); h.runTimer(1000); await nextCapture;
  assert.equal(h.element('result-timer').value, 15);
  assert.equal(h.element('result').open, true);
});
