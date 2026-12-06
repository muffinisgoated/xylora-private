const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const WebSocket = require('ws');

async function freePort() {
  const server = net.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

test('Minecraft WebSockets survive a Caddy config reload', { timeout: 20_000 }, async t => {
  const upstream = http.createServer();
  const sockets = new WebSocket.Server({ server: upstream });
  sockets.on('connection', socket => socket.on('message', data => socket.send(data)));
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const proxyPort = await freePort();
  const adminPort = await freePort();
  const config = version => ({
    admin: { listen: `127.0.0.1:${adminPort}` },
    apps: { http: { servers: { test: {
      listen: [`127.0.0.1:${proxyPort}`],
      routes: [{ handle: [{
        handler: 'reverse_proxy',
        upstreams: [{ dial: `127.0.0.1:${upstream.address().port}` }],
        stream_close_delay: 24 * 60 * 60 * 1e9,
        headers: { response: { set: { 'X-Test-Version': [String(version)] } } }
      }] }]
    } } } }
  });
  const configHome = fs.mkdtempSync(path.join(os.tmpdir(), 'xylora-caddy-test-'));
  const caddy = spawn('caddy', ['run', '--config', '-'], {
    stdio: ['pipe', 'ignore', 'pipe'],
    env: { ...process.env, XDG_CONFIG_HOME: configHome, XDG_DATA_HOME: configHome }
  });
  let errors = '';
  caddy.stderr.on('data', data => { errors += data; });
  caddy.stdin.end(JSON.stringify(config(1)));
  t.after(async () => {
    for (const socket of sockets.clients) socket.terminate();
    await new Promise(resolve => sockets.close(resolve));
    await new Promise(resolve => upstream.close(resolve));
    if (caddy.exitCode === null) {
      caddy.kill('SIGTERM');
      await new Promise(resolve => caddy.once('exit', resolve));
    }
    fs.rmSync(configHome, { recursive: true, force: true });
  });
  let ready = false;
  for (let i = 0; i < 80; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${adminPort}/config/`, {
        headers: { Origin: `http://127.0.0.1:${adminPort}` }
      });
      if (response.ok) { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.ok(ready, `Caddy did not start: ${errors}`);
  const client = new WebSocket(`ws://127.0.0.1:${proxyPort}/minecraft`);
  t.after(() => client.terminate());
  await new Promise((resolve, reject) => {
    client.once('open', resolve);
    client.once('error', reject);
  });
  const response = await fetch(`http://127.0.0.1:${adminPort}/load`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${adminPort}` },
    body: JSON.stringify(config(2))
  });
  assert.equal(response.status, 200);
  assert.equal(client.readyState, WebSocket.OPEN);
  const echoed = new Promise((resolve, reject) => {
    client.once('message', data => resolve(data.toString()));
    client.once('close', () => reject(new Error('WebSocket closed during reload')));
    client.once('error', reject);
  });
  client.send('still-connected');
  assert.equal(await echoed, 'still-connected');
});
