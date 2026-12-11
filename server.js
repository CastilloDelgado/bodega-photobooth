import express from 'express';
import QRCode from 'qrcode';
import sharp from 'sharp';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile, access } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const validId = /^[a-f0-9]{32}$/;

export function networkAddress() {
  const candidates = Object.entries(networkInterfaces()).flatMap(([name, addresses]) =>
    (addresses || []).filter(a => a.family === 'IPv4' && !a.internal)
      .map(a => ({ name, address: a.address })));
  return candidates.find(a => /^en\d/.test(a.name))?.address || candidates[0]?.address || 'localhost';
}

export async function createApp({ photoDir = resolve(root, 'storage/photos'), publicBaseUrl, publicAccess = false, publicOnly = false } = {}) {
  await mkdir(photoDir, { recursive: true });
  const base = new URL(publicBaseUrl || 'http://localhost:3000');
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash || base.pathname !== '/') {
    throw new Error('PUBLIC_BASE_URL debe ser un origen http(s), sin ruta ni credenciales.');
  }
  const app = express();
  app.locals.publicBaseUrl = base.origin;
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self'; script-src 'self' 'wasm-unsafe-eval'; frame-ancestors 'none'; base-uri 'none'" });
    next();
  });
  if (publicOnly) {
    // El túnel apunta a una instancia separada: nunca confiar en Host ni en cabeceras del cliente.
    app.use((req, res, next) => {
      res.set('Permissions-Policy', 'camera=(), microphone=()');
      const allowed = ['/style.css', '/photo.js', '/health'].includes(req.path)
        || /^\/f\/[a-f0-9]{32}$/.test(req.path)
        || /^\/photos\/[a-f0-9]{32}\.jpg$/.test(req.path);
      if (!['GET', 'HEAD'].includes(req.method) || !allowed) return res.status(404).send('Página no encontrada.');
      next();
    });
  }
  app.get('/health', (req, res) => res.sendStatus(204));
  app.get('/api/config', (req, res) => res.json({ publicBaseUrl: app.locals.publicBaseUrl, localOnly: new URL(app.locals.publicBaseUrl).hostname === 'localhost', accessMode: publicAccess ? 'internet' : 'lan' }));
  app.post('/api/photos', (req, res, next) => {
    // No permitir que otra web utilice el servidor local para guardar archivos.
    if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) {
      return res.status(403).json({ error: 'Origen no permitido.' });
    }
    next();
  }, express.raw({ type: 'image/jpeg', limit: '12mb' }), async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(415).json({ error: 'Se requiere una imagen JPEG.' });
    let photo;
    try {
      const image = sharp(req.body, { limitInputPixels: 24000000 });
      const metadata = await image.metadata();
      if (metadata.format !== 'jpeg') throw new Error('Formato inválido');
      photo = await image.rotate().jpeg({ quality: 94 }).toBuffer();
    } catch {
      return res.status(400).json({ error: 'La imagen no es un JPEG válido o es demasiado grande.' });
    }
    const id = randomBytes(16).toString('hex');
    const url = `${app.locals.publicBaseUrl}/f/${id}`;
    // Crear el QR antes de escribir; solo confirmar cuando el archivo ya esté guardado.
    const qrDataUrl = await QRCode.toDataURL(url, { width: 320, margin: 4, errorCorrectionLevel: 'M' });
    await writeFile(resolve(photoDir, `${id}.jpg`), photo, { flag: 'wx', mode: 0o600 });
    res.status(201).json({ id, filename: `${id}.jpg`, url, imageUrl: `/photos/${id}.jpg`, qrDataUrl, accessMode: publicAccess ? 'internet' : 'lan' });
  });
  app.get('/f/:id', async (req, res, next) => {
    if (!validId.test(req.params.id)) return res.status(404).send('Foto no encontrada.');
    try { await access(resolve(photoDir, `${req.params.id}.jpg`)); }
    catch { return res.status(404).send('Foto no encontrada.'); }
    res.sendFile(resolve(root, 'public/photo.html'), err => { if (err) next(err); });
  });
  app.get('/photos/:filename', async (req, res, next) => {
    const id = req.params.filename.replace(/\.jpg$/, '');
    if (!validId.test(id) || req.params.filename !== `${id}.jpg`) return res.status(404).send('Foto no encontrada.');
    const file = resolve(photoDir, `${id}.jpg`);
    const done = err => {
      if (err && !res.headersSent) {
        if (err.code === 'ENOENT' || err.status === 404) res.status(404).send('Foto no encontrada.');
        else next(err);
      }
    };
    if (req.query.download === '1') res.download(file, `bodega-${id}.jpg`, done);
    else if (req.query.preview === '1') {
      try {
        const preview = await sharp(file, { limitInputPixels: 24000000 })
          .resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 72, mozjpeg: true }).toBuffer();
        res.type('image/jpeg').send(preview);
      } catch (error) {
        if (error.code === 'ENOENT' || /Input file is missing/.test(error.message)) res.status(404).send('Foto no encontrada.');
        else next(error);
      }
    } else res.sendFile(file, done);
  });
  app.get('/vendor/mediapipe/vision_bundle.mjs', (req, res) => res.sendFile(resolve(root, 'node_modules/@mediapipe/tasks-vision/vision_bundle.mjs')));
  app.use('/vendor/mediapipe/wasm', express.static(resolve(root, 'node_modules/@mediapipe/tasks-vision/wasm'), { index: false }));
  app.use(express.static(resolve(root, 'public'), { index: 'index.html' }));
  app.use((req, res) => res.status(404).send('Página no encontrada.'));
  app.use((err, req, res, next) => {
    console.error(err.message);
    if (res.headersSent) return next(err);
    res.status(err.status === 413 ? 413 : 500).json({ error: err.status === 413 ? 'La foto supera el límite de 12 MB.' : 'No se pudo guardar la foto. Intenta otra vez.' });
  });
  return app;
}

export function createPublicApp(options = {}) {
  return createApp({ ...options, publicOnly: true });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT || 3000);
  const publicBaseUrl = process.env.PUBLIC_BASE_URL || `http://${networkAddress()}:${port}`;
  const app = await createApp({ publicBaseUrl });
  app.listen(port, '0.0.0.0', () => {
    console.log(`\nPhotobooth: http://localhost:${port}\nEnlaces QR: ${publicBaseUrl}\nFotos: ${resolve(root, 'storage/photos')}\n`);
  });
}
