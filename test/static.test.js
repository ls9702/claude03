// Delivery: compressed text files + JSON, cache lifetimes, 304s, an untouched event stream.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import express from 'express';
import { cacheControl, compressJson, createStatic } from '../server/routes/static.js';
import { startServer } from '../server/index.js';
import { tempDir } from './helpers.js';

/** Raw request (fetch would unpack and hide the encoding). */
const get = (url, headers = {}, method = 'GET') =>
  new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
const listen = (app) => new Promise((resolve) => { const s = app.listen(0, () => resolve({ url: `http://localhost:${s.address().port}`, close: () => new Promise((r) => { s.close(r); s.closeAllConnections?.(); }) })); });

test('cacheControl: versioned art for good, media a day, code and data revalidated', () => {
  assert.match(cacheControl('/assets/generated/chara/ch/usagi/base.webp', { versioned: true }), /immutable/);
  assert.match(cacheControl('/assets/generated/mc/hoya/joy.webp'), /max-age=86400/);
  assert.match(cacheControl('/vendor/fonts/x/NanumB.woff2'), /max-age=86400/);
  for (const p of ['/', '/index.html', '/js/app.js', '/css/hud.css', '/vendor/three/three.core.js', '/assets/models/kit/kit.bin', '/assets/models/kit/kit.json', '/js/x.js?v=1']) assert.equal(cacheControl(p), 'no-cache', p);
});

test('createStatic: brotli / gzip once per version, 304, HEAD, ranges and tiny files plain, no way out of the folder', async (t) => {
  const tmp = await tempDir();
  const pub = path.join(tmp.dir, 'public');
  await fs.mkdir(path.join(pub, 'js'), { recursive: true });
  const code = '// 인생게임\n'.repeat(400);
  await fs.writeFile(path.join(pub, 'js', 'a.js'), code);
  await fs.writeFile(path.join(pub, 'js', 'tiny.js'), '1');
  await fs.writeFile(path.join(pub, 'index.html'), `<!doctype html>${' '.repeat(2000)}`);
  await fs.writeFile(path.join(pub, 'kit.bin'), Buffer.alloc(4000, 7));
  await fs.writeFile(path.join(pub, 'pic.webp'), Buffer.alloc(3000, 1));
  await fs.writeFile(path.join(tmp.dir, 'secret.json'), JSON.stringify({ key: 'x'.repeat(3000) }));
  const app = express();
  app.use(createStatic(pub));
  app.use((req, res) => res.status(404).end('none'));
  const s = await listen(app);
  t.after(async () => {
    await s.close();
    await tmp.cleanup();
  });
  const chrome = { 'accept-encoding': 'gzip, deflate, br, zstd' };
  const br = await get(`${s.url}/js/a.js`, chrome);
  assert.equal(br.headers['content-encoding'], 'br');
  assert.match(br.headers['content-type'], /javascript/);
  assert.match(br.headers.vary, /Accept-Encoding/i);
  assert.equal(Number(br.headers['content-length']), br.body.length);
  assert.equal(zlib.brotliDecompressSync(br.body).toString(), code);
  const gz = await get(`${s.url}/js/a.js`, { 'accept-encoding': 'gzip' });
  assert.equal(zlib.gunzipSync(gz.body).toString(), code);
  assert.equal((await get(`${s.url}/js/a.js`)).body.toString(), code); // a client without compression
  const again = await get(`${s.url}/js/a.js`, { ...chrome, 'if-none-match': br.headers.etag });
  assert.deepEqual([again.status, again.body.length], [304, 0]);
  const head = await get(`${s.url}/js/a.js`, chrome, 'HEAD');
  assert.deepEqual([head.status, head.body.length, head.headers['content-length']], [200, 0, br.headers['content-length']]);
  assert.equal((await get(`${s.url}/kit.bin`, chrome)).headers['content-type'], 'application/octet-stream');
  assert.equal((await get(`${s.url}/`, chrome)).headers['content-encoding'], 'br');
  for (const p of ['/js/tiny.js', '/pic.webp']) assert.equal((await get(`${s.url}${p}`, chrome)).headers['content-encoding'], undefined, p);
  const part = await get(`${s.url}/js/a.js`, { ...chrome, range: 'bytes=0-9' });
  assert.deepEqual([part.status, part.headers['content-encoding']], [206, undefined]);
  for (const p of ['/..%2fsecret.json', '/js/%2e%2e/%2e%2e/secret.json', '/%00', '/%E0%A4%A']) assert.ok([400, 403, 404].includes((await get(`${s.url}${p}`, chrome)).status), p);
  // a changed file is packed again
  await fs.writeFile(path.join(pub, 'js', 'a.js'), `${code}// neu`);
  assert.equal(zlib.brotliDecompressSync((await get(`${s.url}/js/a.js`, chrome)).body).toString(), `${code}// neu`);
});

test('compressJson: big answers packed (ETag → 304), small and plain ones as before', async (t) => {
  const app = express();
  app.use(compressJson());
  const big = { list: Array.from({ length: 6000 }, (_, i) => `카드 ${i}`) };
  app.get('/big', (req, res) => res.json(big));
  app.get('/bad', (req, res) => res.status(409).json({ error: '아'.repeat(2000) }));
  app.get('/small', (req, res) => res.json({ ok: true }));
  const s = await listen(app);
  t.after(() => s.close());
  const h = { 'accept-encoding': 'gzip, deflate, br' };
  const one = await get(`${s.url}/big`, h);
  assert.match(one.headers['content-type'], /application\/json/);
  assert.deepEqual(JSON.parse(zlib.brotliDecompressSync(one.body)), big);
  assert.deepEqual((await get(`${s.url}/big`, h)).body, one.body);
  assert.equal((await get(`${s.url}/big`, { ...h, 'if-none-match': one.headers.etag })).status, 304);
  assert.deepEqual(JSON.parse((await get(`${s.url}/big`)).body), big);
  const bad = await get(`${s.url}/bad`, h);
  assert.deepEqual([bad.status, bad.headers['content-encoding']], [409, 'br']);
  assert.equal((await get(`${s.url}/small`, h)).headers['content-encoding'], undefined);
});

test('the real server: meta packed, the event stream not', async () => {
  const tmp = await tempDir();
  const srv = await startServer({ port: 0, dataDir: tmp.dir, adminPassword: 'pw' });
  try {
    const h = { 'accept-encoding': 'gzip, br' };
    const meta = await get(`${srv.url}/api/meta`, h);
    assert.equal(meta.headers['content-encoding'], 'br');
    assert.ok(meta.body.length < zlib.brotliDecompressSync(meta.body).length / 3);
    assert.equal((await get(`${srv.url}/js/app.js`, h)).headers['content-encoding'], 'br');
    const base = srv.url;
    const post = async (p, body, headers = {}) => (await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }));
    const cookie = (await post('/admin/api/login', { password: 'pw' })).headers.get('set-cookie').split(';')[0];
    const room = (await (await post('/admin/api/rooms', {}, { cookie })).json()).room;
    const { token } = await (await post('/api/session', {})).json();
    await post('/api/rooms/join', { code: room.code, name: '민수' }, { 'x-session-token': token });
    const first = await new Promise((resolve, reject) => {
      const req = http.get(`${base}/api/rooms/${room.id}/events?token=${token}`, { headers: h }, (res) => res.once('data', (c) => { resolve({ headers: res.headers, text: c.toString() }); req.destroy(); }));
      req.on('error', (e) => e.code !== 'ECONNRESET' && reject(e));
    });
    assert.equal(first.headers['content-encoding'], undefined);
    assert.match(first.headers['content-type'], /event-stream/);
  } finally {
    await srv.close();
    await tmp.cleanup();
  }
});
