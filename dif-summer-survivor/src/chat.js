// Survivor Chat: a hype feed (newest first) with quick prompts, reactions and automatic win posts.
// Used by the member page and the staff page (staff can delete any post).
import { api, esc, STAR } from './auth.js';

const SEEN_KEY = 'ss-chat-seen';
const FAST = 10000, SLOW = 45000;   // refresh: chat open / chat in the background
const SMILE = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0"/><path d="M9 9.5h.01M15 9.5h.01"/><path d="M19 3v4M17 5h4"/></svg>';
const TRASH = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>';

export const initials = (n) => (String(n || '?').trim().split(/\s+/).filter(w => /\p{L}/u.test(w[0])).slice(0, 2).map(w => w[0]).join('') || '?').toUpperCase();
export const hue = (n) => { let h = 0; for (const c of String(n)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return [42, 32, 270, 290, 18, 320, 200][h % 7]; };
// A member's round face: their profile photo over their coloured initials (the initials show if the photo can't load)
export const face = (name, photo, cls = '', attrs = '') => `<span class="avatar${cls ? ' ' + cls : ''}" style="--h:${hue(name)}"${attrs}>${esc(initials(name))}${photo ? `<img src="${esc(photo)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ''}</span>`;
function ago(iso) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return 'now';
  if (s < 3600) return Math.floor(s / 60) + 'm';
  if (s < 86400) return Math.floor(s / 3600) + 'h';
  return new Date(iso).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' });
}

export function createChat({ getNames = () => [], getMission = () => null, onPosted = () => {}, onReact = () => {} } = {}) {
  const $ = (s) => document.querySelector(s);
  const feed = $('#chatFeed'), form = $('#chatForm'), text = $('#chatText'), err = $('#chatErr'), count = $('#chatCount'), badge = $('#chatBadge'), send = $('#chatSend');
  let msgs = [], reacts = ['🔥', '👏', '💃', '⭐', '❤️'], maxLen = 600, loaded = false, failed = false;
  let visible = false, timer = 0, kind = 'text', palette = null, sending = false, inflight = false;
  const shown = new Set();   // posts already on screen: only brand-new ones animate in
  let firstPaint = true;

  function item(m) {
    const fresh = !firstPaint && !shown.has(m.id) ? ' new' : '';
    shown.add(m.id);
    const pal = palette === m.id;
    const row = `<div class="reacts">${m.reacts.map(r => `<button type="button" class="react${r.me ? ' on' : ''}" data-react="${r.e}" data-id="${m.id}" aria-pressed="${r.me}" aria-label="${r.e} ${r.n}${r.me ? ', including you' : ''}">${r.e}<b>${r.n}</b></button>`).join('')}` +
      `<button type="button" class="react add" data-pal="${m.id}" aria-expanded="${pal}" aria-label="Add a reaction">${SMILE}</button>` +
      (pal ? `<span class="palette">${reacts.map(e => `<button type="button" class="react" data-react="${e}" data-id="${m.id}" aria-label="React ${e}">${e}</button>`).join('')}</span>` : '') + '</div>';
    const del = m.canDelete ? `<button type="button" class="post-del" data-del="${m.id}" aria-label="Delete this post">${TRASH}</button>` : '';
    const time = `<time datetime="${esc(m.at)}">${ago(m.at)}</time>`;
    if (m.kind === 'auto') return `<li class="post auto${fresh}"><span class="auto-star" aria-hidden="true">${STAR}</span><div class="post-body"><p>${esc(m.text)}</p><div class="post-foot">${time}${row}</div></div>${del}</li>`;
    const tag = m.kind === 'win' ? '<span class="kind kind-win">Win</span>' : m.kind === 'hype' ? '<span class="kind kind-hype">Hype</span>' : '';
    return `<li class="post k-${esc(m.kind)}${m.mine ? ' mine' : ''}${fresh}">${face(m.name, m.photo, '', ' aria-hidden="true"')}` +
      `<div class="post-body"><div class="post-meta"><b>${esc(m.name)}${m.mine ? ' <span class="you">(you)</span>' : ''}</b>${m.staff ? '<span class="badge">Studio</span>' : ''}${tag}${time}</div><p>${esc(m.text)}</p>${row}</div>${del}</li>`;
  }

  function renderFeed() {
    if (!feed) return;
    if (!loaded) { feed.innerHTML = failed ? '<li class="feed-empty">Couldn’t load the chat. We’ll keep trying.</li>' : '<li class="feed-empty">Loading the chat…</li>'; return; }
    feed.innerHTML = msgs.length ? msgs.map(item).join('') : '<li class="feed-empty"><b>No posts yet.</b><br>Be the first to hype the Survivors 🔥</li>';
    firstPaint = false;
  }
  function renderMission() {
    const el = $('#chatMission'); if (!el) return;
    const m = getMission();
    el.classList.toggle('hidden', !m);
    if (!m) return;
    el.innerHTML = `<span class="pin-ico" aria-hidden="true">${STAR}</span><div><span class="eyebrow">Week ${m.n} mission · +${m.stars} stars${m.done ? ' · done ✓' : ''}</span>` +
      `<b>${esc(m.title || 'Mystery mission')}</b>${m.about ? `<p>${esc(m.about)}</p>` : ''}</div>`;
  }
  function renderHype() {
    const el = $('#hypeWho'); if (!el) return;
    const names = getNames().slice(0, 40);
    el.innerHTML = names.length ? `<span class="sub">Who are you hyping?</span>` + names.map(n => `<button type="button" class="chip" data-name="${esc(n)}">${esc(n)}</button>`).join('') : '<span class="sub">No one on the board yet. Write your shout-out below.</span>';
  }
  function seen() { return localStorage.getItem(SEEN_KEY) || ''; }
  function markSeen() { const top = msgs[0]?.at; if (top && top > seen()) localStorage.setItem(SEEN_KEY, top); renderBadge(); }
  function renderBadge() {
    if (!badge) return;
    const s = seen(), n = s ? msgs.filter(m => !m.mine && m.at > s).length : 0;
    badge.textContent = n > 9 ? '9+' : String(n);
    badge.hidden = !n;
  }
  function renderCount() {
    if (count) count.textContent = text.value.length + ' / ' + maxLen;
    if (send) send.disabled = sending || !text.value.trim();
  }

  function apply(r) {
    if (r.msgs) msgs = r.msgs;
    if (r.reacts) reacts = r.reacts;
    if (r.maxLen) maxLen = r.maxLen;
    loaded = true; failed = false;
    renderFeed();
    if (visible) markSeen(); else renderBadge();
  }
  async function refresh() {
    clearTimeout(timer);
    if (!inflight) {
      inflight = true;
      try {
        // First ever visit: count nothing as unread
        const r = await api('/chat');
        if (!seen() && r.msgs?.[0]) localStorage.setItem(SEEN_KEY, r.msgs[0].at);
        // Don't redraw under someone's finger while a reaction palette is open
        if (palette && loaded) { msgs = r.msgs; renderBadge(); } else apply(r);
      } catch (e) { if (!loaded) { failed = true; renderFeed(); } }
      inflight = false;
    }
    timer = setTimeout(refresh, visible && !document.hidden ? FAST : SLOW);
  }

  function setKind(k, prefill) {
    kind = k;
    form.dataset.kind = k;
    document.querySelectorAll('[data-prompt]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.prompt === k)));
    $('#hypeWho')?.classList.toggle('hidden', k !== 'hype');
    if (k === 'hype') renderHype();
    if (prefill !== undefined) { text.value = prefill; renderCount(); text.focus(); text.setSelectionRange(text.value.length, text.value.length); }
  }

  async function post(ev) {
    ev.preventDefault();
    const t = text.value.trim();
    err.textContent = '';
    if (!t || sending) return;
    sending = true; renderCount(); send.textContent = 'Posting…';
    try {
      const r = await api('/chat', { text: t, kind });
      text.value = ''; setKind('text'); apply(r); markSeen();
      onPosted(send.getBoundingClientRect());
    } catch (e) { err.textContent = e.message; }
    sending = false; send.textContent = 'Post'; renderCount();
  }

  async function react(id, emoji, btn) {
    const m = msgs.find(x => x.id === id); if (!m) return;
    // Optimistic: flip it now, then take the server's version
    const r = m.reacts.find(x => x.e === emoji);
    if (r) { r.me = !r.me; r.n += r.me ? 1 : -1; if (!r.n) m.reacts = m.reacts.filter(x => x !== r); }
    else m.reacts.push({ e: emoji, n: 1, me: true });
    const added = m.reacts.some(x => x.e === emoji && x.me);
    palette = null; renderFeed();
    if (added && btn) onReact(btn.getBoundingClientRect());
    try { apply(await api('/chat/react', { id, emoji })); } catch (e) { refresh(); }
  }

  async function remove(id) {
    if (!confirm('Delete this post? This can’t be undone.')) return;
    msgs = msgs.filter(m => m.id !== id); renderFeed();
    try { apply(await api('/chat/delete', { id })); } catch (e) { alert(e.message); refresh(); }
  }

  // ---- wiring
  form?.addEventListener('submit', post);
  text?.addEventListener('input', () => { if (!text.value.trim() && kind !== 'text') setKind('text'); renderCount(); });
  text?.addEventListener('keydown', ev => { if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) form.requestSubmit(); });
  document.querySelector('.prompts')?.addEventListener('click', ev => {
    const b = ev.target.closest('[data-prompt]'); if (!b) return;
    const k = b.dataset.prompt;
    if (k === 'win') setKind('win', '🏆 ');
    else if (k === 'hype') setKind('hype', text.value.trim() ? text.value : '🙌 Shout-out to ');
    else setKind('text', '💃 See you on the floor tonight!');
  });
  $('#hypeWho')?.addEventListener('click', ev => {
    const b = ev.target.closest('[data-name]'); if (!b) return;
    setKind('hype', `🙌 Shout-out to ${b.dataset.name} for `);
  });
  feed?.addEventListener('click', ev => {
    const r = ev.target.closest('[data-react]'); if (r) { react(r.dataset.id, r.dataset.react, r); return; }
    const p = ev.target.closest('[data-pal]'); if (p) { palette = palette === p.dataset.pal ? null : p.dataset.pal; renderFeed(); feed.querySelector(`.palette .react`)?.focus(); return; }
    const d = ev.target.closest('[data-del]'); if (d) remove(d.dataset.del);
  });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && palette) { palette = null; renderFeed(); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && visible) refresh(); });
  setInterval(() => { if (visible && loaded && !palette) feed.querySelectorAll('time[datetime]').forEach(t => { t.textContent = ago(t.getAttribute('datetime')); }); }, 60000);

  if (text) { text.maxLength = maxLen; renderCount(); }
  renderFeed();

  return {
    start() { refresh(); },
    setVisible(v) {
      const was = visible; visible = v;
      if (v) { renderMission(); markSeen(); if (!was) refresh(); }
      else if (palette) { palette = null; renderFeed(); }
    },
    refreshMission: renderMission,
  };
}
