import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp, createPublicApp } from '../server.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const localBinary = resolve(root, '.tools', process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
const binary = process.env.CLOUDFLARED_BIN || (existsSync(localBinary) ? localBinary : 'cloudflared');
const sshBinary = process.env.SSH_BIN || 'ssh';
const port = Number(process.env.PORT || 3000);
const publicPort = Number(process.env.PUBLIC_PORT || 3001);
const provider = process.env.TUNNEL_PROVIDER || 'localhost-run';
if (!['localhost-run', 'cloudflare', 'pinggy'].includes(provider)) throw new Error('TUNNEL_PROVIDER debe ser localhost-run, cloudflare o pinggy.');
const knownHostsPath = resolve(root, provider === 'pinggy' ? 'scripts/pinggy-known-hosts' : 'scripts/localhost-run-known-hosts');
if (![port, publicPort].every(p => Number.isInteger(p) && p > 0 && p <= 65535) || port === publicPort) {
  throw new Error('PORT y PUBLIC_PORT deben ser puertos válidos y diferentes.');
}
let child;
let stopping = false;
let captureApp;
let latestPublicUrl;
const servers = [];
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  child?.kill('SIGTERM');
  for (const server of servers) { server.close(); server.closeAllConnections(); }
  process.exitCode = code;
  // El cliente debe poder terminar, sin dejar un túnel huérfano.
  const force = setTimeout(() => { child?.kill('SIGKILL'); }, 3000);
  force.unref();
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
async function listen(app, listenPort) {
  return new Promise((resolve, reject) => {
    const server = app.listen(listenPort, '127.0.0.1');
    servers.push(server);
    server.once('error', reject);
    server.once('listening', () => resolve(server));
  });
}
async function startTunnel() {
  return new Promise((resolve, reject) => {
    let url;
    let connected = false;
    let settled = false;
    let lastLogs = '';
    const timeout = setTimeout(() => fail(new Error(`El túnel no conectó en 60 segundos. Revisa internet.\n${lastLogs}`)), 60000);
    function fail(error) {
      clearTimeout(timeout);
      if (!settled) { settled = true; reject(error); }
    }
    function check() {
      if (url && connected && !settled) {
        settled = true;
        clearTimeout(timeout);
        resolve(url);
      }
    }
    const command = provider === 'cloudflare' ? binary : sshBinary;
    const args = provider === 'cloudflare'
      ? ['tunnel', '--no-autoupdate', '--protocol', 'http2', '--url', `http://127.0.0.1:${publicPort}`]
      : ['-F', process.platform === 'win32' ? 'NUL' : '/dev/null', '-T', ...(provider === 'pinggy' ? ['-p', '443'] : []),
        '-o', 'BatchMode=yes', '-o', 'IdentityFile=none', '-o', 'IdentitiesOnly=yes', '-o', 'IdentityAgent=none',
        '-o', `UserKnownHostsFile=${knownHostsPath}`,
        '-o', `GlobalKnownHostsFile=${process.platform === 'win32' ? 'NUL' : '/dev/null'}`,
        '-o', 'StrictHostKeyChecking=yes', '-o', provider === 'pinggy' ? 'HostKeyAlgorithms=rsa-sha2-512,rsa-sha2-256' : 'HostKeyAlgorithms=ssh-ed25519',
        '-o', 'ServerAliveInterval=30', '-o', 'ServerAliveCountMax=3',
        '-o', 'ExitOnForwardFailure=yes', '-o', 'ConnectTimeout=15',
        '-R', `${provider === 'pinggy' ? '0' : '80'}:127.0.0.1:${publicPort}`,
        ...(provider === 'pinggy' ? ['a@free.pinggy.io'] : ['nokey@localhost.run', '--', '--output', 'json'])];
    child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const onLog = chunk => {
      const combined = lastLogs + chunk.toString().replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\\u001b\[[0-?]*[ -/]*[@-~]/g, '');
      const matches = [...combined.matchAll(provider === 'cloudflare'
        ? /https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/g
        : provider === 'pinggy' ? /https:\/\/[a-z0-9-]+\.free\.pinggy\.net\b/g
          : /https:\/\/(?:[a-z0-9-]+\.)+(?:lhr\.life|lhr\.rocks|localhost\.run)\b/g)];
      lastLogs = combined.slice(-6000);
      const currentUrl = matches.filter(match => match[0] !== 'https://admin.localhost.run').at(-1)?.[0];
      if (currentUrl && currentUrl !== url) {
        url = currentUrl;
        latestPublicUrl = url;
        if (captureApp) {
          captureApp.locals.publicBaseUrl = url;
          console.log(`La dirección pública cambió. Los nuevos QR usarán: ${url}`);
        }
      }
      if (provider !== 'cloudflare' ? Boolean(url) : lastLogs.includes('Registered tunnel connection')) connected = true;
      check();
    };
    child.stdout.on('data', onLog);
    child.stderr.on('data', onLog);
    child.once('error', error => fail(new Error(error.code === 'ENOENT'
      ? (provider === 'cloudflare' ? 'Falta cloudflared. En macOS instala con brew install cloudflared, o configura CLOUDFLARED_BIN.' : 'Falta el cliente OpenSSH (ssh). Instálalo para utilizar el proveedor seleccionado.')
      : error.message)));
    child.once('exit', code => {
      if (stopping) {
        clearTimeout(timeout);
        if (!settled) { settled = true; reject(new Error('Inicio cancelado.')); }
        return;
      }
      const error = new Error(`El túnel se cerró (código ${code}). Vuelve a ejecutar npm run start:online.\n${lastLogs}`);
      if (!settled) fail(error);
      else { console.error(error.message); stop(1); }
    });
  });
}
try {
  // Comprobar el puerto de captura antes de abrir el túnel público.
  const { createServer } = await import('node:net');
  const probe = createServer();
  await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(port, '127.0.0.1', resolve); });
  await new Promise(resolve => probe.close(resolve));
  await listen(await createPublicApp(), publicPort);
  console.log(`Conectando el túnel de descargas (${provider})…`);
  const publicBaseUrl = await startTunnel();
  if (!stopping) {
    captureApp = await createApp({ publicBaseUrl, publicAccess: true });
    captureApp.locals.publicBaseUrl = latestPublicUrl || publicBaseUrl;
    await listen(captureApp, port);
    console.log(`\nPhotobooth: http://localhost:${port}\nDescargas con datos móviles: ${publicBaseUrl}\nFotos locales: ${resolve(root, 'storage/photos')}\n\nLa dirección es temporal: al reiniciar este comando cambiará.\nMantén esta terminal y la laptop encendidas y con internet.\nCtrl+C detiene la aplicación y el túnel.\n`);
    if (provider === 'pinggy') console.log('Pinggy gratuito: el túnel termina a los 60 minutos y puede mostrar una confirmación al visitante.\n');
  }
} catch (error) {
  console.error(error.code === 'EADDRINUSE' ? `El puerto ${error.port || port} está ocupado. Detén la instancia anterior antes de iniciar el modo online.` : error.message);
  stop(1);
}
