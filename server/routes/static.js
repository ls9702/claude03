// Static files + JSON over a home connection: a game night is 4–8 phones loading the client at once.
//   createStatic(dir)  text and mesh files (js, css, json, svg, html, bin …) go out as brotli / gzip, compressed once per file
//                      version and kept in memory; everything gets a cache lifetime (cacheControl).
//   compressJson()     the same for the big JSON answers (/api/meta, /api/assets, room views). The SSE stream never uses res.json.
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);
const TEXT = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt', '.md', '.map', '.bin', '.glb', '.gltf', '.webmanifest']);
const MEDIA = new Set(['.webp', '.png', '.jpg', '.jpeg', '.avif', '.gif', '.woff2', '.woff', '.ttf', '.mp3', '.ogg', '.m4a', '.wav', '.ico', '.svg']);
const MIN_BYTES = 1000; // smaller answers fit one packet anyway

/** Browsers name gzip first at equal weight; brotli is 10–15 % smaller here. */
const encodingFor = (req) => req.acceptsEncodings('br') || req.acceptsEncodings('gzip');
const pack = (enc, buf, quality) => (enc === 'br' ? brotli(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: quality, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length } }) : gzip(buf, { level: 6 }));

/**
 * Cache lifetime of a public file. Generated art carries `?v=<accepted at>` (a redrawn picture = a new URL) → for good; other
 * pictures, fonts and sounds a day; code and data are revalidated each time (ETag → 304), so an update never mixes old and new files.
 */
export function cacheControl(urlPath, { versioned = false } = {}) {
  const asset = /^\/(assets|vendor)\//.test(urlPath);
  if (asset && versioned) return 'public, max-age=31536000, immutable';
  if (asset && MEDIA.has(path.posix.extname(urlPath).toLowerCase())) return 'public, max-age=86400, stale-while-revalidate=604800';
  return 'no-cache';
}

export function createStatic(dir) {
  const root = path.resolve(dir);
  const cache = new Map(); // file → {stamp, br?, gzip?} (promises)
  const plain = express.static(root, { extensions: ['html'], setHeaders: (res) => res.set('Cache-Control', cacheControl(res.req.path, { versioned: !!res.req.query?.v })) });

  async function packed(req, res) {
    if (!['GET', 'HEAD'].includes(req.method) || req.headers.range) return false;
    let rel;
    try {
      rel = decodeURIComponent(req.path);
    } catch {
      return false;
    }
    if (rel.includes('\0') || rel.split('/').some((s) => s.startsWith('.'))) return false;
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.join(root, rel);
    const ext = path.extname(file).toLowerCase();
    if (!file.startsWith(root + path.sep) || !TEXT.has(ext)) return false;
    const enc = encodingFor(req);
    if (!enc) return false;
    const st = await fs.stat(file).catch(() => null);
    if (!st?.isFile() || st.size < MIN_BYTES) return false;
    const stamp = `${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}`;
    res.vary('Accept-Encoding');
    res.set({ 'Cache-Control': cacheControl(req.path, { versioned: !!req.query?.v }), ETag: `W/"${stamp}-${enc}"`, 'Last-Modified': st.mtime.toUTCString() });
    res.type(ext === '.bin' ? 'application/octet-stream' : ext);
    if (req.fresh) {
      res.status(304).end();
      return true;
    }
    let hit = cache.get(file);
    if (hit?.stamp !== stamp) cache.set(file, (hit = { stamp }));
    hit[enc] ??= fs.readFile(file).then((buf) => pack(enc, buf, 6));
    const body = await hit[enc].catch((err) => {
      delete hit[enc];
      throw err;
    });
    res.set({ 'Content-Encoding': enc, 'Content-Length': String(body.length) });
    res.end(req.method === 'HEAD' ? undefined : body);
    return true;
  }
  return (req, res, next) => {
    packed(req, res).then((done) => done || plain(req, res, next), next);
  };
}

export function compressJson({ min = MIN_BYTES, keepFrom = 50_000 } = {}) {
  const kept = new Map(); // url path + encoding → {text, body}: the big answers are the same for everyone
  return (req, res, next) => {
    const enc = encodingFor(req);
    if (!enc) return next();
    const { json } = res;
    res.json = function jsonPacked(obj) {
      const text = JSON.stringify(obj);
      if (typeof text !== 'string' || text.length < min) return json.call(this, obj);
      this.vary('Accept-Encoding');
      if (!this.get('Content-Type')) this.set('Content-Type', 'application/json; charset=utf-8');
      const tag = this.app?.get('etag fn')?.(text, 'utf8');
      if (tag && !this.get('ETag')) this.set('ETag', tag);
      if (req.fresh) return this.send(text); // express answers 304
      const key = `${req.baseUrl}${req.path} ${enc}`;
      const was = kept.get(key);
      const work = was?.text === text ? was.body : pack(enc, Buffer.from(text), 5);
      if (text.length >= keepFrom && req.method === 'GET') {
        if (was?.text !== text) kept.set(key, { text, body: work });
        if (kept.size > 8) kept.delete(kept.keys().next().value);
      }
      work.then(
        (body) => {
          this.set('Content-Encoding', enc);
          this.send(body);
        },
        () => this.send(text)
      );
      return this;
    };
    next();
  };
}
