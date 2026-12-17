#!/usr/bin/env node
// pinpoint local server: stores comments in ~/.pinpoint/comments.json and
// serves them to the extension and to agents. Binds to 127.0.0.1 only.
// No dependencies; runs on Node 16+.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const model = require('../extension/lib/model.js');

const HOST = '127.0.0.1';
const MAX_BODY = 8 * 1024 * 1024;

export function readConfig(file = path.join(here, '..', 'extension', 'config.json')) {
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  const port = Number(cfg.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('config.json: port must be 1-65535');
  return { port };
}

export class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'comments.json');
    this.comments = new Map();
    fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(this.file)) {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8') || '{}');
      for (const c of raw.comments || []) this.comments.set(c.id, c);
    }
  }

  save() {
    const tmp = this.file + '.tmp';
    const body = JSON.stringify({ version: 1, comments: Array.from(this.comments.values()) }, null, 2);
    fs.writeFileSync(tmp, body);
    fs.renameSync(tmp, this.file);
  }

  list({ status, url, deleted } = {}) {
    let out = Array.from(this.comments.values());
    if (!deleted) out = out.filter((c) => !c.deleted);
    if (status) {
      const want = new Set(status.split(','));
      out = out.filter((c) => want.has(c.status));
    }
    if (url) out = out.filter((c) => model.sameUrl(c.url, url));
    return out.sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  }

  upsert(c) {
    const merged = model.mergeComment(this.comments.get(c.id), c);
    delete merged.hasScreenshot;
    this.comments.set(merged.id, merged);
    this.save();
    return merged;
  }

  remove(id) {
    const c = this.comments.get(id);
    if (!c) return null;
    const t = model.mergeComment(c, model.markDeleted(c));
    this.comments.set(id, t);
    this.save();
    return t;
  }

  patch(id, body) {
    let c = this.comments.get(id);
    if (!c) return null;
    if (c.deleted) throw Object.assign(new Error('comment ' + id + ' was deleted'), { code: 410 });
    if (body.status !== undefined) c = model.setStatus(c, body.status);
    if (body.reply !== undefined) {
      const r = typeof body.reply === 'string' ? { text: body.reply } : body.reply || {};
      if (!r.text || !String(r.text).trim()) throw new Error('reply.text is required');
      c = model.addReply(c, r.text, r.author || 'agent', 'http');
    }
    this.comments.set(id, c);
    this.save();
    return c;
  }
}

function send(res, code, body, extraHeaders = {}) {
  const data = body === undefined ? '' : JSON.stringify(body, null, 2);
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extraHeaders));
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('body too large'), { code: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (e) {
        reject(Object.assign(new Error('invalid JSON'), { code: 400 }));
      }
    });
    req.on('error', reject);
  });
}

// Requests from web pages are refused: only the extension (chrome-extension://
// origin) and non-browser clients (no Origin header, e.g. curl) may call.
// The Host check blocks DNS-rebinding pages that resolve to 127.0.0.1.
function allowed(req, port) {
  const origin = req.headers.origin;
  if (origin && !origin.startsWith('chrome-extension://')) return false;
  const host = (req.headers.host || '').toLowerCase();
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

export function createServer({ dataDir, port }) {
  const store = new Store(dataDir);
  const server = http.createServer(async (req, res) => {
    const actualPort = server.address().port;
    const cors = req.headers.origin ? { 'Access-Control-Allow-Origin': req.headers.origin, Vary: 'Origin' } : {};
    if (!allowed(req, actualPort)) return send(res, 403, { error: 'forbidden origin or host' });
    if (req.method === 'OPTIONS') {
      return send(res, 204, undefined, Object.assign({}, cors, {
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      }));
    }
    const url = new URL(req.url, `http://${HOST}:${actualPort}`);
    const parts = url.pathname.split('/').filter(Boolean);
    try {
      if (req.method === 'GET' && url.pathname === '/health') {
        return send(res, 200, { ok: true, comments: store.comments.size, file: store.file }, cors);
      }
      if (parts[0] !== 'comments' || parts.length > 3) return send(res, 404, { error: 'not found' }, cors);
      const id = parts[1] ? decodeURIComponent(parts[1]) : '';

      if (req.method === 'GET' && !id) {
        const status = url.searchParams.get('status') || '';
        const page = url.searchParams.get('url') || '';
        let list = store.list({ status, url: page, deleted: url.searchParams.get('deleted') === '1' });
        if (url.searchParams.get('lite') === '1') list = list.map(model.lite);
        return send(res, 200, list, cors);
      }
      if (req.method === 'GET' && id && parts[2] === 'screenshot') {
        const c = store.comments.get(id);
        const m = c && /^data:(image\/[a-z]+);base64,(.*)$/.exec(c.screenshot || '');
        if (!m) return send(res, 404, { error: 'no screenshot' }, cors);
        res.writeHead(200, Object.assign({ 'Content-Type': m[1] }, cors));
        return res.end(Buffer.from(m[2], 'base64'));
      }
      if (req.method === 'DELETE' && id) {
        const c = store.remove(id);
        return c ? send(res, 200, c, cors) : send(res, 404, { error: 'no comment ' + id }, cors);
      }
      if (req.method === 'GET' && id) {
        const c = store.comments.get(id);
        return c ? send(res, 200, c, cors) : send(res, 404, { error: 'no comment ' + id }, cors);
      }
      if (req.method === 'POST' && !id) {
        const body = await readBody(req);
        const now = model.nowIso();
        const c = Object.assign(
          { id: model.newId(), status: 'open', replies: [], createdAt: now, updatedAt: now, statusAt: now, author: 'agent' },
          body
        );
        const err = model.validate(c);
        if (err) return send(res, 400, { error: err }, cors);
        const existed = store.comments.has(c.id);
        return send(res, existed ? 200 : 201, store.upsert(c), cors);
      }
      if (req.method === 'PATCH') {
        const body = await readBody(req);
        const target = id || body.id;
        if (!target) return send(res, 400, { error: 'id is required (PATCH /comments/<id>)' }, cors);
        if (body.status !== undefined && !model.STATUSES.includes(body.status)) {
          return send(res, 400, { error: 'status must be one of ' + model.STATUSES.join(', ') }, cors);
        }
        if (body.status === undefined && body.reply === undefined) {
          return send(res, 400, { error: 'send status and/or reply' }, cors);
        }
        const c = store.patch(target, body);
        return c ? send(res, 200, c, cors) : send(res, 404, { error: 'no comment ' + target }, cors);
      }
      return send(res, 405, { error: 'method not allowed' }, cors);
    } catch (e) {
      return send(res, e.code && Number.isInteger(e.code) ? e.code : 400, { error: e.message }, cors);
    }
  });
  server.store = store;
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => resolve(server));
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { port } = readConfig(process.env.PINPOINT_CONFIG || undefined);
  const dataDir = process.env.PINPOINT_DATA || path.join(os.homedir(), '.pinpoint');
  createServer({ dataDir, port }).then(
    (s) => console.log(`pinpoint server on http://${HOST}:${s.address().port}  data: ${s.store.file}`),
    (e) => {
      console.error('pinpoint server failed to start:', e.message);
      process.exit(1);
    }
  );
}
