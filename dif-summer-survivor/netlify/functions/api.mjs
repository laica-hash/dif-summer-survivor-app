import { getUser, admin } from '@netlify/identity';
import { getStore } from '@netlify/blobs';
import { WEEKS, DAY, MISSION, EVENTS, SURVIVOR_TARGET, BADGES, LAST_DAY, sydneyToday, claimWindowOpen, score, rank, earnedBadges, currentStreak, bestStreak, nextClassDay, buddyNights } from '../../shared/season.js';

const STAFF_ROLE = 'staff';
const SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'];
const PLANS = [
  { id: 'exclusive', label: 'Exclusive', price: '$160/wk' },
  { id: 'essential', label: 'Essential', price: '$135/wk' },
  { id: 'momentum', label: 'Momentum', price: '$49/wk' },
];
const PLAN_IDS = PLANS.map(p => p.id);
const MEMBER_PLANS = ['exclusive', 'essential', 'momentum'];
const REG_DEADLINE = '2026-12-20';   // registration + 2027 price lock close at the end of Sun 20 Dec (Sydney)
const regOpen = (today) => testMode() || today <= REG_DEADLINE;
const DEFAULT_CLASS = { name: 'Summer Survivor class', time: '7:30–8:30pm', instructor: 'Nicola', about: '' };
const DAY_DEFAULTS = { d7: { name: 'New Year mini-social', about: 'First dance of the new year. Open floor, music up, everyone welcome. Counts double.' } };
// Each week (including week 1) unlocks at midnight Sydney time on its Monday
const weekOpen = (w, today) => testMode() || today >= w.monday;
const store = () => getStore({ name: 'summer-survivor', consistency: 'strong' });
const json = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
const isStaff = (u) => Array.isArray(u?.roles) && u.roles.includes(STAFF_ROLE);
const testMode = () => process.env.SURVIVOR_TEST_MODE === 'true';
// Dance buddies stay hidden from members until staff switch them on (Classes & missions tab),
// or SURVIVOR_BUDDIES = true is set in Netlify's environment variables
const buddiesEnv = () => process.env.SURVIVOR_BUDDIES === 'true';
const buddiesOn = (info) => buddiesEnv() || info?.buddies === true;
const badgeList = (info) => (buddiesOn(info) ? BADGES : BADGES.filter(b => b.id !== 'duo'));
const skyName = (info, w) => info?.sky?.['w' + w.n] || w.sky;
// ----- Profiles: a photo (photo/<id>, a small JPEG the app makes) and a favourite dance style -----
const DANCES = ['Salsa', 'Bachata', 'Cha cha', 'Rumba', 'Samba', 'Jive', 'Swing', 'Waltz', 'Foxtrot', 'Tango', 'Quickstep', 'Wedding dance'];
const PHOTO_MAX = 200 * 1024;   // bytes, after the app shrinks it to 320×320
const PHOTOS_KEY = 'photos';    // { <user id>: <version> }, so chat can show photos without reading every member
let PHOTOS = {};
const photoUrl = (id, v) => (v ? `/api/photo/${encodeURIComponent(id)}?v=${v}` : null);
async function readPhotos() { return (await store().get(PHOTOS_KEY, { type: 'json', consistency: 'strong' })) || {}; }
async function setPhotoIndex(id, v) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await store().getWithMetadata(PHOTOS_KEY, { type: 'json', consistency: 'strong' });
    const next = { ...(res?.data || {}) };
    if (v) next[id] = v; else delete next[id];
    const w = await store().setJSON(PHOTOS_KEY, next, res?.etag ? { onlyIfMatch: res.etag } : { onlyIfNew: true });
    if (w.modified) return;
  }
  throw new Error('Busy, please try again');
}
const displayName = (u) => (u?.name || (u?.userMetadata && u.userMetadata.full_name) || (u?.email || 'Member').split('@')[0]).toString().slice(0, 60);

async function readMember(id) {
  const res = await store().getWithMetadata('member/' + id, { type: 'json', consistency: 'strong' });
  return res ? { data: res.data || {}, etag: res.etag } : { data: {}, etag: null };
}
// Optimistic-concurrency update of one member's record
async function updateMember(id, fn) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data, etag } = await readMember(id);
    const next = { ...data, days: { ...(data.days || {}) }, missions: { ...(data.missions || {}) } };
    const result = fn(next);
    if (result === false) return { ok: false, data };
    const opts = etag ? { onlyIfMatch: etag } : { onlyIfNew: true };
    const w = await store().setJSON('member/' + id, next, opts);
    if (w.modified) return { ok: true, data: next };
  }
  throw new Error('Busy, please try again');
}
async function allUsers() {
  const out = [];
  for (let page = 1; page < 20; page++) {
    const batch = await admin.listUsers({ page, perPage: 100 });
    out.push(...batch);
    if (batch.length < 100) break;
  }
  return out;
}
// Keep each person's display name on their own record, so the leaderboard never needs admin access
async function touchProfile(user) {
  const name = displayName(user), email = user.email || '', staff = isStaff(user);
  const { data } = await readMember(user.id);
  if (data.name === name && data.email === email && !!data.staff === staff) return;
  await updateMember(user.id, rec => { rec.name = name; rec.email = email; rec.staff = staff; });
}
async function roster({ withInvites = false } = {}) {
  const st = store();
  const { blobs } = await st.list({ prefix: 'member/' });
  const recs = await Promise.all(blobs.map(b => st.get(b.key, { type: 'json', consistency: 'strong' }).then(r => ({ id: b.key.slice(7), rec: r || {} }))));
  const people = new Map();
  for (const { id, rec } of recs) if (!rec.staff) people.set(id, { id, name: rec.name || 'Member', email: rec.email || '', rec });
  if (withInvites) {
    try {
      for (const u of await allUsers()) {
        if (isStaff(u)) { people.delete(u.id); continue; }
        const p = people.get(u.id);
        if (p) { p.name = p.rec.nickname || displayName(u); p.email = u.email || p.email; }
        else people.set(u.id, { id: u.id, name: displayName(u), email: u.email || '', rec: {} });
      }
    } catch (e) { console.error('Identity admin list failed (showing registered members only):', e?.message); }
  }
  return [...people.values()];
}
async function getInfo() {
  return (await store().get('info', { type: 'json', consistency: 'strong' })) || { classes: {}, missions: {} };
}
function withDefault(c, key) {
  const out = { ...DEFAULT_CLASS, ...(DAY_DEFAULTS[key] || {}) };
  for (const k of Object.keys(out)) if (c && c[k]) out[k] = c[k];
  return out;
}
// ----- Survivor Chat: one feed blob, newest last, capped -----
const CHAT_KEY = 'chat/feed';
const CHAT_MAX = 300;          // messages kept
const CHAT_SHOWN = 120;        // messages sent to the app
const CHAT_LEN = 280;          // characters per post
const CHAT_GAP_MS = 4000;      // minimum time between one person's posts
const REACTS = ['🔥', '👏', '💃', '⭐', '❤️'];
const CHAT_KINDS = ['text', 'win', 'hype'];

async function updateChat(fn) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await store().getWithMetadata(CHAT_KEY, { type: 'json', consistency: 'strong' });
    const feed = { msgs: [...(res?.data?.msgs || [])] };
    const result = fn(feed);
    if (result === false) return { ok: false, feed };
    if (feed.msgs.length > CHAT_MAX) feed.msgs = feed.msgs.slice(-CHAT_MAX);
    const w = await store().setJSON(CHAT_KEY, feed, res?.etag ? { onlyIfMatch: res.etag } : { onlyIfNew: true });
    if (w.modified) return { ok: true, feed, result };
  }
  throw new Error('The chat is busy, please try again');
}
async function readChat() {
  return (await store().get(CHAT_KEY, { type: 'json', consistency: 'strong' })) || { msgs: [] };
}
function chatView(feed, uid, staff) {
  return feed.msgs.slice(-CHAT_SHOWN).reverse().map(m => ({
    id: m.id, name: m.name, staff: !!m.staff, kind: m.kind, text: m.text, at: m.at, photo: m.uid ? photoUrl(m.uid, PHOTOS[m.uid]) : null,
    mine: !!uid && m.uid === uid, canDelete: staff || (!!uid && m.uid === uid),
    reacts: REACTS.map(e => { const who = m.reacts?.[e] || []; return { e, n: who.length, me: who.includes(uid) }; }).filter(r => r.n),
  }));
}
// Automatic studio posts (wins). Never lets a chat hiccup break the action that triggered it.
async function postAuto(texts) {
  if (!texts.length) return;
  try {
    await updateChat(feed => { for (const text of texts) feed.msgs.push({ id: crypto.randomUUID(), uid: null, name: 'Summer Survivor', kind: 'auto', text, at: new Date().toISOString(), reacts: {} }); });
  } catch (e) { console.error('auto post failed', e?.message); }
}

// ----- Badges -----
// How someone joins in on the chat: shout-outs posted, and reactions given to other people's posts
function chatStats(feed, uid) {
  let hype = 0, cheers = 0;
  for (const m of feed.msgs) {
    if (m.uid === uid && m.kind === 'hype') hype++;
    if (m.uid !== uid) for (const who of Object.values(m.reacts || {})) if (who.includes(uid)) cheers++;
  }
  return { hype, cheers };
}
// Badges rare enough to announce in the chat (the rest unlock quietly, or a whole class would flood it at once)
const LOUD_BADGES = ['streak5', 'mission', 'bonus', 'hype', 'cheer', 'duo'];
// Records newly earned badges on rec (keeps them even if the chat later trims old posts); returns chat lines
function claimBadges(rec, chat) {
  const have = { ...(rec.badges || {}) }, lines = [];
  for (const id of earnedBadges(rec, chat)) {
    if (have[id]) continue;
    have[id] = new Date().toISOString();
    const b = BADGES.find(x => x.id === id);
    if (LOUD_BADGES.includes(id)) lines.push(`${rec.name || 'A Survivor'} unlocked ${b.icon} ${b.name}`);
  }
  rec.badges = have;
  return lines;
}
async function awardChatBadges(user) {
  try {
    const [feed, { data }] = await Promise.all([readChat(), readMember(user.id)]);
    const chat = chatStats(feed, user.id);
    if (!earnedBadges(data, chat).some(id => !data.badges?.[id])) return;
    let lines = [];
    await updateMember(user.id, rec => { lines = claimBadges(rec, chat); });
    await postAuto(lines);
  } catch (e) { console.error('badge award failed', e?.message); }
}

// ----- Dance buddies -----
async function pairUp(user, id, other) {
  const clear = (rec) => { rec.buddyIn = {}; delete rec.buddyOut; };
  await updateMember(user.id, rec => { clear(rec); rec.buddy = id; });
  await updateMember(id, rec => { clear(rec); rec.buddy = user.id; });
  await postAuto([`${displayName(user)} & ${other.name || 'a Survivor'} are now dance buddies 👯`]);
  return { ok: true };
}

// ----- Recaps: a member's week (or whole summer) in numbers -----
function recapFor(uid, people, weeks) {
  const conf = (rec, k) => rec?.days?.[k] === 'confirmed';
  const days = weeks.flatMap(w => w.days);
  const starsOf = (rec) => days.reduce((n, d) => n + (conf(rec, d.key) ? d.stars : 0), 0) + weeks.reduce((n, w) => n + (rec?.missions?.['w' + w.n] ? w.mission : 0), 0);
  const crew = people.filter(p => p.rec.registeredAt);
  const me = people.find(p => p.id === uid)?.rec || {};
  const mine = days.filter(d => conf(me, d.key));
  const perDay = {};
  for (const d of mine) { const k = d.label.slice(0, 3); perDay[k] = (perDay[k] || 0) + 1; }
  const fav = Object.entries(perDay).sort((a, b) => b[1] - a[1])[0];
  const scored = crew.map(p => ({ name: p.name, stars: starsOf(p.rec) })).sort((a, b) => b.stars - a.stars);
  const top = scored[0]?.stars || 0;
  return {
    nights: mine.length, nightsOf: days.length, stars: starsOf(me),
    missions: weeks.filter(w => me.missions?.['w' + w.n]).length, missionsOf: weeks.length,
    bonus: mine.filter(d => d.stars > 1).length,
    fav: fav ? { day: { Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday' }[fav[0]] || fav[0], n: fav[1] } : null,
    alongside: crew.filter(p => p.id !== uid && mine.some(d => conf(p.rec, d.key))).length,
    crewNights: crew.reduce((n, p) => n + days.filter(d => conf(p.rec, d.key)).length, 0),
    crewStars: scored.reduce((n, p) => n + p.stars, 0),
    top: top ? { stars: top, names: scored.filter(p => p.stars === top).slice(0, 3).map(p => p.name) } : null,
  };
}

// ----- Who's dancing tonight: RSVPs for the next class day -----
const rsvpKey = (dayKey) => 'rsvp/' + dayKey;
async function tonightFor(uid, today) {
  const d = nextClassDay(today);
  if (!d) return null;
  const r = (await store().get(rsvpKey(d.key), { type: 'json', consistency: 'strong' })) || { people: {} };
  const ids = Object.keys(r.people);
  const names = [...(r.people[uid] ? [r.people[uid]] : []), ...ids.filter(i => i !== uid).map(i => r.people[i])];
  return { key: d.key, date: d.date, label: d.label, stars: d.stars, note: d.note || '', count: ids.length, me: !!r.people[uid], going: names.slice(0, 24) };
}

function seasonFor(info, today, staff) {
  return WEEKS.map(w => {
    const open = staff || weekOpen(w, today);
    const missionOpen = staff || testMode() || today >= w.monday;
    return {
      n: w.n, range: w.range, monday: w.monday, missionStars: w.mission, open, sky: skyName(info, w),
      mission: missionOpen ? (info.missions?.['w' + w.n] || null) : null,
      missionOpen,
      days: w.days.map(d => ({ ...d, info: open ? withDefault(info.classes?.[d.key], d.key) : null, canClaim: open && (testMode() || claimWindowOpen(d.key, today)) })),
    };
  });
}

export default async (req) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api/, '');
  const user = await getUser();
  if (!user) return json({ error: 'Please log in' }, 401);
  // A name the member picked in Settings wins over their sign-up name everywhere (board, chat, RSVPs)
  try { const nick = (await readMember(user.id)).data.nickname; if (nick) user.name = nick; } catch (e) { /* keep the sign-up name */ }
  const staff = isStaff(user);
  const today = sydneyToday();

  try {
    if (path === '/me' || path === '/chat' || path.startsWith('/chat/')) { try { PHOTOS = await readPhotos(); } catch (e) { /* chat still works without photos */ } }

    // ----- Profile photos: signed-in members only -----
    if (req.method === 'GET' && path.startsWith('/photo/')) {
      const id = decodeURIComponent(path.slice(7));
      const res = id ? await store().getWithMetadata('photo/' + id, { type: 'arrayBuffer' }) : null;
      if (!res?.data) return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
      return new Response(res.data, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' } });
    }
    if (req.method === 'POST' && path === '/profile/photo') {
      const body = await req.json().catch(() => ({}));
      if (body.remove === true) {
        await store().delete('photo/' + user.id);
        await updateMember(user.id, rec => { delete rec.photo; });
        await setPhotoIndex(user.id, null);
        return json({ ok: true, photo: null });
      }
      const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(typeof body.image === 'string' ? body.image : '');
      if (!m) return json({ error: 'That photo didn’t come through. Try another one.' }, 400);
      const buf = Buffer.from(m[1], 'base64');
      if (buf.length > PHOTO_MAX) return json({ error: 'That photo is too big. Try another one.' }, 400);
      if (buf[0] !== 0xFF || buf[1] !== 0xD8 || buf[2] !== 0xFF) return json({ error: 'That photo didn’t come through. Try another one.' }, 400);
      const v = Date.now();
      await store().set('photo/' + user.id, buf);
      await updateMember(user.id, rec => { rec.photo = v; });
      await setPhotoIndex(user.id, v);
      return json({ ok: true, photo: photoUrl(user.id, v) });
    }

    if (req.method === 'GET' && path === '/me') {
      await touchProfile(user);
      const [info, people, meRec, feed, tonight] = await Promise.all([getInfo(), roster(), readMember(user.id), readChat(), tonightFor(user.id, today)]);
      const recs = new Map(people.map(p => [p.id, p.rec])), names = new Map(people.map(p => [p.id, p.name]));
      const extraFor = (id) => { const r = recs.get(id) || {}; return { ...chatStats(feed, id), buddyNights: buddiesOn(info) ? buddyNights(r, r.buddy ? recs.get(r.buddy) : null).length : 0 }; };
      let mine = meRec.data || {};
      // Catch up on any badge earned since last time (e.g. through a buddy's check-in), and announce the rare ones
      if (mine.registeredAt && earnedBadges(mine, extraFor(user.id)).some(id => !mine.badges?.[id])) {
        let lines = [];
        const r = await updateMember(user.id, rec => { lines = claimBadges(rec, extraFor(user.id)); });
        mine = r.data; recs.set(user.id, mine); await postAuto(lines);
      }
      const board = rank(people.filter(p => p.rec.registeredAt).map(p => ({ id: p.id, name: p.name, ...score(p.rec) })))
        .map(p => ({ id: p.id, rank: p.rank, name: p.name, stars: p.stars, classes: p.classes, survivor: p.stars >= SURVIVOR_TARGET, me: p.id === user.id,
          photo: photoUrl(p.id, recs.get(p.id)?.photo), dance: recs.get(p.id)?.dance || null,
          badges: earnedBadges(recs.get(p.id), extraFor(p.id)).length, streak: currentStreak(recs.get(p.id), today), hasBuddy: !!recs.get(p.id)?.buddy, solo: !!recs.get(p.id)?.solo }));
      const myBuddy = buddiesOn(info) && mine.buddy && recs.get(mine.buddy) ? mine.buddy : null;
      const doneWeeks = WEEKS.filter(w => w.days[2].date < today);
      const recapWeek = doneWeeks.at(-1) || (testMode() ? WEEKS[0] : null);
      const meOnBoard = board.find(p => p.me);
      return json({
        user: { id: user.id, name: displayName(user), staff, photo: photoUrl(user.id, mine.photo), dance: mine.dance || null },
        dances: DANCES,
        today, testMode: testMode(), target: SURVIVOR_TARGET,
        season: seasonFor(info, today, staff),
        mine: { days: mine.days || {}, missions: mine.missions || {}, size: mine.size || null, plan: mine.plan || null, registered: !!mine.registeredAt, resign2027: mine.resign2027 || null, ...score(mine),
          badges: earnedBadges(mine, extraFor(user.id)), streak: { current: currentStreak(mine, today), best: bestStreak(mine) } },
        buddy: myBuddy ? { id: myBuddy, name: names.get(myBuddy), nights: buddyNights(mine, recs.get(myBuddy)) } : null,
        buddies: buddiesOn(info),
        announce: info.announce || '',
        buddyOut: buddiesOn(info) && mine.buddyOut && !myBuddy && recs.has(mine.buddyOut) && !recs.get(mine.buddyOut).buddy ? { id: mine.buddyOut, name: names.get(mine.buddyOut) || 'them' } : null,
        solo: !!mine.solo,
        buddyIn: myBuddy || !buddiesOn(info) || !mine.solo ? [] : Object.entries(mine.buddyIn || {}).filter(([id]) => recs.has(id) && !recs.get(id).buddy).map(([id, name]) => ({ id, name: names.get(id) || name })),
        sizes: SIZES, plans: PLANS, memberPlans: MEMBER_PLANS, regOpen: regOpen(today), regDeadline: REG_DEADLINE,
        board, badgeList: mine.solo || mine.badges?.duo ? badgeList(info) : BADGES.filter(b => b.id !== 'duo'), tonight,
        crew: { stars: board.reduce((n, p) => n + p.stars, 0), classes: board.reduce((n, p) => n + p.classes, 0), members: board.length },
        recaps: mine.registeredAt ? {
          week: recapWeek && today <= LAST_DAY ? { n: recapWeek.n, sky: skyName(info, recapWeek), ...recapFor(user.id, people, [recapWeek]) } : null,
          final: today >= LAST_DAY || testMode() ? { ...recapFor(user.id, people, WEEKS), rank: meOnBoard?.rank || null, members: board.length, bestStreak: bestStreak(mine), badges: earnedBadges(mine, extraFor(user.id)), buddy: myBuddy ? { name: names.get(myBuddy), nights: buddyNights(mine, recs.get(myBuddy)).length } : null } : null,
        } : null,
      });
    }

    // ----- Dance buddies: ask, accept, decline, cancel, end -----
    if (req.method === 'POST' && path === '/buddy') {
      if (!buddiesOn(await getInfo())) return json({ error: 'Dance buddies aren’t switched on.' }, 404);
      const { action, id } = await req.json();
      const me = (await readMember(user.id)).data;
      if (!me.registeredAt) return json({ error: 'Confirm your registration first.' }, 403);
      const other = typeof id === 'string' && id && id !== user.id ? (await readMember(id)).data : null;
      // Buddies are for solo dancers, and staff decide who is solo (staff page, Members list)
      if ((action === 'ask' || action === 'accept') && !me.solo) return json({ error: 'Dance buddies are for solo dancers. Ask the studio if you’re dancing solo this summer.' }, 400);
      if (action === 'ask') {
        if (!other?.registeredAt || !other.solo) return json({ error: 'That Survivor isn’t available.' }, 400);
        if (me.buddy) return json({ error: 'You already have a dance buddy.' }, 400);
        if (other.buddy) return json({ error: (other.name || 'They') + ' already has a dance buddy.' }, 400);
        // They already asked you? Then it's a match.
        if (me.buddyIn?.[id]) return json(await pairUp(user, id, other));
        const prev = me.buddyOut;
        await updateMember(user.id, rec => { rec.buddyOut = id; });
        await updateMember(id, rec => { rec.buddyIn = { ...(rec.buddyIn || {}), [user.id]: displayName(user) }; });
        if (prev && prev !== id) await updateMember(prev, rec => { if (rec.buddyIn) { rec.buddyIn = { ...rec.buddyIn }; delete rec.buddyIn[user.id]; } });
        return json({ ok: true });
      }
      if (action === 'accept') {
        if (!me.buddyIn?.[id] || !other?.registeredAt) return json({ error: 'That request has gone.' }, 400);
        if (me.buddy || other.buddy) return json({ error: 'One of you already has a dance buddy.' }, 400);
        return json(await pairUp(user, id, other));
      }
      if (action === 'decline' || action === 'cancel') {
        const [asker, asked] = action === 'decline' ? [id, user.id] : [user.id, me.buddyOut];
        if (!asked || !asker) return json({ ok: true });
        await updateMember(asked, rec => { if (rec.buddyIn) { rec.buddyIn = { ...rec.buddyIn }; delete rec.buddyIn[asker]; } });
        await updateMember(asker, rec => { if (rec.buddyOut === asked) delete rec.buddyOut; });
        return json({ ok: true });
      }
      if (action === 'end') {
        const b = me.buddy;
        await updateMember(user.id, rec => { delete rec.buddy; });
        if (b) await updateMember(b, rec => { if (rec.buddy === user.id) delete rec.buddy; });
        return json({ ok: true });
      }
      return json({ error: 'Unknown action' }, 400);
    }

    // ----- Settings: change your name on the leaderboard and chat, and your favourite dance style -----
    if (req.method === 'POST' && path === '/profile') {
      const body = await req.json().catch(() => ({}));
      const name = (typeof body.name === 'string' ? body.name : '').replace(/\s+/g, ' ').trim();
      if (name.length < 2) return json({ error: 'Your name needs at least 2 letters.' }, 400);
      if (name.length > 40) return json({ error: 'Keep your name under 40 characters.' }, 400);
      if (/summer\s*survivor/i.test(name)) return json({ error: 'That name is taken by the app. Pick another.' }, 400);
      const dance = body.dance === undefined ? undefined : (body.dance || null);
      if (dance && !DANCES.includes(dance)) return json({ error: 'Pick a dance style from the list.' }, 400);
      await updateMember(user.id, rec => { rec.nickname = name; rec.name = name; if (dance !== undefined) { if (dance) rec.dance = dance; else delete rec.dance; } });
      return json({ ok: true, name, dance: dance ?? null });
    }

    if (req.method === 'POST' && path === '/rsvp') {
      const { going } = await req.json();
      if (!(await readMember(user.id)).data.registeredAt) return json({ error: 'Confirm your registration first.' }, 403);
      const d = nextClassDay(today);
      if (!d) return json({ error: 'The challenge is over. See you next summer!' }, 400);
      let saved = false;
      for (let attempt = 0; attempt < 6 && !saved; attempt++) {
        const res = await store().getWithMetadata(rsvpKey(d.key), { type: 'json', consistency: 'strong' });
        const people = { ...(res?.data?.people || {}) };
        if (going) people[user.id] = displayName(user); else delete people[user.id];
        saved = (await store().setJSON(rsvpKey(d.key), { people }, res?.etag ? { onlyIfMatch: res.etag } : { onlyIfNew: true })).modified;
      }
      if (!saved) return json({ error: 'Busy, please try again' }, 503);
      return json({ ok: true, tonight: await tonightFor(user.id, today) });
    }

    if (req.method === 'POST' && path === '/claim') {
      const { day, action } = await req.json();
      if (!DAY[day]) return json({ error: 'Unknown class day' }, 400);
      if (action === 'claim') {
        const wk = WEEKS.find(w => w.days.some(d => d.key === day));
        if (!weekOpen(wk, today)) return json({ error: 'This week isn’t unlocked yet.' }, 400);
        if (!(await readMember(user.id)).data.registeredAt) return json({ error: 'Confirm your registration first.' }, 400);
        if (!testMode() && !claimWindowOpen(day, today)) return json({ error: 'You can tick a class on the day or the day after.' }, 400);
        const r = await updateMember(user.id, rec => { if (rec.days[day]) return false; rec.days[day] = 'pending'; });
        return json({ ok: true, days: r.data.days });
      }
      if (action === 'undo') {
        const r = await updateMember(user.id, rec => { if (rec.days[day] !== 'pending') return false; delete rec.days[day]; });
        if (!r.ok) return json({ error: 'Only pending ticks can be undone.' }, 400);
        return json({ ok: true, days: r.data.days });
      }
      return json({ error: 'Unknown action' }, 400);
    }

    if (req.method === 'POST' && path === '/register') {
      const { size, plan, resign } = await req.json();
      if (!SIZES.includes(size)) return json({ error: 'Pick your singlet size.' }, 400);
      if (!PLAN_IDS.includes(plan)) return json({ error: 'Pick your 2027 membership.' }, 400);
      if (!regOpen(today)) return json({ error: 'Registration closed on Sunday 20 December.' }, 400);
      const needsResign = true;
      if (resign !== true) return json({ error: 'Tick the box to sign up for 2027 and lock in your price.' }, 400);
      const now = new Date().toISOString();
      const r = await updateMember(user.id, rec => { if (rec.registeredAt) return false; rec.size = size; rec.plan = plan; rec.registeredAt = now; if (needsResign) rec.resign2027 = now; });
      if (!r.ok) return json({ error: 'You’re already registered. Talk to the studio if something needs changing.' }, 409);
      await postAuto([displayName(user) + ' just joined the Summer Survivors 💃']);
      return json({ ok: true, size, plan, registered: true, resign2027: r.data.resign2027 || null });
    }

    // ----- Survivor Chat (registered members and staff) -----
    if (path === '/chat' || path.startsWith('/chat/')) {
      const canPost = staff || !!(await readMember(user.id)).data.registeredAt;
      if (req.method === 'GET' && path === '/chat') {
        return json({ msgs: chatView(await readChat(), user.id, staff), reacts: REACTS, canPost, maxLen: CHAT_LEN });
      }
      if (!canPost) return json({ error: 'Confirm your registration to join the chat.' }, 403);
      const body = await req.json().catch(() => ({}));

      if (req.method === 'POST' && path === '/chat') {
        const text = (typeof body.text === 'string' ? body.text : '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
        if (!text) return json({ error: 'Write something first.' }, 400);
        if (text.length > CHAT_LEN) return json({ error: 'Keep it under ' + CHAT_LEN + ' characters.' }, 400);
        const kind = CHAT_KINDS.includes(body.kind) ? body.kind : 'text';
        const now = Date.now();
        const r = await updateChat(feed => {
          const last = feed.msgs.findLast(m => m.uid === user.id);
          if (last && now - Date.parse(last.at) < CHAT_GAP_MS) return false;
          feed.msgs.push({ id: crypto.randomUUID(), uid: user.id, name: displayName(user), staff, kind, text, at: new Date(now).toISOString(), reacts: {} });
        });
        if (!r.ok) return json({ error: 'Slow down a little, then post again.' }, 429);
        if (kind === 'hype' && !staff) { await awardChatBadges(user); return json({ ok: true, msgs: chatView(await readChat(), user.id, staff) }); }
        return json({ ok: true, msgs: chatView(r.feed, user.id, staff) });
      }
      if (req.method === 'POST' && path === '/chat/react') {
        if (!REACTS.includes(body.emoji)) return json({ error: 'Unknown reaction' }, 400);
        const r = await updateChat(feed => {
          const m = feed.msgs.find(x => x.id === body.id); if (!m) return false;
          m.reacts = { ...(m.reacts || {}) };
          const who = m.reacts[body.emoji] || [];
          m.reacts[body.emoji] = who.includes(user.id) ? who.filter(x => x !== user.id) : [...who, user.id];
          if (!m.reacts[body.emoji].length) delete m.reacts[body.emoji];
        });
        if (!r.ok) return json({ error: 'That post has gone.', msgs: chatView(r.feed, user.id, staff) }, 404);
        if (!staff && chatStats(r.feed, user.id).cheers >= 10) { await awardChatBadges(user); return json({ ok: true, msgs: chatView(await readChat(), user.id, staff) }); }
        return json({ ok: true, msgs: chatView(r.feed, user.id, staff) });
      }
      if (req.method === 'POST' && path === '/chat/delete') {
        const r = await updateChat(feed => {
          const i = feed.msgs.findIndex(x => x.id === body.id); if (i < 0) return false;
          if (!staff && feed.msgs[i].uid !== user.id) return false;
          feed.msgs.splice(i, 1);
        });
        if (!r.ok) return json({ error: 'You can only delete your own posts.' }, 403);
        return json({ ok: true, msgs: chatView(r.feed, user.id, staff) });
      }
      return json({ error: 'Not found' }, 404);
    }

    // ----- staff only -----
    if (path.startsWith('/admin')) {
      if (!staff) return json({ error: 'Staff only' }, 403);

      if (req.method === 'GET' && path === '/admin/roster') {
        const [info, people, tonight] = await Promise.all([getInfo(), roster({ withInvites: true }), tonightFor(null, today)]);
        const filled = { classes: Object.fromEntries(Object.keys(DAY).map(k => [k, withDefault(info.classes?.[k], k)])), missions: info.missions || {},
          sky: Object.fromEntries(WEEKS.map(w => ['w' + w.n, skyName(info, w)])), buddies: info.buddies === true, buddiesEnv: buddiesEnv(), announce: info.announce || '' };
        return json({ today, tonight, season: seasonFor(info, today, true), info: filled, plans: PLANS, members: people.map(p => ({ id: p.id, name: p.name, email: p.email, size: p.rec.size || null, plan: p.rec.plan || null, registered: !!p.rec.registeredAt, resign2027: p.rec.resign2027 || null, solo: !!p.rec.solo, buddy: p.rec.buddy ? (people.find(x => x.id === p.rec.buddy)?.name || 'Yes') : null, days: p.rec.days || {}, missions: p.rec.missions || {}, ...score(p.rec) })) });
      }
      if (req.method === 'POST' && path === '/admin/set') {
        const { userId, key, value } = await req.json();
        if (typeof userId !== 'string' || !userId) return json({ error: 'Missing member' }, 400);
        // Wins worth announcing in the chat, once each per member (flags kept in rec.announced)
        let news = [];
        const announce = (rec, before) => {
          news = [];
          const name = rec.name || 'A Survivor', after = score(rec).stars;
          rec.announced = { ...(rec.announced || {}) };
          if (MISSION[key] && value && !rec.announced[key]) { rec.announced[key] = true; news.push(`${name} completed the Week ${MISSION[key].week} mission (+${MISSION[key].stars} ⭐)`); }
          if (before < SURVIVOR_TARGET && after >= SURVIVOR_TARGET && !rec.announced.survivor) { rec.announced.survivor = true; news.push(`${name} just hit ${SURVIVOR_TARGET} stars. Summer Survivor! 🏆`); }
          news.push(...claimBadges(rec, {}));
        };
        if (DAY[key]) {
          if (![null, 'confirmed', 'rejected', 'pending'].includes(value)) return json({ error: 'Bad value' }, 400);
          const r = await updateMember(userId, rec => { const before = score(rec).stars; if (value === null) delete rec.days[key]; else rec.days[key] = value; announce(rec, before); });
          await postAuto(news);
          return json({ ok: true, days: r.data.days, missions: r.data.missions });
        }
        if (MISSION[key]) {
          const r = await updateMember(userId, rec => { const before = score(rec).stars; if (value) rec.missions[key] = true; else delete rec.missions[key]; announce(rec, before); });
          await postAuto(news);
          return json({ ok: true, days: r.data.days, missions: r.data.missions });
        }
        return json({ error: 'Unknown day or mission' }, 400);
      }
      if (req.method === 'POST' && path === '/admin/size') {
        const { userId, size, plan } = await req.json();
        if (typeof userId !== 'string' || !userId) return json({ error: 'Missing member' }, 400);
        if (size !== undefined && size !== null && !SIZES.includes(size)) return json({ error: 'Bad size' }, 400);
        if (plan !== undefined && plan !== null && !PLAN_IDS.includes(plan)) return json({ error: 'Bad plan' }, 400);
        const r = await updateMember(userId, rec => { if (size !== undefined) rec.size = size; if (plan !== undefined) rec.plan = plan; });
        return json({ ok: true, size: r.data.size, plan: r.data.plan });
      }
      // Staff mark who is dancing solo; only solo dancers see dance buddies
      if (req.method === 'POST' && path === '/admin/solo') {
        const { userId, solo } = await req.json();
        if (typeof userId !== 'string' || !userId) return json({ error: 'Missing member' }, 400);
        if (solo === true) { await updateMember(userId, rec => { rec.solo = true; }); return json({ ok: true, solo: true }); }
        // Unticking: tidy away any pairing or requests so nobody is left waiting on them
        const me = (await readMember(userId)).data;
        await updateMember(userId, rec => { delete rec.solo; delete rec.buddy; delete rec.buddyOut; rec.buddyIn = {}; });
        if (me.buddy) await updateMember(me.buddy, rec => { if (rec.buddy === userId) delete rec.buddy; });
        if (me.buddyOut) await updateMember(me.buddyOut, rec => { if (rec.buddyIn?.[userId]) { rec.buddyIn = { ...rec.buddyIn }; delete rec.buddyIn[userId]; } });
        for (const asker of Object.keys(me.buddyIn || {})) await updateMember(asker, rec => { if (rec.buddyOut === userId) delete rec.buddyOut; });
        return json({ ok: true, solo: false });
      }
      if (req.method === 'POST' && path === '/admin/info') {
        const body = await req.json();
        const clean = (v, n = 120) => (typeof v === 'string' ? v.slice(0, n) : '');
        const info = { classes: {}, missions: {}, sky: {}, buddies: body.buddies === true, announce: clean(body.announce, 200).trim() };
        for (const w of WEEKS) { const s = clean(body.sky?.['w' + w.n], 40).trim(); if (s && s !== w.sky) info.sky['w' + w.n] = s; }
        for (const k of Object.keys(DAY)) { const c = body.classes?.[k] || {}; info.classes[k] = { name: clean(c.name), time: clean(c.time, 40), instructor: clean(c.instructor, 60), about: clean(c.about, 400) }; }
        for (const k of Object.keys(MISSION)) { const m = body.missions?.[k] || {}; info.missions[k] = { title: clean(m.title), about: clean(m.about, 400) }; }
        await store().setJSON('info', info);
        return json({ ok: true, info: { ...info, sky: Object.fromEntries(WEEKS.map(w => ['w' + w.n, skyName(info, w)])), buddiesEnv: buddiesEnv() } });
      }
    }
    return json({ error: 'Not found' }, 404);
  } catch (e) {
    console.error('api error', path, e?.stack || e);
    return json({ error: e?.message || 'Something went wrong' }, 500);
  }
};

export const config = { path: '/api/*' };
