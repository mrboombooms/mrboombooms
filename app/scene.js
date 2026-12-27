// The 3D doll's house. One canvas shows either a single room or a whole floor.
// The scene is in metres; everything that comes in from the data is in centimetres.

class Stage {
  constructor(canvas, labels, on) {
    this.canvas = canvas; this.labelBox = labels; this.on = on;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(28, 1, .1, 300);
    this.sky = new THREE.HemisphereLight(0xffffff, 0xb9b4d6, 2.1);
    const sun = this.sun = new THREE.DirectionalLight(0xfff1dc, 2.2);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0006; sun.shadow.normalBias = .02;
    this.scene.add(this.sky, sun, sun.target);
    this.root = new THREE.Group(); this.scene.add(this.root);
    this.view = { yaw: .5, pitch: .72, dist: 10, x: 0, y: 0, z: 0 };
    this.goal = { ...this.view };
    this.fitKey = ''; this.data = { rooms: [] }; this.refs = []; this.labels = []; this.tweens = [];
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.bind();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas.parentElement);
    this.resize();
  }

  resize() {
    const p = this.canvas.parentElement, w = p.clientWidth, h = p.clientHeight;
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    this.renderer.setSize(w, h, false);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    this.fit(false); this.ask();
  }

  // data: { key, rooms:[{room, items, stuff}], single, selected, hot:[stuffIds], editable, arrange, bad:[itemIds] }
  show(data) {
    this.data = data;
    this.root.traverse(o => { o.geometry?.dispose(); if (o.material) { o.material.map?.dispose(); o.material.dispose(); } });
    this.root.clear(); this.refs = []; this.walls = []; this.labels = []; this.stuffObj = {}; this.mats = {};
    for (const r of data.rooms) this.addRoom(r);
    this.drawLabels();
    if (data.key !== this.fitKey) { this.fitKey = data.key; this.fit(true); }
    this.placeSun(); this.ask();
  }

  bounds() {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity, h = 2.4;
    for (const { room } of this.data.rooms) {
      const x = this.data.single ? 0 : (room.x || 0) / 100, z = this.data.single ? 0 : (room.z || 0) / 100;
      a = Math.min(a, x); b = Math.min(b, z); c = Math.max(c, x + room.w / 100); d = Math.max(d, z + room.d / 100); h = Math.max(h, room.h / 100);
    }
    return a === Infinity ? { a: 0, b: 0, c: 5, d: 4, h } : { a, b, c, d, h };
  }
  fit(reset) {
    const { a, b, c, d, h } = this.bounds(), g = this.goal;
    // A long house on a wide screen reads better side on, street end to the left.
    if (reset) { g.yaw = !this.data.single && (d - b) > (c - a) * 1.3 && this.cam.aspect > 1.05 ? 1.25 : .5; g.pitch = this.data.single ? .74 : .92; g.x = (a + c) / 2; g.z = (b + d) / 2; g.y = this.data.single ? h * .32 : 0; }
    if (!reset && this.moved) return;
    // Back off until every corner of the box is on screen.
    const tv = Math.tan(this.cam.fov * Math.PI / 360), th = tv * this.cam.aspect, sy = Math.sin(g.yaw), cy = Math.cos(g.yaw), sp = Math.sin(g.pitch), cp = Math.cos(g.pitch), top = this.data.single ? h : Math.min(h, 1.5);
    let need = 2;
    for (const x of [a, c]) for (const y of [0, top]) for (const z of [b, d]) {
      const X = x - g.x, Y = y - g.y, Z = z - g.z, near = X * sy * cp + Y * sp + Z * cy * cp;
      need = Math.max(need, near + Math.abs(X * cy - Z * sy) / th, near + Math.abs(-X * sy * sp + Y * cp - Z * cy * sp) / tv);
    }
    g.dist = need * 1.05; this.moved = false;
    if (this.calm || !this.started) { Object.assign(this.view, g); this.started = true; }
    this.ask();
  }
  placeSun() {
    const { a, b, c, d } = this.bounds(), R = Math.hypot(c - a, d - b) / 2 + 2, x = (a + c) / 2, z = (b + d) / 2;
    this.sun.position.set(x + R * .7, R * 2 + 3, z + R * 1.1); this.sun.target.position.set(x, 0, z);
    const s = this.sun.shadow.camera; s.left = s.bottom = -R; s.right = s.top = R; s.near = .5; s.far = R * 5 + 8; s.updateProjectionMatrix();
  }

  mat(color, o = {}) {
    const k = color + JSON.stringify(o);
    if (this.mats[k]) return this.mats[k];
    const m = new THREE.MeshStandardMaterial({ roughness: .88, metalness: 0, ...o });
    try { m.color.set(color); } catch { m.color.set('#cccccc'); }
    return this.mats[k] = m;
  }
  box(g, w, h, d, x, y, z, color, o) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(Math.max(w, .004), Math.max(h, .004), Math.max(d, .004)), this.mat(color, o));
    m.position.set(x, y + h / 2, z); m.castShadow = m.receiveShadow = true; g.add(m); return m;
  }
  cyl(g, r1, r2, h, x, y, z, color, o) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, 20), this.mat(color, o));
    m.position.set(x, y + h / 2, z); m.castShadow = m.receiveShadow = true; g.add(m); return m;
  }
  ball(g, r, x, y, z, color, sy = 1, sx = 1) {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 2), this.mat(color));
    m.position.set(x, y, z); m.scale.set(sx, sy, 1); m.castShadow = m.receiveShadow = true; g.add(m); return m;
  }

  floorTexture(kind, color, w, d) {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, 256, 256);
    if (kind === 'tile') { g.strokeStyle = 'rgba(0,0,0,.14)'; g.lineWidth = 3; for (let k = 0; k <= 256; k += 85.33) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, 256); g.moveTo(0, k); g.lineTo(256, k); g.stroke(); } }
    else if (kind === 'carpet') for (let k = 0; k < 2600; k++) { g.fillStyle = k % 2 ? 'rgba(255,255,255,.09)' : 'rgba(0,0,0,.07)'; g.fillRect(Math.random() * 256, Math.random() * 256, 3, 3); }
    else for (let r = 0; r < 6; r++) {
      const y = r * 42.67; g.fillStyle = `rgba(${r % 2 ? '0,0,0' : '255,255,255'},.05)`; g.fillRect(0, y, 256, 42.67);
      g.strokeStyle = 'rgba(0,0,0,.16)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); const j = (r * 97) % 256; g.moveTo(j, y); g.lineTo(j, y + 42.67); g.stroke();
    }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(w, d); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  }

  addRoom({ room, items, stuff }) {
    const g = new THREE.Group(), W = room.w / 100, D = room.d / 100, H = room.h / 100, T = .06, single = this.data.single;
    if (!single) g.position.set((room.x || 0) / 100, 0, (room.z || 0) / 100);
    this.root.add(g);
    const bands = floorBands(room), main = bands.reduce((a, b) => b.w * b.d > a.w * a.d ? b : a, bands[0] || { x: 0, z: 0, w: room.w, d: room.d });
    const floorMat = new THREE.MeshStandardMaterial({ roughness: .9, map: this.floorTexture(room.floor, room.floorColor || '#d9b48a', W, D) });
    for (const b of bands) {
      const w = b.w / 100, d = b.d / 100, cx = b.x / 100 + w / 2, cz = b.z / 100 + d / 2;
      const slab = this.box(g, w + T * 2, .14, d + T * 2, cx, -.15, cz, '#ffffff'); slab.castShadow = false;
      const geo = new THREE.PlaneGeometry(w, d), uv = geo.attributes.uv; // one pattern across the whole room, however many pieces
      for (let k = 0; k < uv.count; k++) uv.setXY(k, (b.x / 100 + uv.getX(k) * w) / W, 1 - (b.z / 100 + (1 - uv.getY(k)) * d) / D);
      const fl = new THREE.Mesh(geo, floorMat); fl.rotation.x = -Math.PI / 2; fl.position.set(cx, .002, cz); fl.receiveShadow = true; g.add(fl);
      fl.userData.ref = { type: 'room', id: room.id, group: g }; this.refs.push(fl);
    }

    const wallH = single ? H : Math.min(H, 1.5);
    for (const wall of ['back', 'front', 'left', 'right']) for (const [k, run, runs] of wallRuns(room, wall).map((r, k, all) => [k, r, all])) {
      const flat = wall === 'back' || wall === 'front', A = run.a / 100, B = run.b / 100, P = run.p / 100, wg = new THREE.Group(), low = new THREE.Group();
      const put = (grp, a, b, y0, y1, col, o, thick = T) => {
        if (b - a < .01 || y1 - y0 < .01) return;
        const m = flat ? this.box(grp, b - a, y1 - y0, thick, (a + b) / 2, y0, wall === 'back' ? P - T / 2 : P + T / 2, col, o)
                       : this.box(grp, thick, y1 - y0, b - a, wall === 'left' ? P - T / 2 : P + T / 2, y0, (a + b) / 2, col, o);
        m.castShadow = false; return m;
      };
      const col = room.wallColor || '#f6f2ea';
      const holes = (room.openings || []).filter(o => { const m = o.at + o.width / 2; return o.wall === wall && m >= run.a && m <= run.b; }).map(o => {
        const a = Math.max(A, o.at / 100), b = Math.min(B, (o.at + o.width) / 100), door = o.type !== 'window', gap = o.type === 'open';
        return { a, b, door, gap, y0: door ? 0 : Math.min((o.sill ?? 90) / 100, wallH - .1), y1: gap ? H : Math.min(door ? 2.05 : ((o.sill ?? 90) + (o.height || 110)) / 100, H - .05) };
      }).filter(o => o.b > o.a).sort((p, q) => p.a - q.a);
      const deeper = q => !q || (wall === 'back' ? q.p > run.p : q.p < run.p); // outside corners get filled, inside ones don't
      let x = flat && deeper(runs[k - 1]) ? A - T : A; const end = flat && deeper(runs[k + 1]) ? B + T : B;
      for (const o of holes) {
        put(wg, x, o.a, 0, wallH, col); put(wg, o.a, o.b, 0, o.y0, col); put(wg, o.a, o.b, o.y1, wallH, col);
        const top = Math.min(o.y1, wallH), fr = '#ffffff';
        if (o.gap) { /* nothing there */ } else if (o.door) { put(wg, o.a, o.a + .04, 0, top, fr, {}, T * 1.5); put(wg, o.b - .04, o.b, 0, top, fr, {}, T * 1.5); }
        else {
          put(wg, o.a, o.b, o.y0, top, '#a9d6f5', { transparent: true, opacity: .55, roughness: .2 }, .015);
          put(wg, o.a, o.b, o.y0, o.y0 + .05, fr, {}, T * 1.8); put(wg, (o.a + o.b) / 2 - .015, (o.a + o.b) / 2 + .015, o.y0, top, fr, {}, T * .8);
        }
        put(low, x, o.a, 0, .07, col); if (!o.door) put(low, o.a, o.b, 0, .07, '#a9d6f5');
        x = Math.max(x, o.b);
      }
      put(wg, x, end, 0, wallH, col); put(low, x, end, 0, .07, col);
      g.add(wg, low);
      const n = { back: [0, -1], front: [0, 1], left: [-1, 0], right: [1, 0] }[wall];
      this.walls.push({ wg, low, n, px: g.position.x + (flat ? 0 : P), pz: g.position.z + (flat ? P : 0) });
    }

    for (const i of items) {
      const o = this.makeItem(i), sel = this.data.selected === i.id, bad = this.data.bad?.includes(i.id);
      o.position.set(i.x / 100, (i.y || 0) / 100 + (kindOf(i).flat ? .006 : .004), i.z / 100); o.rotation.y = (i.rot || 0) * Math.PI / 180;
      g.add(o); const ref = { type: 'item', id: i.id, room, item: i, obj: o };
      o.traverse(m => { if (m.isMesh) { m.userData.ref = ref; this.refs.push(m); } });
      if (sel || bad) {
        const e = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(i.w / 100 + .05, i.h / 100 + .05, i.d / 100 + .05)), new THREE.LineBasicMaterial({ color: sel ? 0x1f2a8a : 0xff4d2e }));
        e.position.y = i.h / 200; o.add(e);
      }
      if (sel) this.labels.push({ obj: o, y: i.h / 100 + .15, text: i.name || kindOf(i).name, cls: 'sel' });
    }
    for (const s of stuff) {
      const hot = this.data.hot?.includes(s.id), o = this.makeStuff(s, hot);
      const under = items.filter(i => (i.y || 0) + i.h < 130 && pointIn(i, s.x, s.z)).map(i => ((i.y || 0) + (kindOf(i).flat ? 1 : i.h)) / 100);
      o.position.set(Math.min(W - .1, Math.max(.1, s.x / 100)), Math.max(0, ...under) + .005, Math.min(D - .1, Math.max(.1, s.z / 100)));
      g.add(o); this.stuffObj[s.id] = o;
      const ref = { type: 'stuff', id: s.id, room }; o.traverse(m => { if (m.isMesh) { m.userData.ref = ref; this.refs.push(m); } });
      if (hot) this.labels.push({ obj: o, y: .32, text: s.name, cls: 'hot' });
    }
    if (!single) this.labels.push({ obj: g, x: (main.x + main.w / 2) / 100, y: .1, z: (main.z + main.d / 2) / 100, text: room.name, size: main.w * main.d, sub: this.data.sub?.(room), cls: 'room' + (this.data.selected === room.id ? ' on' : ''), id: room.id });
  }

  makeItem(i) {
    const g = new THREE.Group(), W = i.w / 100, D = i.d / 100, H = i.h / 100, K = kindOf(i), c = i.color || K.c;
    const dark = new THREE.Color(), shade = (k) => { try { dark.set(c); } catch { dark.set('#ccc'); } return '#' + dark.multiplyScalar(k).getHexString(); };
    const wood = '#b98a5a', legs = (h, t = .045, col = shade(.7)) => { for (const a of [-1, 1]) for (const b of [-1, 1]) this.box(g, t, h, t, a * (W / 2 - t), 0, b * (D / 2 - t), col); };
    const knobs = (x, y, wd) => this.box(g, wd, .018, .025, x, y, D / 2 + .012, '#6b5a4a');
    switch (i.kind) {
      case 'bed': {
        const m = Math.max(.16, H - .24);
        this.box(g, W, .24, D, 0, .02, 0, wood); this.box(g, W, H + .45, .06, 0, 0, -D / 2 + .03, wood);
        this.box(g, W * .96, m, D * .93, 0, .24, 0, '#fbf8f2');
        this.box(g, W * 1.02, m + .05, D * .64, 0, .24, D * .165, c); this.box(g, W * 1.0, .03, .16, 0, .24 + m + .05, -D * .1, '#ffffff');
        const n = W > 1.2 ? 2 : 1; for (let k = 0; k < n; k++) this.box(g, W / n * .78, .12, .36, n === 1 ? 0 : (k ? 1 : -1) * W / 4, .24 + m, -D / 2 + .32, '#ffffff');
        break; }
      case 'sofa': case 'armchair': {
        const a = Math.min(.2, W * .16), n = Math.max(1, Math.round((W - a * 2) / .7));
        this.box(g, W, H * .36, D, 0, .06, 0, shade(.85)); this.box(g, W, H - .06, D * .26, 0, .06, -D * .37, c);
        for (const s of [-1, 1]) this.box(g, a, H * .68, D, s * (W / 2 - a / 2), .04, 0, c);
        for (let k = 0; k < n; k++) { const q = (W - a * 2) / n; this.box(g, q * .96, .14, D * .68, -W / 2 + a + q * (k + .5), H * .36 + .04, D * .13, shade(1.12)); }
        break; }
      case 'chair': { const s = Math.min(.46, H * .55); legs(s, .035); this.box(g, W, .05, D, 0, s, 0, c); this.box(g, W, H - s, .04, 0, s, -D / 2 + .02, c); break; }
      case 'desk': case 'table': case 'coffeetable':
        legs(H - .04, .05); this.box(g, W, .04, D, 0, H - .04, 0, c); if (i.kind === 'desk') this.box(g, W * .3, .14, D * .8, W * .32, H - .18, 0, shade(.9)); break;
      case 'nightstand': case 'drawers': case 'cabinet': {
        const cols = i.kind === 'cabinet' ? Math.max(2, Math.round(W / .5)) : 1, rows = i.kind === 'cabinet' ? 1 : Math.max(1, Math.round(H / .25)), p = .02;
        this.box(g, W, H, D, 0, 0, 0, shade(.86));
        for (let a = 0; a < cols; a++) for (let b = 0; b < rows; b++) { const w = W / cols, h = (H - .06) / rows; this.box(g, w - p * 2, h - p, .02, -W / 2 + w * (a + .5), .05 + b * h, D / 2, c); knobs(-W / 2 + w * (a + .5), .05 + b * h + h * .5, Math.min(.12, w * .3)); }
        break; }
      case 'wardrobe': case 'fridge': {
        const n = i.kind === 'fridge' ? 1 : Math.max(1, Math.round(W / .55)); this.box(g, W, H, D, 0, 0, 0, shade(.88));
        for (let k = 0; k < n; k++) { const w = W / n, x = -W / 2 + w * (k + .5);
          if (i.kind === 'fridge') { this.box(g, w - .02, H * .32, .02, x, H * .66, D / 2, c); this.box(g, w - .02, H * .62, .02, x, .03, D / 2, c); this.box(g, .02, .3, .03, x - w * .4, H * .42, D / 2 + .02, '#8a90a0'); }
          else { this.box(g, w - .02, H - .1, .02, x, .06, D / 2, c); this.box(g, .02, .2, .03, x + (k % 2 ? -1 : 1) * w * .38, H * .48, D / 2 + .02, '#6b5a4a'); } }
        break; }
      case 'shelf': {
        const t = .025, n = Math.max(2, Math.round(H / .34)), cs = ['#ff5a36', '#3d57d6', '#ffd45e', '#ffffff', '#7f5bb8', '#e58fa5'];
        for (const s of [-1, 1]) this.box(g, t, H, D, s * (W / 2 - t / 2), 0, 0, c); this.box(g, W, H, .012, 0, 0, -D / 2 + .006, shade(.8));
        for (let k = 0; k <= n; k++) { const y = k * (H - t) / n; this.box(g, W, t, D, 0, y, 0, c); if (k < n) { let x = -W / 2 + .05, q = k * 3; while (x < W / 2 - .12 - (k % 3) * .14) { const w = .03 + (q * 7 % 5) * .008; this.box(g, w, Math.min(.24, H / n * .72) - (q % 3) * .02, D * .6, x + w / 2, y + t, 0, cs[q % 6]); x += w + .004; q++; } } }
        break; }
      case 'tv': this.box(g, W, H * .93, Math.min(D, .05), 0, H * .07, 0, '#1c1e30'); this.box(g, W * .96, H * .85, .005, 0, H * .11, Math.min(D, .05) / 2 + .003, '#3a4270', { roughness: .3 }); this.box(g, W * .3, H * .07, D, 0, 0, 0, '#1c1e30'); break;
      case 'lamp': this.cyl(g, W * .3, W * .32, .03, 0, 0, 0, '#5a5564'); this.cyl(g, .012, .012, H * .8, 0, 0, 0, '#5a5564'); this.cyl(g, W * .3, W * .5, H * .22, 0, H * .78, 0, c, { emissive: '#7a5a10' }); break;
      case 'plant': { this.cyl(g, W * .32, W * .24, H * .3, 0, 0, 0, '#e07a52'); for (const [x, y, z, r] of [[0, .72, 0, .36], [.18, .58, .1, .26], [-.2, .56, .06, .27], [.02, .55, -.2, .25]]) this.ball(g, W * r * 1.2, x * W, y * H, z * W, c, 1.15); break; }
      case 'rug': { const m = this.box(g, W, .008, D, 0, 0, 0, c); m.castShadow = false; const n = this.box(g, W * .86, .009, D * .8, 0, 0, 0, shade(1.15)); n.castShadow = false; break; }
      case 'mirror': this.box(g, W, H, D, 0, 0, 0, wood); this.box(g, W * .88, H * .94, .006, 0, H * .03, D / 2 + .003, '#cfe4f5', { roughness: .08, metalness: .3 }); break;
      case 'oven': this.box(g, W, H, D, 0, 0, 0, c); this.box(g, W * .86, H * .5, .02, 0, H * .16, D / 2, '#2a2c3d', { roughness: .3 }); this.box(g, W * .7, .02, .03, 0, H * .72, D / 2 + .02, '#8a90a0'); this.box(g, W * .94, .012, D * .9, 0, H, 0, '#2a2c3d'); for (const a of [-1, 1]) for (const b of [-1, 1]) this.cyl(g, W * .15, W * .15, .008, a * W * .23, H + .012, b * D * .2, '#54586e'); break;
      case 'counter': { const n = Math.max(1, Math.round(W / .6)); this.box(g, W, H - .04, D * .96, 0, 0, 0, shade(.88)); for (let k = 0; k < n; k++) this.box(g, W / n - .02, H - .2, .02, -W / 2 + W / n * (k + .5), .1, D * .48, c); this.box(g, W, .04, D, 0, H - .04, 0, '#8d8794'); break; }
      case 'sink': this.box(g, W, H - .12, D * .9, 0, 0, 0, '#d8cfc2'); this.box(g, W, .12, D, 0, H - .12, 0, c); this.box(g, W * .7, .006, D * .6, 0, H, .03, '#b9c6d2'); this.box(g, .025, .2, .025, 0, H, -D * .38, '#9aa2b1'); this.box(g, .025, .025, .14, 0, H + .18, -D * .3, '#9aa2b1'); break;
      case 'washer': { this.box(g, W, H, D, 0, 0, 0, c); const r = this.cyl(g, W * .34, W * .34, .03, 0, 0, 0, '#8a90a0'); r.rotation.x = Math.PI / 2; r.position.set(0, H * .45, D / 2); const q = this.cyl(g, W * .26, W * .26, .04, 0, 0, 0, '#33405e'); q.rotation.x = Math.PI / 2; q.position.set(0, H * .45, D / 2 + .005); break; }
      case 'toilet': this.box(g, W, H * .55, D * .26, 0, H * .45, -D * .37, c); this.box(g, W * .55, H * .45, D * .7, 0, 0, -D * .08, c); { const b = this.cyl(g, W * .48, W * .36, H * .16, 0, H * .36, D * .13, c); b.scale.z = 1.35; const s = this.cyl(g, W * .32, W * .32, .01, 0, H * .52, D * .13, '#cfe0ea'); s.scale.z = 1.35; } break;
      case 'bath': this.box(g, W, H, D, 0, 0, 0, c); this.box(g, W * .88, .01, D * .76, 0, H, 0, '#bfe0f2', { roughness: .2 }); break;
      case 'shower': this.box(g, W, .08, D, 0, 0, 0, '#ffffff'); { const gl = { transparent: true, opacity: .32, roughness: .1 }; this.box(g, W, H - .08, .012, 0, .08, D / 2, c, gl); this.box(g, .012, H - .08, D, W / 2, .08, 0, c, gl); } this.box(g, .03, H * .9, .03, 0, .08, -D / 2 + .03, '#9aa2b1'); this.cyl(g, .1, .1, .02, 0, H * .94, -D * .3, '#9aa2b1'); break;
      case 'bin': this.cyl(g, W / 2, W * .4, H * .92, 0, 0, 0, c); this.cyl(g, W * .52, W * .52, H * .08, 0, H * .92, 0, shade(.7)); break;
      case 'basket': this.box(g, W, H * .8, D, 0, 0, 0, c); for (let k = 0; k < 4; k++) this.ball(g, W * .24, (k - 1.5) * W * .2, H * .82, (k % 2 - .5) * D * .4, ['#ffffff', '#ff5a36', '#5b7bd5', '#ffd45e'][k], .7); break;
      default: this.box(g, W, H * .94, D, 0, 0, 0, c); this.box(g, W * 1.02, H * .08, D * 1.02, 0, H * .92, 0, shade(1.1)); this.box(g, W * .1, .004, D, 0, H, 0, shade(.8));
    }
    return g;
  }

  // Loose things lying about, drawn as small recognisable heaps.
  makeStuff(s, hot) {
    const g = new THREE.Group(), n = Math.min(6, Math.max(2, s.count || 3)), pal = ['#ff7f5c', '#5f7df0', '#ffd45e', '#ffffff', '#b18ae0', '#ef9ab2'];
    let seed = 7; for (const ch of s.id) seed = (seed * 31 + ch.charCodeAt(0)) % 9973;
    const rnd = () => (seed = (seed * 137 + 71) % 9973) / 9973;
    for (let k = 0; k < n; k++) {
      const a = rnd() * 6.28, r = .05 + rnd() * .13, x = Math.cos(a) * r, z = Math.sin(a) * r, c = pal[Math.floor(rnd() * 6)];
      if (s.action === 'wash') { const m = this.ball(g, .11 + rnd() * .04, x, .045 + k * .012, z, c, .42, 1.3); m.rotation.y = a; }
      else if (s.action === 'dishes') { if (k % 3 === 2) this.cyl(g, .035, .03, .1, x * 1.5, 0, z * 1.5, c); else this.cyl(g, .1, .06, .018, 0, k * .02, 0, k % 2 ? '#ffffff' : '#dfe6f5'); }
      else if (s.action === 'bin') { const m = new THREE.Mesh(new THREE.DodecahedronGeometry(.045 + rnd() * .035), this.mat(k % 2 ? '#e8e4da' : '#c9c4d4', { flatShading: true })); m.position.set(x, .045, z); m.castShadow = true; g.add(m); }
      else if (s.action === 'donate') { if (k < 2) this.box(g, .34 - k * .1, .2, .26 - k * .06, 0, k * .2, 0, '#d2a36c'); }
      else { const m = this.box(g, .09 + rnd() * .12, .03 + rnd() * .06, .07 + rnd() * .1, x, k * .02, z, c); m.rotation.y = a; }
    }
    if (hot) { const m = new THREE.Mesh(new THREE.RingGeometry(.27, .33, 40), new THREE.MeshBasicMaterial({ color: 0xff4d2e, side: THREE.DoubleSide })); m.rotation.x = -Math.PI / 2; m.position.y = .012; g.add(m); }
    return g;
  }

  // Shrink finished clutter out of the room.
  pop(ids) {
    const list = ids.map(i => this.stuffObj[i]).filter(Boolean);
    if (!list.length || this.calm) return Promise.resolve();
    return new Promise(done => { const t0 = performance.now(); this.tweens.push(t => { const k = Math.min(1, (t - t0) / 520), s = k < .3 ? 1 + k : 1.3 * (1 - (k - .3) / .7); list.forEach(o => { o.scale.setScalar(Math.max(.001, s)); o.rotation.y += .1; }); if (k === 1) done(); return k < 1; }); this.ask(); });
  }

  drawLabels() {
    this.labels.sort((a, b) => (b.size || 0) - (a.size || 0));
    this.labelBox.replaceChildren(...this.labels.map(l => {
      const e = l.el = document.createElement(l.id ? 'button' : 'span'); e.className = 'tag ' + l.cls; e.textContent = l.text;
      if (l.sub) { const s = document.createElement('small'); s.textContent = l.sub; e.append(s); }
      if (l.id) { e.type = 'button'; e.onclick = () => this.on.pick({ type: 'room', id: l.id }); }
      return e;
    }));
  }

  ask() { if (!this.raf) this.raf = requestAnimationFrame(t => { this.raf = 0; this.frame(t); }); }
  frame(t) {
    const v = this.view, g = this.goal; let busy = false;
    for (const k in g) { const d = g[k] - v[k]; if (Math.abs(d) > .0015) { v[k] += this.calm || this.ptrs.size ? d : d * .16; busy = true; } else v[k] = g[k]; }
    this.tweens = this.tweens.filter(f => f(t)); busy ||= this.tweens.length > 0;
    const c = this.cam; c.position.set(v.x + Math.sin(v.yaw) * Math.cos(v.pitch) * v.dist, v.y + Math.sin(v.pitch) * v.dist, v.z + Math.cos(v.yaw) * Math.cos(v.pitch) * v.dist);
    c.lookAt(v.x, v.y, v.z); c.updateMatrixWorld();
    for (const w of this.walls || []) { const out = (c.position.x - w.px) * w.n[0] + (c.position.z - w.pz) * w.n[1] > 0; w.wg.visible = !out; w.low.visible = out; }
    this.renderer.render(this.scene, c);
    const W = this.canvas.clientWidth, H = this.canvas.clientHeight, p = new THREE.Vector3();
    const shown = [];
    for (const l of this.labels) {
      p.set(l.x || 0, l.y, l.z || 0); l.obj.localToWorld(p); p.project(c);
      const X = (p.x + 1) / 2 * W, Y = (1 - p.y) / 2 * H; l.el.style.transform = `translate(${X.toFixed(1)}px,${Y.toFixed(1)}px) translate(-50%,-50%)`;
      if (l.id) { l.bw ||= l.el.offsetWidth; l.bh ||= l.el.offsetHeight; const hit = shown.some(q => Math.abs(q.X - X) < (q.w + l.bw) / 2 + 2 && Math.abs(q.Y - Y) < (q.h + l.bh) / 2 + 2); l.el.style.visibility = hit ? 'hidden' : ''; if (!hit) shown.push({ X, Y, w: l.bw, h: l.bh }); } // big rooms keep their names when it gets tight
    }
    if (busy) this.ask();
  }

  hit(e, floorOnly) {
    const r = this.canvas.getBoundingClientRect(), ray = this.ray ||= new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), this.cam);
    if (floorOnly) { const p = new THREE.Vector3(); return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p) ? p : null; }
    return ray.intersectObjects(this.refs, false)[0]?.object.userData.ref || null;
  }

  bind() {
    const el = this.canvas, P = this.ptrs = new Map(), g = this.goal; let drag = null, start = null, pinch = null;
    const lim = () => { g.pitch = Math.min(1.54, Math.max(.12, g.pitch)); g.dist = Math.min(90, Math.max(1.5, g.dist)); this.moved = true; this.ask(); };
    const pan = (dx, dy) => { const k = g.dist * .0011, s = Math.sin(g.yaw), c = Math.cos(g.yaw); g.x -= (dx * c + dy * s) * k; g.z -= (-dx * s + dy * c) * k; };
    el.addEventListener('pointerdown', e => {
      el.setPointerCapture(e.pointerId); P.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (P.size === 1) {
        start = { x: e.clientX, y: e.clientY, far: 0, ref: this.hit(e) }; const r = start.ref, f = this.hit(e, true); drag = null;
        if (f && r?.type === 'item' && this.data.editable && this.data.selected === r.id && !r.item.fixed) drag = { r, dx: r.item.x / 100 - f.x, dz: r.item.z / 100 - f.z };
        if (f && this.data.arrange && r) { const o = this.data.rooms.find(q => q.room.id === (r.type === 'room' ? r.id : r.room.id)), grp = this.refs.find(m => m.userData.ref.type === 'room' && m.userData.ref.id === o.room.id).userData.ref.group; drag = { room: o.room, grp, dx: grp.position.x - f.x, dz: grp.position.z - f.z }; }
      } else { drag = null; pinch = null; }
    });
    el.addEventListener('pointermove', e => {
      const p = P.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      if (P.size >= 2) {
        const [a, b] = [...P.values()], d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        if (pinch) { g.dist *= pinch.d / Math.max(d, 1); pan(mx - pinch.mx, my - pinch.my); lim(); } pinch = { d, mx, my }; if (start) start.far = 99; return;
      }
      if (!start) return; start.far = Math.max(start.far, Math.hypot(e.clientX - start.x, e.clientY - start.y));
      if (start.far < 6) return;
      const f = drag && this.hit(e, true);
      if (drag && f) {
        if (drag.room) { const q = this.on.snapRoom(drag.room, (f.x + drag.dx) * 100, (f.z + drag.dz) * 100); drag.at = q; drag.grp.position.set(q.x / 100, 0, q.z / 100); }
        else {
          const { room, item } = drag.r, h = halfExtents(item); let q = keepInside(room, { ...item, x: Math.round((f.x + drag.dx) * 20) * 5, z: Math.round((f.z + drag.dz) * 20) * 5 });
          if (q.x - h.x < 12) q.x = h.x; if (room.w - q.x - h.x < 12) q.x = room.w - h.x; if (q.z - h.z < 12) q.z = h.z; if (room.d - q.z - h.z < 12) q.z = room.d - h.z;
          drag.at = { x: Math.round(q.x), z: Math.round(q.z) }; drag.r.obj.position.x = q.x / 100; drag.r.obj.position.z = q.z / 100;
        }
        this.ask();
      } else if (e.shiftKey || e.buttons === 2) { pan(dx, dy); lim(); }
      else { g.yaw -= dx * .008; g.pitch += dy * .006; lim(); }
    });
    const up = e => {
      if (!P.delete(e.pointerId)) return; pinch = null;
      if (P.size) return;
      const s = start, d = drag; start = drag = null; if (!s) return;
      if (e.type === 'pointercancel') { if (d) this.show(this.data); return; }
      if (d?.at) d.room ? this.on.moveRoom(d.room.id, d.at) : this.on.moveItem(d.r.id, d.at);
      else if (s.far < 6) this.on.pick(s.ref);
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener('wheel', e => { e.preventDefault(); g.dist *= Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * .002); lim(); }, { passive: false });
    el.addEventListener('keydown', e => {
      const k = { ArrowLeft: [-.15, 0], ArrowRight: [.15, 0], ArrowUp: [0, .1], ArrowDown: [0, -.1] }[e.key];
      if (k) { g.yaw += k[0]; g.pitch += k[1]; } else if (e.key === '+' || e.key === '=') g.dist *= .88; else if (e.key === '-') g.dist *= 1.13; else return;
      e.preventDefault(); lim();
    });
  }
}
