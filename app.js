'use strict';
{
/* Salasana: vain SHA-256-tiiviste on koodissa. Vaihda: laske uusi tiiviste ja korvaa PASS. */
const PASS = 'e0fc930d797ae3dc31b10f7d507e93f5de6de7f84fbf052ca7b98809a0a596b1';
const API = 'https://tournament-api.golfgamebook.com/api/1/site/tournament/';
const SITE = 'https://tournament-site.golfgamebook.com/tournament/';
const VIEWS = ['ranking', 'kilpailut', 'saannot', 'kisa'];
const CATS = ['SCR', 'HCP'];
const LABEL = { SCR: 'LP SCR', HCP: 'PB HCP' }; // PB HCP = tasoituksellinen pistebogey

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
const memberSet = () => new Set((S().members || []).map(key));
const seasonEvents = () => (S().events || []).map(e => ({ cfg: e, ...(events[season + ':' + evKey(e)] || {}) })); // järjestys = config.json:n järjestys

/* ---------- GameBook-tulosten muunto ---------- */
// SCR: lyöntipeli, viiva = 2 × par + 2, sijat lyöntimäärän mukaan (sama tulos = jaettu sija)
// PB HCP: tasoituksellinen pistebogey, sama pistemäärä = jaettu sija
// round (1, 2, …): monikierroksisen kilpailun yksittäinen kierros omana osakilpailunaan
const evKey = e => (e.round ? `${e.id}-${e.round}` : String(e.id));
function convert(d, cfg, members) {
  // vain jäsenet: muut poistetaan ennen sijojen laskemista, jolloin sijat ovat jäsenten keskinäisiä
  const ok = name => !members || !members.size || members.has(key(name));
  const allRounds = d.rounds || [];
  const rounds = cfg.round ? [allRounds[cfg.round - 1]].filter(Boolean) : allRounds;
  const rIds = new Set(rounds.map(r => r.id));
  const parOf = rid => (allRounds.find(r => r.id === rid)?.par || []).map(Number);
  const scratch = d.scratch?.players || [];
  const scr = [];
  for (const p of scratch) {
    let played = 0, lines = [], holes = 0;
    for (const r of (p.rounds || []).filter(r => rIds.has(r.id))) {
      const par = parOf(r.id);
      (r.strokes || []).forEach((s, i) => {
        if (s === '' || s === '-' || s == null) { if (par[i]) lines.push(par[i]); }
        else { played += Number(s) || 0; holes++; }
      });
    }
    if (!holes || !ok(p.name)) continue; // ei pelannut kierrosta tai ei jäsen
    scr.push({ name: clean(p.name), score: played + lines.reduce((t, x) => t + pickup(x), 0), played, lines });
  }
  scr.forEach(r => { r.pos = 1 + scr.filter(x => x.score < r.score).length; });
  // tasoituksellinen lista = se primary/secondary, jonka tulokset eivät ole bruttotuloksia (tasapelissä primary)
  const gross = new Map(scratch.map(p => [clean(p.name), String(p.score)]));
  const lists = ['primary', 'secondary'].map(k => d[k]?.players || []).filter(l => l.length);
  const grossLike = l => l.filter(p => gross.get(clean(p.name)) === String(p.score)).length / l.length;
  // pistebogey: isompi on parempi; tasoituksellinen PB on yleensä suurempi kuin tasoitukseton PB
  const isPoints = l => { const o = l.filter(p => /\d/.test(String(p.position))); return o.length > 1 && parseFloat(o[0].score) > parseFloat(o[o.length - 1].score); };
  const top = l => parseFloat(l.find(p => /\d/.test(String(p.position)))?.score) || 0;
  const cands = lists.filter(l => grossLike(l) < 0.5);
  const pb = cands.filter(isPoints).sort((a, b) => top(b) - top(a));
  const hcpList = pb[0] || cands[0] || lists[0] || [];
  const ordered = hcpList.filter(p => /\d/.test(String(p.position)));
  const higherWins = ordered.length > 1 && parseFloat(ordered[0].score) > parseFloat(ordered[ordered.length - 1].score);
  const hcp = [];
  for (const p of hcpList) {
    if (!ok(p.name)) continue;
    let n;
    if (cfg.round) {
      const r = (p.rounds || []).find(r => rIds.has(r.id));
      if (!r || !(r.strokes || []).some(s => s && s !== '-')) continue;
      n = parseFloat(r.scoreTotal);
    } else {
      if (!/\d/.test(String(p.position))) continue;
      n = parseFloat(p.score);
    }
    if (Number.isFinite(n)) hcp.push({ name: clean(p.name), score: String(n), n });
  }
  hcp.forEach(r => { r.pos = 1 + hcp.filter(x => (higherWins ? x.n > r.n : x.n < r.n)).length; });
  hcp.forEach(r => delete r.n);
  const r0 = rounds[0] || {};
  return { id: evKey(cfg), name: cfg.name || d.name, date: r0.startTime || '', course: [[r0.clubName, r0.courseName].filter(Boolean).map(x => x.trim()).filter((v, i, a) => a.indexOf(v) === i).join(' – '), cfg.city].filter(Boolean).join(', '), results: { SCR: scr, HCP: hcp } };
}

// Käsin kirjattu kilpailu (esim. GameBook-sovelluksen peli ilman kilpailusivua):
// config: { "id": "pgt2-2026", "name": "PGT2", "date": "2026-06-01", "course": "…", "scrFormat": "pb",
//           "results": { "SCR": [["Nimi", 35], …], "HCP": [["Nimi", 36], …] } }
// scrFormat "pb" = SCR on pistebogey ilman tasoitusta (isompi parempi), muuten lyönnit (pienempi parempi).
function manualConvert(cfg, members) {
  const ok = name => !members || !members.size || members.has(key(name));
  const rank = (rows, higherWins) => {
    const l = (rows || []).filter(r => Array.isArray(r) && r[0] && ok(r[0])).map(([name, score]) => ({ name: clean(name), score: String(score), n: Number(score) })).filter(r => Number.isFinite(r.n));
    l.forEach(r => { r.pos = 1 + l.filter(x => (higherWins ? x.n > r.n : x.n < r.n)).length; });
    l.forEach(r => delete r.n);
    return l;
  };
  const scr = rank(cfg.results?.SCR, cfg.scrFormat === 'pb');
  // PB SCR -> lyönnit: par + (36 − pisteet). Järjestys ja tasatulokset pysyvät samoina.
  const par = Number(cfg.par);
  if (cfg.scrFormat === 'pb' && par) scr.forEach(r => { r.pb = r.score; r.score = String(par + 36 - Number(r.score)); });
  return { id: evKey(cfg), name: cfg.name, date: cfg.date || '', course: [cfg.course, cfg.city].filter(Boolean).join(', '), manual: true, scrPB: cfg.scrFormat === 'pb' && !par, fromPB: cfg.scrFormat === 'pb' && !!par,
    results: { SCR: scr, HCP: rank(cfg.results?.HCP, true) } };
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
  const todo = list.filter(e => force || !events[season + ':' + evKey(e)]);
  if (!todo.length) { render(); return; }
  loading = true; render();
  const ms = memberSet(), sn = season;
  const raw = {}; // sama GameBook-kilpailu haetaan kerran, vaikka sen kierrokset olisivat eri osakilpailuja
  const get = id => (raw[id] ||= fetch(API + encodeURIComponent(id) + '/leaderboard', { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }));
  await Promise.all(todo.map(async e => {
    const k = sn + ':' + evKey(e);
    if (e.results) { events[k] = manualConvert(e, ms); return; }
    try {
      const j = await get(e.id);
      events[k] = convert(j.data || j, e, ms);
      store.set('pgt-ev2-' + k, JSON.stringify(events[k]));
    } catch {
      const c = store.get('pgt-ev2-' + k);
      events[k] = c ? { ...JSON.parse(c), stale: true } : { id: evKey(e), name: e.name || 'Kilpailu ' + e.id, error: true };
    }
  }));
  loading = false; render();
}

/* ---------- näkymät ---------- */
const dm = d => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(d || ''); return m ? { d: `${+m[3]}.${+m[2]}.`, y: m[1] } : { d: '–', y: '' }; };
function renderHero() {
  $('#season').innerHTML = Object.keys(config.seasons).sort().reverse().map(y => `<option${y === season ? ' selected' : ''}>${esc(y)}</option>`).join('');
  const evs = seasonEvents(), played = evs.filter(e => e.results).length, planned = Number(S().plannedEvents) || evs.length;
  $('#big').textContent = `${played} / ${planned}`;
  $('#bigl').textContent = loading ? 'Haetaan tuloksia GameBookista…' : `osakilpailua pelattu · ${bestN()} parasta lasketaan`;
}
function rankTable(ci) {
  const { rows } = ranking(ci), all = seasonEvents().filter(e => e.results);
  if (!rows.length) return `<p class="mut">${loading ? 'Ladataan…' : `Kaudelle ${esc(season)} ei ole vielä tuloksia.`}</p>`;
  return `<table class="rk"><thead><tr><th>#</th><th>Pelaaja</th><th class="n">Yht.</th>${all.map(e => `<th class="ev" title="${esc(e.name)}">${esc(e.name)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr><td class="pos">${r.tie ? 'T' : ''}${r.rank}.</td><td class="nm">${esc(r.name)}</td><td class="n tot">${fmt(r.total)}</td>${all.map(e => { const x = r.res[e.id]; return x ? `<td class="ev${x.on ? '' : ' off'}">${fmt(x.pts)}<small>${x.tied ? 'T' : ''}${x.pos}.</small></td>` : '<td class="ev mut">–</td>'; }).join('')}</tr>`).join('')}</tbody></table>`;
}
function renderRanking() {
  $('#rkSeason').textContent = season;
  $('#cats').innerHTML = CATS.map((n, i) => `<button type="button" data-cat="${i}" aria-pressed="${i === cat}">${LABEL[n]}</button>`).join('');
  const n = ranking(cat).rows.length;
  $('#rkMeta').textContent = n ? `${n} pelaajaa` : '';
  $('#rkTable').innerHTML = rankTable(cat);
}
function renderEvents() {
  const evs = seasonEvents();
  $('#evSeason').textContent = season;
  $('#evCount').textContent = evs.length ? `${evs.length} kpl` : '';
  $('#evList').innerHTML = evs.length ? evs.map(e => {
    const t = dm(e.date);
    const sub = e.results ? esc(e.course || '') : (e.error ? 'Tulosten haku epäonnistui' : 'Ladataan…');
    return `<div class="kisa"><div class="d">${esc(t.d)}<small>${esc(t.y)}</small></div><div><b>${esc(e.name || e.cfg.name || 'Kilpailu')}</b><span class="mut">${sub}</span></div><a class="btn" href="#kisa-${encodeURIComponent(evKey(e.cfg))}">Avaa</a></div>`;
  }).join('') : `<p class="mut">Kaudella ${esc(season)} ei ole vielä kilpailuja.</p>`;
}
function resultsTable(list, scr, scrPB) {
  return `<table><thead><tr><th>#</th><th>Pelaaja</th><th class="n">${scr && !scrPB ? 'Lyönnit' : 'PB'}</th><th class="n" title="Rankingpisteet">Rp</th></tr></thead><tbody>${list.map(r => `<tr><td class="pos">${r.tied ? 'T' : ''}${r.pos}.</td><td>${esc(r.name)}${r.lines?.length ? `<span class="lines">${esc(r.played)} + ${r.lines.length} ${r.lines.length > 1 ? 'viivaa' : 'viiva'} (${r.lines.map(x => 'par ' + esc(x) + ' = ' + pickup(+x)).join(', ')})</span>` : ''}</td><td class="n">${esc(r.score)}${r.pb != null ? `<span class="lines">PB ${esc(r.pb)}</span>` : ''}</td><td class="n tot">${fmt(r.pts)}</td></tr>`).join('')}</tbody></table>`;
}
function renderKisa(id) {
  const e = seasonEvents().find(x => evKey(x.cfg) === String(id));
  if (!e) { $('#v-kisa').innerHTML = '<div class="card mut">Kilpailua ei löytynyt.</div>'; return; }
  const link = e.cfg.results ? 'tulokset kirjattu GameBook-pelistä' : `<a href="${SITE}${encodeURIComponent(e.cfg.id)}" target="_blank" rel="noopener">Tulokset GameBookissa</a>`;
  if (!e.results) { $('#v-kisa').innerHTML = `<section class="kisahead"><h2>${esc(e.name || e.cfg.name || 'Kilpailu')}</h2><div class="sub">${e.error ? 'Tulosten haku epäonnistui. ' : 'Ladataan… '}${link}</div></section>`; return; }
  const pts = points(), per = CATS.map(n => ({ n, list: award(e.results[n], pts) }));
  $('#v-kisa').innerHTML = `<section class="kisahead"><h2>${esc(e.name)}</h2><div class="sub">${esc(fdate(e.date))}${e.course ? ' · ' + esc(e.course) : ''}${e.stale ? ' · tallennettu kopio' : ''} · ${link}</div>
    <div class="kpis">${per.map(p => `<div class="kpi"><span>${LABEL[p.n]} -voittaja</span><b>${p.list[0] ? esc(p.list[0].name) : '–'}</b><span>${p.list[0] ? esc(p.list[0].score) + (p.n === 'SCR' && !e.scrPB ? ' lyöntiä' : ' pistettä') : ''}</span></div>`).join('')}<div class="kpi"><span>Pelaajia</span><b>${per[0].list.length || per[1].list.length}</b></div></div></section>
    <div class="grid">${per.map(p => `<div class="card"><h3>${LABEL[p.n]}<small>${p.n === 'SCR' ? (e.scrPB ? 'pistebogey ilman tasoitusta' : e.fromPB ? 'lyönnit laskettu PB SCR:stä: par + (36 − PB)' : 'lyöntipeli, viiva = 2 × par + 2') : 'tasoituksellinen pistebogey'}</small></h3>${p.list.length ? resultsTable(p.list, p.n === 'SCR', e.scrPB) : '<p class="mut">Ei tuloksia.</p>'}</div>`).join('')}</div>`;
}
function renderRules() {
  const p = points(), n = bestN();
  $('#rulesBox').innerHTML = `<h2>Säännöt – kausi ${esc(season)}</h2>
    <p style="margin:10px 0 6px"><b>Sarjat:</b> <b>LP SCR</b> (lyöntipeli ilman tasoitusta; kuukausikilpailuissa sarjana on voinut olla PB SCR) ja <b>PB HCP</b> (tasoituksellinen pistebogey).</p>
    <ul style="padding-left:20px;margin:8px 0">
      <li>Jokaisesta osakilpailusta jaetaan rankingpisteitä sijoituksen mukaan. Voittaja saa <b>${fmt(p[0])} pistettä</b>, ja pisteitä saa ${p.length} parasta.</li>
      <li>Kauden <b>${n} parasta</b> osakilpailutulosta lasketaan yhteen.</li>
      <li><b>Rankingpisteitä saavat vain PolG:n jäsenet.</b> Jos kilpailussa on muitakin pelaajia (esim. SM-kisa), sijat lasketaan jäsenten kesken.</li>
      <li><b>Tasatulokset:</b> samalla tuloksella olevat pelaajat jakavat sijan, ja sijojen pisteet lasketaan yhteen ja jaetaan tasan. Esim. kaksi pelaajaa jaetulla 1. sijalla: (${fmt(p[0])} + ${fmt(p[1] || 0)}) / 2 = ${fmt((p[0] + (p[1] || 0)) / 2)} p kummallekin.</li>
      <li><b>Viiva LP SCR -sarjassa:</b> viivan vetänyt pelaaja saa myös scratch-rankingpisteet. Viiva lasketaan 2 × par + 2 lyönniksi.</li>
      <li><b>Tasapisteet rankingissa:</b> edelle menee pelaaja, jolla on enemmän voittoja, sitten paremmat yksittäiset tulokset.</li>
    </ul>
    <div class="pk"><span>Par 3 = 8</span><span>Par 4 = 10</span><span>Par 5 = 12</span></div>
    ${S().rulesText ? `<div class="note" style="white-space:pre-line">${esc(S().rulesText)}</div>` : ''}`;
  $('#ptable').innerHTML = p.map((v, i) => `<span><em>${i + 1}.</em> ${esc(fmt(v))}</span>`).join('');
}
function show() {
  const h = decodeURIComponent(location.hash.slice(1));
  const kisa = /^kisa-(.+)$/.exec(h);
  const v = kisa ? 'kisa' : (VIEWS.includes(h) ? h : 'ranking');
  VIEWS.forEach(x => $('#v-' + x).classList.toggle('hide', x !== v));
  document.querySelectorAll('.tabs a').forEach(a => a.classList.toggle('on', a.dataset.t === (v === 'kisa' ? 'kilpailut' : v)));
  $('#back').classList.toggle('hide', v !== 'kisa');
  if (kisa) renderKisa(kisa[1]);
}
function render() { renderHero(); renderRanking(); renderEvents(); renderRules(); show(); }

/* ---------- tapahtumat ---------- */
window.addEventListener('hashchange', () => { show(); if (location.hash.startsWith('#kisa-')) window.scrollTo(0, 0); });
$('#season').addEventListener('change', e => { season = e.target.value; store.set('pgt-season', season); loadSeason(); });
$('#cats').addEventListener('click', e => { const b = e.target.closest('button[data-cat]'); if (b) { cat = +b.dataset.cat; renderRanking(); } });
$('#refreshBtn').addEventListener('click', () => loadSeason(true));
$('#copyBtn').addEventListener('click', async () => {
  const { rows } = ranking(cat);
  const txt = `PGT ranking ${season} – ${LABEL[CATS[cat]]}\n` + rows.map(r => `${r.tie ? 'T' : ''}${r.rank}. ${r.name} ${fmt(r.total)}`).join('\n');
  try { await navigator.clipboard.writeText(txt); toast('Ranking kopioitu'); } catch { toast('Kopiointi ei onnistunut'); }
});
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('show'), 2400); }

/* ---------- salasana ja käynnistys ---------- */
async function sha(t) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
async function boot() {
  $('#gate').classList.add('hide'); $('#app').classList.remove('hide');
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
if (store.get('pgt-pass') === PASS) boot(); else { $('#gate').classList.remove('hide'); $('#pw').focus(); }
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // kun uusi versio ottaa ohjat, ladataan sivu kerran uudelleen, jotta päivitys näkyy heti
  const hadController = !!navigator.serviceWorker.controller; let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
}
}
