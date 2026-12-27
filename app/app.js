// Screens and planning. State that matters lives in Store; S holds only what this visit is looking at.

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const DAY = 864e5, m2 = v => (v / 100).toFixed(2).replace(/0$/, ''), plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseDay = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
const daysTo = s => Math.round((parseDay(s) - parseDay(today())) / DAY);
const fmtDay = (d, o = { weekday: 'short', day: 'numeric', month: 'short' }) => d.toLocaleDateString(undefined, o);

const ROOM_TYPES = {
  bedroom: ['Bedroom', 350, 320, 'carpet', '#cbbfb4'], spare: ['Spare room', 300, 300, 'carpet', '#cbbfb4'], living: ['Living room', 480, 400, 'wood', '#d9b48a'], kitchen: ['Kitchen', 360, 300, 'tile', '#e3ddd2'],
  bathroom: ['Bathroom', 240, 200, 'tile', '#dfe6ea'], hall: ['Hallway', 400, 120, 'wood', '#d9b48a'], study: ['Study', 280, 260, 'wood', '#d9b48a'], laundry: ['Laundry', 220, 180, 'tile', '#dfe6ea'], garage: ['Garage', 560, 320, 'tile', '#c9c9cf'], other: ['Room', 300, 300, 'wood', '#d9b48a']
};
const UPKEEP = {
  vacuum: ['Vacuum', 10, 7], sheets: ['Change the bed sheets', 10, 14], dust: ['Dust', 10, 21], bins: ['Empty the bin', 3, 4], surfaces: ['Wipe the surfaces', 5, 3], floor: ['Mop the floor', 10, 14],
  toilet: ['Clean the toilet', 5, 7], shower: ['Clean the shower or bath', 10, 14], towels: ['Swap the towels', 3, 7], fridge: ['Clear out the fridge', 10, 14]
};
const UP_FOR = { bedroom: ['vacuum', 'sheets', 'dust', 'bins'], spare: ['vacuum', 'sheets', 'dust', 'bins'], living: ['vacuum', 'dust', 'bins'], kitchen: ['surfaces', 'bins', 'floor', 'fridge'], bathroom: ['toilet', 'shower', 'floor', 'towels', 'bins'], hall: ['vacuum', 'dust'], study: ['vacuum', 'dust', 'bins'], laundry: ['surfaces', 'floor'], garage: ['floor'], other: ['vacuum', 'dust'] };
const upkeepIds = r => UP_FOR[r.type] || UP_FOR.other;
function upkeep(r) {
  return upkeepIds(r).map(id => {
    const u = r.upkeep?.[id] || {}, every = u.every || UPKEEP[id][2], ago = u.last ? Math.round((parseDay(today()) - parseDay(today(new Date(u.last)))) / DAY) : null;
    const due = !!u.flag || (ago !== null && ago >= every);
    return { id, name: UPKEEP[id][0], mins: UPKEEP[id][1], every, ago, due, text: (ago === null ? 'Not logged yet' : ago === 0 ? 'Done today' : ago === 1 ? 'Done yesterday' : `Done ${ago} days ago`) + (u.flag ? ', and the photo says it\'s time' : due ? ', due now' : ago !== null ? `, next in ${plural(every - ago, 'day')}` : '') };
  });
}

const S = { tab: 'now', room: '', seg: 'todo', layout: '', item: '', thing: '', time: 0, focus: '', skip: {}, timer: null, level: 0, arrange: false, q: '', draft: '', want: '', busy: null, scan: null, photo: 0 };
let stage, fail3d = false;
const house = () => Store.meta.house || {};
const roomsList = () => Object.values(Store.rooms).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
// Guest room first while someone is on the way, then the rooms they'll share.
function rank(r) { const g = house(), soon = g.arrives && daysTo(g.arrives) >= 0; return soon && r.id === g.roomId ? 0 : { bathroom: 1, hall: 3, kitchen: 2, living: 2, spare: 4, bedroom: 5, laundry: 6, study: 6, other: 7, garage: 8 }[r.type] ?? 7; }

// Every open job in one list: photographed jobs, typed jobs, upkeep that is due, rooms still to photograph.
function jobs() {
  const out = [];
  for (const t of Object.values(Store.tasks)) if (!t.done && (!t.roomId || Store.rooms[t.roomId])) out.push({ ...t, type: 'task', r: Store.rooms[t.roomId] ? rank(Store.rooms[t.roomId]) : 7, k: JOB_ORDER.indexOf(t.kind) < 0 ? 9 : JOB_ORDER.indexOf(t.kind) });
  for (const r of Object.values(Store.rooms)) {
    if (!r.scannedAt) out.push({ id: 'scan:' + r.id, type: 'scan', roomId: r.id, title: `Take photos of the ${r.name.toLowerCase()}`, why: 'Stand in the doorway, then one from the far corner. Leave the mess exactly as it is.', mins: 2, r: rank(r), k: -1, order: 0 });
    for (const u of upkeep(r)) if (u.due) out.push({ id: `up:${r.id}:${u.id}`, type: 'upkeep', up: u.id, roomId: r.id, title: `${u.name}${u.id === 'sheets' ? '' : ` in the ${r.name.toLowerCase()}`}`, why: u.text, mins: u.mins, r: rank(r), k: 10, order: 0 });
  }
  return out.sort((a, b) => a.r - b.r || (a.roomId || '').localeCompare(b.roomId || '') || a.k - b.k || (a.order || 0) - (b.order || 0));
}
function nextJobs() {
  let q = jobs().filter(j => (!S.focus || j.roomId === S.focus) && (!S.time || j.mins <= S.time));
  q.sort((a, b) => (S.skip[a.id] || 0) - (S.skip[b.id] || 0));
  if (S.timer) q.sort((a, b) => (b.id === S.timer.id) - (a.id === S.timer.id));
  return q;
}
const doneToday = () => Object.values(Store.tasks).filter(t => t.done && today(new Date(t.doneAt)) === today());

// Spread open jobs over the days left. Worked out fresh each time, so a missed day never piles up.
function schedule() {
  const g = house(), budget = g.budget || 30, left = g.arrives ? daysTo(g.arrives) : 14, n = Math.max(1, Math.min(left > 0 ? left : 14, 60)), guest = Store.rooms[g.roomId], prep = left > 0 && guest;
  const days = Array.from({ length: n }, (_, k) => ({ date: new Date(parseDay(today()).getFullYear(), parseDay(today()).getMonth(), parseDay(today()).getDate() + k), jobs: [], mins: 0 }));
  if (prep) { const d = days[n - 1]; for (const [title, mins] of [[`Vacuum the ${guest.name.toLowerCase()}`, 10], ['Put fresh sheets on the guest bed', 10], ['Put out clean towels', 3]]) { d.jobs.push({ title, mins, fixed: 1 }); d.mins += mins; } }
  const over = []; let at = 0; const queue = jobs().filter(j => !(prep && j.roomId === guest.id && (j.up === 'vacuum' || j.up === 'sheets')));
  for (const j of queue) {
    let k = at; while (k < n && days[k].mins && days[k].mins + j.mins > budget) k++;
    if (k < n) { days[k].jobs.push(j); days[k].mins += j.mins; while (at < n && days[at].mins >= budget) at++; } else over.push(j);
  }
  const total = queue.reduce((s, j) => s + j.mins, 0);
  return { days, over, total, budget, need: Math.ceil(total / n / 5) * 5, left };
}

// ---------- screens ----------
const icon = { now: '<path d="M12 3v3M4.9 6.9l2 2M19.1 6.9l-2 2M3 14h3M18 14h3"/><circle cx="12" cy="14" r="4.5"/>', house: '<path d="M3 11.5 12 4l9 7.5V20H3z"/><path d="M10 20v-6h4v6"/>', plan: '<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M9 3v4M15 3v4"/>', stuff: '<path d="M4 8h16v12H4zM2.5 4h19v4h-19zM10 12h4"/>' };
const TABS = { now: 'Now', house: 'House', plan: 'Plan', stuff: 'Stuff' };
const chip = (act, v, text, on) => `<button class="chip" data-act="${act}" data-v="${esc(v)}" aria-pressed="${!!on}">${esc(text)}</button>`;

function vNow() {
  const all = jobs(), q = nextJobs(), j = q[0], dn = doneToday(), rooms = roomsList();
  if (!rooms.length) return `<h1>Start with one room</h1><p>Take a couple of photos of it exactly as it is. You'll get a 3D copy of the room and a short list of what to do first.</p><button class="btn main wide" data-act="addRoom">Add a room</button>`;
  const filters = `<div class="scroll">${[[0, 'Any length'], [5, '5 min'], [10, '10 min'], [15, '15 min']].map(([v, t]) => chip('time', v, t, S.time === v)).join('')}${rooms.length > 1 ? rooms.map(r => chip('focus', r.id, r.name, S.focus === r.id)).join('') : ''}</div>`;
  const tally = dn.length ? `<p><b>${plural(dn.length, 'job')} done today</b>, about ${dn.reduce((s, t) => s + (t.mins || 0), 0)} minutes.</p>` : '';
  if (!j) return all.length ? `${filters}<h1>Nothing that fits</h1><p>There ${all.length === 1 ? 'is 1 job' : `are ${all.length} jobs`} waiting outside this filter.</p><button class="btn main" data-act="clearFilter">Show me any job</button>${tally}` : `<h1>Nothing to do right now</h1>${tally}<p>When a room gets messy again, photograph it and the jobs come back.</p><button class="btn main" data-act="tab" data-v="house">Go to the house</button>`;
  const r = Store.rooms[j.roomId], going = S.timer?.id === j.id, things = (j.stuff || []).map(i => Store.stuff[i]).filter(Boolean);
  return `${filters}
  <div class="row"><b class="grow">${esc(r?.name || 'Around the house')}</b><span class="clock" id="clock">${going ? '0:00' : `${j.mins} min`}</span></div>
  <h1 class="big">${esc(j.title)}</h1>
  ${j.why && !going ? `<p>${esc(j.why)}</p>` : ''}
  ${things.length && !j.steps ? `<ul>${things.map(s => `<li><b>${esc(s.name)}</b>: ${esc(s.home || ACTIONS[s.action])}</li>`).join('')}</ul>` : ''}
  ${j.steps ? `<ol class="list">${j.steps.map((s, k) => `<li><button class="tick" role="checkbox" aria-checked="${!!s.done}" aria-label="${esc(s.t)}" data-act="step" data-id="${j.id}" data-v="${k}"></button><span>${esc(s.t)}</span></li>`).join('')}</ol>` : ''}
  <div class="row">${j.type === 'scan' ? `<button class="btn main grow" data-act="scan" data-id="${j.roomId}">Take photos</button>` : going ? `<button class="btn main grow" data-act="done" data-id="${j.id}">Done</button><button class="btn" data-act="stop">Stop</button>` : `<button class="btn main grow" data-act="go" data-id="${j.id}">Start</button><button class="btn" data-act="done" data-id="${j.id}">Already done</button>`}</div>
  <div class="row">${q.length > 1 ? `<button class="btn grow" data-act="skip" data-id="${j.id}">Something else</button>` : ''}${j.type === 'task' && !j.steps && Store.sample ? `<button class="btn grow" data-act="split" data-id="${j.id}" ${S.busy ? 'disabled' : ''}>${S.busy === 'split' ? 'Splitting…' : 'Too big, split it'}</button>` : ''}</div>
  ${tally}`;
}

function vHouse() {
  const rooms = roomsList(), lv = rooms.filter(r => (r.level || 0) === S.level);
  if (!rooms.length) return vNow();
  return `<div class="row"><h2 class="grow">${S.arrange ? 'Drag rooms into place' : 'Your rooms'}</h2>${lv.length > 1 ? `<button class="btn" data-act="arrange">${S.arrange ? 'Finish' : 'Arrange'}</button>` : ''}<button class="btn main" data-act="addRoom">Add a room</button></div>
  ${S.arrange ? '<p class="dim">Rooms snap together at the walls. Set which floor a room is on inside that room, under Room.</p>' : ''}
  <ul class="list">${rooms.map(r => { const n = jobs().filter(j => j.roomId === r.id && j.type !== 'scan'); return `<li><button class="grow" data-act="room" data-id="${r.id}"><b>${esc(r.name)}${r.id === house().roomId ? ' (guest)' : ''}</b><small>${r.scannedAt ? (n.length ? `${plural(n.length, 'job')}, ${n.reduce((s, j) => s + j.mins, 0)} min` : 'All clear') : 'Not photographed yet'}</small></button><button class="btn" data-act="scan" data-id="${r.id}">${r.scannedAt ? 'Update' : 'Photos'}</button></li>`; }).join('')}</ul>`;
}

const layoutItems = r => S.layout && Store.layouts[S.layout] ? Object.values(Store.layouts[S.layout].items || {}) : Store.of('items', r.id);
function vRoom() {
  const r = Store.rooms[S.room], area = floorArea(r).toFixed(1);
  const head = `<div class="row"><div class="grow"><h1>${esc(r.name)}</h1><small>${m2(r.w)} × ${m2(r.d)} m, ${area} m²${r.measured ? '' : r.fromPlan ? ' (from the floor plan)' : r.guessed ? ' (guessed from photos)' : ' (size not set)'}</small></div><button class="btn main" data-act="scan" data-id="${r.id}">${r.scannedAt ? 'Update photos' : 'Take photos'}</button></div>
  <div class="seg">${[['todo', 'To do'], ['stuff', 'Stuff'], ['layout', 'Layout'], ['room', 'Room']].map(([v, t]) => `<button data-act="seg" data-v="${v}" aria-pressed="${S.seg === v}">${t}</button>`).join('')}</div>`;
  return head + ({ todo: rTodo, stuff: rStuff, layout: rLayout, room: rRoom }[S.seg])(r);
}
const taskRow = t => `<li><button class="tick" role="checkbox" aria-checked="${!!t.done}" aria-label="${esc(t.title)}" data-act="${t.done ? 'undone' : 'done'}" data-id="${t.id}"></button><div class="grow"><b>${esc(t.title)}</b><small>${t.mins} min</small></div>${t.done ? '' : `<button class="btn" data-act="doNow" data-id="${t.id}">Do now</button>`}</li>`;
function rTodo(r) {
  const open = jobs().filter(j => j.roomId === r.id && j.type === 'task'), dn = doneToday().filter(t => t.roomId === r.id);
  return `${r.summary ? `<p>${esc(r.summary)}</p>` : r.scannedAt ? '' : '<p>Take photos of the room as it is now and the jobs appear here.</p>'}
  ${open.length || dn.length ? `<ul class="list">${open.map(taskRow).join('')}${dn.map(taskRow).join('')}</ul>` : ''}
  <form class="row" data-form="addTask"><input class="grow" id="draft" placeholder="Add a job" aria-label="Add a job" value="${esc(S.draft)}" maxlength="140"><button class="btn">Add</button></form>
  <h2>Regular cleaning</h2><ul class="list">${upkeep(r).map(u => `<li><div class="grow"><b>${esc(u.name)}</b><small${u.due ? ' style="color:var(--ink);font-weight:600"' : ''}>${esc(u.text)}</small></div><button class="btn${u.due ? ' main' : ''}" data-act="upDone" data-id="${r.id}" data-v="${u.id}" ${u.ago === 0 ? 'disabled' : ''}>${u.ago === 0 ? 'Done' : 'Did it'}</button></li>`).join('')}</ul>
  ${r.storage?.length ? `<div class="note col"><h3>Where things could live</h3>${r.storage.map(s => `<p>${esc(s)}</p>`).join('')}</div>` : ''}`;
}
function rStuff(r) {
  const all = Store.of('stuff', r.id), out = all.filter(s => s.state === 'out').sort((a, b) => a.photo - b.photo || a.id.localeCompare(b.id)), away = all.filter(s => s.state === 'away'), scan = Store.scans[r.lastScan], shots = scan?.photos || [], ph = Math.min(S.photo, Math.max(0, shots.length - 1));
  const n = new Map(out.map((s, k) => [s.id, k + 1])), older = Store.of('scans', r.id).filter(s => s.photos?.length).sort((a, b) => a.at - b.at);
  return `${shots.length ? `<div class="col"><div class="shot"><img src="/_blob/${esc(shots[ph])}" alt="Latest photo of the ${esc(r.name)}">${out.filter(s => s.photo === ph).map(s => `<button class="pin" style="left:${s.px * 100}%;top:${s.py * 100}%" data-act="thing" data-id="${s.id}" aria-pressed="${S.thing === s.id}" aria-label="${esc(s.name)}">${n.get(s.id)}</button>`).join('')}</div>${shots.length > 1 ? `<div class="row tight">${shots.map((_, k) => chip('photo', k, `Photo ${k + 1}`, k === ph)).join('')}</div>` : ''}</div>` : ''}
  ${out.length ? `<ul class="list">${out.map(s => `<li class="${S.thing === s.id ? 'on' : ''}" id="t-${s.id}"><span class="num">${n.get(s.id)}</span><button class="grow" data-act="thing" data-id="${s.id}"><b>${esc(s.name)}</b><small>${esc(ACTIONS[s.action])}${s.home ? `: ${esc(s.home)}` : ''}</small></button><button class="btn" data-act="away" data-id="${s.id}">${s.action === 'keep' ? 'Hide' : 'Gone'}</button></li>`).join('')}</ul>` : `<p>${r.scannedAt ? 'Nothing left lying about.' : 'Photograph the room and everything lying about gets listed here, with where it goes.'}</p>`}
  ${away.length ? `<h2>Put away</h2><ul class="list">${away.map(s => `<li><div class="grow"><b>${esc(s.name)}</b><small>${esc(s.home || 'Place not noted')}</small></div></li>`).join('')}</ul>` : ''}
  ${older.length > 1 ? `<h2>How it has changed</h2><div class="thumbs">${[...new Set([older[0], ...older.slice(-5)])].map(s => `<button data-act="viewShot" data-id="${s.id}"><img src="/_blob/${esc(s.photos[0])}" alt="${esc(r.name)} on ${fmtDay(new Date(s.at))}" loading="lazy"><small>${fmtDay(new Date(s.at), { day: 'numeric', month: 'short' })}</small></button>`).join('')}</div>` : ''}`;
}
function rLayout(r) {
  const L = Store.layouts[S.layout], items = layoutItems(r), chk = checkLayout(r, items), it = items.find(i => i.id === S.item), ideas = Store.of('layouts', r.id);
  return `<div class="scroll">${chip('layout', '', 'As it is now', !L)}${ideas.map(l => chip('layout', l.id, l.name, S.layout === l.id)).join('')}</div>
  ${L ? `<div class="col">${L.why ? `<p>${esc(L.why)}</p>` : ''}${L.note ? `<p class="dim">${esc(L.note)}</p>` : ''}${L.moves?.length ? `<ol class="list">${L.moves.map((m, k) => `<li><span class="num">${k + 1}</span><div class="grow"><b>${esc(m.title)}</b><small>${m.mins} min${m.people > 1 ? `, needs ${m.people} people` : ''}</small></div></li>`).join('')}</ol><button class="btn wide" data-act="movesToJobs" ${L.queued ? 'disabled' : ''}>${L.queued ? 'Added to your jobs' : 'Add these to my jobs'}</button>` : ''}<div class="row"><button class="btn grow" data-act="makeReal">The room looks like this now</button><button class="btn line" data-act="dropIdea">Delete idea</button></div></div>` : ''}
  ${it ? `<div class="note col" id="edit"><div class="row"><h3 class="grow">${esc(it.name)}</h3><button class="btn line" data-act="item" data-id="">Close</button></div><p class="dim">${it.fixed ? 'Built in, so layouts leave it where it is.' : 'Drag it in the 3D view to move it.'}</p>
    <div class="row tight">${chip('fix', '', 'Built in', it.fixed)}${it.fixed ? '' : [[-90, 'Turn left'], [90, 'Turn right'], [15, 'Nudge 15°']].map(([v, t]) => `<button class="btn line" data-act="turn" data-v="${v}">${t}</button>`).join('')}</div>
    <div class="two"><label>Name<input id="i-name" data-item="name" value="${esc(it.name)}" maxlength="40"></label><label>Type<select id="i-kind" data-item="kind">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}" ${k === it.kind ? 'selected' : ''}>${v.name}</option>`).join('')}</select></label></div>
    <div class="three">${[['w', 'Width cm'], ['d', 'Depth cm'], ['h', 'Height cm']].map(([k, t]) => `<label>${t}<input id="i-${k}" data-item="${k}" type="number" inputmode="numeric" min="3" max="600" value="${it[k]}"></label>`).join('')}</div>
    <div class="three"><label>From left cm<input id="i-x" data-item="x" type="number" inputmode="numeric" value="${Math.round(it.x - halfExtents(it).x)}"></label><label>From back cm<input id="i-z" data-item="z" type="number" inputmode="numeric" value="${Math.round(it.z - halfExtents(it).z)}"></label><label>Colour<input id="i-color" data-item="color" type="color" value="${esc(it.color || kindOf(it).c)}"></label></div>
    <div class="row"><button class="btn line" data-act="copyItem">Duplicate</button><button class="btn line" data-act="dropItem">Remove</button>${!L && roomsList().length > 1 ? `<label class="grow">Send to<select id="i-send" data-send><option value="">Another room</option>${roomsList().filter(q => q.id !== r.id).map(q => `<option value="${q.id}">${esc(q.name)}</option>`).join('')}</select></label>` : ''}</div></div>` : ''}
  <div class="col"><p><b>${chk.free}% of the floor is clear.</b> ${items.length ? (chk.issues.length ? '' : 'Doors, drawers and walkways all have room.') : 'No furniture mapped yet.'}</p>${chk.issues.length ? `<ul class="warn">${chk.issues.slice(0, 6).map(i => `<li><button data-act="item" data-id="${i.ids[0] || ''}">${esc(i.text)}</button></li>`).join('')}</ul>` : ''}</div>
  <h2>${L ? 'Try something else' : 'Try a new layout'}</h2>
  ${items.length ? `<div class="scroll">${['Ready for a guest for 3 months', 'As much clear floor as possible', 'Easy to keep tidy', 'Room for a desk'].map(t => chip('want', t, t, S.want === t)).join('')}</div><label>Or say what you want<textarea id="want" maxlength="500">${esc(S.want)}</textarea></label>
  ${Store.sample ? `<button class="btn main wide" data-act="suggest" ${S.busy ? 'disabled' : ''}>${S.busy === 'layout' ? 'Working it out, about a minute…' : 'Suggest a layout'}</button>${S.busy === 'layout' ? '<button class="btn wide" data-act="cancel">Stop</button>' : ''}` : '<p class="dim">Suggestions need Claude. Open this page on claude.ai while signed in.</p>'}` : ''}
  <button class="btn wide" data-act="blankIdea">Copy this layout and play with it</button>
  <h2>Will it fit?</h2><p class="dim">Add a piece you own or are thinking of buying, then set its real size.</p>
  <div class="row"><select id="newKind" class="grow" aria-label="Type of furniture">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join('')}</select><button class="btn" data-act="addItem">Add it</button></div>`;
}
function rRoom(r) {
  const W = { back: 'Back wall', front: 'Front wall', left: 'Left wall', right: 'Right wall' };
  return `<div class="col"><h2>Size</h2><p class="dim">${r.measured ? 'Measured.' : r.fromPlan ? 'From the floor plan, so good to about 10 cm. Measure it yourself before buying anything that only just fits.' : 'Measure the floor wall to wall and type it here. It makes every "will it fit" answer right.'} ${r.fromPlan ? 'The front wall is the one nearest the street.' : 'The front wall is the one behind you in the first photo.'}</p>
  <div class="three">${[['w', 'Left to right, m'], ['d', 'Front to back, m'], ['h', 'Ceiling, m']].map(([k, t]) => `<label>${t}<input id="r-${k}" data-size="${k}" type="number" inputmode="decimal" step="0.01" min="0.8" max="20" value="${m2(r[k])}"></label>`).join('')}</div></div>
  <div class="col"><h2>Doors and windows</h2>${(r.openings || []).map(o => `<div class="note col">${o.to ? `<b>${o.type === 'window' ? 'Looks onto' : 'To'} ${esc(o.to)}</b>` : ''}<div class="two"><label>Type<select id="o-${o.id}-t" data-open="${o.id}" data-k="type"><option value="door" ${o.type === 'door' ? 'selected' : ''}>Door</option><option value="window" ${o.type === 'window' ? 'selected' : ''}>Window</option><option value="open" ${o.type === 'open' ? 'selected' : ''}>Open gap</option></select></label><label>On the<select id="o-${o.id}-w" data-open="${o.id}" data-k="wall">${Object.entries(W).map(([k, t]) => `<option value="${k}" ${o.wall === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div><div class="two"><label>${o.wall === 'left' || o.wall === 'right' ? 'From back wall, cm' : 'From left wall, cm'}<input id="o-${o.id}-a" data-open="${o.id}" data-k="at" type="number" inputmode="numeric" value="${o.at}"></label><label>Width, cm<input id="o-${o.id}-wd" data-open="${o.id}" data-k="width" type="number" inputmode="numeric" value="${o.width}"></label></div><button class="btn line" data-act="dropOpen" data-id="${o.id}">Remove</button></div>`).join('')}
  <div class="row"><button class="btn grow" data-act="addOpen" data-v="door">Add a door</button><button class="btn grow" data-act="addOpen" data-v="window">Add a window</button></div></div>
  <div class="col"><h2>Look and place</h2><div class="two"><label>Name<input id="r-name" data-room="name" value="${esc(r.name)}" maxlength="40"></label><label>Kind of room<select id="r-type" data-room="type">${Object.entries(ROOM_TYPES).map(([k, v]) => `<option value="${k}" ${r.type === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></label></div>
  <div class="three"><label>Walls<input id="r-wc" data-room="wallColor" type="color" value="${esc(r.wallColor)}"></label><label>Floor<input id="r-fc" data-room="floorColor" type="color" value="${esc(r.floorColor)}"></label><label>Flooring<select id="r-fl" data-room="floor">${['wood', 'carpet', 'tile'].map(k => `<option ${r.floor === k ? 'selected' : ''} value="${k}">${k[0].toUpperCase() + k.slice(1)}</option>`).join('')}</select></label></div>
  <label>Which floor of the house<select id="r-lv" data-room="level">${[[-1, 'Basement'], [0, 'Ground floor'], [1, 'Upstairs'], [2, 'Second floor up']].map(([k, t]) => `<option value="${k}" ${(r.level || 0) === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
  <button class="btn line" data-act="askDropRoom">Delete this room</button>`;
}

function vPlan() {
  const g = house(), s = schedule(), ideas = Store.meta.ideas, gr = Store.rooms[g.roomId], rooms = roomsList();
  const when = s.left > 1 ? `${s.left} days until your guest` : s.left === 1 ? 'Your guest arrives tomorrow' : s.left === 0 ? 'Your guest arrives today' : '';
  const shown = s.days.filter(d => d.jobs.length);
  return `${g.arrives && s.left >= 0 ? `<div class="arrive"><h1 class="big">${when}</h1><p>${s.total ? (s.over.length ? `${s.total} minutes of jobs won't all fit at ${s.budget} minutes a day. ${s.need} would do it.` : `${s.total} minutes of jobs so far. At ${s.budget} minutes a day, they fit.`) : 'No jobs yet. Photograph a room to get some.'}</p></div>` : `<h1>${g.arrives ? 'Your guest is here' : 'Your next two weeks'}</h1>`}
  <div class="two"><label>Guest arrives${g.approx ? ' (roughly)' : ''}<input id="g-date" data-guest="arrives" type="date" value="${esc(g.arrives || '')}"></label><label>Staying in<select id="g-room" data-guest="roomId"><option value="">Choose a room</option>${rooms.map(r => `<option value="${r.id}" ${gr?.id === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></label></div>
  <label><span>Minutes a day: <b id="budgetOut">${s.budget}</b></span><input id="g-budget" data-guest="budget" type="range" min="10" max="120" step="5" value="${s.budget}"></label>
  ${shown.length ? `<div><h2>Day by day</h2><p class="dim">This reshuffles itself every day. Miss one and the rest just moves along.</p>${shown.slice(0, 21).map(d => `<div class="day"><time>${today(d.date) === today() ? 'Today' : fmtDay(d.date)}</time><ul>${d.jobs.map(j => `<li><span>${esc(j.title)}</span><span>${j.mins} min</span></li>`).join('')}</ul></div>`).join('')}${s.over.length ? `<div class="day"><time>After that</time><p>${plural(s.over.length, 'job')}, ${s.over.reduce((a, j) => a + j.mins, 0)} min</p></div>` : ''}</div>` : ''}
  <div class="col"><h2>Rethink the whole house</h2><p class="dim">Works best once most rooms are photographed. ${plural(rooms.filter(r => r.scannedAt).length, 'room')} done so far.</p>
  <label>What would you like to be different?<textarea id="want" maxlength="500" placeholder="A proper desk space, less in the living room…">${esc(S.want)}</textarea></label>
  ${Store.sample ? `<button class="btn main wide" data-act="rethink" ${S.busy || !rooms.some(r => r.scannedAt) ? 'disabled' : ''}>${S.busy === 'house' ? 'Thinking it through, about a minute…' : 'Suggest changes'}</button>${S.busy === 'house' ? '<button class="btn wide" data-act="cancel">Stop</button>' : ''}` : ''}
  ${ideas?.moves?.length ? `<p>${esc(ideas.idea)}</p><ul class="list">${ideas.moves.map((m, k) => `<li><div class="grow"><b>${esc(m.title)}</b><small>${esc(m.why)}${m.jobs.length ? ` ${plural(m.jobs.length, 'job')}, ${m.jobs.reduce((a, j) => a + j.mins, 0)} min.` : ''}</small></div><button class="btn" data-act="takeMove" data-v="${k}" ${m.taken ? 'disabled' : ''}>${m.taken ? 'Added' : 'Add'}</button></li>`).join('')}</ul>` : ''}</div>`;
}
function stuffRows() {
  const q = S.q.trim().toLowerCase(), all = Object.values(Store.stuff).filter(s => s.state !== 'gone' && Store.rooms[s.roomId] && (!q || `${s.name} ${s.home} ${Store.rooms[s.roomId].name}`.toLowerCase().includes(q))).sort((a, b) => a.name.localeCompare(b.name));
  return all.length ? all.slice(0, 200).map(s => `<li><button class="grow" data-act="findThing" data-id="${s.id}"><b>${esc(s.name)}</b><small>${s.state === 'away' ? `Put away: ${esc(s.home || Store.rooms[s.roomId].name)}` : `Out in the ${esc(Store.rooms[s.roomId].name.toLowerCase())}${s.home ? `. Goes: ${esc(s.home)}` : ''}`}</small></button></li>`).join('') : `<li><p>${q ? 'Nothing by that name yet.' : 'Everything spotted in your photos shows up here, so you can look up where you put it.'}</p></li>`;
}
const vStuff = () => `<h1>Where did I put it?</h1><input id="q" type="search" placeholder="Search your stuff" aria-label="Search your stuff" value="${esc(S.q)}"><ul class="list" id="stuffList">${stuffRows()}</ul>`;

// ---------- drawing ----------
let held = false;
function render(force) {
  const p = $('#panel'), f = document.activeElement;
  if (!force && p.contains(f) && /INPUT|SELECT|TEXTAREA/.test(f.tagName)) { held = true; syncStage(); return; } // don't rebuild a field someone is typing in
  held = false;
  if (Store.ready && S.room && !Store.rooms[S.room]) { S.room = ''; S.layout = ''; }
  if (Store.ready && S.focus && !Store.rooms[S.focus]) S.focus = '';
  const app = $('#app'), key = S.tab + S.room + S.seg, top = render.key === key ? p.scrollTop : 0; render.key = key;
  app.dataset.tab = S.tab; S.tab === 'house' && S.room ? app.dataset.room = 1 : delete app.dataset.room;
  $('#tabs').innerHTML = Object.entries(TABS).map(([k, t]) => `<button data-act="tab" data-v="${k}" ${S.tab === k ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${icon[k]}</svg>${t}</button>`).join('');
  const g = house(), left = g.arrives ? daysTo(g.arrives) : -1, c = $('#count'); c.hidden = left < 0; c.textContent = left === 0 ? 'Guest today' : `Guest in ${plural(left, 'day')}`;
  const note = Store.note || (fail3d ? '3D is not available in this browser. Everything else still works.' : '');
  p.innerHTML = (note ? `<p class="warn">${esc(note)}</p>` : '') + (Store.ready || (Object.keys(Store.rooms).length && (!S.room || Store.rooms[S.room])) ? (S.tab === 'house' ? (S.room ? vRoom() : vHouse()) : { now: vNow, plan: vPlan, stuff: vStuff }[S.tab]()) : '<p class="load">Opening your house…</p>');
  p.scrollTop = top; tick(); syncStage();
}
function syncStage() {
  const hud = $('#hud'), rooms = roomsList(); let html = '', data;
  const one = (r, items, extra) => ({ key: 'room' + r.id + r.w + r.d, single: true, rooms: [{ room: r, items, stuff: S.layout ? [] : Store.of('stuff', r.id).filter(s => s.state === 'out') }], ...extra });
  const j = S.tab === 'now' && nextJobs()[0];
  if (j && Store.rooms[j.roomId]) data = one(Store.rooms[j.roomId], Store.of('items', j.roomId), { hot: j.stuff || [] });
  else if (S.tab === 'house' && Store.rooms[S.room]) {
    const r = Store.rooms[S.room], items = layoutItems(r), lay = S.seg === 'layout';
    data = one(r, items, { selected: lay ? S.item : '', editable: lay, hot: S.thing ? [S.thing] : [], bad: lay ? checkLayout(r, items).issues.flatMap(i => i.ids) : [] });
    html = `<button class="chip" data-act="back">All rooms</button><button class="chip" data-act="recentre">Reset view</button>`;
  } else {
    const lv = [...new Set(rooms.map(r => r.level || 0))].sort(); if (lv.length && !lv.includes(S.level)) S.level = lv.includes(0) ? 0 : lv[0];
    const on = rooms.filter(r => (r.level || 0) === S.level);
    if (!rooms.length) on.push({ id: '', name: 'Your first room', w: 400, d: 340, h: 240, wallColor: '#f6f2ea', floorColor: '#d9b48a', floor: 'wood', openings: [{ type: 'window', wall: 'back', at: 130, width: 140 }, { type: 'door', wall: 'left', at: 200, width: 82 }] });
    data = { key: 'house' + S.level + on.map(r => r.id).join(), rooms: on.map(r => ({ room: r, items: Store.of('items', r.id), stuff: Store.of('stuff', r.id).filter(s => s.state === 'out') })), arrange: S.arrange, sub: r => { const n = Store.of('tasks', r.id).filter(t => !t.done).length; return r.scannedAt ? (n ? plural(n, 'job') : 'Clear') : ''; } };
    if (lv.length > 1) html = lv.map(l => chip('level', l, { '-1': 'Basement', 0: 'Ground', 1: 'Upstairs' }[l] || 'Floor ' + l, l === S.level)).join('');
    if (rooms.length) html += `<button class="chip" data-act="recentre">Reset view</button>`;
  }
  if (hud.innerHTML !== html) hud.innerHTML = html;
  if (!stage) return;
  const sig = JSON.stringify([data.key, data.rooms, data.selected, data.hot, data.bad, data.arrange, data.editable, data.rooms.map(r => data.sub?.(r.room))]);
  if (sig !== syncStage.sig) { syncStage.sig = sig; stage.show(data); }
}
function tick() { const c = $('#clock'); if (c && S.timer) { const s = Math.floor((Date.now() - S.timer.at) / 1000); c.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; } }
setInterval(tick, 1000);

let toastT;
function toast(text, undo) {
  const t = $('#toast'); clearTimeout(toastT); t.replaceChildren(Object.assign(document.createElement('span'), { textContent: text }));
  if (undo) t.append(Object.assign(document.createElement('button'), { textContent: 'Undo', onclick: () => { t.hidden = true; undo(); render(true); } }));
  t.hidden = false; toastT = setTimeout(() => t.hidden = true, undo ? 8000 : 4000);
}
function sheet(html) { const d = $('#sheet'); d.innerHTML = `<div>${html}</div>`; if (!d.open) d.showModal(); }
const closeSheet = () => $('#sheet').close();

// ---------- photos ----------
function vScan(err) {
  const c = S.scan, r = Store.rooms[c.roomId];
  if (c.busy) return sheet(`<h2>Reading the ${esc(r.name.toLowerCase())}</h2><div class="thumbs">${c.files.map(f => `<img src="${f.url}" alt="">`).join('')}</div><p>${esc(c.msg)}</p><p class="dim">This usually takes one or two minutes. If your phone asks, allow the page to use Claude.</p><button class="btn wide" data-act="cancel">Stop</button>`);
  sheet(`<h2>${r.scannedAt ? 'Update' : 'Photograph'} the ${esc(r.name.toLowerCase())}</h2>
  ${err ? `<p class="warn">${esc(err)}</p>` : ''}
  ${c.files.length ? `<div class="thumbs">${c.files.map((f, k) => `<div><img src="${f.url}" alt="Photo ${k + 1}"><button class="x" data-act="dropShot" data-v="${k}" aria-label="Remove photo ${k + 1}"></button></div>`).join('')}</div>` : `<ol class="list"><li><span class="num">1</span><span>Stand in the doorway and get the whole room in.</span></li><li><span class="num">2</span><span>Go to the far corner and take one looking back.</span></li><li><span class="num">3</span><span>Don't tidy first. The mess is what it needs to see.</span></li></ol>`}
  ${c.files.length ? `<label>Anything worth knowing? Optional<textarea id="scanNote" maxlength="600" placeholder="The boxes are going to charity. The desk has to stay.">${esc(c.note || '')}</textarea></label><button class="btn main wide" data-act="read">Read this room</button>${c.files.length < Math.min(6, Store.maxPhotos || 6) ? '<button class="btn wide" data-act="morePhotos">Add another photo</button>' : ''}` : '<button class="btn main wide" data-act="morePhotos">Take or choose photos</button>'}
  <button class="btn line wide" data-act="closeScan">Cancel</button>`);
}
$('#pick').addEventListener('change', async e => {
  const files = [...e.target.files]; e.target.value = ''; if (!S.scan || !files.length) return;
  let bad = '';
  for (const f of files.slice(0, Math.min(6, Store.maxPhotos || 6) - S.scan.files.length)) { try { const blob = await Ask.shrink(f); S.scan?.files.push({ blob, url: URL.createObjectURL(blob) }); } catch { bad = 'One photo could not be opened. Try taking it again.'; } }
  if (S.scan) vScan(bad);
});
async function readRoom() {
  const c = S.scan, r = Store.rooms[c.roomId]; c.note = $('#scanNote')?.value || '';
  if (!Store.sample || !Store.maxPhotos) return vScan('This view can\'t send photos to Claude. Open the page on claude.ai or in the Claude app while signed in.');
  c.busy = true; c.msg = 'Looking for furniture, doors and loose things…'; c.ctl = S.ctl = new AbortController(); vScan();
  try {
    const ans = await Ask.readRoom(r, c.files.map(f => f.blob), c.note, c.ctl.signal);
    if (!ans || typeof ans !== 'object' || Array.isArray(ans)) throw { code: 'invalid_json' };
    c.msg = 'Building the 3D room…'; vScan();
    let ids = []; if (Store.assets) ids = (await Promise.all(c.files.map(f => Store.assets.upload(f.blob).then(a => a.id, () => null))));
    const kept = ids.every(Boolean) ? ids : [];
    const res = await Ask.applyRoom(Store.rooms[r.id], ans, kept.length ? kept : []);
    c.files.forEach(f => URL.revokeObjectURL(f.url)); S.scan = null; S.tab = 'house'; S.room = r.id; S.seg = 'todo'; S.layout = ''; S.photo = 0; S.thing = ''; render(true);
    const n = Store.rooms[r.id];
    sheet(`<h2>${res.first ? 'Your room is in' : 'Room updated'}</h2><p>${esc(n.summary)}</p><p><b>${plural(res.things, 'loose thing')}, ${plural(res.jobs, 'job')}${res.added ? `, ${plural(res.added, 'piece')} of furniture` : ''}.</b></p>${ids.length && !kept.length ? '<p class="warn">The photos themselves did not save, but everything read from them did.</p>' : ''}
    ${n.measured || n.fromPlan ? '' : `<div class="note col"><p>The size is a guess: ${m2(n.w)} m wide by ${m2(n.d)} m deep. If you have a tape measure handy, type the real numbers. You can also do this later under Room.</p><div class="two"><label>Left to right, m<input id="fix-w" type="number" inputmode="decimal" step="0.01" value="${m2(n.w)}"></label><label>Front to back, m<input id="fix-d" type="number" inputmode="decimal" step="0.01" value="${m2(n.d)}"></label></div><button class="btn wide" data-act="fixSize">I measured it, save</button></div>`}
    <button class="btn main wide" data-act="firstJob" data-id="${r.id}">Show me the first job</button><button class="btn line wide" data-act="closeSheet">Look around the room</button>`);
    toast(res.first ? 'Room mapped' : 'Room updated', () => { closeSheet(); Store.bulk(res.undo.reverse()).catch(() => {}); });
  } catch (e) { console.warn('read failed', e); if (S.scan === c) { c.busy = false; vScan(Ask.says(e)); } }
}

function resize(r, w, d, h) { // keep furniture in the same relative spot when the walls move
  const n = { ...r, w: num(w, 80, 2000, r.w), d: num(d, 80, 2000, r.d), h: num(h, 180, 600, r.h), measured: true }, kx = n.w / r.w, kz = n.d / r.d, ops = [];
  n.openings = (r.openings || []).map(o => { const L = o.wall === 'back' || o.wall === 'front' ? n.w : n.d; return { ...o, at: num(o.at * (o.wall === 'back' || o.wall === 'front' ? kx : kz), 0, Math.max(0, L - o.width), 0) }; });
  if (r.voids) n.voids = r.voids.map(v => { const x = Math.round(v.x * kx), z = Math.round(v.z * kz); return { x, z, w: Math.round((v.x + v.w) * kx) - x, d: Math.round((v.z + v.d) * kz) - z }; });
  ops.push(['put', 'rooms', r.id, n]);
  for (const i of Store.of('items', r.id)) { const q = { ...i, x: i.x * kx, z: i.z * kz }; ops.push(['put', 'items', i.id, { ...q, ...keepInside(n, q) }]); }
  for (const s of Store.of('stuff', r.id)) if (s.state === 'out') ops.push(['put', 'stuff', s.id, { ...s, x: s.x * kx, z: s.z * kz }]);
  for (const l of Store.of('layouts', r.id)) ops.push(['put', 'layouts', l.id, { ...l, items: Object.fromEntries(Object.entries(l.items || {}).map(([k, i]) => { const q = { ...i, x: i.x * kx, z: i.z * kz }; return [k, { ...q, ...keepInside(n, q) }]; })) }]);
  Store.bulk(ops).catch(() => {});
}
function saveItem(id, part) {
  const r = Store.rooms[S.room], L = Store.layouts[S.layout], old = L ? L.items[id] : Store.items[id]; if (!old) return;
  const n = { ...old, ...part }; Object.assign(n, keepInside(r, n));
  L ? Store.patch('layouts', L.id, { items: { ...L.items, [id]: n } }) : Store.put('items', id, n);
}
async function complete(id) {
  const [kind, rid, up] = id.split(':');
  if (kind === 'up') { const r = Store.rooms[rid], old = structuredClone(r); Store.patch('rooms', rid, { upkeep: { ...r.upkeep, [up]: { ...(r.upkeep?.[up] || {}), last: Date.now(), flag: false } } }); toast(`${UPKEEP[up][0]}: done`, () => Store.put('rooms', rid, old)); }
  else {
    const t = Store.tasks[id]; if (!t || t.done) return; const things = (t.stuff || []).filter(i => Store.stuff[i]?.state === 'out'), was = things.map(i => structuredClone(Store.stuff[i])), old = structuredClone(t);
    if (complete.busy) return; complete.busy = true; if (S.timer?.id === id) S.timer = null;
    try { await stage?.pop(things); } finally { complete.busy = false; }
    Store.put('tasks', id, { ...t, done: true, doneAt: Date.now() });
    for (const s of was) Store.put('stuff', s.id, { ...s, state: ['bin', 'donate'].includes(s.action) ? 'gone' : 'away' });
    toast(['Done. The room just got clearer.', 'Nice. One less thing.', 'Done. That counts.'][Math.floor(Math.random() * 3)], () => { Store.put('tasks', id, old); was.forEach(s => Store.put('stuff', s.id, s)); });
  }
  if (S.timer?.id === id) S.timer = null; render(true);
}
async function busy(kind, fn) {
  if (S.busy) return; S.busy = kind; S.ctl = new AbortController(); render(true);
  try { await fn(S.ctl.signal); } catch (e) { console.warn(kind, e); const m = Ask.says(e); if (m) toast(m); } finally { S.busy = null; render(true); }
}

// ---------- what buttons do ----------
const act = {
  tab: v => { S.tab = v; S.arrange = false; if (v === 'house') { S.room = ''; S.layout = S.item = S.thing = ''; } hash(); }, back: () => { S.room = ''; S.layout = S.item = S.thing = ''; hash(); },
  room: (v, id) => { S.tab = 'house'; S.room = id; S.seg = 'todo'; S.layout = S.item = S.thing = ''; S.photo = 0; S.arrange = false; hash(); }, seg: v => { S.seg = v; S.item = S.thing = ''; if (v !== 'layout') S.layout = ''; },
  time: v => { S.time = +v; }, focus: v => { S.focus = S.focus === v ? '' : v; }, clearFilter: () => { S.time = 0; S.focus = ''; }, level: v => { S.level = +v; }, recentre: () => { stage?.fit(true); return false; },
  go: (v, id) => { S.timer = { id, at: Date.now() }; }, stop: () => { S.timer = null; }, skip: (v, id) => { S.timer = null; S.skip[id] = (S.skip[id] || 0) + 1; }, doNow: (v, id) => { S.tab = 'now'; S.time = 0; S.focus = ''; S.timer = { id, at: Date.now() }; hash(); },
  done: (v, id) => { complete(id); return false; }, undone: (v, id) => { const t = Store.tasks[id]; Store.patch('tasks', id, { done: false, doneAt: 0 }); for (const s of t.stuff || []) if (Store.stuff[s] && Store.stuff[s].state !== 'out') Store.patch('stuff', s, { state: 'out' }); },
  step: (v, id) => { const t = Store.tasks[id], steps = t.steps.map((s, k) => k === +v ? { ...s, done: !s.done } : s); Store.patch('tasks', id, { steps }); if (steps.every(s => s.done)) { complete(id); return false; } },
  split: (v, id) => { busy('split', async sig => { const t = Store.tasks[id], a = await Ask.split(t, Store.rooms[t.roomId], sig); if (a.length) { await Store.patch('tasks', id, { steps: a.map(t => ({ t, done: false })) }); } }); return false; },
  upDone: (v, id) => { complete(`up:${id}:${v}`); return false; },
  thing: (v, id) => { S.thing = S.thing === id ? '' : id; }, photo: v => { S.photo = +v; }, findThing: (v, id) => { const s = Store.stuff[id]; S.tab = 'house'; S.room = s.roomId; S.seg = 'stuff'; S.thing = s.state === 'out' ? id : ''; S.photo = s.photo || 0; S.layout = S.item = ''; hash(); },
  away: (v, id) => { const s = structuredClone(Store.stuff[id]); (stage?.pop([id]) || Promise.resolve()).then(() => { Store.patch('stuff', id, { state: ['bin', 'donate', 'keep'].includes(s.action) ? 'gone' : 'away' }); if (S.thing === id) S.thing = ''; toast(`${s.name}: sorted`, () => Store.put('stuff', id, s)); render(true); }); return false; },
  viewShot: (v, id) => { const s = Store.scans[id]; sheet(`<h2>${fmtDay(new Date(s.at), { day: 'numeric', month: 'long', year: 'numeric' })}</h2>${s.photos.map(p => `<div class="shot"><img src="/_blob/${esc(p)}" alt="Room photo"></div>`).join('')}<div class="row"><button class="btn grow" data-act="closeSheet">Close</button>${s.id !== Store.rooms[s.roomId]?.lastScan ? `<button class="btn line" data-act="dropScan" data-id="${s.id}">Delete these photos</button>` : ''}</div>`); return false; },
  dropScan: async (v, id) => { const s = Store.scans[id]; closeSheet(); for (const p of s.photos || []) await Store.assets?.delete(p).catch(() => {}); Store.del('scans', id); render(true); toast('Photos deleted'); },
  arrange: () => { S.arrange = !S.arrange; }, closeSheet: () => { closeSheet(); return false; }, cancel: () => { S.ctl?.abort(); if (S.scan) { S.scan.busy = false; vScan(); } },
  addRoom: () => { sheet(`<h2>Which room?</h2><div class="row">${Object.entries(ROOM_TYPES).map(([k, v]) => chip('newRoom', k, v[0])).join('')}</div><button class="btn line wide" data-act="closeSheet">Cancel</button>`); return false; },
  newRoom: v => {
    const [base, w, d, floor, fc] = ROOM_TYPES[v], names = new Set(Object.values(Store.rooms).map(r => r.name)); let name = base, n = 2; while (names.has(name)) name = `${base} ${n++}`;
    const lv = Object.values(Store.rooms).filter(r => (r.level || 0) === S.level), right = Math.max(0, ...lv.map(r => (r.x || 0) + r.w + 12)), id = Store.uid();
    Store.put('rooms', id, { name, type: v, w, d, h: 240, x: lv.length ? right : 0, z: 0, level: S.level, wallColor: '#f6f2ea', floorColor: fc, floor, openings: [], upkeep: {}, at: Date.now() });
    if (v === 'spare' && !house().roomId && house().arrives) Store.put('meta', 'house', { ...house(), roomId: id });
    S.tab = 'house'; S.room = id; S.seg = 'todo'; S.layout = S.item = S.thing = ''; hash(); S.scan = { roomId: id, files: [] }; vScan();
  },
  scan: (v, id) => { S.scan = { roomId: id, files: [] }; vScan(); return false; }, morePhotos: () => { if (S.scan) S.scan.note = $('#scanNote')?.value || S.scan.note; $('#pick').click(); return false; }, dropShot: v => { S.scan.note = $('#scanNote')?.value || ''; URL.revokeObjectURL(S.scan.files.splice(+v, 1)[0].url); vScan(); return false; },
  read: () => { readRoom(); return false; }, closeScan: () => { S.scan?.files.forEach(f => URL.revokeObjectURL(f.url)); S.scan = null; closeSheet(); },
  fixSize: () => { const r = Store.rooms[S.room]; resize(r, $('#fix-w').value * 100, $('#fix-d').value * 100, r.h); closeSheet(); toast('Size saved'); }, firstJob: (v, id) => { closeSheet(); S.tab = 'now'; S.focus = id; S.time = 0; hash(); },
  layout: v => { S.layout = v; S.item = ''; }, item: (v, id) => { S.item = id; }, want: v => { S.want = v; },
  turn: v => { const i = layoutItems(Store.rooms[S.room]).find(i => i.id === S.item); saveItem(i.id, { rot: ((i.rot || 0) + +v + 360) % 360 }); },
  fix: () => { const i = layoutItems(Store.rooms[S.room]).find(i => i.id === S.item); saveItem(i.id, { fixed: !i.fixed }); },
  addItem: () => { const r = Store.rooms[S.room], k = $('#newKind').value, id = Store.uid(), it = { ...cleanItem({ kind: k, x: r.w / 2, z: r.d / 2 }, r), id }, L = Store.layouts[S.layout]; L ? Store.patch('layouts', L.id, { items: { ...L.items, [id]: it } }) : Store.put('items', id, it); S.item = id; $('#panel').scrollTop = 0; },
  copyItem: () => { const r = Store.rooms[S.room], i = layoutItems(r).find(i => i.id === S.item), id = Store.uid(), n = { ...i, id, fixed: false, x: i.x + 30, z: i.z + 30 }, L = Store.layouts[S.layout]; Object.assign(n, keepInside(r, n)); L ? Store.patch('layouts', L.id, { items: { ...L.items, [id]: n } }) : Store.put('items', id, n); S.item = id; },
  dropItem: () => { const id = S.item, L = Store.layouts[S.layout]; S.item = ''; if (L) { const old = L.items, { [id]: _, ...items } = old; Store.patch('layouts', L.id, { items }); toast('Removed', () => Store.patch('layouts', L.id, { items: old })); } else { const old = Store.items[id]; Store.del('items', id); toast(`${old.name} removed`, () => Store.put('items', id, old)); } },
  blankIdea: () => { const r = Store.rooms[S.room], id = Store.uid(); Store.put('layouts', id, { roomId: r.id, name: `My idea ${Store.of('layouts', r.id).length + 1}`, why: '', moves: [], items: Object.fromEntries(layoutItems(r).map(i => [i.id, i])), at: Date.now() }); S.layout = id; S.item = ''; $('#panel').scrollTop = 0; toast('Copied. Tap a piece, then drag it.'); },
  suggest: () => { const r = Store.rooms[S.room], items = layoutItems(r), want = $('#want').value.trim() || 'a room that is easier to use and keep tidy'; S.want = want; busy('layout', async sig => { const a = await Ask.layout(r, items, want, sig), id = Store.uid(); await Store.put('layouts', id, { roomId: r.id, name: a.name, why: a.why, note: a.note, moves: a.moves, items: Object.fromEntries(a.items.map(i => [i.id, i])), at: Date.now() }); if (S.room === r.id) { S.seg = 'layout'; S.layout = id; S.item = ''; $('#panel').scrollTop = 0; } toast('New layout ready'); }); return false; },
  movesToJobs: () => { const L = Store.layouts[S.layout]; Store.bulk(L.moves.map((m, k) => ['put', 'tasks', Store.uid(), { roomId: L.roomId, by: 'layout', title: m.title, why: m.people > 1 ? `Get someone to help. Part of "${L.name}".` : `Part of "${L.name}".`, mins: m.mins, kind: 'move', order: k, done: false, at: Date.now() }])).catch(() => {}); Store.patch('layouts', L.id, { queued: true }); toast('Added to your jobs'); },
  makeReal: () => { const L = structuredClone(Store.layouts[S.layout]), old = Store.of('items', L.roomId).map(i => structuredClone(i)), ops = Object.values(L.items).map(i => ['put', 'items', i.id, { ...i, roomId: L.roomId }]), keep = new Set(Object.keys(L.items)); for (const i of old) if (!keep.has(i.id)) ops.push(['del', 'items', i.id]); ops.push(['del', 'layouts', L.id]); S.layout = S.item = ''; Store.bulk(ops).catch(() => {}); toast('Saved as how the room is now', () => { const was = new Set(old.map(i => i.id)); Store.bulk([...[...keep].filter(i => !was.has(i)).map(i => ['del', 'items', i]), ...old.map(i => ['put', 'items', i.id, i]), ['put', 'layouts', L.id, L]]).catch(() => {}); }); },
  dropIdea: () => { const L = structuredClone(Store.layouts[S.layout]); S.layout = S.item = ''; Store.del('layouts', L.id); toast('Idea deleted', () => Store.put('layouts', L.id, L)); },
  addOpen: v => { const r = Store.rooms[S.room]; Store.patch('rooms', r.id, { openings: [...(r.openings || []), { id: Store.uid(), type: v, wall: v === 'door' ? 'front' : 'back', at: 40, width: v === 'door' ? 82 : 120, sill: 90, height: 110 }] }); }, dropOpen: (v, id) => { const r = Store.rooms[S.room]; Store.patch('rooms', r.id, { openings: r.openings.filter(o => o.id !== id) }); },
  askDropRoom: () => { const r = Store.rooms[S.room]; sheet(`<h2>Delete the ${esc(r.name.toLowerCase())}?</h2><p>Its furniture, photos, jobs and layouts go too. This can't be undone.</p><button class="btn main wide" data-act="dropRoom">Delete it</button><button class="btn line wide" data-act="closeSheet">Keep it</button>`); return false; },
  dropRoom: () => { const id = S.room, ops = [['del', 'rooms', id]]; for (const s of Store.of('scans', id)) for (const p of s.photos || []) Store.assets?.delete(p).catch(() => {}); for (const c of ['items', 'layouts', 'stuff', 'tasks', 'scans']) for (const v of Store.of(c, id)) ops.push(['del', c, v.id]); if (house().roomId === id) ops.push(['put', 'meta', 'house', { ...house(), roomId: '' }]); closeSheet(); S.room = S.layout = ''; Store.bulk(ops).catch(() => {}); hash(); toast('Room deleted'); },
  rethink: () => { const want = $('#want').value.trim(); S.want = want; busy('house', async sig => { const a = await Ask.house(want, sig); if (!a.moves.length) throw { code: 'invalid_json' }; await Store.put('meta', 'ideas', a); }); return false; },
  takeMove: v => { const I = Store.meta.ideas, m = I.moves[+v]; Store.bulk((m.jobs.length ? m.jobs : [{ title: m.title, mins: 15 }]).map((j, k) => ['put', 'tasks', Store.uid(), { roomId: m.roomId, by: 'house', title: j.title, why: `Part of: ${m.title}`, mins: j.mins, kind: 'move', order: k, done: false, at: Date.now() }])).catch(() => {}); Store.put('meta', 'ideas', { ...I, moves: I.moves.map((x, k) => k === +v ? { ...x, taken: true } : x) }); toast('Added to your jobs'); }
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (!b || b.disabled) return; if (act[b.dataset.act](b.dataset.v, b.dataset.id) !== false) render(true); });
document.addEventListener('submit', e => { e.preventDefault(); if (e.target.dataset.form !== 'addTask') return; const t = $('#draft').value.trim(); if (!t) return; S.draft = ''; Store.put('tasks', Store.uid(), { roomId: S.room, by: 'me', title: t.slice(0, 140), mins: 10, kind: 'other', order: 0, done: false, at: Date.now() }); render(true); });
document.addEventListener('input', e => { const t = e.target; if (t.id === 'q') { S.q = t.value; $('#stuffList').innerHTML = stuffRows(); } if (t.id === 'draft') S.draft = t.value; if (t.id === 'want') S.want = t.value; if (t.id === 'g-budget') $('#budgetOut').textContent = t.value; if (t.id === 'scanNote' && S.scan) S.scan.note = t.value; });
document.addEventListener('change', e => {
  const t = e.target, d = t.dataset, r = Store.rooms[S.room], v = t.value;
  if (d.item) {
    const i = layoutItems(r).find(i => i.id === S.item); if (!i) return; const h = halfExtents(i);
    if (d.item === 'name') saveItem(i.id, { name: v.trim().slice(0, 40) || kindOf(i).name }); else if (d.item === 'color') saveItem(i.id, { color: v });
    else if (d.item === 'kind') { const K = KINDS[v]; saveItem(i.id, { kind: v, name: i.name === kindOf(i).name ? K.name : i.name, w: K.w, d: K.d, h: K.h, color: K.c }); }
    else if (d.item === 'x') saveItem(i.id, { x: num(v, 0, 3000, i.x - h.x) + h.x }); else if (d.item === 'z') saveItem(i.id, { z: num(v, 0, 3000, i.z - h.z) + h.z }); else saveItem(i.id, { [d.item]: num(v, 1, 600, i[d.item]) });
  } else if ('send' in d && v) { const i = Store.items[S.item], q = Store.rooms[v]; S.item = ''; const n = { ...i, roomId: v, fixed: false, x: q.w / 2, z: q.d / 2 }; Store.put('items', i.id, { ...n, ...keepInside(q, n) }); toast(`${i.name} moved to the ${q.name.toLowerCase()}`, () => Store.put('items', i.id, i)); }
  else if (d.size) resize(r, d.size === 'w' ? v * 100 : r.w, d.size === 'd' ? v * 100 : r.d, d.size === 'h' ? v * 100 : r.h);
  else if (d.open) { Store.patch('rooms', r.id, { openings: r.openings.map(o => { if (o.id !== d.open) return o; const n = { ...o, [d.k]: d.k === 'type' || d.k === 'wall' ? v : num(v, 0, 2000, o[d.k]) }, L = n.wall === 'back' || n.wall === 'front' ? r.w : r.d; n.width = Math.min(L, Math.max(30, n.width)); n.at = Math.min(L - n.width, Math.max(0, n.at)); return n; }) }); }
  else if (d.room) { const n = { [d.room]: d.room === 'level' ? +v : d.room === 'name' ? v.trim().slice(0, 40) || r.name : v }; if (d.room === 'level') { const o = Object.values(Store.rooms).filter(q => q.id !== r.id && (q.level || 0) === +v); n.x = o.length ? Math.max(...o.map(q => (q.x || 0) + q.w + 12)) : 0; n.z = 0; S.level = +v; } Store.patch('rooms', r.id, n); }
  else if (d.guest) Store.put('meta', 'house', { ...house(), [d.guest]: d.guest === 'budget' ? +v : v, ...(d.guest === 'arrives' ? { approx: false } : {}) });
  else return;
  t.matches('select,[type=color],[type=range],[type=date]') ? render(true) : (held = true, syncStage());
});
document.addEventListener('focusout', () => setTimeout(() => { if (held) render(); }, 120));
$('#sheet').addEventListener('cancel', e => { if (S.scan?.busy) e.preventDefault(); else if (S.scan) { S.scan.files.forEach(f => URL.revokeObjectURL(f.url)); S.scan = null; } });

// ---------- start ----------
const rooms3d = ref => Store.rooms[ref.type === 'room' ? ref.id : ref.room.id];
function hash() { const h = S.tab === 'house' && S.room ? 'room-' + S.room : S.tab; try { history.replaceState(null, '', '#' + h); } catch { /* the frame may refuse */ } }
function route() { const h = location.hash.slice(1); if (TABS[h]) { S.tab = h; S.room = ''; } else if (h.startsWith('room-')) { S.tab = 'house'; S.room = h.slice(5); } }
function snapRoom(room, x, z) { // line walls up with neighbours, leaving one wall's thickness between
  const T = 12, R = 25; let bx = R, bz = R, X = Math.round(x), Z = Math.round(z);
  for (const o of Object.values(Store.rooms)) if (o.id !== room.id && (o.level || 0) === (room.level || 0)) {
    const ox = o.x || 0, oz = o.z || 0;
    for (const c of [ox + o.w + T, ox - room.w - T, ox, ox + o.w - room.w]) if (Math.abs(x - c) < bx) { bx = Math.abs(x - c); X = c; }
    for (const c of [oz + o.d + T, oz - room.d - T, oz, oz + o.d - room.d]) if (Math.abs(z - c) < bz) { bz = Math.abs(z - c); Z = c; }
  }
  return { x: X, z: Z };
}
try {
  stage = new Stage($('#gl'), $('#labels'), {
    snapRoom, moveRoom: (id, at) => { Store.patch('rooms', id, at); render(); }, moveItem: (id, at) => { saveItem(id, at); render(true); },
    pick: ref => {
      if (S.tab === 'house' && !S.room) { if (ref && !S.arrange && rooms3d(ref)) { act.room('', ref.type === 'room' ? ref.id : ref.room.id); render(true); } return; }
      if (S.tab !== 'house') { if (ref && S.tab === 'now') return; return; }
      if (ref?.type === 'item') { S.seg = 'layout'; S.item = S.item === ref.id ? '' : ref.id; } else if (ref?.type === 'stuff') { S.seg = 'stuff'; S.layout = ''; S.thing = ref.id; S.photo = Store.stuff[ref.id]?.photo || 0; } else { S.item = S.thing = ''; }
      render(true); document.getElementById(ref?.type === 'item' ? 'edit' : 't-' + S.thing)?.scrollIntoView({ block: 'nearest' });
    }
  });
} catch (e) { console.warn('no 3D', e); fail3d = true; }
addEventListener('hashchange', () => { route(); render(true); });
const boot = saved => { route(); if (saved?.S) Object.assign(S, saved.S); render(true); Store.start(() => render()); };
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ S: Object.fromEntries(['tab', 'room', 'seg', 'layout', 'item', 'time', 'focus', 'timer', 'level', 'q', 'draft', 'want'].map(k => [k, S[k]])) }));
hot?.ready ? hot.ready(boot) : boot(hot?.data);
