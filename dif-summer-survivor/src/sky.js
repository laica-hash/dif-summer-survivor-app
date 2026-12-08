// The constellation star map: each week is a little night sky. Classes are stars, the mission is a
// lilac sparkle, and danced nights light up the lines between them.
import { esc } from './auth.js';

// Star positions per week, as [x, y] in a 100 × 56 sky: Mon, Tue, Wed, mission
const LAYOUTS = {
  1: [[14, 40], [38, 18], [63, 33], [86, 14]],
  2: [[12, 17], [36, 37], [62, 16], [86, 35]],
  3: [[16, 34], [40, 13], [60, 38], [84, 18]],
  4: [[14, 15], [34, 38], [64, 40], [86, 17]],
  5: [[12, 38], [36, 17], [60, 17], [84, 38]],
  6: [[14, 23], [36, 41], [60, 14], [86, 32]],
};
const STAR_PATH = 'M12 2.5l2.8 6.2 6.7.7-5 4.6 1.4 6.6L12 17.2l-5.9 3.4 1.4-6.6-5-4.6 6.7-.7z';
const SPARK_PATH = 'M12 1.5l2.6 7.9 7.9 2.6-7.9 2.6L12 22.5l-2.6-7.9L1.5 12l7.9-2.6z';
const LOCK = '<svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';

// Background specks, the same every time for a given week
function specks(n) {
  let s = n * 7919 + 104729;
  const r = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  return Array.from({ length: 26 }, () => [r() * 100, r() * 56, 0.12 + r() * 0.32, r()]);
}

/**
 * @param S       the /me payload
 * @param opts    { sealed(w) → bool, buddyNights: [dayKey], countdownFor(w) → text, nextLocked }
 */
export function renderSky(S, { sealed = () => false, buddyNights = [], countdownFor = () => '' } = {}) {
  return S.season.map(w => {
    const pts = LAYOUTS[w.n] || LAYOUTS[1];
    const st = (d) => S.mine.days[d.key];
    const lit = w.days.map(d => st(d) === 'confirmed');
    const mDone = !!S.mine.missions['w' + w.n];
    const complete = lit.every(Boolean);
    const litCount = lit.filter(Boolean).length + (mDone ? 1 : 0);
    const isNow = w.days.some(d => d.date === S.today);

    const svg = `<svg class="sky-lines" viewBox="0 0 100 56" preserveAspectRatio="none" aria-hidden="true">` +
      specks(w.n).map(([x, y, r, t]) => `<circle class="speck" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" style="animation-delay:${(t * 4).toFixed(2)}s"/>`).join('') +
      [0, 1, 2].map(i => {
        const on = i < 2 ? lit[i] && lit[i + 1] : lit[2] && mDone;
        const [a, b] = [pts[i], pts[i + 1]];
        return `<line class="lk${on ? ' lit' : ''}" x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" vector-effect="non-scaling-stroke"/>`;
      }).join('') + `</svg>`;

    const stars = w.days.map((d, i) => {
      const s = st(d);
      const state = !w.open ? 'locked' : s === 'confirmed' ? 'confirmed' : s === 'pending' ? 'pending' : s === 'rejected' ? 'rejected'
        : d.canClaim ? 'now' : d.date > S.today ? 'future' : 'missed';
      const words = { locked: 'locked', confirmed: 'confirmed', pending: 'pending check-in', rejected: 'not matched', now: 'tick it now', future: 'coming up', missed: 'not ticked' }[state];
      const buddy = buddyNights.includes(d.key);
      return `<button type="button" class="cstar s-${state} v${Math.min(d.stars, 3)}${d.date === S.today ? ' today' : ''}" data-key="${d.key}" style="left:${pts[i][0]}%;top:${(pts[i][1] / 56 * 100).toFixed(2)}%"
        aria-label="${esc(d.label)}, ${d.stars} star${d.stars > 1 ? 's' : ''}, ${words}${buddy ? ', buddy night' : ''}">
        <span class="core"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_PATH}"/></svg></span>
        ${buddy ? '<span class="buddy-mark" aria-hidden="true">👯</span>' : ''}
        <span class="lbl">${esc(d.label.replace(/ \w+$/, ''))}${d.stars > 1 ? ` · ${d.stars}★` : ''}</span></button>`;
    }).join('');

    const mk = 'w' + w.n, isSealed = w.open && sealed(w);
    const mState = !w.open ? 'locked' : mDone ? 'confirmed' : isSealed ? 'sealed' : w.missionOpen ? 'open' : 'future';
    const mission = `<button type="button" class="cstar mission s-${mState}" data-key="${mk}" style="left:${pts[3][0]}%;top:${(pts[3][1] / 56 * 100).toFixed(2)}%"
        aria-label="Week ${w.n} mission, +${w.missionStars} stars, ${mDone ? 'complete' : isSealed ? 'new, tap to reveal' : w.missionOpen ? 'open' : 'locked'}">
        <span class="core">${isSealed ? '<span class="env-ico" aria-hidden="true">✉</span>' : `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${SPARK_PATH}"/></svg>`}</span>
        <span class="lbl">${isSealed ? 'New mission!' : 'Mission +' + w.missionStars}</span></button>`;

    return `<div class="sky-week${complete ? ' complete' : ''}${isNow ? ' now' : ''}${w.open ? '' : ' locked'}">
      <div class="sky-head"><div><span class="eyebrow">Week ${w.n} · ${esc(w.range)}</span><b class="sky-name">${esc(w.sky || '')}</b></div>
        <span class="sky-count">${w.open ? (complete ? '✦ Complete' : litCount + ' / 4 lit') : LOCK + ` <span data-cd="${w.n}">${esc(countdownFor(w))}</span>`}</span></div>
      <div class="sky-field">${svg}${stars}${mission}</div></div>`;
  }).join('');
}
