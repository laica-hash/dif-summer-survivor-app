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
      let busy = false;
      root.querySelector('#f').addEventListener('submit', async ev => {
        ev.preventDefault();
        if (busy) return;   // iPhones can send the form twice (keyboard ✓ + button); the 2nd try would hit a used link
        const name = root.querySelector('#nm').value.trim(), pw = root.querySelector('#pw').value;
        const box = root.querySelector('#e'), btn = root.querySelector('#f button[type=submit]');
        if (!name) { box.textContent = 'Add your name for the leaderboard.'; return; }
        if (pw.length < 8) { box.textContent = 'Choose a password with at least 8 characters.'; return; }
        busy = true; btn.disabled = true; btn.textContent = 'Setting up…'; box.textContent = '';
        const done = async () => {
          try { await updateUser({ data: { full_name: name } }); } catch (e) {}
          history.replaceState(null, '', location.pathname);
          resolve(await getUser());
        };
        try {
          await acceptInvite(cb.token, pw);
          await done();
        } catch (e) {
          // If the password did get saved (e.g. an earlier tap went through), they're signed in: just carry on
          try { if (await getUser()) { await done(); return; } } catch (x) {}
          busy = false; btn.disabled = false; btn.textContent = 'Let’s dance';
          // "User not found" = this invite link was already used, or a newer invite replaced it
          const m = String(e?.message || '').toLowerCase();
          if (m.includes('not found') || m.includes('expired') || m.includes('invalid')) {
            box.innerHTML = 'This invite link has already been used, or a newer invite replaced it.<br><br><b>Already chose a password?</b> <a href="/" style="color:var(--gold)">Sign in here</a> (or tap “Forgot password?” there).<br><b>Haven’t yet?</b> Open the <b>newest</b> invite email from Netlify, or ask the studio to resend it.';
          } else box.textContent = e.message || 'That link may have expired. Ask the studio for a new invite.';
        }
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

  // Just signed up at /join: sign them in with the password they chose there (read once, then forgotten)
  let handoff = null;
  try { handoff = JSON.parse(sessionStorage.getItem('ss-join') || 'null'); sessionStorage.removeItem('ss-join'); } catch (e) {}
  if (handoff?.email && handoff?.pw && root.dataset.context !== 'staff') {
    try { try { await logout(); } catch (e) {} return await login(handoff.email, handoff.pw); } catch (e) { /* fall through to the sign-in form */ }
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
        <p class="sub" style="margin:8px 0 0;text-align:center">${staffPage ? 'Need access? Ask Nicola.' : 'Not in yet? <a href="/join" style="color:var(--gold)">Register here</a> and choose your password.'}</p>
      </form></div>`;
    const e = root.querySelector('#e');
    root.querySelector('#f').addEventListener('submit', async ev => {
      ev.preventDefault();
      if (!root.querySelector('#em').value.trim() || !root.querySelector('#pw').value) { e.textContent = 'Enter your email and password.'; return; }
      // Phones often autocapitalise or add a space, so tidy the email before signing in
      const email = root.querySelector('#em').value.trim().toLowerCase();
      try { resolve(await login(email, root.querySelector('#pw').value)); }
      catch (err) {
        const m = String(err?.message || '').toLowerCase();
        e.textContent = m.includes('not confirmed') || m.includes('confirm')
          ? 'You haven’t finished setting up your login yet. Go to summersurvivor.netlify.app/join, use this email and choose a password.'
          : m.includes('fetch') || m.includes('network') || m.includes('timeout')
            ? 'Couldn’t connect. Check your internet and try again.'
            : 'That password doesn’t match this email. Tap “Forgot password?” below to set a new one.';
      }
    });
    root.querySelector('#fg').addEventListener('click', async () => {
      const em = root.querySelector('#em').value.trim().toLowerCase();
      if (!em) { e.textContent = 'Type your email first, then tap Forgot password.'; return; }
      try { await requestPasswordRecovery(em); e.textContent = 'Check your inbox (and spam) for a reset link. It comes from Netlify.'; }
      catch (err) { e.textContent = 'Couldn’t send a reset email. Check the address.'; }
    });
  });
}
