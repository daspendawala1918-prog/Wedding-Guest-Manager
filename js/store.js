// Data layer. Two implementations with the same methods:
//  - SupabaseStore: the real shared database (used when js/config.js is filled in)
//  - DemoStore: made-up guests kept in this browser only (used when config is empty, or with ?demo)
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { DEMO_GROUPS, DEMO_GUESTS, DEMO_STAYS } from './demo-data.js';

const SUPABASE_JS = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

export async function createStore() {
  const wantDemo = new URLSearchParams(location.search).has('demo');
  if (!wantDemo && SUPABASE_URL && SUPABASE_ANON_KEY) {
    const { createClient } = await import(SUPABASE_JS);
    return new SupabaseStore(createClient);
  }
  return new DemoStore();
}

// Access is a shared family passcode (no email sign-in). The passcode is checked by the
// database on every request; it is kept in this browser so people type it only once.
const ACCESS_KEY = 'wgm-access-v1';
const asciiHeader = (s) => String(s || '').replace(/[^\x20-\x7E]/g, '').trim().slice(0, 60);

class SupabaseStore {
  constructor(createClient) { this.createClient = createClient; this.demo = false; this.sb = null; this.access = null; }

  _connect(access) {
    this.access = access;
    this.sb = this.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { 'x-family-key': asciiHeader(access.code), 'x-editor-name': asciiHeader(access.name) || 'Family' } },
    });
  }
  async session() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(ACCESS_KEY)); } catch { /* storage unavailable */ }
    if (!saved?.code) return null;
    this._connect(saved);
    return { user: { name: saved.name } };
  }
  onAuthChange() {}
  async login(name, code) {
    this._connect({ name, code });
    const rows = await this._q(this.sb.from('groups').select('name').limit(1));
    if (!rows.length) { this.sb = null; throw new Error('That passcode is not right. Check it and try again.'); }
    try { localStorage.setItem(ACCESS_KEY, JSON.stringify({ name, code })); } catch { /* still works for this visit */ }
  }
  async signOut() { try { localStorage.removeItem(ACCESS_KEY); } catch { /* ignore */ } location.reload(); }
  async me() { return { email: this.access?.name || 'Family', name: this.access?.name || 'Family', role: 'editor' }; }

  async loadAll() {
    const groups = await this._q(this.sb.from('groups').select('*').order('sort'));
    const guests = [];
    for (let from = 0; ; from += 1000) {
      const page = await this._q(this.sb.from('guests').select('*').order('id').range(from, from + 999));
      guests.push(...page);
      if (page.length < 1000) break;
    }
    let stays = [];
    try { stays = await this._q(this.sb.from('stays').select('*').order('sort')); } catch { /* table not created yet */ }
    return { groups, guests, stays };
  }
  async updateGuest(id, patch) { return (await this._q(this.sb.from('guests').update(patch).eq('id', id).select()))[0]; }
  async updateMany(ids, patch) {
    const out = [];
    for (let i = 0; i < ids.length; i += 100) out.push(...await this._q(this.sb.from('guests').update(patch).in('id', ids.slice(i, i + 100)).select()));
    return out;
  }
  async addStay(row) { return (await this._q(this.sb.from('stays').insert(row).select()))[0]; }
  async updateStay(name, patch) { return (await this._q(this.sb.from('stays').update(patch).eq('name', name).select()))[0]; }
  async deleteStay(name) { await this._q(this.sb.from('stays').delete().eq('name', name)); }
  async addGuest(row) { return (await this._q(this.sb.from('guests').insert(row).select()))[0]; }
  async deleteGuest(id) { await this._q(this.sb.from('guests').delete().eq('id', id)); }
  async history(id) { return this._q(this.sb.from('change_log').select('*').eq('guest_id', id).order('at', { ascending: false }).limit(30)); }

  async updateGroup(name, patch) { return (await this._q(this.sb.from('groups').update(patch).eq('name', name).select()))[0]; }
  async addGroup(row) { return (await this._q(this.sb.from('groups').insert(row).select()))[0]; }

  async members() { return []; }
  async addMember() { throw new Error('Not used with passcode access'); }
  async removeMember() {}

  async _q(query) {
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return data;
  }
}

class DemoStore {
  constructor() {
    this.demo = true;
    this.key = 'wgm-demo-v2';
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(this.key)); } catch { /* storage unavailable */ }
    this.db = saved || { groups: structuredClone(DEMO_GROUPS), guests: structuredClone(DEMO_GUESTS), stays: structuredClone(DEMO_STAYS), log: [], members: [{ email: 'demo@example.com', name: 'Demo user', role: 'admin' }] };
    this.db.stays ||= structuredClone(DEMO_STAYS);
  }
  _save() { try { localStorage.setItem(this.key, JSON.stringify(this.db)); } catch { /* ignore */ } }
  _log(guest_id, action, changes) { this.db.log.unshift({ id: Date.now(), at: new Date().toISOString(), by_email: 'demo@example.com', guest_id, action, changes }); }

  async session() { return { user: { email: 'demo@example.com' } }; }
  onAuthChange() {}
  async login() {}
  async signOut() { try { localStorage.removeItem(this.key); } catch { /* ignore */ } location.reload(); }
  async me() { return { email: 'demo@example.com', name: 'Demo user', role: 'admin' }; }
  async loadAll() { return structuredClone({ groups: this.db.groups, guests: this.db.guests, stays: this.db.stays }); }
  async updateMany(ids, patch) { const out = []; for (const id of ids) out.push(await this.updateGuest(id, patch)); return out; }
  async addStay(row) { const st = { kind: 'Hotel', sort: 100, active: true, ...row }; this.db.stays.push(st); this._save(); return st; }
  async updateStay(name, patch) { const st = this.db.stays.find((x) => x.name === name); Object.assign(st, patch); this._save(); return structuredClone(st); }
  async deleteStay(name) { this.db.stays = this.db.stays.filter((x) => x.name !== name); this._save(); }

  async updateGuest(id, patch) {
    const g = this.db.guests.find((x) => x.id === id);
    const diff = {};
    for (const k of Object.keys(patch)) if (JSON.stringify(g[k] ?? null) !== JSON.stringify(patch[k] ?? null)) diff[k] = { from: g[k] ?? null, to: patch[k] };
    Object.assign(g, patch, { updated_at: new Date().toISOString(), updated_by: 'demo@example.com' });
    if (Object.keys(diff).length) this._log(id, 'update', diff);
    this._save();
    return structuredClone(g);
  }
  async addGuest(row) {
    const g = { id: 'N' + Math.random().toString(36).slice(2, 11), checks: [], sources: [], manav_names: [], rsvp: 'Not contacted', invitation_status: 'Pending', status: 'Active', entry_type: 'Guest', ...row };
    this.db.guests.push(g); this._log(g.id, 'insert', { name: g.name }); this._save();
    return structuredClone(g);
  }
  async deleteGuest(id) { this.db.guests = this.db.guests.filter((x) => x.id !== id); this._log(id, 'delete', {}); this._save(); }
  async history(id) { return this.db.log.filter((l) => l.guest_id === id).slice(0, 30); }
  async updateGroup(name, patch) {
    const gr = this.db.groups.find((x) => x.name === name);
    if (patch.name && patch.name !== name) for (const g of this.db.guests) if (g.group_name === name) g.group_name = patch.name;
    Object.assign(gr, patch); this._save(); return structuredClone(gr);
  }
  async addGroup(row) { const gr = { sort: 100, active: true, subgroups: [], ...row }; this.db.groups.push(gr); this._save(); return gr; }
  async members() { return structuredClone(this.db.members); }
  async addMember(row) { this.db.members.push(row); this._save(); return row; }
  async removeMember(email) { this.db.members = this.db.members.filter((m) => m.email !== email); this._save(); }
}
