// Summer Survivor 2026–27 season definition (shared by server and browser)
export const SURVIVOR_TARGET = 20;

export const WEEKS = [
  { n: 1, range: '21–23 Dec', monday: '2026-12-21', mission: 3, sky: 'The Opening Spin', days: [
    { key: 'd1', label: 'Mon 21 Dec', date: '2026-12-21', stars: 1 },
    { key: 'd2', label: 'Tue 22 Dec', date: '2026-12-22', stars: 1 },
    { key: 'd3', label: 'Wed 23 Dec', date: '2026-12-23', stars: 2, note: 'Bonus day' } ] },
  { n: 2, range: '28–30 Dec', monday: '2026-12-28', mission: 3, sky: 'The Holiday Dip', days: [
    { key: 'd4', label: 'Mon 28 Dec', date: '2026-12-28', stars: 1 },
    { key: 'd5', label: 'Tue 29 Dec', date: '2026-12-29', stars: 2, note: 'Bonus day' },
    { key: 'd6', label: 'Wed 30 Dec', date: '2026-12-30', stars: 1 } ] },
  { n: 3, range: '4–6 Jan', monday: '2027-01-04', mission: 2, sky: 'The New Year Twirl', days: [
    { key: 'd7', label: 'Mon 4 Jan', date: '2027-01-04', stars: 2, note: 'Mini-social' },
    { key: 'd8', label: 'Tue 5 Jan', date: '2027-01-05', stars: 1 },
    { key: 'd9', label: 'Wed 6 Jan', date: '2027-01-06', stars: 1 } ] },
  { n: 4, range: '11–13 Jan', monday: '2027-01-11', mission: 1, sky: 'The Cross-Body', days: [
    { key: 'd10', label: 'Mon 11 Jan', date: '2027-01-11', stars: 1 },
    { key: 'd11', label: 'Tue 12 Jan', date: '2027-01-12', stars: 1 },
    { key: 'd12', label: 'Wed 13 Jan', date: '2027-01-13', stars: 1 } ] },
  { n: 5, range: '18–20 Jan', monday: '2027-01-18', mission: 1, sky: 'The Lift', days: [
    { key: 'd13', label: 'Mon 18 Jan', date: '2027-01-18', stars: 1 },
    { key: 'd14', label: 'Tue 19 Jan', date: '2027-01-19', stars: 1 },
    { key: 'd15', label: 'Wed 20 Jan', date: '2027-01-20', stars: 1 } ] },
  { n: 6, range: '25–27 Jan', monday: '2027-01-25', mission: 2, sky: 'The Grand Finale', days: [
    { key: 'd16', label: 'Mon 25 Jan', date: '2027-01-25', stars: 1 },
    { key: 'd17', label: 'Tue 26 Jan', date: '2027-01-26', stars: 3, note: 'Australia Day' },
    { key: 'd18', label: 'Wed 27 Jan', date: '2027-01-27', stars: 1 } ] },
];

// Every scoring event in chronological order (days, then that week's mission)
export const EVENTS = [];
for (const w of WEEKS) {
  for (const d of w.days) EVENTS.push({ ...d, kind: 'day', week: w.n });
  EVENTS.push({ key: 'w' + w.n, kind: 'mission', week: w.n, stars: w.mission, date: w.days[2].date, label: 'Week ' + w.n + ' mission' });
}
export const DAY = Object.fromEntries(EVENTS.filter(e => e.kind === 'day').map(e => [e.key, e]));
export const MISSION = Object.fromEntries(EVENTS.filter(e => e.kind === 'mission').map(e => [e.key, e]));

export function sydneyToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
export function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
}
// Members may claim a class on its date or the following day (Sydney time)
export function claimWindowOpen(dayKey, today) {
  const d = DAY[dayKey]; if (!d) return false;
  return today >= d.date && today <= addDays(d.date, 1);
}

// rec = { days: {d1:'pending'|'confirmed'|'rejected'}, missions: {w1:true} }
export function score(rec) {
  let stars = 0, classes = 0, pending = 0, reachedAt = -1;
  EVENTS.forEach((e, i) => {
    if (e.kind === 'day') {
      const s = rec?.days?.[e.key];
      if (s === 'confirmed') { stars += e.stars; classes++; reachedAt = i; }
      else if (s === 'pending') pending += e.stars;
    } else if (rec?.missions?.[e.key]) { stars += e.stars; reachedAt = i; }
  });
  return { stars, classes, pending, reachedAt };
}
// ----- Badges & streaks (confirmed classes only, so the studio's check-in still rules) -----
export const BADGES = [
  { id: 'first', icon: '⭐', name: 'First Dance', how: 'Dance your first Summer Survivor class.' },
  { id: 'hattrick', icon: '🎩', name: 'Hat-trick', how: 'Dance all three nights of one week.' },
  { id: 'newyear', icon: '🥂', name: 'New Year Groover', how: 'Dance the New Year mini-social on Mon 4 Jan.' },
  { id: 'streak5', icon: '🔥', name: 'On Fire', how: 'Dance 5 class nights in a row.' },
  { id: 'mission', icon: '🎯', name: 'Mission Master', how: 'Complete 3 weekly missions.' },
  { id: 'bonus', icon: '💎', name: 'Bonus Hunter', how: 'Dance every gold bonus day.' },
  { id: 'ausday', icon: '🦘', name: 'Australia Day Hero', how: 'Dance on Australia Day, Tue 26 Jan.' },
  { id: 'survivor', icon: '🏆', name: 'Summer Survivor', how: 'Reach 20 stars.' },
  { id: 'hype', icon: '🙌', name: 'Hype Machine', how: 'Post 3 shout-outs in Survivor Chat.' },
  { id: 'cheer', icon: '📣', name: 'Cheer Squad', how: 'React to 10 posts in Survivor Chat.' },
  { id: 'duo', icon: '👯', name: 'Dynamic Duo', how: 'Dance 5 nights with your dance buddy.' },
];
export const LAST_DAY = '2027-01-27';
// Nights both people danced (confirmed)
export function buddyNights(a, b) {
  if (!a || !b) return [];
  return EVENTS.filter(e => e.kind === 'day' && a.days?.[e.key] === 'confirmed' && b.days?.[e.key] === 'confirmed').map(e => e.key);
}
const CLASS_DAYS = EVENTS.filter(e => e.kind === 'day');
export function bestStreak(rec) {
  let best = 0, run = 0;
  for (const d of CLASS_DAYS) { if (rec?.days?.[d.key] === 'confirmed') best = Math.max(best, ++run); else run = 0; }
  return best;
}
// Class nights in a row up to the latest one that's happened (ticked ones count; tonight only once ticked)
export function currentStreak(rec, today) {
  const past = CLASS_DAYS.filter(d => d.date <= today);
  let n = 0;
  for (let i = past.length - 1; i >= 0; i--) {
    const s = rec?.days?.[past[i].key];
    if (s === 'confirmed' || s === 'pending') n++;
    else if (past[i].date === today) continue;
    else break;
  }
  return n;
}
// chat = { hype: shout-outs posted, cheers: reactions given, buddyNights }. Badges already awarded (rec.badges) are kept.
export function earnedBadges(rec, chat = {}) {
  const ok = (k) => rec?.days?.[k] === 'confirmed';
  const got = new Set(Object.keys(rec?.badges || {}));
  if (CLASS_DAYS.some(d => ok(d.key))) got.add('first');
  if (WEEKS.some(w => w.days.every(d => ok(d.key)))) got.add('hattrick');
  if (ok('d7')) got.add('newyear');
  if (bestStreak(rec) >= 5) got.add('streak5');
  if (Object.values(rec?.missions || {}).filter(Boolean).length >= 3) got.add('mission');
  if (CLASS_DAYS.filter(d => d.stars > 1).every(d => ok(d.key))) got.add('bonus');
  if (ok('d17')) got.add('ausday');
  if (score(rec).stars >= SURVIVOR_TARGET) got.add('survivor');
  if ((chat.hype || 0) >= 3) got.add('hype');
  if ((chat.cheers || 0) >= 10) got.add('cheer');
  if ((chat.buddyNights || 0) >= 5) got.add('duo');
  return BADGES.filter(b => got.has(b.id)).map(b => b.id);
}
export function nextClassDay(today) { return CLASS_DAYS.find(d => d.date >= today) || null; }

export function rank(rows) {
  rows.sort((a, b) => b.stars - a.stars || b.classes - a.classes || a.reachedAt - b.reachedAt || a.name.localeCompare(b.name));
  let r = 0, prev = null;
  rows.forEach((p, i) => { const k = p.stars + '|' + p.classes + '|' + p.reachedAt; if (k !== prev) { r = i + 1; prev = k; } p.rank = r; });
  return rows;
}
