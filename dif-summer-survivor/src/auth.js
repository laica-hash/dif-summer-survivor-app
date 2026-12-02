import { getUser, login, logout, handleAuthCallback, acceptInvite, updateUser, requestPasswordRecovery, refreshSession } from '@netlify/identity';

export const STAR = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7.1L12 17.3 5.8 21l1.6-7.1L2 9.2l7.1-.6z"/></svg>';
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function api(path, body) {
  try { await refreshSession(); } catch (e) { /* session may already be fresh */ }
  const res = await fetch('/api' + path, {
    method: body ? 'POST' : 'GET',
    credentials: 'same-origin',
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch (e) { /* non-JSON */ }
  if (!res.ok) { const err = new Error(data.error || 'Something went wrong'); err.status = res.status; throw err; }
  return data;
}

export async function signOut() { try { await logout(); } catch (e) {} location.reload(); }

// The Dance It Forward logo: the animated neon version on the dark member pages,
// the still version in a dark tile on the light staff page (the logo is white, so it needs a dark backing).
const LOGO_ANIM = '<img class="auth-logo" src="/img/dif-logo-animated.svg" alt="Dance it Forward Studios" width="896" height="560">';
const LOGO_TILE = '<span class="logo-tile big"><img src="/img/dif-logo.png" alt="Dance it Forward Studios"></span>';

// Renders the login / invite / password screens into `root`; resolves with the signed-in user.
export async function ensureUser(root) {
  let cb = null;
  try { cb = await handleAuthCallback(); } catch (e) { cb = { type: 'error', message: e.message }; }

  if (cb?.type === 'invite' && cb.token) {
    return new Promise(resolve => {
      root.innerHTML = `${LOGO_ANIM}<div class="auth card"><img class="photo" src="/img/couple.jpg" alt="Two members dancing and laughing at Dance It Forward" style="aspect-ratio:4/3;object-position:50% 35%;margin-bottom:16px"><h2>WELCOME TO THE SUMMER</h2>
        <p>Set up your Summer Survivor login.</p>
        <form id="f"><label class="lbl" for="nm">Your name on the leaderboard</label><input type="text" id="nm" required maxlength="60" autocomplete="name">
        <label class="lbl" for="pw">Choose a password</label><input type="password" id="pw" required minlength="8" autocomplete="new-password">
        <p class="err" id="e" role="alert"></p><button class="btn primary" type="submit">Let's dance</button></form></div>`;
      root.querySelector('#f').addEventListener('submit', async ev => {
        ev.preventDefault();
        const name = root.querySelector('#nm').value.trim(), pw = root.querySelector('#pw').value;
        try {
          await acceptInvite(cb.token, pw);
          try { await updateUser({ data: { full_name: name } }); } catch (e) {}
          history.replaceState(null, '', location.pathname);
          resolve(await getUser());
        } catch (e) { root.querySelector('#e').textContent = e.message || 'That link may have expired. Ask the studio for a new invite.'; }
      });
    });
  }

  if (cb?.type === 'recovery') {
    return new Promise(resolve => {
      root.innerHTML = `${root.dataset.context === 'staff' ? '' : LOGO_ANIM}<div class="auth card"><h2>NEW PASSWORD</h2>
        <form id="f"><label class="lbl" for="pw">New password</label><input type="password" id="pw" required minlength="8" autocomplete="new-password">
        <p class="err" id="e" role="alert"></p><button class="btn primary" type="submit">Save password</button></form></div>`;
      root.querySelector('#f').addEventListener('submit', async ev => {
        ev.preventDefault();
        try { await updateUser({ password: root.querySelector('#pw').value }); history.replaceState(null, '', location.pathname); resolve(await getUser()); }
        catch (e) { root.querySelector('#e').textContent = e.message || 'Could not save that password.'; }
      });
    });
  }

  const existing = await getUser();
  if (existing) return existing;

  const staffPage = root.dataset.context === 'staff';
  return new Promise(resolve => {
    root.innerHTML = `<div class="signin">
      ${staffPage ? '' : '<div class="signin-photo" role="img" aria-label="Members dancing under the Dance It Forward neon sign"></div>'}
      <div class="signin-hero">${staffPage ? LOGO_TILE : LOGO_ANIM.replace('auth-logo', 'signin-logo')}<span class="eyebrow" style="color:var(--accent)">${staffPage ? 'Team sign in' : 'Members sign in'}</span>
        <div class="signin-title"><span class="big">SUMMER</span><span class="script">Survivor</span></div>
        <p class="sub" style="margin:0">${staffPage ? 'Staff control for Summer Survivor.' : 'Mon 21 Dec – Wed 27 Jan · 20 stars and you’ve survived the summer'}</p></div>
      <form id="f" class="card signin-card" novalidate>
        <label class="lbl" for="em">Email</label><input type="email" id="em" required autocomplete="email" inputmode="email" placeholder="you@example.com">
        <label class="lbl" for="pw">Password</label><input type="password" id="pw" required autocomplete="current-password">
        <p class="err" id="e" role="alert"></p>
        <button class="btn primary" type="submit" style="width:100%">${staffPage ? 'Sign in' : 'Sign in to my star map'}</button>
        <button class="link" type="button" id="fg" style="width:100%">Forgot password?</button>
        <p class="sub" style="margin:8px 0 0;text-align:center">${staffPage ? 'Need access? Ask Nicola.' : 'Not in yet? Ask the studio for your invite. It arrives by email.'}</p>
      </form></div>`;
    const e = root.querySelector('#e');
    root.querySelector('#f').addEventListener('submit', async ev => {
      ev.preventDefault();
      if (!root.querySelector('#em').value.trim() || !root.querySelector('#pw').value) { e.textContent = 'Enter your email and password.'; return; }
      try { resolve(await login(root.querySelector('#em').value.trim(), root.querySelector('#pw').value)); }
      catch (err) { e.textContent = 'That email and password don’t match. Try again or reset your password.'; }
    });
    root.querySelector('#fg').addEventListener('click', async () => {
      const em = root.querySelector('#em').value.trim();
      if (!em) { e.textContent = 'Type your email first, then tap Forgot password.'; return; }
      try { await requestPasswordRecovery(em); e.textContent = 'Check your inbox for a reset link.'; }
      catch (err) { e.textContent = 'Couldn’t send a reset email. Check the address.'; }
    });
  });
}
