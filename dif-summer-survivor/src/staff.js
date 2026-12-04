import { ensureUser, api, esc, STAR, signOut } from './auth.js';
import { createChat } from './chat.js';

const $ = (s) => document.querySelector(s);
let R = null;        // roster payload
let openKey = null;
const writing = new Set();

const isDay = (k) => k.startsWith('d');
function eventMeta(key) {
  for (const w of R.season) {
    if ('w' + w.n === key) return { label: 'Week ' + w.n + ' mission', stars: w.missionStars, week: w };
    for (const d of w.days) if (d.key === key) return { label: d.label, stars: d.stars, week: w, day: d };
  }
}
const statusOf = (m, key) => isDay(key) ? (m.days[key] || null) : (m.missions[key] ? 'confirmed' : null);

function counts(key) {
  let c = 0, p = 0;
  for (const m of R.members) { const s = statusOf(m, key); if (s === 'confirmed') c++; else if (s === 'pending') p++; }
  return { c, p };
}

function renderLog() {
  $('#weeks').innerHTML = R.season.map(w => {
    const now = w.days.some(d => d.date === R.today), mk = 'w' + w.n, mc = counts(mk);
    return `<div class="week${now ? ' now' : ''}"><div class="wk"><span class="eyebrow">Week ${w.n}</span><span>${w.range}</span></div><div class="cells">` +
      w.days.map(d => { const k = counts(d.key); return `<button class="tile${d.stars > 1 ? ' bonus' : ''}${d.date === R.today ? ' today' : ''}" data-key="${d.key}"><span class="t">${esc(d.label)}</span><span class="v">${k.c} / ${R.members.length}</span><span class="c">${k.p ? k.p + ' pending · ' : ''}${d.stars} star${d.stars > 1 ? 's' : ''}</span></button>`; }).join('') +
      `<button class="tile mission" data-key="${mk}"><span class="t">Mission +${w.missionStars}</span><span class="v">${mc.c} / ${R.members.length}</span><span class="c">${esc(R.info.missions?.[mk]?.title || 'Untitled')}</span></button></div></div>`;
  }).join('');
  const pend = R.members.reduce((n, m) => n + Object.values(m.days).filter(s => s === 'pending').length, 0);
  $('#pendAll').textContent = pend ? pend + ' member ticks waiting for confirmation' : 'No ticks waiting for confirmation';
  const t = R.tonight, el = $('#staffTonight');
  if (el) {
    el.classList.toggle('hidden', !t);
    if (t) el.innerHTML = `<span class="eyebrow">${t.date === R.today ? 'Coming tonight' : 'Coming to the next class'} · ${esc(t.label)}</span><b>${t.count} ${t.count === 1 ? 'Survivor has' : 'Survivors have'} said they’re coming</b>` +
      (t.count ? `<span class="sub">${t.going.map(esc).join(', ')}${t.count > t.going.length ? ' and ' + (t.count - t.going.length) + ' more' : ''}</span>` : '<span class="sub">Nobody yet. A studio post in Survivor Chat usually gets things moving.</span>');
  }
}

function renderBoard() {
  const rows = R.members.slice().sort((a, b) => b.stars - a.stars || b.classes - a.classes || a.reachedAt - b.reachedAt || a.name.localeCompare(b.name));
  const tally = {}, surv = {}; let none = 0;
  const planCount = {}; let unreg = 0, resigned = 0;
  for (const m of R.members) if (m.resign2027) resigned++;
  for (const m of R.members) { if (m.registered) planCount[m.plan] = (planCount[m.plan] || 0) + 1; else unreg++; }
  for (const m of R.members) { if (m.size) { tally[m.size] = (tally[m.size] || 0) + 1; if (m.stars >= 20) surv[m.size] = (surv[m.size] || 0) + 1; } else none++; }
  const order = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'];
  $('#sizes').innerHTML = `<h2 style="font-size:26px;line-height:30px">SINGLET SIZES</h2><div class="sizes">` +
    order.filter(z => tally[z]).map(z => `<span class="tag" style="font-size:13px;padding:6px 12px">${z} · ${tally[z]}${surv[z] ? ' (' + surv[z] + ' earned)' : ''}</span>`).join('') +
    `</div><p class="sub" style="margin:10px 0 0">Registration and sizes close Sun 20 Dec, so this list is final from 21 Dec. Place the singlet order by <b style="color:var(--accent)">Wed 6 Jan</b>. “Earned” = already at 20 stars.</p>` +
    `<h2 style="font-size:26px;line-height:30px;margin-top:18px">REGISTRATIONS</h2><div class="sizes">` +
    (R.plans || []).map(p => `<span class="tag" style="font-size:13px;padding:6px 12px">${esc(p.label)} · ${planCount[p.id] || 0}</span>`).join('') +
    `</div><p class="sub" style="margin:10px 0 0">${unreg} invited but not registered yet · <b style="color:var(--accent)">${resigned} signed up for 2027</b> with price locked to 1 March.</p>`;
  $('#board').innerHTML = rows.length ? rows.map((p, i) => `<div class="row"><span class="rank">${i + 1}</span><div class="who"><div class="line"><span class="name">${esc(p.name)}</span>${p.stars >= 20 ? '<span class="badge">Survivor</span>' : ''}${p.registered ? '' : '<span class="tag">Not registered</span>'}${p.resign2027 ? '<span class="tag">2027 ✓</span>' : ''}</div><span class="sub">${p.classes} classes${p.pending ? ' · ' + p.pending + ' stars pending' : ''} · ${esc(p.email)}</span></div><label class="sub" style="display:flex;align-items:center;gap:6px">Singlet <select data-size-for="${p.id}" aria-label="Singlet size for ${esc(p.name)}" style="min-height:40px;font:14px var(--sans);background:var(--s3);color:var(--ink);border:1px solid var(--border);border-radius:8px;padding:0 8px"><option value="">—</option>${order.map(z => `<option${p.size === z ? ' selected' : ''}>${z}</option>`).join('')}</select></label><label class="sub" style="display:flex;align-items:center;gap:6px">Plan <select data-plan-for="${p.id}" aria-label="Plan for ${esc(p.name)}" style="min-height:40px;font:14px var(--sans);background:var(--s3);color:var(--ink);border:1px solid var(--border);border-radius:8px;padding:0 8px"><option value="">—</option>${(R.plans || []).map(pl => `<option value="${pl.id}"${p.plan === pl.id ? ' selected' : ''}>${esc(pl.label)}</option>`).join('')}</select></label><label class="sub" style="display:flex;align-items:center;gap:6px;cursor:pointer" title="Solo dancers can pair up as dance buddies"><input type="checkbox" data-solo-for="${p.id}"${p.solo ? ' checked' : ''} aria-label="${esc(p.name)} is dancing solo" style="width:20px;height:20px;accent-color:var(--accent)">Solo${p.buddy ? ` · 👯 ${esc(p.buddy)}` : ''}</label><span class="pts">${p.stars}${STAR}</span></div>`).join('')
    : '<p class="sub">No members yet. Invite them from Netlify Identity.</p>';
}

function renderSheet() {
  if (!openKey) return;
  const meta = eventMeta(openKey), day = isDay(openKey);
  $('#shEyebrow').textContent = (day ? meta.stars + ' star' + (meta.stars > 1 ? 's' : '') + ' each' : '+' + meta.stars + ' stars each') + ' · week ' + meta.week.n;
  $('#shTitle').textContent = meta.label.toUpperCase();
  const q = $('#shSearch').value.trim().toLowerCase();
  const order = { pending: 0, null: 1, confirmed: 2, rejected: 3 };
  const list = R.members.filter(m => !q || m.name.toLowerCase().includes(q))
    .sort((a, b) => (order[statusOf(a, openKey)] - order[statusOf(b, openKey)]) || a.name.localeCompare(b.name));
  const { c, p } = counts(openKey);
  $('#shCount').textContent = c + ' / ' + R.members.length + (day ? ' attended' : ' completed') + (p ? ' · ' + p + ' pending' : '');
  $('#confirmAll').classList.toggle('hidden', !day || !p);
  $('#shList').innerHTML = list.length ? list.map(m => {
    const s = statusOf(m, openKey);
    return `<div class="mrow"><label style="display:flex;align-items:center;gap:12px;flex:1 1 200px;cursor:pointer;min-height:44px">
      <input type="checkbox" data-id="${m.id}" ${s === 'confirmed' ? 'checked' : ''} ${writing.has(m.id) ? 'disabled' : ''}><span class="nm">${esc(m.name)}</span></label>
      ${s === 'pending' ? '<span class="tag">Claimed</span><button class="btn small" data-reject="' + m.id + '">Not matched</button>' : ''}
      ${s === 'rejected' ? '<span class="sub">Not matched</span>' : ''}</div>`;
  }).join('') : '<p class="sub">No members match.</p>';
}

async function setStatus(id, value) {
  const m = R.members.find(x => x.id === id); if (!m) return;
  writing.add(id); renderSheet();
  try {
    const r = await api('/admin/set', { userId: id, key: openKey, value });
    m.days = r.days || {}; m.missions = r.missions || {};
    recalc(m);
  } catch (e) { $('#shErr').textContent = e.message; }
  writing.delete(id); renderSheet(); renderLog(); renderBoard();
}
function recalc(m) {
  let stars = 0, classes = 0, pending = 0, reachedAt = -1, i = 0;
  for (const w of R.season) {
    for (const d of w.days) { const s = m.days[d.key]; if (s === 'confirmed') { stars += d.stars; classes++; reachedAt = i; } else if (s === 'pending') pending += d.stars; i++; }
    if (m.missions['w' + w.n]) { stars += w.missionStars; reachedAt = i; } i++;
  }
  Object.assign(m, { stars, classes, pending, reachedAt });
}

function renderInfo() {
  const c = R.info.classes || {}, ms = R.info.missions || {}, sky = R.info.sky || {};
  $('#infoForm').innerHTML = `<div class="card settings-card" style="margin-bottom:12px"><h2 style="font-size:26px;line-height:30px">APP SETTINGS</h2>
      <label class="lbl" for="announce">Announcement banner <span class="sub">(shown at the top of every member’s app · leave empty to hide)</span></label>
      <textarea id="announce" maxlength="200" placeholder="e.g. No class Wed 30 Dec. Happy New Year! 🎆">${esc(R.info.announce)}</textarea>
      <label class="check-row"><input type="checkbox" id="buddiesOn"${R.info.buddies || R.info.buddiesEnv ? ' checked' : ''}${R.info.buddiesEnv ? ' disabled' : ''}>
        <span><b>Dance buddies</b><span class="sub">${R.info.buddiesEnv ? 'Switched on in Netlify (SURVIVOR_BUDDIES). Remove that setting to control it here.' : 'Solo dancers can pair up as practice buddies and earn the Dynamic Duo badge. Tick “Solo” next to each solo dancer in the Members list. Only they see it; off = nobody does.'}</span></span></label></div>` +
    R.season.map(w => `<div class="card" style="margin-bottom:12px"><h2 style="font-size:26px;line-height:30px">WEEK ${w.n} · ${w.range}</h2>
      <label class="lbl" for="sky-w${w.n}">Star map name <span class="sub">(the constellation’s name)</span></label><input type="text" id="sky-w${w.n}" data-sky="w${w.n}" value="${esc(sky['w' + w.n])}" maxlength="40" style="margin-bottom:12px">
      <div class="grid2">` +
    w.days.map(d => `<div><div class="eyebrow" style="color:var(--accent)">${esc(d.label)} · ${d.stars} star${d.stars > 1 ? 's' : ''}</div>
      <label class="lbl" for="${d.key}-n">Class</label><input type="text" id="${d.key}-n" data-f="${d.key}.name" value="${esc(c[d.key]?.name)}" maxlength="120">
      <label class="lbl" for="${d.key}-t">Time</label><input type="text" id="${d.key}-t" data-f="${d.key}.time" value="${esc(c[d.key]?.time)}" maxlength="40">
      <label class="lbl" for="${d.key}-i">Instructor</label><input type="text" id="${d.key}-i" data-f="${d.key}.instructor" value="${esc(c[d.key]?.instructor)}" maxlength="60">
      <label class="lbl" for="${d.key}-a">About (optional)</label><textarea id="${d.key}-a" data-f="${d.key}.about" maxlength="400">${esc(c[d.key]?.about)}</textarea></div>`).join('') +
    `<div><div class="eyebrow" style="color:var(--accent)">Mission · +${w.missionStars} stars · shown from Monday</div>
      <label class="lbl" for="w${w.n}-t">Title</label><input type="text" id="w${w.n}-t" data-m="w${w.n}.title" value="${esc(ms['w' + w.n]?.title)}" maxlength="120">
      <label class="lbl" for="w${w.n}-a">What they do</label><textarea id="w${w.n}-a" data-m="w${w.n}.about" maxlength="400">${esc(ms['w' + w.n]?.about)}</textarea></div></div></div>`).join('');
}
async function saveInfo() {
  const out = { classes: {}, missions: {}, sky: {}, announce: $('#announce').value.trim(), buddies: $('#buddiesOn').checked && !R.info.buddiesEnv };
  document.querySelectorAll('[data-sky]').forEach(el => { out.sky[el.dataset.sky] = el.value.trim(); });
  document.querySelectorAll('[data-f]').forEach(el => { const [k, f] = el.dataset.f.split('.'); (out.classes[k] ||= {})[f] = el.value.trim(); });
  document.querySelectorAll('[data-m]').forEach(el => { const [k, f] = el.dataset.m.split('.'); (out.missions[k] ||= {})[f] = el.value.trim(); });
  $('#saveInfo').disabled = true; $('#infoMsg').textContent = 'Saving…';
  try { const r = await api('/admin/info', out); R.info = r.info; $('#infoMsg').textContent = 'Saved. Members see it straight away.'; renderLog(); }
  catch (e) { $('#infoMsg').textContent = e.message; }
  $('#saveInfo').disabled = false;
}

function openSheet(key) { openKey = key; $('#shSearch').value = ''; $('#shErr').textContent = ''; $('#ov').classList.add('open'); $('#ov').setAttribute('aria-hidden', 'false'); renderSheet(); $('#shClose').focus(); }
function closeSheet() { const k = openKey; openKey = null; $('#ov').classList.remove('open'); $('#ov').setAttribute('aria-hidden', 'true'); const b = k && document.querySelector(`[data-key="${k}"]`); if (b) b.focus(); }

async function load() { R = await api('/admin/roster'); R.members.forEach(recalc); renderLog(); renderBoard(); renderInfo(); }

(async function init() {
  const user = await ensureUser($('#auth'));
  if (!user) return;
  $('#auth').innerHTML = '';
  $('#out').classList.remove('hidden'); $('#out').addEventListener('click', signOut);
  try { await load(); $('#app').classList.remove('hidden'); }
  catch (e) {
    $('#auth').innerHTML = `<div class="auth card"><h2>STAFF ONLY</h2><p>${e.status === 403 ? 'Your login doesn’t have the staff role yet. Nicola adds it in Netlify Identity; log out and back in afterwards.' : esc(e.message)}</p><a class="btn primary" href="/" style="display:inline-flex;align-items:center;text-decoration:none">Go to member view</a></div>`;
    return;
  }
  const chat = createChat({ getNames: () => (R ? R.members.filter(m => m.registered).map(m => m.name) : []) });
  document.querySelector('nav.tabs').addEventListener('click', ev => {
    const b = ev.target.closest('button[data-view]'); if (!b) return;
    for (const v of ['log', 'board', 'info', 'chat']) { $('#view-' + v).classList.toggle('hidden', v !== b.dataset.view); $('#tab-' + v).setAttribute('aria-selected', String(v === b.dataset.view)); }
    chat.setVisible(b.dataset.view === 'chat');
  });
  $('#refresh').addEventListener('click', () => load().catch(e => alertMsg(e)));
  $('#weeks').addEventListener('click', ev => { const b = ev.target.closest('[data-key]'); if (b) openSheet(b.dataset.key); });
  $('#shList').addEventListener('change', ev => {
    const cb = ev.target; if (!cb.dataset?.id || !openKey) return;
    setStatus(cb.dataset.id, isDay(openKey) ? (cb.checked ? 'confirmed' : null) : cb.checked);
  });
  $('#shList').addEventListener('click', ev => { const b = ev.target.closest('[data-reject]'); if (b) setStatus(b.dataset.reject, 'rejected'); });
  $('#confirmAll').addEventListener('click', async () => {
    const ids = R.members.filter(m => statusOf(m, openKey) === 'pending').map(m => m.id);
    for (const id of ids) await setStatus(id, 'confirmed');
  });
  $('#shSearch').addEventListener('input', renderSheet);
  $('#shClose').addEventListener('click', closeSheet);
  $('#ov').addEventListener('click', ev => { if (ev.target.id === 'ov') closeSheet(); });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && openKey) closeSheet(); });
  $('#saveInfo').addEventListener('click', saveInfo);
  $('#board').addEventListener('change', async ev => {
    const s = ev.target;
    if (s.dataset?.soloFor) {
      const m = R.members.find(x => x.id === s.dataset.soloFor); if (!m) return;
      if (!s.checked && m.buddy && !confirm(`${m.name} is paired with ${m.buddy}. Unticking solo ends that pairing. Continue?`)) { s.checked = true; return; }
      s.disabled = true;
      try { const r = await api('/admin/solo', { userId: m.id, solo: s.checked }); m.solo = r.solo; if (!r.solo) { const was = m.buddy; m.buddy = null; const other = R.members.find(x => x.name === was && x.buddy === m.name); if (other) other.buddy = null; } }
      catch (e) { $('#pendAll').textContent = e.message; }
      renderBoard(); return;
    }
    const id = s.dataset?.sizeFor || s.dataset?.planFor; if (!id) return;
    const m = R.members.find(x => x.id === id); if (!m) return;
    s.disabled = true;
    const body = s.dataset.sizeFor ? { userId: id, size: s.value || null } : { userId: id, plan: s.value || null };
    try { const r = await api('/admin/size', body); m.size = r.size; m.plan = r.plan; }
    catch (e) { $('#pendAll').textContent = e.message; }
    renderBoard();
  });
})();
function alertMsg(e) { $('#pendAll').textContent = e.message; }
