import { PresenceTrigger, hasNearbyFace } from './presence.js';

const $ = id => document.getElementById(id);
const video = $('camera');
const SCREEN_LIGHT_DURATION_MS = 2000;
const RESULT_DURATION_MS = 15000;
const presence = new PresenceTrigger();
let stream;
let busy = false;
let switching = false;
let pendingPhoto;
let preferredSelected = false;
let detector;
let detectorLoading;
let detectorFailed = false;
let detectionTimer;
let resultTimer;
let lastFrameTime = -1;
let lastPresenceAt = -Infinity;

function message(text) { $('status').textContent = text; }
function stopCamera() { stream?.getTracks().forEach(track => track.stop()); }
function resetPresence(locked = presence.locked) {
  presence.reset({ locked });
  lastPresenceAt = -Infinity;
  lastFrameTime = -1;
  $('countdown').hidden = true;
}
function renderPresence(result) {
  $('countdown').hidden = result.state !== 'countdown';
  const labels = { idle: 'EN ESPERA', settling: 'PERSONA DETECTADA', countdown: 'PREPARA TU POSE', locked: 'FOTO TOMADA' };
  $('presence-status').textContent = labels[result.state] || 'TOMANDO FOTO';
  if (result.state === 'countdown') {
    $('countdown-number').textContent = result.seconds;
    message('Después de la cuenta, la pantalla se iluminará dos segundos.');
  } else if (result.state === 'idle') message('Acércate y mira a la cámara para comenzar.');
  else if (result.state === 'settling') message('Quédate enfrente. Estamos preparando tu foto.');
  else if (result.state === 'locked') message('Puedes tomar otra foto con el botón.');
}
async function ensureDetector() {
  if (detector) return;
  if (!detectorLoading) {
    $('presence-status').textContent = 'PREPARANDO DETECCIÓN';
    detectorLoading = import('./detector.js').then(module => module.createDetector()).then(value => {
      detector = value;
      detectorFailed = false;
    }).catch(error => {
      detectorFailed = true;
      console.error('No se pudo iniciar la detección:', error);
      $('presence-status').textContent = 'CAPTURA MANUAL';
      message('No se pudo cargar la detección. Puedes usar Tomar foto o recargar para reintentar.');
    }).finally(() => { detectorLoading = undefined; });
  }
  await detectorLoading;
}
function detectionLoop() {
  clearTimeout(detectionTimer);
  if (detector && !detectorFailed && !switching && !document.hidden && !$('result').open && !pendingPhoto && video.readyState >= 2 && stream?.getVideoTracks().some(t => t.readyState === 'live')) {
    const now = performance.now();
    if (video.currentTime !== lastFrameTime) {
      lastFrameTime = video.currentTime;
      try {
        const result = detector.detectForVideo(video, now);
        const present = hasNearbyFace(result.detections, video.videoWidth, video.videoHeight);
        if (present) lastPresenceAt = now;
        // Seguir detectando durante el blanco, sin iniciar otra captura.
        if (!busy) {
          const next = presence.update(present, now);
          renderPresence(next);
          if (next.state === 'capture') void takePhoto({ automatic: true });
        }
      } catch (error) {
        detectorFailed = true;
        resetPresence();
        console.error('Error de detección:', error);
        $('presence-status').textContent = 'CAPTURA MANUAL';
        if (!busy) message('La detección se interrumpió. Puedes tomar la foto con el botón.');
      }
    } else if (!busy && now - lastPresenceAt > 1000) {
      // Una cámara congelada no debe dejar un contador en marcha.
      resetPresence();
      $('presence-status').textContent = 'ESPERANDO CÁMARA';
    }
  }
  detectionTimer = setTimeout(detectionLoop, 180);
}
async function captureWithScreenLight({ automatic }) {
  const flash = $('flash');
  flash.classList.add('illuminating');
  try {
    // Esperar a que el blanco se pinte antes de contar los dos segundos.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await new Promise(resolve => setTimeout(resolve, SCREEN_LIGHT_DURATION_MS));
    // Capturar un fotograma nuevo mientras la pantalla todavía está blanca.
    if (typeof video.requestVideoFrameCallback === 'function') {
      await new Promise((resolve, reject) => {
        const callback = video.requestVideoFrameCallback(() => {
          clearTimeout(timeout);
          resolve();
        });
        const timeout = setTimeout(() => {
          video.cancelVideoFrameCallback(callback);
          reject(new Error('La cámara dejó de enviar imagen. Vuelve a activarla.'));
        }, 2000);
      });
    }
    if (!stream?.getVideoTracks().some(track => track.readyState === 'live') || video.readyState < 2 || !video.videoWidth) {
      throw new Error('La cámara se desconectó antes de tomar la foto.');
    }
    if (document.hidden || (automatic && (detectorFailed || performance.now() - lastPresenceAt > presence.lostGraceMs))) {
      const error = new Error('Captura cancelada. Acércate y mira a la cámara para comenzar.');
      error.name = 'CaptureCancelled';
      throw error;
    }
    const canvas = document.createElement('canvas');
    // La foto conserva el encuadre completo de la cámara, sin recortar por la pantalla.
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    context.translate(canvas.width, 0);
    context.scale(-1, 1);
    context.drawImage(video, 0, 0);
    return canvas;
  } finally {
    // Restaurar también si la cámara se desconecta o la captura falla.
    flash.classList.remove('illuminating');
  }
}
async function refreshDevices() {
  const cameras = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
  const selected = stream?.getVideoTracks()[0]?.getSettings().deviceId;
  $('devices').replaceChildren(...cameras.map((device, index) => new Option(device.label || `Cámara ${index + 1}`, device.deviceId, false, device.deviceId === selected)));
  $('devices').disabled = cameras.length < 2;
  return cameras;
}
async function startCamera(deviceId) {
  if (switching || busy) return;
  switching = true;
  resetPresence();
  $('capture').disabled = true;
  $('devices').disabled = true;
  $('retry').hidden = true;
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('secure');
    stopCamera();
    video.srcObject = null;
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 1920 }, height: { ideal: 1080 }, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) } });
    video.srcObject = stream;
    await video.play();
    const cameras = await refreshDevices();
    const logitech = cameras.find(d => /logitech|logi\b/i.test(d.label));
    if (!deviceId && !preferredSelected && logitech && logitech.deviceId !== stream.getVideoTracks()[0].getSettings().deviceId) {
      preferredSelected = true;
      switching = false;
      return startCamera(logitech.deviceId);
    }
    stream.getVideoTracks()[0].addEventListener('ended', () => {
      resetPresence();
      $('presence-status').textContent = 'CÁMARA DESCONECTADA';
      $('capture').disabled = true;
      message('La cámara se desconectó. Reconéctala y vuelve a activarla.');
      $('retry').hidden = false;
    });
    $('capture').disabled = false;
    message('Acércate y mira a la cámara para comenzar.');
  } catch (error) {
    const messages = { NotAllowedError: 'Permite el acceso a la cámara en el navegador para continuar.', NotFoundError: 'No encontramos una cámara. Conecta tu webcam y vuelve a intentar.', NotReadableError: 'No se pudo abrir la cámara. Comprueba que otra aplicación no la esté usando.' };
    message(messages[error.name] || (error.message === 'secure' ? 'Abre esta pantalla desde http://localhost:3000 o con HTTPS para usar la cámara.' : 'No se pudo iniciar la cámara. Vuelve a intentarlo.'));
    $('retry').hidden = false;
  } finally { switching = false; }
  if (stream?.getVideoTracks().some(t => t.readyState === 'live')) {
    await ensureDetector();
    detectionLoop();
  }
}
async function uploadPhoto() {
  const response = await fetch('/api/photos', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: pendingPhoto });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'No se pudo guardar la foto.');
  $('preview').src = data.imageUrl;
  $('qr').src = data.qrDataUrl;
  $('photo-link').href = data.url;
  $('sharing-note').textContent = data.accessMode === 'internet'
    ? 'Puedes abrir y descargar tu foto con datos móviles o cualquier red Wi-Fi.'
    : 'Por ahora, conecta tu celular a la misma red Wi-Fi que esta laptop.';
  pendingPhoto = undefined;
  $('capture-label').textContent = 'Tomar foto';
  message('Foto guardada en esta laptop.');
  $('result').showModal();
  const until = performance.now() + RESULT_DURATION_MS;
  clearInterval(resultTimer);
  const updateResultTimer = () => {
    const seconds = Math.max(0, Math.ceil((until - performance.now()) / 1000));
    $('result-timer').textContent = `Volvemos al inicio en ${seconds} segundos.`;
    if (seconds === 0) $('result').close();
  };
  updateResultTimer();
  resultTimer = setInterval(updateResultTimer, 250);
}
async function takePhoto({ automatic = false } = {}) {
  if (busy || switching || $('result').open || (!pendingPhoto && (!video.videoWidth || video.readyState < 2))) return;
  busy = true;
  presence.lock();
  $('countdown').hidden = true;
  $('capture').disabled = true;
  $('devices').disabled = true;
  try {
    if (!pendingPhoto) {
      $('capture-label').textContent = 'Iluminando…';
      message('Mantén tu pose. La foto se tomará en dos segundos.');
      const canvas = await captureWithScreenLight({ automatic });
      pendingPhoto = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.95));
      if (!pendingPhoto) throw new Error('No se pudo capturar la imagen.');
    }
    $('capture-label').textContent = 'Guardando…';
    message('Guardando tu foto…');
    await uploadPhoto();
  } catch (error) {
    if (error.name === 'CaptureCancelled') presence.reset();
    message(`${error.message} ${pendingPhoto ? 'Pulsa Reintentar guardado; conservamos la captura en memoria.' : ''}`);
    $('capture-label').textContent = pendingPhoto ? 'Reintentar guardado' : 'Tomar foto';
  } finally {
    busy = false;
    $('capture').disabled = !stream?.getVideoTracks().some(t => t.readyState === 'live');
    await refreshDevices().catch(() => {});
  }
}
$('capture').addEventListener('click', () => takePhoto());
$('devices').addEventListener('change', () => startCamera($('devices').value));
$('retry').addEventListener('click', () => startCamera());
$('close').addEventListener('click', () => $('result').close());
$('again').addEventListener('click', () => {
  $('result').close();
});
$('result').addEventListener('close', () => {
  clearInterval(resultTimer);
  // Cada resultado terminado permite un nuevo ciclo sin exigir salir del encuadre.
  resetPresence(false);
  renderPresence({ state: 'idle' });
});
document.addEventListener('visibilitychange', () => { if (document.hidden) resetPresence(); });
$('fullscreen').addEventListener('click', async () => {
  try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); }
  catch { message('Puedes activar pantalla completa desde el menú del navegador.'); }
});
window.addEventListener('beforeunload', () => {
  clearTimeout(detectionTimer);
  clearInterval(resultTimer);
  detector?.close();
  stopCamera();
});
navigator.mediaDevices?.addEventListener('devicechange', () => { if (!switching && !busy) refreshDevices().catch(() => {}); });
startCamera();
