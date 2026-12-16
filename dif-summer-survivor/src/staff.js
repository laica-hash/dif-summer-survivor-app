import { ensureUser, api, esc, STAR, signOut } from './auth.js';
import { createChat } from './chat.js';

const $ = (s) => document.querySelector(s);
let R = null;        // roster payload
let openKey = null;
const writing = new Set();

const isDay = (k) => k.startsWith('d');
function eventMeta(key) {
  for (const w of R.season) {
    if ('w' + w.n === key) return { label: 'Week ' + w.n + ' mission', stars: w.missionStars, week: w };
    for (const d of w.days) if (d.key === key) return { label: d.label, stars: d.stars, week: w, day: d };
  }
}
const statusOf = (m, key) => isDay(key) ? (m.days[key] || null) : (m.missions[key] ? 'confirmed' : null);

function counts(key) {
  let c = 0, p = 0;
  for (const m of R.members) { const s = statusOf(m, key); if (s === 'confirmed') c++; else if (s === 'pending') p++; }
  return { c, p };
}

function renderLog() {
  $('#weeks').innerHTML = R.season.map(w => {
    const now = w.days.some(d => d.date === R.today), mk = 'w' + w.n, mc = counts(mk);
    return `<div class="week${now ? ' now' : ''}"><div class="wk"><span class="eyebrow">Week ${w.n}</span><span>${w.range}</span></div><div class="cells">` +
      w.days.map(d => { const k = counts(d.key); return `<button class="tile${d.stars > 1 ? ' bonus' : ''}${d.date === R.today ? ' today' : ''}" data-key="${d.key}"><span class="t">${esc(d.label)}</span><span class="v">${k.c} / ${R.members.length}</span><span class="c">${k.p ? k.p + ' pending · ' : ''}${d.stars} star${d.stars > 1 ? 's' : ''}</span></button>`; }).join('') +
      `<button class="tile mission" data-key="${mk}"><span class="t">Mission +${w.missionStars}</span><span class="v">${mc.c} / ${R.members.length}</span><span class="c">${esc(R.info.missions?.[mk]?.title || 'Untitled')}</span></button></div></div>`;
  }).join('');
  const pend = R.members.reduce((n, m) => n + Object.values(m.days).filter(s => s === 'pending').length, 0);
  $('#pendAll').textContent = pend ? pend + ' member ticks waiting for confirmation' : 'No ticks waiting for confirmation';
  const t = R.tonight, el = $('#staffTonight');
  if (el) {
    el.classList.toggle('hidden', !t);
    if (t) el.innerHTML = `<span class="eyebrow">${t.date === R.today ? 'Coming tonight' : 'Coming to the next class'} · ${esc(t.label)}</span><b>${t.count} ${t.count === 1 ? 'Survivor has' : 'Survivors have'} said they’re coming</b>` +
      (t.count ? `<span class="sub">${t.going.map(esc).join(', ')}${t.count > t.going.length ? ' and ' + (t.count - t.going.length) + ' more' : ''}</span>` : '<span class="sub">Nobody yet. A studio post in Survivor Chat usually gets things moving.</span>');
  }
}

function renderBoard() {
  const rows = R.members.slice().sort((a, b) => b.stars - a.stars || b.classes - a.classes || a.reachedAt - b.reachedAt || a.name.localeCompare(b.name));
  const tally = {}, surv = {}; let none = 0;
  const planCount = {}; let unreg = 0, resigned = 0;
  for (const m of R.members) if (m.resign2027) resigned++;
  for (const m of R.members) { if (m.registered) planCount[m.plan] = (planCount[m.plan] || 0) + 1; else unreg++; }
  for (const m of R.members) { if (m.size) { tally[m.size] = (tally[m.size] || 0) + 1; if (m.stars >= 20) surv[m.size] = (surv[m.size] || 0) + 1; } else none++; }
  // Couples sharing a login: the partner gets a singlet too, and earns it with the shared stars
  for (const m of R.members) if (m.partnerSize) { tally[m.partnerSize] = (tally[m.partnerSize] || 0) + 1; if (m.stars >= 20) surv[m.partnerSize] = (surv[m.partnerSize] || 0) + 1; }
  const order = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'];
  $('#sizes').innerHTML = `<h2 style="font-size:26px;line-height:30px">SINGLET SIZES</h2><div class="sizes">` +
    order.filter(z => tally[z]).map(z => `<span class="tag" style="font-size:13px;padding:6px 12px">${z} · ${tally[z]}${surv[z] ? ' (' + surv[z] + ' earned)' : ''}</span>`).join('') +
    `</div><p class="sub" style="margin:10px 0 0">Registration and sizes close Sun 20 Dec, so this list is final from 21 Dec. Place the singlet order by <b style="color:var(--accent)">Wed 6 Jan</b>. “Earned” = already at 20 stars.</p>` +
    `<h2 style="font-size:26px;line-height:30px;margin-top:18px">REGISTRATIONS</h2><div class="sizes">` +
    (R.plans || []).map(p => `<span class="tag" style="font-size:13px;padding:6px 12px">${esc(p.label)} · ${planCount[p.id] || 0}</span>`).join('') +
    `</div><p class="sub" style="margin:10px 0 0">${unreg} invited but not registered yet · <b style="color:var(--accent)">${resigned} signed up for 2027</b> with price locked to 1 March.</p>`;
  const sel = 'min-height:40px;font:14px var(--sans);background:var(--s3);color:var(--ink);border:1px solid var(--border);border-radius:8px;padding:0 8px';
  $('#board').innerHTML = rows.length ? rows.map((p, i) => {
    // Invited people who haven't accepted yet have no name, so show their email instead
    const shown = p.name && p.name !== 'Member' ? p.name : p.email;
    return `<div class="row srow"><span class="rank">${i + 1}</span>
      <div class="who"><div class="line"><span class="name">${esc(shown)}</span><span class="row-tags">${p.stars >= 20 ? '<span class="badge">Survivor</span>' : ''}${p.registered ? '' : '<span class="tag">Not registered</span>'}${p.partnerName ? `<span class="tag">👫 + ${esc(p.partnerName)}</span>` : ''}${p.resign2027 ? '<span class="tag">2027 ✓</span>' : ''}</span></div>
        <span class="sub">${p.classes} classes${p.pending ? ' · ' + p.pending + ' stars pending' : ''}${shown !== p.email ? ' · ' + esc(p.email) : ''}</span></div>
      <span class="pts">${p.stars}${STAR}</span>
      <div class="staff-ctrls">
        <label class="sub">Singlet <select data-size-for="${p.id}" aria-label="Singlet size for ${esc(shown)}" style="${sel}"><option value="">—</option>${order.map(z => `<option${p.size === z ? ' selected' : ''}>${z}</option>`).join('')}</select></label>
        ${p.partnerName ? `<label class="sub">${esc(p.partnerName)}’s singlet <select data-psize-for="${p.id}" aria-label="Singlet size for ${esc(p.partnerName)}" style="${sel}"><option value="">—</option>${order.map(z => `<option${p.partnerSize === z ? ' selected' : ''}>${z}</option>`).join('')}</select></label>` : ''}
        <label class="sub">Plan <select data-plan-for="${p.id}" aria-label="Plan for ${esc(shown)}" style="${sel}"><option value="">—</option>${(R.plans || []).map(pl => `<option value="${pl.id}"${p.plan === pl.id ? ' selected' : ''}>${esc(pl.label)}</option>`).join('')}</select></label>
        ${p.registered ? `<label class="sub solo-tick" title="Tick once their membership is set up in Mindbody"><input type="checkbox" data-memb-for="${p.id}"${p.membershipDone ? ' checked' : ''} aria-label="${esc(shown)} membership set up">Membership ✓</label>` : ''}
        <label class="sub solo-tick" title="Solo dancers can pair up as dance buddies"><input type="checkbox" data-solo-for="${p.id}"${p.solo ? ' checked' : ''} aria-label="${esc(shown)} is dancing solo">Solo${p.buddy ? ` · 👯 ${esc(p.buddy)}` : ''}</label>
      </div></div>`;
  }).join('')
    : '<p class="sub">No members yet. Invite them from Netlify Identity.</p>';
}

function renderSheet() {
  if (!openKey) return;
  const meta = eventMeta(openKey), day = isDay(openKey);
  $('#shEyebrow').textContent = (day ? meta.stars + ' star' + (meta.stars > 1 ? 's' : '') + ' each' : '+' + meta.stars + ' stars each') + ' · week ' + meta.week.n;
  $('#shTitle').textContent = meta.label.toUpperCase();
  const q = $('#shSearch').value.trim().toLowerCase();
  const order = { pending: 0, null: 1, confirmed: 2, rejected: 3 };
  const list = R.members.filter(m => !q || m.name.toLowerCase().includes(q))
    .sort((a, b) => (order[statusOf(a, openKey)] - order[statusOf(b, openKey)]) || a.name.localeCompare(b.name));
  const { c, p } = counts(openKey);
  $('#shCount').textContent = c + ' / ' + R.members.length + (day ? ' attended' : ' completed') + (p ? ' · ' + p + ' pending' : '');
  $('#confirmAll').classList.toggle('hidden', !day || !p);
  $('#shList').innerHTML = list.length ? list.map(m => {
    const s = statusOf(m, openKey);
    return `<div class="mrow"><label style="display:flex;align-items:center;gap:12px;flex:1 1 200px;cursor:pointer;min-height:44px">
      <input type="checkbox" data-id="${m.id}" ${s === 'confirmed' ? 'checked' : ''} ${writing.has(m.id) ? 'disabled' : ''}><span class="nm">${esc(m.name)}</span></label>
      ${s === 'pending' ? '<span class="tag">Claimed</span><button class="btn small" data-reject="' + m.id + '">Not matched</button>' : ''}
      ${s === 'rejected' ? '<span class="sub">Not matched</span>' : ''}</div>`;
  }).join('') : '<p class="sub">No members match.</p>';
}

async function setStatus(id, value) {
  const m = R.members.find(x => x.id === id); if (!m) return;
  writing.add(id); renderSheet();
  try {
    const r = await api('/admin/set', { userId: id, key: openKey, value });
    m.days = r.days || {}; m.missions = r.missions || {};
    recalc(m);
  } catch (e) { $('#shErr').textContent = e.message; }
  writing.delete(id); renderSheet(); renderLog(); renderBoard();
}
function recalc(m) {
  let stars = 0, classes = 0, pending = 0, reachedAt = -1, i = 0;
  for (const w of R.season) {
    for (const d of w.days) { const s = m.days[d.key]; if (s === 'confirmed') { stars += d.stars; classes++; reachedAt = i; } else if (s === 'pending') pending += d.stars; i++; }
    if (m.missions['w' + w.n]) { stars += w.missionStars; reachedAt = i; } i++;
  }
  Object.assign(m, { stars, classes, pending, reachedAt });
}

function renderInfo() {
  const c = R.info.classes || {}, ms = R.info.missions || {}, sky = R.info.sky || {};
  $('#infoForm').innerHTML = supabaseCard() + `<div class="card settings-card" style="margin-bottom:12px"><h2 style="font-size:26px;line-height:30px">APP SETTINGS</h2>
      <label class="lbl" for="announce">Announcement banner <span class="sub">(shown at the top of every member’s app · leave empty to hide)</span></label>
      <textarea id="announce" maxlength="200" placeholder="e.g. No class Wed 30 Dec. Happy New Year! 🎆">${esc(R.info.announce)}</textarea>
      <label class="lbl" for="prize">🎁 Ultimate prize <span class="sub">(secret: only members who have registered can see it · leave empty to hide)</span></label>
      <textarea id="prize" maxlength="300" placeholder="e.g. A $150 studio voucher + 3 months free upgrade to Exclusive">${esc(R.info.prize)}</textarea>
      <label class="lbl">💳 Mindbody membership links <span class="sub">(after registering, members see the link for the plan they picked, until you tick “Membership ✓” for them on the Leaderboard)</span></label>
      ${(R.plans || []).map(p => `<label class="sub" for="pl-${p.id}" style="display:block;margin:6px 0 2px">${esc(p.name || p.label)} (${esc(p.price)})</label><input type="url" id="pl-${p.id}" data-plink="${p.id}" placeholder="Paste the ${esc(p.name || p.label)} link from Mindbody" value="${esc(R.info.planLinks?.[p.id] || "")}">`).join("")}
      <label class="check-row"><input type="checkbox" id="buddiesOn"${R.info.buddies || R.info.buddiesEnv ? ' checked' : ''}${R.info.buddiesEnv ? ' disabled' : ''}>
        <span><b>Dance buddies</b><span class="sub">${R.info.buddiesEnv ? 'Switched on in Netlify (SURVIVOR_BUDDIES). Remove that setting to control it here.' : 'Solo dancers can pair up as practice buddies and earn the Dynamic Duo badge. Tick “Solo” next to each solo dancer in the Members list. Only they see it; off = nobody does.'}</span></span></label></div>` +
    R.season.map(w => `<div class="card" style="margin-bottom:12px"><h2 style="font-size:26px;line-height:30px">WEEK ${w.n} · ${w.range}</h2>
      <label class="lbl" for="sky-w${w.n}">Star map name <span class="sub">(the constellation’s name)</span></label><input type="text" id="sky-w${w.n}" data-sky="w${w.n}" value="${esc(sky['w' + w.n])}" maxlength="40" style="margin-bottom:12px">
      <div class="grid2">` +
    w.days.map(d => `<div><div class="eyebrow" style="color:var(--accent)">${esc(d.label)} · ${d.stars} star${d.stars > 1 ? 's' : ''}</div>
      <label class="lbl" for="${d.key}-n">Class</label><input type="text" id="${d.key}-n" data-f="${d.key}.name" value="${esc(c[d.key]?.name)}" maxlength="120">
      <label class="lbl" for="${d.key}-t">Time</label><input type="text" id="${d.key}-t" data-f="${d.key}.time" value="${esc(c[d.key]?.time)}" maxlength="40">
      <label class="lbl" for="${d.key}-i">Instructor</label><input type="text" id="${d.key}-i" data-f="${d.key}.instructor" value="${esc(c[d.key]?.instructor)}" maxlength="60">
      <label class="lbl" for="${d.key}-a">About (optional)</label><textarea id="${d.key}-a" data-f="${d.key}.about" maxlength="400">${esc(c[d.key]?.about)}</textarea></div>`).join('') +
    `<div><div class="eyebrow" style="color:var(--accent)">Mission · +${w.missionStars} stars · shown from Monday</div>
      <label class="lbl" for="w${w.n}-t">Title</label><input type="text" id="w${w.n}-t" data-m="w${w.n}.title" value="${esc(ms['w' + w.n]?.title)}" maxlength="120">
      <label class="lbl" for="w${w.n}-a">What they do</label><textarea id="w${w.n}-a" data-m="w${w.n}.about" maxlength="400">${esc(ms['w' + w.n]?.about)}</textarea></div></div></div>`).join('');
}
async function saveInfo() {
  const out = { classes: {}, missions: {}, sky: {}, announce: $('#announce').value.trim(), prize: $('#prize').value.trim(), planLinks: Object.fromEntries([...document.querySelectorAll('[data-plink]')].map(el => [el.dataset.plink, el.value.trim()])), buddies: $('#buddiesOn').checked && !R.info.buddiesEnv };
  document.querySelectorAll('[data-sky]').forEach(el => { out.sky[el.dataset.sky] = el.value.trim(); });
  document.querySelectorAll('[data-f]').forEach(el => { const [k, f] = el.dataset.f.split('.'); (out.classes[k] ||= {})[f] = el.value.trim(); });
  document.querySelectorAll('[data-m]').forEach(el => { const [k, f] = el.dataset.m.split('.'); (out.missions[k] ||= {})[f] = el.value.trim(); });
  $('#saveInfo').disabled = true; $('#infoMsg').textContent = 'Saving…';
  try { const r = await api('/admin/info', out); R.info = r.info; $('#infoMsg').textContent = 'Saved ✅ Links, prize, banner and buddies apply now. Classes and missions show when each week unlocks.'; renderLog(); }
  catch (e) { $('#infoMsg').textContent = e.message; }
  $('#saveInfo').disabled = false;
}

function openSheet(key) { openKey = key; $('#shSearch').value = ''; $('#shErr').textContent = ''; $('#ov').classList.add('open'); $('#ov').setAttribute('aria-hidden', 'false'); renderSheet(); $('#shClose').focus(); }
function closeSheet() { const k = openKey; openKey = null; $('#ov').classList.remove('open'); $('#ov').setAttribute('aria-hidden', 'true'); const b = k && document.querySelector(`[data-key="${k}"]`); if (b) b.focus(); }

async function load() { R = await api('/admin/roster'); R.members.forEach(recalc); renderLog(); renderBoard(); renderInfo(); renderJoins(); }

// ----- Join requests from summersurvivor.netlify.app/join -----
let showDeclined = false;
const STAGES = [['signed', 'Signed up'], ['invited', 'Invite sent'], ['loggedin', 'Logged in'], ['registered', 'Registered'], ['danced', 'Dancing']];
const STAGE_HINT = {
  signed: 'Waiting for you to approve',
  invited: 'Hasn’t set up their login yet. Easiest fix: ask them to go to summersurvivor.netlify.app/join, use this same email and choose a password. (Or tap Resend invite for a Netlify email.)',
  loggedin: 'Logged in but hasn’t confirmed registration (plan + singlet) yet',
  registered: 'All set. No classes yet',
  danced: 'Coming to class 💃',
};
const jWhen = (iso) => { try { return new Date(iso).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } };
function renderJoins() {
  const all = R.joins || [];
  const pend = all.filter(j => j.status === 'pending'), live = all.filter(j => j.status === 'approved'), declined = all.filter(j => j.status === 'declined');
  const badge = $('#joinBadge'); badge.textContent = pend.length; badge.classList.toggle('hidden', !pend.length);
  const count = (id) => all.filter(j => j.stage === id).length;
  const memberTag = (j) => j.member === 'yes' ? '<span class="tag">Says they’re a member</span>' : j.member === 'no' ? '<span class="tag">New to DIF</span>' : '';
  const who = (j) => `<div class="jwho"><div class="line"><span class="name">${esc(j.name)}</span><span class="row-tags">${memberTag(j)}${j.again ? '<span class="tag">Asked again</span>' : ''}</span></div>
      <span class="sub">${esc(j.email)}${j.phone ? ' · ' + esc(j.phone) : ''} · signed up ${esc(jWhen(j.at))}</span></div>`;
  const steps = (j) => {
    const at = STAGES.findIndex(s => s[0] === j.stage);
    const extra = j.stage === 'danced' ? ` · ${j.classes} class${j.classes === 1 ? '' : 'es'}${j.claimed ? ' (+' + j.claimed + ' to confirm)' : ''} · ${j.stars}★` : j.stage === 'registered' && j.plan ? ` · ${esc(planLabel(j.plan))}${j.size ? ' · ' + esc(j.size) : ''}` : '';
    return `<div class="jprog"><ol class="jsteps" aria-label="Progress: ${esc(STAGES[at]?.[1] || '')}">${STAGES.map((s, i) => `<li class="${i < at ? 'js-done' : i === at ? 'js-now' : ''}"><span>${s[1]}</span></li>`).join('')}</ol>
      <span class="sub jhint${j.stage === 'invited' || j.stage === 'loggedin' ? ' nudge' : ''}">${STAGE_HINT[j.stage] || ''}${extra}</span></div>`;
  };
  $('#joins').innerHTML = `<div class="jhead"><h2 style="font-size:26px;line-height:30px;margin:0">SIGN-UPS</h2>
      <button class="btn small" id="joinCsv" type="button"${all.length ? '' : ' disabled'}>⬇ Download spreadsheet</button></div>
    <p class="sub" style="margin:6px 0 10px">Everyone who registered at <b>summersurvivor.netlify.app/join</b>. They choose a password there and go straight in, so there’s nothing to approve. Follow their progress here, and tap <b>Remove</b> for anyone who shouldn’t be in.</p>
    <div class="funnel"><span class="tag"><b>${all.length - declined.length}</b> total</span>${STAGES.map(s => `<span class="tag"><b>${count(s[0])}</b> ${s[0] === 'signed' ? 'to approve' : s[1]}</span>`).join('')}</div>
    <p class="err" id="joinErr" role="alert"></p>
    ${pend.length ? `<h3 class="jsub">Waiting for approval <span class="tab-badge" style="position:static;display:inline-block">${pend.length}</span></h3>` : ''}
    ${pend.length ? pend.map(j => `<div class="jrow">${who(j)}<div class="jbtns"><button class="btn primary small" data-join="approve" data-email="${esc(j.email)}">Approve</button><button class="btn small" data-join="decline" data-email="${esc(j.email)}">Decline</button><button class="link jremove" data-join="remove" data-email="${esc(j.email)}" title="Delete this sign-up (and their login, unless they are staff)">Remove</button></div></div>`).join('') : ''}
    ${live.length ? `<h3 class="jsub">Progress</h3>` + live.map(j => `<div class="jrow">${who(j)}${steps(j)}<div class="jbtns jbtns-rm">${j.stage === "invited" ? `<button class="btn small" data-join="resend" data-email="${esc(j.email)}" title="Send them a fresh invite email">Resend invite</button>` : ""}<button class="link jremove" data-join="remove" data-email="${esc(j.email)}" title="Delete this sign-up (and their login, unless they are staff)">Remove</button></div></div>`).join('') : ''}
    ${declined.length ? `<button class="link" id="joinDeclined" type="button" style="margin-top:10px">${showDeclined ? 'Hide' : 'Show'} declined (${declined.length})</button>` +
      (showDeclined ? declined.map(j => `<div class="jrow">${who(j)}<div class="jbtns"><span class="sub">✕ Declined${j.by ? ' by ' + esc(j.by) : ''}</span><button class="link" data-join="undo" data-email="${esc(j.email)}">Undo</button><button class="link jremove" data-join="remove" data-email="${esc(j.email)}" title="Delete this sign-up (and their login, unless they are staff)">Remove</button></div></div>`).join('') : '') : ''}`;
}
const planLabel = (id) => (R.plans || []).find(p => p.id === id)?.label || id;
function downloadJoins() {
  const label = Object.fromEntries(STAGES);
  const rows = [['Name', 'Email', 'Mobile', 'Current member?', 'Signed up', 'Status', 'Progress', 'Plan', 'Singlet', 'Classes attended', 'Stars', 'Approved/declined by']];
  for (const j of R.joins || []) rows.push([j.name, j.email, j.phone || '', j.member === 'yes' ? 'Yes' : j.member === 'no' ? 'No' : '', jWhen(j.at), { pending: 'Waiting for approval', approved: 'Approved', declined: 'Declined' }[j.status] || j.status,
    j.stage === 'declined' ? 'Declined' : label[j.stage] || '', j.plan ? planLabel(j.plan) : '', j.size || '', j.classes || 0, j.stars || 0, j.by || '']);
  const cell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? '"' + s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""') + '"' : s; };
  const csv = '\uFEFF' + rows.map(r => r.map(cell).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `summer-survivor-signups-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function joinAct(action, email, btn) {
  if (action === 'decline' && !confirm(`Decline ${email}? They won’t get a login.`)) return;
  if (action === 'remove' && !confirm(`Remove ${email} completely?\n\nThis deletes their sign-up, and their Summer Survivor login and stars if they have one (staff logins are never deleted). This can’t be undone.`)) return;
  btn.disabled = true; btn.textContent = action === 'approve' || action === 'resend' ? 'Sending…' : '…';
  try {
    const r = await api('/admin/join', { email, action });
    await load();
    if (action === 'approve' && r.join?.result === 'exists') $('#joinErr').textContent = `${email} already had a login, so Netlify didn’t send a new invite. Tap “Resend invite”, or ask them to use “Forgot password?” on the sign-in page.`;
    if (action === 'resend') { $('#joinErr').textContent = r.result === 'confirmed' ? `${email} already set a password. Ask them to sign in, or tap “Forgot password?” on the sign-in page.` : `Fresh invite sent to ${email}. Ask them to check spam/promotions and use the newest email.`; }
    if (action === 'remove') $('#joinErr').textContent = r.keptStaff ? `Removed the sign-up. ${email} is a staff login, so the login was kept.` : `Removed ${email}${r.removedLogin ? ' and their login' : ''}.`;
  }
  catch (e) { renderJoins(); $('#joinErr').textContent = e.message; }
}

(async function init() {
  const user = await ensureUser($('#auth'));
  if (!user) return;
  $('#auth').innerHTML = '';
  $('#out').classList.remove('hidden'); $('#out').addEventListener('click', signOut);
  try { await load(); $('#app').classList.remove('hidden'); }
  catch (e) {
    $('#auth').innerHTML = `<div class="auth card"><h2>STAFF ONLY</h2><p>${e.status === 403 ? 'Your login doesn’t have the staff role yet. Nicola adds it in Netlify Identity; log out and back in afterwards.' : esc(e.message)}</p><a class="btn primary" href="/" style="display:inline-flex;align-items:center;text-decoration:none">Go to member view</a></div>`;
    return;
  }
  const chat = createChat({ getNames: () => (R ? R.members.filter(m => m.registered).map(m => m.name) : []) });
  document.querySelector('nav.tabs').addEventListener('click', ev => {
    const b = ev.target.closest('button[data-view]'); if (!b) return;
    for (const v of ['log', 'board', 'info', 'chat']) { $('#view-' + v).classList.toggle('hidden', v !== b.dataset.view); $('#tab-' + v).setAttribute('aria-selected', String(v === b.dataset.view)); }
    chat.setVisible(b.dataset.view === 'chat');
  });
  $('#refresh').addEventListener('click', () => load().catch(e => alertMsg(e)));
  $('#weeks').addEventListener('click', ev => { const b = ev.target.closest('[data-key]'); if (b) openSheet(b.dataset.key); });
  $('#shList').addEventListener('change', ev => {
    const cb = ev.target; if (!cb.dataset?.id || !openKey) return;
    setStatus(cb.dataset.id, isDay(openKey) ? (cb.checked ? 'confirmed' : null) : cb.checked);
  });
  $('#shList').addEventListener('click', ev => { const b = ev.target.closest('[data-reject]'); if (b) setStatus(b.dataset.reject, 'rejected'); });
  $('#confirmAll').addEventListener('click', async () => {
    const ids = R.members.filter(m => statusOf(m, openKey) === 'pending').map(m => m.id);
    for (const id of ids) await setStatus(id, 'confirmed');
  });
  $('#shSearch').addEventListener('input', renderSheet);
  $('#shClose').addEventListener('click', closeSheet);
  $('#ov').addEventListener('click', ev => { if (ev.target.id === 'ov') closeSheet(); });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && openKey) closeSheet(); });
  $('#saveInfo').addEventListener('click', saveInfo);
  $('#joins').addEventListener('click', ev => {
    if (ev.target.closest('#joinDeclined')) { showDeclined = !showDeclined; renderJoins(); return; }
    if (ev.target.closest('#joinCsv')) { downloadJoins(); return; }
    const b = ev.target.closest('[data-join]'); if (b) joinAct(b.dataset.join, b.dataset.email, b);
  });
  $('#board').addEventListener('change', async ev => {
    const s = ev.target;
    if (s.dataset?.membFor) {
      const m = R.members.find(x => x.id === s.dataset.membFor); if (!m) return;
      s.disabled = true;
      try { const r = await api('/admin/membership', { userId: m.id, done: s.checked }); m.membershipDone = r.membershipDone; }
      catch (e) { $('#pendAll').textContent = e.message; }
      renderBoard(); return;
    }
    if (s.dataset?.soloFor) {
      const m = R.members.find(x => x.id === s.dataset.soloFor); if (!m) return;
      if (!s.checked && m.buddy && !confirm(`${m.name} is paired with ${m.buddy}. Unticking solo ends that pairing. Continue?`)) { s.checked = true; return; }
      s.disabled = true;
      try { const r = await api('/admin/solo', { userId: m.id, solo: s.checked }); m.solo = r.solo; if (!r.solo) { const was = m.buddy; m.buddy = null; const other = R.members.find(x => x.name === was && x.buddy === m.name); if (other) other.buddy = null; } }
      catch (e) { $('#pendAll').textContent = e.message; }
      renderBoard(); return;
    }
    const id = s.dataset?.sizeFor || s.dataset?.planFor || s.dataset?.psizeFor; if (!id) return;
    const m = R.members.find(x => x.id === id); if (!m) return;
    s.disabled = true;
    const body = s.dataset.sizeFor ? { userId: id, size: s.value || null } : s.dataset.psizeFor ? { userId: id, partnerSize: s.value || null } : { userId: id, plan: s.value || null };
    try { const r = await api('/admin/size', body); m.size = r.size; m.plan = r.plan; m.partnerSize = r.partnerSize; }
    catch (e) { $('#pendAll').textContent = e.message; }
    renderBoard();
  });
})();
function alertMsg(e) { $('#pendAll').textContent = e.message; }

// ----- Supabase copy (DIF pipeline dashboard project, "summer_survivor" section) -----
function supabaseCard() {
  const on = !!R.supabase;
  return `<div class="card" id="sbCard" style="margin-bottom:12px"><div class="jhead"><h2 style="font-size:26px;line-height:30px;margin:0">SUPABASE</h2>
      <span class="tag">${on ? '✅ Connected' : 'Not connected'}</span></div>
    <p class="sub" style="margin:8px 0 10px">${on
      ? 'Everything is copied automatically: people and their login activity, registrations, stars, classes, missions, badges, chat, RSVPs, sign-ups and settings. It goes to the <b>summer_survivor</b> section of the DIF pipeline dashboard database. Use the button once to copy everything that existed before it was connected.'
      : 'Add <b>SUPABASE_SERVICE_KEY</b> (marked as secret) in Netlify → Environment variables, then redeploy, to copy all Summer Survivor data to Supabase.'}</p>
    ${on ? '<button class="btn small" id="sbSync" type="button">Copy everything to Supabase now</button> <span class="sub" id="sbMsg" role="status"></span>' : ''}</div>`;
}
document.addEventListener('click', async ev => {
  const b = ev.target.closest('#sbSync'); if (!b) return;
  const msg = $('#sbMsg'); b.disabled = true; msg.textContent = 'Copying…';
  try { const r = await api('/admin/supabase-sync', {}); msg.textContent = `✅ Copied ${r.users} people, ${r.logins ?? 0} login records, ${r.signups} sign-ups, ${r.chat ?? 0} chat posts and ${r.rsvps ?? 0} RSVPs.`; }
  catch (e) { msg.textContent = '⚠️ ' + e.message; }
  b.disabled = false;
});
