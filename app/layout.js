// Room geometry and "does this layout work?" checks. All sizes are centimetres.
// Plan axes: x runs left to right (0..w), z runs back to front (0..d).
// Rotation 0 means the piece has its back to the back wall and faces the front.

const KINDS = {
  bed:        { name: 'Bed',            w: 140, d: 200, h: 50,  c: '#5b7bd5', reach: 1 },
  sofa:       { name: 'Sofa',           w: 200, d: 90,  h: 80,  c: '#d98a5b', reach: 1 },
  chair:      { name: 'Chair',          w: 50,  d: 52,  h: 88,  c: '#e8b44c' },
  armchair:   { name: 'Armchair',       w: 85,  d: 85,  h: 85,  c: '#c9706a', reach: 1 },
  desk:       { name: 'Desk',           w: 120, d: 60,  h: 74,  c: '#c99a6b', front: 60, reach: 1 },
  table:      { name: 'Table',          w: 140, d: 80,  h: 74,  c: '#b9834f' },
  coffeetable:{ name: 'Coffee table',   w: 100, d: 55,  h: 42,  c: '#b9834f' },
  nightstand: { name: 'Bedside table',  w: 45,  d: 40,  h: 55,  c: '#d8b48a' },
  drawers:    { name: 'Chest of drawers', w: 90, d: 48, h: 95,  c: '#e2c9a6', front: 55, reach: 1 },
  wardrobe:   { name: 'Wardrobe',       w: 120, d: 60,  h: 200, c: '#efe6d8', front: 60, reach: 1 },
  shelf:      { name: 'Shelves',        w: 80,  d: 30,  h: 180, c: '#c99a6b', front: 40, reach: 1 },
  cabinet:    { name: 'Cabinet',        w: 120, d: 45,  h: 75,  c: '#d8b48a', front: 45, reach: 1 },
  tv:         { name: 'TV',             w: 120, d: 12,  h: 70,  c: '#23253a', loose: 1 },
  lamp:       { name: 'Lamp',           w: 35,  d: 35,  h: 150, c: '#ffe08a', loose: 1 },
  plant:      { name: 'Plant',          w: 40,  d: 40,  h: 90,  c: '#4fa36a', loose: 1 },
  rug:        { name: 'Rug',            w: 200, d: 140, h: 1,   c: '#e58fa5', flat: 1 },
  mirror:     { name: 'Mirror',         w: 60,  d: 6,   h: 160, c: '#bcd3ea', loose: 1 },
  fridge:     { name: 'Fridge',         w: 70,  d: 70,  h: 180, c: '#dfe4ea', front: 70, reach: 1 },
  oven:       { name: 'Oven',           w: 60,  d: 60,  h: 90,  c: '#cfd4dc', front: 70, reach: 1 },
  counter:    { name: 'Kitchen bench',  w: 180, d: 60,  h: 90,  c: '#f3efe8', front: 60 },
  sink:       { name: 'Sink',           w: 60,  d: 50,  h: 88,  c: '#ffffff', front: 50, reach: 1 },
  washer:     { name: 'Washing machine',w: 60,  d: 60,  h: 85,  c: '#eef1f5', front: 60, reach: 1 },
  toilet:     { name: 'Toilet',         w: 40,  d: 68,  h: 80,  c: '#ffffff', front: 45, reach: 1 },
  bath:       { name: 'Bath',           w: 170, d: 75,  h: 56,  c: '#ffffff', reach: 1 },
  shower:     { name: 'Shower',         w: 90,  d: 90,  h: 200, c: '#bfe0f2', reach: 1 },
  bin:        { name: 'Bin',            w: 30,  d: 30,  h: 45,  c: '#8b90a5', loose: 1 },
  basket:     { name: 'Laundry basket', w: 45,  d: 35,  h: 55,  c: '#e9d3ad', loose: 1 },
  box:        { name: 'Storage box',    w: 60,  d: 40,  h: 35,  c: '#d2a36c', loose: 1 }
};
const kindOf = i => KINDS[i.kind] || KINDS.box;

// Rooms that aren't plain rectangles list the corners that are missing in room.voids: [{x,z,w,d}].
// Every void sits in a corner of the box, so each side still has exactly one wall at any point along it.
const voids = room => room.voids || [];
const inVoid = (room, x, z) => voids(room).some(v => x > v.x && x < v.x + v.w && z > v.z && z < v.z + v.d);
const voidShape = v => [[v.x, v.z], [v.x + v.w, v.z], [v.x + v.w, v.z + v.d], [v.x, v.z + v.d]];
const floorArea = room => (room.w * room.d - voids(room).reduce((s, v) => s + v.w * v.d, 0)) / 1e4;
// How far across the room a wall stands at `t` along it: z for back and front walls, x for left and right.
function wallAt(room, wall, t) {
  let p = wall === 'front' ? room.d : wall === 'right' ? room.w : 0;
  for (const v of voids(room)) {
    const flat = wall === 'back' || wall === 'front'; if (flat ? t <= v.x || t >= v.x + v.w : t <= v.z || t >= v.z + v.d) continue;
    if (wall === 'back' && v.z <= 0) p = Math.max(p, v.z + v.d);
    if (wall === 'front' && v.z + v.d >= room.d) p = Math.min(p, v.z);
    if (wall === 'left' && v.x <= 0) p = Math.max(p, v.x + v.w);
    if (wall === 'right' && v.x + v.w >= room.w) p = Math.min(p, v.x);
  }
  return p;
}
// The straight pieces a wall is made of: from a to b along it, standing at p.
function wallRuns(room, wall) {
  const flat = wall === 'back' || wall === 'front', L = flat ? room.w : room.d, out = [];
  const cuts = [...new Set([0, L, ...voids(room).flatMap(v => flat ? [v.x, v.x + v.w] : [v.z, v.z + v.d])])].filter(c => c >= 0 && c <= L).sort((a, b) => a - b);
  for (let k = 1; k < cuts.length; k++) { const p = wallAt(room, wall, (cuts[k - 1] + cuts[k]) / 2), last = out[out.length - 1]; if (last?.p === p) last.b = cuts[k]; else out.push({ a: cuts[k - 1], b: cuts[k], p }); }
  return out;
}
// The floor as rectangles, front to back.
function floorBands(room) {
  const cuts = [...new Set([0, room.d, ...voids(room).flatMap(v => [v.z, v.z + v.d])])].filter(c => c >= 0 && c <= room.d).sort((a, b) => a - b);
  return cuts.slice(1).map((z1, k) => { const z = cuts[k], m = (z + z1) / 2, x = wallAt(room, 'left', m); return { x, z, w: wallAt(room, 'right', m) - x, d: z1 - z }; }).filter(b => b.w > 0);
}

// Half extents of the rotated footprint, for keeping a piece inside the walls.
function halfExtents(i) {
  const a = (i.rot || 0) * Math.PI / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  return { x: (i.w * c + i.d * s) / 2, z: (i.w * s + i.d * c) / 2 };
}
function keepInside(room, i) {
  const h = halfExtents(i), cl = (v, half, max) => half * 2 >= max ? max / 2 : Math.min(max - half, Math.max(half, v));
  let x = cl(i.x, h.x, room.w), z = cl(i.z, h.z, room.d);
  for (const v of voids(room)) { // slide it out of a missing corner by the shorter way
    const nx = v.x <= 0 ? v.x + v.w + h.x : v.x - h.x, nz = v.z <= 0 ? v.z + v.d + h.z : v.z - h.z;
    if (x + h.x <= v.x + 1 || x - h.x >= v.x + v.w - 1 || z + h.z <= v.z + 1 || z - h.z >= v.z + v.d - 1) continue;
    const okX = nx - h.x >= 0 && nx + h.x <= room.w, okZ = nz - h.z >= 0 && nz + h.z <= room.d;
    if (okX && (!okZ || Math.abs(nx - x) <= Math.abs(nz - z))) x = nx; else if (okZ) z = nz;
  }
  return { x: Math.round(x), z: Math.round(z) };
}
// Corners of a w by d rectangle centred on the piece, moved forward by `fwd`.
function corners(i, w = i.w, d = i.d, fwd = 0) {
  const a = (i.rot || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]
    .map(([x, z]) => { z += fwd; return [i.x + x * c + z * s, i.z - x * s + z * c]; });
}
// How deep two convex shapes overlap, in cm. 0 means they don't touch.
function overlap(A, B) {
  let depth = Infinity;
  for (const P of [A, B]) for (let k = 0; k < P.length; k++) {
    const [x1, z1] = P[k], [x2, z2] = P[(k + 1) % P.length], n = Math.hypot(x2 - x1, z2 - z1) || 1;
    const nx = (z2 - z1) / n, nz = -(x2 - x1) / n;
    const pr = Q => { const v = Q.map(p => p[0] * nx + p[1] * nz); return [Math.min(...v), Math.max(...v)]; };
    const [a0, a1] = pr(A), [b0, b1] = pr(B), o = Math.min(a1, b1) - Math.max(a0, b0);
    if (o <= 0) return 0;
    depth = Math.min(depth, o);
  }
  return depth;
}
function pointIn(i, x, z, grow = 0) {
  const a = (i.rot || 0) * Math.PI / 180, dx = x - i.x, dz = z - i.z;
  const lx = dx * Math.cos(a) - dz * Math.sin(a), lz = dx * Math.sin(a) + dz * Math.cos(a);
  return Math.abs(lx) <= i.w / 2 + grow && Math.abs(lz) <= i.d / 2 + grow;
}
const onFloor = i => !kindOf(i).flat && (i.y || 0) < 30;

// The clear patch of floor a door needs, as a polygon.
function doorZone(room, o, deep = 80) {
  const a = o.at, b = o.at + o.width, p = wallAt(room, o.wall, (a + b) / 2), q = o.wall === 'back' || o.wall === 'left' ? p + deep : p - deep, lo = Math.min(p, q), hi = Math.max(p, q);
  return o.wall === 'back' || o.wall === 'front' ? [[a, lo], [b, lo], [b, hi], [a, hi]] : [[lo, a], [hi, a], [hi, b], [lo, b]];
}

// Everything worth knowing about a layout: free floor, and plain-English problems.
function checkLayout(room, items) {
  const issues = [], solid = items.filter(onFloor), nm = i => i.name || kindOf(i).name;
  const built = new Set(items.filter(i => i.fixed).map(i => i.id));
  const add = (text, ...ids) => { if (!ids.every(id => built.has(id))) issues.push({ text, ids }); }; // built-in things are where they are
  for (const i of items) {
    const h = halfExtents(i);
    if (h.x * 2 > room.w + 2 || h.z * 2 > room.d + 2) add(`${nm(i)} is too big for this room that way round`, i.id);
    else if (i.x - h.x < -3 || i.x + h.x > room.w + 3 || i.z - h.z < -3 || i.z + h.z > room.d + 3) add(`${nm(i)} goes through a wall`, i.id);
    else if (!kindOf(i).flat && voids(room).some(v => overlap(corners(i), voidShape(v)) > 3)) add(`${nm(i)} goes through a wall`, i.id);
    if ((i.y || 0) + i.h > room.h + 2) add(`${nm(i)} is taller than the ceiling`, i.id);
  }
  for (let a = 0; a < items.length; a++) for (let b = a + 1; b < items.length; b++) {
    const p = items[a], q = items[b];
    if (kindOf(p).flat || kindOf(q).flat) continue;
    const py = p.y || 0, qy = q.y || 0;
    if (Math.min(py + p.h, qy + q.h) - Math.max(py, qy) < 3) continue;
    const tuck = [p, q].some(i => i.kind === 'chair') && [p, q].some(i => i.kind === 'desk' || i.kind === 'table');
    if (!tuck && overlap(corners(p), corners(q)) > 5) add(`${nm(p)} and ${nm(q)} overlap`, p.id, q.id);
  }
  const ways = (room.openings || []).filter(o => o.type !== 'window'), doors = ways.filter(o => o.type === 'door' || o.width <= 120);
  for (const o of doors) for (const i of solid)
    if (overlap(corners(i), doorZone(room, o, Math.min(80, o.width))) > 8) add(`${nm(i)} is in the way of the door`, i.id);
  for (const i of solid) {
    const f = kindOf(i).front;
    if (!f) continue;
    const zone = corners(i, i.w * .9, f, i.d / 2 + f / 2);
    const inRoom = zone.every(([x, z]) => x > -8 && z > -8 && x < room.w + 8 && z < room.d + 8) && !voids(room).some(v => overlap(zone, voidShape(v)) > 8);
    const by = solid.find(j => j !== i && j.kind !== 'chair' && !kindOf(j).loose && overlap(zone, corners(j)) > 12);
    if (!inRoom) add(`${nm(i)} is too close to a wall to use`, i.id);
    else if (by) add(`${nm(by)} blocks the front of ${nm(i)}`, by.id, i.id);
  }
  // Walk the floor on a 10 cm grid as a 50 cm wide person coming in from the door.
  const G = 10, nx = Math.ceil(room.w / G), nz = Math.ceil(room.d / G);
  let free = 0, floor = 0; const walk = new Uint8Array(nx * nz);
  for (let x = 0; x < nx; x++) for (let z = 0; z < nz; z++) {
    const X = (x + .5) * G, Z = (z + .5) * G;
    if (inVoid(room, X, Z)) continue;
    floor++; if (!solid.some(i => pointIn(i, X, Z))) free++;
    if (!solid.some(i => !kindOf(i).loose && i.kind !== 'chair' && pointIn(i, X, Z, 22))) walk[x + z * nx] = 1;
  }
  if (ways.length) {
    const seen = new Uint8Array(nx * nz), queue = [];
    for (const o of ways) {
      const zone = doorZone(room, o, 60), xs = zone.map(p => p[0]), zs = zone.map(p => p[1]);
      for (let x = 0; x < nx; x++) for (let z = 0; z < nz; z++) {
        const X = (x + .5) * G, Z = (z + .5) * G, k = x + z * nx;
        if (walk[k] && X >= Math.min(...xs) && X <= Math.max(...xs) && Z >= Math.min(...zs) && Z <= Math.max(...zs)) { seen[k] = 1; queue.push(k); }
      }
    }
    while (queue.length) {
      const k = queue.pop(), x = k % nx, z = (k - x) / nx;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + a, Z = z + b, n = X + Z * nx;
        if (X >= 0 && Z >= 0 && X < nx && Z < nz && walk[n] && !seen[n]) { seen[n] = 1; queue.push(n); }
      }
    }
    for (const i of solid) if (kindOf(i).reach) {
      let ok = false;
      for (let k = 0; k < seen.length && !ok; k++) if (seen[k]) ok = pointIn(i, (k % nx + .5) * G, (Math.floor(k / nx) + .5) * G, 38);
      if (!ok) add(`You can't easily walk from the door to ${nm(i)}`, i.id);
    }
  }
  return { free: Math.round(free / (floor || 1) * 100), issues, area: floorArea(room) };
}
