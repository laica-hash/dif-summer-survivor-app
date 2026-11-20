// Summer Survivor 2026–27 season definition (shared by server and browser)
export const SURVIVOR_TARGET = 20;

export const WEEKS = [
  { n: 1, range: '21–23 Dec', monday: '2026-12-21', mission: 3, days: [
    { key: 'd1', label: 'Mon 21 Dec', date: '2026-12-21', stars: 1 },
    { key: 'd2', label: 'Tue 22 Dec', date: '2026-12-22', stars: 1 },
    { key: 'd3', label: 'Wed 23 Dec', date: '2026-12-23', stars: 2, note: 'Bonus day' } ] },
  { n: 2, range: '28–30 Dec', monday: '2026-12-28', mission: 3, days: [
    { key: 'd4', label: 'Mon 28 Dec', date: '2026-12-28', stars: 1 },
    { key: 'd5', label: 'Tue 29 Dec', date: '2026-12-29', stars: 2, note: 'Bonus day' },
    { key: 'd6', label: 'Wed 30 Dec', date: '2026-12-30', stars: 1 } ] },
  { n: 3, range: '4–6 Jan', monday: '2027-01-04', mission: 2, days: [
    { key: 'd7', label: 'Mon 4 Jan', date: '2027-01-04', stars: 2, note: 'Mini-social' },
    { key: 'd8', label: 'Tue 5 Jan', date: '2027-01-05', stars: 1 },
    { key: 'd9', label: 'Wed 6 Jan', date: '2027-01-06', stars: 1 } ] },
  { n: 4, range: '11–13 Jan', monday: '2027-01-11', mission: 1, days: [
    { key: 'd10', label: 'Mon 11 Jan', date: '2027-01-11', stars: 1 },
    { key: 'd11', label: 'Tue 12 Jan', date: '2027-01-12', stars: 1 },
    { key: 'd12', label: 'Wed 13 Jan', date: '2027-01-13', stars: 1 } ] },
  { n: 5, range: '18–20 Jan', monday: '2027-01-18', mission: 1, days: [
    { key: 'd13', label: 'Mon 18 Jan', date: '2027-01-18', stars: 1 },
    { key: 'd14', label: 'Tue 19 Jan', date: '2027-01-19', stars: 1 },
    { key: 'd15', label: 'Wed 20 Jan', date: '2027-01-20', stars: 1 } ] },
  { n: 6, range: '25–27 Jan', monday: '2027-01-25', mission: 2, days: [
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
export function rank(rows) {
  rows.sort((a, b) => b.stars - a.stars || b.classes - a.classes || a.reachedAt - b.reachedAt || a.name.localeCompare(b.name));
  let r = 0, prev = null;
  rows.forEach((p, i) => { const k = p.stars + '|' + p.classes + '|' + p.reachedAt; if (k !== prev) { r = i + 1; prev = k; } p.rank = r; });
  return rows;
}
