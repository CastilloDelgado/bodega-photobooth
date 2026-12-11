import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:net';

async function freePort() {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

for (const provider of ['localhost-run', 'pinggy']) {
const publicUrl = provider === 'pinggy' ? 'https://test-session.free.pinggy.net' : 'https://test-session.app.lhr.life';
test(`el modo online ${provider} arranca ambos servidores y los cierra al salir`, { skip: process.platform === 'win32' }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'bodega-online-'));
  const fakeClient = join(dir, 'ssh-test');
  // Doble de prueba: no realiza conexiones SSH ni publica archivos.
  await writeFile(fakeClient, `#!${process.execPath}\nprocess.stdout.write('https://ignored.run.pinggy-free.link\\n${publicUrl}\\n' + '\\x1b[0m \\x1b[7m '.repeat(3000));\nsetInterval(() => {}, 1000);\nprocess.on('SIGTERM', () => process.exit(0));\n`, { mode: 0o700 });
  const port = await freePort();
  let publicPort = await freePort();
  while (publicPort === port) publicPort = await freePort();
  const child = spawn(process.execPath, ['scripts/start-online.js'], { cwd: resolve('.'), env: { ...process.env, PORT: String(port), PUBLIC_PORT: String(publicPort), TUNNEL_PROVIDER: provider, SSH_BIN: fakeClient }, stdio: ['ignore', 'pipe', 'pipe'] });
  const exited = new Promise(resolve => child.once('exit', resolve));
  t.after(async () => { child.kill('SIGTERM'); await exited; await rm(dir, { recursive: true, force: true }); });
  let logs = '';
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`No inició el comando: ${logs}`)); }, 8000);
    child.stdout.on('data', data => { logs += data.toString(); if (logs.includes('Photobooth:')) { clearTimeout(timeout); resolve(); } });
    child.stderr.on('data', data => { logs += data.toString(); });
    child.once('exit', code => { clearTimeout(timeout); reject(new Error(`Salida prematura ${code}: ${logs}`)); });
  });
  const config = await (await fetch(`http://127.0.0.1:${port}/api/config`)).json();
  assert.equal(config.publicBaseUrl, publicUrl);
  assert.equal(config.accessMode, 'internet');
  assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 200);
  assert.equal((await fetch(`http://127.0.0.1:${publicPort}/health`)).status, 204);
  assert.equal((await fetch(`http://127.0.0.1:${publicPort}/api/config`)).status, 404);
  child.kill('SIGTERM');
  assert.equal(await exited, 0);
  await assert.rejects(fetch(`http://127.0.0.1:${port}/health`));
  await assert.rejects(fetch(`http://127.0.0.1:${publicPort}/health`));
});

}
