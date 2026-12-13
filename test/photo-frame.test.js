import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { getPhotoCrop, drawFramedPhoto, hasNearbyFaceInFrame, prepareDetectionFrame } from '../public/photo-frame.js';
import { liftShadows } from '../public/exposure.js';

test('el encuadre vertical recorta al centro sin deformar cámaras horizontales o verticales', () => {
  assert.deepEqual(getPhotoCrop(1920, 1080), { x: 656.25, y: 0, width: 607.5, height: 1080 });
  assert.deepEqual(getPhotoCrop(360, 960), { x: 0, y: 160, width: 360, height: 640 });
  assert.deepEqual(getPhotoCrop(1080, 1920), { x: 0, y: 0, width: 1080, height: 1920 });
});

test('la foto refleja solo la cámara y coloca el marco y el logo centrado con margen superior', () => {
  const calls = [];
  const context = Object.fromEntries(['save', 'translate', 'scale', 'drawImage', 'restore', 'putImageData']
    .map(name => [name, (...args) => calls.push([name, ...args])]));
  const pixels = { data: new Uint8ClampedArray([64, 64, 64, 255]) };
  context.getImageData = () => pixels;
  const canvas = { getContext: () => context };
  const video = { videoWidth: 1920, videoHeight: 1080 };
  const frame = {};
  const logo = { naturalWidth: 331, naturalHeight: 335 };
  assert.equal(drawFramedPhoto(video, frame, logo, canvas), canvas);
  assert.equal(canvas.width, 1080);
  assert.equal(canvas.height, 1920);
  assert.deepEqual(calls, [
    ['save'], ['translate', 1080, 0], ['scale', -1, 1],
    ['drawImage', video, 656.25, 0, 607.5, 1080, 0, 0, 1080, 1920],
    ['restore'], ['putImageData', pixels, 0, 0], ['drawImage', frame, 0, 0, 1080, 1920],
    ['drawImage', logo, (1080 - 331 * (360 / 335)) / 2, 96, 331 * (360 / 335), 360]
  ]);
  assert.ok(pixels.data[0] > 64);
});

test('la corrección aclara sombras y preserva blancos, negros y transparencia', () => {
  const pixels = { data: new Uint8ClampedArray([0, 32, 64, 127, 128, 240, 255, 255]) };
  liftShadows(pixels);
  assert.equal(pixels.data[0], 0);
  assert.ok(pixels.data[1] > 32);
  assert.ok(pixels.data[2] > 64);
  assert.equal(pixels.data[3], 127);
  assert.ok(pixels.data[4] > 128);
  assert.ok(pixels.data[5] >= 240 && pixels.data[5] < 255);
  assert.equal(pixels.data[6], 255);
  assert.equal(pixels.data[7], 255);
});

test('el detector recibe el recorte vertical aclarado, sin reflejar la cámara', () => {
  const draws = [];
  const pixels = { data: new Uint8ClampedArray([32, 32, 32, 255]) };
  const context = { drawImage: (...args) => draws.push(args), getImageData: () => pixels,
    putImageData: data => assert.equal(data, pixels) };
  const canvas = { getContext: () => context };
  const video = { videoWidth: 1920, videoHeight: 1080 };
  assert.equal(prepareDetectionFrame(video, canvas), canvas);
  assert.deepEqual(draws[0], [video, 656.25, 0, 607.5, 1080, 0, 0, 256, 455]);
  assert.ok(pixels.data[0] > 32);
  // Rostro de un 4,4 % de altura: antes quedaba descartado por el mínimo del 6 %.
  assert.equal(hasNearbyFaceInFrame([{ boundingBox: { originX: 110, originY: 190, width: 14, height: 20 } }], 256, 455), true);
});

test('la detección ignora rostros que quedan fuera del encuadre vertical', () => {
  const face = originX => ({ boundingBox: { originX, originY: 400, width: 180, height: 200 } });
  assert.equal(hasNearbyFaceInFrame([face(300)], 1920, 1080), false);
  assert.equal(hasNearbyFaceInFrame([face(820)], 1920, 1080), true);
  assert.equal(hasNearbyFaceInFrame([{}], 1920, 1080), false);
  assert.equal(hasNearbyFaceInFrame([], 0, 0), false);
});

test('el marco exportado conserva dimensiones, centro transparente y decoración opaca', async () => {
  const { data, info } = await sharp(new URL('../public/frames/marco-rosas.png', import.meta.url).pathname)
    .raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.width, 1080);
  assert.equal(info.height, 1920);
  assert.equal(info.channels, 4);
  const alpha = (x, y) => data[(y * info.width + x) * 4 + 3];
  assert.equal(alpha(540, 960), 0);
  assert.equal(alpha(540, 100), 255);
  assert.equal(alpha(100, 960), 255);
});
