// Summer Wrapped: a full-screen, tap-through story of a member's week or whole summer.
import { esc } from './auth.js';
import { slideCard } from './story.js';

const SLIDE_MS = 6500;

// ---------- slide content ----------
const s = (theme, eyebrow, big, line, sub = '', extra = '') => ({ theme, eyebrow, big: String(big), line, sub, extra });

export function finalSlides(R, S) {
  const first = (S.user.name || '').split(' ')[0] || 'Survivor';
  const out = [s('night', 'Summer Survivor 2026–27', '', `${first}, this was your summer.`, 'Tap to begin', '<img class="wr-logo" src="/img/dif-logo.png" alt="Dance it Forward Studios">')];
  out.push(s('gold', 'On the floor', R.nights, R.nights === 1 ? 'night danced' : 'nights danced', R.nights ? `out of ${R.nightsOf}, while most of Sydney was at the beach` : 'Every summer starts somewhere.'));
  if (R.bestStreak >= 2) out.push(s('fire', 'Your longest streak', R.bestStreak, 'nights in a row 🔥', R.bestStreak >= 5 ? 'Absolutely on fire.' : 'Momentum looks good on you.'));
  if (R.fav) out.push(s('purple', 'Your night was', R.fav.day.toUpperCase(), `You danced ${R.fav.n} ${R.fav.day}${R.fav.n > 1 ? 's' : ''}`, R.bonus ? `plus ${R.bonus} gold bonus night${R.bonus > 1 ? 's' : ''}` : ''));
  out.push(s('gold', 'Your summer in stars', R.stars, 'stars', R.rank ? `#${R.rank} of ${R.members} Survivors${R.stars >= S.target ? ' · Survivor status earned 🏆' : ''}` : ''));
  if (R.alongside) out.push(s('purple', 'Your crew', R.alongside, `Survivor${R.alongside > 1 ? 's' : ''} danced alongside you`, R.buddy ? `including ${R.buddy.nights} buddy night${R.buddy.nights === 1 ? '' : 's'} with ${R.buddy.name} 👯` : 'Same floor, same songs, same summer.'));
  const got = (S.badgeList || []).filter(b => (R.badges || []).includes(b.id));
  out.push(s('night', 'Your badges', `${got.length}/${(S.badgeList || []).length}`, got.length === 1 ? 'badge unlocked' : 'badges unlocked', '', got.length ? `<div class="wr-badges">${got.map(b => `<span title="${esc(b.name)}">${b.icon}</span>`).join('')}</div>` : ''));
  out.push(s('fire', 'The whole crew', R.crewNights, 'nights danced together', `${R.crewStars} stars between us${R.top ? ` · Ultimate Survivor: ${R.top.names.join(' & ')}` : ''}`));
  out.push(R.stars >= S.target
    ? s('cert', 'Certified', '', 'SUMMER SURVIVOR', `${S.user.name} · Dance It Forward Studios · 2026–27`, '<img class="wr-logo" src="/img/dif-logo.png" alt=""><div class="wr-seal">🏆</div>')
    : s('night', 'See you on the floor', R.stars, 'stars this summer', 'Thank you for keeping the floor full. Next summer, we go again.', '<img class="wr-logo" src="/img/dif-logo.png" alt="">'));
  return out;
}

export function weekSlides(R, S) {
  const out = [s('night', `Week ${R.n}, wrapped`, '', R.sky || `Week ${R.n}`, 'Your constellation this week. Tap to begin')];
  out.push(s('gold', 'This week', `${R.nights}/${R.nightsOf}`, 'nights danced', R.nights === R.nightsOf ? 'Constellation complete ✦' : R.nights ? 'Every night lit a star.' : 'A new week is a new sky.'));
  out.push(s('fire', 'You earned', `+${R.stars}`, R.stars === 1 ? 'star' : 'stars', R.missions ? 'Mission complete 🎯' : R.bonus ? 'Including a gold bonus night' : ''));
  out.push(s('purple', 'The crew', R.crewNights, 'nights danced by the Survivors', R.top ? `Star of the week: ${R.top.names.join(' & ')} (${R.top.stars}★)` : ''));
  if (R.n < 6) out.push(s('night', 'Up next', `Week ${R.n + 1}`, 'starts Monday', 'New mission. New constellation. See you on the floor.'));
  return out;
}

// ---------- player ----------
export function createWrapped({ onClose = () => {} } = {}) {
  const $ = (q) => document.querySelector(q);
  const el = $('#wrapped'), slideEl = $('#wrSlide'), bars = $('#wrBars'), shareBtn = $('#wrShare');
  let slides = [], i = 0, timer = 0, startedAt = 0, lastFocus = null;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  function paint() {
    const sl = slides[i];
    el.dataset.theme = sl.theme;
    bars.innerHTML = slides.map((_, k) => `<span class="${k < i ? 'done' : k === i ? 'on' : ''}"><i${k === i && !reduced() ? ` style="animation-duration:${SLIDE_MS}ms"` : ''}></i></span>`).join('');
    slideEl.classList.remove('in'); void slideEl.offsetWidth;
    // Pictures (logo, badges) go above the words on slides without a big number, below them otherwise
    slideEl.innerHTML = `<span class="wr-eyebrow">${esc(sl.eyebrow)}</span>${sl.big ? '' : sl.extra}` +
      (sl.big ? `<div class="wr-big${sl.big.length > 5 ? ' long' : ''}">${esc(sl.big)}</div>` : '') +
      `<p class="wr-line${sl.big ? '' : ' solo'}">${esc(sl.line)}</p>${sl.sub ? `<p class="wr-sub">${esc(sl.sub)}</p>` : ''}${sl.big ? sl.extra : ''}`;
    slideEl.classList.add('in');
    clearTimeout(timer);
    if (!reduced()) timer = setTimeout(next, SLIDE_MS);
  }
  function next() { if (i < slides.length - 1) { i++; paint(); } else clearTimeout(timer); }
  function prev() { if (i > 0) { i--; paint(); } }
  function close() {
    clearTimeout(timer); el.classList.add('hidden'); document.body.classList.remove('no-scroll');
    removeEventListener('keydown', keys); lastFocus?.focus(); onClose();
  }
  function keys(ev) {
    if (ev.key === 'Escape') close();
    else if (ev.key === 'ArrowRight' || ev.key === ' ') { ev.preventDefault(); next(); }
    else if (ev.key === 'ArrowLeft') prev();
  }
  el.querySelector('.wr-next').addEventListener('click', next);
  el.querySelector('.wr-prev').addEventListener('click', prev);
  $('#wrClose').addEventListener('click', close);
  shareBtn.addEventListener('click', async () => {
    const sl = slides[i];
    shareBtn.disabled = true; clearTimeout(timer);
    try {
      const blob = await slideCard({ eyebrow: sl.eyebrow, big: sl.big, line: sl.line, sub: sl.sub });
      const file = new File([blob], 'summer-survivor.png', { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], text: 'My summer at @danceitforwardstudios 💃' }).catch(() => {});
      else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'summer-survivor.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
    } catch (e) { /* ignore */ }
    shareBtn.disabled = false;
  });

  return {
    open(list) {
      slides = list; i = 0; lastFocus = document.activeElement;
      el.classList.remove('hidden'); document.body.classList.add('no-scroll');
      addEventListener('keydown', keys);
      paint(); $('#wrClose').focus();
    },
  };
}
