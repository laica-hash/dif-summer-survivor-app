import { ensureUser, api, esc, STAR, signOut } from './auth.js';
import { updateUser } from '@netlify/identity';

const $ = (s) => document.querySelector(s);
let S = null;          // server state
let openKey = null;
let busy = false;
let lastGain = 0;
let welcomed = true;
let firstLoad = true;
function showView(view) {
  const reg = !!(S && S.mine.registered);
  if (!reg) view = 'rules';
  $('#tabs').classList.toggle('hidden', !reg);
  $('#startBtn').classList.toggle('hidden', !reg);
  for (const v of ['map', 'board', 'rules']) { $('#view-' + v).classList.toggle('hidden', v !== view); $('#tab-' + v).setAttribute('aria-selected', String(v === view)); }
}

function tileClass(d) {
  const st = S.mine.days[d.key];
  return 'tile' + (st === 'confirmed' ? ' confirmed' : st === 'pending' ? ' pending' : st === 'rejected' ? ' rejected' : d.stars > 1 ? ' bonus' : '') + (d.date === S.today ? ' today' : '');
}
function tileSub(d) {
  const st = S.mine.days[d.key];
  if (st === 'confirmed') return 'Confirmed';
  if (st === 'pending') return 'Pending check-in';
  if (st === 'rejected') return 'Not matched';
  return d.note || 'per class';
}

function renderMe() {
  const target = S.target, m = S.mine;
  const left = Math.max(0, target - m.stars);
  const pct = Math.min(100, m.stars / target * 100), ppct = Math.min(100, (m.stars + m.pending) / target * 100);
  let msg = left === 0 ? 'You are a Summer Survivor. Keep going for Ultimate.' : left + ' stars to go to Survivor.';
  if (lastGain) msg = '+' + lastGain + ' star' + (lastGain > 1 ? 's' : '') + ' claimed! ' + (left === 0 ? 'Survivor status locked in.' : 'Once confirmed, ' + Math.max(0, left - lastGain) + ' to go.');
  $('#me').innerHTML = `<div><div class="eyebrow">${esc(S.user.name)} · your summer</div>
    <div class="num">${m.stars}<small> / ${target} stars</small></div></div>
    <div class="grow"><div class="bar"><i class="pend" style="width:${ppct}%"></i><i style="width:${pct}%"></i></div>
    <span class="msg">${esc(msg)}</span>
    <span class="sub">${m.pending ? '+' + m.pending + (m.pending === 1 ? ' star' : ' stars') + ' pending studio check-in · ' : ''}${m.classes} class${m.classes === 1 ? '' : 'es'} confirmed</span></div>`;
}

const LOCK = '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const unlockAt = (w) => Date.parse(w.monday + 'T00:00:00+11:00'); // Sydney midnight (AEDT)
const dayName = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
function countdown(ms) {
  if (ms <= 0) return 'Unlocking now';
  const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  return 'Unlocks in ' + (d ? d + 'd ' : '') + (d || h ? h + 'h ' : '') + mm + 'm';
}
function nextLocked() { return S.season.find(w => !w.open); }
function renderMap() {
  const nl = nextLocked();
  $('#weeks').innerHTML = S.season.map(w => {
    const now = w.days.some(d => d.date === S.today);
    const mk = 'w' + w.n, mDone = S.mine.missions[mk];
    if (!w.open) {
      return `<div class="week locked"><div class="wk"><span class="eyebrow">Week ${w.n}</span><span>${w.range}</span><span class="lock">${LOCK} Locked</span></div><div class="cells">` +
        w.days.map(d => `<button class="tile" data-key="${d.key}" aria-label="${esc(d.label)}, locked"><span class="t">${esc(d.label)}</span><span class="v">${d.stars}${STAR}</span><span class="c">${d.note ? esc(d.note) : 'Locked'}</span></button>`).join('') +
        `<button class="tile mission" data-key="${mk}" aria-label="Week ${w.n} mission, locked"><span class="t">${LOCK} Mission</span><span class="v">+${w.missionStars}${STAR}</span><span class="c">Locked</span></button>` +
        `<span class="lockline">${LOCK} <span${w === nl ? ' id="cd"' : ''}>${w === nl ? countdown(unlockAt(w) - Date.now()) : 'Unlocks ' + dayName(w.monday)}</span></span></div></div>`;
    }
    return `<div class="week${now ? ' now' : ''}"><div class="wk"><span class="eyebrow">Week ${w.n}</span><span>${w.range}</span></div><div class="cells">` +
      w.days.map(d => `<button class="${tileClass(d)}" data-key="${d.key}"><span class="t">${esc(d.label)}${d.date === S.today ? ' · today' : ''}</span><span class="v">${d.stars}${STAR}</span><span class="c">${esc(tileSub(d))}</span></button>`).join('') +
      `<button class="tile mission${mDone ? ' confirmed' : ''}" data-key="${mk}"><span class="t">${mDone ? 'Mission done' : w.missionOpen ? 'Mission' : LOCK + ' Mission'}</span><span class="v">+${w.missionStars}${STAR}</span><span class="c">${mDone ? 'Confirmed' : w.missionOpen ? 'Tap to see it' : 'Unlocks ' + dayName(w.monday)}</span></button>` +
      `</div></div>`;
  }).join('');
}
// Live countdown to the next week unlocking; reloads when it opens
setInterval(() => {
  if (!S) return;
  const nl = nextLocked(); if (!nl) return;
  const left = unlockAt(nl) - Date.now();
  const el = document.getElementById('cd'); if (el) el.textContent = countdown(left);
  if (left <= 0 && !busy) load().catch(() => {});
}, 30000);

function renderBoard() {
  $('#board').innerHTML = S.board.length ? S.board.map((p, i) => {
    const pct = Math.min(100, p.stars / S.target * 100);
    return `<div class="row${i === 0 && p.stars ? ' first' : ''}${p.me ? ' mine' : ''}"><span class="rank">${p.rank}</span>
      <div class="who"><div class="line"><span class="name">${esc(p.name)}${p.me ? ' (you)' : ''}</span><span>${i === 0 && p.stars ? '<span class="badge line">Ultimate leader</span> ' : ''}${p.survivor ? '<span class="badge">Survivor</span>' : ''}</span></div>
      <div class="bar" style="height:6px"><i style="width:${pct}%"></i></div></div>
      <span class="pts">${p.stars}${STAR}</span></div>`;
  }).join('') : '<p class="sub">No one on the board yet.</p>';
}

function findDay(key) { for (const w of S.season) for (const d of w.days) if (d.key === key) return { d, w }; return null; }

function renderSheet() {
  if (!openKey) return;
  const body = $('#shBody');
  if (openKey.startsWith('w')) {
    const w = S.season.find(x => 'w' + x.n === openKey), done = S.mine.missions[openKey];
    $('#shEyebrow').textContent = 'Week ' + w.n + ' · ' + w.range;
    $('#shTitle').textContent = w.missionOpen && w.mission?.title ? w.mission.title.toUpperCase() : 'MYSTERY MISSION';
    body.innerHTML = `<div class="bigstar">+${w.missionStars}${STAR.replace('16', '28').replace('16', '28')}</div>
      <p style="margin:0;color:var(--ink2)">${w.missionOpen ? esc(w.mission?.about || 'Your instructors will tell you about this week’s mission in class.') : 'This mission unlocks on ' + dayName(w.monday) + '. Keep dancing.'}</p>
      ${done ? `<div class="done">${checkSvg()} Mission complete. +${w.missionStars} stars are yours.</div>` : '<p class="sub" style="margin:0">Your studio ticks this one off when you complete it.</p>'}`;
    return;
  }
  const { d, w } = findDay(openKey), st = S.mine.days[d.key], info = d.info || {};
  if (!w.open) {
    $('#shEyebrow').textContent = 'Week ' + w.n + ' · locked';
    $('#shTitle').textContent = d.label.toUpperCase();
    body.innerHTML = `<div class="bigstar">${d.stars}${STAR.replace('16', '28').replace('16', '28')}</div>
      <p style="margin:0;color:var(--ink2)">Week ${w.n} unlocks on ${dayName(w.monday)} at midnight. Class details and this week’s mission appear then.</p>
      <div class="done">${LOCK} ${w === nextLocked() ? countdown(unlockAt(w) - Date.now()) : 'Unlocks ' + dayName(w.monday)}</div>`;
    return;
  }
  $('#shEyebrow').textContent = 'Week ' + w.n + (d.note ? ' · ' + d.note : '');
  $('#shTitle').textContent = d.label.toUpperCase();
  let action = '';
  if (st === 'confirmed') action = `<div class="done">${checkSvg()} Confirmed. +${d.stars} star${d.stars > 1 ? 's' : ''} on your total.</div>`;
  else if (st === 'pending') action = `<div class="done">${checkSvg()} Ticked. +${d.stars} pending studio check-in.</div><button class="btn small" data-act="undo">Undo</button>`;
  else if (st === 'rejected') action = `<p class="sub" style="margin:0">We couldn’t match this one to a check-in. Have a word with the studio if you were there.</p>`;
  else if (d.canClaim) action = `<button class="btn primary" data-act="claim">I was there · claim ${d.stars} star${d.stars > 1 ? 's' : ''}</button>`;
  else action = `<p class="sub" style="margin:0">${S.today < d.date ? 'You can tick this class on the day.' : 'The window to tick this class has closed. The studio can still add it from check-in.'}</p>`;
  body.innerHTML = `<div class="bigstar">${d.stars}${STAR.replace('16', '28').replace('16', '28')}</div>
    <div class="facts"><div><span>Class</span><b>${esc(info.name || 'To be announced')}</b></div><div><span>Time</span><b>${esc(info.time || 'TBA')}</b></div><div><span>With</span><b>${esc(info.instructor || 'TBA')}</b></div></div>
    <p style="margin:0;color:var(--ink2)">${esc(info.about || (d.stars === 3 ? 'Australia Day. Most of Sydney is at the beach. You’re on the floor, so this one is worth triple.' : d.stars === 2 ? 'A day most people skip. Show up and it counts double.' : 'Every class keeps your summer going.'))}</p>
    <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:center">${action}</div><p class="err" id="shErr" role="alert"></p>`;
}
const checkSvg = () => '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7"/></svg>';

let regPlan = null, regSize = null, regBusy = false;
function renderReg() {
  const m = S.mine;
  if (m.registered) {
    const plan = (S.plans || []).find(p => p.id === m.plan);
    $('#regForm').classList.add('hidden'); $('#regDone').classList.remove('hidden');
    $('#reg').querySelector('.wh').textContent = 'YOU’RE REGISTERED';
    $('#regDone').innerHTML = `<div class="summary"><div><span>2027 membership</span><b>${esc(plan ? plan.label + ' · ' + plan.price : '—')}</b></div>${m.resign2027 ? '<div><span>Price</span><b>Locked in until 1 March 2027</b></div>' : ''}<div><span>Singlet size</span><b>${esc(m.size || '—')} · locked</b></div></div><p class="sub" style="margin:10px 0 0">Something wrong? Talk to the studio and we’ll fix it.</p>`;
    return;
  }
  if (!S.regOpen) { $('#regForm').classList.add('hidden'); $('#regClosed').classList.remove('hidden'); $('#reg').querySelector('.wh').textContent = 'REGISTRATION CLOSED'; return; }
  $('#planBtns').innerHTML = (S.plans || []).map(p => `<button role="radio" aria-checked="${p.id === regPlan}" data-plan="${p.id}"><span>${esc(p.label)}</span><small>${esc(p.price)}</small></button>`).join('');
  $('#sizeBtns').innerHTML = (S.sizes || []).map(z => `<button role="radio" aria-checked="${z === regSize}" data-size="${z}">${z}</button>`).join('');
  const needResign = !!regPlan;
  $('#resignBox').classList.toggle('hidden', !needResign);
  $('#regConfirm').disabled = regBusy;
  $('#regConfirm').textContent = regBusy ? 'Confirming…' : (regPlan && regSize ? 'Confirm: size ' + regSize + ', locked in' : 'Confirm my registration');
}
async function register() {
  const err = $('#regErr'); err.textContent = '';
  if (!regPlan) { err.textContent = 'Pick your 2027 membership.'; return; }
  if (!regSize) { err.textContent = 'Pick your singlet size.'; return; }
  const needResign = true;
  if (needResign && !$('#resign').checked) { err.textContent = 'Tick the box to sign up for 2027 and lock in your price.'; return; }
  regBusy = true; renderReg();
  try {
    const r = await api('/register', { plan: regPlan, size: regSize, resign: needResign ? true : undefined });
    Object.assign(S.mine, { plan: r.plan, size: r.size, registered: true, resign2027: r.resign2027 });
    if (!welcomed) { welcomed = true; try { await updateUser({ data: { welcomed: true } }); } catch (e) {} }
    regBusy = false; renderAll(); showView('map'); window.scrollTo(0, 0);
    burst('IN');
  } catch (e) { regBusy = false; renderReg(); err.textContent = e.message; }
}

function renderAll() { renderMe(); renderMap(); renderBoard(); renderReg(); renderSheet(); }

function openSheet(key) { openKey = key; $('#ov').classList.add('open'); $('#ov').setAttribute('aria-hidden', 'false'); renderSheet(); $('#shClose').focus(); }
function closeSheet() { const k = openKey; openKey = null; $('#ov').classList.remove('open'); $('#ov').setAttribute('aria-hidden', 'true'); const b = k && document.querySelector(`[data-key="${k}"]`); if (b) b.focus(); }

function burst(n) {
  const b = $('#burst'); b.textContent = typeof n === 'number' ? '+' + n + ' ★' : 'YOU’RE IN'; b.classList.remove('go'); void b.offsetWidth; b.classList.add('go');
}

async function act(kind) {
  if (busy || !openKey) return; busy = true;
  const d = findDay(openKey).d;
  try {
    const r = await api('/claim', { day: openKey, action: kind });
    S.mine.days = r.days;
    let pending = 0; for (const w of S.season) for (const x of w.days) if (r.days[x.key] === 'pending') pending += x.stars;
    S.mine.pending = pending;
    lastGain = kind === 'claim' ? d.stars : 0;
    if (kind === 'claim') burst(d.stars);
    renderAll();
  } catch (e) { const el = $('#shErr'); if (el) el.textContent = e.message; }
  busy = false;
}

async function load() {
  S = await api('/me');
  const first = (S.user.name || '').split(' ')[0];
  $('#wHello').textContent = first ? 'Welcome, ' + first : 'Welcome';
  if (S.user.staff) $('#staffLink').classList.remove('hidden');
  if (S.testMode) $('#test').classList.remove('hidden');
  renderAll();
  if (firstLoad) { firstLoad = false; showView(S.mine.registered ? 'map' : 'rules'); }
}

(async function init() {
  const root = $('#app');
  const user = await ensureUser($('#auth'));
  if (!user) return;
  $('#auth').innerHTML = ''; root.classList.remove('hidden');
  $('#out').classList.remove('hidden');
  $('#out').addEventListener('click', signOut);
  document.querySelector('nav.tabs').addEventListener('click', ev => {
    const b = ev.target.closest('button[data-view]'); if (!b) return;
    showView(b.dataset.view);
    if (b.dataset.view === 'board') load().catch(() => {});
  });
  $('#planBtns').addEventListener('click', ev => { const b = ev.target.closest('[data-plan]'); if (b) { regPlan = b.dataset.plan; $('#regErr').textContent = ''; renderReg(); } });
  $('#sizeBtns').addEventListener('click', ev => { const b = ev.target.closest('[data-size]'); if (b) { regSize = b.dataset.size; $('#regErr').textContent = ''; renderReg(); } });
  $('#regConfirm').addEventListener('click', register);
  $('#startBtn').addEventListener('click', () => { showView('map'); window.scrollTo(0, 0); });
  welcomed = !!(user.userMetadata && user.userMetadata.welcomed);
  $('#weeks').addEventListener('click', ev => { const b = ev.target.closest('[data-key]'); if (b) { lastGain = 0; openSheet(b.dataset.key); } });
  $('#shBody').addEventListener('click', ev => { const b = ev.target.closest('[data-act]'); if (b) act(b.dataset.act); });
  $('#shClose').addEventListener('click', closeSheet);
  $('#ov').addEventListener('click', ev => { if (ev.target.id === 'ov') closeSheet(); });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && openKey) closeSheet(); });
  try { await load(); } catch (e) { $('#loadErr').textContent = e.status === 401 ? 'Your session ended. Please log in again.' : 'Couldn’t load your summer. Refresh to try again.'; }
})();
