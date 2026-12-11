import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import jsQR from 'jsqr';
import { createApp, createPublicApp } from '../server.js';

test('el QR público sirve la foto local y el túnel no expone cámara, carga ni archivos del proyecto', async t => {
  const photoDir = await mkdtemp(join(tmpdir(), 'bodega-public-test-'));
  const servers = [];
  t.after(async () => {
    for (const server of servers) await new Promise(resolve => server.close(resolve));
    await rm(photoDir, { recursive: true, force: true });
  });
  async function listen(app) {
    const server = app.listen(0, '127.0.0.1');
    servers.push(server);
    await new Promise(resolve => server.once('listening', resolve));
    return `http://127.0.0.1:${server.address().port}`;
  }
  const localApp = await createApp({ photoDir, publicBaseUrl: 'https://photos.example', publicAccess: true });
  const local = await listen(localApp);
  const external = await listen(await createPublicApp({ photoDir }));
  const photo = await sharp({ create: { width: 1280, height: 720, channels: 3, background: '#ddfa74' } }).jpeg().toBuffer();
  const uploaded = await fetch(`${local}/api/photos`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: photo });
  assert.equal(uploaded.status, 201);
  const saved = await uploaded.json();
  assert.equal(saved.accessMode, 'internet');
  assert.equal(saved.url, `https://photos.example/f/${saved.id}`);
  const { data, info } = await sharp(Buffer.from(saved.qrDataUrl.split(',')[1], 'base64')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.equal(jsQR(new Uint8ClampedArray(data), info.width, info.height).data, saved.url);
  assert.equal((await fetch(`${external}/f/${saved.id}`)).status, 200);
  const download = await fetch(`${external}${saved.imageUrl}?download=1`);
  assert.equal(download.status, 200);
  assert.match(download.headers.get('content-disposition'), /^attachment;/);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), await readFile(join(photoDir, saved.filename)));
  const previewResponse = await fetch(`${external}${saved.imageUrl}?preview=1`);
  assert.equal(previewResponse.status, 200);
  const preview = Buffer.from(await previewResponse.arrayBuffer());
  const previewInfo = await sharp(preview).metadata();
  assert.equal(previewInfo.width, 640);
  assert.equal(previewInfo.height, 360);
  assert.ok(preview.length < (await readFile(join(photoDir, saved.filename))).length);
  assert.equal((await sharp(await readFile(join(photoDir, saved.filename))).metadata()).width, 1280);
  assert.equal((await fetch(`${external}/photos/${'0'.repeat(32)}.jpg?preview=1`)).status, 404);
  for (const path of ['/', '/index.html', '/app.js', '/api/config', '/api/photos', '/photos/', '/storage/photos/', '/server.js', '/.env', '/models/blaze_face_short_range.tflite', '/vendor/mediapipe/vision_bundle.mjs', '/photos/../api/config', `/f/${'0'.repeat(32)}`]) {
    assert.equal((await fetch(`${external}${path}`)).status, 404, path);
  }
  for (const path of ['/api/photos', `/photos/${saved.filename}`, `/f/${saved.id}`]) {
    const blocked = await fetch(`${external}${path}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg', Origin: external, 'X-Forwarded-Host': 'localhost:3000' }, body: photo });
    assert.equal(blocked.status, 404, path);
  }
  assert.equal((await readdir(photoDir)).length, 1);
  for (const path of ['/style.css', '/photo.js']) assert.equal((await fetch(`${external}${path}`)).status, 200);
  assert.equal((await fetch(`${external}/health`)).status, 204);
  const head = await fetch(`${external}${saved.imageUrl}`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  // Un proveedor puede rotar el dominio sin cerrar la conexión del túnel.
  localApp.locals.publicBaseUrl = 'https://new-photos.example';
  const next = await (await fetch(`${local}/api/photos`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: photo })).json();
  assert.equal(next.url, `https://new-photos.example/f/${next.id}`);
  const config = await (await fetch(`${local}/api/config`)).json();
  assert.equal(config.publicBaseUrl, 'https://new-photos.example');
  const rotatedQr = await sharp(Buffer.from(next.qrDataUrl.split(',')[1], 'base64')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.equal(jsQR(new Uint8ClampedArray(rotatedQr.data), rotatedQr.info.width, rotatedQr.info.height).data, next.url);
});
