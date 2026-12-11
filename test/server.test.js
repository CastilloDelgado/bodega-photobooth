import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import jsQR from 'jsqr';
import { createApp } from '../server.js';

test('captura, persistencia, QR y acceso exclusivo por identificador', async t => {
  const photoDir = await mkdtemp(join(tmpdir(), 'bodega-test-'));
  const app = await createApp({ photoDir, publicBaseUrl: 'http://192.168.1.50:3000' });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(photoDir, { recursive: true, force: true }); });
  const jpeg = await sharp({ create: { width: 100, height: 60, channels: 3, background: '#ddfa74' } }).jpeg().toBuffer();
  const upload = () => fetch(`${base}/api/photos`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: jpeg });
  const response = await upload();
  assert.equal(response.status, 201);
  const saved = await response.json();
  assert.match(saved.id, /^[a-f0-9]{32}$/);
  assert.equal(saved.url, `http://192.168.1.50:3000/f/${saved.id}`);
  const disk = await readFile(join(photoDir, saved.filename));
  assert.equal((await sharp(disk).metadata()).width, 100);
  const imageResponse = await fetch(`${base}${saved.imageUrl}`);
  assert.equal(imageResponse.status, 200);
  assert.deepEqual(Buffer.from(await imageResponse.arrayBuffer()), disk);
  const page = await fetch(`${base}/f/${saved.id}`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Descargar foto/);
  const download = await fetch(`${base}${saved.imageUrl}?download=1`);
  assert.match(download.headers.get('content-disposition'), /^attachment;/);
  const png = Buffer.from(saved.qrDataUrl.split(',')[1], 'base64');
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.equal(jsQR(new Uint8ClampedArray(data), info.width, info.height).data, saved.url);
  const second = await (await upload()).json();
  assert.notEqual(second.id, saved.id);
  assert.equal((await readdir(photoDir)).length, 2);
  for (const path of ['/photos/', '/storage/photos/', `/f/${'0'.repeat(32)}`, `/photos/${'0'.repeat(32)}.jpg`, '/photos/server.js', '/f/invalid']) {
    assert.equal((await fetch(`${base}${path}`)).status, 404, path);
  }
  assert.equal((await fetch(`${base}/api/photos`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: 'not a photo' })).status, 400);
  assert.equal((await fetch(`${base}/api/photos`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'test' })).status, 415);
  assert.equal((await fetch(`${base}/api/photos`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg', Origin: 'https://other.example' }, body: jpeg })).status, 403);
  for (const path of ['/presence.js', '/detector.js', '/vendor/mediapipe/vision_bundle.mjs', '/vendor/mediapipe/wasm/vision_wasm_internal.js', '/vendor/mediapipe/wasm/vision_wasm_internal.wasm', '/models/blaze_face_short_range.tflite']) {
    const asset = await fetch(`${base}${path}`);
    assert.equal(asset.status, 200, path);
    assert.ok(Number(asset.headers.get('content-length')) > 0, path);
    await asset.arrayBuffer();
  }
});
