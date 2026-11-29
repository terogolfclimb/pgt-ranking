'use strict';
{
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DEF = { cats: ['SCR', 'HCP'], strokeCats: ['SCR'], points: [100, 80, 70, 60, 55, 50, 46, 42, 39, 36, 34, 32, 30, 28, 26, 24, 22, 20, 18, 16, 14, 12, 10, 8, 6, 5, 4, 3, 2, 1], bestN: 4, rulesText: '' };
const VIEWS = ['etusivu', 'saannot', 'kilpailut', 'ranking', 'yllapito'];
let events = [], seasons = {}, admin = false, season = null, cat = 0, editing = null, confirmDel = null, loaded = false;

const key = n => String(n || '').trim().replace(/\s+/g, ' ').toLowerCase();
const cfg = () => {
  const s = seasons[season] || {};
  return {
    cats: Array.isArray(s.cats) && s.cats.length ? s.cats : DEF.cats,
    strokeCats: Array.isArray(s.strokeCats) ? s.strokeCats : DEF.strokeCats,
    points: Array.isArray(s.points) && s.points.length ? s.points.map(Number) : DEF.points,
    bestN: Number(s.bestN) || DEF.bestN,
    rulesText: s.rulesText || '',
  };
};
const isStroke = n => cfg().strokeCats.some(x => key(x) === key(n));
const pickup = par => 2 * par + 2;
const fmt = n => (Math.round(n * 100) / 100).toLocaleString('fi-FI', { maximumFractionDigits: 2 });
const fdate = d => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(d || ''); return m ? `${+m[3]}.${+m[2]}.${m[1]}` : ''; };
const toast = t => { const e = $('#toast'); e.textContent = t; e.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('show'), 2600); };
const seasonEvents = () => events.filter(e => String(e.season) === String(season)).sort((a, b) => (a.date || '').localeCompare(b.date || ''));

/* ---------- API ---------- */
async function api(method, url, body) {
  const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || 'Virhe ' + r.status); e.status = r.status; throw e; }
  return j;
}
async function reload() {
  const d = await api('GET', '/api/data');
  seasons = d.seasons || {};
  events = Object.entries(d.events || {}).map(([id, e]) => ({ id, ...e }));
  admin = !!d.admin;
  if (!loaded) {
    loaded = true;
    const ys = events.map(e => String(e.season)).sort();
    season = ys.length ? ys[ys.length - 1] : String(new Date().getFullYear());
  }
  render();
}

/* ---------- pisteytys: tasasijoilla pisteet jaetaan keskiarvona ---------- */
function award(results, points) {
  const rs = [...(results || [])].filter(r => r && r.name).sort((a, b) => (+a.pos || 999) - (+b.pos || 999));
  const out = []; let i = 0;
  while (i < rs.length) {
    let j = i; while (j < rs.length && rs[j].pos === rs[i].pos) j++;
    const n = j - i; let s = 0; for (let k = 0; k < n; k++) s += points[i + k] || 0;
    for (let k = i; k < j; k++) out.push({ ...rs[k], name: String(rs[k].name), lines: Array.isArray(rs[k].lines) ? rs[k].lines : null, pos: i + 1, tied: n > 1, pts: Math.round(s / n * 100) / 100 });
    i = j;
  }
  return out;
}
function cmpBest(a, b) { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (b[i] || 0) - (a[i] || 0); if (d) return d; } return 0; }
function ranking(ci) {
  const c = cfg(), evs = seasonEvents(), pl = new Map();
  evs.forEach(ev => {
    award(ev.results?.[c.cats[ci]], c.points).forEach(r => {
      const k = key(r.name); if (!pl.has(k)) pl.set(k, { name: r.name, res: {} });
      const p = pl.get(k); p.name = r.name; p.res[ev.id] = { ...r, date: ev.date || '' };
    });
  });
  const rows = [...pl.values()].map(p => {
    const list = Object.entries(p.res).map(([id, r]) => ({ id, ...r })).sort((a, b) => b.pts - a.pts || a.date.localeCompare(b.date));
    const counted = list.slice(0, c.bestN);
    counted.forEach(r => { p.res[r.id].on = true; });
    return { ...p, total: Math.round(counted.reduce((s, r) => s + r.pts, 0) * 100) / 100, wins: list.filter(r => r.pos === 1).length, best: counted.map(r => r.pts), n: list.length };
  });
  rows.sort((a, b) => b.total - a.total || b.wins - a.wins || cmpBest(a.best, b.best) || a.name.localeCompare(b.name, 'fi'));
  rows.forEach((r, i) => { r.rank = i && rows[i - 1].total === r.total ? rows[i - 1].rank : i + 1; });
  rows.forEach((r, i) => { r.tie = rows.some((o, j) => j !== i && o.rank === r.rank); });
  return { rows, evs };
}

/* ---------- tuloslistan tulkinta ---------- */
const NUM = /^[+-]?\d+([.,]\d+)?$|^E$/i, DASH = /^[-–—xX]$/, VT = /^V(\d)$/i, HOLE = /^(\d{1,2}|[-–—xX])$/;
function parse(text, o = {}) {
  const out = []; let prev = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!/\p{L}{2}/u.test(line)) continue;
    let pos = null, name = '', toks = [], dashPos = false;
    let parts = line.includes('\t') ? line.split('\t').map(x => x.trim()).filter(Boolean) : line.split(/\s+/);
    const pm = /^(?:T|=)?(\d{1,3})[.)]?$/i.exec(parts[0] || '');
    if (pm) { pos = +pm[1]; parts = parts.slice(1); } else if (DASH.test(parts[0] || '')) { dashPos = true; parts = parts.slice(1); }
    if (line.includes('\t')) { const ni = parts.findIndex(c => /\p{L}{2}/u.test(c)); name = ni >= 0 ? parts[ni] : ''; toks = parts.slice(ni + 1).join(' ').split(/\s+/).filter(Boolean); }
    else { let idx = parts.findIndex(x => NUM.test(x) || DASH.test(x) || VT.test(x)); if (idx < 0) idx = parts.length; name = parts.slice(0, idx).join(' '); toks = parts.slice(idx); }
    name = name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
    if (!name || /^(sija|pos|nimi|pelaaja|name|player)\b/i.test(name)) continue;
    const r = { name, pos, score: null };
    const nums = toks.filter(t => NUM.test(t)), vts = toks.filter(t => VT.test(t));
    if (o.stroke) {
      const holeToks = toks.filter(t => !VT.test(t));
      const lines = vts.map(t => +VT.exec(t)[1]); let played = null;
      if (holeToks.length >= 9 && holeToks.every(t => HOLE.test(t))) {
        played = 0;
        holeToks.forEach((t, i) => { if (DASH.test(t)) { const par = +(o.pars || [])[i]; if (par) lines.push(par); else r.err = 'Anna kentän par-luvut, jotta reikäkohtaiset viivat voidaan laskea.'; } else played += +t; });
      } else { const n = nums.filter(t => /^\d+$/.test(t)); if (n.length) played = +n[n.length - 1]; }
      if (played == null) r.err = r.err || 'Tulos puuttuu. Jos pelaaja veti viivan, kirjaa esim. "80 V4 V5".';
      else { r.played = played; if (lines.length) r.lines = lines; r.score = played + lines.reduce((t, p) => t + pickup(p), 0); }
    } else {
      if (dashPos && !nums.length) continue;
      if (nums.length) r.score = nums[nums.length - 1];
    }
    if (r.pos == null) r.pos = prev && r.score != null && prev.score === r.score ? prev.pos : out.length + 1;
    out.push(r); prev = r;
  }
  // lyöntipelissä sija määräytyy lyöntimäärästä, sama tulos = jaettu sija
  if (o.stroke && out.length && out.every(r => typeof r.score === 'number')) out.forEach(r => { r.pos = 1 + out.filter(x => x.score < r.score).length; });
  return out.map(r => ({ ...r, isNew: o.known && o.known.size ? !o.known.has(key(r.name)) : false }));
}
const parsePars = () => ($('#fPars')?.value || '').split(/[\s,;]+/).filter(Boolean).map(Number).filter(n => n >= 3 && n <= 6);
function knownNames(exceptId) { const s = new Set(); events.forEach(e => { if (e.id === exceptId) return; Object.values(e.results || {}).forEach(l => (l || []).forEach(r => s.add(key(r.name)))); }); return s; }
const parseCat = (n, i) => parse($('#t' + i)?.value, { stroke: isStroke(n), pars: parsePars(), known: knownNames(editing) });

/* ---------- näkymät ---------- */
function renderSeason() {
  const now = new Date().getFullYear();
  const yrs = new Set([String(now), String(now + 1), ...Object.keys(seasons), ...events.map(e => String(e.season))]);
  if (season) yrs.add(String(season));
  $('#season').innerHTML = [...yrs].filter(Boolean).sort().reverse().map(y => `<option${y === String(season) ? ' selected' : ''}>${esc(y)}</option>`).join('');
}
function renderHome() {
  const c = cfg(), evs = seasonEvents();
  $('#tileEvents').textContent = evs.length ? `${evs.length} ${evs.length === 1 ? 'kilpailu' : 'kilpailua'} kaudella ${season}` : `Kausi ${season}`;
  $('#leaders').innerHTML = evs.length ? c.cats.map((n, i) => {
    const top = ranking(i).rows.slice(0, 3);
    return `<div class="card"><h3>Kärki – ${esc(n)}</h3><table><tbody>${top.map(r => `<tr><td style="width:3em;color:var(--red);font-weight:600">${r.tie ? 'T' : ''}${r.rank}.</td><td>${esc(r.name)}</td><td class="num"><b>${fmt(r.total)}</b></td></tr>`).join('')}</tbody></table></div>`;
  }).join('') : '';
}
function renderRules() {
  const c = cfg(), p = c.points;
  const tie = p.length > 1 ? `Esimerkiksi kahden pelaajan jakaessa 1. sijan kumpikin saa (${fmt(p[0])} + ${fmt(p[1])}) / 2 = ${fmt((p[0] + p[1]) / 2)} pistettä.` : '';
  $('#rulesBox').innerHTML = `<h3 style="margin-bottom:12px">Rankingin säännöt – kausi ${esc(season)}</h3>
    <p>Rankingissa on ${c.cats.length > 1 ? 'sarjat' : 'sarja'} <b>${c.cats.map(esc).join(' ja ')}</b>. Jokaisesta osakilpailusta jaetaan rankingpisteitä sijoituksen mukaan: voittaja saa <b>${fmt(p[0])} pistettä</b> ja pisteitä saa ${p.length} parasta.</p>
    <p>Kauden <b>${c.bestN} parasta</b> osakilpailutulosta lasketaan yhteen.</p>
    <p><b>Tasatulokset:</b> samalle sijalle tulleet pelaajat jakavat sijojen pisteet tasan. ${tie}</p>
    ${c.strokeCats.length ? `<p><b>Viivat ${c.strokeCats.map(esc).join(', ')}-sarjassa:</b> viivan vetänyt pelaaja saa myös rankingpisteet. Viiva lasketaan 2 × par + 2 lyönniksi:</p><div class="pick"><span>Par 3 = 8</span><span>Par 4 = 10</span><span>Par 5 = 12</span></div><p style="margin-top:12px">Sijoitukset ratkaistaan lyöntimäärän perusteella.</p>` : ''}
    <p><b>Tasapisteet rankingissa:</b> edelle menee pelaaja, jolla on enemmän voittoja, sitten paremmat yksittäiset tulokset.</p>
    ${c.rulesText ? `<p style="white-space:pre-line">${esc(c.rulesText)}</p>` : ''}`;
  $('#ptable').innerHTML = p.map((v, i) => `<span><em>${i + 1}.</em> ${esc(fmt(v))}</span>`).join('');
}
function resultsTable(list) {
  return `<table class="stack"><thead><tr><th>Sija</th><th>Pelaaja</th><th class="num">Tulos</th><th class="num">Rankingpisteet</th></tr></thead><tbody>${list.map(r => `<tr><td>${r.tied ? 'T' : ''}${r.pos}</td><td>${esc(r.name)}${r.isNew ? ' <span class="new">uusi nimi</span>' : ''}</td><td class="num">${r.err ? `<span class="new">${esc(r.err)}</span>` : esc(r.score ?? '')}${r.lines?.length ? `<small style="display:block" class="note">${esc(r.played)} + ${r.lines.length} ${r.lines.length > 1 ? 'viivaa' : 'viiva'} (${r.lines.map(p => 'par ' + esc(p) + ' = ' + pickup(+p)).join(', ')})</small>` : ''}</td><td class="num">${fmt(r.pts)}</td></tr>`).join('')}</tbody></table>`;
}
function renderEvents() {
  const c = cfg(), evs = seasonEvents();
  if (!evs.length) { $('#evList').innerHTML = `<div class="empty">Kaudella ${esc(season)} ei ole vielä kilpailuja.</div>`; return; }
  $('#evList').innerHTML = evs.map(e => {
    const per = c.cats.map(n => ({ n, list: award(e.results?.[n], c.points) }));
    const link = /^https:\/\//.test(e.url || '') ? `<p><a href="${esc(e.url)}" target="_blank" rel="noopener">Tulokset GameBookissa</a></p>` : '';
    return `<details><summary><b>${esc(e.name)}</b><span class="note">${esc(fdate(e.date))}</span>${per.map(p => p.list.length ? `<span class="tag">${esc(p.n)}: ${esc(p.list[0].name)} · ${p.list.length} pel.</span>` : '').join(' ')}</summary><div style="padding:0 4px 16px">${link}<div class="grid">${per.map(p => `<div><h3 style="margin:10px 0 4px">${esc(p.n)}</h3>${p.list.length ? resultsTable(p.list) : '<p class="note">Ei tuloksia.</p>'}</div>`).join('')}</div></div></details>`;
  }).join('');
}
function renderRanking() {
  const c = cfg(); if (cat >= c.cats.length) cat = 0;
  $('#cats').innerHTML = c.cats.map((n, i) => `<button type="button" data-cat="${i}" aria-pressed="${i === cat}">${esc(n)}</button>`).join('');
  if (!loaded) return;
  const { rows, evs } = ranking(cat);
  $('#metaTxt').textContent = `Kausi ${season} · ${c.cats[cat]} · ${evs.length} kilpailua · ${rows.length} pelaajaa · ${c.bestN} parasta lasketaan`;
  if (!rows.length) { $('#lbWrap').innerHTML = `<div class="empty">Kaudelle ${esc(season)} ei ole vielä tuloksia sarjassa ${esc(c.cats[cat])}.</div>`; return; }
  $('#lbWrap').innerHTML = `<table class="lb"><thead><tr><th>Sija</th><th>Pelaaja</th><th class="num">Pisteet</th>${evs.map(e => `<th class="ev" title="${esc(e.name)}">${esc(e.name)}<small>${esc(fdate(e.date))}</small></th>`).join('')}<th class="num">Kisat</th></tr></thead><tbody>${rows.map(r => `<tr><td class="pos">${r.tie ? 'T' : ''}${r.rank}</td><td class="nm">${esc(r.name)}</td><td class="tot">${fmt(r.total)}</td>${evs.map(e => { const x = r.res[e.id]; return x ? `<td class="ev ${x.on ? 'on' : 'off'}">${fmt(x.pts)}<small>${x.tied ? 'T' : ''}${x.pos}.</small></td>` : '<td class="ev none">–</td>'; }).join('')}<td class="num">${r.n}</td></tr>`).join('')}</tbody></table>`;
}
function renderCatInputs(keep) {
  const c = cfg(), vals = keep || {};
  $('#catInputs').innerHTML = c.cats.map((n, i) => `<div><label for="t${i}">Sarja ${esc(n)}${isStroke(n) ? ' (lyöntipeli)' : ''}</label><textarea id="t${i}" placeholder="1 Matti Meikäläinen 72\n2 Maija Meikäläinen 74\nT3 Teppo Testaaja 75\nT3 Erkki Esimerkki 75">${esc(vals[n] || '')}</textarea><div class="scroll" id="p${i}"></div></div>`).join('');
  preview();
}
function preview() {
  const c = cfg();
  c.cats.forEach((n, i) => {
    if (!$('#t' + i)) return;
    const pn = parseCat(n, i), list = award(pn, c.points);
    list.forEach(r => { r.isNew = pn.find(x => x.name === r.name)?.isNew; r.err = pn.find(x => x.name === r.name)?.err; });
    $('#p' + i).innerHTML = list.length ? `<p class="note" style="margin:8px 0 0">${list.length} pelaajaa tunnistettu</p>` + resultsTable(list) : '';
  });
}
function renderAdmin() {
  $('#loginForm').hidden = admin; $('#adminArea').hidden = !admin;
  if (!admin) return;
  $('#admSeason').textContent = season;
  const c = cfg();
  if (!document.activeElement?.closest?.('#cfgForm')) {
    $('#cCats').value = c.cats.join(', '); $('#cStroke').value = c.strokeCats.join(', ');
    $('#cBest').value = c.bestN; $('#cPts').value = c.points.join(', '); $('#cRules').value = c.rulesText;
  }
  $('#adminList').innerHTML = seasonEvents().map(e => `<div class="row" style="align-items:center;border-bottom:1px solid var(--line);padding:6px 0"><div><b>${esc(e.name)}</b><br><span class="note">${esc(fdate(e.date))}</span></div><div class="ctl" style="flex:0 0 auto"><button type="button" data-edit="${esc(e.id)}">Muokkaa</button><button type="button" class="del" data-del="${esc(e.id)}">${confirmDel === e.id ? 'Vahvista poisto' : 'Poista'}</button></div></div>`).join('') || '<p class="note">Ei vielä kilpailuja tällä kaudella.</p>';
  if (!$('#catInputs').children.length) renderCatInputs();
}
function show() {
  const h = location.hash.slice(1), v = VIEWS.includes(h) ? h : 'etusivu';
  VIEWS.forEach(x => { $('#v-' + x).hidden = x !== v; });
  document.querySelectorAll('nav a').forEach(a => a.toggleAttribute('aria-current', a.getAttribute('href') === '#' + v));
  if (v === 'yllapito' && !admin) setTimeout(() => $('#pw').focus(), 0);
}
function render() { renderSeason(); renderHome(); renderRules(); renderEvents(); renderRanking(); renderAdmin(); show(); }

/* ---------- tapahtumat ---------- */
window.addEventListener('hashchange', () => { show(); window.scrollTo(0, 0); });
$('#season').addEventListener('change', e => { season = e.target.value; editing = null; $('#catInputs').innerHTML = ''; render(); });
$('#cats').addEventListener('click', e => { const b = e.target.closest('button[data-cat]'); if (b) { cat = +b.dataset.cat; renderRanking(); } });
$('#catInputs').addEventListener('input', preview);
$('#fPars').addEventListener('input', preview);
$('#copyBtn').addEventListener('click', async () => {
  const c = cfg(), { rows } = ranking(cat);
  const txt = `PGT ranking ${season} – ${c.cats[cat]}\n` + rows.map(r => `${r.tie ? 'T' : ''}${r.rank}. ${r.name} ${fmt(r.total)}`).join('\n');
  try { await navigator.clipboard.writeText(txt); toast('Ranking kopioitu leikepöydälle'); } catch { toast('Kopiointi ei onnistunut tässä selaimessa'); }
});
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault(); $('#loginMsg').textContent = '';
  try { await api('POST', '/api/login', { password: $('#pw').value }); $('#pw').value = ''; await reload(); toast('Kirjauduttu ylläpitoon'); }
  catch (err) { $('#loginMsg').textContent = err.message; }
});
$('#logoutBtn').addEventListener('click', async () => { await api('POST', '/api/logout').catch(() => {}); await reload(); toast('Kirjauduttu ulos'); });
function resetForm() { editing = null; $('#evForm').reset(); $('#formTitle').textContent = 'Lisää kilpailu'; $('#cancelBtn').hidden = true; $('#formMsg').textContent = ''; renderCatInputs(); }
$('#cancelBtn').addEventListener('click', resetForm);
function authFail(err) { if (err.status === 401) { admin = false; render(); toast('Istunto päättyi, kirjaudu uudelleen'); return true; } return false; }
$('#adminList').addEventListener('click', async e => {
  const ed = e.target.closest('[data-edit]'), dl = e.target.closest('[data-del]');
  if (ed) {
    const ev = events.find(x => x.id === ed.dataset.edit); if (!ev) return;
    editing = ev.id; $('#fName').value = ev.name || ''; $('#fDate').value = ev.date || ''; $('#fUrl').value = ev.url || ''; $('#fPars').value = (ev.pars || []).join(' ');
    const vals = {};
    cfg().cats.forEach(n => { vals[n] = (ev.results?.[n] || []).map(r => Array.isArray(r.lines) && r.lines.length ? `${r.pos}\t${r.name}\t${r.played} ${r.lines.map(p => 'V' + p).join(' ')}` : `${r.pos}\t${r.name}${r.score != null ? '\t' + r.score : ''}`).join('\n'); });
    renderCatInputs(vals); $('#formTitle').textContent = 'Muokkaa kilpailua'; $('#cancelBtn').hidden = false; $('#evForm').scrollIntoView({ behavior: 'smooth' });
  }
  if (dl) {
    const id = dl.dataset.del;
    if (confirmDel !== id) { confirmDel = id; renderAdmin(); return; }
    confirmDel = null;
    try { await api('DELETE', '/api/events/' + encodeURIComponent(id)); if (editing === id) resetForm(); await reload(); toast('Kilpailu poistettu'); }
    catch (err) { if (!authFail(err)) toast('Poisto epäonnistui: ' + err.message); }
  }
});
$('#evForm').addEventListener('submit', async e => {
  e.preventDefault();
  const c = cfg(), results = {}, errs = []; let total = 0;
  c.cats.forEach((n, i) => {
    const l = parseCat(n, i);
    l.filter(r => r.err).forEach(r => errs.push(n + ': ' + r.name));
    results[n] = l.map(({ name, pos, score, played, lines }) => Object.assign({ name, pos, score: score ?? null }, lines ? { played, lines } : {}));
    total += l.length;
  });
  if (errs.length) { $('#formMsg').textContent = 'Tarkista tulokset: ' + errs.join(', '); return; }
  if (!total) { $('#formMsg').textContent = 'Lisää vähintään yhden sarjan tulokset.'; return; }
  const data = { season: String(season), name: $('#fName').value.trim(), date: $('#fDate').value, url: $('#fUrl').value.trim(), pars: parsePars(), results };
  $('#saveBtn').disabled = true;
  try {
    if (editing) await api('PUT', '/api/events/' + encodeURIComponent(editing), data); else await api('POST', '/api/events', data);
    toast(editing ? 'Muutokset tallennettu' : 'Kilpailu tallennettu'); resetForm(); await reload();
  } catch (err) { if (!authFail(err)) $('#formMsg').textContent = 'Tallennus epäonnistui: ' + err.message; }
  finally { $('#saveBtn').disabled = false; }
});
$('#cfgForm').addEventListener('submit', async e => {
  e.preventDefault();
  const split = v => v.split(',').map(s => s.trim()).filter(Boolean);
  const body = {
    cats: split($('#cCats').value), strokeCats: split($('#cStroke').value),
    points: $('#cPts').value.split(/[,;\s]+/).map(s => Number(s.replace(',', '.'))).filter(n => Number.isFinite(n) && n >= 0),
    bestN: parseInt($('#cBest').value, 10) || DEF.bestN, rulesText: $('#cRules').value.trim(),
  };
  if (!body.cats.length || !body.points.length) { $('#cfgMsg').textContent = 'Anna vähintään yksi sarja ja pistetaulukko.'; return; }
  try { await api('PUT', '/api/seasons/' + season, body); document.activeElement.blur(); $('#cfgMsg').textContent = ''; $('#catInputs').innerHTML = ''; await reload(); toast('Säännöt tallennettu kaudelle ' + season); }
  catch (err) { if (!authFail(err)) $('#cfgMsg').textContent = 'Tallennus epäonnistui: ' + err.message; }
});

season = String(new Date().getFullYear());
render();
reload().catch(() => { $('#metaTxt').textContent = 'Tietojen haku epäonnistui. Päivitä sivu.'; });
}
