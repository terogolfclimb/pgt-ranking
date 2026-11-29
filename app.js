'use strict';
{
/* Salasana: vain SHA-256-tiiviste on koodissa. Vaihda: laske uusi tiiviste ja korvaa PASS. */
const PASS = 'e0fc930d797ae3dc31b10f7d507e93f5de6de7f84fbf052ca7b98809a0a596b1';
const API = 'https://tournament-api.golfgamebook.com/api/1/site/tournament/';
const SITE = 'https://tournament-site.golfgamebook.com/tournament/';
const VIEWS = ['etusivu', 'saannot', 'kilpailut', 'ranking'];
const CATS = ['SCR', 'HCP'];

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const key = n => String(n || '').trim().replace(/\s+/g, ' ').toLowerCase();
const clean = n => String(n || '').trim().replace(/\s+/g, ' ');
const fmt = n => (Math.round(n * 100) / 100).toLocaleString('fi-FI', { maximumFractionDigits: 2 });
const fdate = d => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(d || ''); return m ? `${+m[3]}.${+m[2]}.${m[1]}` : ''; };
const pickup = par => 2 * par + 2;

let config = { seasons: {} }, season = null, cat = 0, events = {}, loading = false;
const S = () => config.seasons[season] || {};
const points = () => (S().points && S().points.length ? S().points : [100, 80, 70, 60, 55, 50, 46, 42, 39, 36, 34, 32, 30, 28, 26, 24, 22, 20, 18, 16, 14, 12, 10, 8, 6, 5, 4, 3, 2, 1]);
const bestN = () => Number(S().bestN) || 4;
const seasonEvents = () => (S().events || []).map(e => ({ cfg: e, ...(events[e.id] || {}) })).sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));

/* ---------- GameBook-tulosten muunto ---------- */
// SCR: lyöntipeli, viiva = 2 × par + 2, sijat lyöntimäärän mukaan (sama tulos = jaettu sija)
// HCP: GameBookin tasoituksellinen lista sijoineen
function convert(id, d, cfgName) {
  const rounds = d.rounds || [];
  const parOf = rid => (rounds.find(r => r.id === rid)?.par || []).map(Number);
  const scratch = d.scratch?.players || [];
  const scr = [];
  for (const p of scratch) {
    let played = 0, lines = [], holes = 0;
    for (const r of p.rounds || []) {
      const par = parOf(r.id);
      (r.strokes || []).forEach((s, i) => {
        if (s === '' || s === '-' || s == null) { if (par[i]) lines.push(par[i]); }
        else { played += Number(s) || 0; holes++; }
      });
    }
    if (!holes) continue; // ei pelannut lainkaan
    const total = played + lines.reduce((t, x) => t + pickup(x), 0);
    scr.push({ name: clean(p.name), score: total, played, lines });
  }
  scr.forEach(r => { r.pos = 1 + scr.filter(x => x.score < r.score).length; });
  // tasoituksellinen lista = se primary/secondary, jonka tulokset eivät ole bruttotuloksia
  const gross = new Map(scratch.map(p => [clean(p.name), String(p.score)]));
  const lists = ['primary', 'secondary'].map(k => d[k]?.players || []).filter(l => l.length);
  const grossLike = l => l.filter(p => gross.get(clean(p.name)) === String(p.score)).length / l.length;
  const hcpList = lists.sort((a, b) => grossLike(a) - grossLike(b))[0] || [];
  const hcp = hcpList.map(p => ({ name: clean(p.name), pos: parseInt(String(p.position).replace(/\D/g, ''), 10), score: p.score, n: parseFloat(p.score) }))
    .filter(r => r.pos > 0 && Number.isFinite(r.n));
  // sama tulos = jaettu sija (pisteet jaetaan award-funktiossa). Suunta GameBookin järjestyksestä:
  // pistebogeyssa isompi on parempi, nettolyöntipelissä pienempi.
  const ordered = [...hcp].sort((a, b) => a.pos - b.pos);
  const higherWins = ordered.length > 1 && ordered[0].n > ordered[ordered.length - 1].n;
  const newPos = hcp.map(r => 1 + hcp.filter(x => (higherWins ? x.n > r.n : x.n < r.n)).length);
  hcp.forEach((r, i) => { r.pos = newPos[i]; delete r.n; });
  return { id, name: cfgName || d.name, date: rounds[0]?.startTime || '', course: [rounds[0]?.clubName, rounds[0]?.courseName].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' – '), results: { SCR: scr, HCP: hcp } };
}

/* ---------- pisteytys: tasasijoilla pisteet jaetaan keskiarvona ---------- */
function award(results, pts) {
  const rs = [...(results || [])].sort((a, b) => a.pos - b.pos);
  const out = []; let i = 0;
  while (i < rs.length) {
    let j = i; while (j < rs.length && rs[j].pos === rs[i].pos) j++;
    const n = j - i; let s = 0; for (let k = 0; k < n; k++) s += pts[i + k] || 0;
    for (let k = i; k < j; k++) out.push({ ...rs[k], pos: i + 1, tied: n > 1, pts: Math.round(s / n * 100) / 100 });
    i = j;
  }
  return out;
}
function cmpBest(a, b) { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (b[i] || 0) - (a[i] || 0); if (d) return d; } return 0; }
function ranking(ci) {
  const evs = seasonEvents().filter(e => e.results), pl = new Map(), pts = points();
  evs.forEach(ev => award(ev.results[CATS[ci]], pts).forEach(r => {
    const k = key(r.name); if (!pl.has(k)) pl.set(k, { name: r.name, res: {} });
    pl.get(k).res[ev.id] = { ...r, date: ev.date || '' };
  }));
  const rows = [...pl.values()].map(p => {
    const list = Object.entries(p.res).map(([id, r]) => ({ id, ...r })).sort((a, b) => b.pts - a.pts || a.date.localeCompare(b.date));
    const counted = list.slice(0, bestN());
    counted.forEach(r => { p.res[r.id].on = true; });
    return { ...p, total: Math.round(counted.reduce((s, r) => s + r.pts, 0) * 100) / 100, wins: list.filter(r => r.pos === 1).length, best: counted.map(r => r.pts), n: list.length };
  });
  rows.sort((a, b) => b.total - a.total || b.wins - a.wins || cmpBest(a.best, b.best) || a.name.localeCompare(b.name, 'fi'));
  rows.forEach((r, i) => { r.rank = i && rows[i - 1].total === r.total ? rows[i - 1].rank : i + 1; });
  rows.forEach((r, i) => { r.tie = rows.some((o, j) => j !== i && o.rank === r.rank); });
  return { rows, evs };
}

/* ---------- haku ---------- */
async function loadSeason(force) {
  const list = S().events || [];
  const todo = list.filter(e => force || !events[e.id]);
  if (!todo.length) { render(); return; }
  loading = true; render();
  await Promise.all(todo.map(async e => {
    try {
      const r = await fetch(API + encodeURIComponent(e.id) + '/leaderboard', { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      events[e.id] = convert(String(e.id), j.data || j, e.name);
      store.set('pgt-ev-' + e.id, JSON.stringify(events[e.id]));
    } catch {
      const c = store.get('pgt-ev-' + e.id);
      events[e.id] = c ? { ...JSON.parse(c), stale: true } : { id: String(e.id), name: e.name || 'Kilpailu ' + e.id, error: true };
    }
  }));
  loading = false; render();
}

/* ---------- näkymät ---------- */
function renderSeason() {
  $('#season').innerHTML = Object.keys(config.seasons).sort().reverse().map(y => `<option${y === season ? ' selected' : ''}>${esc(y)}</option>`).join('');
}
function renderHome() {
  const evs = seasonEvents();
  $('#tileEvents').textContent = evs.length ? `${evs.length} ${evs.length === 1 ? 'kilpailu' : 'kilpailua'} kaudella ${season}` : `Kausi ${season}`;
  const any = evs.some(e => e.results);
  $('#leaders').innerHTML = any ? CATS.map((n, i) => {
    const top = ranking(i).rows.slice(0, 3);
    return `<div class="card"><h3>Kärki – ${n}</h3><table><tbody>${top.map(r => `<tr><td style="width:3em;color:var(--red);font-weight:600">${r.tie ? 'T' : ''}${r.rank}.</td><td>${esc(r.name)}</td><td class="num"><b>${fmt(r.total)}</b></td></tr>`).join('')}</tbody></table></div>`;
  }).join('') : '';
}
function renderRules() {
  const p = points(), n = bestN();
  $('#rulesBox').innerHTML = `<h3 style="margin-bottom:12px">Rankingin säännöt – kausi ${esc(season)}</h3>
    <p>Rankingissa on kaksi sarjaa: <b>SCR</b> (lyöntipeli ilman tasoitusta) ja <b>HCP</b> (tasoituksellinen). Jokaisesta osakilpailusta jaetaan rankingpisteitä sijoituksen mukaan: voittaja saa <b>${fmt(p[0])} pistettä</b>, ja pisteitä saa ${p.length} parasta.</p>
    <p>Kauden <b>${n} parasta</b> osakilpailutulosta lasketaan yhteen.</p>
    <p><b>Tasatulokset:</b> samalla tuloksella olevat pelaajat jakavat sijan, ja sijojen pisteet lasketaan yhteen ja jaetaan tasan. Esimerkiksi kahden pelaajan jakaessa 1. sijan kumpikin saa (${fmt(p[0])} + ${fmt(p[1] || 0)}) / 2 = ${fmt((p[0] + (p[1] || 0)) / 2)} pistettä.</p>
    <p><b>Viivat SCR-sarjassa:</b> viivan vetänyt pelaaja saa myös scratch-rankingpisteet. Viiva lasketaan 2 × par + 2 lyönniksi:</p>
    <div class="pick"><span>Par 3 = 8</span><span>Par 4 = 10</span><span>Par 5 = 12</span></div>
    <p style="margin-top:12px">SCR-sijoitukset ratkaistaan lyöntimäärän ja HCP-sijoitukset tasoituksellisen tuloksen perusteella. Samalla tuloksella olevat pelaajat jakavat sijan molemmissa sarjoissa.</p>
    <p><b>Tasapisteet rankingissa:</b> edelle menee pelaaja, jolla on enemmän voittoja, sitten paremmat yksittäiset tulokset.</p>
    ${S().rulesText ? `<p style="white-space:pre-line">${esc(S().rulesText)}</p>` : ''}`;
  $('#ptable').innerHTML = p.map((v, i) => `<span><em>${i + 1}.</em> ${esc(fmt(v))}</span>`).join('');
}
function resultsTable(list, scr) {
  return `<table class="stack"><thead><tr><th>Sija</th><th>Pelaaja</th><th class="num">${scr ? 'Lyönnit' : 'Tulos'}</th><th class="num">Rankingpisteet</th></tr></thead><tbody>${list.map(r => `<tr><td>${r.tied ? 'T' : ''}${r.pos}</td><td>${esc(r.name)}</td><td class="num">${esc(r.score)}${r.lines?.length ? `<small style="display:block" class="note">${esc(r.played)} + ${r.lines.length} ${r.lines.length > 1 ? 'viivaa' : 'viiva'} (${r.lines.map(x => 'par ' + esc(x) + ' = ' + pickup(+x)).join(', ')})</small>` : ''}</td><td class="num">${fmt(r.pts)}</td></tr>`).join('')}</tbody></table>`;
}
function renderEvents() {
  const evs = seasonEvents(), pts = points();
  if (!evs.length) { $('#evList').innerHTML = `<div class="empty">Kaudella ${esc(season)} ei ole vielä kilpailuja.</div>`; return; }
  $('#evList').innerHTML = evs.map(e => {
    const link = `<p><a href="${SITE}${encodeURIComponent(e.cfg.id)}" target="_blank" rel="noopener">Tulokset GameBookissa</a>${e.course ? ' · ' + esc(e.course) : ''}</p>`;
    if (!e.results) return `<details><summary><b>${esc(e.name || e.cfg.name || 'Kilpailu')}</b><span class="note">${e.error ? 'Tulosten haku epäonnistui' : 'Ladataan…'}</span></summary><div style="padding:0 4px 16px">${link}</div></details>`;
    const per = CATS.map(n => ({ n, list: award(e.results[n], pts) }));
    return `<details><summary><b>${esc(e.name)}</b><span class="note">${esc(fdate(e.date))}${e.stale ? ' · tallennettu kopio' : ''}</span>${per.map(p => p.list.length ? `<span class="tag">${p.n}: ${esc(p.list[0].name)} · ${p.list.length} pel.</span>` : '').join(' ')}</summary><div style="padding:0 4px 16px">${link}<div class="grid">${per.map(p => `<div><h3 style="margin:10px 0 4px">${p.n}</h3>${p.list.length ? resultsTable(p.list, p.n === 'SCR') : '<p class="note">Ei tuloksia.</p>'}</div>`).join('')}</div></div></details>`;
  }).join('');
}
function renderRanking() {
  $('#cats').innerHTML = CATS.map((n, i) => `<button type="button" data-cat="${i}" aria-pressed="${i === cat}">${n}</button>`).join('');
  const { rows, evs } = ranking(cat), all = seasonEvents();
  $('#metaTxt').textContent = loading ? 'Haetaan tuloksia GameBookista…' : `Kausi ${season} · ${CATS[cat]} · ${evs.length} kilpailua · ${rows.length} pelaajaa · ${bestN()} parasta lasketaan`;
  if (!rows.length) { $('#lbWrap').innerHTML = `<div class="empty">${loading ? 'Ladataan…' : `Kaudelle ${esc(season)} ei ole vielä tuloksia.`}</div>`; return; }
  $('#lbWrap').innerHTML = `<table class="lb"><thead><tr><th>Sija</th><th>Pelaaja</th><th class="num">Pisteet</th>${all.map(e => `<th class="ev" title="${esc(e.name)}">${esc(e.name || e.cfg.name)}<small>${esc(fdate(e.date))}</small></th>`).join('')}<th class="num">Kisat</th></tr></thead><tbody>${rows.map(r => `<tr><td class="pos">${r.tie ? 'T' : ''}${r.rank}</td><td class="nm">${esc(r.name)}</td><td class="tot">${fmt(r.total)}</td>${all.map(e => { const x = r.res[e.id]; return x ? `<td class="ev ${x.on ? 'on' : 'off'}">${fmt(x.pts)}<small>${x.tied ? 'T' : ''}${x.pos}.</small></td>` : '<td class="ev none">–</td>'; }).join('')}<td class="num">${r.n}</td></tr>`).join('')}</tbody></table>`;
}
function show() {
  const h = location.hash.slice(1), v = VIEWS.includes(h) ? h : 'etusivu';
  VIEWS.forEach(x => { $('#v-' + x).hidden = x !== v; });
  $('#app').dataset.view = v;
  document.querySelectorAll('nav a').forEach(a => a.toggleAttribute('aria-current', a.getAttribute('href') === '#' + v));
}
function render() { renderSeason(); renderHome(); renderRules(); renderEvents(); renderRanking(); show(); }

/* ---------- tapahtumat ---------- */
window.addEventListener('hashchange', () => { show(); window.scrollTo(0, 0); });
$('#season').addEventListener('change', e => { season = e.target.value; store.set('pgt-season', season); loadSeason(); });
$('#cats').addEventListener('click', e => { const b = e.target.closest('button[data-cat]'); if (b) { cat = +b.dataset.cat; renderRanking(); } });
$('#refreshBtn').addEventListener('click', () => loadSeason(true));
$('#copyBtn').addEventListener('click', async () => {
  const { rows } = ranking(cat);
  const txt = `PGT ranking ${season} – ${CATS[cat]}\n` + rows.map(r => `${r.tie ? 'T' : ''}${r.rank}. ${r.name} ${fmt(r.total)}`).join('\n');
  try { await navigator.clipboard.writeText(txt); toast('Ranking kopioitu'); } catch { toast('Kopiointi ei onnistunut'); }
});
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('show'), 2400); }

/* ---------- salasana ja käynnistys ---------- */
async function sha(t) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
async function boot() {
  $('#gate').hidden = true; $('#app').hidden = false;
  try { config = await (await fetch('config.json', { cache: 'no-store' })).json(); store.set('pgt-config', JSON.stringify(config)); }
  catch { const c = store.get('pgt-config'); if (c) config = JSON.parse(c); }
  const ys = Object.keys(config.seasons || {}).sort();
  const saved = store.get('pgt-season');
  const withEvents = ys.filter(y => (config.seasons[y].events || []).length);
  season = ys.includes(saved) ? saved : (withEvents[withEvents.length - 1] || ys[ys.length - 1]);
  render(); loadSeason();
}
$('#gateForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (await sha($('#pw').value.trim()) === PASS) { store.set('pgt-pass', PASS); boot(); }
  else { $('#gateMsg').textContent = 'Väärä salasana.'; $('#pw').select(); }
});
$('#logout').addEventListener('click', e => { e.preventDefault(); store.set('pgt-pass', ''); location.reload(); });
if (store.get('pgt-pass') === PASS) boot(); else { $('#gate').hidden = false; $('#pw').focus(); }
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // kun uusi versio ottaa ohjat, ladataan sivu kerran uudelleen, jotta päivitys näkyy heti
  const hadController = !!navigator.serviceWorker.controller; let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
}
}
