// Turns saved House reset data into a GLB that Unreal Engine (or Blender) can import at real size.
// node export.js <data.json> <folder of an unpacked three@0.160 package> <out.glb>
// data.json holds { rooms: {id: room}, items: {id: item} }. Keep it out of git: it describes someone's home.
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const [, , dataFile, threeDir, out] = process.argv, APP = path.join(__dirname, '../../app');

function build(data) { // runs in the page
  const T = .06, tidy = s => s.replace(/[^a-z0-9]+/gi, ' ').trim().split(' ').map(w => w[0].toUpperCase() + w.slice(1)).join('');
  const used = {}, name = s => { const n = used[s] = (used[s] || 0) + 1; return n > 1 ? `${s}_${n}` : s; };
  const shared = {}, house = new THREE.Group(), ceilings = new THREE.Group(), lights = new THREE.Group();
  house.name = 'House'; ceilings.name = 'Ceilings'; lights.name = 'Lights'; house.add(ceilings, lights);

  Stage.prototype.floorTexture = (kind, color, w, d) => { // one metre per repeat, sharp enough to walk on
    const S = 1024, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, S, S);
    if (kind === 'tile') { g.strokeStyle = 'rgba(0,0,0,.2)'; g.lineWidth = 6; const q = S / 3; for (let k = 0; k <= 3; k++) { g.beginPath(); g.moveTo(k * q, 0); g.lineTo(k * q, S); g.moveTo(0, k * q); g.lineTo(S, k * q); g.stroke(); } }
    else if (kind === 'carpet') for (let k = 0; k < 90000; k++) { g.fillStyle = k % 2 ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.1)'; g.fillRect(Math.random() * S, Math.random() * S, 3, 3); }
    else if (kind === 'wood') for (let r = 0; r < 6; r++) {
      const h = S / 6, y = r * h, j = (r * 391) % S; g.fillStyle = `rgba(${r % 2 ? '0,0,0' : '255,255,255'},.05)`; g.fillRect(0, y, S, h);
      for (let k = 0; k < 14; k++) { g.fillStyle = 'rgba(60,30,0,.045)'; g.fillRect(0, y + Math.random() * h, S, 1 + Math.random() * 3); }
      g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.moveTo(j, y); g.lineTo(j, y + h); g.stroke();
    }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
  };

  // Many small boxes in, one mesh out: a material slot per colour and texture coordinates in metres.
  const fuse = (meshes, label, origin, parent, pick) => {
    parent.updateMatrixWorld(true); const slots = new Map(), back = new THREE.Matrix4().makeTranslation(-origin.x, -origin.y, -origin.z);
    for (const m of meshes) {
      m.updateWorldMatrix(true, false); const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone(); g.applyMatrix4(back.clone().multiply(m.matrixWorld));
      const mat = pick(m); if (!slots.has(mat)) slots.set(mat, { p: [], n: [] }); const s = slots.get(mat); s.p.push(...g.attributes.position.array); s.n.push(...g.attributes.normal.array);
    }
    const P = [], N = [], U = [], mats = [], geo = new THREE.BufferGeometry();
    for (const [mat, s] of slots) { geo.addGroup(P.length / 3, s.p.length / 3, mats.length); mats.push(mat); for (const v of s.p) P.push(v); for (const v of s.n) N.push(v); }
    for (let k = 0; k < P.length; k += 3) { const x = P[k] + origin.x, y = P[k + 1] + origin.y, z = P[k + 2] + origin.z, [a, b, c] = [N[k], N[k + 1], N[k + 2]].map(Math.abs); b >= a && b >= c ? U.push(x, z) : a >= c ? U.push(z, -y) : U.push(x, -y); }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    const m = new THREE.Mesh(geo, mats.length > 1 ? mats : mats[0]); m.name = geo.name = name(label); m.position.copy(origin); return m;
  };
  const colour = m => { const o = m.material, k = (o.transparent ? 'Glass_' : 'Colour_') + o.color.getHexString(); if (!shared[k]) { shared[k] = o.clone(); shared[k].name = k; } return shared[k]; };
  const base = ms => { const b = new THREE.Box3(); ms.forEach(m => b.expandByObject(m)); const c = b.getCenter(new THREE.Vector3()); c.y = b.min.y; return c; };

  // Doorways in house coordinates (metres), so a wall end from the room next door can't stand in one.
  const ways = Object.values(data.rooms).flatMap(r => (r.openings || []).filter(o => o.type === 'door').map(o => {
    const flat = o.wall === 'back' || o.wall === 'front', p = wallAt(r, o.wall, o.at + o.width / 2), a = o.at + 5, b = o.at + o.width - 5, lo = o.wall === 'back' || o.wall === 'left' ? p - 13 : p, hi = lo + 13;
    return (flat ? [r.x + a, r.x + b, r.z + lo, r.z + hi] : [r.x + lo, r.x + hi, r.z + a, r.z + b]).map(v => v / 100);
  }));
  Object.entries(data.rooms).forEach(([id, r], idx) => {
    const room = { ...r, id, floor: r.type === 'garage' ? 'plain' : r.floor }, R = tidy(r.name), items = Object.entries(data.items).filter(([, i]) => i.roomId === id).map(([k, i]) => ({ id: k, ...i }));
    const st = Object.assign(Object.create(Stage.prototype), { root: new THREE.Group(), refs: [], walls: [], labels: [], stuffObj: {}, mats: {}, data: { single: true } });
    st.addRoom({ room, items: [], stuff: [] }); const src = st.root.children[0]; src.position.set(r.x / 100, 0, r.z / 100); st.root.updateMatrixWorld(true);
    const grp = new THREE.Group(); grp.name = name(R); house.add(grp);
    const wallMat = new THREE.MeshStandardMaterial({ roughness: .9, metalness: 0, color: r.wallColor || '#f6f2ea' }); wallMat.name = `Wall_${R}`;
    const floorMesh = src.children.filter(m => m.isMesh), floorMat = floorMesh.find(m => m.material.map).material.clone(); floorMat.name = `Floor_${R}`;
    for (const o of room.openings || []) if (o.type !== 'window') { // carry the floor through each doorway to the middle of the wall
      const flat = o.wall === 'back' || o.wall === 'front', p = wallAt(room, o.wall, o.at + o.width / 2) / 100, s = o.wall === 'back' || o.wall === 'left' ? -1 : 1, w = o.width / 100, c = (o.at + o.width / 2) / 100;
      const g = new THREE.PlaneGeometry(flat ? w : T, flat ? T : w), m = new THREE.Mesh(g, floorMesh[0].material); m.userData.floor = 1; m.rotation.x = -Math.PI / 2; m.position.set(flat ? c : p + s * T / 2, .001 + idx * .0002, flat ? p + s * T / 2 : c); src.add(m); floorMesh.push(m);
    }
    grp.add(fuse(floorMesh, `${R}_Floor`, base(floorMesh.filter(m => !m.material.map)).setY(0), st.root, m => m.material.map || m.userData.floor ? floorMat : colour(m)));
    // Ceiling: the room's own shape, plus a strip over each wall. Nothing overlaps, so nothing flickers.
    const slab = (x0, x1, z0, z1) => { const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, .1, z1 - z0), new THREE.MeshStandardMaterial({ color: '#f7f6f3' })); m.position.set((x0 + x1) / 2, r.h / 100 + .05, (z0 + z1) / 2); src.add(m); return m; };
    const lid = floorBands(room).map(b => slab(b.x / 100, (b.x + b.w) / 100, b.z / 100, (b.z + b.d) / 100));
    for (const side of ['back', 'front', 'left', 'right']) for (const q of wallRuns(room, side)) { const p = q.p / 100, a = q.a / 100, b = q.b / 100, lo = side === 'back' || side === 'left' ? p - T : p; lid.push(side === 'back' || side === 'front' ? slab(a - (inVoid(room, q.a - 1, q.p + (side === 'back' ? 1 : -1)) || q.a === 0 ? T : 0), b + (inVoid(room, q.b + 1, q.p + (side === 'back' ? 1 : -1)) || q.b === room.w ? T : 0), lo, lo + T) : slab(lo, lo + T, a, b)); }
    ceilings.add(fuse(lid, `${R}_Ceiling`, base(lid), st.root, colour));
    // Walls stay as separate solid pieces, so simple box collision never fills in a doorway.
    for (const { wg, n } of st.walls) {
      const side = n[1] < 0 ? 'Back' : n[1] > 0 ? 'Front' : n[0] < 0 ? 'Left' : 'Right', kids = [...wg.children];
      while (kids.length) {
        const m = kids.shift(), g = m.geometry.parameters, thick = side === 'Back' || side === 'Front' ? g.depth : g.width;
        if (!m.material.transparent && g.width < .1 && g.depth < .1) { // a post: start it above the door if it lands in one
          const x = r.x / 100 + m.position.x, z = r.z / 100 + m.position.z, top = m.position.y + g.height / 2;
          if (ways.some(w => x > w[0] && x < w[1] && z > w[2] && z < w[3])) { if (top < 2.1) continue; m.scale.y = (top - 2.05) / g.height; m.position.y = (top + 2.05) / 2; }
        }
        if (m.material.transparent) { const all = [m, kids.shift(), kids.shift()]; grp.add(fuse(all, `${R}_Window${side}`, base(all), st.root, colour)); }
        else if (Math.abs(thick - T) > .01) { // stand it 1 cm proud on this side only; the room next door brings its own
          const ax = side === 'Back' || side === 'Front' ? 'z' : 'x', s = side === 'Back' || side === 'Left' ? 1 : -1; m.scale[ax] = (T + .01) / thick; m.scale[ax === 'z' ? 'x' : 'z'] = 1 + (idx % 6) * .04; m.position[ax] += s * .005; m.updateMatrixWorld(true); grp.add(fuse([m], `${R}_DoorTrim${side}`, base([m]), st.root, colour)); }
        else { if (side === 'Left' || side === 'Right') { m.scale.x = (T - .002) / T; m.scale.z = 1 + .002 / g.depth; } m.updateMatrixWorld(true); grp.add(fuse([m], `${R}_Wall${side}`, base([m]), st.root, () => wallMat)); }
      }
    }
    for (const i of items) {
      const o = st.makeItem(i), box = new THREE.Group(); box.add(o); const ms = []; o.traverse(m => m.isMesh && ms.push(m));
      ms.forEach((m, k) => { const g = m.geometry.parameters, e = (k % 5) * .0012; if (g.width) m.scale.set(1 + e / g.width, 1 + e / g.height, 1 + e / g.depth); }); // parts that share a face would flicker
      const mesh = fuse(ms, `${R}_${tidy(i.name || kindOf(i).name)}`, new THREE.Vector3(), box, colour); // pivot: middle of the footprint, on the floor
      mesh.position.set((r.x + i.x) / 100, (i.y || 0) / 100 + .004, (r.z + i.z) / 100); mesh.rotation.y = (i.rot || 0) * Math.PI / 180; grp.add(mesh);
    }
    const main = floorBands(room).reduce((a, b) => b.w * b.d > a.w * a.d ? b : a), lamp = new THREE.PointLight('#fff1dd', 90, 8); lamp.name = `${R}_Light`; lamp.position.set((r.x + main.x + main.w / 2) / 100, r.h / 100 - .3, (r.z + main.z + main.d / 2) / 100); lights.add(lamp);
  });
  // Start inside the front door, with the floor just above zero.
  const e = data.rooms[data.start?.room] || Object.values(data.rooms)[0], p = data.start || { x: e.w / 2, z: e.d / 2 }; house.position.set(-(e.x + p.x) / 100, .03, -(e.z + p.z) / 100);
  const scene = new THREE.Scene(); scene.name = 'House'; scene.add(house); let meshes = 0; house.traverse(o => o.isMesh && meshes++);
  return new Promise((ok, no) => new GLTFExporter().parse(scene, b => { let s = ''; const u = new Uint8Array(b); for (let k = 0; k < u.length; k += 32768) s += String.fromCharCode(...u.subarray(k, k + 32768)); ok({ b64: btoa(s), meshes }); }, no, { binary: true }));
}

(async () => {
  const data = JSON.parse(fs.readFileSync(dataFile, 'utf8')), b = await chromium.launch(), p = await b.newPage(); p.on('pageerror', e => { console.error(e.message); process.exitCode = 1; });
  await p.setContent('<body></body>');
  for (const f of ['three.min.js', 'layout.js', 'scene.js']) await p.addScriptTag({ path: path.join(APP, f) });
  const src = fs.readFileSync(path.join(threeDir, 'examples/jsm/exporters/GLTFExporter.js'), 'utf8').replace(/import \{([^}]*)\} from 'three';/, 'const {$1} = THREE;').replace(/import .*TextureUtils.*\n/, '').replace(/export \{ GLTFExporter \};?/, '');
  await p.addScriptTag({ content: src + ';globalThis.GLTFExporter = GLTFExporter;' });
  const r = await p.evaluate(`(${build})(${JSON.stringify({ rooms: data.rooms, items: data.items, start: data.start })})`);
  fs.writeFileSync(out, Buffer.from(r.b64, 'base64')); console.log(out, r.meshes, 'pieces', (fs.statSync(out).size / 1e6).toFixed(1) + ' MB'); await b.close();
})();
