import { createStore } from './store.js';
import { WEDDING } from './config.js';
import {
  RSVP, GUEST_TYPES, INVITATION, STATUSES, EVENTS,
  summarise, alerts, duplicateNameMap, effectiveExpected, giftPending, matchesSearch, mergePatch, toCSV, normName,
} from './logic.js';

// ---------------------------------------------------------------- state
const S = {
  store: null, me: null, groups: [], guests: [], dup: new Map(),
  f: { q: '', group: '', subgroup: '', status: 'Active', rsvp: '', attention: false },
  reviewKind: 'all', busy: false,
};
const $app = document.getElementById('app');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = (v) => (v === null || v === undefined || v === '' ? '' : v);
const byId = (id) => S.guests.find((g) => g.id === id);
const groupOf = (name) => S.groups.find((g) => g.name === name);
const activeGroups = () => S.groups.filter((g) => g.active).sort((a, b) => a.sort - b.sort);

function toast(msg, bad) {
  const t = document.createElement('div');
  t.className = 'toast' + (bad ? ' bad' : '');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), bad ? 6000 : 2500);
}
async function act(fn, okMsg) {
  if (S.busy) return;
  S.busy = true;
  try { await fn(); if (okMsg) toast(okMsg); } catch (e) { console.error(e); toast(e.message || String(e), true); } finally { S.busy = false; }
}
function refreshDerived() { S.dup = duplicateNameMap(S.guests); }
function replaceGuest(g) { const i = S.guests.findIndex((x) => x.id === g.id); if (i >= 0) S.guests[i] = g; else S.guests.push(g); refreshDerived(); }

// ---------------------------------------------------------------- boot
async function boot() {
  $app.innerHTML = `<div class="center muted">Loading…</div>`;
  try {
    S.store = await createStore();
  } catch (e) {
    $app.innerHTML = `<div class="center"><p>Could not load the app (${esc(e.message)}). Check your internet connection and reload.</p></div>`;
    return;
  }
  S.store.onAuthChange((event) => {
    if (event === 'SIGNED_IN' && !S.me) start();
    if (event === 'SIGNED_OUT') { S.me = null; renderLogin(); }
  });
  start();
}
async function start() {
  if (S.starting) return;
  S.starting = true;
  try {
    const session = await S.store.session();
    if (!session) return renderLogin();
    S.me = await S.store.me();
    if (S.me?.notMember) return renderNotMember();
    await reload();
    route();
  } catch (e) {
    $app.innerHTML = `<div class="center"><p>Something went wrong loading the guest list: ${esc(e.message)}</p><button class="btn" onclick="location.reload()">Try again</button></div>`;
  } finally { S.starting = false; }
}
async function reload() {
  const { groups, guests } = await S.store.loadAll();
  S.groups = groups; S.guests = guests; refreshDerived();
}
window.addEventListener('hashchange', () => S.me && !S.me.notMember && route());
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible' && S.me && !S.me.notMember && !S.busy && !document.querySelector('form.dirty')) {
    try { await reload(); route(); } catch { /* offline: keep what we have */ }
  }
});

// ---------------------------------------------------------------- login
function renderLogin() {
  $app.innerHTML = `
  <div class="login">
    <h1>${esc(WEDDING.title)}</h1><p class="muted">${esc(WEDDING.subtitle)}</p>
    <form id="login" class="card">
      <label>Your email<input type="email" name="email" required autocomplete="email" inputmode="email"></label>
      <button class="btn primary">Email me a sign-in link</button>
      <div id="codebox" hidden>
        <p class="muted small">Open the link in the email on this device — or type the code from the email:</p>
        <label>Code<input name="code" inputmode="numeric" autocomplete="one-time-code"></label>
        <button type="button" id="verify" class="btn">Sign in with code</button>
      </div>
    </form>
  </div>`;
  const f = document.getElementById('login');
  f.onsubmit = (e) => { e.preventDefault(); act(async () => { await S.store.sendLink(f.email.value.trim()); document.getElementById('codebox').hidden = false; }, 'Email sent — check your inbox'); };
  document.getElementById('verify').onclick = () => act(() => S.store.verifyCode(f.email.value.trim(), f.code.value.trim()));
}
function renderNotMember() {
  $app.innerHTML = `<div class="login card"><h2>Not on the list yet</h2>
    <p>You're signed in as <b>${esc(S.me.email)}</b>, but this email hasn't been added to the family members list.</p>
    <p>Ask Das to add it under <i>More → Family members</i>, then reload.</p>
    <button class="btn" id="out">Sign out</button></div>`;
  document.getElementById('out').onclick = () => S.store.signOut();
}

// ---------------------------------------------------------------- router + shell
function route() {
  const [path, qs] = location.hash.replace(/^#\/?/, '').split('?');
  const params = new URLSearchParams(qs || '');
  const [page, id] = path.split('/');
  const pages = {
    '': dashboard, guests, guest: () => guestForm(id), new: () => guestForm(null, params),
    review, stays, invites, gifts, groups: groupsPage, members: membersPage, more,
  };
  if (page === 'guests' && params.get('group') !== null) { S.f.group = params.get('group'); S.f.subgroup = ''; }
  (pages[page] || dashboard)();
  window.scrollTo(0, 0);
}
function shell(title, body, { back } = {}) {
  const reviewCount = S.guests.filter((g) => g.status !== 'Removed' && (g.status !== 'Active' || (g.checks || []).length)).length;
  const tab = location.hash.split('/')[1]?.split('?')[0] || '';
  const on = (t) => (t === tab || (t === 'more' && ['stays', 'invites', 'gifts', 'groups', 'members', 'more'].includes(tab)) ? ' on' : '');
  $app.innerHTML = `
  ${S.store.demo ? `<div class="demo">Demo mode — made-up guests, saved only in this browser</div>` : ''}
  <header class="top">${back ? `<a class="back" href="${back}">‹</a>` : ''}<h1>${esc(title)}</h1></header>
  <main>${body}</main>
  <nav class="tabs">
    <a href="#/" class="${on('')}">Home</a>
    <a href="#/guests" class="${on('guests')}">Guests</a>
    <a href="#/review" class="${on('review')}">Review${reviewCount ? `<span class="badge">${reviewCount}</span>` : ''}</a>
    <a href="#/more" class="${on('more')}">More</a>
  </nav>`;
}

// ---------------------------------------------------------------- dashboard
function dashboard() {
  const all = summarise(S.guests);
  const tile = (label, val, sub = '') => `<div class="tile"><div class="v">${val}</div><div class="l">${label}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>`;
  const rows = activeGroups().map((gr) => {
    const s = summarise(S.guests.filter((g) => g.group_name === gr.name));
    return `<tr><td><a href="#/guests?group=${encodeURIComponent(gr.name)}">${esc(gr.name)}</a></td><td>${s.entries}</td><td>${s.invited}</td><td>${s.expected}${s.expectedUnknown ? `<span class="muted"> +?${s.expectedUnknown}</span>` : ''}</td><td>${s.confirmed}</td><td>${s.toReview + s.onHold || ''}</td></tr>`;
  }).join('');
  const ev = EVENTS.map(([k, l]) => `<tr><td>${l}</td><td>${all.events[k]}</td></tr>`).join('');
  shell(WEDDING.title, `
    <p class="muted center small">${esc(WEDDING.subtitle)}</p>
    <div class="tiles">
      ${tile('Invited people', all.invited, `${all.entries} entries`)}
      ${tile('Expected', all.expected, all.expectedUnknown ? `${all.expectedUnknown} entries unknown` : '')}
      ${tile('Confirmed', all.confirmed)}
      ${tile('Invitations pending', all.invitationPending)}
    </div>
    ${all.toReview + all.onHold + all.withChecks ? `<a class="card alert" href="#/review"><b>${all.toReview}</b> to review · <b>${all.onHold}</b> on hold · <b>${all.withChecks}</b> with checks →</a>` : ''}
    <h2>Stays (expected people)</h2>
    <div class="tiles">${tile('Local', all.local)}${tile('Hotel', all.hotel)}${tile('Home guests', all.home)}${tile('Outstation, no hotel', all.outstation)}</div>
    <h2>Return gifts</h2>
    <div class="tiles three">${tile('Planned', all.giftPlanned)}${tile('Given', all.giftGiven)}${tile('Pending', all.giftPending)}</div>
    <h2>Groups</h2>
    <div class="scroll"><table class="grid"><thead><tr><th>Group</th><th>Entries</th><th>Invited</th><th>Expected</th><th>Conf.</th><th>Review</th></tr></thead>
    <tbody>${rows}</tbody><tfoot><tr><td>Total</td><td>${all.entries}</td><td>${all.invited}</td><td>${all.expected}</td><td>${all.confirmed}</td><td>${all.toReview + all.onHold || ''}</td></tr></tfoot></table></div>
    <h2>Event counts</h2><table class="grid"><tbody>${ev}</tbody></table>
    <p class="muted small">Only "Active" entries are counted. Declined guests stay in invited but not expected; "Do not invite" counts nowhere.</p>`);
}

// ---------------------------------------------------------------- guest list
function filtered() {
  const f = S.f;
  return S.guests.filter((g) =>
    (f.status === 'All' ? g.status !== 'Removed' : g.status === f.status) &&
    (!f.group || g.group_name === f.group) &&
    (!f.subgroup || (g.subgroup || '') === f.subgroup) &&
    (!f.rsvp || g.rsvp === f.rsvp) &&
    (!f.attention || alerts(g, S.dup).length || (g.checks || []).length) &&
    matchesSearch(g, f.q));
}
function guests() {
  const f = S.f;
  const gr = groupOf(f.group);
  const subs = gr ? [...new Set([...(gr.subgroups || []), ...S.guests.filter((g) => g.group_name === gr.name && g.subgroup).map((g) => g.subgroup)])] : [];
  const opt = (vals, cur, all = 'All') => `<option value="">${all}</option>` + vals.map((v) => `<option ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join('');
  shell('Guests', `
    <div class="filters">
      <input id="q" type="search" placeholder="Search name, city, notes…" value="${esc(f.q)}">
      <div class="row">
        <select id="fg">${opt(activeGroups().map((g) => g.name), f.group, 'All groups')}</select>
        ${subs.length ? `<select id="fs">${opt(subs, f.subgroup, 'All subgroups')}</select>` : ''}
      </div>
      <div class="row">
        <select id="fst">${['Active', 'To review', 'On hold', 'Removed', 'All'].map((s) => `<option ${s === f.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
        <select id="fr">${opt(RSVP, f.rsvp, 'Any RSVP')}</select>
        <label class="chk"><input type="checkbox" id="fa" ${f.attention ? 'checked' : ''}>Needs attention</label>
      </div>
    </div>
    <div class="row between"><span id="count" class="muted small"></span>
      <span><button class="btn small" id="csv">Download CSV</button> <a class="btn small primary" href="#/new${f.group ? '?group=' + encodeURIComponent(f.group) : ''}">+ Add</a></span></div>
    <ul id="list" class="list"></ul>`);
  const draw = () => {
    const rows = filtered();
    document.getElementById('count').textContent = `${rows.length} entries · ${summarise(rows).invited} invited`;
    document.getElementById('list').innerHTML = rows.slice(0, 400).map(guestRow).join('') +
      (rows.length > 400 ? `<li class="muted center">Showing 400 of ${rows.length} — search or filter to narrow down</li>` : '') +
      (!rows.length ? `<li class="muted center">No guests match.</li>` : '');
  };
  draw();
  const on = (id, ev, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(ev, fn); };
  on('q', 'input', (e) => { f.q = e.target.value; draw(); });
  on('fg', 'change', (e) => { f.group = e.target.value; f.subgroup = ''; guests(); });
  on('fs', 'change', (e) => { f.subgroup = e.target.value; draw(); });
  on('fst', 'change', (e) => { f.status = e.target.value; draw(); });
  on('fr', 'change', (e) => { f.rsvp = e.target.value; draw(); });
  on('fa', 'change', (e) => { f.attention = e.target.checked; draw(); });
  on('csv', 'click', () => download(`guests-${new Date().toISOString().slice(0, 10)}.csv`, toCSV(filtered())));
}
function guestRow(g) {
  const a = alerts(g, S.dup);
  const ex = effectiveExpected(g);
  const rs = g.rsvp && g.rsvp !== 'Not contacted' ? `<span class="chip r-${g.rsvp.replace(/\s/g, '')}">${esc(g.rsvp)}</span>` : '';
  const st = g.status !== 'Active' ? `<span class="chip s">${esc(g.status)}</span>` : '';
  return `<li class="${g.rsvp === 'Not attending' || g.rsvp === 'Do not invite' ? 'declined' : ''}"><a href="#/guest/${encodeURIComponent(g.id)}">
    <div class="nm">${esc(g.name)}${g.entry_type === 'Placeholder' ? ' <span class="chip">placeholder</span>' : ''}</div>
    <div class="meta">${esc(g.group_name)}${g.subgroup ? ' · ' + esc(g.subgroup) : ''}</div>
    <div class="nums">${n(g.invited) === '' ? '–' : g.invited} inv · ${ex === null ? '?' : ex} exp ${rs}${st}${a.length || (g.checks || []).length ? `<span class="dot" title="${esc([...a, ...(g.checks || [])].join('; '))}">!</span>` : ''}</div>
  </a></li>`;
}
function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------------------------------------------------------------- guest form
const FIELDS_INT = ['invited', 'expected', 'gift_planned', 'gift_given', 'rooms', ...EVENTS.map(([k]) => k)];
async function guestForm(id, params) {
  const isNew = !id;
  const g = isNew ? { group_name: params?.get('group') || activeGroups()[0]?.name, status: 'Active', entry_type: 'Guest', rsvp: 'Not contacted', invitation_status: 'Pending', checks: [], sources: [], manav_names: [] } : byId(decodeURIComponent(id));
  if (!g) return shell('Not found', `<p>This guest no longer exists.</p>`, { back: '#/guests' });
  const sel = (name, vals, cur, blank) => `<select name="${name}">${blank ? `<option value="">${blank}</option>` : ''}${vals.map((v) => `<option ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
  const num = (name, label) => `<label>${label}<input type="number" min="0" inputmode="numeric" name="${name}" value="${esc(n(g[name]))}"></label>`;
  const txt = (name, label, type = 'text') => `<label>${label}<input type="${type}" name="${name}" value="${esc(n(g[name]))}"></label>`;
  const gr = groupOf(g.group_name);
  const a = isNew ? [] : alerts(g, S.dup);
  shell(isNew ? 'Add guest' : g.name, `
  <form id="gf" class="form">
    ${a.length ? `<div class="card warn">${a.map(esc).join(' · ')}</div>` : ''}
    ${(g.checks || []).length || g.recommendation ? `<div class="card alert">${(g.checks || []).map(esc).join('<br>')}${g.recommendation ? `<br><b>${esc(g.recommendation)}</b>` : ''}<br><a href="#/review">Resolve in Review →</a></div>` : ''}
    <fieldset><legend>Guest</legend>
      <label>Name<input name="name" required value="${esc(n(g.name))}"></label>
      <div class="two">
        <label>Group${sel('group_name', activeGroups().map((x) => x.name), g.group_name)}</label>
        <label>Subgroup<input name="subgroup" list="subs" value="${esc(n(g.subgroup))}"><datalist id="subs">${(gr?.subgroups || []).map((s) => `<option value="${esc(s)}">`).join('')}</datalist></label>
      </div>
      <div class="two"><label>Status${sel('status', STATUSES, g.status)}</label><label>Entry${sel('entry_type', ['Guest', 'Placeholder'], g.entry_type)}</label></div>
    </fieldset>
    <fieldset><legend>Count & RSVP</legend>
      <div class="two">${num('invited', 'Invited people')}${num('expected', 'Expected (blank = unknown)')}</div>
      <div class="two"><label>RSVP${sel('rsvp', RSVP, g.rsvp)}</label><label>Invitation${sel('invitation_status', INVITATION, g.invitation_status)}</label></div>
    </fieldset>
    <fieldset><legend>Contact</legend>
      ${txt('mobile', 'Mobile', 'tel')}
      ${g.source_phone && !g.mobile ? `<p class="small muted">Number found in old list: ${esc(g.source_phone)} <button type="button" class="btn small" id="usephone">Use it</button></p>` : ''}
      <div class="two">${txt('city', 'City / area')}${txt('invited_by', 'Invited by')}</div>
    </fieldset>
    <fieldset><legend>Events (people attending)</legend><div class="four">${EVENTS.map(([k, l]) => num(k, l)).join('')}</div></fieldset>
    <fieldset><legend>Stay</legend>
      <label>Guest type${sel('guest_type', GUEST_TYPES, g.guest_type, '—')}</label>
      ${txt('stay_name', 'Hotel / home name')}
      <div class="two">${txt('check_in', 'Check-in', 'date')}${txt('check_out', 'Check-out', 'date')}</div>
      <div class="two">${num('rooms', 'Rooms')}${txt('pickup', 'Pickup')}</div>
      ${txt('arrival', 'Arrival details')}
    </fieldset>
    <fieldset><legend>Return gift</legend><div class="two">${num('gift_planned', 'Planned')}${num('gift_given', 'Given')}</div>
      <p class="small muted">Pending: ${giftPending(g)}</p></fieldset>
    <fieldset><legend>Notes</legend><textarea name="notes" rows="3">${esc(n(g.notes))}</textarea></fieldset>
    ${!isNew ? `<details class="card small"><summary>Where this came from</summary>
      <p>${(g.sources || []).map(esc).join('<br>') || '—'}</p>
      ${(g.manav_names || []).length ? `<p>On Manav's list as: ${g.manav_names.map(esc).join(', ')}</p>` : ''}
      <p class="muted">ID ${esc(g.id)}${g.updated_by ? ` · last edit ${esc(g.updated_by)}` : ''}</p>
      <div id="hist"></div></details>` : ''}
    <div class="savebar"><button class="btn primary">${isNew ? 'Add guest' : 'Save'}</button></div>
  </form>`, { back: '#/guests' });
  const form = document.getElementById('gf');
  form.addEventListener('input', () => form.classList.add('dirty'));
  form.group_name.addEventListener('change', () => {
    const subs = groupOf(form.group_name.value)?.subgroups || [];
    document.getElementById('subs').innerHTML = subs.map((s) => `<option value="${esc(s)}">`).join('');
  });
  document.getElementById('usephone')?.addEventListener('click', () => { form.mobile.value = g.source_phone; form.classList.add('dirty'); });
  form.onsubmit = (e) => {
    e.preventDefault();
    const patch = {};
    for (const el of form.elements) {
      if (!el.name) continue;
      let v = el.value.trim();
      if (FIELDS_INT.includes(el.name)) v = v === '' ? null : Math.max(0, parseInt(v, 10));
      else if (v === '' && !['name', 'group_name', 'status', 'entry_type', 'rsvp', 'invitation_status'].includes(el.name)) v = null;
      patch[el.name] = v;
    }
    act(async () => {
      const saved = isNew ? await S.store.addGuest(patch) : await S.store.updateGuest(g.id, patch);
      replaceGuest(saved);
      form.classList.remove('dirty');
      location.hash = isNew ? '#/guests' : `#/guest/${encodeURIComponent(saved.id)}`;
      if (!isNew) route();
    }, isNew ? 'Guest added' : 'Saved');
  };
  if (!isNew) {
    S.store.history(g.id).then((h) => {
      const el = document.getElementById('hist');
      if (!el || !h.length) return;
      el.innerHTML = '<p><b>History</b></p>' + h.map((x) => `<p class="small">${new Date(x.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} · ${esc(x.by_email || '')}<br>${esc(x.action === 'update' ? Object.entries(x.changes || {}).map(([k, v]) => `${k}: ${fmt(v.from)} → ${fmt(v.to)}`).join('; ') : x.action)}</p>`).join('');
    }).catch(() => {});
  }
}
const fmt = (v) => (v === null || v === undefined || v === '' ? '—' : Array.isArray(v) ? v.join(', ') || '—' : String(v));

// ---------------------------------------------------------------- review
const KINDS = [
  ['all', 'All'],
  ['counted', 'Counted elsewhere'],
  ['manav', 'New from Manav'],
  ['likely', 'Likely matches'],
  ['dupe', 'Possible duplicates'],
  ['hold', 'On hold'],
];
function kindOf(g) {
  const c = (g.checks || []).join(' ');
  if (g.status === 'On hold') return 'hold';
  if (/Counted-elsewhere/.test(c)) return 'counted';
  if (/New from Manav/.test(c) || (g.status === 'To review' && (g.sources || []).some((s) => s.startsWith('Manav')))) return 'manav';
  if (/Likely same as Manav/.test(c)) return 'likely';
  return 'dupe';
}
function reviewItems() {
  return S.guests.filter((g) => g.status !== 'Removed' && (g.status !== 'Active' || (g.checks || []).length));
}
function review() {
  const items = reviewItems();
  const count = (k) => (k === 'all' ? items.length : items.filter((g) => kindOf(g) === k).length);
  const shown = items.filter((g) => S.reviewKind === 'all' || kindOf(g) === S.reviewKind);
  shell('Review', `
    <p class="small muted">Decide each item once. Nothing here counts toward totals until you keep it.</p>
    <div class="chips">${KINDS.map(([k, l]) => `<button class="chipbtn ${S.reviewKind === k ? 'on' : ''}" data-kind="${k}">${l} ${count(k)}</button>`).join('')}</div>
    <ul class="cards">${shown.slice(0, 150).map(reviewCard).join('') || '<li class="muted center">Nothing left here 🎉</li>'}</ul>
    ${shown.length > 150 ? `<p class="muted center">Showing 150 of ${shown.length}</p>` : ''}`);
  $app.querySelectorAll('[data-kind]').forEach((b) => (b.onclick = () => { S.reviewKind = b.dataset.kind; review(); }));
  $app.querySelectorAll('[data-act]').forEach((b) => (b.onclick = () => reviewAction(b.dataset.act, b.dataset.id, b.dataset.arg)));
}
function reviewCard(g) {
  const k = kindOf(g);
  const likely = (g.checks || []).map((c) => c.match(/Likely same as Manav-list "(.+)"/)).find(Boolean);
  const btn = (a, label, cls = '', arg = '') => `<button class="btn small ${cls}" data-act="${a}" data-id="${esc(g.id)}" data-arg="${esc(arg)}">${label}</button>`;
  let actions;
  if (k === 'likely') actions = btn('same', 'Yes, same person', 'primary') + btn('different', `No — add "${esc(likely?.[1] || '')}" separately`, '', likely?.[1] || '');
  else if (g.status === 'Active') actions = btn('clear', 'Checked — fine', 'primary') + btn('merge', 'Merge into…') + btn('remove', 'Remove', 'danger');
  else actions = btn('keep', 'Keep', /keep/i.test(g.recommendation || '') || !g.recommendation ? 'primary' : '') +
    btn('remove', 'Remove', /remove/i.test(g.recommendation || '') ? 'primary danger' : 'danger') +
    btn('merge', 'Merge into…') + (g.status !== 'On hold' ? btn('hold', 'Hold') : '');
  return `<li class="card">
    <div class="row between"><a href="#/guest/${encodeURIComponent(g.id)}" class="nm">${esc(g.name)}</a><span class="chip s">${esc(g.status)}</span></div>
    <div class="meta">${esc(g.group_name)}${g.subgroup ? ' · ' + esc(g.subgroup) : ''}${(g.manav_names || []).length ? ` · Manav: ${g.manav_names.map(esc).join(', ')}` : ''}</div>
    ${(g.checks || []).length ? `<div class="small">${g.checks.map(esc).join('<br>')}</div>` : ''}
    ${g.recommendation ? `<div class="small rec">${esc(g.recommendation)}</div>` : ''}
    ${g.notes ? `<div class="small muted">${esc(g.notes)}</div>` : ''}
    <div class="small muted">${(g.sources || []).map(esc).join(' · ')}</div>
    <div class="actions">${actions}</div>
    <div class="mergebox" id="mb-${esc(g.id)}" hidden></div>
  </li>`;
}
function reviewAction(a, id, arg) {
  const g = byId(id);
  const save = (patch, msg) => act(async () => { replaceGuest(await S.store.updateGuest(id, patch)); review(); }, msg);
  const dropCheck = (re) => (g.checks || []).filter((c) => !re.test(c));
  if (a === 'keep') return save({ status: 'Active', checks: dropCheck(/Counted-elsewhere|New from Manav/) }, 'Kept');
  if (a === 'remove') return save({ status: 'Removed', checks: [] }, 'Removed');
  if (a === 'hold') return save({ status: 'On hold' }, 'On hold');
  if (a === 'clear') return save({ checks: [] }, 'Marked as checked');
  if (a === 'same') return save({ checks: dropCheck(/Likely same as Manav/) }, 'Confirmed');
  if (a === 'different') {
    return act(async () => {
      const added = await S.store.addGuest({ name: titleCase(arg), group_name: g.group_name, subgroup: g.subgroup, status: 'To review', checks: ['New from Manav list — approve to add'], sources: (g.sources || []).filter((s) => s.startsWith('Manav')), manav_names: [arg], notes: `Split from "${g.name}" (${g.id}) — not the same person` });
      replaceGuest(added);
      replaceGuest(await S.store.updateGuest(id, { checks: dropCheck(/Likely same as Manav/), manav_names: (g.manav_names || []).filter((m) => m !== arg) }));
      review();
    }, 'Added as a separate guest to review');
  }
  if (a === 'merge') {
    const box = document.getElementById('mb-' + id);
    box.hidden = false;
    box.innerHTML = `<input type="search" placeholder="Search the guest to merge into…"><ul class="list mini"></ul>`;
    const inp = box.querySelector('input'); const ul = box.querySelector('ul');
    const hint = (g.recommendation || '').match(/\b([A-Z]{1,2}\d{1,3})\b/);
    const draw = () => {
      const q = inp.value.trim();
      const hits = S.guests.filter((x) => x.id !== id && x.status !== 'Removed' && (q ? matchesSearch(x, q) : hint && (x.sources || []).includes('Saravni ' + hint[1])) ).slice(0, 8);
      ul.innerHTML = hits.map((x) => `<li><button class="btn small" data-into="${esc(x.id)}">${esc(x.name)} · ${esc(x.group_name)}</button></li>`).join('') || '<li class="muted small">Type a name</li>';
      ul.querySelectorAll('[data-into]').forEach((b) => (b.onclick = () => act(async () => {
        const into = byId(b.dataset.into);
        replaceGuest(await S.store.updateGuest(into.id, mergePatch(into, g)));
        replaceGuest(await S.store.updateGuest(id, { status: 'Removed', checks: [], notes: [g.notes, `Merged into "${into.name}" (${into.id})`].filter(Boolean).join('\n') }));
        review();
      }, `Merged into ${into_name(b.dataset.into)}`)));
    };
    inp.oninput = draw; draw(); inp.focus();
  }
}
const into_name = (id) => byId(id)?.name || id;
const titleCase = (s) => (s === s.toUpperCase() || s === s.toLowerCase() ? s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : s);

// ---------------------------------------------------------------- stays / invitations / gifts
function stays() {
  const rows = S.guests.filter((g) => g.status === 'Active' && (g.guest_type === 'Hotel' || g.guest_type === 'Home guest') && g.rsvp !== 'Not attending' && g.rsvp !== 'Do not invite');
  const by = {};
  for (const g of rows) (by[g.stay_name || '— Not arranged yet'] ||= []).push(g);
  const keys = Object.keys(by).sort((a, b) => (a.startsWith('—') ? -1 : b.startsWith('—') ? 1 : a.localeCompare(b)));
  shell('Hotel & home stays', keys.map((k) => `<h2>${esc(k)} <span class="muted small">${by[k].reduce((s, g) => s + (effectiveExpected(g) ?? 0), 0)} people${by[k].some((g) => g.rooms) ? ` · ${by[k].reduce((s, g) => s + (g.rooms || 0), 0)} rooms` : ''}</span></h2>
    <ul class="list">${by[k].map((g) => `<li><a href="#/guest/${encodeURIComponent(g.id)}"><div class="nm">${esc(g.name)} <span class="chip">${esc(g.guest_type)}</span></div>
    <div class="meta">${[g.check_in && `In ${g.check_in}`, g.check_out && `Out ${g.check_out}`, g.arrival, g.pickup && `Pickup: ${g.pickup}`].filter(Boolean).map(esc).join(' · ') || 'No dates yet'}</div></a></li>`).join('')}</ul>`).join('') || '<p class="muted">No hotel or home guests yet. Set "Guest type" on a guest to add them here.</p>', { back: '#/more' });
}
function invites() {
  const rows = S.guests.filter((g) => g.status === 'Active' && g.rsvp !== 'Do not invite');
  const pending = rows.filter((g) => g.invitation_status === 'Pending');
  shell('Invitations', `<p class="muted small">${pending.length} of ${rows.length} still pending. Change the status right here.</p>
    <input id="iq" type="search" placeholder="Search…">
    <ul class="list" id="il"></ul>`, { back: '#/more' });
  const draw = () => {
    const q = document.getElementById('iq').value;
    document.getElementById('il').innerHTML = pending.filter((g) => matchesSearch(g, q)).slice(0, 300).map((g) => `<li class="inline"><div><div class="nm">${esc(g.name)}</div><div class="meta">${esc(g.group_name)}</div></div>
      <select data-inv="${esc(g.id)}">${INVITATION.map((v) => `<option ${v === g.invitation_status ? 'selected' : ''}>${v}</option>`).join('')}</select></li>`).join('');
    document.querySelectorAll('[data-inv]').forEach((s) => (s.onchange = () => act(async () => { replaceGuest(await S.store.updateGuest(s.dataset.inv, { invitation_status: s.value })); }, 'Updated')));
  };
  document.getElementById('iq').oninput = draw; draw();
}
function gifts() {
  const rows = S.guests.filter((g) => g.status !== 'Removed' && (g.gift_planned || g.gift_given));
  const s = summarise(S.guests);
  shell('Return gifts', `<div class="tiles three"><div class="tile"><div class="v">${s.giftPlanned}</div><div class="l">Planned</div></div><div class="tile"><div class="v">${s.giftGiven}</div><div class="l">Given</div></div><div class="tile"><div class="v">${s.giftPending}</div><div class="l">Pending</div></div></div>
    <p class="muted small">Gifts don't depend on attendance. Set "Planned" on a guest to list them here.</p>
    <ul class="list">${rows.map((g) => `<li class="inline"><div><div class="nm">${esc(g.name)}</div><div class="meta">${esc(g.group_name)} · planned ${n(g.gift_planned) || 0}</div></div>
    <span class="stepper"><button class="btn small" data-gift="${esc(g.id)}" data-d="-1">−</button><b>${g.gift_given || 0}</b><button class="btn small" data-gift="${esc(g.id)}" data-d="1">+</button></span></li>`).join('')}</ul>`, { back: '#/more' });
  document.querySelectorAll('[data-gift]').forEach((b) => (b.onclick = () => {
    const g = byId(b.dataset.gift);
    act(async () => { replaceGuest(await S.store.updateGuest(g.id, { gift_given: Math.max(0, (g.gift_given || 0) + Number(b.dataset.d)) })); gifts(); });
  }));
}

// ---------------------------------------------------------------- more / groups / members
function more() {
  shell('More', `<ul class="list menu">
    <li><a href="#/stays">Hotel & home stays</a></li>
    <li><a href="#/invites">Invitations</a></li>
    <li><a href="#/gifts">Return gifts</a></li>
    <li><a href="#/groups">Groups & subgroups</a></li>
    ${S.me?.role === 'admin' ? '<li><a href="#/members">Family members (who can sign in)</a></li>' : ''}
  </ul>
  <p class="muted small">Signed in as ${esc(S.me?.name || '')} (${esc(S.me?.email || '')})</p>
  <button class="btn" id="out">Sign out</button>`);
  document.getElementById('out').onclick = () => S.store.signOut();
}
function groupsPage() {
  const all = [...S.groups].sort((a, b) => a.sort - b.sort);
  shell('Groups & subgroups', `<p class="muted small">Subgroups: one per line. Inactive groups are hidden and left out of totals; their guests are kept.</p>
    ${all.map((gr, i) => `<form class="card grp" data-name="${esc(gr.name)}">
      <div class="two"><label>Group name<input name="name" value="${esc(gr.name)}" required></label><label>Order<input name="sort" type="number" value="${gr.sort}"></label></div>
      <label>Subgroups<textarea name="subgroups" rows="${Math.min(6, (gr.subgroups || []).length + 1)}">${esc((gr.subgroups || []).join('\n'))}</textarea></label>
      <div class="row between"><label class="chk"><input type="checkbox" name="active" ${gr.active ? 'checked' : ''}>Active</label>
      <span class="muted small">${S.guests.filter((g) => g.group_name === gr.name && g.status !== 'Removed').length} guests</span><button class="btn small primary">Save</button></div>
    </form>`).join('')}
    <form class="card" id="newgrp"><label>New group name<input name="name" required></label><button class="btn primary">Add group</button></form>`, { back: '#/more' });
  document.querySelectorAll('form.grp').forEach((f) => (f.onsubmit = (e) => {
    e.preventDefault();
    const patch = { name: f.name.value.trim(), sort: Number(f.sort.value) || 100, active: f.active.checked, subgroups: f.subgroups.value.split('\n').map((s) => s.trim()).filter(Boolean) };
    act(async () => { await S.store.updateGroup(f.dataset.name, patch); await reload(); groupsPage(); }, 'Group saved');
  }));
  document.getElementById('newgrp').onsubmit = (e) => {
    e.preventDefault();
    const name = e.target.name.value.trim();
    if (S.groups.some((g) => normName(g.name) === normName(name))) return toast('That group already exists', true);
    act(async () => { await S.store.addGroup({ name, sort: Math.max(0, ...S.groups.map((g) => g.sort)) + 1, active: true, subgroups: [] }); await reload(); groupsPage(); }, 'Group added');
  };
}
async function membersPage() {
  if (S.me?.role !== 'admin') return more();
  const list = await S.store.members();
  shell('Family members', `<p class="muted small">People on this list can sign in with their email and edit everything. Every change is recorded with their email.</p>
    <ul class="list">${list.map((m) => `<li class="inline"><div><div class="nm">${esc(m.name)}</div><div class="meta">${esc(m.email)} · ${esc(m.role)}</div></div>
      ${m.email !== S.me.email ? `<button class="btn small danger" data-rm="${esc(m.email)}">Remove</button>` : ''}</li>`).join('')}</ul>
    <form class="card" id="addm"><label>Name<input name="name" required></label><label>Email<input name="email" type="email" required></label>
      <label>Role<select name="role"><option value="editor">Editor (can edit guests)</option><option value="admin">Admin (can also add people)</option></select></label>
      <button class="btn primary">Add member</button></form>`, { back: '#/more' });
  document.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => confirm(`Remove ${b.dataset.rm}?`) && act(async () => { await S.store.removeMember(b.dataset.rm); membersPage(); }, 'Removed')));
  document.getElementById('addm').onsubmit = (e) => {
    e.preventDefault(); const f = e.target;
    act(async () => { await S.store.addMember({ name: f.name.value.trim(), email: f.email.value.trim().toLowerCase(), role: f.role.value }); membersPage(); }, 'Member added — they can now sign in');
  };
}

boot();
