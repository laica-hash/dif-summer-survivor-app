import { getUser, admin, getIdentityConfig } from '@netlify/identity';
import { getStore } from '@netlify/blobs';
import { WEEKS, DAY, MISSION, EVENTS, SURVIVOR_TARGET, BADGES, LAST_DAY, sydneyToday, claimWindowOpen, score, rank, earnedBadges, currentStreak, bestStreak, nextClassDay, buddyNights } from '../../shared/season.js';

const STAFF_ROLE = 'staff';
const SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'];
const PLANS = [
  { id: 'exclusive', label: 'Exclusive', name: 'Exclusive – Summer Survivor', price: '$160/wk' },
  { id: 'essential', label: 'Essential', name: 'Essential – Summer Survivor', price: '$135/wk' },
  { id: 'momentum', label: 'Momentum', name: 'Momentum – Summer Survivor', price: '$45/wk' },
];
const PLAN_IDS = PLANS.map(p => p.id);
const MEMBER_PLANS = ['exclusive', 'essential', 'momentum'];
const REG_DEADLINE = '2026-12-20';   // registration + 2027 price lock close at the end of Sun 20 Dec (Sydney)
const regOpen = (today) => testMode() || today <= REG_DEADLINE;
// Grace period: people who signed up (form) or were invited by Sun 20 Dec can still confirm registration until Wed 23 Dec,
// so a late-night sign-up or a slow invite email doesn't lock anyone out. New sign-ups still close on the 20th.
const REG_GRACE = '2026-12-23';
const DEFAULT_CLASS = { name: 'Summer Survivor class', time: '7:30–8:30pm', instructor: 'Nicola', about: '' };
// Class names, descriptions and missions are entered on the staff page and kept in private storage only.
// They are NOT written here, because this code is public on GitHub and missions are secret until their week unlocks.
const DAY_DEFAULTS = { d1: { instructor: 'Nicola & Ivy' }, d2: { instructor: 'Nicola & Ivy' }, d3: { instructor: 'Nicola & Ivy' } };
const MISSION_DEFAULTS = {};
const missionOf = (info, k) => { const m = info?.missions?.[k]; return m && (m.title || m.about) ? m : (MISSION_DEFAULTS[k] || null); };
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
// ----- Supabase copy -----
// Every change is also written to the "summer_survivor" schema in Supabase (DIF pipeline dashboard project),
// so the data can be viewed, exported and reported on. The app keeps working if Supabase is down or not set up.
// Netlify env var: SUPABASE_SERVICE_KEY (the secret / service_role key, marked as secret).
const SB_SCHEMA = 'summer_survivor';
// The project address isn't secret (only the key is), so it lives here; SUPABASE_URL in Netlify overrides it
const SB_PROJECT_URL = 'https://nnppqvklimxbimlnfipl.supabase.co';   // DIF pipeline dashboard
const sbUrl = () => (process.env.SUPABASE_URL || SB_PROJECT_URL).trim().replace(/\/+$/, '');
const sbKey = () => (process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const sbOn = () => !!(sbUrl() && sbKey());
const iso = (v) => (v ? new Date(v).toISOString() : null);
async function sb(method, table, { body, query = '', prefer = 'return=minimal' } = {}) {
  if (!sbOn()) return;
  const key = sbKey();
  const headers = { apikey: key, 'content-type': 'application/json', 'accept-profile': SB_SCHEMA, 'content-profile': SB_SCHEMA, prefer };
  if (!key.startsWith('sb_')) headers.authorization = 'Bearer ' + key;   // legacy JWT keys also need this header
  const res = await fetch(`${sbUrl()}/rest/v1/${table}${query}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`Supabase ${table} ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
}
const upsert = (table, rows, onConflict) => (rows.length ? sb('POST', table, { body: rows, query: `?on_conflict=${onConflict}`, prefer: 'resolution=merge-duplicates,return=minimal' }) : null);
const sbSafe = (p) => Promise.resolve(p).catch(e => { console.error('Supabase copy failed:', e?.message); });
function userRow(id, rec, extra = {}) {
  const s = score(rec);
  return {
    id, email: rec.email || null, name: rec.nickname || rec.name || null, role: rec.staff ? 'staff' : 'member',
    status: rec.registeredAt ? 'registered' : rec.name ? 'logged_in' : 'invited',
    registered_at: iso(rec.registeredAt), plan: rec.plan || null, singlet_size: rec.size || null, signed_up_2027_at: iso(rec.resign2027),
    solo: !!rec.solo, buddy_id: rec.buddy || null, favourite_dance: rec.dance || null,
    nickname: rec.nickname || null, has_photo: !!rec.photo, badges: Object.keys(rec.badges || {}),
    buddy_requests_in: Object.keys(rec.buddyIn || {}), buddy_request_out: rec.buddyOut || null,
    membership_set_up_at: iso(rec.membershipDone),
    stars: s.stars, stars_pending: s.pending, classes_attended: s.classes, updated_at: new Date().toISOString(), ...extra,
  };
}
async function syncMember(id, rec) {
  if (!sbOn()) return;
  await upsert('users', [userRow(id, rec)], 'id');
  const enc = encodeURIComponent(id), now = new Date().toISOString();
  const days = Object.entries(rec.days || {}).filter(([k, v]) => DAY[k] && v)
    .map(([k, v]) => ({ user_id: id, day_key: k, class_date: DAY[k].date, week: DAY[k].week, stars: DAY[k].stars, status: v, updated_at: now }));
  const miss = Object.entries(rec.missions || {}).filter(([k, v]) => MISSION[k] && v)
    .map(([k]) => ({ user_id: id, mission_key: k, week: MISSION[k].week, stars: MISSION[k].stars }));
  // Replace this person's rows so removed ticks disappear too
  await sb('DELETE', 'attendance', { query: `?user_id=eq.${enc}` });
  await upsert('attendance', days, 'user_id,day_key');
  await sb('DELETE', 'missions', { query: `?user_id=eq.${enc}` });
  await upsert('missions', miss, 'user_id,mission_key');
}
const signupRow = (j) => ({ email: j.email, name: j.name || null, phone: j.phone || null, says_member: j.member || null, status: j.status || null,
  progress: j.stage || (j.status === 'pending' ? 'signed' : j.status === 'declined' ? 'declined' : 'invited'), signed_up_at: iso(j.at),
  decided_by: j.by || null, decided_at: iso(j.decidedAt), invite_result: j.result || null, user_id: j.userId || null, updated_at: new Date().toISOString() });
const syncSignup = (j) => (sbOn() ? upsert('signups', [signupRow(j)], 'email') : null);
const chatRow = (m) => ({ id: m.id, user_id: m.uid || null, name: m.name || null, is_staff: !!m.staff, kind: m.kind || 'text', text: m.text || '',
  reactions: m.reacts || {}, reaction_count: Object.values(m.reacts || {}).reduce((n, w) => n + w.length, 0), posted_at: iso(m.at), deleted_at: null, updated_at: new Date().toISOString() });
async function syncChat(changed = [], removed = []) {
  if (!sbOn()) return;
  await upsert('chat_messages', changed.map(chatRow), 'id');
  if (removed.length) await sb('PATCH', 'chat_messages', { query: `?id=in.(${removed.map(encodeURIComponent).join(',')})`, body: { deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() } });
}
const syncRsvp = (day, uid, name, going) => (sbOn() ? upsert('rsvps', [{ day_key: day.key, user_id: uid, name: name || null, class_date: day.date, going: !!going, updated_at: new Date().toISOString() }], 'day_key,user_id') : null);
// Login details from Netlify Identity (invited, accepted, last sign-in)
const identityRow = (u) => ({ id: u.id, email: u.email || null, role: isStaff(u) ? 'staff' : 'member', account_created_at: iso(u.createdAt), invited_at: iso(u.invitedAt),
  first_login_at: iso(u.confirmedAt), last_login_at: iso(u.lastSignInAt), updated_at: new Date().toISOString() });
const syncSettings = (info) => (sbOn() ? upsert('settings', [{ key: 'info', value: info, updated_at: new Date().toISOString() }], 'key') : null);
// Staff "Copy everything to Supabase" button: fills Supabase with all existing data
async function syncAll() {
  if (!sbOn()) throw new Error('Supabase isn’t connected yet. Add SUPABASE_SERVICE_KEY in Netlify (marked as secret), then redeploy.');
  const [people, joins, info] = await Promise.all([roster({ withInvites: true }), listJoins(), getInfo()]);
  let users = 0;
  for (const p of people) {
    if (p.rec && Object.keys(p.rec).length) await syncMember(p.id, { ...p.rec, email: p.rec.email || p.email, name: p.rec.name || p.name });
    else await upsert('users', [userRow(p.id, { email: p.email }, { name: p.name || null, status: 'invited' })], 'id');
    users++;
  }
  // Staff records aren't in the roster; copy them too so the users table is complete
  const st = store(), { blobs } = await st.list({ prefix: 'member/' });
  for (const b of blobs) { const rec = await st.get(b.key, { type: 'json', consistency: 'strong' }); if (rec?.staff) { await syncMember(b.key.slice(7), rec); users++; } }
  const withStage = withProgress(joins, people);
  await upsert('signups', withStage.map(signupRow), 'email');
  await syncSettings(info);
  // Login details for everyone with a login (invited, accepted, last sign-in), staff included
  const logins = await allUsers().catch(() => []);
  await upsert('users', logins.map(identityRow), 'id');
  // Full chat history (as far as the app keeps it) and every RSVP
  const chat = (await readChat()).msgs || [];
  for (let i = 0; i < chat.length; i += 100) await syncChat(chat.slice(i, i + 100), []);
  let rsvps = 0;
  const { blobs: rb } = await st.list({ prefix: 'rsvp/' });
  for (const b of rb) {
    const k = b.key.slice(5), day = DAY[k]; if (!day) continue;
    const data = await st.get(b.key, { type: 'json', consistency: 'strong' });
    const rows = Object.entries(data?.people || {}).map(([uid, name]) => ({ day_key: k, user_id: uid, name: name || null, class_date: day.date, going: true, updated_at: new Date().toISOString() }));
    await upsert('rsvps', rows, 'day_key,user_id'); rsvps += rows.length;
  }
  return { users, signups: withStage.length, logins: logins.length, chat: chat.length, rsvps };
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
    if (w.modified) { await sbSafe(syncMember(id, next)); return { ok: true, data: next }; }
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
// Membership purchase links (Mindbody), one per plan, set on the staff page. After registering, members see the
// link for the plan they picked until staff tick "Membership set up" for them.
const cleanLink = (v) => { const s = typeof v === 'string' ? v.trim().slice(0, 500) : ''; return /^https:\/\/\S+$/i.test(s) ? s : ''; };
const planLinkFor = (info, rec) => (rec?.registeredAt && !rec.membershipDone && rec.plan ? (info?.planLinks?.[rec.plan] || '') : '');
async function canStillRegister(user, today) {
  if (regOpen(today)) return true;
  if (today > REG_GRACE) return false;
  const byDeadline = (t) => !!t && sydneyToday(new Date(t)) <= REG_DEADLINE;
  try { const j = await store().get(joinKey(user.email || ''), { type: 'json', consistency: 'strong' }); if (byDeadline(j?.at)) return true; } catch (e) { /* no form sign-up */ }
  try { const u = await admin.getUser(user.id); if (byDeadline(u?.invitedAt || u?.createdAt)) return true; } catch (e) { console.error('grace check failed', e?.message); }
  return false;
}
async function getInfo() {
  return (await store().get('info', { type: 'json', consistency: 'strong' })) || { classes: {}, missions: {} };
}

// ----- Join requests: the public /join form makes the login straight away (older sign-ups were approved by staff, which sent a Netlify invite) -----
const joinKey = (email) => 'join/' + encodeURIComponent(email.trim().toLowerCase());
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
async function handleJoin(req, today) {
  let body = {};
  try { body = await req.json(); } catch (e) { return json({ error: 'Something went wrong. Please try again.' }, 400); }
  if (body.website) return json({ ok: true });   // honeypot: bots fill every field, people never see this one
  if (!regOpen(today)) return json({ error: 'Registration for Summer Survivor has closed. Contact the studio and we’ll see what we can do!' }, 400);
  const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  const name = str(body.name, 80), email = str(body.email, 120).toLowerCase(), phone = str(body.phone, 30);
  const member = body.member === 'yes' ? 'yes' : body.member === 'no' ? 'no' : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (name.length < 2) return json({ error: 'Please add your name.' }, 400);
  if (!EMAIL_RE.test(email)) return json({ error: 'Please check your email address.' }, 400);
  if (password.length < 8 || password.length > 72) return json({ error: 'Choose a password with at least 8 characters.' }, 400);
  // Self sign-up: the login is made here, so nobody waits for staff approval or an invite email.
  // An email that already has a password is never overwritten (that would let anyone take over an account).
  const existing = (await allUsers()).find(x => String(x.email || '').toLowerCase() === email);
  if (existing && (isStaff(existing) || existing.confirmedAt)) {
    return json({ error: 'This email already has a Summer Survivor login. Sign in instead, or tap “Forgot password?” on the sign-in page.', code: 'exists' }, 409);
  }
  if (existing) await admin.deleteUser(existing.id);   // an invite they never opened: replace it with the login they're making now
  await createLogin(email, password, name);
  const st = store(), key = joinKey(email);
  const prev = await st.get(key, { type: 'json', consistency: 'strong' });
  const now = new Date().toISOString();
  const rec = { name, email, phone: phone || prev?.phone || '', member: member || prev?.member || '', at: prev?.at || now,
    status: 'approved', by: 'Self sign-up', decidedAt: now, result: 'self' };
  await st.setJSON(key, rec);
  await sbSafe(syncSignup(rec));
  return json({ ok: true });
}
// Makes a confirmed login with the password they chose (no email needed), using the site's own admin token
async function createLogin(email, password, name) {
  const cfg = getIdentityConfig();
  if (!cfg?.url || !cfg?.token) throw new Error('identity config missing');
  const res = await fetch(cfg.url.replace(/\/$/, '') + '/admin/users', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + cfg.token, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, confirm: true, user_metadata: { full_name: name } }),
  });
  if (res.ok) return;
  const text = await res.text().catch(() => '');
  console.error('Create login failed', res.status, text);
  throw new Error('create login failed ' + res.status);
}
async function listJoins() {
  const st = store();
  const { blobs } = await st.list({ prefix: 'join/' });
  const all = await Promise.all(blobs.map(b => st.get(b.key, { type: 'json', consistency: 'strong' })));
  return all.filter(Boolean).sort((a, b) => String(b.at).localeCompare(String(a.at)));
}
// How far each sign-up has got: signed → invited → loggedin → registered → danced (or declined)
function withProgress(joins, people) {
  const byEmail = new Map(people.map(p => [String(p.email || '').toLowerCase(), p]));
  return joins.map(j => {
    const p = byEmail.get(j.email), rec = p?.rec || {};
    const days = Object.values(rec.days || {}), classes = days.filter(v => v === 'confirmed').length, claimed = days.filter(v => v === 'pending').length;
    const stage = j.status === 'declined' ? 'declined' : j.status === 'pending' ? 'signed'
      : !rec.name ? 'invited' : !rec.registeredAt ? 'loggedin' : classes || claimed ? 'danced' : 'registered';
    return { ...j, stage, userId: p?.id || null, plan: rec.plan || null, size: rec.size || null, classes, claimed, stars: p ? score(rec).stars : 0, registeredAt: rec.registeredAt || null };
  });
}
// Sends Netlify's invite email (same as Identity → Invite users), using the site's own admin token
async function sendInvite(email, name) {
  const cfg = getIdentityConfig();
  if (!cfg?.url || !cfg?.token) throw new Error('Couldn’t reach Netlify Identity. Invite them from Netlify → Identity → Invite users instead.');
  const res = await fetch(cfg.url.replace(/\/$/, '') + '/invite', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + cfg.token, 'content-type': 'application/json' },
    body: JSON.stringify({ email, data: { full_name: name } }),
  });
  if (res.ok) return 'sent';
  const text = await res.text().catch(() => '');
  if (res.status === 422 || /already/i.test(text)) return 'exists';
  console.error('Invite failed', res.status, text);
  throw new Error('Netlify didn’t send the invite (' + res.status + '). Invite them from Netlify → Identity → Invite users instead.');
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
const CHAT_LEN = 600;          // characters per post (long enough for a list of 10 songs)
const CHAT_GAP_MS = 4000;      // minimum time between one person's posts
const REACTS = ['🔥', '👏', '💃', '⭐', '❤️'];
const CHAT_KINDS = ['text', 'win', 'hype'];

async function updateChat(fn) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await store().getWithMetadata(CHAT_KEY, { type: 'json', consistency: 'strong' });
    const feed = { msgs: [...(res?.data?.msgs || [])] };
    const before = new Map(feed.msgs.map(m => [m.id, JSON.stringify(m)]));   // snapshot for the Supabase copy
    const result = fn(feed);
    if (result === false) return { ok: false, feed };
    const changed = feed.msgs.filter(m => before.get(m.id) !== JSON.stringify(m)), removed = [...before.keys()].filter(id => !feed.msgs.some(m => m.id === id));
    if (feed.msgs.length > CHAT_MAX) feed.msgs = feed.msgs.slice(-CHAT_MAX);
    const w = await store().setJSON(CHAT_KEY, feed, res?.etag ? { onlyIfMatch: res.etag } : { onlyIfNew: true });
    if (w.modified) { await sbSafe(syncChat(changed, removed)); return { ok: true, feed, result }; }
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
      mission: missionOpen ? missionOf(info, 'w' + w.n) : null,
      missionOpen,
      days: w.days.map(d => ({ ...d, info: open ? withDefault(info.classes?.[d.key], d.key) : null, canClaim: open && (testMode() || claimWindowOpen(d.key, today)) })),
    };
  });
}

export default async (req) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api/, '');
  // The only public route: the sign-up form at /join
  if (req.method === 'POST' && path === '/join') {
    try { return await handleJoin(req, sydneyToday()); }
    catch (e) { console.error('join failed', e); return json({ error: 'Something went wrong. Please try again in a minute, or email hello@danceitforwardstudios.com.' }, 500); }
  }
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
      await sbSafe(sbOn() && sb('PATCH', 'users', { query: `?id=eq.${encodeURIComponent(user.id)}`, body: { last_seen_at: new Date().toISOString() } }));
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
        // Member view shows exactly what members see; staff can flip the "peek" switch to preview upcoming weeks
        season: seasonFor(info, today, staff && url.searchParams.get('peek') === '1'),
        mine: { days: mine.days || {}, missions: mine.missions || {}, size: mine.size || null, partnerName: mine.partnerName || null, partnerSize: mine.partnerSize || null, plan: mine.plan || null, registered: !!mine.registeredAt, resign2027: mine.resign2027 || null, ...score(mine),
          badges: earnedBadges(mine, extraFor(user.id)), streak: { current: currentStreak(mine, today), best: bestStreak(mine) } },
        buddy: myBuddy ? { id: myBuddy, name: names.get(myBuddy), nights: buddyNights(mine, recs.get(myBuddy)) } : null,
        buddies: buddiesOn(info),
        announce: info.announce || '',
        prize: mine.registeredAt ? (info.prize || '') : '',   // secret until they register
        planLink: planLinkFor(info, mine), membershipDone: !!mine.membershipDone,
        buddyOut: buddiesOn(info) && mine.buddyOut && !myBuddy && recs.has(mine.buddyOut) && !recs.get(mine.buddyOut).buddy ? { id: mine.buddyOut, name: names.get(mine.buddyOut) || 'them' } : null,
        solo: !!mine.solo,
        buddyIn: myBuddy || !buddiesOn(info) || !mine.solo ? [] : Object.entries(mine.buddyIn || {}).filter(([id]) => recs.has(id) && !recs.get(id).buddy).map(([id, name]) => ({ id, name: names.get(id) || name })),
        sizes: SIZES, plans: PLANS, memberPlans: MEMBER_PLANS, regOpen: mine.registeredAt ? regOpen(today) : await canStillRegister(user, today), regDeadline: REG_DEADLINE,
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
      await sbSafe(syncRsvp(d, user.id, displayName(user), going));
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
      const { size, plan, resign, partner } = await req.json();
      if (!SIZES.includes(size)) return json({ error: 'Pick your singlet size.' }, 400);
      if (!PLAN_IDS.includes(plan)) return json({ error: 'Pick your 2027 membership.' }, 400);
      // Couples sharing one login: the partner's first name and their own singlet size
      const partnerName = partner && typeof partner.name === 'string' ? partner.name.trim().slice(0, 40) : '';
      if (partner && !partnerName) return json({ error: 'Add your partner’s first name.' }, 400);
      if (partner && !SIZES.includes(partner.size)) return json({ error: 'Pick your partner’s singlet size.' }, 400);
      if (!(await canStillRegister(user, today))) return json({ error: 'Registration closed on Sunday 20 December.' }, 400);
      const needsResign = true;
      if (resign !== true) return json({ error: 'Tick the box to sign up for 2027 and lock in your price.' }, 400);
      const now = new Date().toISOString();
      const r = await updateMember(user.id, rec => { if (rec.registeredAt) return false; rec.size = size; rec.plan = plan; rec.registeredAt = now; if (needsResign) rec.resign2027 = now; if (partner) { rec.partnerName = partnerName; rec.partnerSize = partner.size; } });
      if (!r.ok) return json({ error: 'You’re already registered. Talk to the studio if something needs changing.' }, 409);
      await postAuto([displayName(user) + ' just joined the Summer Survivors 💃']);
      return json({ ok: true, size, plan, partnerName: r.data.partnerName || null, partnerSize: r.data.partnerSize || null, registered: true, resign2027: r.data.resign2027 || null, prize: (await getInfo()).prize || '', planLink: planLinkFor(await getInfo(), r.data) });
    }

    // Couples who registered before the partner option existed: add the partner once, while registration is open
    if (req.method === 'POST' && path === '/partner') {
      const { name, size } = await req.json();
      const partnerName = typeof name === 'string' ? name.trim().slice(0, 40) : '';
      if (!partnerName) return json({ error: 'Add your partner’s first name.' }, 400);
      if (!SIZES.includes(size)) return json({ error: 'Pick your partner’s singlet size.' }, 400);
      if (!(await canStillRegister(user, today))) return json({ error: 'Registration closed on Sunday 20 December. Talk to the studio.' }, 400);
      const r = await updateMember(user.id, rec => { if (!rec.registeredAt || rec.partnerSize) return false; rec.partnerName = partnerName; rec.partnerSize = size; });
      if (!r.ok) return json({ error: 'Your partner is already added. Talk to the studio if something needs changing.' }, 409);
      return json({ ok: true, partnerName: r.data.partnerName, partnerSize: r.data.partnerSize });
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
        const [info, people, tonight, joins] = await Promise.all([getInfo(), roster({ withInvites: true }), tonightFor(null, today), listJoins().catch(() => [])]);
        const filled = { classes: Object.fromEntries(Object.keys(DAY).map(k => [k, withDefault(info.classes?.[k], k)])), missions: Object.fromEntries(Object.keys(MISSION).map(k => [k, missionOf(info, k)]).filter(([, m]) => m)),
          sky: Object.fromEntries(WEEKS.map(w => ['w' + w.n, skyName(info, w)])), buddies: info.buddies === true, buddiesEnv: buddiesEnv(), announce: info.announce || '', prize: info.prize || '', planLinks: info.planLinks || {} };
        return json({ today, tonight, season: seasonFor(info, today, true), info: filled, plans: PLANS, supabase: sbOn(), joins: withProgress(joins, people), members: people.map(p => ({ id: p.id, name: p.name, email: p.email, size: p.rec.size || null, partnerName: p.rec.partnerName || null, partnerSize: p.rec.partnerSize || null, plan: p.rec.plan || null, registered: !!p.rec.registeredAt, resign2027: p.rec.resign2027 || null, membershipDone: p.rec.membershipDone || null, solo: !!p.rec.solo, buddy: p.rec.buddy ? (people.find(x => x.id === p.rec.buddy)?.name || 'Yes') : null, days: p.rec.days || {}, missions: p.rec.missions || {}, ...score(p.rec) })) });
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
      // Staff tick when someone's membership is set up in Mindbody (hides the "set up your membership" link in their app)
      if (req.method === 'POST' && path === '/admin/membership') {
        const { userId, done } = await req.json();
        if (typeof userId !== 'string' || !userId) return json({ error: 'Missing member' }, 400);
        const r = await updateMember(userId, rec => { if (done) rec.membershipDone = new Date().toISOString(); else delete rec.membershipDone; });
        return json({ ok: true, membershipDone: r.data.membershipDone || null });
      }
      if (req.method === 'POST' && path === '/admin/size') {
        const { userId, size, plan, partnerSize } = await req.json();
        if (typeof userId !== 'string' || !userId) return json({ error: 'Missing member' }, 400);
        if (size !== undefined && size !== null && !SIZES.includes(size)) return json({ error: 'Bad size' }, 400);
        if (partnerSize !== undefined && partnerSize !== null && !SIZES.includes(partnerSize)) return json({ error: 'Bad size' }, 400);
        if (plan !== undefined && plan !== null && !PLAN_IDS.includes(plan)) return json({ error: 'Bad plan' }, 400);
        const r = await updateMember(userId, rec => { if (size !== undefined) rec.size = size; if (plan !== undefined) rec.plan = plan; if (partnerSize !== undefined) rec.partnerSize = partnerSize; });
        return json({ ok: true, size: r.data.size, plan: r.data.plan, partnerSize: r.data.partnerSize || null });
      }
      // Join requests from the /join form: approve (sends the invite), decline, or move back to pending
      if (req.method === 'POST' && path === '/admin/supabase-sync') {
        const r = await syncAll();
        return json({ ok: true, ...r, at: new Date().toISOString() });
      }
      if (req.method === 'POST' && path === '/admin/join') {
        const { email, action } = await req.json();
        if (typeof email !== 'string' || !EMAIL_RE.test(email)) return json({ error: 'Missing email' }, 400);
        const st = store(), key = joinKey(email);
        const rec = await st.get(key, { type: 'json', consistency: 'strong' });
        if (!rec) return json({ error: 'That request has gone. Refresh the page.' }, 404);
        // Remove: deletes the sign-up, and (for non-staff) their login and app record too. For test sign-ups and mistakes.
        if (action === 'remove') {
          let removedLogin = false, keptStaff = false;
          const u = (await allUsers()).find(x => String(x.email || '').toLowerCase() === rec.email);
          if (u && isStaff(u)) keptStaff = true;   // never delete a staff login from here
          else if (u) {
            await admin.deleteUser(u.id);
            await Promise.all([st.delete('member/' + u.id), st.delete('photo/' + u.id)]);
            const enc = encodeURIComponent(u.id);
            await sbSafe(Promise.all([sb('DELETE', 'users', { query: `?id=eq.${enc}` }), sb('DELETE', 'attendance', { query: `?user_id=eq.${enc}` }), sb('DELETE', 'missions', { query: `?user_id=eq.${enc}` })]));
            removedLogin = true;
          }
          await st.delete(key);
          await sbSafe(sb('DELETE', 'signups', { query: `?email=eq.${encodeURIComponent(rec.email)}` }));
          return json({ ok: true, removedLogin, keptStaff, joins: await listJoins() });
        }
        // Resend: fresh invite email. If they never accepted the old one, it's replaced; if they already set a password, say so instead.
        if (action === 'resend') {
          const u = (await allUsers()).find(x => String(x.email || '').toLowerCase() === rec.email);
          let result;
          if (u && isStaff(u)) return json({ error: 'That email is a staff login, so no invite is needed.' }, 400);
          if (u && u.confirmedAt) result = 'confirmed';
          else {
            if (u) await admin.deleteUser(u.id);   // an unaccepted invite can't be re-sent, so swap it for a fresh one
            result = await sendInvite(rec.email, rec.name);
          }
          Object.assign(rec, { status: 'approved', by: rec.by || displayName(user), decidedAt: rec.decidedAt || new Date().toISOString(), result, resentAt: new Date().toISOString() });
          await st.setJSON(key, rec);
          await sbSafe(syncSignup(rec));
          return json({ ok: true, result, joins: await listJoins() });
        }
        if (action === 'approve') {
          const result = await sendInvite(rec.email, rec.name);
          Object.assign(rec, { status: 'approved', by: displayName(user), decidedAt: new Date().toISOString(), result });
        } else if (action === 'decline') {
          Object.assign(rec, { status: 'declined', by: displayName(user), decidedAt: new Date().toISOString() });
        } else if (action === 'undo') {
          Object.assign(rec, { status: 'pending' }); delete rec.by; delete rec.decidedAt; delete rec.result;
        } else return json({ error: 'Unknown action' }, 400);
        await st.setJSON(key, rec);
        await sbSafe(syncSignup(rec));
        return json({ ok: true, join: rec, joins: await listJoins() });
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
        const info = { classes: {}, missions: {}, sky: {}, buddies: body.buddies === true, announce: clean(body.announce, 200).trim(), prize: clean(body.prize, 300).trim(), planLinks: Object.fromEntries(PLAN_IDS.map(p => [p, cleanLink(body.planLinks?.[p])])) };
        for (const w of WEEKS) { const s = clean(body.sky?.['w' + w.n], 40).trim(); if (s && s !== w.sky) info.sky['w' + w.n] = s; }
        for (const k of Object.keys(DAY)) { const c = body.classes?.[k] || {}; info.classes[k] = { name: clean(c.name), time: clean(c.time, 40), instructor: clean(c.instructor, 60), about: clean(c.about, 400) }; }
        for (const k of Object.keys(MISSION)) { const m = body.missions?.[k] || {}; info.missions[k] = { title: clean(m.title), about: clean(m.about, 400) }; }
        await store().setJSON('info', info);
        await sbSafe(syncSettings(info));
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
