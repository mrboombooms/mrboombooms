// Saved data. Mirrors the artifact database in memory and keeps every device in step.
// Collections: rooms, items (furniture as it is now), layouts (ideas), stuff (loose things), tasks, scans, meta.

const COLS = ['rooms', 'items', 'layouts', 'stuff', 'tasks', 'scans', 'meta'];
const Store = {
  db: null, assets: null, sample: null, maxPhotos: 0, ready: false, note: '', seen: new Set(), queue: {}, changed: () => {},
  uid: () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8),

  async start(changed) {
    this.changed = changed;
    const use = n => window.claude?.use ? window.claude.use(n).catch(() => null) : Promise.resolve(null);
    use('sample').then(async s => { this.sample = s; const l = s && await s.limits().catch(() => null); this.maxPhotos = l?.images?.maxCount || 0; changed(); });
    use('assets').then(a => { this.assets = a; changed(); });
    this.db = await use('db');
    if (!this.db) { this.ready = true; this.note = 'Nothing can be saved in this view. Open the page on claude.ai while signed in.'; return changed(); }
    const timer = setTimeout(() => { this.note = 'Your saved house is taking a while to load. Still trying.'; changed(); }, 10000);
    for (const c of COLS) this.db.collection(c).onSnapshot(s => {
      const m = {}; for (const d of s.docs) m[d.id] = { ...structuredClone(d.data()), id: d.id };
      this[c] = m;
      if (!s.metadata.fromCache) { this.seen.add(c); if (this.seen.size === COLS.length) { clearTimeout(timer); this.ready = true; this.note = ''; } }
      changed();
    }, () => { clearTimeout(timer); this.ready = true; this.note = 'Lost the connection to your saved house. Reload the page to carry on.'; changed(); });
  },

  // One write at a time per document, with a pause and retry when the database says slow down.
  write(path, op) {
    const run = async () => {
      if (!this.db) return;
      for (let k = 0; ; k++) try { return await op(this.db.doc(path)); }
      catch (e) {
        if (k < 3 && (e.code === 'resource_exhausted' || e.code === 'unavailable')) { await new Promise(r => setTimeout(r, 900 * (k + 1) + Math.random() * 500)); continue; }
        this.note = e.code === 'quota_exceeded' ? 'Storage is full. Delete some old photos, then try again.' : 'That change did not save. Check your connection and try again.'; this.changed(); throw e;
      }
    };
    const p = (this.queue[path] || Promise.resolve()).catch(() => {}).then(run); this.queue[path] = p; p.catch(() => {}); return p;
  },
  put(c, id, data) { const d = JSON.parse(JSON.stringify({ ...data, id })); this[c][id] = d; const { id: _, ...body } = d; return this.write(`${c}/${id}`, r => r.set(body)); },
  patch(c, id, part) { const old = this[c][id]; if (!old) return Promise.resolve(); return this.put(c, id, { ...old, ...part }); },
  del(c, id) { delete this[c][id]; return this.write(`${c}/${id}`, r => r.delete()); },
  // Many changes at once: [['put'|'del', collection, id, data], ...], a few in flight at a time.
  async bulk(ops) {
    let k = 0; const all = ops.slice();
    await Promise.all([1, 2, 3].map(async () => { while (k < all.length) { const [op, c, id, d] = all[k++]; await this[op](c, id, d); } }));
  },
  of(c, roomId) { return Object.values(this[c]).filter(v => v.roomId === roomId); }
};
for (const c of COLS) Store[c] = {};
