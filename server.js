// Small server with no dependencies. Runs as a Sprite service.
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { extname } from 'node:path';
import { findGateway, listen, speak } from './lib/voice.js';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const port = Number(process.env.PORT ?? 8080);
const host = process.env.HOST ?? '0.0.0.0';

// Anyone can open the page and every question costs Deepgram credit, so cap it.
const MAX_AUDIO = 600_000; // bytes; ten seconds of speech is far less
const limits = [{ every: 60_000, max: 15 }, { every: 86_400_000, max: 400 }].map((l) => ({ ...l, used: 0, since: 0 }));
function allowed() {
  const now = Date.now();
  for (const l of limits) if (now - l.since > l.every) { l.since = now; l.used = 0; }
  if (limits.some((l) => l.used >= l.max)) return false;
  limits.forEach((l) => l.used++);
  return true;
}

const json = (res, status, data) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(data)); };

async function readAudio(req) {
  const parts = [];
  let size = 0;
  for await (const part of req) {
    if ((size += part.length) > MAX_AUDIO) return null;
    parts.push(part);
  }
  return Buffer.concat(parts);
}

const spoken = new Map(); // one short clip per procedure, made once
async function clip(gadget, task) {
  if (!/^[a-z0-9-]+$/.test(gadget ?? '')) return null;
  const manual = JSON.parse(await readFile(new URL(`./gadgets/${gadget}/manual.json`, import.meta.url), 'utf8'));
  const procedure = manual.find((p) => p.id === task);
  if (!procedure) return null;
  const key = `${gadget}/${task}`;
  if (!spoken.has(key)) {
    if (!allowed()) return null;
    spoken.set(key, await speak(`${procedure.title}. It's on page ${procedure.page} of the manual. Watch the oven mitt.`));
  }
  return spoken.get(key);
}

async function listGadgets() {
  const root = new URL('./gadgets/', import.meta.url);
  const read = async (path) => JSON.parse(await readFile(new URL(path, root), 'utf8'));
  const folders = (await readdir(root, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  return Promise.all(folders.map(async (id) => ({ id, name: (await read(`${id}/gadget.json`)).name, built: await read(`${id}/built.json`).catch(() => null) })));
}

async function api(req, res, url) {
  if (url.pathname === '/api/gadgets') return json(res, 200, await listGadgets());
  if (url.pathname === '/api/voice') return json(res, 200, { ready: !!(await findGateway()) });
  if (url.pathname === '/api/hear' && req.method === 'POST') {
    const type = req.headers['content-type'] ?? '';
    if (!type.startsWith('audio/')) return json(res, 415, { error: 'Send audio.' });
    const audio = await readAudio(req);
    if (!audio) { res.setHeader('connection', 'close'); return json(res, 413, { error: 'That recording is too long.' }); }
    if (!audio.length) return json(res, 400, { error: 'That recording was empty.' });
    if (!allowed()) return json(res, 429, { error: 'Too many questions right now. Type it instead.' });
    return json(res, 200, { heard: await listen(audio, type) });
  }
  if (url.pathname === '/api/say' && req.method === 'GET') {
    const audio = await clip(url.searchParams.get('gadget'), url.searchParams.get('task'));
    if (!audio) return json(res, 404, { error: 'Nothing to say.' });
    res.writeHead(200, { 'content-type': 'audio/mpeg', 'cache-control': 'max-age=86400' });
    return res.end(audio);
  }
  json(res, 404, { error: 'Not found' });
}

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'); // also resolves any ../
  if (url.pathname.startsWith('/api/')) {
    return api(req, res, url).catch((err) => {
      console.error(err.message);
      if (!res.headersSent) json(res, 502, { error: 'The voice service didn\'t answer. Type it instead.' });
    });
  }
  // Only these folders are served; everything else on the machine stays private.
  const path = /^\/(lib|gadgets)\//.test(url.pathname) ? url.pathname : `/public${url.pathname === '/' ? '/index.html' : url.pathname}`;
  try {
    if (/%|\\|\/\./.test(path)) throw new Error('bad path');
    const body = await readFile(new URL(`.${path}`, import.meta.url));
    res.writeHead(200, { 'content-type': `${TYPES[extname(path)] ?? 'application/octet-stream'}; charset=utf-8`, 'cache-control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
  }
}).listen(port, host, () => console.log(`Blinking Twelve: http://localhost:${port}`));
