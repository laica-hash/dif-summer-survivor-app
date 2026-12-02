import { ensureUser, api, esc, STAR, signOut } from './auth.js';
import { updateUser } from '@netlify/identity';
import { initFx, confetti, sparkle } from './fx.js';
import { createChat, initials, hue } from './chat.js';
import { storyCard } from './story.js';
import { renderSky } from './sky.js';
import { createWrapped, finalSlides, weekSlides } from './wrapped.js';

// A little buzz on phones for the big moments (Android; iPhones ignore it)
const buzz = (p = 18) => { try { navigator.vibrate?.(p); } catch (e) {} };
let toastT = 0;
function toast(text) {
  const t = document.getElementById('toast');
  t.textContent = text; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 4200);
}

const $ = (s) => document.querySelector(s);
let S = null;          // server state
let openKey = null;
let busy = false;
let lastGain = 0;
let welcomed = true;
let firstLoad = true;
let chat = null;
const VIEWS = ['map', 'chat', 'board', 'rules'];
function showView(view, { jump = false } = {}) {
  const reg = !!(S && S.mine.registered);
  if (!reg) view = 'rules';
  $('#tabs').classList.toggle('hidden', !reg);
  document.body.classList.toggle('has-tabs', reg);
  $('#startBtn').classList.toggle('hidden', !reg);
  for (const v of VIEWS) { $('#view-' + v).classList.toggle('hidden', v !== view); $('#tab-' + v).setAttribute('aria-selected', String(v === view)); }
  if (chat) chat.setVisible(view === 'chat');
  // Switching tabs further down the page: bring the new view's top into sight
  if (jump) {
    const top = $('#views').getBoundingClientRect().top + scrollY - (matchMedia('(min-width: 720px)').matches ? 84 : 12);
    if (scrollY > top) scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
}
// The current week's mission, for the pinned card in the chat
function currentMission() {
  if (!S) return null;
  const w = [...S.season].reverse().find(x => x.open && x.missionOpen);
  if (!w) return null;
  return { n: w.n, stars: w.missionStars, title: w.mission?.title || '', about: w.mission?.about || '', done: !!S.mine.missions['w' + w.n] };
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
  const mine = S.board.find(p => p.me), st = m.streak?.current || 0, rival = nudge();
  $('#me').classList.toggle('survivor', left === 0);
  $('#me').innerHTML = `<div class="me-top"><div><div class="eyebrow">${esc(S.user.name)} · your summer</div>
    <div class="num">${m.stars}<small> / ${target} stars</small></div></div>
    ${left === 0 ? '<span class="badge big">Survivor</span>' : mine && m.stars ? `<span class="me-rank"><b>#${mine.rank}</b>on the board</span>` : ''}</div>
    <div class="grow"><div class="bar" role="progressbar" aria-label="Stars to Survivor" aria-valuemin="0" aria-valuemax="${target}" aria-valuenow="${Math.min(m.stars, target)}"><i class="pend" style="width:${ppct}%"></i><i style="width:${pct}%"></i></div>
    <span class="msg">${esc(msg)}</span>
    <span class="sub">${m.pending ? '+' + m.pending + (m.pending === 1 ? ' star' : ' stars') + ' pending studio check-in · ' : ''}${m.classes} class${m.classes === 1 ? '' : 'es'} confirmed</span></div>
    <div class="me-foot">${st >= 2 ? `<span class="pill fire">🔥 ${st}-night streak</span>` : ''}${rival ? `<span class="pill">${esc(rival)}</span>` : ''}
      <button type="button" class="btn small share-btn" data-share>${SHARE_ICO} Share my summer</button></div>`;
}
const SHARE_ICO = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>';

// The friendly rivalry line: who's just ahead of you (confirmed stars only)
function nudge() {
  const me = S.board.find(p => p.me);
  if (!me || !me.stars) return '';
  const ahead = S.board.filter(p => p.stars > me.stars);
  if (!ahead.length) {
    const next = S.board.find(p => !p.me && p.stars <= me.stars);
    if (!next) return 'You’re leading the board!';
    if (next.stars === me.stars) return `Tied at the top with ${next.name}`;
    const gap = me.stars - next.stars;
    return `Leading by ${gap} star${gap > 1 ? 's' : ''} over ${next.name}`;
  }
  const t = ahead.reduce((a, b) => (b.stars < a.stars ? b : a));
  const gap = t.stars - me.stars;
  return `${gap} star${gap > 1 ? 's' : ''} behind ${t.name} for #${t.rank}`;
}

// ----- Who's dancing tonight -----
function classStart(t) {
  const d = findDay(t.key)?.d, time = d?.info?.time || '7:30pm';
  // "7:30–8:30pm" → 19:30. Evening unless the start time itself says am.
  const m = time.match(/(\d{1,2})(?::(\d{2}))?\s*(am)?/i);
  let h = m ? +m[1] : 19, min = m && m[2] ? +m[2] : (m ? 0 : 30);
  if (h < 12 && !(m && m[3])) h += 12;
  return Date.parse(`${t.date}T${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}:00+11:00`);
}
function tonightWhen(t) {
  const start = classStart(t), now = Date.now(), ms = start - now;
  if (t.date !== S.today) {
    const days = Math.round((Date.parse(t.date) - Date.parse(S.today)) / 86400000);
    return days === 1 ? 'Tomorrow night' : `In ${days} days`;
  }
  if (ms > 0) { const m = Math.ceil(ms / 60000), h = Math.floor(m / 60); return 'Starts in ' + (h ? h + 'h ' : '') + (m % 60) + 'm'; }
  if (now < start + 3600000) return 'Class is on right now 💃';
  return 'That’s a wrap! Tick your star';
}
function renderTonight() {
  const t = S.tonight, el = $('#tonight');
  el.classList.toggle('hidden', !t || !S.mine.registered);
  if (!t) return;
  const isToday = t.date === S.today, others = t.count - (t.me ? 1 : 0), finale = t.date === '2027-01-27';
  el.classList.toggle('finale', finale);
  const faces = t.going.slice(0, 7).map((n, i) => `<span class="avatar" style="--h:${hue(n)};z-index:${10 - i}" title="${esc(n)}">${esc(initials(n))}</span>`).join('') +
    (t.count > 7 ? `<span class="avatar more">+${t.count - 7}</span>` : '');
  const line = t.count === 0 ? (isToday ? 'Be the first to say you’re coming tonight' : 'Be the first to say you’re coming')
    : t.me ? (others ? `You and ${others} other Survivor${others > 1 ? 's' : ''} are coming` : 'You’re the first one in. Others will follow!')
    : `${t.count} Survivor${t.count > 1 ? 's are' : ' is'} coming${isToday ? ' tonight' : ''}`;
  el.innerHTML = `${finale ? '<span class="finale-tag">The final night</span>' : ''}<div class="tn-top"><div><span class="eyebrow">${isToday ? 'Tonight' : 'Next class'} ·${esc(t.label)}${t.note ? ' · ' + esc(t.note) : ''}</span>
      <b class="tn-when" id="tnWhen">${esc(tonightWhen(t))}</b></div><span class="tn-stars">${t.stars}${STAR}</span></div>
    ${t.count ? `<div class="faces">${faces}</div>` : ''}<p class="tn-line">${esc(line)}</p>
    ${t.me ? `<div class="tn-in"><span class="done">✓ You’re in. See you on the floor!</span><button type="button" class="link" data-rsvp="0">Can’t make it</button></div>`
      : `<button type="button" class="btn primary tn-go" data-rsvp="1">I’m coming${isToday ? ' tonight' : ''} 💃</button>`}`;
}
async function rsvp(going, btn) {
  const at = btn && mid(btn.getBoundingClientRect());
  try {
    const r = await api('/rsvp', { going });
    S.tonight = r.tonight; renderTonight(); renderBuddy();
    if (going && at) { sparkle(at[0], at[1], 40); buzz(); }
  } catch (e) { alert(e.message); }
}

// ----- Badges -----
function renderBadges() {
  const got = new Set(S.mine.badges || []), list = S.badgeList || [];
  $('#badgeCount').textContent = got.size + ' / ' + list.length + ' unlocked';
  $('#badges').innerHTML = list.map(b => `<button type="button" class="badge-tile${got.has(b.id) ? ' got' : ''}" data-key="b:${b.id}" aria-label="${esc(b.name)}, ${got.has(b.id) ? 'unlocked' : 'locked'}">
    <span class="b-ico" aria-hidden="true">${b.icon}</span><span class="b-name">${esc(b.name)}</span></button>`).join('');
}
// New badges since this phone last looked: celebrate them (first visit after the update just records them)
function celebrateBadges() {
  const k = 'ss-badges-' + S.user.id, now = S.mine.badges || [];
  const seen = localStorage.getItem(k);
  localStorage.setItem(k, JSON.stringify(now));
  if (seen === null) return;
  const fresh = now.filter(id => !JSON.parse(seen).includes(id));
  if (!fresh.length) return;
  const b = S.badgeList.find(x => x.id === fresh[0]);
  setTimeout(() => {
    burst(b.icon + ' ' + b.name.toUpperCase(), true); buzz([20, 60, 30]);
    const tile = document.querySelector(`[data-key="b:${b.id}"]`);
    if (tile && !$('#view-map').classList.contains('hidden')) { const [x, y] = mid(tile.getBoundingClientRect()); sparkle(x, y, 50); }
    else confetti();
  }, 700);
}

// Climbing the board: when your rank improves since this phone last looked, say who you passed
function rankUp() {
  const me = S.board.find(p => p.me); if (!me || !me.stars) return;
  const k = 'ss-board-' + S.user.id, above = S.board.filter(p => p.rank < me.rank).map(p => p.name);
  const prev = JSON.parse(localStorage.getItem(k) || 'null');
  localStorage.setItem(k, JSON.stringify({ rank: me.rank, above }));
  if (!prev || me.rank >= prev.rank) return;
  const passed = (prev.above || []).filter(n => !above.includes(n) && n !== S.user.name);
  setTimeout(() => {
    burst('UP TO #' + me.rank, true); buzz([20, 50, 20]);
    toast(passed.length ? `You passed ${passed.length > 2 ? passed.slice(0, 2).join(', ') + ' and ' + (passed.length - 2) + ' more' : passed.join(' and ')}! 🚀` : `You climbed to #${me.rank} on the board 🚀`);
  }, 1500);
}

// ----- Dance buddies -----
function renderBuddy() {
  const el = $('#buddy'), b = S.buddy, inc = S.buddyIn || [], out = S.buddyOut;
  const show = S.mine.registered && S.buddies;   // switched on in Netlify with SURVIVOR_BUDDIES = true
  el.classList.toggle('hidden', !show);
  if (!show) return;
  if (b) {
    const n = b.nights.length, coming = S.tonight?.going?.includes(b.name);
    el.innerHTML = `<div class="duo"><span class="avatar" style="--h:${hue(S.user.name)}">${esc(initials(S.user.name))}</span><span class="avatar" style="--h:${hue(b.name)}">${esc(initials(b.name))}</span></div>
      <div class="bd-text"><span class="eyebrow">Your dance buddy</span><b>${esc(b.name)}</b>
        <span class="sub">${n} night${n === 1 ? '' : 's'} danced together${n < 5 ? ` · ${5 - n} more for 👯 Dynamic Duo` : ' · Dynamic Duo 👯'}</span>
        <div class="bar duo-bar"><i style="width:${Math.min(100, n / 5 * 100)}%"></i></div>
        ${coming ? `<span class="pill fire">💃 ${esc(b.name.split(' ')[0])} is coming ${S.tonight.date === S.today ? 'tonight' : 'next class'}</span>` : ''}</div>
      <button type="button" class="link bd-more" data-buddy-sheet aria-label="Buddy options">•••</button>`;
  } else if (inc.length) {
    const p = inc[0];
    el.innerHTML = `<div class="duo"><span class="avatar" style="--h:${hue(p.name)}">${esc(initials(p.name))}</span><span class="avatar ask">?</span></div>
      <div class="bd-text"><span class="eyebrow">Buddy request 👯</span><b>${esc(p.name)} wants to be your dance buddy</b>
        <span class="sub">Nights you both dance get a 👯 on your star map.</span>
        <div class="bd-btns"><button type="button" class="btn primary small" data-bd="accept" data-id="${esc(p.id)}">Accept</button><button type="button" class="btn small" data-bd="decline" data-id="${esc(p.id)}">Not now</button></div></div>`;
  } else if (out) {
    el.innerHTML = `<div class="duo"><span class="avatar" style="--h:${hue(S.user.name)}">${esc(initials(S.user.name))}</span><span class="avatar ask">…</span></div>
      <div class="bd-text"><span class="eyebrow">Dance buddy</span><b>Waiting on ${esc(out.name)}</b>
        <span class="sub">They’ll see your request next time they open Survivor.</span>
        <div class="bd-btns"><button type="button" class="btn small" data-bd="cancel" data-id="${esc(out.id)}">Cancel request</button></div></div>`;
  } else {
    el.innerHTML = `<div class="duo"><span class="avatar" style="--h:${hue(S.user.name)}">${esc(initials(S.user.name))}</span><span class="avatar ask">+</span></div>
      <div class="bd-text"><span class="eyebrow">Dance buddy</span><b>Pair up with a Survivor</b>
        <span class="sub">Dance the same nights, light up your maps together, and unlock 👯 Dynamic Duo.</span>
        <div class="bd-btns"><button type="button" class="btn primary small" data-buddy-sheet>Choose my buddy</button></div></div>`;
  }
}
function renderBuddySheet() {
  const body = $('#shBody');
  $('#shEyebrow').textContent = 'Dance buddies';
  if (S.buddy) {
    $('#shTitle').textContent = S.buddy.name.toUpperCase();
    body.innerHTML = `<p style="margin:0;color:var(--ink2)">You and ${esc(S.buddy.name)} have danced ${S.buddy.nights.length} night${S.buddy.nights.length === 1 ? '' : 's'} together this summer. Those nights wear a 👯 on your star map.</p>
      <button type="button" class="btn small" data-bd="end" data-id="${esc(S.buddy.id)}">End pairing</button><p class="err" id="shErr" role="alert"></p>`;
    return;
  }
  $('#shTitle').textContent = 'CHOOSE YOUR BUDDY';
  const free = S.board.filter(p => !p.me && !p.hasBuddy);
  body.innerHTML = free.length ? `<p class="sub" style="margin:0">Pick someone you dance with. They’ll get a request to accept.</p>
    <div class="pick-list">${free.map(p => `<button type="button" class="pick" data-bd="ask" data-id="${esc(p.id)}"><span class="avatar" style="--h:${hue(p.name)}">${esc(initials(p.name))}</span><span>${esc(p.name)}</span><small>${p.stars}★</small></button>`).join('')}</div><p class="err" id="shErr" role="alert"></p>`
    : '<p class="sub" style="margin:0">Everyone’s paired up right now. Check back soon!</p>';
}
async function buddyAct(action, id, btn) {
  if (busy) return; busy = true;
  const at = btn && mid(btn.getBoundingClientRect());
  try {
    await api('/buddy', { action, id });
    if (openKey === 'buddy') closeSheet();
    busy = false; await load();
    if (action === 'accept' && at) { sparkle(at[0], at[1], 50); burst('👯 BUDDIES', true); buzz([20, 60, 20]); }
    else if (action === 'ask') toast('Request sent 👯');
  } catch (e) { const el = $('#shErr'); if (el) el.textContent = e.message; else alert(e.message); }
  busy = false;
}

// ----- Summer Wrapped -----
let wrapped = null;
const recapPick = () => (S.recaps?.final ? { R: S.recaps.final, id: 'final' } : S.recaps?.week ? { R: S.recaps.week, id: 'w' + S.recaps.week.n } : null);
function renderRecap() {
  const el = $('#recap'), p = S.mine.registered && recapPick();
  el.classList.toggle('hidden', !p);
  if (!p) return;
  const fresh = !localStorage.getItem(`ss-recap-${S.user.id}-${p.id}`);
  el.classList.toggle('fresh', fresh);
  el.innerHTML = p.id === 'final'
    ? `<span class="rc-ico" aria-hidden="true">✦</span><span class="rc-text"><span class="eyebrow">${fresh ? 'New · ' : ''}It’s here</span><b>Your Summer, Wrapped</b></span><span class="rc-go" aria-hidden="true">▶</span>`
    : `<span class="rc-ico" aria-hidden="true">✦</span><span class="rc-text"><span class="eyebrow">${fresh ? 'New · ' : ''}Week ${p.R.n} wrapped</span><b>${esc(p.R.sky || 'Your week')}</b></span><span class="rc-go" aria-hidden="true">▶</span>`;
}
function openRecap() {
  const p = recapPick(); if (!p) return;
  localStorage.setItem(`ss-recap-${S.user.id}-${p.id}`, '1');
  wrapped ||= createWrapped({ onClose: renderRecap });
  wrapped.open(p.id === 'final' ? finalSlides(p.R, S) : weekSlides(p.R, S));
  buzz();
}

// ----- The whole crew -----
function renderCrew() {
  const c = S.crew; if (!c) return;
  const goal = Math.max(100, Math.ceil((c.stars + 1) / 100) * 100), pct = Math.min(100, c.stars / goal * 100);
  $('#crew').innerHTML = `<span class="eyebrow">The whole crew, together</span>
    <div class="crew-top"><div class="crew-num">${c.stars}<small> stars</small></div><span class="crew-goal">Next milestone <b>${goal}</b></span></div>
    <div class="bar"><i style="width:${pct}%"></i></div>
    <span class="sub">${goal - c.stars} to go · ${c.classes} classes danced by ${c.members} Survivor${c.members === 1 ? '' : 's'}</span>`;
}

// ----- Share my summer (story card) -----
let storyUrl = null, storyFile = null;
async function renderShare() {
  const body = $('#shBody');
  $('#shEyebrow').textContent = 'Share your summer';
  $('#shTitle').textContent = 'YOUR STORY CARD';
  if (!storyUrl) {
    body.innerHTML = '<p class="sub" style="margin:0">Making your card…</p>';
    try {
      const me = S.board.find(p => p.me);
      const blob = await storyCard({ name: S.user.name, stars: S.mine.stars, target: S.target, rank: me && S.mine.stars ? me.rank : 0,
        streak: S.mine.streak?.current || 0, badges: S.badgeList.filter(b => (S.mine.badges || []).includes(b.id)), survivor: S.mine.stars >= S.target });
      storyFile = new File([blob], 'summer-survivor.png', { type: 'image/png' });
      storyUrl = URL.createObjectURL(blob);
    } catch (e) { body.innerHTML = '<p class="err" style="margin:0">Couldn’t make your card. Try again in a moment.</p>'; return; }
    if (openKey !== 'share') return;
  }
  const canShare = !!(navigator.canShare && navigator.canShare({ files: [storyFile] }));
  body.innerHTML = `<img class="story-preview" src="${storyUrl}" alt="Your Summer Survivor story card: ${S.mine.stars} of ${S.target} stars">
    <div class="share-row">${canShare ? '<button type="button" class="btn primary" data-act="share">Share to your story</button>' : ''}
    <a class="btn${canShare ? '' : ' primary'}" href="${storyUrl}" download="summer-survivor.png">Save image</a></div>
    <p class="sub" style="margin:0">Post it to your Instagram story and tag <a href="https://www.instagram.com/danceitforwardstudios/" target="_blank" rel="noopener" style="color:var(--gold);font-weight:700">@danceitforwardstudios</a>. It’s the best invite a friend could get.</p>`;
}
async function shareStory() {
  try { await navigator.share({ files: [storyFile], title: 'My Summer Survivor', text: 'Surviving the summer at @danceitforwardstudios 💃' }); }
  catch (e) { /* closed the share sheet */ }
}

// ----- Add to home screen -----
let installPrompt = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; if (S) renderInstall(); });
function renderInstall() {
  const el = $('#install');
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const phone = matchMedia('(pointer: coarse)').matches;
  const show = S.mine.registered && !standalone && !localStorage.getItem('ss-install-off') && (installPrompt || phone);
  el.classList.toggle('hidden', !show);
  if (!show) return;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  el.innerHTML = `<img src="/img/icon-192.png" alt="" width="44" height="44"><div><b>Put Survivor on your home screen</b>
    <span class="sub">${installPrompt ? 'One tap and it opens like an app.' : ios ? 'Tap Share, then “Add to Home Screen”.' : 'Open your browser menu, then “Add to Home screen”.'}</span></div>
    ${installPrompt ? '<button type="button" class="btn primary small" data-install>Install</button>' : ''}<button type="button" class="install-x" data-install-off aria-label="Hide this tip">✕</button>`;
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
// Sealed missions: newly revealed this week and not opened on this phone yet
const envKey = (n) => `ss-env-${S.user.id}-w${n}`;
const sealed = (w) => !!(w.missionOpen && w.mission?.title && w === S.season.filter(x => x.open).at(-1) &&!S.mine.missions['w' + w.n] && !localStorage.getItem(envKey(w.n)));
let mapMode = localStorage.getItem('ss-map-mode') || 'sky';
function renderStarMap() {
  document.querySelectorAll('.seg [data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === mapMode)));
  $('#sky').classList.toggle('hidden', mapMode !== 'sky');
  $('#skyHint').classList.toggle('hidden', mapMode !== 'sky');
  $('#weeks').classList.toggle('hidden', mapMode !== 'list');
  $('#legend').classList.toggle('hidden', mapMode !== 'list');
  if (mapMode === 'sky') {
    const nl = nextLocked();
    $('#sky').innerHTML = renderSky(S, { sealed, buddyNights: S.buddy?.nights || [],
      countdownFor: (w) => (w === nl ? countdown(unlockAt(w) - Date.now()) : 'Unlocks ' + dayName(w.monday)) });
  } else renderMap();
}
function renderMap() {
  const nl = nextLocked(), bn = S.buddy?.nights || [];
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
      w.days.map(d => `<button class="${tileClass(d)}" data-key="${d.key}"><span class="t">${esc(d.label)}${d.date === S.today ? ' · today' : ''}</span><span class="v">${d.stars}${STAR}${bn.includes(d.key) ? '<span class="buddy-tag" title="Buddy night">👯</span>' : ''}</span><span class="c">${esc(tileSub(d))}</span></button>`).join('') +
      (sealed(w) ? `<button class="tile mission sealed" data-key="${mk}"><span class="t">✉ New mission!</span><span class="v">+${w.missionStars}${STAR}</span><span class="c">Tap to tear it open</span></button>`
      : `<button class="tile mission${mDone ? ' confirmed' : ''}" data-key="${mk}"><span class="t">${mDone ? 'Mission done' : w.missionOpen ? 'Mission' : LOCK + ' Mission'}</span><span class="v">+${w.missionStars}${STAR}</span><span class="c">${mDone ? 'Confirmed' : w.missionOpen ? 'Tap to see it' : 'Unlocks ' + dayName(w.monday)}</span></button>`) +
      `</div></div>`;
  }).join('');
}
// Live countdown to the next week unlocking; reloads when it opens
setInterval(() => {
  if (!S) return;
  const nl = nextLocked(); if (!nl) return;
  const left = unlockAt(nl) - Date.now();
  for (const el of [document.getElementById('cd'), document.querySelector(`[data-cd="${nl.n}"]`)]) if (el) el.textContent = countdown(left);
  if (left <= 0 && !busy) load().catch(() => {});
}, 30000);
// Tonight's countdown ticks every 30 seconds
setInterval(() => { const el = document.getElementById('tnWhen'); if (el && S?.tonight) el.textContent = tonightWhen(S.tonight); }, 30000);

function renderBoard() {
  $('#board').innerHTML = S.board.length ? S.board.map((p, i) => {
    const pct = Math.min(100, p.stars / S.target * 100);
    return `<div class="row${i === 0 && p.stars ? ' first' : ''}${p.stars && p.rank <= 3 ? ' podium r' + p.rank : ''}${p.me ? ' mine' : ''}"><span class="rank">${p.rank}</span>
      <div class="who"><div class="line"><span class="name">${esc(p.name)}${p.me ? ' (you)' : ''}</span><span class="row-tags">${p.streak >= 2 ? `<span class="mini" title="${p.streak}-night streak">🔥${p.streak}</span>` : ''}${p.badges ? `<span class="mini" title="${p.badges} badges">🏅${p.badges}</span>` : ''}${i === 0 && p.stars ? '<span class="badge line">Ultimate leader</span>' : ''}${p.survivor ? '<span class="badge">Survivor</span>' : ''}</span></div>
      <div class="bar" style="height:6px"><i style="width:${pct}%"></i></div></div>
      <span class="pts">${p.stars}${STAR}</span></div>`;
  }).join('') : '<p class="sub">No one on the board yet.</p>';
}

function findDay(key) { for (const w of S.season) for (const d of w.days) if (d.key === key) return { d, w }; return null; }

function renderSheet() {
  if (!openKey) return;
  const body = $('#shBody');
  if (openKey === 'share') { renderShare(); return; }
  if (openKey.startsWith('b:')) {
    const b = S.badgeList.find(x => 'b:' + x.id === openKey), got = (S.mine.badges || []).includes(b.id);
    $('#shEyebrow').textContent = got ? 'Badge unlocked' : 'Badge to unlock';
    $('#shTitle').textContent = b.name.toUpperCase();
    body.innerHTML = `<div class="badge-hero${got ? ' got' : ''}" aria-hidden="true">${b.icon}</div>
      <p style="margin:0;color:var(--ink2)">${esc(b.how)}</p>
      ${got ? `<div class="done">${checkSvg()} It’s yours. Show it off with Share my summer.</div>` : '<p class="sub" style="margin:0">Badges count confirmed classes, so they unlock once the studio matches your check-in.</p>'}`;
    return;
  }
  if (openKey === 'buddy') { renderBuddySheet(); return; }
  if (openKey.startsWith('w')) {
    const w = S.season.find(x => 'w' + x.n === openKey), done = S.mine.missions[openKey];
    if (sealed(w)) {
      $('#shEyebrow').textContent = 'Week ' + w.n + ' · +' + w.missionStars + ' stars';
      $('#shTitle').textContent = 'YOUR NEW MISSION';
      body.innerHTML = `<button type="button" class="envelope" data-act="reveal" aria-label="Tear open your Week ${w.n} mission">
          <span class="env-back"></span><span class="env-card"><span class="eyebrow">Week ${w.n} mission</span><b>${esc(w.mission.title)}</b><span class="env-stars">+${w.missionStars} ★</span></span>
          <span class="env-front"></span><span class="env-flap"></span><span class="env-seal">✦</span></button>
        <p class="sub" style="margin:0;text-align:center">Tap the envelope to tear it open</p>`;
      return;
    }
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
    burst('YOU’RE IN'); confetti();
    chat?.start();
  } catch (e) { regBusy = false; renderReg(); err.textContent = e.message; }
}

// Studio announcement from the staff page. Hiding it lasts until the studio changes the message.
function renderAnnounce() {
  const text = S.announce || '', hidden = localStorage.getItem('ss-announce-off') === text;
  $('#announce').classList.toggle('hidden', !text || hidden);
  $('#announceText').textContent = text;
}
function renderAll() { renderAnnounce(); renderMe(); renderRecap(); renderTonight(); renderBuddy(); renderBadges(); renderInstall(); renderStarMap(); renderCrew(); renderBoard(); renderReg(); renderSheet(); chat?.refreshMission(); }

function openSheet(key) {
  if (key === 'share' && storyUrl) { URL.revokeObjectURL(storyUrl); storyUrl = null; storyFile = null; }   // always a fresh card
  openKey = key; $('#ov').classList.add('open'); $('#ov').setAttribute('aria-hidden', 'false'); renderSheet(); $('#shClose').focus(); }
function closeSheet() { const k = openKey; openKey = null; $('#ov').classList.remove('open'); $('#ov').setAttribute('aria-hidden', 'true'); const b = k && document.querySelector(`[data-key="${k}"]`); if (b) b.focus(); }

function burst(n, small = false) {
  const b = $('#burst'); b.textContent = typeof n === 'number' ? '+' + n + ' ★' : n; b.classList.toggle('small', small); b.classList.remove('go'); void b.offsetWidth; b.classList.add('go');
}
const mid = (r) => [r.left + r.width / 2, r.top + r.height / 2];

// Tear open a sealed mission envelope
function reveal(btn) {
  const n = +openKey.slice(1), w = S.season.find(x => x.n === n);
  if (!w || btn.classList.contains('open')) return;
  localStorage.setItem(envKey(n), '1');
  btn.classList.add('open'); buzz([15, 40, 25]);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  setTimeout(() => {
    const [x, y] = mid(btn.getBoundingClientRect()); sparkle(x, y, 60);
    setTimeout(() => { if (openKey === 'w' + n) { renderSheet(); } renderStarMap(); }, reduced ? 300 : 1500);
  }, reduced ? 0 : 520);
}

async function act(kind) {
  if (busy || !openKey) return; busy = true;
  const d = findDay(openKey).d;
  const btn = document.querySelector('#shBody [data-act="claim"]'), at = btn && mid(btn.getBoundingClientRect());
  try {
    const r = await api('/claim', { day: openKey, action: kind });
    S.mine.days = r.days;
    let pending = 0; for (const w of S.season) for (const x of w.days) if (r.days[x.key] === 'pending') pending += x.stars;
    S.mine.pending = pending;
    lastGain = kind === 'claim' ? d.stars : 0;
    if (kind === 'claim') { burst(d.stars); buzz([25, 40, 25]); if (at) sparkle(at[0], at[1], 46); }
    renderAll();
  } catch (e) { const el = $('#shErr'); if (el) el.textContent = e.message; }
  busy = false;
}

// The animated logo opens the app once per visit (skipped straight after the sign-in screen, which already shows it)
function intro(sawSignIn) {
  const el = $('#intro');
  if (sawSignIn || sessionStorage.getItem('ss-intro') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  sessionStorage.setItem('ss-intro', '1');
  el.classList.remove('hidden');
  let done = false;
  const close = () => {
    if (done) return; done = true;
    el.classList.add('out');
    setTimeout(() => el.classList.add('hidden'), 650);
    removeEventListener('keydown', close);
  };
  el.addEventListener('click', close);
  addEventListener('keydown', close);
  setTimeout(close, 4800);
}

// Celebrate reaching Survivor once per device
function celebrate() {
  if (!S.mine.registered || S.mine.stars < S.target) return;
  const k = 'ss-survivor-' + S.user.id;
  if (localStorage.getItem(k)) return;
  localStorage.setItem(k, '1');
  setTimeout(() => { burst('SURVIVOR'); confetti(); }, 400);
}

async function load() {
  S = await api('/me');
  const first = (S.user.name || '').split(' ')[0];
  $('#wHello').textContent = first ? 'Welcome, ' + first : 'Welcome';
  $('#hello').textContent = first ? 'Hey ' + first + ', this is your summer' : 'Your summer';
  if (S.user.staff) $('#staffLink').classList.remove('hidden');
  if (S.testMode) $('#test').classList.remove('hidden');
  renderAll();
  if (firstLoad) {
    firstLoad = false;
    showView(S.mine.registered ? 'map' : 'rules');
    if (S.mine.registered) chat.start();
  }
  celebrate();
  if (S.mine.registered) { celebrateBadges(); rankUp(); }
}

(async function init() {
  initFx();
  const root = $('#app');
  const user = await ensureUser($('#auth'));
  if (!user) return;
  const sawSignIn = !!$('#auth').innerHTML.trim();
  $('#auth').innerHTML = ''; root.classList.remove('hidden');
  intro(sawSignIn);
  $('#brandLogo').classList.remove('hidden');
  $('#out').classList.remove('hidden');
  $('#out').addEventListener('click', signOut);
  chat = createChat({
    getNames: () => (S ? S.board.filter(p => !p.me).map(p => p.name) : []),
    getMission: currentMission,
    onPosted: (r) => { const [x, y] = mid(r); sparkle(x, y, 28); },
    onReact: (r) => { const [x, y] = mid(r); sparkle(x, y, 12); },
  });
  document.querySelector('nav.tabs').addEventListener('click', ev => {
    const b = ev.target.closest('button[data-view]'); if (!b) return;
    showView(b.dataset.view, { jump: true });
    if (b.dataset.view === 'board') load().catch(() => {});
  });
  // Arrow keys move between tabs
  document.querySelector('nav.tabs').addEventListener('keydown', ev => {
    if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
    const tabs = [...document.querySelectorAll('nav.tabs [role="tab"]')], i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    const next = tabs[(i + (ev.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    next.focus(); next.click();
  });
  $('#planBtns').addEventListener('click', ev => { const b = ev.target.closest('[data-plan]'); if (b) { regPlan = b.dataset.plan; $('#regErr').textContent = ''; renderReg(); } });
  $('#sizeBtns').addEventListener('click', ev => { const b = ev.target.closest('[data-size]'); if (b) { regSize = b.dataset.size; $('#regErr').textContent = ''; renderReg(); } });
  $('#regConfirm').addEventListener('click', register);
  $('#startBtn').addEventListener('click', () => { showView('map'); window.scrollTo(0, 0); });
  welcomed = !!(user.userMetadata && user.userMetadata.welcomed);
  const openTile = ev => { const b = ev.target.closest('[data-key]'); if (b) { lastGain = 0; openSheet(b.dataset.key); } };
  $('#weeks').addEventListener('click', openTile);
  $('#sky').addEventListener('click', openTile);
  document.querySelector('.seg').addEventListener('click', ev => {
    const b = ev.target.closest('[data-mode]'); if (!b || b.dataset.mode === mapMode) return;
    mapMode = b.dataset.mode; localStorage.setItem('ss-map-mode', mapMode); renderStarMap();
  });
  $('#shBody').addEventListener('click', ev => {
    const bd = ev.target.closest('[data-bd]'); if (bd) { buddyAct(bd.dataset.bd, bd.dataset.id, bd); return; }
    const b = ev.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'share') shareStory(); else if (b.dataset.act === 'reveal') reveal(b); else act(b.dataset.act);
  });
  $('#buddy').addEventListener('click', ev => {
    if (ev.target.closest('[data-buddy-sheet]')) { openSheet('buddy'); return; }
    const b = ev.target.closest('[data-bd]'); if (b) buddyAct(b.dataset.bd, b.dataset.id, b);
  });
  $('#recap').addEventListener('click', openRecap);
  $('#announceX').addEventListener('click', () => { localStorage.setItem('ss-announce-off', S.announce || ''); renderAnnounce(); });
  $('#me').addEventListener('click', ev => { if (ev.target.closest('[data-share]')) openSheet('share'); });
  $('#badges').addEventListener('click', ev => { const b = ev.target.closest('[data-key]'); if (b) openSheet(b.dataset.key); });
  $('#tonight').addEventListener('click', ev => { const b = ev.target.closest('[data-rsvp]'); if (b) rsvp(b.dataset.rsvp === '1', b); });
  $('#install').addEventListener('click', async ev => {
    if (ev.target.closest('[data-install-off]')) { localStorage.setItem('ss-install-off', '1'); renderInstall(); return; }
    if (ev.target.closest('[data-install]') && installPrompt) { installPrompt.prompt(); await installPrompt.userChoice.catch(() => {}); installPrompt = null; renderInstall(); }
  });
  $('#shClose').addEventListener('click', closeSheet);
  $('#ov').addEventListener('click', ev => { if (ev.target.id === 'ov') closeSheet(); });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && openKey) closeSheet(); });
  try { await load(); } catch (e) { $('#loadErr').textContent = e.status === 401 ? 'Your session ended. Please log in again.' : 'Couldn’t load your summer. Refresh to try again.'; }
})();
