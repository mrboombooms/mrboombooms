# House reset

A 3D doll's house of a real home, built from photos. Claude reads each photo, maps the furniture, lists what is lying about and where it goes, and turns the mess into short jobs shown one at a time.

It runs as a private Claude artifact. **This repository is public, so it holds code only.** Photos, room plans and lists live in the artifact's own private storage. Never commit them here.

| File | What it does |
| --- | --- |
| `app/index.html`, `app/style.css` | Page shell and look |
| `app/app.js` | Screens, job order, day-by-day plan |
| `app/ai.js` | Prompts to Claude, and checks on what comes back |
| `app/layout.js` | Furniture sizes, overlap, door and walkway checks |
| `app/scene.js` | The 3D rooms |
| `app/store.js` | Saved data |
| `app/three.min.js` | three.js 0.160.0 (MIT) |
