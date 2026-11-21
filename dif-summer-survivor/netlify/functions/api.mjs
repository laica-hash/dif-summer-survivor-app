import { getUser, admin } from '@netlify/identity';
import { getStore } from '@netlify/blobs';
import { WEEKS, DAY, MISSION, EVENTS, SURVIVOR_TARGET, sydneyToday, claimWindowOpen, score, rank } from '../../shared/season.js';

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
const weekOpen = (w, today) => testMode() || w.n === 1 || today >= w.monday;
const store = () => getStore({ name: 'summer-survivor', consistency: 'strong' });
const json = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
const isStaff = (u) => Array.isArray(u?.roles) && u.roles.includes(STAFF_ROLE);
const testMode = () => process.env.SURVIVOR_TEST_MODE === 'true';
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
        if (p) { p.name = displayName(u); p.email = u.email || p.email; }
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
function seasonFor(info, today, staff) {
  return WEEKS.map(w => {
    const open = staff || weekOpen(w, today);
    const missionOpen = staff || testMode() || today >= w.monday;
    return {
      n: w.n, range: w.range, monday: w.monday, missionStars: w.mission, open,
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
  const staff = isStaff(user);
  const today = sydneyToday();

  try {
    if (req.method === 'GET' && path === '/me') {
      await touchProfile(user);
      const [info, people] = await Promise.all([getInfo(), roster()]);
      const board = rank(people.filter(p => p.rec.registeredAt).map(p => ({ id: p.id, name: p.name, ...score(p.rec) })))
        .map(p => ({ rank: p.rank, name: p.name, stars: p.stars, classes: p.classes, survivor: p.stars >= SURVIVOR_TARGET, me: p.id === user.id }));
      const mine = people.find(p => p.id === user.id)?.rec || {};
      return json({
        user: { id: user.id, name: displayName(user), staff },
        today, testMode: testMode(), target: SURVIVOR_TARGET,
        season: seasonFor(info, today, staff),
        mine: { days: mine.days || {}, missions: mine.missions || {}, size: mine.size || null, plan: mine.plan || null, registered: !!mine.registeredAt, resign2027: mine.resign2027 || null, ...score(mine) },
        sizes: SIZES, plans: PLANS, memberPlans: MEMBER_PLANS, regOpen: regOpen(today), regDeadline: REG_DEADLINE,
        board,
      });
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
      return json({ ok: true, size, plan, registered: true, resign2027: r.data.resign2027 || null });
    }

    // ----- staff only -----
    if (path.startsWith('/admin')) {
      if (!staff) return json({ error: 'Staff only' }, 403);

      if (req.method === 'GET' && path === '/admin/roster') {
        const [info, people] = await Promise.all([getInfo(), roster({ withInvites: true })]);
        const filled = { classes: Object.fromEntries(Object.keys(DAY).map(k => [k, withDefault(info.classes?.[k], k)])), missions: info.missions || {} };
        return json({ today, season: seasonFor(info, today, true), info: filled, plans: PLANS, members: people.map(p => ({ id: p.id, name: p.name, email: p.email, size: p.rec.size || null, plan: p.rec.plan || null, registered: !!p.rec.registeredAt, resign2027: p.rec.resign2027 || null, days: p.rec.days || {}, missions: p.rec.missions || {}, ...score(p.rec) })) });
      }
      if (req.method === 'POST' && path === '/admin/set') {
        const { userId, key, value } = await req.json();
        if (typeof userId !== 'string' || !userId) return json({ error: 'Missing member' }, 400);
        if (DAY[key]) {
          if (![null, 'confirmed', 'rejected', 'pending'].includes(value)) return json({ error: 'Bad value' }, 400);
          const r = await updateMember(userId, rec => { if (value === null) delete rec.days[key]; else rec.days[key] = value; });
          return json({ ok: true, days: r.data.days, missions: r.data.missions });
        }
        if (MISSION[key]) {
          const r = await updateMember(userId, rec => { if (value) rec.missions[key] = true; else delete rec.missions[key]; });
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
      if (req.method === 'POST' && path === '/admin/info') {
        const body = await req.json();
        const clean = (v, n = 120) => (typeof v === 'string' ? v.slice(0, n) : '');
        const info = { classes: {}, missions: {} };
        for (const k of Object.keys(DAY)) { const c = body.classes?.[k] || {}; info.classes[k] = { name: clean(c.name), time: clean(c.time, 40), instructor: clean(c.instructor, 60), about: clean(c.about, 400) }; }
        for (const k of Object.keys(MISSION)) { const m = body.missions?.[k] || {}; info.missions[k] = { title: clean(m.title), about: clean(m.about, 400) }; }
        await store().setJSON('info', info);
        return json({ ok: true, info });
      }
    }
    return json({ error: 'Not found' }, 404);
  } catch (e) {
    console.error('api error', path, e?.stack || e);
    return json({ error: e?.message || 'Something went wrong' }, 500);
  }
};

export const config = { path: '/api/*' };
