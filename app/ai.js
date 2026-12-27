// Everything that asks Claude: reading photos, trying layouts, splitting jobs, rethinking the house.
// Answers are untrusted data: every value is checked and clamped before it is saved.

const ACTIONS = { bin: 'Bin it', wash: 'Wash', dishes: 'Wash up', putaway: 'Put away', donate: 'Give away', keep: 'Fine where it is' };
const JOB_ORDER = ['rubbish', 'dishes', 'laundry', 'putaway', 'sort', 'move', 'surfaces', 'floor', 'bed', 'other'];
const num = (v, lo, hi, or) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : or; };
const str = (v, n = 160) => typeof v === 'string' ? v.trim().slice(0, n) : '';
const hex = (v, or) => /^#[0-9a-f]{6}$/i.test(v) ? v : or;
const arr = v => Array.isArray(v) ? v : [];

const PLAN = `PLAN COORDINATES, all in centimetres. x runs from the left wall (0) to the right wall (width). z runs from the back wall (0) to the front wall (depth). A piece of furniture's x and z are the CENTRE of its footprint. "rot" is the way it faces: 0 = back against the back wall, facing the front; 90 = back against the left wall, facing right; 180 = back against the front wall, facing the back; 270 = back against the right wall, facing left. w is its width seen from its own front, d its depth front to back, h its height. For a bed the headboard is its back, w is the narrow way, d the long way. "y" is the height of its base off the floor (0 unless it sits on something).`;
const VOICE = `Write for someone with ADHD who is overwhelmed by mess. Plain, warm, short. Never scold or comment on how bad it is. Every job starts with a verb, names the actual things, and has one obvious finish line.`;
const KIND_LIST = Object.keys(KINDS).join(', ');

function cleanItem(f, room) {
  const kind = KINDS[f?.kind] ? f.kind : 'box', K = KINDS[kind];
  const i = { roomId: room.id, kind, name: str(f?.name, 40) || K.name, w: num(f?.w, 8, 600, K.w), d: num(f?.d, 3, 600, K.d), h: num(f?.h, 1, 300, K.h), y: num(f?.y, 0, 250, 0), rot: ((Math.round((Number(f?.rot) || 0) / 15) * 15) % 360 + 360) % 360, color: hex(f?.color, K.c), x: num(f?.x, 0, room.w, room.w / 2), z: num(f?.z, 0, room.d, room.d / 2) };
  return { ...i, ...keepInside(room, i) };
}
const brief = i => ({ id: i.id, kind: i.kind, name: i.name, w: i.w, d: i.d, h: i.h, x: i.x, z: i.z, y: i.y || 0, rot: i.rot || 0, ...(i.fixed ? { built_in: true } : {}) });
const openingsLine = r => JSON.stringify((r.openings || []).map(({ type, wall, at, width, to }) => ({ type, wall, at, width, ...(to ? { leads_to: to } : {}) })));
const shapeLine = r => r.voids?.length ? `The room is not a plain rectangle. These corner blocks inside its width and depth are solid wall or belong to other rooms, so nothing can go there (x and z are the block's back left corner): ${JSON.stringify(r.voids)}` : '';
const guestLine = m => m.arrives ? `A guest arrives on ${m.arrives} and stays about ${m.months || 3} months in the room called "${Store.rooms[m.roomId]?.name || 'spare room'}".` : '';

const Ask = {
  // Turn a picked file into an upright JPEG small enough to store and send.
  async shrink(file) {
    const url = URL.createObjectURL(file);
    try {
      const im = new Image(); im.src = url; await im.decode();
      const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
      c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      return await new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no({ code: 'image_rejected' }), 'image/jpeg', .84));
    } finally { URL.revokeObjectURL(url); }
  },

  readRoom(room, blobs, note, signal) {
    const have = Store.of('items', room.id), other = Object.values(Store.rooms).filter(r => r.id !== room.id).map(r => r.name), homes = Store.of('stuff', room.id).filter(s => s.state === 'away').slice(0, 40).map(s => `${s.name}: ${s.home}`);
    const prompt = `You are looking at ${blobs.length} photo${blobs.length > 1 ? 's' : ''} of one real room: "${room.name}" (${room.type}). Rebuild it as a 3D plan, list the loose things lying about, and turn the mess into small jobs.

${PLAN}
${have.length || room.openings?.length ? `This room is already mapped, so the photos can be from anywhere in it. Work out which way each one faces by matching the doors, windows and furniture below, and keep to the same walls.${room.openings?.length ? `
Doors, windows and open gaps ("at" is the distance from the left wall on back and front walls, from the back wall on left and right walls): ${openingsLine(room)}` : ''}` : 'Which wall is which: the first photo was taken by someone standing at the FRONT wall looking at the BACK wall. Left and right are as seen in that first photo. The other photos show the same room from other spots.'}
${room.measured ? `The room is measured: width ${room.w}, depth ${room.d}, height ${room.h}. Trust that.` : room.fromPlan ? `From the floor plan the room is width ${room.w}, depth ${room.d}, height about ${room.h}. Use that size.` : 'Estimate the room size from things of known size: doors are about 204 tall and 82 wide, a single mattress 92 by 188, a double 138 by 188, a queen 153 by 203, power points about 12 wide.'}
${shapeLine(room)}
${have.length ? `Furniture already on the plan: ${JSON.stringify(have.map(brief))}` : ''}
${homes.length ? `Places things already live: ${homes.join('; ')}` : ''}
${other.length ? `Other rooms in the house: ${other.join(', ')}` : ''}
${guestLine(Store.meta.house || {})}
${note ? `The person says: ${note}` : ''}

Reply with only one JSON object:
{"size":{"w":0,"d":0,"h":240},
"openings":[{"type":"door|window","wall":"back|front|left|right","at":0,"width":82,"sill":90,"height":110}],
"wallColor":"#rrggbb","floorColor":"#rrggbb","floor":"wood|carpet|tile",
"furniture":[{"kind":"","name":"","w":0,"d":0,"h":0,"x":0,"z":0,"y":0,"rot":0,"color":"#rrggbb"}],
"moved":[{"id":"","x":0,"z":0,"rot":0}],"gone":["id"],
"stuff":[{"name":"","count":1,"action":"bin|wash|dishes|putaway|donate|keep","home":"","x":0,"z":0,"photo":0,"px":0.5,"py":0.5}],
"tasks":[{"title":"","why":"","mins":5,"kind":"${JOB_ORDER.join('|')}","stuff":[0]}],
"due":["vacuum"],"mess":5,"summary":"","storage":[""]}

Rules:
- openings: "at" is the distance to the opening's near edge, measured from the left wall on the back and front walls, and from the back wall on the left and right walls. Include the door even if it is only behind the camera and you have to infer it.
- furniture: kind is one of ${KIND_LIST}. ${have.length ? 'List only pieces that are NOT already on the plan. Put changed ones in "moved" and missing ones in "gone", and only when the photos clearly show it. Pieces marked built_in never move.' : 'Every piece you can see. Colours as they look in the photo. Pieces must not overlap or pass through walls.'}
- stuff: up to 30 loose things or heaps that are visible, grouped sensibly ("3 mugs", "pile of clothes"). Do not list furniture. "home" is a specific place to put it: use furniture you can see, a place it already lives, or another room. x and z are where it is in the plan. photo is the photo's number from 0; px and py are where it is in that photo, 0 to 1 from the left and the top. Never include readable private details from letters, screens or medicine labels.
- tasks: 3 to 10 jobs, each 2 to 15 minutes, in the order that makes the biggest visible difference first: rubbish, dishes, laundry, put away, sort, surfaces, floor, bed. "stuff" lists the positions in the stuff list that the job clears. Every thing that is not "keep" belongs to exactly one job.
- due: any of vacuum, sheets, dust, bins, surfaces, floor, toilet, shower, towels, fridge that the photos clearly show needs doing. Leave it empty if you cannot tell.
- mess: 0 is clear, 10 is hard to walk through. summary: one kind sentence on what will make the most difference. storage: up to 3 specific ideas for where things could live, using what is there first.
${VOICE}`;
    return Store.sample.json(prompt, { images: blobs, signal, cache: false });
  },

  // Save what Claude saw. Returns what changed, plus the operations that put it all back.
  async applyRoom(room, a, photos) {
    const first = !room.scannedAt, empty = !Store.of('items', room.id).length, undo = [], ops = [], scanId = Store.uid(), now = Date.now();
    const put = (c, id, d) => { undo.push(Store[c][id] ? ['put', c, id, structuredClone(Store[c][id])] : ['del', c, id]); ops.push(['put', c, id, d]); };
    const del = (c, id) => { undo.push(['put', c, id, structuredClone(Store[c][id])]); ops.push(['del', c, id]); };
    const r = { ...room };
    if (!r.measured && !r.fromPlan && first && empty) { r.w = num(a.size?.w, 80, 2000, r.w); r.d = num(a.size?.d, 80, 2000, r.d); r.h = num(a.size?.h, 180, 600, r.h); r.guessed = true; }
    if (first) {
      r.wallColor = hex(a.wallColor, r.wallColor); r.floorColor = hex(a.floorColor, r.floorColor); r.floor = ['wood', 'carpet', 'tile'].includes(a.floor) ? a.floor : r.floor;
      if (!r.openings?.length) r.openings = arr(a.openings).slice(0, 12).filter(o => ['back', 'front', 'left', 'right'].includes(o?.wall)).map(o => {
        const L = o.wall === 'back' || o.wall === 'front' ? r.w : r.d, width = num(o.width, 40, L, 82);
        return { id: Store.uid(), type: o.type === 'window' ? 'window' : 'door', wall: o.wall, width, at: num(o.at, 0, L - width, 0), sill: num(o.sill, 0, 200, 90), height: num(o.height, 20, 250, 110) };
      });
    }
    r.mess = num(a.mess, 0, 10, 5); r.summary = str(a.summary, 300); r.storage = arr(a.storage).map(s => str(s, 220)).filter(Boolean).slice(0, 3); r.scannedAt = now; r.lastScan = scanId;
    r.upkeep = { ...(r.upkeep || {}) }; for (const u of arr(a.due)) if (UPKEEP[u] && upkeepIds(r).includes(u)) r.upkeep[u] = { ...(r.upkeep[u] || {}), flag: true };
    put('rooms', r.id, r);
    let added = 0;
    for (const f of arr(a.furniture).slice(0, 40)) { put('items', Store.uid(), cleanItem(f, r)); added++; }
    for (const m of arr(a.moved)) { const i = Store.items[m?.id]; if (i?.roomId === r.id && !i.fixed) put('items', i.id, cleanItem({ ...i, x: m.x, z: m.z, rot: m.rot ?? i.rot }, r)); }
    for (const id of arr(a.gone)) if (Store.items[id]?.roomId === r.id && !Store.items[id].fixed) del('items', id);
    // A new look replaces the old list of loose things and Claude's open jobs. Jobs typed by hand stay.
    for (const s of Store.of('stuff', r.id)) if (s.state === 'out') del('stuff', s.id);
    for (const t of Store.of('tasks', r.id)) if (!t.done && t.by === 'scan') del('tasks', t.id);
    const ids = arr(a.stuff).slice(0, 30).map(s => {
      const id = Store.uid(); if (!str(s?.name)) return null;
      put('stuff', id, { roomId: r.id, scanId, name: str(s.name, 60), count: num(s.count, 1, 99, 1), action: ACTIONS[s.action] ? s.action : 'putaway', home: str(s.home, 90), ...keepInside(r, { w: 20, d: 20, x: num(s.x, 0, r.w, r.w / 2), z: num(s.z, 0, r.d, r.d / 2) }), photo: num(s.photo, 0, Math.max(0, photos.length - 1), 0), px: Math.min(1, Math.max(0, Number(s.px) || 0)), py: Math.min(1, Math.max(0, Number(s.py) || 0)), state: 'out', at: now });
      return id;
    });
    arr(a.tasks).slice(0, 14).forEach((t, k) => { if (str(t?.title)) put('tasks', Store.uid(), { roomId: r.id, by: 'scan', title: str(t.title, 140), why: str(t.why, 200), mins: num(t.mins, 1, 60, 5), kind: JOB_ORDER.includes(t.kind) ? t.kind : 'other', order: k, stuff: arr(t.stuff).map(n => ids[n]).filter(Boolean), done: false, at: now }); });
    put('scans', scanId, { roomId: r.id, at: now, photos, mess: r.mess, summary: r.summary });
    await Store.bulk(ops);
    return { undo, room: r, first, added, things: ids.filter(Boolean).length, jobs: arr(a.tasks).length };
  },

  async layout(room, items, want, signal) {
    const base = `Suggest a better furniture layout for a real room, "${room.name}" (${room.type}).
${PLAN}
Room: width ${room.w}, depth ${room.d}, height ${room.h}.
Doors and windows ("at" is measured from the left wall on back and front walls, from the back wall on left and right walls): ${openingsLine(room)}
${shapeLine(room)}
Furniture now: ${JSON.stringify(items.map(brief))}
${guestLine(Store.meta.house || {})}
What they want: ${want}

Reply with only one JSON object: {"name":"2 to 4 words","why":"one or two sentences","items":[{"id":"existing id","x":0,"z":0,"y":0,"rot":0}],"leave_out":["id"],"moves":[{"title":"a job, in the order to do it","mins":10,"people":1}],"note":""}
Rules: list every existing piece in "items" or in "leave_out". Only leave a piece out if the room is clearly better without it, and say in "note" where it could go. Do not invent furniture. Pieces marked built_in stay exactly where they are. Keep 80 cm clear inside doors, 60 cm in front of drawers and wardrobes, a 60 cm path from the door to the bed and seats, no tall furniture across windows. Pieces may not overlap or cross walls: work out each footprint from w, d and rot, swapping w and d at 90 and 270. Do things on top of furniture (TV, lamp) last and give them the same y. Mark heavy moves with people 2.
${VOICE}`;
    const build = a => {
      const out = new Set(arr(a.leave_out)), at = new Map(arr(a.items).map(i => [i?.id, i]));
      return items.filter(i => i.fixed || !out.has(i.id)).map(i => { const n = at.get(i.id); return n && !i.fixed ? { ...cleanItem({ ...i, x: n.x, z: n.z, y: n.y ?? i.y, rot: n.rot ?? i.rot }, room), id: i.id } : i; });
    };
    let a = await Store.sample.json(base, { signal, cache: false }), list = build(a), chk = checkLayout(room, list);
    if (chk.issues.length) { // one chance to fix what the tape measure says is wrong
      const b = await Store.sample.json(`${base}\n\nYour first try was ${JSON.stringify(a)}\nMeasured on the plan, it has these problems:\n- ${chk.issues.map(i => i.text).join('\n- ')}\nSend the whole corrected JSON object.`, { signal, cache: false }).catch(e => { if (e.code === 'cancelled') throw e; return null; });
      if (b) { const l2 = build(b), c2 = checkLayout(room, l2); if (c2.issues.length <= chk.issues.length) { a = b; list = l2; chk = c2; } }
    }
    return { name: str(a.name, 40) || 'Idea', why: str(a.why, 400), note: str(a.note, 300), items: list, moves: arr(a.moves).slice(0, 12).map(m => ({ title: str(m?.title, 140), mins: num(m?.mins, 1, 90, 10), people: num(m?.people, 1, 4, 1) })).filter(m => m.title) };
  },

  split(task, room, signal) {
    return Store.sample.json(`Split this job into 3 to 6 tiny steps of about a minute or two each. The first step must be so easy it is hard to refuse, like "stand up and get a bin bag".
Job: ${task.title}. Room: ${room?.name || 'the house'}. Things involved: ${(task.stuff || []).map(i => Store.stuff[i]).filter(Boolean).map(s => `${s.name} (goes: ${s.home || ACTIONS[s.action]})`).join('; ') || 'not listed'}.
Reply with only a JSON array of short strings. ${VOICE}`, { signal, cache: false }).then(a => arr(a).map(s => str(s, 120)).filter(Boolean).slice(0, 8));
  },

  house(want, signal) {
    const rooms = Object.values(Store.rooms).map(r => ({ id: r.id, name: r.name, type: r.type, w: r.w, d: r.d, area: +floorArea(r).toFixed(1), sizeIsAGuess: !r.measured && !r.fromPlan, opensTo: [...new Set((r.openings || []).map(o => o.to).filter(Boolean))], furniture: Store.of('items', r.id).map(i => `${i.name} ${i.w}x${i.d}x${i.h}${i.fixed ? ' (built in, stays)' : ''}`), loose: Store.of('stuff', r.id).filter(s => s.state === 'out').map(s => s.name).slice(0, 20), photographed: !!r.scannedAt }));
    return Store.sample.json(`Look at a whole house and suggest how to reorganise it: which room should do what, what furniture should swap rooms, and where categories of things should live so tidying is easy to keep up.
Rooms (cm): ${JSON.stringify(rooms)}
${guestLine(Store.meta.house || {})}
What they want: ${want || 'a house that is easier to live in and keep tidy'}

Reply with only one JSON object: {"idea":"two sentences on the overall approach","moves":[{"title":"","why":"one sentence","roomId":"","mins":15,"jobs":[{"title":"","mins":10}]}]}
Rules: 3 to 8 moves, biggest payoff first. Use what they own; suggest buying only if nothing they have would do. Check sizes before moving furniture between rooms. Do not assume anything about rooms that have not been photographed. Each job is under 20 minutes.
${VOICE}`, { signal, cache: false }).then(a => ({ idea: str(a?.idea, 500), at: Date.now(), moves: arr(a?.moves).slice(0, 8).map(m => ({ title: str(m?.title, 120), why: str(m?.why, 300), roomId: Store.rooms[m?.roomId] ? m.roomId : '', jobs: arr(m?.jobs).slice(0, 6).map(j => ({ title: str(j?.title, 140), mins: num(j?.mins, 1, 60, 10) })).filter(j => j.title) })).filter(m => m.title) }));
  },

  says(e) {
    return ({ cancelled: '', not_granted: 'Claude needs your OK to look at the photos. Reload the page and choose Allow.', rate_limited: e?.reason === 'usage_limit' ? 'You have hit your Claude usage limit for now. Your photos are still here, so try again later.' : 'Too many requests at once. Wait a minute, then try again.', image_rejected: 'One of those photos could not be read. Try taking it again.', images_unavailable: 'This view can\'t send photos to Claude. Open the page on claude.ai or in the Claude app.', refused: 'Claude would not read those photos. Try different ones.', invalid_json: 'The answer came back scrambled. Try again.', session_expired: 'You have been signed out. Sign in again, then retry.' })[e?.code] ?? 'Something went wrong on the way. Try again.';
  }
};
