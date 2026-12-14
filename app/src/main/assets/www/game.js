(function () {
'use strict';

/* ================= Données ================= */
const CAT = window.CATALOG || { artists: [] };
const ARTISTS = CAT.artists;
const WORKS_PER_BATCH = 5;
const ARTISTS_START = 5;
const ARTISTS_PER_UNLOCK = 5;
const WORKS_FOR_UNLOCK = 20;
const LEVELS = { easy: 20, medium: 30, hard: 40 };

const T = {
  fr: {
    tagline: 'Reconstitue les chefs-d’œuvre des grands peintres', play: 'Jouer', painters: 'Les peintres',
    easy: 'Facile', medium: 'Moyen', hard: 'Difficile', pieces: 'pièces', chooseLevel: 'Choisis la difficulté',
    cancel: 'Annuler', bravo: 'Bravo !', next: 'Tableau suivant', back: 'Retour',
    soundOn: '🔊 Son', soundOff: '🔇 Son coupé', lang: '🇬🇧 English',
    works: 'tableaux', done: 'terminés', locked: 'Verrouillé',
    unlockHint: n => n === 1 ? 'Encore 1 tableau à terminer pour débloquer de nouveaux peintres' : `Encore ${n} tableaux à terminer pour débloquer de nouveaux peintres`,
    allUnlocked: 'Tous les peintres sont débloqués !',
    worksHint: 'Termine ces tableaux pour découvrir les suivants',
    newArtists: 'Nouveaux peintres débloqués !', newWorks: a => `Nouveaux tableaux de ${a} !`,
    stats: (d, t) => `${d} tableau${d > 1 ? 'x' : ''} terminé${d > 1 ? 's' : ''} sur ${t}`,
    newTag: 'NOUVEAU', painted: 'Peint par', by: 'par'
  },
  en: {
    tagline: 'Rebuild the masterpieces of the great painters', play: 'Play', painters: 'The painters',
    easy: 'Easy', medium: 'Medium', hard: 'Hard', pieces: 'pieces', chooseLevel: 'Choose the difficulty',
    cancel: 'Cancel', bravo: 'Well done!', next: 'Next painting', back: 'Back',
    soundOn: '🔊 Sound', soundOff: '🔇 Sound off', lang: '🇫🇷 Français',
    works: 'paintings', done: 'done', locked: 'Locked',
    unlockHint: n => n === 1 ? 'Finish 1 more painting to unlock new painters' : `Finish ${n} more paintings to unlock new painters`,
    allUnlocked: 'All painters are unlocked!',
    worksHint: 'Finish these paintings to discover the next ones',
    newArtists: 'New painters unlocked!', newWorks: a => `New paintings by ${a}!`,
    stats: (d, t) => `${d} of ${t} painting${t > 1 ? 's' : ''} completed`,
    newTag: 'NEW', painted: 'Painted by', by: 'by'
  }
};

/* ================= État sauvegardé ================= */
const Bridge = window.AndroidBridge;
let state = { lang: null, sound: true, done: {}, seen: {} };
function loadState() {
  let raw = null;
  try { raw = Bridge ? Bridge.load() : null; } catch (e) {}
  if (!raw) { try { raw = localStorage.getItem('puzzleart'); } catch (e) {} }
  if (raw) { try { Object.assign(state, JSON.parse(raw)); } catch (e) {} }
  if (!state.lang) state.lang = (navigator.language || 'fr').toLowerCase().startsWith('fr') ? 'fr' : 'en';
}
function saveState() {
  const raw = JSON.stringify(state);
  try { if (Bridge) Bridge.save(raw); } catch (e) {}
  try { localStorage.setItem('puzzleart', raw); } catch (e) {}
}
const L = () => T[state.lang];
const tr = o => (o && (o[state.lang] || o.fr || o.en)) || '';

/* ================= Règles de déblocage ================= */
function totalDone() { return Object.keys(state.done).length; }
function artistDone(a) { return a.works.filter(w => state.done[w.id]).length; }
function unlockedArtistCount() {
  return Math.min(ARTISTS.length, ARTISTS_START + ARTISTS_PER_UNLOCK * Math.floor(totalDone() / WORKS_FOR_UNLOCK));
}
function visibleWorkCount(a) {
  return Math.min(a.works.length, WORKS_PER_BATCH * (Math.floor(artistDone(a) / WORKS_PER_BATCH) + 1));
}
function snapshot() {
  return { artists: unlockedArtistCount(), works: ARTISTS.map(visibleWorkCount) };
}

/* ================= Sons (synthétisés, discrets) ================= */
let ac = null;
function audio() {
  if (!state.sound) return null;
  if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } }
  if (ac.state === 'suspended') ac.resume();
  return ac;
}
function tone(freq, delay, dur, type, vol, slideTo) {
  const c = audio(); if (!c) return;
  const t0 = c.currentTime + (delay || 0);
  const o = c.createOscillator(), g = c.createGain();
  o.type = type || 'sine';
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol || 0.1, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(c.destination);
  o.start(t0); o.stop(t0 + dur + 0.02);
}
const SFX = {
  click() { tone(880, 0, 0.05, 'triangle', 0.035); },
  pick() { tone(520, 0, 0.05, 'sine', 0.03); },
  snap() { tone(659, 0, 0.12, 'sine', 0.09); tone(988, 0.045, 0.2, 'sine', 0.07); vibrate(12); },
  spawn() { tone(392, 0, 0.12, 'sine', 0.04, 523); },
  win() {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.11, 0.35, 'triangle', 0.08));
    [523, 659, 784].forEach(f => tone(f, 0.5, 1.1, 'sine', 0.05));
    tone(1568, 0.55, 0.8, 'sine', 0.025);
  },
  unlock() { [1047, 1319, 1568, 2093].forEach((f, i) => tone(f, i * 0.07, 0.25, 'sine', 0.045)); }
};
function vibrate(ms) { try { if (state.sound && navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }

/* ================= Navigation ================= */
const $ = id => document.getElementById(id);
let screen = 'home', curArtist = null, curWork = null;
function show(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id));
  screen = id;
}
function toast(msg) {
  const d = document.createElement('div'); d.className = 'toast'; d.textContent = msg;
  $('toasts').appendChild(d); setTimeout(() => d.remove(), 3300);
}
function applyI18n() {
  document.documentElement.lang = state.lang;
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const v = L()[el.dataset.i18n]; if (typeof v === 'string') el.textContent = v;
  });
  $('btnLang').textContent = L().lang;
  $('btnSound').textContent = state.sound ? L().soundOn : L().soundOff;
  const total = ARTISTS.reduce((n, a) => n + a.works.length, 0);
  $('homeStats').textContent = totalDone() ? L().stats(totalDone(), total) : '';
}
window.handleBack = function () {
  if (!$('levelModal').classList.contains('hidden')) { closeLevel(); return true; }
  if (screen === 'game') { leaveGame(); openArtist(curArtist); return true; }
  if (screen === 'artist') { openArtists(); return true; }
  if (screen === 'artists') { applyI18n(); show('home'); return true; }
  if (Bridge && Bridge.exit) Bridge.exit();
  return false;
};

/* ---------- Liste des peintres ---------- */
function openArtists() {
  const grid = $('artistGrid'); grid.innerHTML = '';
  const n = unlockedArtistCount();
  ARTISTS.forEach((a, i) => {
    const locked = i >= n;
    const b = document.createElement('button');
    b.className = 'card' + (locked ? ' locked' : '');
    const d = artistDone(a);
    const isNew = !locked && !state.seen['a:' + a.id] && i >= ARTISTS_START;
    b.innerHTML = `<img class="thumb" src="${a.works[0].thumb}" alt="" loading="lazy">
      ${locked ? '<span class="lock">🔒</span>' : (d === a.works.length ? '<span class="done-badge">✓</span>' : '')}
      ${isNew ? `<span class="new-badge">${L().newTag}</span>` : ''}
      <div class="info"><div class="name">${esc(tr(a.name))}</div>
      <div class="sub">${locked ? L().locked : `${d} / ${a.works.length} ${L().works}`}</div>
      ${locked ? '' : `<div class="progress"><i style="width:${100 * d / a.works.length}%"></i></div>`}</div>`;
    b.onclick = () => { if (locked) { SFX.pick(); return; } SFX.click(); openArtist(a); };
    grid.appendChild(b);
  });
  $('artistsCount').textContent = `${n} / ${ARTISTS.length}`;
  const left = WORKS_FOR_UNLOCK - (totalDone() % WORKS_FOR_UNLOCK);
  $('unlockHint').textContent = n >= ARTISTS.length ? L().allUnlocked : L().unlockHint(left);
  show('artists');
}

/* ---------- Un peintre ---------- */
function openArtist(a) {
  curArtist = a;
  state.seen['a:' + a.id] = 1; saveState();
  $('artistName').textContent = tr(a.name);
  $('artistMeta').textContent = [tr(a.nationality), a.years, tr(a.movement)].filter(Boolean).join(' · ');
  $('artistBio').textContent = tr(a.bio);
  const grid = $('workGrid'); grid.innerHTML = '';
  const vis = visibleWorkCount(a);
  a.works.forEach((w, i) => {
    const locked = i >= vis;
    const done = !!state.done[w.id];
    const isNew = !locked && !done && i >= WORKS_PER_BATCH && !state.seen['w:' + w.id];
    const b = document.createElement('button');
    b.className = 'card' + (locked ? ' locked' : '');
    b.innerHTML = `<img class="thumb" src="${w.thumb}" alt="" loading="lazy">
      ${locked ? '<span class="lock">🔒</span>' : (done ? '<span class="done-badge">✓</span>' : '')}
      ${isNew ? `<span class="new-badge">${L().newTag}</span>` : ''}
      <div class="info"><div class="name">${locked ? '?' : esc(tr(w.title))}</div>
      <div class="sub">${locked ? L().locked : esc(w.year || '')}</div></div>`;
    b.onclick = () => { if (locked) { SFX.pick(); return; } SFX.click(); state.seen['w:' + w.id] = 1; openLevel(w); };
    grid.appendChild(b);
  });
  $('artistCount').textContent = `${artistDone(a)} / ${a.works.length}`;
  show('artist');
}

/* ---------- Choix difficulté ---------- */
function openLevel(w) {
  curWork = w;
  $('levelImg').src = w.img;
  $('levelTitle').textContent = tr(w.title) + (w.year ? ` (${w.year})` : '');
  $('levelModal').classList.remove('hidden');
}
function closeLevel() { $('levelModal').classList.add('hidden'); }

/* ================= Le puzzle ================= */
const canvas = $('board');
const ctx = canvas.getContext('2d');
let G = null; // partie en cours
let dpr = 1;

function rng(seed) { let s = seed >>> 0 || 1; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }
function shuffle(a, r) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// Découpe une grille cols×rows en polyominos (formes à angles droits, façon Tetris)
function partition(cols, rows, r) {
  const n = cols * rows, owner = new Int32Array(n).fill(-1), pieces = [];
  const nb = i => { const x = i % cols, y = (i / cols) | 0, o = [];
    if (x > 0) o.push(i - 1); if (x < cols - 1) o.push(i + 1); if (y > 0) o.push(i - cols); if (y < rows - 1) o.push(i + cols); return o; };
  const sizes = [2, 3, 3, 4, 4, 4];
  for (const start of shuffle([...Array(n).keys()], r)) {
    if (owner[start] >= 0) continue;
    const id = pieces.length, cells = [start]; owner[start] = id;
    const want = sizes[Math.floor(r() * sizes.length)];
    while (cells.length < want) {
      const fr = [];
      for (const c of cells) for (const m of nb(c)) if (owner[m] < 0 && !fr.includes(m)) fr.push(m);
      if (!fr.length) break;
      const m = fr[Math.floor(r() * fr.length)]; owner[m] = id; cells.push(m);
    }
    pieces.push(cells);
  }
  // les cases isolées rejoignent une pièce voisine
  for (let id = 0; id < pieces.length; id++) {
    if (pieces[id].length !== 1) continue;
    const c = pieces[id][0];
    const opts = nb(c).map(m => owner[m]).filter(o => o !== id && pieces[o].length && pieces[o].length < 5);
    if (!opts.length) continue;
    opts.sort((a, b) => pieces[a].length - pieces[b].length);
    const t = opts[0]; pieces[t].push(c); owner[c] = t; pieces[id] = [];
  }
  return pieces.filter(p => p.length).map(p => p.map(i => [i % cols, (i / cols) | 0]));
}

function makeLayout(aspect, target, r) {
  const cellsWanted = target * 3.1;
  let cols = Math.max(3, Math.round(Math.sqrt(cellsWanted * aspect)));
  let rows = Math.max(3, Math.round(cellsWanted / cols));
  let best = null;
  for (let k = 0; k < 400; k++) {
    const p = partition(cols, rows, r);
    if (!best || Math.abs(p.length - target) < Math.abs(best.length - target)) best = p;
    if (best.length === target) break;
  }
  return { cols, rows, pieces: best };
}

function startGame(level) {
  closeLevel();
  const w = curWork, img = new Image();
  $('gameTitle').textContent = tr(w.title);
  $('win').classList.add('hidden');
  show('game');
  img.onload = () => {
    const r = rng((Date.now() ^ (Math.random() * 1e9)) >>> 0);
    const lay = makeLayout(img.naturalWidth / img.naturalHeight, LEVELS[level], r);
    G = { work: w, level, img, r, cols: lay.cols, rows: lay.rows, pieces: [], groups: [], spawned: 0,
      drag: null, done: false, anim: [], particles: [] };
    const owner = new Int32Array(lay.cols * lay.rows);
    lay.pieces.forEach((cells, id) => {
      cells.forEach(([x, y]) => owner[y * lay.cols + x] = id);
      const xs = cells.map(c => c[0]), ys = cells.map(c => c[1]);
      G.pieces.push({ id, cells, x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs) + 1, y1: Math.max(...ys) + 1,
        group: null, spawned: false, alpha: 1, nbrs: new Set(), edges: [] });
    });
    G.owner = owner;
    // voisinages et bords de chaque pièce
    for (const p of G.pieces) for (const [x, y] of p.cells) {
      const sides = [[x, y, x + 1, y, 0, -1], [x + 1, y, x + 1, y + 1, 1, 0], [x, y + 1, x + 1, y + 1, 0, 1], [x, y, x, y + 1, -1, 0]];
      for (const [ax, ay, bx, by, dx, dy] of sides) {
        const nx = x + dx, ny = y + dy;
        const o = (nx < 0 || ny < 0 || nx >= G.cols || ny >= G.rows) ? -1 : owner[ny * G.cols + nx];
        if (o === p.id) continue;
        if (o >= 0) p.nbrs.add(o);
        p.edges.push([ax, ay, bx, by, o]);
      }
    }
    $('gameCount').textContent = `0 / ${G.pieces.length}`;
    resize();
    spawnWave(true);
  };
  img.src = w.img;
}

function leaveGame() { G = null; }

/* --- Géométrie --- */
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const rect = canvas.getBoundingClientRect();
  const oldW = canvas.width, oldH = canvas.height;
  canvas.width = Math.max(1, Math.round(rect.width * dpr));
  canvas.height = Math.max(1, Math.round(rect.height * dpr));
  if (!G) return;
  const W = canvas.width, H = canvas.height;
  const iw = G.img.naturalWidth, ih = G.img.naturalHeight;
  const oldScale = G.scale;
  G.scale = Math.min(W * 0.86 / iw, H * 0.66 / ih);
  G.cellW = iw * G.scale / G.cols; G.cellH = ih * G.scale / G.rows;
  G.bx = []; G.by = [];
  for (let i = 0; i <= G.cols; i++) G.bx.push(Math.round(i * iw * G.scale / G.cols));
  for (let i = 0; i <= G.rows; i++) G.by.push(Math.round(i * ih * G.scale / G.rows));
  G.pieces.forEach(renderPiece);
  if (oldScale && oldW) {
    const fx = W / oldW, fy = H / oldH;
    G.groups.forEach(g => { g.x *= fx; g.y *= fy; clampGroup(g); });
  }
  draw();
}

function renderPiece(p) {
  const pad = Math.ceil(10 * dpr);
  const ox = G.bx[p.x0], oy = G.by[p.y0];
  const w = G.bx[p.x1] - ox, h = G.by[p.y1] - oy;
  const path = new Path2D();
  for (const [x, y] of p.cells) path.rect(G.bx[x] - ox + pad, G.by[y] - oy + pad, G.bx[x + 1] - G.bx[x], G.by[y + 1] - G.by[y]);
  const img = document.createElement('canvas'); img.width = w + 2 * pad; img.height = h + 2 * pad;
  const c = img.getContext('2d');
  c.save(); c.clip(path);
  const kx = G.img.naturalWidth / G.bx[G.cols], ky = G.img.naturalHeight / G.by[G.rows];
  c.imageSmoothingQuality = 'high';
  c.drawImage(G.img, ox * kx, oy * ky, w * kx, h * ky, pad, pad, w, h);
  c.restore();
  const sh = document.createElement('canvas'); sh.width = img.width; sh.height = img.height;
  const d = sh.getContext('2d');
  d.shadowColor = 'rgba(0,0,0,0.55)'; d.shadowBlur = 7 * dpr; d.shadowOffsetY = 3 * dpr;
  d.fillStyle = '#000'; d.fill(path);
  p.cv = img; p.sh = sh; p.pad = pad; p.ox = ox; p.oy = oy; p.w = w; p.h = h; p.path = path;
}

function groupBox(g) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const p of g.pieces) { x0 = Math.min(x0, p.ox); y0 = Math.min(y0, p.oy); x1 = Math.max(x1, p.ox + p.w); y1 = Math.max(y1, p.oy + p.h); }
  return { x0: g.x + x0, y0: g.y + y0, x1: g.x + x1, y1: g.y + y1 };
}
function clampGroup(g) {
  const b = groupBox(g), W = canvas.width, H = canvas.height, m = 46 * dpr;
  if (b.x1 < m) g.x += m - b.x1; if (b.x0 > W - m) g.x -= b.x0 - (W - m);
  if (b.y1 < m) g.y += m - b.y1; if (b.y0 > H - m) g.y -= b.y0 - (H - m);
}

/* --- Apparition par vagues de 10 % --- */
function waveSize() { return Math.max(2, Math.round(G.pieces.length * 0.1)); }
function spawnWave(first) {
  const k = Math.min(waveSize(), G.pieces.length - G.spawned);
  if (k <= 0) return;
  const chosen = [];
  if (first) {
    const seed = G.pieces[Math.floor(G.r() * G.pieces.length)];
    chosen.push(seed.id);
  }
  while (chosen.length < k) {
    const fr = new Set();
    for (const p of G.pieces) if (p.spawned || chosen.includes(p.id)) for (const n of p.nbrs) {
      if (!G.pieces[n].spawned && !chosen.includes(n)) fr.add(n);
    }
    if (!fr.size) break;
    const arr = [...fr]; chosen.push(arr[Math.floor(G.r() * arr.length)]);
  }
  const boxes = G.groups.map(groupBox);
  const W = canvas.width, H = canvas.height, m = 12 * dpr;
  chosen.forEach((id, i) => {
    const p = G.pieces[id];
    let best = null, bestScore = Infinity;
    for (let t = 0; t < 40; t++) {
      const x = m + G.r() * Math.max(1, W - p.w - 2 * m), y = m + G.r() * Math.max(1, H - p.h - 2 * m);
      const bx = { x0: x - m, y0: y - m, x1: x + p.w + m, y1: y + p.h + m };
      let score = 0;
      for (const o of boxes) score += Math.max(0, Math.min(bx.x1, o.x1) - Math.max(bx.x0, o.x0)) * Math.max(0, Math.min(bx.y1, o.y1) - Math.max(bx.y0, o.y0));
      if (score < bestScore) { bestScore = score; best = { x, y }; if (!score) break; }
    }
    const g = { x: best.x - p.ox, y: best.y - p.oy, pieces: [p] };
    p.group = g; p.spawned = true; p.alpha = 0; p.born = performance.now() + i * 90;
    G.groups.push(g); boxes.push(groupBox(g));
    G.spawned++;
  });
  SFX.spawn();
  updateCount();
  loop();
}
function updateCount() {
  const placed = G.groups.length ? Math.max(...G.groups.map(g => g.pieces.length)) : 0;
  $('gameCount').textContent = `${G.spawned > 1 && placed > 1 ? placed : 0} / ${G.pieces.length}`;
}

/* --- Interaction --- */
function toLocal(e) { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) * dpr, y: (e.clientY - r.top) * dpr }; }
function cellAt(v, arr) { let lo = 0, hi = arr.length - 2; if (v < arr[0] || v >= arr[arr.length - 1]) return -1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (arr[mid] <= v) lo = mid; else hi = mid - 1; } return lo; }
function hit(pt) {
  for (let i = G.groups.length - 1; i >= 0; i--) {
    const g = G.groups[i];
    const cx = cellAt(pt.x - g.x, G.bx), cy = cellAt(pt.y - g.y, G.by);
    if (cx < 0 || cy < 0) continue;
    const o = G.owner[cy * G.cols + cx];
    if (G.pieces[o].group === g) return g;
  }
  // tolérance pour les petits doigts : on cherche la pièce la plus proche
  let best = null, bd = 22 * dpr;
  for (let i = G.groups.length - 1; i >= 0; i--) {
    const g = G.groups[i];
    for (const p of g.pieces) for (const [x, y] of p.cells) {
      const rx0 = g.x + G.bx[x], ry0 = g.y + G.by[y], rx1 = g.x + G.bx[x + 1], ry1 = g.y + G.by[y + 1];
      const dx = Math.max(rx0 - pt.x, 0, pt.x - rx1), dy = Math.max(ry0 - pt.y, 0, pt.y - ry1);
      const d = Math.hypot(dx, dy); if (d < bd) { bd = d; best = g; }
    }
  }
  return best;
}
canvas.addEventListener('pointerdown', e => {
  if (!G || G.done || G.drag) return;
  audio();
  const pt = toLocal(e), g = hit(pt);
  if (!g) return;
  canvas.setPointerCapture(e.pointerId);
  G.anim = G.anim.filter(a => a.g !== g);
  G.groups.splice(G.groups.indexOf(g), 1); G.groups.push(g);
  G.drag = { g, id: e.pointerId, dx: pt.x - g.x, dy: pt.y - g.y };
  SFX.pick(); loop();
});
canvas.addEventListener('pointermove', e => {
  if (!G || !G.drag || e.pointerId !== G.drag.id) return;
  const pt = toLocal(e), g = G.drag.g;
  g.x = pt.x - G.drag.dx; g.y = pt.y - G.drag.dy; clampGroup(g); loop();
});
function endDrag(e) {
  if (!G || !G.drag || e.pointerId !== G.drag.id) return;
  const g = G.drag.g; G.drag = null;
  const merged = trySnap(g);
  keepInView(merged || g);
  // les grands ensembles passent dessous : les pièces seules restent toujours visibles et attrapables
  G.groups.sort((a, b) => b.pieces.length - a.pieces.length);
  loop();
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

function trySnap(g) {
  const tol = Math.min(G.cellW, G.cellH) * 0.32;
  let merged = false, again = true;
  while (again) {
    again = false;
    for (const h of G.groups) {
      if (h === g) continue;
      if (Math.abs(h.x - g.x) > tol || Math.abs(h.y - g.y) > tol) continue;
      const touch = g.pieces.some(p => h.pieces.some(q => p.nbrs.has(q.id)));
      if (!touch) continue;
      // fusion : le groupe déplacé se colle à l'autre
      for (const p of g.pieces) { p.group = h; h.pieces.push(p); }
      G.groups.splice(G.groups.indexOf(g), 1);
      G.groups.splice(G.groups.indexOf(h), 1); G.groups.push(h);
      h.flash = performance.now();
      g = h; merged = again = true;
      break;
    }
  }
  if (!merged) return null;
  SFX.snap();
  updateCount();
  const spawnedPieces = G.pieces.filter(p => p.spawned);
  const oneGroup = spawnedPieces.every(p => p.group === spawnedPieces[0].group);
  if (oneGroup && G.spawned === G.pieces.length) finish();
  else if (oneGroup) setTimeout(() => { if (G && !G.done) spawnWave(false); }, 650);
  return g;
}

// Ramène doucement dans l'écran un groupe qui dépasse (s'il y tient)
function keepInView(g) {
  if (!G || G.done || G.groups.indexOf(g) < 0) return;
  // pour un ensemble, on garde visible tout le cadre du tableau : chaque pièce manquante a sa place à l'écran
  const b = g.pieces.length > 1 ? { x0: g.x, y0: g.y, x1: g.x + G.bx[G.cols], y1: g.y + G.by[G.rows] } : groupBox(g);
  const W = canvas.width, H = canvas.height, m = 8 * dpr;
  let dx = 0, dy = 0;
  if (b.x1 - b.x0 <= W - 2 * m) { if (b.x0 < m) dx = m - b.x0; else if (b.x1 > W - m) dx = W - m - b.x1; }
  if (b.y1 - b.y0 <= H - 2 * m) { if (b.y0 < m) dy = m - b.y0; else if (b.y1 > H - m) dy = H - m - b.y1; }
  if (!dx && !dy) return;
  G.anim.push({ g, fx: g.x, fy: g.y, tx: g.x + dx, ty: g.y + dy, t0: performance.now(), dur: 280 });
}

/* --- Victoire --- */
function finish() {
  G.done = true;
  const g = G.groups[0], W = canvas.width, H = canvas.height;
  // le tableau terminé se place en haut, en entier, au-dessus de la fiche
  const z = Math.min(1, (H * 0.54) / G.by[G.rows], (W * 0.94) / G.bx[G.cols]);
  const tx = (W - G.bx[G.cols] * z) / 2 / z, ty = (14 * dpr) / z;
  G.anim.push({ g, fx: g.x, fy: g.y, tx, ty, z0: G.zoom || 1, z1: z, t0: performance.now(), dur: 750 });
  const before = snapshot();
  state.done[G.work.id] = G.level;
  saveState();
  const after = snapshot();
  setTimeout(() => {
    if (!G) return;
    SFX.win(); burst();
    const w = G.work, a = curArtist;
    $('winTitle').textContent = tr(w.title);
    $('winMeta').textContent = [tr(a.name), w.year].filter(Boolean).join(' · ');
    $('winText').textContent = tr(w.text);
    setTimeout(() => { if (G) $('win').classList.remove('hidden'); }, 900);
    let delay = 1700;
    if (after.artists > before.artists) { setTimeout(() => { SFX.unlock(); toast(L().newArtists); }, delay); delay += 1400; }
    ARTISTS.forEach((ar, i) => {
      if (after.works[i] > before.works[i]) setTimeout(() => { SFX.unlock(); toast(L().newWorks(tr(ar.name))); }, delay);
    });
  }, 750);
  loop();
}
function burst() {
  const g = G.groups[0], b0 = groupBox(g), Z = G.zoom || 1;
  const b = { x0: b0.x0 * Z, y0: b0.y0 * Z, x1: b0.x1 * Z, y1: b0.y1 * Z };
  const cols = ['#e4572e', '#f3a712', '#669bbc', '#a8c686', '#ffffff', '#f6d6ad'];
  for (let i = 0; i < 90; i++) {
    const side = i % 2 ? b.x1 : b.x0;
    G.particles.push({ x: (b.x0 + b.x1) / 2 + (G.r() - 0.5) * (b.x1 - b.x0), y: b.y0 + G.r() * (b.y1 - b.y0) * 0.3,
      vx: (G.r() - 0.5) * 9 * dpr, vy: (-4 - G.r() * 7) * dpr, s: (3 + G.r() * 4) * dpr, c: cols[i % cols.length],
      rot: G.r() * 6, vr: (G.r() - 0.5) * 0.3, life: 1 });
  }
}
function nextWork() {
  const a = curArtist, vis = visibleWorkCount(a);
  const next = a.works.slice(0, vis).find(w => !state.done[w.id]);
  SFX.click();
  leaveGame(); openArtist(a);
  if (next) openLevel(next);
}

/* --- Rendu --- */
let raf = 0;
function loop() { if (!raf) raf = requestAnimationFrame(frame); }
function frame(now) {
  raf = 0;
  if (!G || screen !== 'game') return;
  let busy = false;
  for (const p of G.pieces) if (p.spawned && p.alpha < 1) {
    p.alpha = Math.max(0, Math.min(1, (now - p.born) / 260)); busy = true;
  }
  G.anim = G.anim.filter(a => {
    const k = Math.min(1, (now - a.t0) / a.dur), e = 1 - Math.pow(1 - k, 3);
    a.g.x = a.fx + (a.tx - a.fx) * e; a.g.y = a.fy + (a.ty - a.fy) * e; busy = true;
    if (a.z1) G.zoom = a.z0 + (a.z1 - a.z0) * e;
    return k < 1;
  });
  for (const g of G.groups) if (g.flash && now - g.flash < 500) busy = true;
  G.particles = G.particles.filter(q => { q.x += q.vx; q.y += q.vy; q.vy += 0.35 * dpr; q.vx *= 0.99; q.rot += q.vr; q.life -= 0.012; return q.life > 0 && q.y < canvas.height + 20; });
  if (G.particles.length) busy = true;
  draw(now);
  if (busy) loop();
}
function draw(now) {
  now = now || performance.now();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!G) return;
  const Z = G.zoom || 1;
  ctx.setTransform(Z, 0, 0, Z, 0, 0);
  for (const g of G.groups) {
    const gx = Math.round(g.x), gy = Math.round(g.y);
    const lifted = G.drag && G.drag.g === g;
    // ombres d'abord, puis les images, pour des joints invisibles
    for (const p of g.pieces) {
      ctx.globalAlpha = p.alpha * (lifted ? 1 : 0.85);
      const lift = lifted ? 3 * dpr : 0;
      ctx.drawImage(p.sh, gx + p.ox - p.pad + lift, gy + p.oy - p.pad + lift);
    }
    for (const p of g.pieces) {
      ctx.globalAlpha = p.alpha;
      const sc = p.alpha < 1 ? 0.85 + 0.15 * p.alpha : 1;
      if (sc !== 1) {
        ctx.save();
        const cx = gx + p.ox + p.w / 2, cy = gy + p.oy + p.h / 2;
        ctx.translate(cx, cy); ctx.scale(sc, sc); ctx.translate(-cx, -cy);
        ctx.drawImage(p.cv, gx + p.ox - p.pad, gy + p.oy - p.pad);
        ctx.restore();
      } else ctx.drawImage(p.cv, gx + p.ox - p.pad, gy + p.oy - p.pad);
    }
    ctx.globalAlpha = 1;
    if (G.done) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(G.img, gx, gy, G.bx[G.cols], G.by[G.rows]); }
    // contours : seulement là où la pièce ne touche pas une voisine déjà collée
    if (!G.done || G.anim.length) {
      ctx.beginPath();
      for (const p of g.pieces) for (const [ax, ay, bx, by, o] of p.edges) {
        if (o >= 0 && G.pieces[o].group === g) continue;
        ctx.moveTo(gx + G.bx[ax] + 0.5, gy + G.by[ay] + 0.5); ctx.lineTo(gx + G.bx[bx] + 0.5, gy + G.by[by] + 0.5);
      }
      ctx.lineWidth = 1.2 * dpr; ctx.strokeStyle = lifted ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.45)'; ctx.stroke();
    }
    if (g.flash && now - g.flash < 500) {
      const k = 1 - (now - g.flash) / 500;
      ctx.beginPath();
      for (const p of g.pieces) for (const [ax, ay, bx, by, o] of p.edges) {
        if (o >= 0 && G.pieces[o].group === g) continue;
        ctx.moveTo(gx + G.bx[ax], gy + G.by[ay]); ctx.lineTo(gx + G.bx[bx], gy + G.by[by]);
      }
      ctx.lineWidth = 4 * dpr; ctx.strokeStyle = `rgba(243,167,18,${0.9 * k})`; ctx.stroke();
    }
  }
  if (G.done && !G.anim.length) {
    const g = G.groups[0], gx = Math.round(g.x), gy = Math.round(g.y);
    ctx.lineWidth = 6 * dpr; ctx.strokeStyle = '#c9a45c';
    ctx.strokeRect(gx - 3 * dpr, gy - 3 * dpr, G.bx[G.cols] + 6 * dpr, G.by[G.rows] + 6 * dpr);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  for (const q of G.particles) {
    ctx.save(); ctx.globalAlpha = Math.max(0, q.life); ctx.translate(q.x, q.y); ctx.rotate(q.rot);
    ctx.fillStyle = q.c; ctx.fillRect(-q.s / 2, -q.s / 2, q.s, q.s * 1.6); ctx.restore();
  }
}

/* ================= Utilitaires & démarrage ================= */
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function init() {
  loadState();
  applyI18n();
  $('btnPlay').onclick = () => { audio(); SFX.click(); openArtists(); };
  $('btnLang').onclick = () => { state.lang = state.lang === 'fr' ? 'en' : 'fr'; saveState(); SFX.click(); applyI18n(); };
  $('btnSound').onclick = () => { state.sound = !state.sound; saveState(); applyI18n(); SFX.click(); };
  document.querySelectorAll('[data-back]').forEach(b => b.onclick = () => { SFX.click(); window.handleBack(); });
  document.querySelectorAll('.level').forEach(b => b.onclick = () => { SFX.click(); startGame(b.dataset.level); });
  $('levelClose').onclick = () => { SFX.click(); closeLevel(); };
  $('levelModal').onclick = e => { if (e.target.id === 'levelModal') closeLevel(); };
  $('btnWinBack').onclick = () => { SFX.click(); leaveGame(); openArtist(curArtist); };
  $('btnWinNext').onclick = nextWork;
  window.addEventListener('resize', () => { if (screen === 'game') resize(); });
  window.__pa = { get G() { return G; }, state, ARTISTS };
}
init();
})();
