import { hasNearbyFace } from './presence.js';
import { brightenCanvas } from './exposure.js';

export const PHOTO_WIDTH = 1080;
export const PHOTO_HEIGHT = 1920;

export function getPhotoCrop(videoWidth, videoHeight) {
  const scale = Math.max(PHOTO_WIDTH / videoWidth, PHOTO_HEIGHT / videoHeight);
  const width = PHOTO_WIDTH / scale;
  const height = PHOTO_HEIGHT / scale;
  return { x: (videoWidth - width) / 2, y: (videoHeight - height) / 2, width, height };
}

export function hasNearbyFaceInFrame(detections, videoWidth, videoHeight) {
  if (videoWidth <= 0 || videoHeight <= 0) return false;
  const crop = getPhotoCrop(videoWidth, videoHeight);
  const visible = detections.map(({ boundingBox }) => ({
    boundingBox: boundingBox && { ...boundingBox, originX: boundingBox.originX - crop.x, originY: boundingBox.originY - crop.y }
  }));
  return hasNearbyFace(visible, crop.width, crop.height);
}

export function prepareDetectionFrame(video, canvas) {
  const crop = getPhotoCrop(video.videoWidth, video.videoHeight);
  const width = 256;
  const height = Math.round(width * PHOTO_HEIGHT / PHOTO_WIDTH);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const context = canvas.getContext('2d', { willReadFrequently: true });
  // Evitar que el paisaje fuera del marco empequeñezca los rostros al analizar.
  context.drawImage(video, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height);
  brightenCanvas(context, width, height);
  return canvas;
}

export function drawFramedPhoto(video, frame, logo, canvas = document.createElement('canvas')) {
  canvas.width = PHOTO_WIDTH;
  canvas.height = PHOTO_HEIGHT;
  const context = canvas.getContext('2d');
  // El mismo recorte centrado que object-fit: cover en la vista previa vertical.
  const crop = getPhotoCrop(video.videoWidth, video.videoHeight);
  context.save();
  context.translate(PHOTO_WIDTH, 0);
  context.scale(-1, 1);
  context.drawImage(video, crop.x, crop.y, crop.width, crop.height, 0, 0, PHOTO_WIDTH, PHOTO_HEIGHT);
  context.restore();
  brightenCanvas(context, PHOTO_WIDTH, PHOTO_HEIGHT);
  // Solo la cámara se refleja: conservar la orientación del texto del marco.
  context.drawImage(frame, 0, 0, PHOTO_WIDTH, PHOTO_HEIGHT);
  // Centrado, a un 5 % del borde superior; coincide con el logo de la vista previa.
  const logoScale = Math.min(PHOTO_WIDTH * 0.5 / logo.naturalWidth, PHOTO_HEIGHT * 0.1875 / logo.naturalHeight);
  const logoWidth = logo.naturalWidth * logoScale;
  const logoHeight = logo.naturalHeight * logoScale;
  context.drawImage(logo, (PHOTO_WIDTH - logoWidth) / 2, PHOTO_HEIGHT * 0.05, logoWidth, logoHeight);
  return canvas;
}
