// PGT ranking – pieni web-palvelin ilman ulkoisia riippuvuuksia.
// Tiedot tallennetaan tiedostoon DATA_DIR/data.json. Ylläpito kirjautuu salasanalla (ADMIN_PASSWORD).
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'data.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_DAYS = 30;

if (!ADMIN_PASSWORD) console.warn('VAROITUS: ADMIN_PASSWORD puuttuu – ylläpitoon ei voi kirjautua.');

/* ---------- tallennus ---------- */
const EMPTY = { seasons: {}, events: {} };
function load() {
  for (const f of [DATA_FILE, path.join(__dirname, 'data', 'seed.json')]) {
    try { return { ...EMPTY, ...JSON.parse(fs.readFileSync(f, 'utf8')) }; }
    catch (e) { if (e.code !== 'ENOENT') console.error(f + ' lukuvirhe', e); }
  }
  return structuredClone(EMPTY);
}
let db = load();
function save() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}

/* ---------- istunto ---------- */
const sign = v => crypto.createHmac('sha256', SECRET).update(v).digest('base64url');
function makeToken() {
  const exp = Date.now() + SESSION_DAYS * 864e5;
  return `${exp}.${sign(String(exp))}`;
}
function isAdmin(req) {
  const m = /(?:^|;\s*)pgt=([^;]+)/.exec(req.headers.cookie || '');
  if (!m) return false;
  const [exp, sig] = m[1].split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const good = sign(exp);
  return sig.length === good.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good));
}
function cookie(req, value, maxAge) {
  const secure = req.headers['x-forwarded-proto'] === 'https' || req.socket.encrypted ? '; Secure' : '';
  return `pgt=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}
const attempts = new Map(); // ip -> {n, until}
function limited(ip) {
  const a = attempts.get(ip);
  return a && a.n >= 5 && a.until > Date.now();
}
function failed(ip) {
  const a = attempts.get(ip) || { n: 0, until: 0 };
  a.n = a.until < Date.now() ? 1 : a.n + 1;
  a.until = Date.now() + 15 * 60e3;
  attempts.set(ip, a);
}
function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/* ---------- validointi ---------- */
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);
function cleanResult(r) {
  const o = { name: str(r?.name, 80).replace(/\s+/g, ' '), pos: Math.max(1, Math.floor(Number(r?.pos) || 1)) };
  if (r?.score !== null && r?.score !== undefined && r?.score !== '') o.score = typeof r.score === 'number' ? r.score : str(r.score, 12);
  else o.score = null;
  if (Array.isArray(r?.lines) && r.lines.length) {
    o.lines = r.lines.map(Number).filter(n => n >= 3 && n <= 6).slice(0, 18);
    o.played = Math.max(0, Math.floor(Number(r.played) || 0));
  }
  return o;
}
function cleanEvent(b) {
  const results = {};
  for (const [cat, list] of Object.entries(b?.results || {}).slice(0, 10)) {
    if (Array.isArray(list)) results[str(cat, 30)] = list.slice(0, 500).map(cleanResult).filter(r => r.name);
  }
  const url = str(b?.url, 300);
  return {
    season: str(b?.season, 10),
    name: str(b?.name, 120),
    date: /^\d{4}-\d{2}-\d{2}$/.test(b?.date) ? b.date : '',
    url: /^https:\/\//.test(url) ? url : '',
    pars: Array.isArray(b?.pars) ? b.pars.map(Number).filter(n => n >= 3 && n <= 6).slice(0, 18) : [],
    results,
    updatedAt: new Date().toISOString(),
  };
}
function cleanSeason(b) {
  const list = (v, max) => (Array.isArray(v) ? v : []).map(x => str(x, 30)).filter(Boolean).slice(0, max);
  return {
    cats: list(b?.cats, 10),
    strokeCats: list(b?.strokeCats, 10),
    points: (Array.isArray(b?.points) ? b.points : []).map(Number).filter(n => Number.isFinite(n) && n >= 0).slice(0, 200),
    bestN: Math.min(50, Math.max(1, Math.floor(Number(b?.bestN) || 4))),
    rulesText: str(b?.rulesText, 5000),
  };
}

/* ---------- HTTP ---------- */
function send(res, code, body, headers = {}) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(data);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > 2e6) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
function serveStatic(req, res, pathname) {
  let file = path.normalize(path.join(PUBLIC_DIR, decodeURIComponent(pathname)));
  if (!file.startsWith(PUBLIC_DIR)) return send(res, 403, { error: 'forbidden' });
  if (pathname === '/' || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(PUBLIC_DIR, 'index.html');
  res.writeHead(200, {
    'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
  });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress;
  try {
    if (!p.startsWith('/api/')) return req.method === 'GET' ? serveStatic(req, res, p) : send(res, 405, { error: 'method' });

    // kirjoittavat pyynnöt vain samasta alkuperästä
    if (req.method !== 'GET') {
      const origin = req.headers.origin;
      if (origin && new URL(origin).host !== req.headers.host) return send(res, 403, { error: 'origin' });
    }

    if (p === '/api/data' && req.method === 'GET') return send(res, 200, { ...db, admin: isAdmin(req) });

    if (p === '/api/login' && req.method === 'POST') {
      if (limited(ip)) return send(res, 429, { error: 'Liian monta yritystä. Yritä 15 minuutin päästä uudelleen.' });
      const b = await readBody(req);
      if (!ADMIN_PASSWORD || !safeEqual(String(b.password || ''), ADMIN_PASSWORD)) { failed(ip); return send(res, 401, { error: 'Väärä salasana.' }); }
      attempts.delete(ip);
      return send(res, 200, { ok: true }, { 'Set-Cookie': cookie(req, makeToken(), SESSION_DAYS * 86400) });
    }
    if (p === '/api/logout' && req.method === 'POST') return send(res, 200, { ok: true }, { 'Set-Cookie': cookie(req, '', 0) });

    if (!isAdmin(req)) return send(res, 401, { error: 'Kirjaudu ylläpitoon.' });

    let m;
    if ((m = /^\/api\/events\/([\w-]{1,64})$/.exec(p))) {
      if (req.method === 'PUT') { const ev = cleanEvent(await readBody(req)); if (!ev.name || !ev.season) return send(res, 400, { error: 'Nimi ja kausi puuttuvat.' }); db.events[m[1]] = ev; save(); return send(res, 200, { ok: true, id: m[1] }); }
      if (req.method === 'DELETE') { delete db.events[m[1]]; save(); return send(res, 200, { ok: true }); }
    }
    if (p === '/api/events' && req.method === 'POST') {
      const ev = cleanEvent(await readBody(req)); if (!ev.name || !ev.season) return send(res, 400, { error: 'Nimi ja kausi puuttuvat.' });
      const id = crypto.randomBytes(6).toString('hex'); db.events[id] = ev; save(); return send(res, 200, { ok: true, id });
    }
    if ((m = /^\/api\/seasons\/(\d{4})$/.exec(p)) && req.method === 'PUT') {
      db.seasons[m[1]] = cleanSeason(await readBody(req)); save(); return send(res, 200, { ok: true });
    }
    return send(res, 404, { error: 'not found' });
  } catch (e) {
    console.error(e);
    return send(res, 400, { error: 'Virheellinen pyyntö.' });
  }
});
server.listen(PORT, () => console.log(`PGT ranking käynnissä: http://localhost:${PORT}`));
