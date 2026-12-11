import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { getPhotoCrop, drawFramedPhoto, hasNearbyFaceInFrame } from '../public/photo-frame.js';

test('el encuadre vertical recorta al centro sin deformar cámaras horizontales o verticales', () => {
  assert.deepEqual(getPhotoCrop(1920, 1080), { x: 656.25, y: 0, width: 607.5, height: 1080 });
  assert.deepEqual(getPhotoCrop(360, 960), { x: 0, y: 160, width: 360, height: 640 });
  assert.deepEqual(getPhotoCrop(1080, 1920), { x: 0, y: 0, width: 1080, height: 1920 });
});

test('la foto refleja solo la cámara y coloca el marco y el logo centrado con margen superior', () => {
  const calls = [];
  const context = Object.fromEntries(['save', 'translate', 'scale', 'drawImage', 'restore']
    .map(name => [name, (...args) => calls.push([name, ...args])]));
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
    ['restore'], ['drawImage', frame, 0, 0, 1080, 1920],
    ['drawImage', logo, (1080 - 331 * (360 / 335)) / 2, 96, 331 * (360 / 335), 360]
  ]);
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
