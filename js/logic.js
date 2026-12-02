// Pure rules for the guest list: no network, no page. Tested in tests/logic.test.mjs.

export const RSVP = ['Not contacted', 'Awaiting response', 'Likely attending', 'Confirmed', 'Not attending', 'Do not invite'];
export const GUEST_TYPES = ['Local', 'Hotel', 'Home guest', 'Outstation without hotel'];
export const INVITATION = ['Pending', 'Hand delivered', 'Digital sent', 'Couriered'];
export const STATUSES = ['Active', 'To review', 'On hold', 'Removed'];
export const EVENTS = [
  ['ev_home', 'Home functions', 'inv_home'],
  ['ev_sangeet', 'Sangeet 9 Feb', 'inv_sangeet'],
  ['ev_wedding', 'Wedding 10 Feb', 'inv_wedding'],
  ['ev_reception', 'Reception', 'inv_reception'],
];

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

/** Only Active rows count toward totals. "To review", "On hold" and "Removed" never do. */
export const counts = (g) => g.status === 'Active';

/** Invited people: zero if "Do not invite". Declined guests still count as invited. */
export function effectiveInvited(g) {
  if (!counts(g) || g.rsvp === 'Do not invite') return 0;
  return num(g.invited) ?? 0;
}

/** Expected people: blank (null) when unknown; zero if declined or not invited. */
export function effectiveExpected(g) {
  if (!counts(g)) return 0;
  if (g.rsvp === 'Not attending' || g.rsvp === 'Do not invite') return 0;
  return num(g.expected);
}

export function confirmedPeople(g) {
  if (!counts(g) || g.rsvp !== 'Confirmed') return 0;
  return num(g.expected) ?? 0;
}

export function giftPending(g) {
  if (g.status === 'Removed') return 0;
  return Math.max(0, (num(g.gift_planned) ?? 0) - (num(g.gift_given) ?? 0));
}

const declined = (g) => g.rsvp === 'Not attending' || g.rsvp === 'Do not invite';

export function normName(s) {
  return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Warnings shown on a guest. `dupNames` is a Map of normalised name -> count among Active rows. */
export function alerts(g, dupNames) {
  if (g.status === 'Removed') return [];
  const out = [];
  if (g.status === 'Active' && g.entry_type !== 'Placeholder') {
    if (num(g.invited) === null && g.rsvp !== 'Do not invite') out.push('Invited count missing');
    if (num(g.expected) === null && !declined(g)) out.push('Expected unknown');
    if (!g.guest_type && !declined(g)) out.push('Guest type missing');
  }
  if (num(g.expected) !== null && num(g.invited) !== null && num(g.expected) > num(g.invited)) out.push('Expected more than invited');
  if ((g.guest_type === 'Hotel' || g.guest_type === 'Home guest') && !g.stay_name && !declined(g)) out.push('Stay not arranged');
  if ((num(g.gift_given) ?? 0) > (num(g.gift_planned) ?? 0) && num(g.gift_given)) out.push('Gift over plan');
  if (dupNames && g.status === 'Active' && (dupNames.get(normName(g.name)) || 0) > 1) out.push('Same name appears twice');
  return out;
}

export function duplicateNameMap(guests) {
  const m = new Map();
  for (const g of guests) if (g.status === 'Active') m.set(normName(g.name), (m.get(normName(g.name)) || 0) + 1);
  return m;
}

/** Totals for a set of guests (one group, or everyone). */
export function summarise(guests) {
  const s = {
    entries: 0, invited: 0, expected: 0, confirmed: 0, expectedUnknown: 0,
    local: 0, hotel: 0, home: 0, outstation: 0,
    giftPlanned: 0, giftGiven: 0, giftPending: 0, invitationPending: 0,
    toReview: 0, onHold: 0, withChecks: 0,
    events: Object.fromEntries(EVENTS.map(([k]) => [k, 0])),
    eventInvited: Object.fromEntries(EVENTS.map(([k]) => [k, 0])),
    eventEntries: Object.fromEntries(EVENTS.map(([k]) => [k, 0])),
  };
  for (const g of guests) {
    if (g.status === 'To review') s.toReview++;
    if (g.status === 'On hold') s.onHold++;
    if (g.status !== 'Removed' && (g.checks || []).length) s.withChecks++;
    if (g.status !== 'Removed') {
      s.giftPlanned += num(g.gift_planned) ?? 0;
      s.giftGiven += num(g.gift_given) ?? 0;
      s.giftPending += giftPending(g);
    }
    if (!counts(g)) continue;
    s.entries++;
    s.invited += effectiveInvited(g);
    const ex = effectiveExpected(g);
    if (ex === null) s.expectedUnknown++;
    else {
      s.expected += ex;
      if (g.guest_type === 'Local') s.local += ex;
      if (g.guest_type === 'Hotel') s.hotel += ex;
      if (g.guest_type === 'Home guest') s.home += ex;
      if (g.guest_type === 'Outstation without hotel') s.outstation += ex;
    }
    s.confirmed += confirmedPeople(g);
    if (g.rsvp !== 'Do not invite' && g.invitation_status === 'Pending') s.invitationPending++;
    if (!declined(g)) for (const [k] of EVENTS) s.events[k] += num(g[k]) ?? 0;
    for (const [k, , inv] of EVENTS) if (g[inv]) { s.eventEntries[k]++; s.eventInvited[k] += effectiveInvited(g); }
  }
  return s;
}

/** Free-text search across the fields people actually look things up by. */
export function matchesSearch(g, q) {
  if (!q) return true;
  const hay = [g.name, g.group_name, g.subgroup, g.city, g.mobile, g.invited_by, g.notes, g.stay_name, ...(g.manav_names || [])]
    .filter(Boolean).join(' ').toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((t) => hay.includes(t));
}

/** Merge `from` into `into`: returns the patch for `into`. `from` is then marked Removed by the caller. */
export function mergePatch(into, from) {
  const uniq = (a) => [...new Set(a.filter(Boolean))];
  const note = `Merged duplicate "${from.name}"` + ((from.sources || []).length ? ` (${from.sources.join('; ')})` : '');
  const patch = {
    sources: uniq([...(into.sources || []), ...(from.sources || [])]),
    manav_names: uniq([...(into.manav_names || []), ...(from.manav_names || [])]),
    notes: [into.notes, note].filter(Boolean).join('\n'),
  };
  for (const k of ['mobile', 'city', 'invited_by']) if (!into[k] && from[k]) patch[k] = from[k];
  if (!into.source_phone && from.source_phone) patch.source_phone = from.source_phone;
  return patch;
}

export function toCSV(guests) {
  const cols = ['id', 'name', 'group_name', 'subgroup', 'status', 'entry_type', 'invited', 'expected', 'rsvp', 'guest_type',
    'invitation_status', 'mobile', 'city', 'invited_by', 'gift_planned', 'gift_given', 'ev_home', 'ev_sangeet', 'ev_wedding',
    'ev_reception', 'stay_name', 'check_in', 'check_out', 'rooms', 'arrival', 'pickup', 'notes'];
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    let s = Array.isArray(v) ? v.join('; ') : String(v);
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return [cols.join(','), ...guests.map((g) => cols.map((c) => esc(g[c])).join(','))].join('\n');
}

export const SORTS = [
  ['group', 'Group order'],
  ['az', 'Name A → Z'],
  ['za', 'Name Z → A'],
  ['invited', 'Most invited first'],
  ['rsvp', 'RSVP status'],
  ['invitation', 'Invitation pending first'],
  ['updated', 'Recently edited'],
];
const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'en', { sensitivity: 'base', numeric: true });
const RSVP_ORDER = ['Confirmed', 'Likely attending', 'Awaiting response', 'Not contacted', 'Not attending', 'Do not invite'];

/** Returns a new, sorted array. `groupOrder` maps group name -> position. */
export function sortGuests(list, mode, groupOrder = new Map()) {
  const g = (x) => groupOrder.get(x.group_name) ?? 999;
  const cmp = {
    az: byName,
    za: (a, b) => byName(b, a),
    invited: (a, b) => (num(b.invited) ?? -1) - (num(a.invited) ?? -1) || byName(a, b),
    rsvp: (a, b) => RSVP_ORDER.indexOf(a.rsvp) - RSVP_ORDER.indexOf(b.rsvp) || byName(a, b),
    invitation: (a, b) => (a.invitation_status === 'Pending' ? 0 : 1) - (b.invitation_status === 'Pending' ? 0 : 1) || g(a) - g(b) || byName(a, b),
    updated: (a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')) || byName(a, b),
    group: (a, b) => g(a) - g(b) || String(a.subgroup || '').localeCompare(String(b.subgroup || '')) || byName(a, b),
  }[mode];
  if (!cmp && String(mode).startsWith('col:')) {
    const [, key, dir] = mode.split(':');
    const sign = dir === 'desc' ? -1 : 1;
    const val = (x) => x[key];
    return [...list].sort((a, b) => {
      const va = val(a), vb = val(b);
      const ea = va === null || va === undefined || va === '', eb = vb === null || vb === undefined || vb === '';
      if (ea || eb) return ea === eb ? byName(a, b) : ea ? 1 : -1;   // blanks always last
      const c = typeof va === 'number' || typeof va === 'boolean' ? Number(va) - Number(vb) : String(va).localeCompare(String(vb), 'en', { sensitivity: 'base', numeric: true });
      return sign * c || byName(a, b);
    });
  }
  return [...list].sort(cmp || byName);
}
