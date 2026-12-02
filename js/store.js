// Data layer. Two implementations with the same methods:
//  - SupabaseStore: the real shared database (used when js/config.js is filled in)
//  - DemoStore: made-up guests kept in this browser only (used when config is empty, or with ?demo)
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { DEMO_GROUPS, DEMO_GUESTS } from './demo-data.js';

const SUPABASE_JS = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

export async function createStore() {
  const wantDemo = new URLSearchParams(location.search).has('demo');
  if (!wantDemo && SUPABASE_URL && SUPABASE_ANON_KEY) {
    const { createClient } = await import(SUPABASE_JS);
    return new SupabaseStore(createClient(SUPABASE_URL, SUPABASE_ANON_KEY));
  }
  return new DemoStore();
}

class SupabaseStore {
  constructor(sb) { this.sb = sb; this.demo = false; }

  async session() { const { data } = await this.sb.auth.getSession(); return data.session; }
  onAuthChange(fn) { this.sb.auth.onAuthStateChange((event) => fn(event)); }
  async sendLink(email) {
    const { error } = await this.sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
    if (error) throw error;
  }
  async verifyCode(email, token) {
    const { error } = await this.sb.auth.verifyOtp({ email, token, type: 'email' });
    if (error) throw error;
  }
  async signOut() { await this.sb.auth.signOut(); }

  async me() {
    const s = await this.session();
    if (!s) return null;
    const email = (s.user.email || '').toLowerCase();
    const { data } = await this.sb.from('members').select('*').eq('email', email).maybeSingle();
    return data ? { ...data, email } : { email, notMember: true };
  }

  async loadAll() {
    const groups = await this._q(this.sb.from('groups').select('*').order('sort'));
    const guests = [];
    for (let from = 0; ; from += 1000) {
      const page = await this._q(this.sb.from('guests').select('*').order('id').range(from, from + 999));
      guests.push(...page);
      if (page.length < 1000) break;
    }
    return { groups, guests };
  }
  async updateGuest(id, patch) { return (await this._q(this.sb.from('guests').update(patch).eq('id', id).select()))[0]; }
  async addGuest(row) { return (await this._q(this.sb.from('guests').insert(row).select()))[0]; }
  async history(id) { return this._q(this.sb.from('change_log').select('*').eq('guest_id', id).order('at', { ascending: false }).limit(30)); }

  async updateGroup(name, patch) { return (await this._q(this.sb.from('groups').update(patch).eq('name', name).select()))[0]; }
  async addGroup(row) { return (await this._q(this.sb.from('groups').insert(row).select()))[0]; }

  async members() { return this._q(this.sb.from('members').select('*').order('name')); }
  async addMember(row) { return (await this._q(this.sb.from('members').insert({ ...row, email: row.email.trim().toLowerCase() }).select()))[0]; }
  async removeMember(email) { await this._q(this.sb.from('members').delete().eq('email', email)); }

  async _q(query) {
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return data;
  }
}

class DemoStore {
  constructor() {
    this.demo = true;
    this.key = 'wgm-demo-v1';
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(this.key)); } catch { /* storage unavailable */ }
    this.db = saved || { groups: structuredClone(DEMO_GROUPS), guests: structuredClone(DEMO_GUESTS), log: [], members: [{ email: 'demo@example.com', name: 'Demo user', role: 'admin' }] };
  }
  _save() { try { localStorage.setItem(this.key, JSON.stringify(this.db)); } catch { /* ignore */ } }
  _log(guest_id, action, changes) { this.db.log.unshift({ id: Date.now(), at: new Date().toISOString(), by_email: 'demo@example.com', guest_id, action, changes }); }

  async session() { return { user: { email: 'demo@example.com' } }; }
  onAuthChange() {}
  async sendLink() {}
  async verifyCode() {}
  async signOut() { try { localStorage.removeItem(this.key); } catch { /* ignore */ } location.reload(); }
  async me() { return { email: 'demo@example.com', name: 'Demo user', role: 'admin' }; }
  async loadAll() { return structuredClone({ groups: this.db.groups, guests: this.db.guests }); }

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
