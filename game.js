// Dam Beaver — a stupid, mindless tree-chomping game.
(() => {
'use strict';

// The page and this script must be the same build. The site's CDN ignores the ?v= on game.js, so for a while after a
// deploy a phone can be handed a new index.html with the old game.js (or the reverse), and it then keeps that pair:
// a script that looks for an element the page no longer has dies before the first frame (the owner's green screen).
// BUILD is written by the pre-commit hook, the same number as V in index.html. If they differ, don't start: the
// loader in index.html reloads the page fresh, and after a few tries lets whatever it has run (__pageV = 0).
const BUILD = 1798843143;
window.__build = BUILD;
if (window.__pageV && window.__pageV !== BUILD) return;

const cv = document.getElementById('c');
let ctx = cv.getContext('2d'); // (`let`: a stalker's shadow is drawn on a small canvas of its own first, see drawShade)
let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  // the layout viewport: unlike innerWidth it doesn't shrink if the browser ever zooms the page
  W = document.documentElement.clientWidth || window.innerWidth; H = document.documentElement.clientHeight || window.innerHeight;
  cv.width = W * DPR; cv.height = H * DPR;
  cv.style.width = W + 'px'; cv.style.height = H + 'px';
}
window.addEventListener('resize', resize); resize();
// HOW BIG BEAVERS ARE DRAWN (the owner's, 2026-12-24: they were too large for the screen): the family at KIT_SZ of its
// old size, your own beaver at YOU_SZ. Looks and standing places only: KIT_SZ also closes up every formation, the
// places round a tree and the sleeping huddles. Reach, body size against cliffs and the spacing in a fight don't read it.
const KIT_SZ = 0.8, YOU_SZ = 0.9;
// Phones: stray taps must never zoom or scroll the page. CSS (touch-action, the viewport tag) covers
// most browsers; iOS Safari ignores user-scalable=no, so block its pinch and double-tap gestures here too.
const noZoom = e => e.preventDefault();
for (const ev of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick']) document.addEventListener(ev, noZoom, { passive: false });
document.addEventListener('touchmove', e => { if (e.touches.length > 1 || (e.scale && e.scale !== 1)) e.preventDefault(); }, { passive: false });
let lastTouchEnd = 0, madeClick = null; // madeClick: the button we clicked for a fast second tap, and when
document.addEventListener('touchend', e => {
  // a second tap within 300ms is iOS's double-tap zoom; keep buttons working by clicking them ourselves
  const t = performance.now();
  madeClick = null;
  if (t - lastTouchEnd < 300 && e.cancelable) { e.preventDefault(); const b = e.target.closest && e.target.closest('button'); if (b && !b.disabled) { madeClick = { b, t }; b.click(); } }
  lastTouchEnd = t;
}, { passive: false });
// ...and some phones send their own click after that tap anyway, so one tap counted twice (the owner saw a fast
// double tap on the strategy go Natural → Defensive → Natural: three steps). A real click on a button we have just
// clicked for that tap is dropped: only that tap's, before the next touch ends.
document.addEventListener('click', e => {
  const m = madeClick; if (!m || !e.isTrusted) return;
  madeClick = null;
  if (e.target.closest && e.target.closest('button') === m.b && performance.now() - m.t < 800) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
// if the page got zoomed anyway (an older browser), snap it back by re-applying the viewport tag
if (window.visualViewport) visualViewport.addEventListener('resize', () => {
  if (visualViewport.scale > 1.01) {
    const m = document.querySelector('meta[name=viewport]'), c = m.content;
    m.content = c + ', maximum-scale=1.0'; setTimeout(() => { m.content = c; }, 50);
  }
  resize();
});

// ---------- world ----------
const WEATHER_ON = false; // storms: off for now, see the note at state.day
const CELL = 56;
const START_CX = 5;

function hash(x, y, s) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Tree kinds, smallest first. Each has fixed life and wood (any tool cuts any tree; the life alone makes the wrong
// tool a bad idea: the owner refused a "this tree wants that tool" rule). Which kind grows where is treeKind() below.
// THE OWNER'S NUMBERS (2026-12-18, for the linear ladders, where Chop does 10 a swing and +10 a tier): life 100,
// 300, 600, 1,000, 1,500, 2,100, 2,800 (each step 100 more than the last) and wood on the Fibonacci line 2, 3, 5, 8,
// 13, 21, 34. (Before: life 10 / 35 / 125 / 440 / 1,500 / 5,400 / 19,000, wood 2 / 13 / 45 / 170 / 630 / 2,500 / 9,500.)
// NOW (the owner's, 2026-12-25): life 20% up from the Birch on (it was 550 / 850 / 1,200 / 1,600 / 2,050;
// Saplings and Pines are the beginner trees: 100, and 350 for the Pine, the owner's, 2026-12-26; 300 before) and wood 2 / 5 / 10 / 17 / 26 /
// 37 / 50, each step 2 more than the last (+3, +5, +7 ... +13; it was 2 / 5 / 14 / 26 / 42 / 62 / 86).
// WOOD IS LINEAR (the owner's, 2026-12-28): 2 / 4 / 6 / 8 / 10 / 12 / 14, 2 more a kind (3 more for a moment the same day). Life unchanged.
// LIFE 6% DOWN from the Pine up (the owner's, 2026-12-30), to the nearest 10; it was 350 / 660 / 1,020 / 1,440 / 1,920 / 2,460.
const TYPES = [
  { name: 'Sapling', hp: 100, wood: 2,    r: 13, leaf: '#6dbb4f', dark: '#4f9a3a', shape: 'round' },
  { name: 'Pine',    hp: 260, wood: 4,    r: 18, leaf: '#2f7d44', dark: '#235f33', shape: 'pine' },
  { name: 'Birch',   hp: 600, wood: 6,  r: 21, leaf: '#9ccf5e', dark: '#78ad40', shape: 'round', bark: '#e9e4d6' },
  { name: 'Oak',     hp: 800, wood: 8,  r: 26, leaf: '#3f8f35', dark: '#2e7128', shape: 'round', plumes: 5 },
  { name: 'Cedar',   hp: 1000, wood: 10,  r: 29, leaf: '#4c9488', dark: '#34706a', shape: 'pine', bark: '#6e5a48', flare: true },
  { name: 'Redwood', hp: 1200, wood: 12, r: 33, leaf: '#2b6a3a', dark: '#1f4f2b', shape: 'pine', bark: '#8b3a1e' },
  { name: 'Ancient', hp: 1400, wood: 14, r: 46, leaf: '#1f5a4a', dark: '#153f34', shape: 'round', bark: '#4a3526' },
];
// Looks only (the owner's, settled on a design sheet): plumes 5 = the Oak's crown is five clumps in three layers, so
// it doesn't read as a Birch; flare = the Cedar's trunk spreads a little at the foot; the Ancient's r is 46 (15% up
// from 40). Trunk width (tw) rises in even steps from the Sapling's 8 px to the Ancient's 23.3. mid = the shade
// between dark and leaf, for the Oak's middle layer.
const TRUNK_W0 = 8, TRUNK_W1 = 23.3; // trunk widths in even steps, Sapling → Ancient (the owner's, 2026-12-18: +2 px on every kind; was 6 → 21.3)
TYPES.forEach((T, k) => { T.tw = TRUNK_W0 + k * (TRUNK_W1 - TRUNK_W0) / (TYPES.length - 1); T.mid = mixHex(T.dark, T.leaf, 0.5); });
function mixHex(a, b, t) { return '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join(''); }

// WHERE EACH KIND GROWS follows the threat of the place, THE SAME NUMBER THE SCREEN SHOWS AND THE RINGS MARK (foeThreat;
// the owner's, 2026-12-19: trees and cliffs used to read a copy one lower, landThreat; the switch moved no tree).
// THE OWNER'S SHAPE (2026-12-19, in three steps: "higher tree levels appear sooner and peak at the same point, so the
// variety is greater sooner and more gradual"; then "stretch higher tree levels further forward... appear sooner in
// a linear way, and peak more gradually. All trees after pine should peak at 45%. This extra room should be taken
// from sapling, which should taper sooner"):
//  - Kind k (Birch 2 ... Ancient 6) reaches its full share at treeFull(k) = TREE_HOME + k x TREE_STEP (1.67 apart:
//    Birch 4.33, Oak 6, Cedar 7.67, Redwood 9.33, Ancient 11 = TREE_TOP), as it always has.
//  - It first appears at TREE_START: the Birch at TREE_FIRST 1.4, the Oak at TREE_OAK 2.8, and each bigger kind a
//    step less TREE_LEAD 0.2 after the one below it (Cedar 4.27, Redwood 5.73, Ancient 7.2), so the bigger the kind
//    the longer it takes to grow in (2.93, 3.2, 3.4, 3.6, 3.8 points). It rises slowly at first and faster later
//    (the way along its ramp to the power TREE_EASE 1.5; the owner: Birch rose "so sharply so soon"), so each
//    kind peaks right at its full point.
//  - Shares are taken top-down: the Ancient takes its share TREE_F[6] x its rise, the Redwood its share of what is
//    left, and so on down to the Birch. TREE_F is SOLVED AT LOAD so each kind's own peak in the forest is exactly
//    TREE_PEAK 45% (the Ancient's 45% is where it stays past threat 11; it was 50%).
//  - Pines peak at 45% too, and Saplings and Pines go down together (the owner: "they should maintain a closer
//    proportion as they diminish... say a 10% difference"): Pines are PINE_SAFE 20% inside the safe zone's circle (THREAT.SAFE), then rise in a straight line from
//    PINE_HOME 30% at its edge (the owner's, 2026-12-19: 80 / 20 in the safe zone, 70 / 30 right outside it)
//    to TREE_PEAK at PINE_PEAK_AT, and Saplings have the rest; from there on Saplings are TREE_RATIO 0.9 of the Pines
//    and the two share what the big kinds leave. PINE_PEAK_AT is solved at load: where the big kinds have left just
//    enough for 45% of Pines and 0.9 x that of Saplings (threat 2.6). The big kinds share TREE_ROOM 96% at most, so
//    Saplings and Pines never fall under about 2.5%.
// Mix (Sapling / Pine / Birch / Oak / Cedar / Redwood / Ancient %): threat 2: 59/36/5; 2.6: 41/45/14; 3:
// 36/40/23/1; 4: 22/24/41/14; 5: 13/15/35/32/6; 7: 5/6/11/29/38/12; 9: 3/3/4/9/25/41/15; 11 and on:
// 2.5/2.8/2/5/13/30/45. (Before this: Saplings fell to 2% by 4.5, Pines peaked at 38%, Birch 16% at threat 2.)
// Adding a kind keeps the ends where they were and makes the steps between smaller.
// History, all the owner's calls: kinds at 1 / 2 / 4 / 6 over two points each with half Pines at home ("way too
// many"); then one kind to each whole point of the curve ("too steep"); then six kinds 2 points apart, growing in
// over 3; then seven, each growing in over 2.5 points to half of what the bigger ones left; then (2026-12-19) Birch
// from 1.4 and the rest 0.43 sooner; then this.
const TREE_HOME = 1, TREE_TOP = 11, TREE_STEP = (TREE_TOP - TREE_HOME) / (TYPES.length - 1), PINE_HOME = 0.3, PINE_SAFE = 0.2;
const TREE_FIRST = 1.4, TREE_OAK = 2.8, TREE_LEAD = 0.2, TREE_EASE = 1.5, TREE_PEAK = 0.45, TREE_RATIO = 0.9, TREE_ROOM = 0.96;
const treeFull = k => TREE_HOME + k * TREE_STEP;
const TREE_START = [0, 0, TREE_FIRST, TREE_OAK];
for (let k = 4; k < TYPES.length; k++) TREE_START[k] = TREE_START[k - 1] + TREE_STEP - TREE_LEAD;
const treeRise = (k, th) => Math.max(0, Math.min(1, (th - TREE_START[k]) / (treeFull(k) - TREE_START[k]))) ** TREE_EASE;
const TREE_F = TYPES.map(() => 0); // each big kind's share of what the bigger ones left, at its full (solved just below)
const treeBig = new Array(TYPES.length).fill(0);
// the big kinds' shares of the forest at threat th, into treeBig; returns their sum
function bigShares(th) {
  let left = 1, sum = 0;
  for (let k = TYPES.length - 1; k >= 2; k--) { const r = TREE_F[k] * treeRise(k, th); treeBig[k] = TREE_ROOM * left * r; sum += treeBig[k]; left *= 1 - r; }
  return sum;
}
TREE_F[TYPES.length - 1] = TREE_PEAK / TREE_ROOM; // the top kind never thins, so its share is its peak
for (let k = TYPES.length - 2; k >= 2; k--) { // the rest: the share whose peak (once bigger kinds eat into it) is TREE_PEAK
  let lo = 0, hi = 1;
  for (let it = 0; it < 30; it++) {
    TREE_F[k] = (lo + hi) / 2; let top = 0;
    for (let th = TREE_START[k]; th <= TREE_TOP + 1; th += 0.01) { bigShares(th); if (treeBig[k] > top) top = treeBig[k]; }
    if (top > TREE_PEAK) hi = TREE_F[k]; else lo = TREE_F[k];
  }
  TREE_F[k] = lo;
}
// where the Pines peak: the first threat at which the big kinds leave only room for 45% of Pines and 0.9 of that of Saplings
let PINE_PEAK_AT = TREE_HOME;
while (PINE_PEAK_AT < TREE_TOP && bigShares(PINE_PEAK_AT) < 1 - (1 + TREE_RATIO) * TREE_PEAK) PINE_PEAK_AT += 0.005;
function treeKind(cx, cy) {
  const th = foeThreat(cx, cy), u = hash(cx, cy, 4); // the place's own threat (not threatCell): trees never change when the zone falls
  const rest = 1 - bigShares(th);
  const pine = th <= TREE_HOME && Math.hypot(cx, cy) < THREAT.SAFE ? PINE_SAFE : th < PINE_PEAK_AT ? PINE_HOME + (TREE_PEAK - PINE_HOME) * (th - TREE_HOME) / (PINE_PEAK_AT - TREE_HOME) : rest / (1 + TREE_RATIO);
  let c = 0;
  for (let k = TYPES.length - 1; k >= 2; k--) if (u < (c += treeBig[k])) return k; // the biggest first, as it always rolled
  return u < c + pine ? 1 : 0;
}
const TREE_DENSITY = 0.85; // the share of land cells that hold a tree (the owner's, 2026-12-19; 0.8 earlier that day, 0.75 for a moment, 0.7 before, and 0.62 until the owner asked for 7 in 10)

// ---------- the river ----------
// It snakes across the biomes (the owner's, 2026-12-24: "snake violently and naturally such that following it takes you
// across biomes, while still running generally north to south"). By the home dam (RIVER_HOME cells each way) it is the
// old gentle line, riverXf. Past that it is a real curve that can double back, so there is no "the river's x on this
// row": ask riverD(cx, cy), the cells from a cell's middle to the middle of the river (RIVER_FAR when it is farther).
// Each half (north, south) is made of three layers, from the start outward:
//  1. big swings: its angle from due north / south goes from one side to the other, RIVER_SWING (radians) each way.
//     The biome borders are at 45 degrees (0.785), so every swing crosses its own biome and ends well inside the west
//     or the east. Each swing ends RIVER_GROW times as far out as the last (a power of e), so they widen with distance.
//  2. bends a few hundred metres long, and 3. tight meanders about 130 m long, each pushed out sideways from the layer before.
// Everything is a pure function of the place. The line is worked out to riverR cells from the start and further when asked.
const riverXf = (cy) => Math.sin(cy * 0.08) * 4 + Math.sin(cy * 0.023) * 9;
const RIVER_HOME = 28, RIVER_SWING = [0.98, 1.3], RIVER_GROW = [0.62, 0.9], RIVER_BEND = [0.1, 48], RIVER_MEANDER = [0.1, 13];
const RIVER_SEED = 640; // picked out of 40: with it the river never meets itself (checked to 2,700 m); check again after changing any number above
const RIVER_T = 16, RIVER_FAR = 16; // cells a side of the squares it is looked up by
let riverR = 0, riverPts = [];      // riverPts: per half, then per arm, [x, y, x, y ...] in cells, about one cell apart, from the start outward
const riverIdx = new Map(), riverTiles = new Map(); // square -> [half, point, ...]; square -> each cell's distance, or null with no river near
// a line's points again, one cell apart
function riverEven(P) {
  const out = [P[0], P[1]]; let need = 1;
  for (let i = 2; i < P.length; i += 2) {
    const ax = P[i - 2], ay = P[i - 1], dx = P[i] - ax, dy = P[i + 1] - ay, L = Math.hypot(dx, dy); let at = need;
    for (; at <= L; at++) out.push(ax + dx * at / L, ay + dy * at / L);
    need = at - L;
  }
  return out;
}
// push a line out sideways in waves: a(r) cells each way, one wave k x a(r) long, both uneven; the push along the line
// (0.3 of it, twice as quick) rounds the bends into loops
function riverWave(P, amp, k, seed) {
  const out = []; let ph = hash(seed, 1, RIVER_SEED) * 6.283;
  for (let i = 0, n = P.length; i < n; i += 2) {
    const a0 = Math.max(0, i - 4), b0 = Math.min(n - 2, i + 4), dx = P[b0] - P[a0], dy = P[b0 + 1] - P[a0 + 1], L = Math.hypot(dx, dy) || 1, tx = dx / L, ty = dy / L;
    const r = Math.hypot(P[i], P[i + 1]), full = Math.min(amp[1], amp[0] * r), a = full * (0.2 + 1.05 * vnoise(i / 2 / (full * 7 + 1), seed, RIVER_SEED + 1)) * Math.min(1, i / 2 / 40);
    ph += 6.283 / (k * full * (0.6 + 0.9 * vnoise(i / 2 / (full * 4 + 1), seed, RIVER_SEED + 2)));
    const u = a * Math.sin(ph), v = -0.3 * a * Math.sin(2 * ph);
    out.push(P[i] - ty * u + tx * v, P[i + 1] + tx * u + ty * v);
  }
  return riverEven(out);
}
function riverHalf(h, R) { // h: 0 north, 1 south
  const S = h ? 1 : -1, home = [], P = [];
  for (let v = 0; v <= RIVER_HOME; v++) home.push(riverXf(S * v) + 0.5, S * v + 0.5);
  const x0 = home[home.length - 2], y0 = home[home.length - 1], a0 = Math.atan2(x0, S * y0), lerp = (q, t) => q[0] + (q[1] - q[0]) * t;
  // north goes west first and south goes east, so the whole river is one long S
  let l = Math.log(Math.hypot(x0, y0)), from = a0;
  for (let i = 0; Math.exp(l) < R * 1.3; i++) {
    const to = (i % 2 ? 1 : -1) * (h ? -1 : 1) * lerp(RIVER_SWING, hash(i, h, RIVER_SEED + 3)), g = lerp(RIVER_GROW, hash(i, h, RIVER_SEED + 4));
    const n = Math.ceil(Math.exp(l + g) * 2.6);
    for (let j = 0; j < n; j++) { // out along the middle of a swing slowly and round its ends quickly: round ends, not hairpins
      const t = j / n, r = Math.exp(l + g * (t + 0.45 * Math.sin(6.283 * t) / 6.283)), a = from + (to - from) * (1 - Math.cos(Math.PI * t)) / 2;
      P.push(Math.sin(a) * r, S * Math.cos(a) * r);
    }
    l += g; from = to;
  }
  const line = riverWave(riverWave(riverEven(P), RIVER_BEND, 6, h * 2 + 1), RIVER_MEANDER, 4, h * 2 + 2);
  return home.slice(0, -2).concat(line);
}
// The west is where the river goes on winding (the owner's, 2026-12-31: "the west should instead just introduce more of
// the main river. At the U's of the main river in the west, create another branch on each that naturally winds through
// the biome", and nothing smaller leaves them). One arm to each U: it sets out from the river nearest its first point and
// bends and meanders by the river's own rules. An arm is another line of riverPts (from 2 on), so all that asks about the
// river knows it. Its last RIVER_TAIL cells narrow to a spring.
const RIVER_ARMS = [
  [[-57, -18], [-100, -46], [-150, -44], [-200, -14], [-256, 16], [-318, -28], [-384, 0], [-398, 78], [-470, 128], [-548, 104], [-610, 40]],
  [[-262, -212], [-316, -196], [-344, -126], [-412, -98], [-462, -160], [-530, -214], [-560, -306], [-520, -384]],
  [[-157, 70], [-204, 100], [-286, 112], [-344, 168], [-330, 246], [-398, 282]],
  [[-590, 325], [-652, 282], [-694, 206], [-764, 172], [-802, 92], [-880, 62], [-960, 104]],
  [[-712, -334], [-698, -262], [-636, -200], [-658, -112], [-738, -66], [-806, -122], [-900, -126]],
];
const RIVER_TAIL = 60;
function riverArms() {
  return RIVER_ARMS.map((K, k) => {
    let best = 1e9, x = 0, y = 0;
    for (const P of riverPts) for (let i = 0; i < P.length; i += 2) { const d = Math.hypot(P[i] - K[0][0], P[i + 1] - K[0][1]); if (d < best) { best = d; x = P[i]; y = P[i + 1]; } }
    const line = riverEven(lakeLine([[x, y], ...K.slice(1)]).flat());
    return [x, y].concat(riverWave(riverWave(line, RIVER_BEND, 6, k * 2 + 11), RIVER_MEANDER, 4, k * 2 + 12));
  });
}
// how much narrower half the river is at point i of line h
function riverPinch(h, i) { const left = h < 2 ? RIVER_TAIL : (riverPts[h].length - 2 - i) / 2; return left >= RIVER_TAIL ? 0 : (RIVER_W - 0.3) * (1 - left / RIVER_TAIL) ** 1.3; }
const riverKey = (tx, ty) => tx * 100003 + ty;
function riverBuild(R) {
  riverR = R; riverPts = [riverHalf(0, R), riverHalf(1, R)]; if (WATERS) riverPts.push(...riverArms()); riverIdx.clear(); riverTiles.clear();
  riverPts.forEach((P, h) => { for (let i = 0; i < P.length; i += 2) {
    const k = riverKey(Math.floor(P[i] / RIVER_T), Math.floor(P[i + 1] / RIVER_T)); let q = riverIdx.get(k);
    if (!q) riverIdx.set(k, q = []); q.push(h, i);
  } });
}
const riverReach = (x, y) => { const r = Math.hypot(x, y) + 60; if (r > riverR) riverBuild(Math.max(900, r * 1.5)); };
// the nearest point of the river to (x, y) in cells: [distance, its x, its y], or null with none within RIVER_FAR
// (where an arm narrows the distance is that much more, so RIVER_W is always the water's edge)
function riverNear(x, y) {
  riverReach(x, y);
  const tx = Math.floor(x / RIVER_T), ty = Math.floor(y / RIVER_T); let best = RIVER_FAR, bx = 0, by = 0;
  for (let v = ty - 1; v <= ty + 1; v++) for (let u = tx - 1; u <= tx + 1; u++) {
    const q = riverIdx.get(riverKey(u, v)); if (!q) continue;
    for (let n = 0; n < q.length; n += 2) {
      const P = riverPts[q[n]], i = q[n + 1], ax = P[i], ay = P[i + 1], ex = (i + 2 < P.length ? P[i + 2] : ax) - ax, ey = (i + 2 < P.length ? P[i + 3] : ay) - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1))), px = ax + ex * t, py = ay + ey * t, d = Math.hypot(x - px, y - py) + riverPinch(q[n], i);
      if (d < best) { best = d; bx = px; by = py; }
    }
  }
  return best < RIVER_FAR ? [best, bx, by] : null;
}
function riverD(cx, cy) { // (asked for every cell on screen: a square's cells are worked out once)
  riverReach(cx, cy);
  const tx = Math.floor(cx / RIVER_T), ty = Math.floor(cy / RIVER_T), k = riverKey(tx, ty); let t = riverTiles.get(k);
  if (t === undefined) {
    let any = false;
    for (let v = ty - 1; v <= ty + 1 && !any; v++) for (let u = tx - 1; u <= tx + 1; u++) if (riverIdx.has(riverKey(u, v))) { any = true; break; }
    t = null;
    if (any) { t = new Float32Array(RIVER_T * RIVER_T); for (let j = 0; j < RIVER_T; j++) for (let i = 0; i < RIVER_T; i++) { const q = riverNear(tx * RIVER_T + i + 0.5, ty * RIVER_T + j + 0.5); t[j * RIVER_T + i] = q ? q[0] : RIVER_FAR; } }
    riverTiles.set(k, t);
  }
  return t ? t[(cy - ty * RIVER_T) * RIVER_T + cx - tx * RIVER_T] : RIVER_FAR;
}
const RIVER_W = 1.5; // half its width, cells
// which side of the river a cell is on: 1 east of the nearest water, -1 west (by the old line at home and far from any river)
function riverSide(cx, cy) {
  const q = Math.hypot(cx, cy) > RIVER_HOME ? riverNear(cx + 0.5, cy + 0.5) : null;
  return (q ? cx + 0.5 >= q[1] : cx >= Math.round(riverXf(cy))) ? 1 : -1;
}
// A save from before the river snaked: canals that joined the old river out past RIVER_HOME would hang in the air, so
// the old river stays as canal from the home stretch out to the farthest of them, each way (once: `rv` in db3_build)
function riverKeep() {
  const far = [0, 0], old = (cx, cy) => Math.abs(cx - Math.round(riverXf(cy))) <= 1;
  for (const k of canals) {
    const [cx, cy] = k.split(',').map(Number), h = cy < 0 ? 0 : 1;
    if (Math.abs(cy) > far[h] && (old(cx, cy) || old(cx - 1, cy) || old(cx + 1, cy) || old(cx, cy - 1) || old(cx, cy + 1))) far[h] = Math.abs(cy);
  }
  far.forEach((n, h) => { if (n >= RIVER_HOME - 2) for (let v = RIVER_HOME - 2; v <= n + 1; v++) for (let u = -1; u <= 1; u++) {
    const cy = h ? v : -v, cx = Math.round(riverXf(cy)) + u; if (riverD(cx, cy) > RIVER_W) canals.add(cx + ',' + cy);
  } });
}
// the stretches of river in view: [half, first point, last point] each
function riverRuns(c0x, c0y, c1x, c1y) {
  riverReach(Math.max(Math.abs(c0x), Math.abs(c1x)), Math.max(Math.abs(c0y), Math.abs(c1y)));
  const at = riverPts.map(() => []), runs = [];
  for (let ty = Math.floor((c0y - 3) / RIVER_T); ty * RIVER_T <= c1y + 3; ty++) for (let tx = Math.floor((c0x - 3) / RIVER_T); tx * RIVER_T <= c1x + 3; tx++) {
    const q = riverIdx.get(riverKey(tx, ty)); if (q) for (let n = 0; n < q.length; n += 2) at[q[n]].push(q[n + 1]);
  }
  at.forEach((L, h) => { L.sort((a, b) => a - b); for (let i = 0, j; i < L.length; i = j) { for (j = i + 1; j < L.length && L[j] === L[j - 1] + 2;) j++; runs.push([h, L[i], L[j - 1]]); } });
  return runs;
}

const DAM_X = 0.5 * CELL, DAM_Y = 0.5 * CELL;
// Every dam (home or built) works the same way; these take a dam level (default: the home dam's).
const damWidth = (lv = state.lv.dam) => (3 + Math.min(lv, 12) * 0.35) * CELL;
// The logs lie across the lower half of every dam's circle (the owner's layout: the dam below, the family asleep in
// the water above it). Offsets are from the dam's centre, down the screen; the same for every dam, whatever its pd.
const damRows = lv => Math.min(14, 1 + Math.floor(Math.sqrt(lv) * 2));
const damLogY = d => d.r * 0.5;                         // the bottom row of logs
const damLogTop = d => damLogY(d) - damRows(sizeLv(d)) * 7;  // just above the top row
// A dam's circle: its pond and its safe zone are the same ring.
const DAM_R0 = 150;
const damZone = (lv = state.lv.dam) => DAM_R0 * (1 + 0.15 * lv); // +15% of the starting ring a level (it was 10%; the owner's number)
// A dam's size (its circle, cove and logs) goes by sizeLv, not its level. Each Grow of a built dam widens its circle
// by BUILT_GROW 12% of the size it was built at: 173, 193, 214, 235 px (9 to 12.5 m; the owner's, 2026-12-22, with the
// third Grow; it was 20%, 242 px when full, and before that 285 px, "way too big"). The home dam keeps 15% of DAM_R0 a Grow.
const BUILT_GROW = 0.12, BUILT_SIZE = BUILT_GROW * damZone(1) / (damZone(1) - damZone(0)); // the same in levels of size
const sizeLv = d => d.cx === 0 && d.cy === 0 ? d.lv : 1 + (d.lv - 1) * BUILT_SIZE; // the home dam is the one at cell 0,0; a built one starts at lv 1
// Player-built water: canal cells dug off the river, and new dams placed on those canals.
const canals = new Set();          // 'cx,cy'
const outposts = [];               // built dams: { cx, cy, x, y, lv, pd: [dx, dy] pond direction }
// Home areas the player has cleared (see enemy density): per kind, 'kx,ky' -> { g: times cleared, t: secs until it
// is lived in again, at: the place it picked then { cx, cy }, old: a camp's earlier places }. Declared up here because load() fills it. Saved in localStorage `db3_homes`.
const homes = { eagle: new Map(), hawk: new Map(), snake: new Map(), hunter: new Map(), wild: new Map(), rodent: new Map(), herd: new Map() };
let homesDirty = false;
// the running event, the last one's id and the days whose night and day rolls are done (see events). Up here because save() reads them.
let event = null, eventLast = '', eventRolled = { n: -1, d: -1 };
const MATE_RESPAWN = 90;           // seconds before a wild female you picked up is replaced (see wild females)
// THE FORMATION TEST: the address ?formtest opens the real game as a test bench for formations (see `// ----------
// formation test`). Declared up here because load() and save() check it: the test never reads or writes a save.
const FORMTEST = /[?&]formtest\b/.test(location.search);
// ?godview: a free camera over the world at the game's zoom, with no beaver, family, enemies or HUD (the owner's, to
// look over the terrain; see the god's-eye view section). Like the formation test it neither reads nor writes the save.
const GODVIEW = /[?&]godview\b/.test(location.search);
const WALK = !GODVIEW && /[?&]walk\b/.test(location.search); // the walk test: see walkStart
const NOSAVE = FORMTEST || GODVIEW || WALK;
const WX_FORCE = ((/[?&]weather=([nesw]+)/i.exec(location.search) || [])[1] || '').toUpperCase(); // ?weather=nesw: those biomes have their weather every day, for testing
let restKey = '';                   // damKey of the dam you were last in, where free beavers and nesting females are ('' = not known yet; see restDam)
let mateDebt = [];                 // seconds left on each of those waits (declared up here because load() fills it)
// THE GRACE AFTER VENTURING (the owner's, 2026-12-21: leaving the safe zone used to fill it with nuisances at once).
// For GRACE_T seconds of game time after Venture forth (one day and night, 6 minutes) nothing that lives in one place
// spawns where the threat is under 2: no snake dens, hawks, wasp nests (or rodents, biome animals, eagles, should any
// reach threat 1). Night wolves come as usual, and so do events. state.grace is the seconds left, saved as gr.
const GRACE_T = 360;
function graced(cx, cy) { return state.grace > 0 && foeThreat(cx, cy) < 2; }
// Ravens and treasures (see their section): the ravens fed, the treasures marked on the map, the items owned and the one
// equipped. Up here because save() and treeAt() read them; huntCells is null until huntSetup() runs on the last lines.
const BASKET_X = 2; // Giant's basket: a worker's load (up here with what capOf reads)
const hunt = { fed: new Set(), found: [], have: [], item: '', cd: {} };
let huntCells = null;
// Animals you have helped (see animal friends): the monkeys' cages opened
// dug: the same for the giraffes' waterholes; at: where each hole is ([cx, cy]); pal: the kind that travels with you
const friends = { free: new Set(), dug: new Set(), at: [], pal: '', sett: new Set(), rest: [], roost: new Set() }; // sett: the badgers' setts; rest: secs until each beaten badger is back; roost: the chickadees' trees
// MERCS_ON false: the mercenaries are switched off until they are reworked (the owner's, 2026-12-28). Their camps get no place
// (huntSetup), so nothing draws, marks or offers them, and what a save holds (db3_band) is neither read nor written, so it is kept.
const MERCS_ON = false;
// The mercenaries (see their section): those hired, the one with you, their levels, the secs a beaten one still rests, the
// share of its health one had when it left. Up here because crewTop() reads it.
const band = { have: [], on: '', lv: {}, rest: {}, hp: {}, come: false };
const MERC_ROOM = 6; // the places one takes among the beavers that follow you (the owner's; see crewTop)
const MERC_JOBS = ['walrus', 'porcupine', 'raccoon', 'sloth'], isMerc = b => MERC_JOBS.includes(b.job);
const isArch = b => b.job === 'archer' || b.job === 'porcupine'; // fights from range
const blasted = new Set();         // 'cx,cy' cliff cells the demolition crew blew up
const CANAL_COST = 5, DAM_MIN_GAP = 12 * CELL;
// Dam prices (the owner's, 2026-12-22: "more frequent, but house fewer beavers"): the first new dam costs DAM_FIRST 1,000 (the owner's, 2026-12-25; 500 before),
// and each after it costs DAM_ADD 500 more than the last, a jump that grows by DAM_MORE 500 a dam (both the owner's, 2026-12-28; 800 and 200 before): 1,000, 1,500, 2,500,
// 4,000, 6,000, 8,500, 11,500... A built dam can be grown DAM_GROWS (3) times, each for GROW_PART (50%) of what it
// cost to build; it holds 5 (POP_DAM 2 when built, 1 a Grow; the owner's, 2026-12-22; 2 Grows and 4 beavers earlier that day). (Before: 1,000, 1,500, 2,500, 4,000... with 5 Grows, 8 beavers a dam; oldDamCost is only for refunds.)
// The home dam keeps its own 5 Grows, HOME_GROWS.
const DAM_FIRST = 1000, DAM_ADD = 500, DAM_MORE = 500, DAM_GROWS = 3, GROW_PART = 0.5, HOME_GROWS = [50, 100, 150, 250, 400];
const damBuildCost = i => DAM_FIRST + DAM_ADD * i + DAM_MORE * i * (i - 1) / 2; // the i-th dam you build (0-based)
const oldDamCost = i => 1000 + 500 * i * (i + 1) / 2;
const outpostCost = () => damBuildCost(outposts.length);
// Growing up is bought with meat and takes time (the owner's; it cost wood before, and lilies before that):
// GROW_N beavers of one age + GROW_MEAT[age] meat -> one of the next age, GROW_T seconds later. The
// prices are flat: they never rise. Meanwhile the beavers are out of the family, in the lily pond of the dam where
// it was bought, eating a steak on a lily pad with a countdown over them (the `growing` list). Every dam has a lily pond, a cove on
// its bank; its lilies are scenery now (pondSize of them, always in flower).
const GROW_MEAT = [7, 12];        // meat to raise a teen (from a kit), an adult (from a teen); the owner's, 2026-12-29 (10 / 20 for a day; 25 / 50 from 2026-12-20; 10 / 20 before; 25 / 50 at first; 1,500 / 6,000 wood before that)
const GROW_T = [60, 60];           // seconds in the pond, by the age going in: 1 minute for both (the owner's, 2026-12-28; an adult took 2, and 3 for both before that)
const POND_MAX = 3;                // beavers growing up at once in one dam's pond (the owner's, 2026-12-18)
const pondBusy = key => growing.reduce((n, g) => n + (g.key === key), 0); // how many are growing up in that dam's pond
const GROW_TXT = GROW_T.map(t => Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0')); // "1:00" for both
const LILY_WOOD = 300;             // wood an old save gets back for each lily it held
const pondLv = lv => Math.max(1, lv);                 // the home dam at level 0 grows lilies like a level 1 dam
const pondSize = lv => 1;                             // lilies the pond holds: one (the owner's, 2026-12-17; it was 2 + the dam's level)
const lilyR = lv => Math.min(125, 78 + 5 * lv);       // the lily cove's radius, px
// The lily pond is a cove: a smaller circle bulging out of the dam's ring on the bank away from the river (east at
// home), about a third of it inside the ring. It is water and part of the dam's safe zone. Memoised per dam and level.
const coveMemo = new Map();
function coveOf(d) { // d: anything with cx, cy, lv (a dam from allDams(), an outpost, or the home dam's cell)
  const k = (d.cx * 100003 + d.cy) * 512 + d.lv; let c = coveMemo.get(k); // a number key (a dam's level is far below 512), not a string: this runs for every dam on every isWater and treeAt
  if (!c) {
    const side = riverSide(d.cx, d.cy), a = side > 0 ? 0.3 : Math.PI - 0.3, r = lilyR(sizeLv(d)), k2 = damZone(sizeLv(d)) + r * 0.35;
    c = { x: (d.cx + 0.5) * CELL + Math.cos(a) * k2, y: (d.cy + 0.5) * CELL + Math.sin(a) * k2, r, a };
    coveMemo.set(k, c);
  }
  return c;
}
const HOME_CELL = { cx: 0, cy: 0, get lv() { return state.lv.dam; } };
const inCove = (d, x, y, pad = 0) => { const c = coveOf(d); return Math.hypot(x - c.x, y - c.y) < c.r + pad; }; // in dam d's cove, or within pad px of it
const inCoveCell = (cx, cy, d) => inCove(d, (cx + 0.5) * CELL, (cy + 0.5) * CELL);
// no trees on the cove's bank either (30px past the water's edge)
function coveClear(cx, cy) {
  const x = (cx + 0.5) * CELL, y = (cy + 0.5) * CELL;
  if (inCove(HOME_CELL, x, y, 30)) return true;
  for (const o of outposts) if (inCove(o, x, y, 30)) return true;
  return false;
}
// DROPPING OFF (the owner's, 2026-12-21): a beaver stashes what it carries (wood, meat, gems) anywhere along a dam's
// edge, wherever is closest: the ring is shut to the family unless you are in it (see the nap), so it stops just
// outside. (Each dam had one storage area on its south side for a few hours; its picture and then the place itself
// were taken out.) dropSpot is where a hauler at b makes for: the point just outside the nearest dam's ring on its
// own side, moved clear of the lily cove; atStore is true within STORE_PAD px of any ring or cove.
const STORE_PAD = 16;
function dropSpot(b) {
  const d = nearestDam(b.x, b.y), a = Math.atan2(b.y - d.y, b.x - d.x), p = { x: d.x + Math.cos(a) * (d.r + 8), y: d.y + Math.sin(a) * (d.r + 8) };
  outOfDams(p, 8);
  return p;
}
const shutNear = (x, y, pad) => allDams().some(d => Math.hypot(d.x - x, d.y - y) < d.r + pad || inCove(d, x, y, pad)); // within pad px of any dam's ring or cove
function atStore(x, y) { for (const d of allDams()) if (Math.hypot(x - d.x, y - d.y) < d.r + STORE_PAD || inCove(d, x, y, STORE_PAD)) return d; return null; }
const damKey = d => d.cx + ',' + d.cy;
// Players can name their dams (the owner asked). Names live in db3_build.nm by damKey ('0,0' is home); a dam
// with no name shows its old one ("Home" / "Dam 2"). DAM_NAME_MAX keeps labels short on a phone screen.
const damNames = new Map(), DAM_NAME_MAX = 20;
const damDefault = d => d.main ? 'Home' : 'Dam ' + d.n;
const damName = d => damNames.get(damKey(d)) || damDefault(d);
const cleanDamName = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, DAM_NAME_MAX);
function nameDam(d, s) {
  const nm = cleanDamName(s), k = damKey(d);
  if (nm && nm !== damDefault(d)) damNames.set(k, nm); else damNames.delete(k);
  save(); refreshUI();
}
const ponds = new Map();           // dam 'cx,cy' -> { lilies: [{a, f, born}] }: the scenery lilies on its cove
const growing = [];                // beavers growing up: { key: dam 'cx,cy', age: the age going in, carry, t: secs so far }
let damRefund = 0;     // from the save: wood owed for built dams bought at the old prices
let fisheryRefund = 0; // from the save: wood owed for removed things (fisheries; lilies in hand)
// Water is a beaver highway: beavers swim much faster than they waddle. Wolves hate it.
const SWIM = 1.7, WOLF_WADE = 0.7;
// frozen water (blizzard) counts as land; snow drifts slow you on land
const inWaterAt = (x, y) => { const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL); return isWater(cx, cy) && !frozenAt(cx, cy); };
const swim = (x, y) => (inWaterAt(x, y) ? swimX() : stormSlow(x, y)) * coldSlow(x, y);
// a dam's pond fills its whole circle (cells whose centre is inside it)
// a trunk at (x, y) in a dam's water or on its bank: 10px past the pond, 30 past the cove, the same clearance a new dam
// asks for. Such a tree is gone (a dam destroys what it grows over, the owner's, 2026-12-22). By the trunk, not the
// middle of its cell: trunks stand up to 24px off it, so some stood in the pond.
function inDamWater(d, x, y) {
  const far = Math.hypot(x - (d.cx + 0.5) * CELL, y - (d.cy + 0.5) * CELL), r = damZone(sizeLv(d));
  if (far > r + 300) return false; // (past any cove; the cheap test first: this runs for every tree and dam)
  const c = coveOf(d);
  return far < r + 10 || Math.hypot(x - c.x, y - c.y) < c.r + 30;
}
function dammed(x, y) {
  if (inDamWater(HOME_CELL, x, y)) return true;
  for (const o of outposts) if (inDamWater(o, x, y)) return true;
  return false;
}
function inPond(cx, cy, dcx, dcy, lv) {
  return Math.hypot(cx - dcx, cy - dcy) * CELL <= damZone(lv) - 8;
}
function isWater(cx, cy) {
  if (canals.has(cx + ',' + cy)) return true;
  if (riverD(cx, cy) <= RIVER_W) return true;
  if (WATERS && lakeAt(cx, cy) === 1) return true;
  if (state.storm && floodAt(cx, cy)) return true; // the marsh flood swells the river
  if (inPond(cx, cy, 0, 0, state.lv.dam) || inCoveCell(cx, cy, HOME_CELL)) return true;
  for (const o of outposts) if (inPond(cx, cy, o.cx, o.cy, sizeLv(o)) || inCoveCell(cx, cy, o)) return true;
  return false;
}
// which way a built dam faces (`pd`: it turns the logs; the pond itself is the whole ring): out along a canal that
// runs east-west, on the side away from the river; else north, like home
function pondDir(cx, cy) {
  const horiz = canals.has((cx - 1) + ',' + cy) || canals.has((cx + 1) + ',' + cy);
  const vert = canals.has(cx + ',' + (cy - 1)) || canals.has(cx + ',' + (cy + 1));
  if (horiz && !vert) return [riverSide(cx, cy), 0];
  return [0, -1];
}

// ---------- the biomes' own water ----------
// The owner's, 2026-12-31, drawn up in ?godview and then made real (&water=0 there shows the land without it): water that reflects the biome and may span threats. Their second round: "North should
// have no small bodies. Just two large alpine lakes", the east only "big drinks, about 3 of them", smaller; the west's is the river itself
// (see riverArms); the south its sinkholes and more
// "tangles" joining the river's main stretches. Places, sizes and looks are proposals.
// A body of water is made of shapes, blobs (an uneven round) and ribbons (a line with a width). A shape knows how far
// a place is from its edge (sd: cells, below 0 inside) and its outline, grown or shrunk by k cells (path).
const WATERS = !(NOSAVE && /[?&]water=0\b/.test(location.search)); // (?godview&water=0 and ?formtest&water=0 show the land without them)
const LAKE_T = 16, POND_T = 66; // cells a side: the squares answers are kept for; the squares that hold one small pond each
const POND_FROM = 110 / 3;      // cells from the start: none in the home woods
const SINK = [3.6, 5.2];        // a sinkhole across, in cells
const SINK_SOME = 0.4;          // the share of the squares that have one (the owner's, 2026-12-31: "cut down on the number of sink holes"; every square had one)
// how far from the edge trees stay (cells, by the middle of their cell), and how much farther they are thinned out
const LAKE_BARE = { sink: [1.3, 0], ice: [0.8, 0], lead: [0.8, 0], drink: [2.5, 4], tangle: [0.8, 0] };
const wave3 = (s, q) => 0.12 * Math.sin(2 * q + s * 7) + 0.09 * Math.sin(3 * q + s * 31) + 0.05 * Math.sin(5 * q + s * 77);
function lakeBlob(x, y, r, s, sx = 1, sy = 1, rough = 1) {
  const R = q => r * (1 + rough * wave3(s, q)) / Math.hypot(Math.cos(q) / sx, Math.sin(q) / sy);
  return { x, y, r, R, box: [x - r * sx * 1.4, y - r * sy * 1.4, x + r * sx * 1.4, y + r * sy * 1.4],
    sd: (u, v) => { const d = Math.hypot(u - x, v - y); return d - R(Math.atan2(v - y, u - x)); },
    path(p, k) { if (r + k < r * 0.2) return; const n = Math.max(64, Math.round(r * 9)); for (let i = 0; i <= n; i++) { const q = i / n * 6.2832, l = k < 0 ? R(q) * (1 + k / r) : R(q) + k; p[i ? 'lineTo' : 'moveTo']((x + Math.cos(q) * l) * CELL, (y + Math.sin(q) * l) * CELL); } p.closePath(); } };
}
// a smooth line through points, a step every cell or so: [x, y] each
function lakeLine(P) {
  const out = [], at = i => P[Math.max(0, Math.min(P.length - 1, i))];
  for (let i = 0; i < P.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)], n = Math.max(2, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1])));
    for (let j = 0; j < n; j++) { const t = j / n, f = k => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t); out.push([f(0), f(1)]); }
  }
  out.push(P[P.length - 1]); return out;
}
// half(t): half its width at t, 0 to 1 along it
const LAKE_FAR = 14; // cells past its edge that a ribbon's sd still answers for
function lakeRibbon(L, half) {
  const n = L.length, H = L.map((p, i) => half(i / (n - 1))), nm = L.map((p, i) => { const a = L[Math.max(0, i - 1)], b = L[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(a[1] - b[1]) / l, (b[0] - a[0]) / l]; });
  const m = Math.max(...H), X = L.map(p => p[0]), Y = L.map(p => p[1]);
  const chunks = []; for (let i = 0; i < n - 1; i += 16) { const x = X.slice(i, i + 17), y = Y.slice(i, i + 17), k = m + LAKE_FAR; chunks.push([Math.min(...x) - k, Math.min(...y) - k, Math.max(...x) + k, Math.max(...y) + k]); }
  return { L, H, nm, chunks, box: [Math.min(...X) - m, Math.min(...Y) - m, Math.max(...X) + m, Math.max(...Y) + m],
    sd(u, v) {
      let best = 1e9;
      for (let i = 0; i < n - 1; i++) {
        if (i % 16 === 0) { const c = chunks[i / 16]; if (u < c[0] || v < c[1] || u > c[2] || v > c[3]) { i += 15; continue; } } // (a stretch too far off to matter)
        const ax = X[i], ay = Y[i], ex = X[i + 1] - ax, ey = Y[i + 1] - ay, t = Math.max(0, Math.min(1, ((u - ax) * ex + (v - ay) * ey) / (ex * ex + ey * ey || 1)));
        const d = Math.hypot(u - ax - ex * t, v - ay - ey * t) - (H[i] + (H[i + 1] - H[i]) * t); if (d < best) best = d;
      }
      return best;
    },
    path(p, k) { // one side out, a round end, the other side back
      if (m + k < 0.4) return;
      const pt = (i, s) => { const h = Math.max(0, H[i] + k) * s; return [(X[i] + nm[i][0] * h) * CELL, (Y[i] + nm[i][1] * h) * CELL]; };
      p.moveTo(...pt(0, 1)); for (let i = 1; i < n; i++) p.lineTo(...pt(i, 1));
      const cap = (i, from) => { const h = Math.max(0, H[i] + k), a = Math.atan2(nm[i][1], nm[i][0]) + from; for (let j = 1; j < 8; j++) p.lineTo((X[i] + Math.cos(a - j / 8 * Math.PI) * h) * CELL, (Y[i] + Math.sin(a - j / 8 * Math.PI) * h) * CELL); };
      cap(n - 1, 0);
      for (let i = n - 1; i >= 0; i--) p.lineTo(...pt(i, -1));
      cap(0, Math.PI); p.closePath();
    } };
}
function lakeBody(kind, bi, shapes, more) {
  const B = shapes.map(s => s.box), art = new Map();
  const far = LAKE_FAR - 1;
  return { kind, bi, shapes, wet: kind !== 'ice', ...more,
    box: [Math.min(...B.map(b => b[0])), Math.min(...B.map(b => b[1])), Math.max(...B.map(b => b[2])), Math.max(...B.map(b => b[3]))],
    sd(u, v) { let d = 1e9; for (const s of shapes) { const b = s.box; if (u < b[0] - far || v < b[1] - far || u > b[2] + far || v > b[3] + far) continue; d = Math.min(d, s.sd(u, v)); } return d; },
    at(k) { let p = art.get(k); if (!p) { p = shapes.map(s => { const q = new Path2D(); s.path(q, k); return q; }); art.set(k, p); } return p; } }; // (one each: in a single path, shapes that turn opposite ways cut holes in one another)
}
let greatMemo = null;
const lakeNoise = (t, s, n) => vnoise(t * n, s, 340) - 0.5;
// a frozen lake along a line, at most 2 x half cells wide, and its cracks: [how far along, from, to (across it, -1 to 1), seed]
function alpineLake(out, nm, P, half, cracks) {
  const L = lakeLine(P), sd = P.length, lake = lakeRibbon(L, t => half * Math.pow(Math.sin(Math.PI * Math.min(1, 0.04 + t * 0.94)), 0.55) * (1 + 0.5 * lakeNoise(t, sd - 2, 9)) + 1.2 * lakeNoise(t, sd + 3, 40));
  out.push(lakeBody('ice', 'N', [lake], { nm }));
  for (const [t, a, b, s] of cracks) {
    const i = Math.round(t * (L.length - 1)), [x, y] = L[i], [u, v] = lake.nm[i], h = lake.H[i], Q = [];
    for (let j = 0; j <= 5; j++) { const w = a + (b - a) * j / 5, z = (hash(j, s, 341) - 0.5) * 2.5 + (j - 2.5) * (s % 4 - 2) * 1.1; Q.push([x + u * w * h - v * z, y + v * w * h + u * z]); }
    out.push(lakeBody('lead', 'N', [lakeRibbon(lakeLine(Q), q => 1.15 * Math.sqrt(Math.max(0.03, Math.sin(Math.PI * (a < -0.9 ? 0.45 + q * 0.55 : q * 0.55)))))]));
  }
}
// side channels round jungle islands, from the river by the first point to the river by the last (they all run about
// north to south, so a side arm swings out east or west)
function tangle(out, P, s) {
  const ends = [P[0], P[P.length - 1]].map(p => riverNear(p[0], p[1])); if (!ends[0] || !ends[1]) return;
  const main = lakeLine([ends[0].slice(1), ...P.slice(1, -1), ends[1].slice(1)]), N = main.length - 1, r = k => hash(s, k, 344), arms = [lakeRibbon(main, t => 1.6 + 0.8 * lakeNoise(t, 20 + s, N / 8))];
  let side = r(0) < 0.5 ? 1 : -1;
  for (let at = 10 + r(1) * 10, k = 2; at < N - 35; k += 10) {
    const len = Math.min(38 + r(k) * 42, N - 8 - at), off = side * (9 + r(k + 1) * 9), Q = [];
    for (let j = 0; j <= 4; j++) { const i = Math.round(at + len * j / 4); Q.push([main[i][0] + off * Math.sin(Math.PI * j / 4) ** 0.8 + (j % 4 ? (r(k + 2 + j) - 0.5) * 4 : 0), main[i][1]]); }
    arms.push(lakeRibbon(lakeLine(Q), t => 1.3 + 0.6 * lakeNoise(t, 40 + s * 20 + k, 16)));
    at += len * (0.45 + 0.6 * r(k + 8)); side = r(k + 9) < 0.75 ? -side : side;
  }
  out.push(lakeBody('tangle', 'S', arms, { nm: 'Tangle ' + s }));
}
function greatWaters() {
  if (greatMemo) return greatMemo;
  const out = greatMemo = [];
  // N: the Long Ice runs away from home through threats 3 and 4; the Crooked Ice, a little smaller, in 5 and 6 to the
  // east; the Far Ice, the biggest, lies across the way in 6 and 7
  alpineLake(out, 'The Long Ice', [[70, -172], [96, -200], [93, -236], [110, -272], [94, -312]], 13, [[0.2, -0.97, 0.5, 3], [0.36, -0.3, 0.97, 5], [0.55, -0.97, 0.35, 7], [0.7, -0.5, 0.97, 9], [0.86, -0.97, 0.6, 11]]);
  alpineLake(out, 'The Far Ice', [[-222, -428], [-186, -462], [-146, -470], [-104, -500], [-62, -494], [-20, -524]], 16, [[0.13, -0.3, 0.97, 13], [0.28, -0.97, 0.3, 15], [0.44, -0.2, 0.97, 17], [0.58, -0.97, 0.45, 19], [0.74, -0.4, 0.97, 21], [0.88, -0.97, 0.3, 23]]);
  alpineLake(out, 'The Crooked Ice', [[256, -334], [228, -345], [201, -364], [188, -394], [190, -430]], 11.5, [[0.18, -0.97, 0.4, 25], [0.37, -0.3, 0.97, 27], [0.6, -0.97, 0.35, 29], [0.82, -0.4, 0.97, 31]]);
  // E: five Big Drinks spread over the biome, one to a threat from 3 to 7
  out.push(lakeBody('drink', 'E', [lakeBlob(196, -10, 12.5, 0.31, 1.3, 0.95), lakeBlob(210, -3, 7.5, 0.7, 1.1)], { nm: 'Big Drink 1' }));
  out.push(lakeBody('drink', 'E', [lakeBlob(360, 150, 12, 0.83, 1, 1.15), lakeBlob(350, 137, 8, 0.45, 1.15)], { nm: 'Big Drink 2' }));
  out.push(lakeBody('drink', 'E', [lakeBlob(540, -190, 14, 0.12, 1.25, 0.9), lakeBlob(524, -181, 8.5, 0.6, 1.1), lakeBlob(557, -196, 6.5, 0.9)], { nm: 'Big Drink 3' }));
  out.push(lakeBody('drink', 'E', [lakeBlob(290, -128, 11.5, 0.53, 1.1, 1.1), lakeBlob(301, -117, 7.5, 0.21, 1, 1.15)], { nm: 'Big Drink 4' }));
  out.push(lakeBody('drink', 'E', [lakeBlob(468, 34, 12, 0.67, 0.95, 1.25), lakeBlob(478, 48, 8, 0.38, 1.15), lakeBlob(461, 18, 6.5, 0.77)], { nm: 'Big Drink 5' }));
  // S: three tangles between the river's first stretch across the south and its second, three on to its third
  tangle(out, [[-22, 200], [-40, 224], [-14, 256], [-38, 292], [-4, 330], [10, 366]], 1);
  tangle(out, [[78, 208], [106, 246], [94, 292], [134, 336], [144, 388]], 2);
  tangle(out, [[-94, 164], [-120, 206], [-108, 250], [-148, 296], [-174, 350]], 3);
  tangle(out, [[-62, 454], [-92, 510], [-50, 570], [-86, 632], [-36, 692], [-70, 742], [-42, 790]], 4);
  tangle(out, [[178, 374], [228, 432], [194, 492], [248, 560], [206, 632], [238, 700], [204, 760]], 5);
  tangle(out, [[-328, 366], [-298, 430], [-334, 500], [-290, 562], [-326, 634], [-300, 698]], 6);
  return out;
}
// The sinkhole of square (tx, ty), or null: of a dozen places in it, the most open one that is well inside the south
// and clear of the river and the tangles, so it takes a clearing's ground, not the forest's
const pondMemo = new Map();
function pondIn(tx, ty) {
  const key = riverKey(tx, ty); let p = pondMemo.get(key); if (p !== undefined) return p;
  p = null; let best = -1;
  if (hash(tx, ty, 361) < SINK_SOME) for (let i = 0; i < 12; i++) {
    const x = (tx + 0.12 + 0.76 * hash(tx * 13 + i, ty, 345)) * POND_T, y = (ty + 0.12 + 0.76 * hash(tx * 13 + i, ty, 346)) * POND_T, cx = Math.floor(x), cy = Math.floor(y);
    const bi = biomeOf(cx, cy); if (bi !== 'S' || Math.hypot(x, y) < POND_FROM || riverD(cx, cy) < 9 || [[7, 0], [-7, 0], [0, 7], [0, -7]].some(([u, v]) => biomeOf(cx + u, cy + v) !== bi) || greatWaters().some(g => g.sd(x, y) < 14)) continue;
    const v = 0.05 * hash(i, tx, 347) + clearingAt(cx, cy) + (gladeAt(cx, cy) ? 0.5 : 0);
    if (v > best) { best = v; p = [x, y]; }
  }
  if (p) {
    p = lakeBody('sink', 'S', [lakeBlob(p[0], p[1], (SINK[0] + (SINK[1] - SINK[0]) * hash(tx, ty, 349)) / 2, hash(tx, ty, 348), 1, 0.95, 0.45)]);
  }
  pondMemo.set(key, p); return p;
}
// every body of water that may reach into these cells
function lakesIn(x0, y0, x1, y1) {
  const hit = b => b.box[0] < x1 && b.box[2] > x0 && b.box[1] < y1 && b.box[3] > y0, out = greatWaters().filter(hit);
  for (let ty = Math.floor((y0 - 5) / POND_T); ty * POND_T < y1 + 5; ty++) for (let tx = Math.floor((x0 - 5) / POND_T); tx * POND_T < x1 + 5; tx++) { const p = pondIn(tx, ty); if (p && hit(p)) out.push(p); }
  return out;
}
// a square of cells at a time: 1 water, 2 ice, 3 a bank no tree or cliff stands on, 0 none of these
const lakeTiles = new Map();
function lakeAt(cx, cy) {
  if (!WATERS) return 0;
  const tx = Math.floor(cx / LAKE_T), ty = Math.floor(cy / LAKE_T), k = riverKey(tx, ty); let t = lakeTiles.get(k);
  if (t === undefined) {
    const x0 = tx * LAKE_T, y0 = ty * LAKE_T, L = []; // the shapes that reach into the square, each with its body
    for (const b of lakesIn(x0 - 7, y0 - 7, x0 + LAKE_T + 7, y0 + LAKE_T + 7)) for (const q of b.shapes) if ((q.chunks || [q.box]).some(c => c[0] - 7 < x0 + LAKE_T && c[2] + 7 > x0 && c[1] - 7 < y0 + LAKE_T && c[3] + 7 > y0)) L.push([b, q]);
    t = L.length ? new Uint8Array(LAKE_T * LAKE_T) : null;
    if (t) for (let j = 0; j < LAKE_T; j++) for (let i = 0; i < LAKE_T; i++) {
      let v = 0;
      for (const [b, q] of L) {
        const d = q.sd(x0 + i + 0.5, y0 + j + 0.5), [bare, thin] = LAKE_BARE[b.kind];
        if (d <= 0 && b.wet) { v = 1; break; }
        if (d <= 0) v = 2; else if (!v && d < bare + thin * hash(x0 + i, y0 + j, 351)) v = 3;
      }
      t[j * LAKE_T + i] = v;
    }
    if (lakeTiles.size > 20000) lakeTiles.clear();
    lakeTiles.set(k, t);
  }
  return t ? t[(cy - ty * LAKE_T) * LAKE_T + cx - tx * LAKE_T] : 0;
}

// is there a lake's water or ice within R cells? Whatever stands on the ground for good (homes, camps, treasures) asks this
function lakeIn(cx, cy, R = 0) {
  if (WATERS) for (let y = cy - R; y <= cy + R; y++) for (let x = cx - R; x <= cx + R; x++) { const v = lakeAt(x, y); if (v === 1 || v === 2) return true; }
  return false;
}

// ---------- terrain: cliffs (impassable) ----------
// Cliffs get denser the farther you are from the home dam: none within 10 cells of it, full density by 120 cells.
function vnoise(x, y, sd) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi, sd), b = hash(xi + 1, yi, sd), c = hash(xi, yi + 1, sd), d = hash(xi + 1, yi + 1, sd);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const T_NONE = 0, T_CLIFF = 1;
const terrainMemo = new Map(); // cell → 0 open ground, else the cliff block's height level + 1
// ---------- cliffs by direction
// Cliffs differ by direction past CLIFF_FROM cells from the start (inside it the world is as it always was, everywhere).
// The owner's, settled on a design sheet (cliff-preview.html, with its own copy of these rules and of drawCliff):
//   W  the old cliffs: thin ridges that wind and branch, broken into pieces by CLIFF_WEST's gaps (about 8 in 100)
//   N  long ridges (2026-12-21, the owner's: "mid to long lengths, with only a subtle wind", far fewer, and the only land
//      with three heights): one ridge to most squares of CLIFF_NORTH.tile cells, a gently bending band 2 or so cells
//      thick, 9 to 22 cells long, tapering at the ends, its spine rising first; full in number by threat 3 and no more after
//   E  mesas: separate flat-topped plateaus on open plain, each one height, and the odd pile of boulders (9 in 100)
//   S  short rocks, never a wall: no piece longer than 8 cells (5 in 100)
// A block has one of three heights (CLIFF_HP × 1, 2, 3), and higher ones come in slowly with the threat of the
// place (foeThreat, the number on screen and on the rings), each biome's reaching its peak at threat 4 (2026-12-21).
const CLIFF_FROM = 200 / 3;
// north: the square a ridge is centred in, the share of squares with one at threat 2 and from threat 4 on, its length,
// its half-thickness (cells), how far it bends either side and over how much of its length one bend runs
const CLIFF_NORTH = { tile: 16, at2: 0.315, full: 0.52, len: [12, 30], half: [1.0, 1.5], bend: [0.5, 1.4], wave: [0.9, 1.6] };
const CLIFF_WEST = { size: 5, cut: 0.26 };                                     // west: a finer noise that breaks the winding ridges into pieces (2026-12-21, the owner's: more gaps); its scale and the share it opens
const CLIFF_ROCKS = { dR: -0.17, dG: -0.09, tile: 10 };                        // south: looser cut-offs (the rocks keep little of it) and the square a rock lives in
const CLIFF_MESA = { tile: 20, some: 0.85, min: 2.6, max: 5.6, size: Math.sqrt(0.8), pile: 0.5 }; // east: the square a mesa lives in, the share that have one, its half-width, a scale on that (2026-12-21, the owner's: a fifth less area, the same shape), the share of the rest with boulders
const clamp01 = v => Math.max(0, Math.min(1, v));
// how high the blocks stand, by threat (th): the share at the second height or more, and the share at the third
const CLIFF_HIGH = {
  N: th => [Math.min(0.65, 0.65 * (th - 2) / 2), Math.min(0.3, 0.3 * (th - 3))], // the only land with a third height: second or more from threat 2, 65% by 4; third from 3, 30% by 4; no more after (2026-12-21)
  W: th => [Math.min(0.63, 0.63 * (th - 2) / 2), 0],                           // mid height from threat 2, 60% of blocks at its peak at 4 (0.63 here: ridge ends stay low); never the third (the owner's, 2026-12-21: only the north has it)
  E: th => [Math.min(0.4, 0.4 * (th - 2) / 2), 0],                              // a whole mesa is one height: 40% of mesas mid height at the peak, threat 4 (the owner's, 2026-12-21)
  S: th => [Math.min(0.2, 0.2 * (th - 2) / 2), 0],                              // 20% mid height at the peak, threat 4 (the owner's, 2026-12-21)
};
// one uneven shape to a square of T cells, a cell clear of the square's edge, so shapes never join: is this cell in it?
function tileShape(cx, cy, T, seed, rMin, rMax, pow) {
  const tx = Math.floor(cx / T), ty = Math.floor(cy / T);
  const rx = rMin + hash(tx, ty, seed + 2) * (rMax - rMin), ry = rMin + hash(tx, ty, seed + 3) * (rMax - rMin);
  const fx = T - 2 - 2 * rx, fy = T - 2 - 2 * ry; // room to move the middle about
  const ox = cx - tx * T + 0.5 - (1 + rx + hash(tx, ty, seed) * fx), oy = cy - ty * T + 0.5 - (1 + ry + hash(tx, ty, seed + 1) * fy);
  return Math.abs(ox / rx) ** pow + Math.abs(oy / ry) ** pow < 0.65 + hash(cx, cy, seed + 4) * 0.35;
}
// the north's ridges: how far up the heights this cell comes (0 the edge, 1 the spine), or -1 when it isn't in one
function northRidge(cx, cy, th) {
  const C = CLIFF_NORTH, T = C.tile, tx0 = Math.floor(cx / T), ty0 = Math.floor(cy / T);
  const some = C.at2 + (C.full - C.at2) * clamp01((th - 2) / 2); // about 6% of the land at threat 2, full (10%) by threat 4, never more
  const lerp = (r, h) => r[0] + h * (r[1] - r[0]);
  let best = -1;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const tx = tx0 + i, ty = ty0 + j;
    if (hash(tx, ty, 90) >= some) continue;
    const mx = (tx + 0.15 + 0.7 * hash(tx, ty, 91)) * T, my = (ty + 0.15 + 0.7 * hash(tx, ty, 92)) * T;
    const a = hash(tx, ty, 93) * Math.PI, ca = Math.cos(a), sa = Math.sin(a);
    const L = lerp(C.len, hash(tx, ty, 94)), hw = lerp(C.half, hash(tx, ty, 95));
    const amp = lerp(C.bend, hash(tx, ty, 96)), wl = L * lerp(C.wave, hash(tx, ty, 97)), ph = hash(tx, ty, 98) * 6.283;
    const ox = cx + 0.5 - mx, oy = cy + 0.5 - my, u = ox * ca + oy * sa;
    if (Math.abs(u) > L / 2) continue;
    const v = -ox * sa + oy * ca - amp * Math.sin(6.283 * u / wl + ph); // a gentle bend, never a wiggle
    const end = clamp01((L / 2 - Math.abs(u)) / 3); // the last 3 cells taper to a point
    const half = hw * (0.45 + 0.55 * Math.sqrt(end)) + (hash(cx, cy, 99) - 0.5) * 0.3; // a ragged edge
    if (Math.abs(v) >= half) continue;
    best = Math.max(best, (1 - Math.abs(v) / half) * (0.5 + 0.5 * end));
  }
  return best;
}
// the world's own cliffs, before water and blasting: -1 open ground, else the block's height level 0, 1 or 2
function rawCliff(cx, cy) { const v = cliffRule(cx, cy); return v >= 0 && WATERS && waterCrumb(cx, cy) ? -1 : v; }
// the river's arms cut the west's ridges up: a scrap of one or two blocks left near the water goes
function waterCrumb(cx, cy) {
  if (Math.hypot(cx, cy) < CLIFF_FROM || biome(cx, cy).dir.W < 0.5) return false;
  const next = (x, y) => NEAR8.filter(([u, v]) => cliffRule(x + u, y + v) >= 0), a = next(cx, cy);
  if (a.length > 1 || (a.length && next(cx + a[0][0], cy + a[0][1]).length > 1)) return false;
  return riverD(cx, cy) < 6;
}
function cliffRule(cx, cy) {
  const d = Math.hypot(cx, cy);
  if (d < 10) return -1;
  if (riverD(cx, cy) < 3.5) return -1; // keep river banks clear
  if (WATERS && lakeAt(cx, cy)) return -1; // and the lakes' and ponds'
  const far = d > CLIFF_FROM, w = far ? biome(cx, cy).dir : null;
  let m; // how far up the heights this block comes: 0 the last to rise, 1 the first
  if (far && w.E > 0.5) { // mesas
    const T = CLIFF_MESA.tile, tx = Math.floor(cx / T), ty = Math.floor(cy / T), roll = hash(tx, ty, 60);
    if (roll < CLIFF_MESA.some) { if (!tileShape(cx, cy, T, 61, CLIFF_MESA.min * CLIFF_MESA.size, CLIFF_MESA.max * CLIFF_MESA.size, 3)) return -1; m = hash(tx, ty, 43); }
    else { if (roll > CLIFF_MESA.some + (1 - CLIFF_MESA.some) * CLIFF_MESA.pile || !tileShape(cx, cy, T, 66, 1, 1.9, 2)) return -1; m = 0; }
  } else {
    // thin winding ridges of noise, broken up by a second noise so there are always ways around
    if (far && w.N > 0.5) { m = northRidge(cx, cy, foeThreat(cx, cy)); if (m < 0) return -1; }
    else {
    const k = Math.min(1, (d - 10) / 110), rocks = far && w.S > 0.5;
    const R = 0.98 - 0.075 * k + (rocks ? CLIFF_ROCKS.dR : 0), G = 0.55 - 0.17 * k + (rocks ? CLIFF_ROCKS.dG : 0);
    const n = vnoise(cx / 11, cy / 11, 40), ridge = 1 - Math.abs(2 * n - 1), gap = vnoise(cx / 6, cy / 6, 41);
    m = -1;
    const west = far && w.W > 0.5 && !rocks;
    if (ridge > R && gap > G && (!rocks || tileShape(cx, cy, CLIFF_ROCKS.tile, 46, 1.3, 3.5, 2)) && (!west || vnoise(cx / CLIFF_WEST.size, cy / CLIFF_WEST.size, 49) > CLIFF_WEST.cut)) m = (ridge - R) / (1 - R) * Math.min(1, (gap - G) / 0.05);
    if (m < 0) return -1;
    }
  }
  const th = foeThreat(cx, cy);
  if (th < 2) return 0; // threat 1 (inside the 200 m ring, CLIFF_FROM): every block is low
  let s2 = 0, s3 = 0;
  for (const b in CLIFF_HIGH) { const [a, c] = CLIFF_HIGH[b](th); s2 += w[b] * clamp01(a); s3 += w[b] * clamp01(c); }
  return m > 1 - s3 ? 2 : m > 1 - s2 ? 1 : 0;
}
const rawTerrain = (cx, cy) => rawCliff(cx, cy) < 0 ? T_NONE : T_CLIFF;
function terrain(cx, cy) {
  const key = cx * 100003 + cy;
  let t = terrainMemo.get(key);
  if (t === undefined) {
    if (terrainMemo.size > 60000) terrainMemo.clear();
    t = rawCliff(cx, cy) + 1; terrainMemo.set(key, t);
  }
  if (t && (isWater(cx, cy) || blasted.has(cx + ',' + cy))) return T_NONE;
  return t ? T_CLIFF : T_NONE;
}
const isCliff = (cx, cy) => terrain(cx, cy) === T_CLIFF;
// a standing cliff block's height level (0, 1, 2), or -1 where there is none
const cliffLv = (cx, cy) => isCliff(cx, cy) ? terrainMemo.get(cx * 100003 + cy) - 1 : -1;
// push a circle (x, y, rad) out of any cliff cells it overlaps
function cliffPush(e, rad) {
  const cx0 = Math.floor((e.x - rad) / CELL), cx1 = Math.floor((e.x + rad) / CELL);
  const cy0 = Math.floor((e.y - rad) / CELL), cy1 = Math.floor((e.y + rad) / CELL);
  for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
    if (!isCliff(cx, cy)) continue;
    const L = cx * CELL, T = cy * CELL, R = L + CELL, B = T + CELL;
    const px = Math.max(L, Math.min(e.x, R)), py = Math.max(T, Math.min(e.y, B));
    let dx = e.x - px, dy = e.y - py, d = Math.hypot(dx, dy);
    if (d >= rad) continue;
    if (d < 0.001) { // center inside the block: shove out the nearest side
      const opts = [[e.x - L, -1, 0], [R - e.x, 1, 0], [e.y - T, 0, -1], [B - e.y, 0, 1]].sort((a, b) => a[0] - b[0])[0];
      e.x += opts[1] * (opts[0] + rad); e.y += opts[2] * (opts[0] + rad);
    } else { e.x = px + dx / d * rad; e.y = py + dy / d * rad; }
  }
}

// ---------- water routes ----------
// Hauling workers swim when that's quicker (the owner asked for them to follow canals), both ways: home with a load
// and back to the crew after stashing it. waterDist() is a map of every water cell joined to a dam (ponds, canals,
// the river) -> px of swimming to the nearest dam, flooded out from all dams at once over 8 neighbours (a diagonal
// step only where both side cells are water, as a beaver swims), so following it downhill leads to the dam that is
// nearest by water. The dams are shut, so it starts from the water at each dam's edge (0 px) and never runs through a
// pond or cove. It is rebuilt only when a canal is dug or a dam is built or grown. WATER_MAX stops the river
// flooding for ever. (It used to count side steps only, so a canal dug at an angle, a staircase of cells, looked up to
// 40% longer than it is: at 30 degrees swimming looked barely quicker than walking, and workers walked beside it.)
// A worker looks at every such cell within CANAL_SEEK cells of itself and compares walking to the nearest point of
// it and swimming the rest (water is SWIM times faster) with walking straight; it takes the water only when quicker.
const CANAL_SEEK = 14, WATER_MAX = 160, WATER_IN = 10; // WATER_IN: px into the cell it walks to, so it is in the water
const NEAR4 = [[1, 0], [-1, 0], [0, 1], [0, -1]], NEAR8 = [...NEAR4, [1, 1], [1, -1], [-1, 1], [-1, -1]]; // a cell's neighbours: sides, then corners
const DIAG = CELL * Math.SQRT2;
// a small binary heap of [cost, ...] for the water searches
function heapPush(h, e) { h.push(e); let i = h.length - 1; while (i) { const p = (i - 1) >> 1; if (h[p][0] <= e[0]) break; h[i] = h[p]; i = p; } h[i] = e; }
function heapPop(h) {
  const top = h[0], e = h.pop();
  if (h.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= h.length) break; if (c + 1 < h.length && h[c + 1][0] < h[c][0]) c++; if (h[c][0] >= e[0]) break; h[i] = h[c]; i = c; } h[i] = e; }
  return top;
}
// the water cells next to (cx, cy) a beaver can swim to, and the px of each step
function swimSteps(cx, cy, has, f) {
  for (const [dx, dy] of NEAR8) {
    const x = cx + dx, y = cy + dy;
    if (!has(x, y)) continue;
    if (dx && dy && (!has(cx + dx, cy) || !has(cx, cy + dy))) continue; // no cutting a corner of dry land
    f(x, y, dx && dy ? DIAG : CELL);
  }
}
let waterMap = new Map(), waterKey = '', openWater = new Set(); // openWater: the same cells less the dams' ponds and coves, which are shut to the family
let waterOrg = new Map(), waterDams = '', waterDug = 0; // each cell's dam; the dams and the number of canal cells the map was made for
function waterDist() {
  const dams = allDams(), dk = dams.map(d => d.cx + ',' + d.cy + ',' + d.lv).join(';'), key = canals.size + '|' + dk;
  if (key === waterKey) return waterMap;
  waterKey = key;
  const h = [], shut = (x, y) => shutNear((x + 0.5) * CELL, (y + 0.5) * CELL, 10), open = k => { const [x, y] = k.split(',').map(Number); if (!shut(x, y)) openWater.add(k); };
  // Only canals dug since (they are only ever added to): the map grows from the water round them. Making it afresh
  // takes 70 ms where there are lakes, and digging would do so at every step.
  const more = dk === waterDams && canals.size > waterDug;
  if (more) {
    let n = 0;
    for (const k of canals) {
      if (n++ < waterDug) continue;
      const [cx, cy] = k.split(',').map(Number);
      for (const [u, v] of NEAR8) { const w = waterMap.get((cx + u) + ',' + (cy + v)); if (w !== undefined) heapPush(h, [w, cx + u, cy + v]); }
    }
  } else {
    waterMap = new Map(); openWater = new Set(); waterOrg = new Map();
    for (const d of dams) { // every pond and cove cell of each dam is home
      const c = coveOf(d), R = Math.ceil((d.r + c.r * 2 + 80) / CELL);
      for (let y = d.cy - R; y <= d.cy + R; y++) for (let x = d.cx - R; x <= d.cx + R; x++) {
        const px = (x + 0.5) * CELL, py = (y + 0.5) * CELL, k = x + ',' + y;
        if (waterMap.has(k) || !isWater(x, y) || !(Math.hypot(px - d.x, py - d.y) < d.r + 10 || inCove(d, px, py, 10))) continue;
        waterMap.set(k, 0); waterOrg.set(k, d); heapPush(h, [0, x, y]);
      }
    }
  }
  waterDams = dk; waterDug = canals.size;
  const wet = (x, y) => isWater(x, y); // (a water cell is never a cliff: see terrain)
  while (h.length) {
    const [c, cx, cy] = heapPop(h), k0 = cx + ',' + cy;
    if (c > waterMap.get(k0)) continue;
    const o = waterOrg.get(k0);
    swimSteps(cx, cy, wet, (x, y, w) => {
      if (Math.abs(x - o.cx) > WATER_MAX || Math.abs(y - o.cy) > WATER_MAX) return;
      const k = x + ',' + y, n = c + w, was = waterMap.get(k);
      if (was !== undefined && was <= n) return;
      if (more && was === undefined) open(k);
      waterMap.set(k, n); waterOrg.set(k, o); heapPush(h, [n, x, y]);
    });
  }
  if (!more) for (const k of waterMap.keys()) open(k);
  return waterMap;
}
// the nearest point of cell (cx, cy) to (x, y), WATER_IN px inside it
function cellNear(cx, cy, x, y) {
  const x0 = cx * CELL + WATER_IN, x1 = (cx + 1) * CELL - WATER_IN, y0 = cy * CELL + WATER_IN, y1 = (cy + 1) * CELL - WATER_IN;
  return [Math.max(x0, Math.min(x1, x)), Math.max(y0, Math.min(y1, y))];
}
// the water cell this worker should make for ([cx, cy]), or null when walking straight to the nearest dam is as quick
function haulRoute(b) {
  const m = waterDist(), hd = dropSpot(b), cx = Math.floor(b.x / CELL), cy = Math.floor(b.y / CELL);
  let best = Math.hypot(hd.x - b.x, hd.y - b.y) - 30, cell = null; // 30px in hand, so it doesn't flip between the two
  for (let dy = -CANAL_SEEK; dy <= CANAL_SEEK; dy++) for (let dx = -CANAL_SEEK; dx <= CANAL_SEEK; dx++) {
    const wd = m.get((cx + dx) + ',' + (cy + dy));
    if (wd === undefined) continue;
    const [x, y] = cellNear(cx + dx, cy + dy, b.x, b.y);
    if (!inZone(x, y)) continue; // (no water beyond the safe zone's edge while it stands)
    const c = Math.hypot(x - b.x, y - b.y) + wd / swimX();
    if (c < best) { best = c; cell = [cx + dx, cy + dy]; }
  }
  return cell;
}
// FOLLOWING A WATER ROUTE, both ways (2026-12-22; beavers used to turn round and back every few frames in a canal). A
// route is a list of points, one a cell, planned once, and a beaver only ever moves FORWARD along it (w.i, the point it
// has reached; -1: still on land, making for the first). It aims for the farthest of the next few points it can swim
// to in a straight line, so it cuts across a canal's staircase of cells. (It used to look its own cell up in the route
// every frame: cutting a corner took it into a cell that wasn't on it, which read as lost and sent it back to the
// START of the route, a step back put it on the route again, and so on. On the way home each cell had its own way
// down, and two cells either side of an islet could each point at the other.)
// Returns false at the end of the route, or when it has got nowhere for WAY_STUCK s (w.stuck).
const WAY_AHEAD = 5, WAY_STUCK = 1;
const newWay = cells => ({ i: -1, p: cells.map(([x, y]) => [(x + 0.5) * CELL, (y + 0.5) * CELL]), first: cells[0], t: 0, x: 0, y: 0 });
function swimClear(x0, y0, x1, y1) {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 14);
  for (let s = 1; s < n; s++) if (!openWater.has(Math.floor((x0 + (x1 - x0) * s / n) / CELL) + ',' + Math.floor((y0 + (y1 - y0) * s / n) / CELL))) return false;
  return clearLine(x0, y0, x1, y1, BODY) && rimClear(x0, y0, x1, y1);
}
function followWay(b, w, sp, dt) {
  const p = w.p, last = p.length - 1;
  if (w.i < 0 && Math.floor(b.x / CELL) === w.first[0] && Math.floor(b.y / CELL) === w.first[1]) w.i = 0;
  while (w.i >= 0 && w.i < last && Math.hypot(p[w.i + 1][0] - b.x, p[w.i + 1][1] - b.y) < 8) w.i++;
  if (w.i >= last) return false;
  if ((w.t += dt) >= WAY_STUCK) {
    if (Math.hypot(b.x - w.x, b.y - w.y) < 12) { w.stuck = true; return false; }
    w.t = 0; w.x = b.x; w.y = b.y;
  }
  let tx, ty;
  if (w.i < 0) [tx, ty] = cellNear(w.first[0], w.first[1], b.x, b.y); // on land: make for the water
  else {
    damRim(); // (rimClear reads its circles)
    for (let j = Math.min(last, w.i + WAY_AHEAD); j > w.i + 1; j--) if (swimClear(b.x, b.y, p[j][0], p[j][1])) { w.i = j - 1; break; }
    [tx, ty] = p[w.i + 1];
  }
  kitWalk(b, tx, ty, sp, dt, 0);
  return true;
}
// the way home from water cell (cx, cy): downhill to the edge of the dam nearest by water
function homeWay(cx, cy) {
  const m = waterDist(), path = [[cx, cy]];
  for (let v = m.get(cx + ',' + cy); v > 0;) {
    let bv = v, bs = Infinity, bn = null;
    swimSteps(cx, cy, (x, y) => m.has(x + ',' + y), (x, y, w) => { const u = m.get(x + ',' + y); if (u < v && u + w < bs) { bs = u + w; bv = u; bn = [x, y]; } });
    if (!bn) break;
    path.push(bn); [cx, cy] = bn; v = bv;
  }
  return newWay(path);
}
// one frame of carrying a load home: by water when haulRoute says so, else straight to the nearest dam. Once on a way
// it keeps to it, until the water or the dams change; while it walks it looks again every 1.2s. A way that got it
// stuck is given up for good: it walks (b.dry, cleared when the load is stashed).
function haulHome(b, sp, dt) {
  waterDist();
  if (b.way && b.wayKey !== waterKey) b.way = null;
  if (!b.way && !b.dry && (b.routeT = (b.routeT || 0) - dt) <= 0) {
    const c = haulRoute(b);
    b.way = c && homeWay(c[0], c[1]); b.wayKey = waterKey; b.routeT = 1.2;
  }
  if (b.way) {
    if (followWay(b, b.way, sp, dt)) return;
    if (b.way.stuck) b.dry = true;
    b.way = null; b.routeT = 1.2;
  }
  const hd = dropSpot(b); // (the nearest point of the dam's edge: the ring is shut)
  return kitWalk(b, hd.x, hd.y, sp, dt, 0);
}
// The run back to the crew after stashing a load (b.back): the same choice the other way. A search over the water
// from every water cell near the worker (each starting at the walk to it) to the cells near where it is going, each
// finishing with the walk out to it; it swims when that beats walking straight. Planned again only when its goal (its
// fan spot or its tree) has moved BACK_MOVED px from where it was; while it walks it looks again every 1.2s. Returns false when it should just walk.
const BACK_MOVED = 170, BACK_MAX = 6000; // water cells looked at, at most
function backRoute(b, gx, gy) {
  waterDist(); // (brings openWater up to date. It must be openWater: a path through a pond held the beaver at the dam's edge for good, pushed out every frame)
  const m = openWater, bx = Math.floor(b.x / CELL), by = Math.floor(b.y / CELL), gcx = Math.floor(gx / CELL), gcy = Math.floor(gy / CELL);
  const x0 = Math.min(bx, gcx) - CANAL_SEEK, x1 = Math.max(bx, gcx) + CANAL_SEEK, y0 = Math.min(by, gcy) - CANAL_SEEK, y1 = Math.max(by, gcy) + CANAL_SEEK;
  const has = (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && m.has(x + ',' + y);
  const cost = new Map(), from = new Map(), h = [];
  for (let dy = -CANAL_SEEK; dy <= CANAL_SEEK; dy++) for (let dx = -CANAL_SEEK; dx <= CANAL_SEEK; dx++) {
    const x = bx + dx, y = by + dy;
    if (!has(x, y)) continue;
    const [px, py] = cellNear(x, y, b.x, b.y);
    if (!inZone(px, py)) continue;
    const c = Math.hypot(px - b.x, py - b.y), k = x + ',' + y;
    cost.set(k, c); heapPush(h, [c, x, y]);
  }
  let best = Math.hypot(gx - b.x, gy - b.y) - 30, end = null, n = 0; // 30px in hand, as on the way home
  while (h.length && n < BACK_MAX) {
    const [c, cx, cy] = heapPop(h), k0 = cx + ',' + cy;
    if (c > cost.get(k0)) continue;
    if (c >= best) break; // nothing cheaper is left
    n++;
    if (Math.abs(cx - gcx) <= CANAL_SEEK && Math.abs(cy - gcy) <= CANAL_SEEK) {
      const [px, py] = cellNear(cx, cy, gx, gy), t = c + Math.hypot(gx - px, gy - py);
      if (t < best) { best = t; end = k0; }
    }
    swimSteps(cx, cy, has, (x, y, w) => {
      const k = x + ',' + y, nc = c + w / swimX(), was = cost.get(k);
      if (was !== undefined && was <= nc) return;
      cost.set(k, nc); from.set(k, k0); heapPush(h, [nc, x, y]);
    });
  }
  if (!end) return null;
  const path = [];
  for (let k = end; k; k = from.get(k)) { const [x, y] = k.split(',').map(Number); path.push([x, y]); }
  return path.reverse();
}
function backByWater(b, gx, gy, sp, dt) {
  waterDist();
  b.bT = (b.bT || 0) - dt;
  const w = b.bWay;
  if (w && w.key !== waterKey) b.bWay = null;
  if (b.bT <= 0 && !b.dry && (!b.bWay || Math.hypot(gx - w.gx, gy - w.gy) > BACK_MOVED)) {
    const p = backRoute(b, gx, gy);
    b.bWay = p && Object.assign(newWay(p), { gx, gy, key: waterKey }); b.bT = 1.2;
    if (p) { const [x, y] = p[p.length - 1]; b.bWay.p[p.length - 1] = cellNear(x, y, gx, gy); } // it leaves the water where it is nearest its goal
  }
  if (!b.bWay) return false;
  if (followWay(b, b.bWay, sp, dt)) return true;
  if (b.bWay.stuck) b.dry = true;
  b.bWay = null; b.bT = 1.2; // out of the water: walk to the crew
  return false;
}

// ---------- floating wood ----------
// THE OWNER'S (2027-01-01): "logs floating down canals". A logger with a full load takes it to water that leads to a
// dam when that is nearer than a dam, drops it in and goes straight back to work; the wood floats to the dam nearest
// by water. Every water counts (canals, the river and its arms, the tangles, a lake a canal joins), as long as it is
// joined to a dam.
// WOOD IS NEVER LOST: a load in the water is a record of how much (n) and when it arrives (t, secs left), paid on time
// whatever its picture does, and saved (db3_float). Nothing may make the payment wait for the picture.
// floatMap is its own map of the water, px to swim to the nearest dam from each cell, as waterDist is but not stopped
// at WATER_MAX: it goes FLOAT_OUT cells past you and your farthest dam, grows a little each frame (FLOAT_MS) and is
// never made afresh, since water is only ever added (canals, dams, Grows) and so a way home only gets shorter.
const FLOAT_SP = 300 * SWIM, FLOAT_MAX = 60; // px/s: a hauling kit's pace in water; secs a load takes at most
const FLOAT_SEEK = 60, FLOAT_OUT = 200, FLOAT_MS = 2, FLOAT_UP = 3; // cells a logger looks for water in; (see above); ms a frame; secs to get up to speed, so you see them drift off
const flTiles = new Map(), flHeap = []; // 64 x 64 cells a tile -> px to the nearest dam; the search's open cells
let flEdge = [], flDams = '', flDug = 0, flR = 0; // cells stopped at the map's edge; the dams, canal cells and radius it was last given
const flKey = (cx, cy) => ((cx >> 6) + 5000) * 10000 + (cy >> 6) + 5000;
function floatD(cx, cy) { const t = flTiles.get(flKey(cx, cy)); return t ? t[((cy & 63) << 6) + (cx & 63)] : Infinity; } // Infinity: no way to a dam known
function floatPut(c, cx, cy) {
  const k = flKey(cx, cy); let t = flTiles.get(k);
  if (!t) flTiles.set(k, t = new Float64Array(4096).fill(Infinity));
  t[((cy & 63) << 6) + (cx & 63)] = c; heapPush(flHeap, [c, cx, cy]);
}
function floatMap(ms) {
  const dams = allDams(), dk = dams.map(d => d.cx + ',' + d.cy + ',' + d.lv).join(';');
  if (canals.size < flDug) { flTiles.clear(); flHeap.length = 0; flEdge = []; flDams = ''; flDug = flR = 0; } // (only a test takes canals away)
  let far = Math.hypot(player.x, player.y) / CELL;
  for (const d of dams) far = Math.max(far, Math.hypot(d.cx, d.cy));
  const R = Math.ceil((far + FLOAT_OUT) / 100) * 100;
  if (R > flR) { flR = R; for (const e of flEdge) heapPush(flHeap, [floatD(e[0], e[1]), e[0], e[1]]); flEdge = []; }
  if (dk !== flDams) { // the water of each dam's pond and cove is home
    flDams = dk;
    for (const d of dams) {
      const c = coveOf(d), r = Math.ceil((d.r + c.r * 2 + 80) / CELL);
      for (let y = d.cy - r; y <= d.cy + r; y++) for (let x = d.cx - r; x <= d.cx + r; x++) {
        const px = (x + 0.5) * CELL, py = (y + 0.5) * CELL;
        if (floatD(x, y) > 0 && isWater(x, y) && (Math.hypot(px - d.x, py - d.y) < d.r + 10 || inCove(d, px, py, 10))) floatPut(0, x, y);
      }
    }
  }
  if (canals.size > flDug) { // canals dug since: on from the water round them
    let n = 0;
    for (const k of canals) {
      if (n++ < flDug) continue;
      const [cx, cy] = k.split(',').map(Number);
      for (const [u, v] of NEAR8) { const c = floatD(cx + u, cy + v); if (c < Infinity) heapPush(flHeap, [c, cx + u, cy + v]); }
    }
    flDug = canals.size;
  }
  const end = performance.now() + ms;
  for (let n = 1; flHeap.length && (n % 32 || performance.now() < end); n++) {
    const [c, cx, cy] = heapPop(flHeap);
    if (c > floatD(cx, cy)) continue;
    if (cx * cx + cy * cy > flR * flR) { flEdge.push([cx, cy]); continue; }
    swimSteps(cx, cy, isWater, (x, y, w) => { if (c + w < floatD(x, y)) floatPut(c + w, x, y); });
  }
}
// the next cell on the way to a dam, or null at its edge
function floatNext(cx, cy) {
  const c = floatD(cx, cy); let bs = Infinity, to = null;
  if (c > 0 && c < Infinity) swimSteps(cx, cy, (x, y) => floatD(x, y) < Infinity, (x, y, w) => { const v = floatD(x, y); if (v < c && v + w < bs) { bs = v + w; to = [x, y]; } });
  return to;
}
// where a logger at b can drop its load: the nearest water with a way to a dam, if it is nearer than a dam
function floatSpot(b) {
  const hd = dropSpot(b), cx = Math.floor(b.x / CELL), cy = Math.floor(b.y / CELL);
  let best = Math.min(Math.hypot(hd.x - b.x, hd.y - b.y) - 30, FLOAT_SEEK * CELL), spot = null;
  const look = (x, y) => {
    const v = floatD(x, y); if (!(v > 0 && v < Infinity)) return;
    const [px, py] = cellNear(x, y, b.x, b.y), d = Math.hypot(px - b.x, py - b.y);
    if (d < best && inZone(px, py) && canStand(px, py) && !shutNear(px, py, 10)) { best = d; spot = { x: px, y: py, d }; }
  };
  look(cx, cy);
  for (let r = 1; (r - 1) * CELL < best; r++) { // ring by ring, nearest first
    for (let i = -r; i <= r; i++) { look(cx + i, cy - r); look(cx + i, cy + r); }
    for (let i = 1 - r; i < r; i++) { look(cx - r, cy + i); look(cx + r, cy + i); }
  }
  return spot;
}
const floats = []; // { n: wood, t: secs until it is paid, k: logs drawn, x, y: its picture, at: the cell it is making for, s: px/s, gone: secs since it was paid }
// One frame of a hauling logger with wood. In water that leads to a dam it drops the wood there; else it makes for
// some. False when it should carry on to the dam: no such water near, no way to it, or full of meat (that goes by
// hand, as gems do). Its load is its own until the moment it is in `floats`.
function haulToFloat(b, sp, dt) {
  const v = floatD(Math.floor(b.x / CELL), Math.floor(b.y / CELL)), fullMeat = (b.meat || 0) >= meatCap(b);
  if (v > 0 && v < Infinity) {
    floats.push({ n: b.carry, t: Math.min(FLOAT_MAX, v / FLOAT_SP + FLOAT_UP / 2), k: Math.max(1, Math.min(4, b.logs || 1)), x: b.x, y: b.y, a: b.a, at: null, s: 0, gone: 0 });
    b.carry = 0; b.fl = null;
    if (!fullMeat) { b.hauling = false; b.back = true; b.bT = 0; b.bWay = b.way = null; b.dry = false; }
    for (let i = 0; i < 6; i++) chip(b.x + (Math.random() - .5) * 20, b.y - 4, i % 2 ? '#bfe6ff' : '#8b5a2b');
    return true;
  }
  if (fullMeat || b.noFl) return false;
  if (!b.fl) {
    if ((b.flT = (b.flT || 0) - dt) > 0) return false;
    b.flT = 1.2; b.fl = floatSpot(b);
    if (!b.fl) return false;
    b.flLeft = b.fl.d / sp * 3 + 4; // secs it may take to get there, cliffs and all
  }
  if ((b.flLeft -= dt) > 0 && kitWalk(b, b.fl.x, b.fl.y, sp, dt, 0)) return true;
  b.fl = null; b.noFl = true; // can't get there: this load goes by land
  return false;
}
function updateFloats(dt) {
  floatMap(FLOAT_MS);
  for (let i = floats.length - 1; i >= 0; i--) {
    const f = floats[i];
    if (f.gone) { if ((f.gone += dt) > 0.6) { floats.splice(i, 1); continue; } }
    else if ((f.t -= dt) <= 0) {
      state.wood += f.n; state.total += f.n; f.gone = 0.001;
      if (onScreen(f.x, f.y, 0)) floatText(f.x, f.y - 24, '+' + fmt(Math.max(1, f.n)) + ' 🪵', '#7fffa0', 15);
    }
    // its picture: along the middle of the cells, a little behind itself, which rounds the corners
    f.s = Math.min(FLOAT_SP, f.s + FLOAT_SP / FLOAT_UP * dt);
    if (!f.at) { f.lx = f.x; f.ly = f.y; const c = [Math.floor(f.x / CELL), Math.floor(f.y / CELL)]; f.at = floatNext(...c); }
    for (let go = f.s * dt; go > 0 && f.at;) {
      const tx = (f.at[0] + 0.5) * CELL, ty = (f.at[1] + 0.5) * CELL, d = Math.hypot(tx - f.lx, ty - f.ly);
      if (d > go) { f.lx += (tx - f.lx) / d * go; f.ly += (ty - f.ly) / d * go; break; }
      go -= d; f.lx = tx; f.ly = ty;
      const to = floatNext(...f.at); if (!to) break;
      f.at = to;
    }
    const e = 1 - Math.exp(-dt / 0.15), dx = (f.lx - f.x) * e, dy = (f.ly - f.y) * e;
    f.x += dx; f.y += dy;
    if (Math.hypot(dx, dy) > 0.3) f.a += angTo(f.a, Math.atan2(dy, dx)) * Math.min(1, 8 * dt);
  }
}
function drawFloats() { // on the water, under everything that stands
  for (const f of floats) {
    if (!onScreen(f.x, f.y, 40)) continue;
    ctx.save(); ctx.globalAlpha = 1 - Math.min(1, f.gone / 0.6);
    ctx.translate(f.x, f.y + Math.sin(now * 4 + f.n) * 1.5); ctx.rotate(f.a); ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2; // its wake
    for (const q of [-1, 1]) { ctx.beginPath(); ctx.moveTo(-16, q * (f.k * 3.5 + 1)); ctx.lineTo(-34, q * (f.k * 3.5 + 7)); ctx.stroke(); }
    for (let i = 0; i < f.k; i++) {
      const y = (i - (f.k - 1) / 2) * 7.5, x = i % 2 ? 2.5 : -2;
      ctx.strokeStyle = '#4a2d16'; ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(x - 14, y); ctx.lineTo(x + 14, y); ctx.stroke();
      ctx.strokeStyle = i % 2 ? '#8b5a2b' : '#9a6733'; ctx.lineWidth = 6.5; ctx.beginPath(); ctx.moveTo(x - 14, y); ctx.lineTo(x + 14, y); ctx.stroke();
      ctx.fillStyle = '#e1b77e'; ctx.beginPath(); ctx.arc(x + 14.5, y, 2.6, 0, 7); ctx.fill();
    }
    ctx.restore();
  }
}
function saveFloats() { // (called by save(), beside the wood itself, so a load is never in both or in neither)
  try { localStorage.setItem('db3_float', JSON.stringify(floats.filter(f => !f.gone).map(f => [Math.round(f.n * 100) / 100, Math.round(f.t * 10) / 10, f.k, Math.round(f.x), Math.round(f.y)]))); } catch (e) {}
}
function loadFloats() { // (on the script's last lines)
  if (NOSAVE) return;
  try {
    for (const [n, t, k, x, y] of JSON.parse(localStorage.getItem('db3_float') || '[]')) if (n > 0) floats.push({ n, t: Math.min(FLOAT_MAX, t || 0), k: k || 1, x: x || 0, y: y || 0, a: 0, at: null, s: 0, gone: 0 });
  } catch (e) {}
}

// ---------- strategy ----------
// How the family behaves. One button at the bottom centre of the screen (or F) cycles through these on a tap:
//   natural:   workers forage in the fan, fighters only fight back (engaged)
//   defensive: workers stop foraging (no chopping, no hauling) and pack into a tight block right behind
//              you, so you can thread them past cliffs and out of danger; fighters go for any enemy that comes near (goFor)
//   retreat:   as defensive, and the fighters stop fighting too: everyone comes back to you and stays in formation
const STANCES = [
  { id: 'natural',   ic: '🌿', nm: 'Natural',   ds: 'work, fight back' },
  { id: 'defensive', ic: '🛡️', nm: 'Defensive', ds: 'workers stay close, fighters attack first' },
  { id: 'retreat',   ic: '🏃', nm: 'Retreat',   ds: 'everyone to you' },
];
const herding = () => state.stance !== 'natural';  // workers hold formation instead of working
const noFight = () => state.stance === 'retreat';  // fighters hold formation instead of fighting
// The herd (Defensive and Retreat): tight arcs of workers behind you, centred on you. First arc HERD_R0 from you,
// arcs and neighbours HERD_GAP apart (for kits; bigger for teens and adults), each arc reaching HERD_WRAP radians to
// each side of straight back, so it stops short of your shoulders (the owner's: "tight arches around the player,
// but not equal to the shoulder"). The nearest arc fills first; one that isn't full stays shoulder to shoulder and
// centred behind you. (It was a square block of rows behind you, and before that a tight fan in FRONT of you.)
// RETREAT uses the same arcs (the owner's, from the formation test; it was a square block of rows), with the
// demolition beavers' fan behind them and then the ranks: archers, then warriors (escortSpot).
const HERD_R0 = 38 * KIT_SZ, HERD_GAP = 26 * KIT_SZ, HERD_WRAP = 1.22, HERD_WIDE = 6;
const herdDemo = new Map(); // demolition beaver → [x, y, facing]: its place behind the herded workers (workFan fills it in Defensive and Retreat)
let herdBack = 0; // how far behind you the herd's last arc is (0 when nobody is herded): demolition beavers tuck in behind it (escortSpot)
function setStance(id) {
  const m = STANCES.find(x => x.id === id);
  if (!m) return;
  state.stance = id;
  for (const b of buddies) { b.pickT = 0; if (id !== 'natural') { b.target = null; b.hauling = false; } }
  refreshStance(); save();
}
const cycleStance = () => setStance(STANCES[(STANCES.findIndex(m => m.id === state.stance) + 1) % STANCES.length].id);
// The strategy is one button at the bottom right (the owner's solid-buttons HUD, 2026-12-21): its name over three
// dots, a tap moves it on, as F does, and its colour follows (Natural wood, Defensive yellow, Retreat red, by class).
// (For a day it was a bar of three buttons.)
function refreshStance() {
  const el = document.getElementById('stanceBtn'), m = STANCES.find(x => x.id === state.stance) || STANCES[0];
  if (!el) return;
  for (const x of STANCES) el.classList.toggle(x.id, x === m);
  const nm = el.querySelector('.sNm'); if (nm) nm.textContent = m.nm;
  el.querySelectorAll('.dots i').forEach((d, k) => d.classList.toggle('on', STANCES[k] === m));
  el.setAttribute('aria-label', `Strategy: ${m.nm}, ${m.ds}. Tap to change`);
}

// ---------- the work fan ----------
// Workers on foot hold a fan of spots in front of you: arcs WORK_RING apart, spots WORK_SIDE apart along them, ring
// after ring as the crew grows. Each worker chops the trees around its own spot, so the crew sweeps a swath
// ahead of you as you walk and follows wherever you turn. The fan never changes shape: it only moves with you
// and swings to your heading, so when you stand still every spot stays put and the crew settles. Standing,
// each worker reaches a bit farther from its spot (FAN_REACH_IDLE), so the ground in front of you gets cleared.
// Fighters form up behind you on the same heading (escortSpot).
// Reach: how far from its spot a worker looks for a tree. It was 72 walking / 130 standing, and standing workers
// ignored anything more than ~60px behind you: trees right beside you were left standing while the crew idled, so
// the owner asked for more. FAN_BACK is how far behind you a standing crew will now reach. FAN_LEASH must stay
// above FAN_REACH_IDLE, or a worker drops the tree it has just picked.
const FAN_R0 = 84 * KIT_SZ, FAN_RING = 46 * KIT_SZ, FAN_GAP = 46 * KIT_SZ, FAN_HALF = 1.9, FAN_REACH = 170, FAN_REACH_IDLE = 300, FAN_LEASH = 364, FAN_BACK = 150; // FAN_HALF: half the fan's angle (109°)
// The workers' fan in Natural, set by the owner in natural-preview.html (2026-12-30): px on screen, its rings from you
// out (workRings). Half of what the biggest worker is over a kit goes on top (DEF_GROW). The FAN_ numbers above are
// the fan as it was: the crew still works the ground that one covered (see the end of workFan).
const WORK_R0 = 55, WORK_RING = 35, WORK_SIDE = 30;
// FAN_LEASH: a worker stays on its tree until the tree is more than FAN_LEASH + the fan's radius from you, in any
// direction: 448px = 24 m with one ring of workers (the owner's number). It was 340, and a walking player's crew also dropped any tree about 70px behind them (the "past" rule,
// gone): the owner asked for it larger and more generous, since Natural is the stance for when nothing threatens.
// How many workers can chop one tree at a time, by tree type (Sapling → Ancient): the bigger the tree, the more fit
// round it. It was 2 for every tree; the owner asked for more. A worker still takes a tree nobody has first, and
// joins the least crowded one in reach when there isn't one.
const TREE_CREW = [2, 3, 3, 4, 4, 4, 5]; // most workers on one tree, Sapling → Ancient (the owner's; Oaks 4 since 2026-12-30, 3 before; Pines 3 since 2026-12-26, 2 before; first 3 / 3 / 4 / 5 / 6 / 7 / 8)
// Workers on one tree stand evenly round its trunk, so a full crew doesn't pile onto one spot: a tree has TREE_CREW
// places on a ring of treeRing(t, b) px, and a worker takes the free one nearest the side it comes from (b.treeA, its
// angle round the trunk). Beside a cliff the places that are blocked move round the trunk to open ground (treePlaces);
// a tree with no free place it can stand on and walk to is not picked at all.
// The ring puts the beaver's nose at the bark (2026-12-18; heads used to reach over the trunk): half the trunk's width
// plus how far its nose reaches (NOSE 28 sprite units at rest; a bite pushes it 3 more, into the bark) at its own
// drawn size (kitScale), so teens and adults stand farther out. The places are spread evenly round the trunk with the
// gap at the back (north, where the trunk rises on screen): treeAng.
const NOSE = 28;
const kitScale = b => 0.8 * AGE_SC[b.age || 0]; // a beaver's drawn size: by its age alone, the same for every job and free beavers (the owner's, 2026-12-24)
const treeRing = (t, b) => TYPES[t.t].tw / 2 + NOSE * kitScale(b);
const treeAng = (i, n) => Math.PI / 2 + (i - (n - 1) / 2) * 2 * Math.PI / n;
const TREE_ELBOW = 26, TREE_DETOUR = 560; // px between two workers' moved places round a trunk (for kits); the longest way round to a tree, over the straight line
function treePlaces(t, b) {
  const n = TREE_CREW[t.t], R = treeRing(t, b), out = [];
  const ok = a => { const x = t.x + Math.cos(a) * R, y = t.y + Math.sin(a) * R; return canStand(x, y) && inZone(x, y) && nearYou(x, y, TREE_DETOUR); };
  for (let i = 0; i < n; i++) { const a = treeAng(i, n); if (ok(a)) out.push(a); }
  if (out.length === n) return out;
  // some are blocked: put them on the open part of the ring, each as far from the others as it can be
  const open = [];
  for (let i = 0; i < 36; i++) { const a = Math.PI / 2 + i * Math.PI / 18; if (ok(a)) open.push(a); }
  const min = treeElbow(t, b);
  while (out.length < n) {
    let best = null, bd = min;
    for (const a of open) { let d = 9; for (const o of out) d = Math.min(d, Math.abs(angTo(o, a))); if (d > bd) { bd = d; best = a; } }
    if (best === null) break;
    out.push(best);
  }
  return out;
}
const treeElbow = (t, b) => 2 * Math.asin(Math.min(1, TREE_ELBOW * kitScale(b) / 0.72 / 2 / treeRing(t, b))); // TREE_ELBOW as an angle round the trunk (0.72: a kit worker's scale)
// the free place nearest the side b comes from, as an angle round the trunk (null: none)
function treeSlot(b, t) {
  const a0 = Math.atan2(b.y - t.y, b.x - t.x), used = [], min = treeElbow(t, b) * 0.95;
  for (const o of buddies) if (o !== b && o.target && o.target.key === t.key) used.push(o.treeA);
  let best = null, bd = 9;
  for (const a of treePlaces(t, b)) {
    if (used.some(u => Math.abs(angTo(u, a)) < min)) continue;
    const d = Math.abs(angTo(a0, a));
    if (d < bd) { bd = d; best = a; }
  }
  return best;
}
let fanA = null;    // the fan's heading: it swings toward the player's
let theFan = null;   // this frame's workFan, for the animals
let playerIdle = 0; // seconds you've been standing still
const angTo = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a)); // shortest turn from a to b
// the rings n beavers need in the workers' fan, nearest first, as [radius, how many stand in it]; sz: the biggest over a kit
function workRings(n, sz) {
  const z = 1 + (sz - 1) * DEF_GROW, rs = [];
  for (let r = WORK_R0 * (1 + (z - 1) * 0.25); n > 0; r += WORK_RING * z) { const m = Math.min(n, Math.max(2, Math.floor(2 * FAN_HALF * r / (WORK_SIDE * z)))); rs.push([r, m]); n -= m; }
  return rs;
}
function workFan(dt) {
  youStep(dt);
  // the fan swings round to your heading rather than snapping
  if (fanA === null) fanA = player.a;
  const turn = angTo(fanA, player.a), step = 5 * dt;
  fanA += Math.abs(turn) <= step ? turn : Math.sign(turn) * step;
  const ws = buddies.filter(b => b.job === 'worker' && !b.down);
  const mk = monkeys.filter(m => !m.bye && m.st !== 'free'), crew = ws.length ? [...ws, ...mk] : mk; // monkeys stand with the workers, after them (the owner's)
  const at = new Map(), pts = [], claim = new Map();
  let big = 0; for (const b of ws) big = Math.max(big, b.age || 0);
  const sz = AGE_SC[big] / AGE_SC[0];
  let i = 0, last = 0, r = WORK_R0, was = FAN_R0;
  herdBack = 0;
  if (herding() && crew.length) {
    // Defensive and Retreat (the owner's, from the formation test): tight arcs behind you, sized to the biggest
    // worker, all facing your way. (Retreat was a square block of rows until the owner chose the fan for both.)
    const g = HERD_GAP * sz;
    for (let j = 0, left = crew.length; left > 0; j++) {
      const rr = HERD_R0 * sz + j * g, m = Math.min(Math.max(1, Math.floor(2 * HERD_WRAP * rr / g) + 1), left);
      for (let q = 0; q < m; q++, i++) {
        const a = fanA + Math.PI + (q - (m - 1) / 2) * g / rr;
        at.set(crew[i], i);
        pts.push({ x: player.x + Math.cos(a) * rr, y: player.y + Math.sin(a) * rr, da: 0 });
      }
      left -= m; herdBack = rr;
    }
    r = herdBack;
  }
  // Demolition beavers stand in a tight fan of their own behind you, in every stance (the owner's, from the
  // formation test). In Natural it is the first thing behind you (ESCORT_BACK out) and they leave it to blast.
  // In Defensive and Retreat it is THE SAME SHAPE AS THE WORKERS' FAN, not arcs wrapped round it (the owner's:
  // "the same tight fan shape, not a fan that wraps around the previous fan"): laid out as if the workers weren't
  // there, then moved straight back just far enough that no demolition beaver is nearer than a gap to a worker's
  // place. herdBack ends behind them, so the fighters' ranks (escortSpot) start a gap behind the demolition beavers.
  herdDemo.clear();
  const ds = buddies.filter(b => b.job === 'demo' && !b.down);
  if (ds.length) {
    let db = 0; for (const b of ds) db = Math.max(db, b.age || 0);
    const herd = herding(), dz = AGE_SC[db] / AGE_SC[0], g = HERD_GAP * (herd ? Math.max(dz, crew.length ? sz : 0) : dz), r0 = (herd ? HERD_R0 : ESCORT_BACK) * dz;
    const pl = []; let last = r0;
    for (let j = 0, q = 0; q < ds.length; j++) {
      const rr = r0 + j * g, m = Math.min(Math.max(1, Math.floor(2 * HERD_WRAP * rr / g) + 1), ds.length - q);
      for (let e = 0; e < m; e++, q++) { const a = fanA + Math.PI + (e - (m - 1) / 2) * g / rr; pl.push([player.x + Math.cos(a) * rr, player.y + Math.sin(a) * rr]); }
      last = rr;
    }
    const bx = -Math.cos(fanA), by = -Math.sin(fanA), need = g - 0.5; let d = 0;
    if (herd) while (d < 2000 && pl.some(p => pts.some(w => Math.hypot(p[0] + bx * d - w.x, p[1] + by * d - w.y) < need))) d++;
    ds.forEach((b, q) => herdDemo.set(b, [pl[q][0] + bx * d, pl[q][1] + by * d, fanA]));
    herdBack = last + d;
  }
  if (herding()) was = r;
  else {
    for (const [rr, m] of workRings(crew.length, sz)) {
      if (i < ws.length) r = rr; // (the workers' own farthest ring)
      const gap = Math.min(2 * FAN_HALF / m, 0.8); // spread along the arc; a few workers bunch toward the front
      for (let j = 0; j < m; j++, i++) {
        const da = (j - (m - 1) / 2) * gap, a = fanA + da;
        at.set(crew[i], i);
        pts.push({ x: player.x + Math.cos(a) * rr, y: player.y + Math.sin(a) * rr, da });
      }
      last = rr;
    }
    // how far out the workers' last ring stood before the fan was tightened
    for (let left = ws.length; ; was += FAN_RING) { left -= Math.max(2, Math.floor(2 * FAN_HALF * was / FAN_GAP)); if (left <= 0) break; }
  }
  if (!state.ventured) for (const p of pts) holdKit(p); // spots past the safe zone's edge sit on it: the crew lines the wall
  for (const p of pts) { const q = placeAt(p.x, p.y); p.x = q[0]; p.y = q[1]; } // none in a cliff or on its far side
  for (const b of ws) if (b.target) claim.set(b.target.key, (claim.get(b.target.key) || 0) + 1);
  // r and pad: the spots stand closer in than they did before beavers shrank (KIT_SZ) and the fan was tightened
  // (WORK_R0), but the crew works the same ground: its leash goes by the fan's old radius r, and each worker reaches
  // pad px farther from its spot. last: the farthest ring as it stands, the monkeys' included (0: nobody in it)
  return theFan = { a: fanA, r: was / KIT_SZ, pad: was / KIT_SZ - r, last, idle: playerIdle > 0.6, at, pts, claim };
}

// a cliff block that's gone: open ground (rubble) from now on, saved with the build
function openCliff(cx, cy) {
  blasted.add(cx + ',' + cy); cliffDmg.delete(cx + ',' + cy);
  for (const k of buddies) { k.nav = null; k.skip = null; } // re-plan routes: there's a new way through, maybe to what was walled off
  for (const h of hunters) h.nav = null;
}
// ---------- meat ----------
// The owner's: beavers eat meat, and growing up is paid in it (GROW_MEAT), so combat pays for maturity. An animal that
// dies may leave a pile of meat where it fell; MEAT_DROP holds each kind's drop. RE-CUT 2026-12-26 (the owner's: "too
// much... especially late game"): the drop used to be multiplied by the enemy's level (lvMul) while packs also grew in
// number, so a threat 8 wolf pack paid 142. Now:
//   A PACK ANIMAL rolls a chance for 1 piece whatever its level, since the pack itself grows; from threat MEAT_LATE 4
//     (where it dies) the chance is MEAT_LATE_X a third better, the owner's: a wolf pack pays about 4 there
//   A BIG SOLO never grows in number, so it always drops, with 1 more piece every 2 levels, and the same third more
//     from MEAT_LATE (the owner's); a part of a piece is the chance of one more
//   A small solo (hawk, rodent) rolls its chance, flat
// A new enemy needs an entry here and a dropMeat call where it dies.
// Zombies, hunters and wasps drop none. A pile spoils MEAT_SPOIL seconds after it lands. Only loggers pick it up, and
// only in Natural (never in Defensive or Retreat); each carries meatCap(b) (MEAT_CAP x its age's load multiple: 4 / 6
// / 8, my numbers) beside its wood, runs home when full, and any beaver's meat is stashed inside a dam's ring. A
// beaver that dies drops what it carried where it died, with a fresh timer. Piles and carried meat aren't saved.
const MEAT_IC = '🥩', MEAT_SPOIL = 60, MEAT_CAP = 4;
const MEAT_LATE = 4, MEAT_LATE_X = 4 / 3;
const MEAT_DROP = { // pack / small: the chance of 1 piece; big: pieces at level 1
  snake: { pack: 0.25 }, fox: { pack: 0.25 }, wolf: { pack: 0.25 }, hog: { pack: 0.5 },
  hawk: { small: 0.5 }, rodent: { small: 0.5 }, herd: { small: 1 }, // (a hunted animal: 1 piece, always; the herd grows)
  eagle: { big: 2 }, jaguar: { big: 3 }, moose: { big: 3 }, alpha: { big: 5 },
};
const meats = []; // piles on the ground: {x, y, n pieces, t secs left, by: the logger coming for it, no: loggers that can't reach it}
const meatCap = b => Math.round(MEAT_CAP * ageLoad(b));
function putMeat(x, y, n) {
  let cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
  if (isCliff(cx, cy)) { // (an eagle can die over a cliff: the meat lands on the open ground beside it)
    const o = NEAR8.find(([dx, dy]) => !isCliff(cx + dx, cy + dy));
    if (o) { x = (cx + o[0] + 0.5) * CELL; y = (cy + o[1] + 0.5) * CELL; }
  }
  meats.push({ x, y, n, t: MEAT_SPOIL, by: null, no: null });
}
function dropMeat(id, x, y, k = 0) {
  const D = MEAT_DROP[id]; // (k is the level less 1)
  const v = D.small || (D.big ? D.big + Math.floor((k || 0) / 2) : D.pack) * (threatAt(x, y) >= MEAT_LATE ? MEAT_LATE_X : 1);
  const got = Math.floor(v) + (Math.random() < v - Math.floor(v) ? 1 : 0);
  if (got > 0) putMeat(x, y, got);
}
// the nearest pile this logger could fetch: nobody's yet, inside the workers' leash of you (and the safe zone while it stands)
function meatFor(b, reach) {
  let best = null, bd = 1e9;
  for (const m of meats) {
    if (m.by || (m.no && m.no.has(b)) || (m.st && meats.some(o => o.st === m.st && o.by)) || !inZone(m.x, m.y) || Math.hypot(m.x - player.x, m.y - player.y) > reach) continue;
    const d = Math.hypot(m.x - b.x, m.y - b.y);
    if (d < bd) { bd = d; best = m; }
  }
  if (best) { best.by = b; b.meatGo = 0; }
  return best;
}
function takeMeat(b, m) {
  // (a stack is fetched like one pile: its other piles too, the ones nearest spoiling first)
  const all = m.st ? meats.filter(o => o === m || (o.st === m.st && !o.by)).sort((p, q) => p.t - q.t) : [m];
  let k = 0;
  for (const o of all) {
    const g = Math.min(o.n, meatCap(b) - (b.meat || 0));
    b.meat = (b.meat || 0) + g; o.n -= g; k += g;
    if (o.n <= 0) meats.splice(meats.indexOf(o), 1);
  }
  m.by = null; b.meatT = null;
  floatText(b.x, b.y - 36, `+${k} ${MEAT_IC}`, '#ffb3a0', 14);
}
function updateMeat(dt) {
  const off = herding() || !!napDam;
  for (const b of buddies) if (b.meatT && (off || b.job !== 'worker' || b.hauling)) b.meatT = null;
  for (let i = meats.length - 1; i >= 0; i--) {
    const m = meats[i];
    if (m.by && m.by.meatT !== m) m.by = null; // its logger died, was called off or went home
    if ((m.t -= dt) <= 0) { if (m.by) m.by.meatT = null; meats.splice(i, 1); }
    else if (m.ox || m.oy) { const f = Math.exp(-9 * dt); m.ox *= f; m.oy *= f; if (Math.hypot(m.ox, m.oy) < 3) m.ox = m.oy = 0; }
  }
  if ((stackT -= dt) <= 0) { stackT = 0.25; stackMeat(); }
}
// STACKS (the owner's, 2026-12-26: late fights left too much meat lying about): with MEAT_BUSY steaks or more on the
// ground, piles near each other slide together into stacks of STACK_MAX at most, each drawn as one steak with "x4".
// Every pile in a stack keeps its own pieces and spoil time (m.st is the shared stack, m.ox / m.oy the slide still to
// go), so no meat is won or lost by it. A stack stays one until it is fetched or spoils.
const MEAT_BUSY = 12, STACK_MAX = 4, STACK_R = 130, STACK_APART = 44; // steaks; steaks; px a pile slides; px between stacks
let stackT = 0;
function stackMeat() {
  let tot = 0; for (const m of meats) tot += m.n;
  if (tot < MEAT_BUSY || meats.every(m => m.st)) return;
  for (let i = 0; i < meats.length; i++) { // a big drop becomes several piles first
    const m = meats[i];
    if (!m.st && m.n > STACK_MAX) { meats.push({ x: m.x, y: m.y, n: m.n - STACK_MAX, t: m.t, by: null, no: null }); m.n = STACK_MAX; }
  }
  const stacks = new Map(); // stack -> steaks in it
  for (const m of meats) if (m.st) stacks.set(m.st, (stacks.get(m.st) || 0) + m.n);
  for (const m of meats) {
    if (m.st) continue;
    let st = null, bd = STACK_R;
    for (const [q, n] of stacks) {
      const d = Math.hypot(q.x - m.x, q.y - m.y);
      if (n + m.n <= STACK_MAX && d < bd && clearLine(m.x, m.y, q.x, q.y)) { bd = d; st = q; }
    }
    if (!st) st = stackSpot(m, stacks);
    stacks.set(st, (stacks.get(st) || 0) + m.n);
    m.st = st; m.ox = m.x - st.x; m.oy = m.y - st.y; m.x = st.x; m.y = st.y;
  }
}
// where a new stack lies: where its first pile fell, or the nearest open ground clear of the other stacks
function stackSpot(m, stacks) {
  const free = (x, y) => { for (const q of stacks.keys()) if (Math.hypot(q.x - x, q.y - y) < STACK_APART) return false; return true; };
  if (free(m.x, m.y)) return { x: m.x, y: m.y };
  for (let r = STACK_APART / 2; r <= STACK_APART * 5; r += STACK_APART / 2) for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6, x = m.x + Math.cos(a) * r, y = m.y + Math.sin(a) * r;
    if (free(x, y) && canStand(x, y) && !damWithin(x, y, 16) && clearLine(m.x, m.y, x, y)) return { x, y };
  }
  return { x: m.x, y: m.y };
}
// one steak (the emoji), centred on x, y, size px, turned by rot
function drawSteak(x, y, size, rot = 0) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  ctx.font = `${Math.round(size)}px Trebuchet MS, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff'; // (an emoji takes the fill's opacity)
  ctx.fillText(MEAT_IC, 0, 0); ctx.textBaseline = 'alphabetic'; ctx.restore();
}
// a pile shows every piece as its own steak (the owner's), in a small heap, until the ground gets busy (see STACKS)
const MEAT_SZ = 30, MEAT_HEAP = 11; // px: a steak's size, and how far apart they lie
function meatSpots(m) {
  const out = [];
  for (let i = 0; i < m.n; i++) { const a = i * 2.4 + (m.x % 7), r = MEAT_HEAP * Math.sqrt(i); out.push([Math.cos(a) * r, Math.sin(a) * r * 0.7, ((i * 37 + Math.floor(m.y)) % 9 - 4) * 0.12]); }
  return out.sort((p, q) => p[1] - q[1]); // back ones first
}
function drawMeat(m) {
  if (m.t < 10 && Math.floor(now * 5) % 2) return; // about to spoil: it blinks
  const spots = meatSpots(m), r = MEAT_HEAP * Math.sqrt(Math.max(0, m.n - 1));
  shadow(m.x, m.y + 6, 15 + r, 5 + r * 0.6, 0.25);
  for (const [dx, dy, rot] of spots) drawSteak(m.x + dx, m.y + dy, MEAT_SZ, rot);
  const w = 24; hpBar(m.x - w / 2, m.y + 16 + r * 0.7, w, 3, w * m.t / MEAT_SPOIL, m.t < 15 ? '#ff6a4a' : '#ffb3a0');
}
// a stack: one steak and its count. Piles still sliding in are drawn on their way and not counted yet
function drawStack(st, ms) {
  let n = 0, lo = 1e9, hi = 0;
  for (const m of ms) {
    if (m.ox || m.oy) { drawSteak(m.x + m.ox, m.y + m.oy, MEAT_SZ); continue; }
    n += m.n; lo = Math.min(lo, m.t); hi = Math.max(hi, m.t);
  }
  if (!n || (hi < 10 && Math.floor(now * 5) % 2)) return; // it blinks once all of it is about to spoil
  shadow(st.x, st.y + 6, 15, 5, 0.25);
  drawSteak(st.x, st.y, MEAT_SZ, (Math.floor(st.y) % 9 - 4) * 0.06);
  if (n > 1) {
    ctx.font = '800 16px Trebuchet MS, sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.strokeStyle = '#2a1206';
    outText('x' + n, st.x + 15, st.y + 13, '#fff');
  }
  const w = 24; hpBar(st.x - w / 2, st.y + 18, w, 3, w * lo / MEAT_SPOIL, lo < 15 ? '#ff6a4a' : '#ffb3a0'); // the piece that spoils first
}

// ---------- gems ----------
// The second resource (the owner's, 2026-12-26: "I want ore to now be gems"), and scarce on purpose. A cliff block
// either holds gems or it doesn't, for good, and it shows: crystals in the rock and a glint now and then (drawGems),
// one crystal for each gem in it, so you see what a block is worth before blasting it. gemsIn is a pure function of
// the place, so nothing is saved and nothing is rolled when a block breaks.
//   how many blocks: GEM_SHARE by the land (the owner's, 2026-12-26; N 8, W 6, S 4, E 2% before), and GEM_MORE of that
//     again for each threat past the first: north 16% at threat 1, 32% at 5, 48% at 9
//   how many gems in one: 1 at threat 1 and GEM_ADD more a threat on average (the part over a whole number is the
//     share of blocks holding one more): 1.5 at threat 3, 2 at 5, 3 at 9
// Both stop growing at threat GEM_TOP. A demolition beaver carries GEM_CAP (whatever its age) and then runs them to a
// dam. They go to the beaver whose blast opened the block, what it has no room for to the nearest others with room;
// what nobody has room for the first one takes anyway, over its cap: gems you could see are never lost.
const GEM_SHARE = { N: 0.16, W: 0.12, S: 0.04, E: 0.08 }, GEM_MORE = 0.25, GEM_ADD = 0.25, GEM_TOP = 9, GEM_CAP = 3, GEM_IC = '💎';
const gemThreat = (cx, cy) => Math.min(GEM_TOP, Math.floor(foeThreat(cx, cy)));
function gemShare(cx, cy) { const d = biome(cx, cy).dir; let best = 'N'; for (const k of ['E', 'S', 'W']) if (d[k] > d[best]) best = k; return GEM_SHARE[best] * (1 + GEM_MORE * (gemThreat(cx, cy) - 1)); }
const GEM_MOST = GEM_SHARE.N * (1 + GEM_MORE * (GEM_TOP - 1)); // no land has a bigger share than this
// how many gems the block at a cell holds (asked of cliff cells only); every block of a running Gem vein holds some
function gemsIn(cx, cy) {
  const h = hash(cx, cy, 140);
  if (!inVein(cx, cy) && (h >= GEM_MOST || h >= gemShare(cx, cy))) return 0;
  const n = 1 + GEM_ADD * (gemThreat(cx, cy) - 1), w = Math.floor(n);
  return w + (hash(cx, cy, 141) < n - w ? 1 : 0);
}
function dropGems(cx, cy, by) {
  const n = gemsIn(cx, cy); if (!n) return;
  const x = (cx + 0.5) * CELL, y = (cy + 0.5) * CELL, room = b => GEM_CAP - (b.gems || 0);
  const crew = buddies.filter(b => b.job === 'demo').sort((a, b) => (b === by) - (a === by) || Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
  if (!crew.length) return;
  let left = n;
  for (const b of crew) { const k = Math.min(left, Math.max(0, room(b))); if (k) { b.gems = (b.gems || 0) + k; left -= k; } }
  if (left) crew[0].gems = (crew[0].gems || 0) + left;
  floatText(x, y - 54, `+${n} ${GEM_IC}`, GEM_TX, 18);
  for (let i = 0; i < 5 * n; i++) { const a = Math.random() * 7, v = 60 + Math.random() * 150; parts.push({ x, y: y - 12, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 90, life: 0.6 + Math.random() * 0.4, t: 0, c: GEM_COL[i % 3], s: 3 + Math.random() * 3 }); }
}
// wear one cliff block down by amt (cliffHp() each); at 0 it turns to rubble for good (`who`: the beaver that gets its gems, if it holds any)
function chewCliff(cx, cy, amt, quake = 9, who) {
  const k = cx + ',' + cy, d = (cliffDmg.get(k) || 0) + amt;
  const bx = (cx + 0.5) * CELL, by = (cy + 0.5) * CELL;
  if (Math.random() < 0.5) parts.push({ x: bx + (Math.random() - .5) * 40, y: by - 10, vx: (Math.random() - .5) * 220, vy: -80 - Math.random() * 160, life: 0.5, t: 0, c: Math.random() < 0.3 ? '#ffd23f' : Math.random() < 0.5 ? '#8d8d92' : '#a09c93', s: 2 + Math.random() * 4 });
  if (d < cliffHp(cx, cy)) { cliffDmg.set(k, d); return; }
  openCliff(cx, cy);
  for (let i = 0; i < 26; i++) { const a = Math.random() * 7, v = 80 + Math.random() * 200; parts.push({ x: bx, y: by - 8, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 90, life: 0.6 + Math.random() * 0.5, t: 0, c: i % 3 ? '#8d8d92' : '#6e6e74', s: 3 + Math.random() * 6 }); }
  dropGems(cx, cy, who);
  shake = Math.max(shake, quake);
}

// ---------- where a beaver can stand ----------
// A beaver's body is BODY px round and cliffPush keeps it that far off a block, so a point in open ground but nearer a
// block than that can never be reached: a beaver sent there pushed at the rock for good. ANY PLACE A BEAVER IS SENT TO
// must pass canStand (kitWalk moves one that doesn't to openSpot).
const BODY = 12;
function canStand(x, y) {
  const r = BODY - 0.01, cx0 = Math.floor((x - r) / CELL), cx1 = Math.floor((x + r) / CELL), cy0 = Math.floor((y - r) / CELL), cy1 = Math.floor((y + r) / CELL);
  for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
    if (isCliff(cx, cy) && Math.hypot(x - Math.max(cx * CELL, Math.min(x, (cx + 1) * CELL)), y - Math.max(cy * CELL, Math.min(y, (cy + 1) * CELL))) < r) return false;
  }
  return true;
}
// the nearest place to (x, y) a beaver can stand
function openSpot(x, y) {
  if (canStand(x, y)) return [x, y];
  const p = { x, y };
  for (let i = 0; i < 4; i++) { cliffPush(p, BODY); if (canStand(p.x, p.y)) return [p.x, p.y]; }
  const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL); // deep inside a cliff: the middle of the nearest open cell
  let best = null, bd = 1e9;
  for (let R = 1; R < 12 && !best; R++) for (let oy = -R; oy <= R; oy++) for (let ox = -R; ox <= R; ox++) {
    if (Math.max(Math.abs(ox), Math.abs(oy)) !== R || isCliff(cx + ox, cy + oy)) continue;
    const qx = (cx + ox + 0.5) * CELL, qy = (cy + oy + 0.5) * CELL, d = Math.hypot(qx - x, qy - y);
    if (d < bd) { bd = d; best = [qx, qy]; }
  }
  return best || [x, y];
}
// How far every cell round you is on foot (px from your cell, walking round the cliffs), out to YOU_R cells: flooded
// again when you change cell or a block is opened. nearYou: is the walk from you to (x, y) at most `extra` px longer
// than the straight line? (Beyond the map: yes, the path search decides.)
const YOU_R = 18;
let youMap = new Map(), youKey = '';
function nearYou(x, y, extra) {
  const px = Math.floor(player.x / CELL), py = Math.floor(player.y / CELL), key = px + ',' + py + ',' + blasted.size + ',' + canals.size + ',' + outposts.length;
  if (key !== youKey) {
    youKey = key; youMap = new Map([[px * 100003 + py, 0]]);
    const h = [[0, px, py]];
    while (h.length) {
      const [c, x0, y0] = heapPop(h);
      if (c > youMap.get(x0 * 100003 + y0)) continue;
      for (const [ox, oy] of NEAR8) {
        const nx = x0 + ox, ny = y0 + oy;
        if (Math.max(Math.abs(nx - px), Math.abs(ny - py)) > YOU_R || isCliff(nx, ny) || (ox && oy && (isCliff(nx, y0) || isCliff(x0, ny)))) continue;
        const k = nx * 100003 + ny, d = c + (ox && oy ? DIAG : CELL), o = youMap.get(k);
        if (o === undefined || d < o) { youMap.set(k, d); heapPush(h, [d, nx, ny]); }
      }
    }
  }
  const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
  if (Math.max(Math.abs(cx - px), Math.abs(cy - py)) > YOU_R) return true;
  const d = youMap.get(cx * 100003 + cy);
  return d !== undefined && d <= Math.hypot(x - player.x, y - player.y) * 1.09 + CELL + extra; // (1.09: steps over a grid are that much longer; a cell for the rounding)
}
// A place in a formation, kept on your side of the cliffs: itself when a beaver can stand there and it is no more than
// SIDE_DETOUR out of the way from you, else the last open point on the line from you to it.
const SIDE_DETOUR = 170;
function yourSide(x, y) {
  if (FORMTEST || (canStand(x, y) && nearYou(x, y, SIDE_DETOUR))) return [x, y];
  const dx = x - player.x, dy = y - player.y, n = Math.ceil(Math.hypot(dx, dy) / 14) || 1;
  let lo = 0, hi = 1;
  for (let i = 1; i <= n; i++) if (!canStand(player.x + dx * i / n, player.y + dy * i / n)) { hi = i / n; break; } else lo = i / n;
  for (let i = 0; i < 4; i++) { const m = (lo + hi) / 2; if (canStand(player.x + dx * m, player.y + dy * m)) lo = m; else hi = m; }
  return [player.x + dx * lo, player.y + dy * lo];
}
// yourSide for a whole formation: places pulled back from a cliff would pile up at its foot, so one that lands within
// PLACE_GAP of a place already given out this frame takes the nearest free ground on your side instead.
const PLACE_GAP = 24 * KIT_SZ;
let placed = [], placedT = -1;
function placeAt(x, y) {
  if (placedT !== now) { placedT = now; placed = []; }
  let q = yourSide(x, y);
  if (q[0] !== x || q[1] !== y) {
    const free = (px, py) => !placed.some(o => Math.hypot(o[0] - px, o[1] - py) < PLACE_GAP);
    if (!free(q[0], q[1])) {
      const a0 = Math.atan2(player.y - q[1], player.x - q[0]); // toward you first
      search: for (let R = 1; R <= 5; R++) for (let i = 0; i < R * 6; i++) {
        const a = a0 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI / (R * 3), px = q[0] + Math.cos(a) * R * PLACE_GAP, py = q[1] + Math.sin(a) * R * PLACE_GAP;
        if (free(px, py) && Math.hypot(px - player.x, py - player.y) > 30 && canStand(px, py) && nearYou(px, py, SIDE_DETOUR)) { q = [px, py]; break search; }
      }
    }
  }
  placed.push(q);
  return q;
}

// ---------- kit pathfinding (around cliffs) ----------
// Kits walk straight at their goal while nothing blocks the way. When a cliff is in the way they
// follow an A* path over the cell grid (8-way, no corner cutting), re-planned when the goal moves.
// Is the straight line clear of cliffs for a body of radius r?
function clearLine(x0, y0, x1, y1, r = 14) {
  const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy);
  if (len < 1) return true;
  const nx = -dy / len * r, ny = dx / len * r, steps = Math.ceil(len / 14);
  for (let i = 0; i <= steps; i++) {
    const x = x0 + dx * i / steps, y = y0 + dy * i / steps;
    if (isCliff(Math.floor(x / CELL), Math.floor(y / CELL)) ||
        isCliff(Math.floor((x + nx) / CELL), Math.floor((y + ny) / CELL)) ||
        isCliff(Math.floor((x - nx) / CELL), Math.floor((y - ny) / CELL))) return false;
  }
  return true;
}
const NAV_STUCK = 0.5;
const NAV_MAX = 6000; // node budget per search (~a 75-cell-wide area)
// shut: the dams are closed to this beaver, so their ponds and coves (shutCells) are as solid as a cliff
// near: when there is no way there, the way to the open cell nearest it instead (path.part)
function findPath(x0, y0, x1, y1, shut, near) {
  if (shut) damRim();
  const sx = Math.floor(x0 / CELL), sy = Math.floor(y0 / CELL);
  let gx = Math.floor(x1 / CELL), gy = Math.floor(y1 / CELL);
  if (isCliff(gx, gy)) { // goal inside a cliff (e.g. a dam spot hugging one): aim for a free neighbour
    let best = null, bd = 1e9;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) if (!isCliff(gx + ox, gy + oy)) { const d = Math.hypot(gx + ox - sx, gy + oy - sy); if (d < bd) { bd = d; best = [gx + ox, gy + oy]; } }
    if (!best) return null; [gx, gy] = best;
  }
  const K = (x, y) => x * 100003 + y, gk = K(gx, gy);
  const solid = shut ? (x, y) => isCliff(x, y) || (shutCells.has(K(x, y)) && K(x, y) !== gk) : isCliff;
  const h = (x, y) => { const ax = Math.abs(x - gx), ay = Math.abs(y - gy); return Math.max(ax, ay) + 0.414 * Math.min(ax, ay); };
  const g = new Map(), from = new Map(), heap = [];
  const push = n => { heap.push(n); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p].f <= n.f) break; heap[i] = heap[p]; i = p; } heap[i] = n; };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1].f < heap[c].f) c++; if (heap[c].f >= last.f) break; heap[i] = heap[c]; i = c; } heap[i] = last; } return top; };
  g.set(K(sx, sy), 0); push({ x: sx, y: sy, f: h(sx, sy) });
  let n = 0, found = false, bx = sx, by = sy, bh = h(sx, sy);
  while (heap.length && n++ < (near ? FOE_NAV_MAX : NAV_MAX)) {
    const c = pop(), ck = K(c.x, c.y), cg = g.get(ck);
    if (near && h(c.x, c.y) < bh) { bh = h(c.x, c.y); bx = c.x; by = c.y; }
    if (c.x === gx && c.y === gy) { found = true; break; }
    if (c.f - h(c.x, c.y) > cg + 1e-6) continue; // stale heap entry
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      if (!ox && !oy) continue;
      const nx = c.x + ox, ny = c.y + oy;
      if (solid(nx, ny)) continue;
      if (ox && oy && (isCliff(c.x + ox, c.y) || isCliff(c.x, c.y + oy))) continue; // no corner cutting
      const ng = cg + (ox && oy ? 1.414 : 1), nk = K(nx, ny), og = g.get(nk);
      if (og === undefined || ng < og) { g.set(nk, ng); from.set(nk, [c.x, c.y]); push({ x: nx, y: ny, f: ng + h(nx, ny) }); }
    }
  }
  if (!found && !near) return shut ? findPath(x0, y0, x1, y1) : null;
  if (!found) { gx = bx; gy = by; }
  const path = [];
  for (let x = gx, y = gy; x !== sx || y !== sy;) {
    path.push([(x + 0.5) * CELL, (y + 0.5) * CELL]);
    [x, y] = from.get(K(x, y));
  }
  path.reverse();
  if (!found) path.part = true; else if (path.length || !near) path[path.length - 1] = [x1, y1]; else path.push([x1, y1]);
  return path;
}
// Where should kit b head next on its way to (tx, ty)? Returns a point; null if unreachable.
function navTo(b, tx, ty, shut) {
  const clear = (x, y) => clearLine(b.x, b.y, x, y) && (!shut || rimClear(b.x, b.y, x, y));
  const nv = b.nav || (b.nav = { at: -9, gx: 0, gy: 0, path: null, fail: false });
  const goalMoved = Math.hypot(tx - nv.gx, ty - nv.gy) > CELL * 1.5;
  if (goalMoved || now - nv.at > 0.4) {
    nv.at = now;
    if (clear(tx, ty)) { nv.path = null; nv.fail = false; nv.gx = tx; nv.gy = ty; }
    else if (goalMoved || !nv.path || now - (nv.plan || -9) > 3) {
      nv.gx = tx; nv.gy = ty; nv.plan = now;
      nv.path = findPath(b.x, b.y, tx, ty, shut); nv.fail = !nv.path;
    }
    // shortcut: skip waypoints we can already see past
    while (nv.path && nv.path.length > 1 && clear(nv.path[1][0], nv.path[1][1])) nv.path.shift();
  }
  if (nv.fail) return null;
  if (!nv.path) return [tx, ty];
  while (nv.path.length > 1 && Math.hypot(nv.path[0][0] - b.x, nv.path[0][1] - b.y) < 18) nv.path.shift();
  return nv.path[0];
}
// Walk kit b toward (tx, ty) at speed sp, around cliffs. Stops within `stop` px.
// Returns false if no path was found (it then walks straight and slides along the cliff, as before).
// Round a shut dam (see the nap): when the straight way to (tx, ty) cuts through any dam's ring or cove, the next
// point of the shortest way round them all, else null. Only for a beaver on a job while you are out of the dams.
// The way round is a search over points set RIM_OUT px outside every ring and cove (damRim, rebuilt only when a dam
// is built or grows), so the corner where a ring and its cove meet, and two dams side by side, are no trap. (It used
// to step round one circle at a time, and a step round the ring could land in the cove, which pushed it back.)
const RIM_OUT = 14, RIM_STEP = 0.28, RIM_SEE = 700;
let rimKey = '', rimC = [], rimN = [], shutCells = new Set(); // shutCells: the cells whose middle is in a ring or cove, or within 10px of one
function damRim() {
  const dams = allDams(), key = dams.map(d => d.cx + ',' + d.cy + ',' + d.lv).join(';');
  if (key === rimKey) return rimN;
  rimKey = key; rimC = []; rimN = []; shutCells = new Set();
  for (const d of dams) { const c = coveOf(d); rimC.push([d.x, d.y, d.r], [c.x, c.y, c.r]); }
  for (const [x, y, r] of rimC) {
    for (let cy = Math.floor((y - r - 10) / CELL); cy <= (y + r + 10) / CELL; cy++) for (let cx = Math.floor((x - r - 10) / CELL); cx <= (x + r + 10) / CELL; cx++) {
      if (Math.hypot((cx + 0.5) * CELL - x, (cy + 0.5) * CELL - y) < r + 10) shutCells.add(cx * 100003 + cy);
    }
  }
  for (const [cx, cy, r] of rimC) for (let a = 0; a < Math.PI * 2 - 0.1; a += RIM_STEP) {
    const x = cx + Math.cos(a) * (r + RIM_OUT), y = cy + Math.sin(a) * (r + RIM_OUT);
    if (!shutNear(x, y, RIM_OUT - 2) && !isCliff(Math.floor(x / CELL), Math.floor(y / CELL))) rimN.push({ x, y, to: [] });
  }
  for (let i = 0; i < rimN.length; i++) for (let k = i + 1; k < rimN.length; k++) {
    const p = rimN[i], q = rimN[k], w = Math.hypot(p.x - q.x, p.y - q.y);
    if (w < RIM_SEE && rimClear(p.x, p.y, q.x, q.y)) { p.to.push([k, w]); q.to.push([i, w]); }
  }
  return rimN;
}
// does the straight walk stay out of every ring and cove? (one that starts or ends right at an edge may leave it)
function rimClear(x0, y0, x1, y1) {
  const vx = x1 - x0, vy = y1 - y0, L = vx * vx + vy * vy || 1;
  for (const [cx, cy, r] of rimC) {
    const u = ((cx - x0) * vx + (cy - y0) * vy) / L;
    if (u <= 0 || u >= 1) continue; // it only leaves this circle, or stops short of it
    if (Math.hypot(x0 + vx * u - cx, y0 + vy * u - cy) < Math.min(r + 8, Math.hypot(x0 - cx, y0 - cy) - 0.5, Math.hypot(x1 - cx, y1 - cy) - 0.5)) return false;
  }
  return true;
}
function damDetour(b, tx, ty) {
  if (!shutTo(b)) return null;
  const N = damRim();
  if (rimClear(b.x, b.y, tx, ty)) { b.rim = null; return null; }
  let m = b.rim;
  if (!m || now > m.t || now < m.t - 1 || Math.hypot(m.x - tx, m.y - ty) > 30) { // plan (again when the goal has moved, and twice a second)
    const cost = new Array(N.length).fill(Infinity), from = new Array(N.length).fill(-1), h = [];
    let best = Infinity, end = -1;
    for (let i = 0; i < N.length; i++) { const w = Math.hypot(N[i].x - b.x, N[i].y - b.y); if (w < RIM_SEE && rimClear(b.x, b.y, N[i].x, N[i].y)) { cost[i] = w; heapPush(h, [w, i]); } }
    while (h.length) {
      const [c, i] = heapPop(h);
      if (c > cost[i]) continue;
      if (c >= best) break;
      const w = Math.hypot(N[i].x - tx, N[i].y - ty);
      if (c + w < best && rimClear(N[i].x, N[i].y, tx, ty)) { best = c + w; end = i; }
      for (const [k, e] of N[i].to) if (c + e < cost[k]) { cost[k] = c + e; from[k] = i; heapPush(h, [c + e, k]); }
    }
    const path = [];
    for (let i = end; i >= 0; i = from[i]) path.push(N[i]);
    m = b.rim = { x: tx, y: ty, t: now + 0.5, path: path.reverse() };
  }
  for (let i = m.path.length - 1; i >= 0; i--) { const q = m.path[i]; if (Math.hypot(q.x - b.x, q.y - b.y) > 4 && rimClear(b.x, b.y, q.x, q.y)) return [q.x, q.y]; } // the farthest it can walk straight to
  return m.path.length ? [m.path[0].x, m.path[0].y] : null;
}
// Out of every dam's ring and lily cove together (pushOutOfZones takes them one after the other, and where the two
// circles meet, the push out of one lands inside the other: a beaver there was thrown back and forth, counted as
// inside, sent to its exit and back, for as long as its place lay in the dam). A few passes settle it outside both.
function outOfDams(e, pad) {
  let moved = false;
  for (let k = 0; k < 6; k++) {
    let hit = false;
    for (const d of allDams()) {
      if (Math.abs(e.x - d.x) > d.r + 300 || Math.abs(e.y - d.y) > d.r + 300) continue;
      const c = coveOf(d);
      for (const [cx, cy, r] of [[d.x, d.y, d.r + pad], [c.x, c.y, c.r + pad]]) {
        const dx = e.x - cx, dy = e.y - cy, dd = Math.hypot(dx, dy);
        if (dd < r) { const ux = dd > 0.01 ? dx / dd : 0, uy = dd > 0.01 ? dy / dd : 1; e.x = cx + ux * (r + 0.5); e.y = cy + uy * (r + 0.5); hit = moved = true; }
      }
    }
    if (!hit) break;
  }
  return moved;
}
const shutTo = b => b.isGiraffe ? !napDam : !napDam && !FORMTEST && b.job && b.job !== 'idle' && !b.down && !b.exiting && buddies.includes(b); // is every dam shut to this beaver?
function windPush(b, dt) { if (stormIs('W') && !inSafeZone(b.x, b.y)) { const I = stormAt(b.x, b.y); b.x += Math.cos(windA) * 60 * I * dt; b.y += Math.sin(windA) * 60 * I * dt; } }
function kitWalk(b, tx, ty, sp, dt, stop = 6) {
  if (shutTo(b)) { const g = { x: tx, y: ty }; if (outOfDams(g, 8)) { tx = g.x; ty = g.y; } } // a place inside a shut dam: it waits at the edge nearest it
  if (!state.ventured) { const R = zoneR(), d = Math.hypot(tx, ty); if (d > R) { tx *= R / d; ty *= R / d; } } // no goal beyond the safe zone while it stands
  if (isCliff(Math.floor(b.x / CELL), Math.floor(b.y / CELL))) [b.x, b.y] = openSpot(b.x, b.y); // pushed into a thick cliff: each block would only push it into the next
  if (!canStand(tx, ty)) [tx, ty] = openSpot(tx, ty); // no goal in a cliff, or nearer one than its body fits
  const d0 = Math.hypot(tx - b.x, ty - b.y);
  b.moving = false;
  if (d0 <= stop) return true;
  // round a shut dam; when a cliff stands in the way of that, one path round both (each alone led into the other)
  const shut = shutTo(b), det = damDetour(b, tx, ty), round = det && clearLine(b.x, b.y, det[0], det[1]);
  if (round) { tx = det[0]; ty = det[1]; }
  const w = navTo(b, tx, ty, shut && !round) || [tx, ty];
  const dx = w[0] - b.x, dy = w[1] - b.y, d = Math.hypot(dx, dy);
  if (d < 0.5) return true;
  const step = Math.min(d, sp * swim(b.x, b.y) * dt);
  b.a = Math.atan2(dy, dx); b.x += dx / d * step; b.y += dy / d * step;
  b.moving = true; b.walk += step * 0.08;
  windPush(b, dt);
  cliffPush(b, BODY);
  // walking and getting nowhere (caught on a block): back to the middle of its cell and round by a fresh path
  const nv = b.nav;
  if (!(now - nv.ct < 1)) { // (one look every NAV_STUCK s; a gap in its walking starts it afresh)
    nv.ct = now; nv.cx = b.x; nv.cy = b.y;
  } else if (now - nv.ct >= NAV_STUCK) {
    if (Math.hypot(b.x - nv.cx, b.y - nv.cy) < 5 && d0 > 14 && !clearLine(b.x, b.y, tx, ty)) {
      const p = findPath(b.x, b.y, tx, ty, shut);
      if (p) { nv.path = [[(Math.floor(b.x / CELL) + 0.5) * CELL, (Math.floor(b.y / CELL) + 0.5) * CELL], ...p]; nv.gx = tx; nv.gy = ty; nv.at = nv.plan = now; nv.fail = false; }
    }
    nv.ct = now; nv.cx = b.x; nv.cy = b.y;
  }
  return !b.nav.fail;
}

// ---------- foes find their way round cliffs ----------
// THE OWNER'S (2026-12-30): enemies "should know cliffs block movement, and walk around them" (they walked straight at
// their prey and pushed at the rock). meleeStep asks foeWay for the next point on the way to where a foe is going:
// straight there while nothing blocks it, else along a findPath route that keeps out of the dams too. With no way
// at all it goes to the nearest open ground it can reach and waits there (null: stand still). Looks every FOE_LOOK s; at most
// FOE_PLANS searches a frame between them all, so a big pack at a ridge can't hold up the game.
const FOE_NAV_MAX = 3000, FOE_LOOK = 0.2, FOE_PLANS = 2, FOE_REPLAN = 3, FOE_HELD = 0.5;
let foePlans = 0, foePlansT = -1;
function foeWay(e, tx, ty, rad) {
  if (isCliff(Math.floor(e.x / CELL), Math.floor(e.y / CELL))) [e.x, e.y] = openSpot(e.x, e.y);
  if (!canStand(tx, ty)) { // going to a spot in a cliff: to the open ground beside it, and no farther
    [tx, ty] = openSpot(tx, ty);
    if (!e.target && Math.hypot(tx - e.x, ty - e.y) < rad) return null;
  }
  const r = Math.max(14, rad + 2), clear = (x, y) => clearLine(e.x, e.y, x, y, r);
  const n = e.way || (e.way = { at: now - Math.random() * FOE_LOOK, plan: -9, path: null, gx: tx, gy: ty, st: -9, sx: 0, sy: 0 });
  if (now - n.at >= FOE_LOOK || now < n.at) {
    n.at = now;
    // walking and getting nowhere: wedged between trunks as a rule (beavers walk through them, foes don't), so it
    // squeezes past them (thru: see moveCollide)
    const held = now - n.st >= FOE_HELD && now - n.st < 1.5 && Math.hypot(e.x - n.sx, e.y - n.sy) < 10;
    if (now - n.st >= FOE_HELD) { n.st = now; n.sx = e.x; n.sy = e.y; }
    if (held && !(e.target && Math.hypot(tx - e.x, ty - e.y) < MELEE + bigOf(e) + 10)) e.thru = now + 0.8;
    // (its prey may stand against a rock: it need only see its way to within reach)
    const d = Math.hypot(tx - e.x, ty - e.y) || 1, u = e.target ? Math.max(0, 1 - MELEE_STOP * 0.8 / d) : 1;
    if (clear(e.x + (tx - e.x) * u, e.y + (ty - e.y) * u)) n.path = null;
    else {
      let p = n.path;
      const moved = Math.hypot(tx - n.gx, ty - n.gy), end = p && p[p.length - 1];
      const stuck = held && p && !p.part;
      if (!p || stuck || now - n.plan > FOE_REPLAN || (moved > CELL && (p.part || moved > CELL * 5 || !clearLine(end[0], end[1], tx, ty)))) {
        if (foePlansT !== now) { foePlansT = now; foePlans = 0; }
        if (foePlans < FOE_PLANS) {
          foePlans++; n.plan = now; n.gx = tx; n.gy = ty;
          p = n.path = findPath(e.x, e.y, tx, ty, true, true);
          if (stuck) p.unshift([(Math.floor(e.x / CELL) + 0.5) * CELL, (Math.floor(e.y / CELL) + 0.5) * CELL]); // caught on a corner: out to the middle of its cell first
        } else n.at = -9; // (its turn next frame)
      } else if (moved > CELL) { p.push([tx, ty]); n.gx = tx; n.gy = ty; } // its prey walked on in sight of the way's end
      if (p && !stuck) for (let i = Math.min(p.length - 1, 8); i > 0; i--) if (clear(p[i][0], p[i][1])) { p.splice(0, i); break; }
    }
  }
  const p = n.path;
  if (!p) return [tx, ty];
  while (p.length > 1 && Math.hypot(p[0][0] - e.x, p[0][1] - e.y) < 18) p.shift();
  if (p.part) return p.length && Math.hypot(p[0][0] - e.x, p[0][1] - e.y) > 18 ? p[0] : null;
  return p.length > 1 ? p[0] : [tx, ty];
}
// Running away (the whistle, a pack leaving at dawn): the way it was going, turned until no cliff is in it. It keeps the turn
// it took while that stays open.
function fleeWay(e, tx, ty, rad) {
  const a = Math.atan2(ty - e.y, tx - e.x), at = o => [e.x + Math.cos(a + o) * 110, e.y + Math.sin(a + o) * 110];
  for (const o of [e.fleeO || 0, 0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2]) { const q = at(o); if (clearLine(e.x, e.y, q[0], q[1], Math.max(14, rad + 2))) { e.fleeO = o; return q; } }
  return [tx, ty];
}

// ---------- biomes (purely visual) ----------
// A different land in each direction: north = snow and tundra, east = dry savanna, south = rainforest, west =
// autumn woodland (the American east coast). THE OWNER'S RULE: you step into a biome, you don't drift into it. Two
// lands overlap in a band of BIOME_BLEND cells (20 m) at most, and so does the home woods' edge: the biomes start
// at BIOME_FROM (80 m, where the safe zone ends) and are complete 20 m on. (It was a drift from 54 to 270 m, and
// soft seams tens of degrees wide whose wobble was an angle, so far out it made patches of one land inside
// another.) The borders between directions meander BIOME_WOBBLE cells to each side, a set distance at every range,
// gently enough that a border is always one line with no islands.
const BIOME_FROM = 80 / 3, BIOME_BLEND = 20 / 3, BIOME_WOBBLE = 10, BIOME_WAVE = 36;
const BIOME_DIRS = ['E', 'S', 'W', 'N']; // by angle, a quarter turn each from east (y grows southward)
const biomeAng = (cx, cy) => Math.atan2(cy, cx) + (vnoise(cx / BIOME_WAVE, cy / BIOME_WAVE, 90) - 0.5) * 2 * BIOME_WOBBLE / Math.max(8, Math.hypot(cx, cy));
const biomeMemo = new Map();
function biome(cx, cy) {
  const key = cx * 100003 + cy;
  let b = biomeMemo.get(key);
  if (b) return b;
  if (biomeMemo.size > 80000) biomeMemo.clear();
  let k = Math.min(1, Math.max(0, (Math.hypot(cx, cy) - BIOME_FROM) / BIOME_BLEND));
  k = k * k * (3 - 2 * k);
  // which land, and how far (in cells) to the border with the next one: the angle left to the border over how
  // fast the angle changes here. Inside half a band of the border the two lands mix; elsewhere it is one land.
  const TAU = Math.PI * 2, wrap = v => v - TAU * Math.round(v / TAU);
  const a = biomeAng(cx, cy), g = Math.hypot(wrap(biomeAng(cx + 1, cy) - a), wrap(biomeAng(cx, cy + 1) - a)) || 1e-6;
  const q = ((a % TAU) + TAU) % TAU, i = Math.round(q / (Math.PI / 2)) % 4, off = wrap(q - i * Math.PI / 2);
  let t = Math.min(1, (Math.PI / 4 - Math.abs(off)) / g / (BIOME_BLEND / 2));
  t = t * t * (3 - 2 * t);
  const dir = { N: 0, E: 0, S: 0, W: 0 };
  dir[BIOME_DIRS[i]] = 0.5 + 0.5 * t; dir[BIOME_DIRS[(i + (off < 0 ? 3 : 1)) % 4]] += 0.5 - 0.5 * t;
  b = { N: dir.N * k, E: dir.E * k, S: dir.S * k, W: dir.W * k, dir, base: 1 - k };
  biomeMemo.set(key, b);
  return b;
}
// pick one biome for this cell, weighted by the blend (so mixed zones get a mix of looks)
function pickBiome(cx, cy, seed) {
  const b = biome(cx, cy), r = hash(cx, cy, seed);
  if (r < b.N) return 'N';
  if (r < b.N + b.E) return 'E';
  if (r < b.N + b.E + b.S) return 'S';
  if (r < b.N + b.E + b.S + b.W) return 'W';
  return 'base';
}
const GROUND = { base: [110, 170, 82], N: [226, 234, 240], E: [198, 172, 98], S: [28, 74, 46], W: [136, 162, 78] };
const groundMemo = new Map();
function groundCol(cx, cy) {
  const key = cx * 100003 + cy;
  let c = groundMemo.get(key);
  if (c) return c;
  if (groundMemo.size > 80000) groundMemo.clear();
  const b = biome(cx, cy), v = (vnoise(cx / 3, cy / 3, 97) - 0.5) * 10;
  const ch = i => Math.round(GROUND.base[i] * b.base + GROUND.N[i] * b.N + GROUND.E[i] * b.E + GROUND.S[i] * b.S + GROUND.W[i] * b.W + v);
  c = `rgb(${ch(0)},${ch(1)},${ch(2)})`;
  groundMemo.set(key, c);
  return c;
}
const AUTUMN = [['#e8892b', '#b8621c'], ['#d4452c', '#a12f1d'], ['#f0c23a', '#c99a1f'], ['#e0a040', '#b07a25'], ['#c2552e', '#8f3a1c'], ['#a8c24a', '#7f9a30']];
// How each of the seven kinds looks in each biome: a patch over its TYPES entry (seven entries a biome, Sapling to
// Ancient). The owner's rule: in every biome the seven kinds are seven recognisable trees. A kind keeps its home
// design where it fits, dressed for the place; one that doesn't fit is replaced by a tree of that biome's own. Every
// design here was settled with the owner on a design sheet, tree by tree: keep them simple (a clear trunk under a
// solid crown). The jungle's crowns are wide flat slabs in the Cedar's cool blue-green, 10% bigger, on dark ground;
// the savanna's are domes and umbrellas.
// Fields: shape, leaf, dark, bark; leafs (colour pairs, one picked per tree); th / trunk / cr (trunk height, trunk
// width and crown size multipliers); cs (the whole crown scaled from the top of the trunk); snow (2 = heavy); thick
// (a crown of more clumps); layers (slabs in a 'tiers' crown); moss (hanging from the bark), mossFoot (a sprinkle
// at the foot); stripes (bark marks, in that colour).
const LOOKS = {
  N: [
    { leaf: '#8fae8a', dark: '#6f8f74', snow: 1 },                  // frosted sapling
    { leaf: '#2d5e5a', dark: '#1e4542', snow: 1, bark: '#5a4636' }, // snowy pine
    { leaf: '#a58458', dark: '#80623c', snow: 1 },                  // birch: dead brown leaves with snow in them
    { leaf: '#a2603a', dark: '#7a4426', snow: 1, bark: '#4a3b30' }, // russet winter oak
    { leaf: '#4a7f93', dark: '#33606f', snow: 1 },                  // blue spruce
    { snow: 1 },                                                    // redwood in snow
    { leaf: '#1f4f48', dark: '#153a36', snow: 2 },                  // the Ancient under heavy snow
  ],
  W: [
    {}, {},                                                         // sapling and pine as at home
    { leafs: AUTUMN },                                              // birch in every autumn colour
    { leafs: [['#d4452c', '#a12f1d'], ['#c2552e', '#8f3a1c'], ['#e8892b', '#b8621c'], ['#d9a93a', '#b0842a']] }, // autumn oak
    {},                                                             // cedar as at home
    { shape: 'tall', leafs: [['#d4452c', '#a12f1d'], ['#e8612b', '#b3431c'], ['#f0a53a', '#c47a1f']], bark: '#7a3b22', th: 1.15 }, // red maple: a tall oval crown
    { leafs: [['#f0c23a', '#c99a1f'], ['#e0a040', '#b07a25'], ['#f5d45a', '#cfa52c']] }, // the golden Ancient, three shades
  ],
  S: [
    { leaf: '#5ccaa4', dark: '#2f9a7a', bark: '#6e5a48', th: 1.5, cs: 1.1 },                                   // jungle sapling
    { shape: 'tiers', layers: 2, leaf: '#48c09a', dark: '#258f74', bark: '#8a6a4a', th: 1.7, mossFoot: true, cs: 1.1 }, // a small Cedar-shaped canopy
    { shape: 'tiers', layers: 1, leaf: '#62cdaa', dark: '#30997c', bark: '#b39a7a', stripes: '#5e4a36', moss: true, th: 1.5, cs: 1.1 }, // one wide flat slab, tan striped bark
    { leaf: '#36a585', dark: '#1c7862', bark: '#6e5a48', mossFoot: true, cs: 1.1 },                              // jungle oak
    { shape: 'tiers', layers: 2, leaf: '#3fb894', dark: '#218a70', th: 1.7, cs: 1.1 },                           // layered canopy
    { shape: 'round', thick: true, plumes: 0, leaf: '#3aaa8c', dark: '#1f7c66', moss: true, th: 1.8, cr: 0.8, cs: 1.1 }, // tall emergent on a red trunk
    { shape: 'kapok', leaf: '#2f9a80', dark: '#18705c', bark: '#6a5a48', th: 1.5, trunk: 1.17, moss: true, cs: 1.1 }, // kapok: buttress roots, vast crown
  ],
  E: [
    { leaf: '#b5b04e', dark: '#8f8a38' },                                                        // dry bush
    { shape: 'acacia', leaf: '#86a23e', dark: '#5f7c2c', bark: '#6a5238', th: 1.2 },             // small acacia
    { leaf: '#b4cc52', dark: '#8ea63a', bark: '#dbd88e', th: 1.2 },                              // fever tree: yellow bark
    { leaf: '#74923a', dark: '#567428', bark: '#5a4030' },                                       // dry-leaf oak
    { shape: 'acacia', leaf: '#74a084', dark: '#527c66', th: 1.25 },                             // umbrella acacia
    { shape: 'baobab', leaf: '#7c9a40', dark: '#5a7830', bark: '#9a5a40', trunk: 1.3, th: 1.2 }, // baobab
    { shape: 'round', leaf: '#2f5a30', dark: '#1f4022', bark: '#5a4a3a', trunk: 1.1, cr: 1.15 }, // giant fig
  ],
};
const styleMemo = new Map();
// a tree keeps its type (HP, wood, size); only the look changes with the biome
function treeLook(t) {
  const k = t.key + ':' + t.t;
  let st = styleMemo.get(k);
  if (st) return st;
  if (styleMemo.size > 40000) styleMemo.clear();
  const T = TYPES[t.t], bi = pickBiome(t.cx, t.cy, 95), h = hash(t.cx, t.cy, 98);
  const L = bi === 'base' ? null : LOOKS[bi][t.t];
  if (!L) st = T;
  else {
    st = { ...T, ...L };
    if (L.leafs) { const p = L.leafs[Math.min(L.leafs.length - 1, Math.floor(h * L.leafs.length))]; st.leaf = p[0]; st.dark = p[1]; }
    st.mid = mixHex(st.dark, st.leaf, 0.5);
  }
  styleMemo.set(k, st);
  return st;
}

// THE DRAWN RIVER IS WIDER THAN ITS CELLS (the owner saw trees standing in it): it is a band 3 cells wide plus its
// bank (14px) round a smooth line, while isWater marks whole cells whose middle is in the band, so the band reaches into land cells and their trees stood in the water.
// riverTree: is the trunk of cell (cx, cy)'s tree (where treeAt puts it) inside that band, RIVER_PAD px out?
// treeAt, the stumps, the map and wasp nests all leave such a cell bare.
const RIVER_PAD = 12;
function riverTree(cx, cy) {
  if (WATERS && lakeAt(cx, cy)) return true; // (and on the bank of a lake or pond)
  if (riverD(cx, cy) > 3) return false; // (the cheap test first: treeAt runs for every cell on screen)
  const q = riverNear(cx + 0.2 + hash(cx, cy, 2) * 0.6, cy + 0.2 + hash(cx, cy, 3) * 0.6); // from the trunk
  return !!q && q[0] < RIVER_W + (7 + RIVER_PAD) / CELL;
}
// ---------- clearings ----------
// The owner's, 2026-12-23, settled by eye in the god's-eye view. ?godview&clear=0 shows the old even forest to compare.
// The forest was 85% trees everywhere, so a straight line held all the wood you needed. Now "trees are still plenty,
// but found more in natural clumps" (the owner's): thick forest, 90% (the owner's, 2026-12-31; 87% earlier that day, 95 to 97% before), cut up by open ground that
// holds few trees: clearings of all sizes and winding glades.
const CLEARINGS = !(GODVIEW && /[?&]clear=0\b/.test(location.search));
const CLEAR_FIT = 1.15; // the blobs' wobble and spread of sizes cover a little more than a circle of the middle size (measured)
const CLEAR_EDGE = 0.8; // cells either side of the edge over which the trees thin out
// Clearings come in layers of blobs. Each cuts the land into squares of `tile` cells, with a chance of one clearing centred in each; they
// may overlap and join, so the chance is set from the share wanted allowing for that. at: [threat, share of the land,
// narrowest, widest (m across)], evenly in between, the last one from there on.
// EACH BIOME HAS ITS OWN FOREST (the owner's, 2026-12-23), a hard change at the border as for cliffs. clump: the share of
// cells with a tree in thick forest; open: in clearings (glades hold none); layers: the clearings; glades: see below.
//   W  autumn woods, and the home woods: the look the owner settled first. Keep it as it is
//   S  rainforest: thick and closed in, small clearings, many thin trails that dead-end
//   N  snow: solid woods broken by a few big, nearly empty snowfields and long wind-swept lanes
//   E  savanna: broad groves with grassland winding between them (open: the grass's own share of trees). The first
//      cut, mostly grass at 50%, was "way too low" (the owner's)
// The owner's floor of 75% trees in every biome is gone (theirs): at 90% the whole is about 72 to 80%, 64 to 77% with the waters.
const FOREST = {
  W: { clump: 0.9, open: 0.2, layers: [
    { tile: 13, sd: 201, at: [[1, 0.025, 14, 20], [2, 0.08, 20, 36], [3, 0.1, 23, 46], [4, 0.12, 23, 50]] },
    { tile: 6, sd: 221, at: [[1, 0.05, 7, 12], [2, 0.07, 7, 14]] }],
    glades: [{ sd: 210, size: 30, w: [2, 3.2], cut: 0.47, warp: 14, wave: 17, fine: 9, fade: 0.08, len: 21 },
      { sd: 230, size: 19, w: [1.5, 2.3], cut: 0.5, warp: 14, wave: 17, fine: 9, fade: 0.08, len: 21 }] },
  S: { clump: 0.9, open: 0.2, layers: [{ tile: 7, sd: 241, at: [[1, 0.03, 7, 12], [2, 0.05, 7, 20]] }],
    glades: [{ sd: 250, size: 17, w: [1.6, 2.6], cut: 0.44, warp: 12, wave: 13, fine: 7, fade: 0.08, len: 14 },
      { sd: 260, size: 13, w: [1.4, 2.1], cut: 0.44, warp: 10, wave: 11, fine: 6, fade: 0.08, len: 12 }] },
  N: { clump: 0.9, open: 0.06, layers: [{ tile: 26, sd: 271, at: [[1, 0.03, 24, 36], [2, 0.17, 40, 65], [3, 0.16, 40, 80]] }],
    glades: [{ sd: 280, size: 48, w: [3.5, 6], cut: 0.5, warp: 22, wave: 30, fine: 16, fade: 0.1, len: 34 }] },
  E: { clump: 0.9, open: 0.15, layers: [], glades: [], groves: { sd: 290, size: 17, fine: 6, cut: 0.36 } },
};
// the savanna: groves where a bent noise is over the cut, grass where it is under
function groveAt(G, cx, cy) {
  const u = cx + 12 * (vnoise(cx / 13, cy / 13, G.sd + 2) - 0.5), v = cy + 12 * (vnoise(cx / 13, cy / 13, G.sd + 3) - 0.5);
  const n = 0.75 * vnoise(u / G.size, v / G.size, G.sd) + 0.25 * vnoise(u / G.fine, v / G.fine, G.sd + 1);
  return Math.min(1, Math.max(0, (n - G.cut) / 0.05 + 0.5)); // 1 in a grove, 0 on the grass
}
const forestOf = (cx, cy) => FOREST[Math.hypot(cx, cy) < BIOME_FROM + BIOME_BLEND / 2 ? 'W' : biomeOf(cx, cy)];
function clearRule(L, th) {
  const at = L.at, i = Math.min(at.length, Math.max(1, Math.floor(th))) - 1, a = at[i], b = at[i + 1];
  return b ? a.map((v, k) => v + (b[k] - v) * (th - a[0])) : a;
}
// layer L's clearing centred in square (tx, ty), or null: middle, radius (cells), its stretch and the wobble of its edge
function clearBlob(L, tx, ty) {
  const r = k => hash(tx, ty, L.sd + k), x = (tx + r(1)) * L.tile, y = (ty + r(2)) * L.tile;
  const [, share, lo, hi] = clearRule(L, foeThreat(x, y)), mid = (lo + hi) / 4 / M_PER_CELL;
  if (r(0) > -Math.log(1 - share) * L.tile * L.tile / (Math.PI * mid * mid * CLEAR_FIT)) return null;
  return { x, y, R: (lo + (hi - lo) * r(3)) / 2 / M_PER_CELL, turn: r(4) * Math.PI, st: 1 + 0.35 * r(5), a: r(6) * 7, b: r(7) * 7, c: r(8) * 7 };
}
for (const k in FOREST) for (const L of FOREST[k].layers) L.memo = new Map(); // square → the clearings that could reach into it
function clearingsNear(L, tx, ty) {
  const key = tx + ',' + ty; let l = L.memo.get(key);
  if (l) return l;
  l = [];
  for (let y = ty - 2; y <= ty + 2; y++) for (let x = tx - 2; x <= tx + 2; x++) { const b = clearBlob(L, x, y); if (b) l.push(b); }
  if (L.memo.size > 12000) L.memo.clear();
  L.memo.set(key, l);
  return l;
}
// 0 in the forest, 1 inside a clearing, in between along its edge
function clearingAt(cx, cy, F = forestOf(cx, cy)) {
  if (F.groves) return 1 - groveAt(F.groves, cx, cy);
  let v = 0;
  for (const L of F.layers) for (const b of clearingsNear(L, Math.floor(cx / L.tile), Math.floor(cy / L.tile))) {
    const dx = cx - b.x, dy = cy - b.y;
    if (dx * dx + dy * dy > (b.R * 1.9 + 1) ** 2) continue;
    const c = Math.cos(b.turn), s = Math.sin(b.turn), u = (dx * c + dy * s) / b.st, w = (dy * c - dx * s) * b.st, d = Math.hypot(u, w);
    const q = Math.atan2(w, u), R = b.R * (1 + 0.16 * Math.sin(2 * q + b.a) + 0.11 * Math.sin(3 * q + b.b) + 0.07 * Math.sin(5 * q + b.c));
    v = Math.max(v, Math.min(1, (R - d) / (2 * CLEAR_EDGE) + 0.5));
    if (v >= 1) return 1;
  }
  return v;
}
// WINDING GLADES (the owner's: "natural lines that meander that don't have trees", natural and unpredictable): treeless
// strips that wander through the forest. Each kind follows the middle line of a noise whose grid is itself bent by
// another (so no two bends match), its width coming and going between w's two (cells), and a third, broad noise
// decides where there is one at all (cut: how much of it has none), narrowing it to nothing at its ends. W and S have
// two kinds, longer ones and smaller, tighter ones; `len` is the size of the stretches they come in. Under about 3 cells wide the crowns either side start to
// hide a strip, more so far out where they are wide.
// (8 to 13 cells wide and hundreds of metres long was tried: too big, the owner's)
const GLADE_FROM = [1, 1.5]; // they come in between these threats: none in the home woods
function gladeLine(G, x, y) {
  const u = x + G.warp * (vnoise(x / G.wave, y / G.wave, G.sd + 2) - 0.5), v = y + G.warp * (vnoise(x / G.wave, y / G.wave, G.sd + 3) - 0.5);
  return 0.85 * vnoise(u / G.size, v / G.size, G.sd) + 0.15 * vnoise(u / G.fine, v / G.fine, G.sd + 1) - 0.5;
}
function gladeAt(cx, cy, F = forestOf(cx, cy)) {
  if (!F.glades.length) return false;
  const near = Math.min(1, (foeThreat(cx, cy) - GLADE_FROM[0]) / (GLADE_FROM[1] - GLADE_FROM[0]));
  if (near <= 0) return false;
  for (const G of F.glades) {
    // broken into lengths that dead-end (the owner's: "they don't all need to connect"), and the small kind keeps out of
    // the long kind's stretches, so the two seldom join
    const here = Math.min(1, (vnoise(cx / G.len, cy / G.len, G.sd + 4) - G.cut) / G.fade);
    if (here <= 0) continue;
    const G0 = F.glades[0];
    if (G !== G0 && vnoise(cx / G0.len, cy / G0.len, G0.sd + 4) > G0.cut - 0.05) continue;
    const n = gladeLine(G, cx, cy);
    if (Math.abs(n) > 0.25) continue;
    const slope = Math.max(0.004, Math.hypot(gladeLine(G, cx + 1, cy) - n, gladeLine(G, cx, cy + 1) - n)); // a cell: turns the noise into a distance (a low floor, or the strip swells to a blob where two meet)
    const w = G.w[0] + (G.w[1] - G.w[0]) * vnoise(cx / 8, cy / 8, G.sd + 5);
    if (Math.abs(n) / slope < w / 2 * here * near) return true;
  }
  return false;
}
// does this cell's roll leave it without a tree? The cheapest test there is, so ask it first
function bareCell(cx, cy) {
  const h = hash(cx, cy, 1);
  if (!CLEARINGS) return h > TREE_DENSITY;
  const F = forestOf(cx, cy);
  if (h > F.clump || gladeAt(cx, cy, F)) return true; // a glade holds no trees at all
  return h > F.open && h > F.clump + (F.open - F.clump) * clearingAt(cx, cy, F);
}
function treeAt(cx, cy) {
  if (bareCell(cx, cy)) return null; // first: the cheapest test, and it empties about 1 cell in 7
  if (blasted.size && blasted.has(cx + ',' + cy)) return null; // rubble, not forest
  if (Math.abs(cx - START_CX) <= 1 && Math.abs(cy) <= 1) return null;
  if (isWater(cx, cy) || coveClear(cx, cy) || riverTree(cx, cy)) return null;
  if (isCliff(cx, cy)) return null;
  if (campClearing(cx, cy)) return null;
  const key = cx + ',' + cy;
  if (state.felled.has(key) || hillBare(cx, cy)) return null;
  const x = (cx + 0.2 + hash(cx, cy, 2) * 0.6) * CELL;
  const y = (cy + 0.2 + hash(cx, cy, 3) * 0.6) * CELL;
  if (dammed(x, y)) return null;
  return { key, cx, cy, x, y, t: treeKind(cx, cy) };
}

// ---------- hills ----------
// The owner's, 2027-01-01: hills for looks only, whatever stands on one is drawn higher; nothing in the rules asks for
// them. West small and frequent; north big; south (it had a few, they never read as hills), east and the home woods none. In
// ?godview only for now (&hills=0 there shows the land without them). Numbers, looks and places are proposals.
// A land is cut into squares of `tile` cells; `some` of them hold one hill, `R` cells from its middle to its foot and
// `H` px high. It lies wholly inside its square, land and open ground (no cliff, river or lake under any of it), on the spot of
// HILL_TRIES with the fewest trees, as a forest's crowns hide the ground.
const HILLS = !/[?&]hills=0\b/.test(location.search);
const HILL = { // shade: the shadow round its edge (rgb, and how strong at its darkest); light: what makes it lighter than the ground (rgb, and how much more of it this land needs: snow is nearly white already); tint: the same for the flat look
  N: { tile: 20, some: 0.75, R: [4.2, 5.8], H: [66, 92], sd: 400, shade: [84, 112, 150, 0.5], light: [255, 255, 255, 2.1], tint: [255, 255, 255] },
  W: { tile: 9, some: 0.8, R: [1.5, 2.3], H: [20, 31], sd: 420, shade: [48, 62, 20, 0.42], light: [226, 236, 140, 1], tint: [184, 222, 108] },
};
const HILL_TRIES = 14, HILL_FROM = 40, HILL_PX = 2; // none nearer the start than HILL_FROM cells; HILL_PX: world px to a pixel of its shading, at least (hillArt: more on a big hill, or working one out takes 150 ms and the game hitches)
const hillMemo = new Map();
// How a hill looks, tuned in hill-preview.html (change it there first). rim / top: how far in from its edge the shadow
// reaches on the dark side / the lit side, of the way to the middle; back: how strong the lit side's is, of the dark side's;
// fade: how it thins inward (1 evenly, more: sooner); dark: the whole shadow's strength; cast: px it spills out past the
// foot on the dark side; dir: which side is dark (degrees: 0 right, 90 the bottom, -90 the top); glow: how much lighter than the ground the hill is; full: how near its foot it is fully so; lean: how
// much less so on the dark side (below 0: on the other side, so it is brightest along the crest); soft: how gently the slope starts (0 a dome, steepest at its foot; 1 a swell); deep: its depth up the screen, of its width
// tall: times its height. Each land has its own
const HILL_LOOK = {}; for (const k in HILL) HILL_LOOK[k] = { rim: 0.4, top: 0.18, back: 0.22, fade: 2, dark: 1, cast: 0, soft: 0, deep: 1, glow: 0, full: 0.6, lean: 0.4, dir: 60, tall: 1,
  flat: 0, edge: -0.3, body: 0.35, lip: 0.1, cap: 0.25, capAt: 0.5, line1: 0, drop1: 0.05, wrap: 0.7, grad: 0, peak: 0.25, fall: 1.6, bare: 0, gap: 0, lit: 0, stump: 0, kit: 0, tsDark: 0.18, tsSize: 1, tsLong: 0 }; // flat 1: drawn as the trees are, see hillFlat
// the owner's, 2027-01-01 (kit is mine: what the trees on a slope wear. At 0.66 a beaver on top lost its job's colour)
Object.assign(HILL_LOOK.W, { flat: 1, cast: 2, bare: 1.3, gap: 4, lit: 0.66, stump: 0.66, kit: 0.4, tsDark: 0.18, tsSize: 0.6, tsLong: 1.1, line1: 0.2, drop1: 0.08, peak: 0.79, fall: 0.9, wrap: 0.55, body: 0.45, cap: 0.5, capAt: 0.6, edge: 0.15, lip: 0.19, dir: 70, deep: 0.5, tall: 1.3, soft: 0.3, grad: 0 });
Object.assign(HILL_LOOK.N, { flat: 1, cast: 2, bare: 0.5, gap: 4, lit: 0.7, stump: 0.7, kit: 0.4, tsDark: 0.18, tsSize: 0.6, tsLong: 1.1, line1: 0.26, drop1: 0.07, peak: 0.25, fall: 1.6, wrap: 0.55, body: 0.54, cap: 1, capAt: 0.6, edge: 0.1, lip: 0.19, dir: 70, deep: 0.5, tall: 1.15, soft: 0.4, grad: 0 });
const hillTop = h => h.H * HILL_LOOK[h.land].tall;
function hillLook(land, o) { Object.assign(HILL_LOOK[land], o); for (const h of hillMemo.values()) if (h && h.land === land) h.cv = null; bareMemo.clear(); godTiles.clear(); godTilePx = 0; }
// how far out from a hill's middle a place is: 1 at its foot
function hillR(h, x, y) {
  const dx = x - h.x, dy = (y - h.y) / HILL_LOOK[h.land].deep, c = Math.cos(h.turn), s = Math.sin(h.turn), u = (dx * c + dy * s) / h.st, w = (dy * c - dx * s) * h.st, q = Math.atan2(w, u);
  return Math.hypot(u, w) / (h.R * (1 + 0.07 * Math.sin(2 * q + h.a) + 0.05 * Math.sin(3 * q + h.b)));
}
// a hill's height (px) at a place
function hillRise(h, x, y) {
  const r = hillR(h, x, y);
  return r < 1 ? hillTop(h) * (1 - r * r) ** (1 + HILL_LOOK[h.land].soft) : 0;
}
function hillIn(land, tx, ty) {
  const key = land + tx + ',' + ty; let h = hillMemo.get(key);
  if (h !== undefined) return h;
  const Q = HILL[land], T = Q.tile; h = null;
  if (hash(tx, ty, Q.sd) < Q.some) {
    const R = lerp(Q.R[0], Q.R[1], hash(tx, ty, Q.sd + 1)), out = R * 1.28, room = T - 2 * out; let best = 0;
    tries: for (let i = 0; i < HILL_TRIES; i++) {
      const x = tx * T + out + room * hash(tx, ty * 31 + i, Q.sd + 2), y = ty * T + out + room * hash(tx, ty * 31 + i, Q.sd + 3);
      if (Math.hypot(x, y) < HILL_FROM || biome(Math.floor(x), Math.floor(y)).dir[land] < 0.9) continue;
      let n = 0, bare = 0;
      for (let cy = Math.floor(y - out); cy <= y + out; cy++) for (let cx = Math.floor(x - out); cx <= x + out; cx++) {
        if (Math.hypot(cx + 0.5 - x, cy + 0.5 - y) > out + 0.5) continue;
        if (riverD(cx, cy) < 3 || (WATERS && lakeAt(cx, cy)) || biome(cx, cy).dir[land] < 0.9 || rawCliff(cx, cy) >= 0) continue tries;
        n++; if (bareCell(cx, cy)) bare++;
      }
      const v = bare / n + 0.01;
      if (v > best) { best = v; h = { land, x: x * CELL, y: y * CELL, R: R * CELL, H: lerp(Q.H[0], Q.H[1], hash(tx, ty, Q.sd + 4)), st: 1 + 0.12 * hash(tx, ty, Q.sd + 5), turn: hash(tx, ty, Q.sd + 6) * 3.14, a: hash(tx, ty, Q.sd + 7) * 6.28, b: hash(tx, ty, Q.sd + 8) * 6.28, bare: bare / n, cv: null }; }
    }
  }
  if (hillMemo.size > 6000) hillMemo.clear();
  hillMemo.set(key, h);
  return h;
}
// Digging a canal through a hill or building a dam on one levels it, and none stands under a raven, a treasure or an
// animal friend: water and those lie flat. 1 a whole hill, 0 none; one in sight sinks over HILL_SINK secs
const HILL_SINK = 1.5;
function hillK(h) {
  const dams = allDams();
  if (h.wet !== canals.size || h.dams !== dams || h.soil !== huntCells) {
    const first = h.wet === undefined, out = h.R * 1.3; h.wet = canals.size; h.dams = dams; h.soil = huntCells;
    if (!h.flat) cells: for (let cy = Math.floor((h.y - out) / CELL); cy * CELL < h.y + out; cy++) for (let cx = Math.floor((h.x - out) / CELL); cx * CELL < h.x + out; cx++) {
      if (!isWater(cx, cy) && !(huntCells && huntCells.has(cx * 100003 + cy))) continue;
      const qx = Math.max(cx * CELL, Math.min(h.x, (cx + 1) * CELL)), qy = Math.max(cy * CELL, Math.min(h.y, (cy + 1) * CELL)); // the cell's nearest point to its middle
      if (hillRise(h, qx, qy) > 0) { h.flat = true; h.t0 = first ? -99 : now; break cells; }
    }
  }
  return h.flat ? 1 - smooth((now - h.t0) / HILL_SINK) : 1;
}
// draw something that stands at x, y: higher, if that is on a hill. Everything drawn in the world goes through this, or takes hillH off its y
function raised(x, y, f) {
  const up = hillH(x, y);
  if (!up) { f(); return; }
  ctx.translate(0, -up); f(); ctx.translate(0, up);
}
// a straight line over the ground, following its rise (the path so far goes on to it)
function groundLine(ax, ay, bx, by, n = 14) { for (let i = 0; i <= n; i++) { const x = ax + (bx - ax) * i / n, y = ay + (by - ay) * i / n; ctx.lineTo(x, y - hillH(x, y)); } }
// how much higher (px) whatever stands at x, y is drawn
function hillH(x, y) {
  if (!HILLS) return 0;
  if (Math.hypot(x, y) < (HILL_FROM - 8) * CELL) return 0;
  for (const land in HILL) {
    const T = HILL[land].tile * CELL, h = hillIn(land, Math.floor(x / T), Math.floor(y / T));
    if (h && Math.abs(x - h.x) < h.R * 1.3 && Math.abs(y - h.y) < h.R * 1.3) { const up = hillRise(h, x, y); return up && up * hillK(h); }
  }
  return 0;
}
// a hill as it is seen: the plain ground with one shadow round its edge, mostly on the side away from the light (bottom
// right), clean at the foot and fading inward (the owner's; lit tops and bands of shade were "too complicated"). Painted
// once; each pixel is the bit of ground that is drawn there once raised
function hillArt(h) {
  const q = HILL[h.land].shade, lt = HILL[h.land].light, K = HILL_LOOK[h.land], top = hillTop(h), ax = Math.cos(K.dir * Math.PI / 180), ay = Math.sin(K.dir * Math.PI / 180), out = h.out = h.R * 1.3 + K.cast, P = h.px = Math.max(HILL_PX, h.R / 50), n = Math.ceil(out * 2 / P), c = document.createElement('canvas'); c.width = n; c.height = n + Math.ceil(top / P);
  const g = c.getContext('2d'), img = g.createImageData(c.width, c.height);
  for (let j = 0; j < c.height; j++) for (let i = 0; i < n; i++) {
    const x = h.x - out + (i + 0.5) * P, Y = h.y - out - top + (j + 0.5) * P;
    let y = Y, hi = Y + top; // the ground seen here lies between: halved down to it (stepping toward it swung about on a steep front and left a smudge)
    for (let k = 0; k < 8; k++) { const m = (y + hi) / 2; if (m - hillRise(h, x, m) < Y) y = m; else hi = m; }
    const r = hillR(h, x, y), d = Math.hypot(x - h.x, y - h.y) || 1, away = ((x - h.x) * ax + (y - h.y) * ay) / d; // away: 1 straight away from the light, -1 toward it
    const side = smooth((away + 0.5) / 1.4), px = (1 - r) * h.R; // px: how far inside the foot
    const spill = K.cast && Math.max(P, K.cast * lerp(0.25, 1, side)); // (little on the lit side, or it shows as a halo)
    const a = r < 1 ? clamp01(1 - (1 - r) / lerp(K.top, K.rim, side)) ** K.fade * (spill ? 1 : clamp01(px / 3)) : spill ? clamp01(1 + px / spill) ** 2 : 0;
    const dark = Math.min(1, q[3] * K.dark) * lerp(K.back, 1, side) * a; // the shadow lies over the light
    const s1 = smooth((away * r + 0.5) / 1.4), even = K.lean < 0 ? 1 + K.lean * (1 - s1) : 1 - K.lean * s1;
    const lit = r < 1 ? Math.min(1, K.glow * lt[3]) * smooth((1 - r) / Math.max(0.03, 1 - K.full)) * even * (1 - dark) : 0, A = dark + lit;
    const o = (j * n + i) * 4; if (A > 0) for (let k = 0; k < 3; k++) img.data[o + k] = (q[k] * dark + lt[k] * lit) / A;
    img.data[o + 3] = 255 * A;
  }
  g.putImageData(img, 0, 0);
  return c;
}
// The same hill drawn as the trees are (the owner's, 2027-01-01: shadows and gradients look too real beside them): three
// flat shapes with crisp edges, in shades of the ground. The whole hill (`edge`: below 0 darker than the ground, above
// lighter), the body, smaller by `lip` and pushed away from the dark side (`body`: how light), and a cap `capAt` its size (`cap`).
// Under it a ring of shadow that lifts it off the ground (`line1`: how dark), `drop1` of its width thick at the bottom,
// thinning all the way round to nothing at the top (`wrap`: how much is left at the sides; ending there, it made a plateau).
// `grad` 1: in place of a flat band it fades outward, a real shadow, from twice as dark and reaching twice as far, but
// never darker than `peak`, or it draws a hard line where it stops at the hill (levelled off gently; the fainter part is left as it is);
// `fall`: how fast it fades outward (1 evenly, more: sooner, less: it stays dark longer)
const HILL_FADE = 16; // thin layers, the widest first, that make up the fading shadow
function hillFlat(h) {
  const K = HILL_LOOK[h.land], N = 64, mid = hillTop(h) * 0.4, far = new Array(N).fill(0), c = Math.cos(h.turn), s = Math.sin(h.turn);
  // its outline as seen, raised: the farthest any of its ground is drawn, each way from its middle
  for (let i = 0; i < 360; i++) {
    const q = i * Math.PI / 180, R = h.R * (1 + 0.07 * Math.sin(2 * q + h.a) + 0.05 * Math.sin(3 * q + h.b)), u = Math.cos(q) * R * h.st, w = Math.sin(q) * R / h.st, X = u * c - w * s, Y = (u * s + w * c) * K.deep;
    for (let r = 1; r > 0.1; r -= 0.04) {
      const x = X * r, y = Y * r - hillTop(h) * (1 - r * r) ** (1 + K.soft) + mid, b = Math.round((Math.atan2(y, x) / (2 * Math.PI) + 1) * N) % N;
      far[b] = Math.max(far[b], Math.hypot(x, y));
    }
  }
  const at = (i, k, o, d = 0) => { const q = i * 2 * Math.PI / N, f = (far[(i + N - 1) % N] + 2 * far[i % N] + far[(i + 1) % N]) / 4 + d * h.R * ((1 + Math.cos(q - K.dir * Math.PI / 180)) / 2) ** lerp(3, 0.4, K.wrap); return [o[0] + Math.cos(q) * f * k, o[1] + Math.sin(q) * f * k]; };
  const shape = (k, o, d) => { // rounded through the middles of its sides
    const p = new Path2D(); let a = at(0, k, o, d), b = at(1, k, o, d); p.moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    for (let i = 1; i <= N; i++) { a = b; b = at(i + 1, k, o, d); p.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); }
    return p;
  };
  // smaller ones sit toward the edge facing the light: the body against it, the cap a little in from it
  const q = (K.dir + 180) * Math.PI / 180, lit = at(Math.round((q / (2 * Math.PI) + 1) * N) % N, 1, [0, 0]), in1 = 1 - K.lip, k2 = in1 * K.capAt, to = k => [lit[0] * k, lit[1] * k];
  const e = shape(1, [0, 0]), out = new Path2D(); out.rect(-h.R * 2, -h.R * 2, h.R * 4, h.R * 4); out.addPath(e);
  // is a place on the screen (raised already) inside one of them: its size, and where its middle is
  const has = (k, o, x, y) => { const dx = x - h.x - o[0], dy = y - h.y + mid - o[1], i = Math.round((Math.atan2(dy, dx) / (2 * Math.PI) + 1) * N) % N, p = at(i, k, [0, 0]); return Math.hypot(dx, dy) < Math.hypot(p[0], p[1]); };
  const oB = to(K.lip * 0.9), oC = to((1 - k2) * 0.72);
  const line = d => Array.from({ length: N + 1 }, (_, i) => at(i, 1, [0, 0], d)), rims = [line(0), line(K.drop1 * (K.grad ? 2 : 1))];
  const away = (x, y, out) => { // px from its edge as seen (out: from its shadow's outer one), below 0 inside it
    const rim = rims[out ? 1 : 0], r = (Math.atan2(y - h.y + mid, x - h.x) / (2 * Math.PI) + 1) * N % N, a = rim[Math.floor(r)], b = rim[Math.floor(r) + 1];
    const u = x - h.x, w = y - h.y + mid; let d = 1e9;
    for (let i = 0; i < N; i++) { const [ax, ay] = rim[i], bx = rim[i + 1][0] - ax, by = rim[i + 1][1] - ay, k = Math.max(0, Math.min(1, ((u - ax) * bx + (w - ay) * by) / (bx * bx + by * by))); d = Math.min(d, Math.hypot(u - ax - bx * k, w - ay - by * k)); }
    return Math.hypot(u, w) < lerp(Math.hypot(...a), Math.hypot(...b), r % 1) ? -d : d;
  };
  return { away, inCap: (x, y, s = 1) => has(k2 * s, oC, x, y), inBody: (x, y) => has(in1, oB, x, y), y: h.y - mid, out, line1: shape(1, [0, 0], K.drop1), fade: K.grad ? Array.from({ length: HILL_FADE }, (_, i) => shape(1, [0, 0], K.drop1 * 2 * (1 - i / HILL_FADE))) : null, edge: shape(1, [0, 0]), body: shape(in1, to(K.lip * 0.9)), cap: shape(k2, to((1 - k2) * 0.72)) };
}
// TREES ON A HILL (the owner saw that a wooded one looks flat): its crowns hide the shades that make it a hill.
// `bare`: no tree stands on its light top, nor in front of it with its crown over it (1 the top as drawn, more: wider). 
// `gap`: nor does a trunk grow out of its ring of shadow, or within this many px of it on either side (the owner's; a crown may
// well overlap it. 40 px, a kit's length, was too large), nor on the ground hidden right behind it, where it would look stuck on the hill.
// These two are the one thing about a hill that touches play: those trees' wood is gone.
// `lit`: trees grow lighter up it, in the steps its ground does.
// `stump`: their stumps, the same way; `kit`: beavers, evenly as they climb rather than in steps, or they would blink.
// `tsDark`, `tsSize`, `tsLong`: their shadows there: how dark, how big (1 as on flat ground), and how far they stretch down the hill, to its dark side
// (in crown widths). All only with the flat look
function hillAt(x, y) {
  if (!HILLS || Math.hypot(x, y) < (HILL_FROM - 8) * CELL) return null;
  for (const land in HILL) {
    const K = HILL_LOOK[land]; if (!K.flat) continue;
    const T = HILL[land].tile * CELL, h = hillIn(land, Math.floor(x / T), Math.floor(y / T));
    if (h && Math.abs(x - h.x) < h.R * 1.4 && Math.abs(y - h.y) < h.R * 1.4) return h;
  }
  return null;
}
const bareMemo = new Map(), GAP_MAX = 110;
function hillBare(cx, cy) {
  if (!HILLS || Math.hypot(cx, cy) < HILL_FROM - 10) return false;
  const key = cx * 100003 + cy; let v = bareMemo.get(key);
  if (v === undefined) { if (bareMemo.size > 60000) bareMemo.clear(); bareMemo.set(key, v = bareRule(cx, cy)); }
  return v;
}
function bareRule(cx, cy) {
  const x = (cx + 0.2 + hash(cx, cy, 2) * 0.6) * CELL, y = (cy + 0.2 + hash(cx, cy, 3) * 0.6) * CELL;
  for (const land in HILL) {
    const K = HILL_LOOK[land], T = HILL[land].tile * CELL; if (!K.flat) continue;
    // (a hill's ring may reach into the next square)
    for (let ty = Math.floor((y - GAP_MAX) / T); ty * T < y + GAP_MAX; ty++) for (let tx = Math.floor((x - GAP_MAX) / T); tx * T < x + GAP_MAX; tx++) {
      const h = hillIn(land, tx, ty); if (!h || Math.abs(x - h.x) > h.R * 1.4 + GAP_MAX || Math.abs(y - h.y) > h.R * 1.4 + GAP_MAX) continue;
      const f = h.cv || (h.cv = hillFlat(h)), P = TYPES[treeKind(cx, cy)], rise = hillRise(h, x, y), up = y - rise;
      if (K.bare && (f.inCap(x, up, K.bare) || f.inCap(x, up - P.r * 1.7, K.bare))) return true; // (its trunk, the middle of its crown)
      const room = K.gap + P.tw / 2; if (f.away(x, up, true) < room && (f.away(x, up) > -room || !rise)) return true;
    }
  }
  return false;
}
function treeShadow(t, R) {
  const h = hillAt(t.x, t.y), K = h && HILL_LOOK[h.land], k = h && hillRise(h, t.x, t.y) ? hillK(h) : 0;
  if (!k) { shadow(t.x + 4, t.y, R * 0.8, R * 0.35, 0.18); return; }
  const z = lerp(1, K.tsSize, k), q = K.dir * Math.PI / 180, far = K.tsLong * k * R, a = Math.cos(q) * far, b = Math.sin(q) * far * 0.6, w = R * 0.8 * z, v = R * 0.35 * z; // (0.6: the ground is seen at a slant)
  ctx.fillStyle = `rgba(0,0,0,${lerp(0.18, K.tsDark, k)})`; ctx.beginPath();
  if (!far) ctx.ellipse(t.x + 4, t.y, w, v, 0, 0, 7);
  else { // the same oval drawn out from the trunk: its two halves and the sides between them
    const g = Math.atan2(b / v, a / w); // where the sides touch the oval
    ctx.ellipse(t.x + 4, t.y, w, v, 0, g + Math.PI / 2, g + Math.PI * 1.5); ctx.ellipse(t.x + 4 + a, t.y + b, w, v, 0, g - Math.PI / 2, g + Math.PI / 2);
  }
  ctx.fill();
}
const HILL_SUN = { N: '#ffffff', W: '#fff3b0' }, litMemo = new WeakMap(); // what a tree lightens toward
function hillLit(t, T, what = 'lit') {
  const h = hillAt(t.x, t.y), K = h && HILL_LOOK[h.land];
  if (!h || !K[what]) return T;
  const r = hillRise(h, t.x, t.y); if (!r) return T;
  const f = h.cv || (h.cv = hillFlat(h)), y = t.y - r, v = Math.round(K[what] * (f.inCap(t.x, y) ? 1 : f.inBody(t.x, y) ? 0.6 : 0.25) * hillK(h) * 50) / 50;
  if (!v) return T;
  let m = litMemo.get(T); if (!m) litMemo.set(T, m = {});
  const k = h.land + v, c = HILL_SUN[h.land];
  return m[k] || (m[k] = { ...T, leaf: mixHex(T.leaf, c, v), dark: mixHex(T.dark, c, v), mid: mixHex(T.mid || mixHex(T.dark, T.leaf, 0.5), c, v), bark: mixHex(T.bark || '#6b4423', c, v * 0.5), cut: mixHex('#e8c48a', c, v) });
}
// A body on a hill (beaver, enemy, animal) is drawn on a small canvas first and lightened there as one. Its shadow (shadow())
// goes straight onto the ground, and its health bar and level (hpBar, foeBar) over it after, so neither is lightened.
// `H`: room for it, px each way from its feet. Whatever flies is left as it is
const LIT_MAX = 300, litCv = document.createElement('canvas'), litC = litCv.getContext('2d'); litCv.width = litCv.height = LIT_MAX * 4;
let litMain = null, litBack = null, litAfter = [];
function kitLight(b) { const h = hillAt(b.x, b.y), v = h ? HILL_LOOK[h.land].kit : 0; return v ? v * hillRise(h, b.x, b.y) / hillTop(h) * hillK(h) : 0; }
function onHill(e, H, f) {
  const v = ctx === litC ? 0 : kitLight(e);
  if (v < 0.01) { f(); return; }
  const main = ctx, { x, y } = e, c = HILL_SUN[hillAt(x, y).land], px = H * 4;
  litC.setTransform(1, 0, 0, 1, 0, 0); litC.globalCompositeOperation = 'source-over'; litC.globalAlpha = 1; litC.clearRect(0, 0, px, px); litC.setTransform(2, 0, 0, 2, (H - x) * 2, (H - y) * 2);
  litMain = main; litBack = litC.getTransform().inverse(); litAfter = []; ctx = litC;
  try { f(); } finally { ctx = main; }
  litC.setTransform(1, 0, 0, 1, 0, 0); litC.globalCompositeOperation = 'source-atop'; litC.globalAlpha = v; litC.fillStyle = c; litC.fillRect(0, 0, px, px);
  ctx.drawImage(litCv, 0, 0, px, px, x - H, y - H, H * 2, H * 2);
  for (const g of litAfter) g();
}
function drawHillFlat(h, k) {
  const K = HILL_LOOK[h.land], { shade: q, tint: lt } = HILL[h.land], rgb = c => `rgb(${c[0]},${c[1]},${c[2]})`, f = h.cv, fill = (p, c, a) => { if (a > 0) { ctx.globalAlpha = Math.min(1, a) * k; ctx.fillStyle = c; ctx.fill(p); } };
  ctx.save(); ctx.translate(h.x, f.y);
  ctx.save(); ctx.clip(f.out, 'evenodd');
  if (f.fade) { let was = 0; f.fade.forEach((p, i) => { const a = Math.min(0.95, K.line1 * 2) * ((i + 1) / HILL_FADE) ** K.fall, now = a && K.peak && a / (1 + (a / K.peak) ** 4) ** 0.25; fill(p, rgb(q), 1 - (1 - now) / (1 - was)); was = now; }); }
  else fill(f.line1, rgb(q), K.line1);
  ctx.restore(); // (only outside the hill, whose shades are see-through)
  fill(f.edge, rgb(K.edge < 0 ? q : lt), K.edge < 0 ? -K.edge : K.edge);
  fill(f.body, rgb(lt), K.body); fill(f.cap, rgb(lt), K.cap);
  ctx.restore();
}
function drawHills(x0, y0, x1, y1) { // world px
  if (!HILLS) return;
  for (const land in HILL) {
    const T = HILL[land].tile * CELL;
    for (let ty = Math.floor(y0 / T); ty * T < y1 + 80; ty++) for (let tx = Math.floor(x0 / T); tx * T < x1; tx++) {
      const h = hillIn(land, tx, ty), out = h && h.R * 1.3 + HILL_LOOK[land].cast;
      if (!h || h.x + out < x0 || h.x - out > x1 || h.y + out < y0 || h.y - out - hillTop(h) > y1) continue;
      const k = hillK(h); if (k <= 0) continue;
      if (HILL_LOOK[land].flat) { h.cv = h.cv || hillFlat(h); drawHillFlat(h, k); continue; }
      h.cv = h.cv || hillArt(h);
      ctx.globalAlpha = k; ctx.drawImage(h.cv, h.x - h.out, h.y - h.out - hillTop(h), h.cv.width * h.px, h.cv.height * h.px);
    }
  }
  ctx.globalAlpha = 1;
}

// ---------- state ----------
// Kits do everything: you only lead. Four jobs: workers, two kinds of fighter (warriors up close, archers from
// range) and demolition beavers (dynamite for cliffs), each with long upgrade tracks.
// A track's level l is the number of upgrades bought. Every TIER_N levels is a new tier: a better hand tool.
// Every ladder is the same shape: 10 tiers of 5 levels, all bought with wood (the owner's, 2026-12-18; it was 7
// tiers with 6 and 7 locked for resources to come). `p0` is the ladder's base price: see trackCost.
// A tier is its tool plus TIER_L (5) levels bought on top of it: a new tier starts at 0/5 (the owner's call: the
// tier-up must not hand out a level), so a tier is TIER_N (6) values of l.
const TIER_L = 5, TIER_N = TIER_L + 1, WOOD_TIERS = 10; // every tier of every ladder is bought with wood now (the owner's, 2026-12-18: 10 tiers on every ladder; it was 7, the first 5 for wood)
const LOOK_T = T => Math.min(T, 6); // the tools drawn on a beaver stop at the seventh tier's look
const TRACKS = [
  // p0 is the ladder's base price (see trackCost): Chop's is the owner's, 100, so its levels go 120, 140 ... and the
  // step to tier 2 is 1,000. The other ladders' p0 is what their first level cost before the linear ladders (mine).
  // Every ladder has 10 tiers, all bought with wood (the owner's, 2026-12-18). Every name past the seventh tier
  // (and the Health ladder's past the third) is mine; on the beaver those tiers look like the seventh.
  { id: 'chop', job: 'worker', ic: '🪓', nm: 'Chop', p0: 100, st: 100,
    tiers: [['🦷', 'Teeth'], ['🪨', 'Flint hatchet'], ['🪓', 'Bronze axe'], ['🪓', 'Iron axe'], ['🪚', 'Bow saw'], ['🪚', 'Crosscut saw'], ['⚙️', 'Chainsaw'],
      ['⚙️', 'Pro chainsaw'], ['⚙️', 'Twin chainsaw'], ['🔥', 'Hot saw']] },
  { id: 'haul', job: 'worker', ic: '🧺', nm: 'Haul', p0: 100, st: 100,
    tiers: [['👝', 'Cheek pouch'], ['🧺', 'Bark basket'], ['🎒', 'Pack frame'], ['🪵', 'Travois'], ['🛒', 'Wheelbarrow'], ['🛞', 'Hand cart'], ['🛷', 'Log cart'], ['🛞', 'Wagon'], ['🛞', 'Big wagon'], ['🛞', 'Freight wagon']] },
  // The fighters' four ladders follow Chop's staircase from a base of 200 (the owner's): the same steps, 100 higher.
  { id: 'arms', job: 'warrior', ic: '🗡️', nm: 'Weapon', p0: 500, st: 200,
    tiers: [['🥢', 'Sharpened stick'], ['🗡️', 'Wooden spear'], ['🗡️', 'Flint spear'], ['🔱', 'Bronze spear'], ['🔱', 'Iron pike'], ['⚔️', 'Steel pike'], ['🪓', 'Halberd'], ['⚔️', 'Glaive'], ['🔱', 'Steel trident'], ['🪓', 'Great halberd']] },
  { id: 'armor', job: 'warrior', ic: '🛡️', nm: 'Armor', p0: 500, st: 200,
    tiers: [['🧥', 'Fur'], ['🦺', 'Hide vest'], ['🪵', 'Bark plate'], ['🥋', 'Boiled leather'], ['🔶', 'Bronze scale'], ['⛓️', 'Iron scale'], ['🛡️', 'Steel plate'], ['🛡️', 'Full plate'], ['🛡️', 'Knight plate'], ['🛡️', 'Tower plate']] },
  // archers: the same prices as the warriors' two tracks
  { id: 'bow', job: 'archer', ic: '🏹', nm: 'Weapon', p0: 500, st: 200,
    tiers: [['🪨', 'Sling'], ['🏹', 'Short bow'], ['🏹', 'Hunting bow'], ['🏹', 'Recurve bow'], ['🎯', 'Longbow'], ['🎯', 'Crossbow'], ['🎯', 'Arbalest'], ['🎯', 'Repeating crossbow'], ['🎯', 'Composite bow'], ['🎯', 'Great arbalest']] },
  { id: 'garb', job: 'archer', ic: '🧣', nm: 'Armor', p0: 500, st: 200,
    tiers: [['🍃', 'Leaf cloak'], ['🧣', 'Fur hood'], ['🥋', 'Padded jerkin'], ['🧤', 'Leather jerkin'], ['📌', 'Studded leather'], ['🦺', 'Brigandine'], ['🪶', 'Feather mantle'], ['🪶', 'Ranger cloak'], ['🪶', 'Shadow cloak'], ['🪶', 'Eagle mantle']] },
  // demolition beavers: one track. Only they break cliffs: the workers' Rock track (picks, hammers, drills) and
  // their chipping were removed when the owner asked for cliffs to be the demolition beavers' job alone.
  { id: 'blast', job: 'demo', ic: '🧨', nm: 'Blast', p0: 100, st: 100, // Chop's prices (the owner's)
    tiers: [['🧨', 'Small dynamite'], ['🧱', 'TNT'], ['🛢️', 'Powder keg'], ['🧪', 'Nitro barrel'], ['💣', 'Mega bomb'], ['🚀', 'Rocket charge'], ['☄️', 'Mountain breaker'], ['🧨', 'Shaped charge'], ['💥', 'Quake charge'], ['☄️', 'Meteor charge']] },
  // healers: one track, at the fighters' prices (see healHp and healN)
  { id: 'bless', job: 'healer', ic: '✨', nm: 'Blessing', p0: 500, st: 200,
    tiers: [['🌱', 'Twig wand'], ['🌿', 'Herb wand'], ['🕯️', 'Candle wand'], ['🔔', 'Bell wand'], ['🔮', 'Crystal wand'], ['⚜️', 'Golden wand'], ['☀️', 'Sun wand'], ['🌙', 'Moon wand'], ['⭐', 'Star wand'], ['🌈', 'Rainbow wand']] },
  // stalkers: one track, at the fighters' prices (see stabDmg)
  { id: 'stab', job: 'stalker', ic: '🗡️', nm: 'Daggers', p0: 500, st: 200,
    tiers: [['🦴', 'Bone shiv'], ['🔪', 'Flint knife'], ['🗡️', 'Bronze dagger'], ['🗡️', 'Iron dagger'], ['🗡️', 'Steel dagger'], ['⚔️', 'Curved blade'], ['🌑', 'Shadow blade'], ['🌙', 'Moon blade'], ['🦇', 'Night fang'], ['🔮', 'Void blade']] },
];
// number keys: the dam keeps 6, where it has always been; the archers' tracks come after it. 3 was the workers'
// Rock track; Blast took its place (the key that breaks cliffs), so 9 is unused
const HOTKEYS = ['chop', 'haul', 'blast', 'arms', 'armor', 'dam', 'bow', 'garb', 'heart', 'coat']; // the tenth is the 0 key
const keyOf = id => (HOTKEYS.indexOf(id) + 1) % 10;
const TR = Object.fromEntries(TRACKS.map(t => [t.id, t]));
const woodTiers = id => Math.min(TR[id].tiers.length, WOOD_TIERS); // how many of a ladder's tiers wood buys
const trackMax = id => woodTiers(id) * TIER_N - 1;  // the last level you can buy: the last wood tier, 5/5
const tierOf = (id, l = state.lv[id]) => Math.floor(l / TIER_N);
const stepOf = (id, l = state.lv[id]) => l % TIER_N;
const isTierUp = (id, l = state.lv[id]) => l % TIER_N === TIER_L && l < trackMax(id); // the next upgrade is a new tier
// THE LINEAR LADDERS (the owner's, 2026-12-18).
//   benefit: on most ladders a level adds LAD_LV (20%) of the ladder's base and a tier-up adds LAD_TIER (50%) of it,
//            so at tier T (0-based), level s it is base x ladX = base x (1 + 0.2 x (5T + s) + 0.5T). Chop has
//            the owner's own steps instead, +1 damage a level and +4 a tier-up (the fighters' four have theirs, see THE ANCHOR), so
//            Chop (base 10) goes 10, 11 ... 15, then 19 ... 24, then 28 ... up to 91 ... 96 at tier 10.
//   price:   tier T (1-based) has a base price of p0 x T; its levels cost that plus 10% of it each (LAD_PRICE), so
//            1.1, 1.2 ... 1.5 x it, and the tier-up costs TIER_X (5 then, 4 now) times the level before it. Chop (p0 100): 110,
//            120, 130, 140, 150, tier 2 750, 220, 240 ... 300, tier 3 1,500, 330 ... 450, tier 4 2,250 ...
const LAD_LV = 0.2, LAD_TIER = 0.5, LAD_PRICE = 0.1, TIER_X = 4; // TIER_X: the owner's, 2026-12-21 (5 before): a tier-up is worth 4 levels, so it costs 4
const lvBought = l => Math.floor(l / TIER_N) * TIER_L + l % TIER_N;        // levels bought on the ladder so far (tier-ups not counted)
const ladX = l => 1 + LAD_LV * lvBought(l) + LAD_TIER * Math.floor(l / TIER_N);
const ladAdd = (l, lv, tier) => lv * lvBought(l) + tier * Math.floor(l / TIER_N); // what a ladder's fixed steps have added by level l
// PRICES (the owner's, 2026-12-19): tier T (1-based) has a base of pb x T; in tier 1 each level adds LAD_PRICE (10%)
// of it (an intro price), from tier 2 on LAD_PRICE2 (20%). No ladder uses it now (Blast was the last, until later on
// 2026-12-19): every ladder is on the staircase below. It stays as levelCost's fallback.
// (p0 stays on every ladder only because old-save refunds read it.)
const LAD_PRICE2 = 0.2;
// THE STAIRCASE (the owner's, 2026-12-19, for every ladder, which all give st; Blast joined later the same day): the 50 levels are one
// staircase from the base st, each level costing the last plus LAD_STAIR (30) times its tier (1-based), so a new
// tier's first level is always one step above the last tier's fifth. Chop and Haul (st 100): 130, 160 ... 250, tool
// 1,000, then 310, 370 ... 550, tool 2,200, then 640 ... 1,000 ... up to 7,150 ... 8,350 at tier 10; 256,100 a ladder.
// Blast (st 100) is the same.
// The fighters' (st 200) take the same steps, 100 higher: 230 ... 350, tool 1,400 ... 264,700 a ladder. Tier k, level
// s, in closed form: st + LAD_STAIR x (5 x k(k-1)/2 + k x s). (Before it, Chop and the fighters' had tier T start at
// 100 x T, +20% of it a level: 79,000 a ladder.)
const LAD_STAIR = 30; // the owner's, 2026-12-30 (35 from 2026-12-26, 30 before)
const levelCost = (id, T, s) => { const R = TR[id], k = T + 1; if (R.st) return R.st + LAD_STAIR * (5 * k * (k - 1) / 2 + k * s); return (R.pb || R.p0) * (T + 1) * (1 + (T > 0 ? LAD_PRICE2 : (R.t1 || LAD_PRICE)) * s); }; // the s-th level (1 to 5) of tier T (0-based)
const tierUpCost = (id, T) => TIER_X * levelCost(id, T, TIER_L);           // from tier T (0-based) into the next: TIER_X x the level before it
const trackCost = (id, l = state.lv[id]) => Math.round(isTierUp(id, l) ? tierUpCost(id, tierOf(id, l)) : levelCost(id, tierOf(id, l), stepOf(id, l) + 1));
// A NEW TOOL COSTS GEMS TOO, FROM TIER 3 ON, on every ladder, on top of its wood (the owner's, 2026-12-26): tiers 3 to
// 10 cost TIER_GEMS 15, 25, 40, 60, 85, 115, 150, 190 (680 a ladder). The levels inside a tier are wood only.
const TIER_GEMS = [0, 0, 15, 25, 40, 60, 85, 115, 150, 190]; // by the tier bought into (0-based)
const trackGems = (id, l = state.lv[id]) => isTierUp(id, l) ? TIER_GEMS[tierOf(id, l) + 1] : 0;
const UP_X = 1.25; // only load()'s refunds for very old saves read it now
const handLv = (id, l = state.lv[id]) => Math.min(l, trackMax(id));
// Workers' health (the owner's, 2026-12-22): not a ladder but COAT_N (10) levels, each adding COAT_ADD (50) health.
// The first costs COAT_COST (1,000) and each after COAT_STEP (500) more: 1,000, 1,500 ... 5,500 (32,500 in all), so
// 100 -> 600. (Before: 7 of +100 at 2,000 x its number, 56,000 in all, to 800; load() converts those, save v11.)
// It is in UPS (bought with buy()), shown in the Workers section. state.lv.coat = how many are bought.
const W_HP = 100, COAT_N = 10, COAT_ADD = 50, COAT_COST = 1000, COAT_STEP = 500;
const workerHp = (l = state.lv.coat) => W_HP + COAT_ADD * Math.min(l, COAT_N); // W_HP is BUDDY_HP
const coatCost = l => COAT_COST + COAT_STEP * l;
// Chop: [damage a swing, seconds a swing, trees a swing]. Damage is CHOP_DMG (10, the owner's base), +1 a level and +5 a tier.
const CHOP_DMG = 10, CHOP_CD = 0.45;
const chopHand = (l = state.lv.chop) => ({ dmg: CHOP_DMG + ladAdd(handLv('chop', l), 1, 4), cd: CHOP_CD, n: 1 }); // +1 a level, +4 a tier (the owner's, 2026-12-20; was +5)
const kitDmg = l => chopHand(l).dmg;
const timberChance = () => 0.03 * tierOf('chop');                             // a felled tree knocks the next one over: 3% a Chop tier
// Haul: what one worker carries, HAUL (20), +HAUL_LV (3) a level and 4 levels' worth (12) a tier-up: 20 ... 35, 47 ... 62,
// 74 ... 89, up to 263 ... 278 (all the owner's, 2026-12-22; it was 10, +2 and +10).
const HAUL = 20, HAUL_LV = 3;
const kitCap = (l = state.lv.haul) => HAUL + ladAdd(handLv('haul', l), HAUL_LV, 4 * HAUL_LV);
// The haul: a worker with a full load goes to the dam, and comes back to the crew after dumping it, at HAUL_SPEED,
// by age (kits, teens, adults), the same both ways. There is no slowdown for the load any
// more (BURDEN, the wheelbarrow's "half the slowdown" and the separate RETURN_X speeds were removed: the owner
// wanted drop-offs and returns fast and equal, for more action).
const HAUL_SPEED = [300, 350, 430]; // px/s by age, to the dam and back: the kit's 300 is the owner's (2026-12-21, was 260); teen and adult are what the old 2 / 2.5 x a kit's 173 gave
// Blast: cliff damage one throw does, × the thrower's age: BLAST_DMG (10, the owner's), +1 a level and +5 a tier as
// Chop (10 -> 105). A low block has CLIFF_HP 400.
// Each tool blasts one more block (the owner's, 2026-12-26; it replaced a spill into the blocks beside): at tier T a
// throw does its full damage to the block it hits and to the T - 1 nearest to that one within BLAST_NEAR cells. What
// a throw has left over when a block breaks is lost.
const BLAST_DMG = 10, BLAST_NEAR = 3;
const blastBlocks = (l = state.lv.blast) => 1 + Math.floor(handLv('blast', l) / TIER_N);
const demoDmg = (l = state.lv.blast) => BLAST_DMG + ladAdd(handLv('blast', l), 1, 4);
const fmtT = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`; // seconds as m:ss, rounded down (countdowns)
// Your own health (the owner's upgrade, the leader's only one; 2026-12-18): HEART_N 10 levels, each adding
// HEART_ADD 50 to your MAX_HP (200 → 700), the first costing HEART_COST 1,000 and each after 1,000 more
// (1,000, 2,000 ... 10,000; 55,000 in all). state.lv.heart = levels bought (0 to 10), saved with the other levels.
// (It was 5 tiers, each doubling your health and costing 3x the last.)
const HEART_N = 10, HEART_ADD = 50, HEART_COST = 1000, HEART_TIERS = HEART_N + 1;
const maxHp = (l = state.lv.heart) => MAX_HP + HEART_ADD * Math.min(l, HEART_N); // your top health
const heartCost = l => HEART_COST * (l + 1);
// Upgrades that aren't a kit track: the dam you stand in, and your own health (the old Zoomies speed upgrade is gone, see SPEED)
const UPS = [
  { id: 'dam',    ic: '🏗️', nm: 'Grow the Dam',  ds: l => `This dam: +${POP_PER} population`, max: 9999 }, // its price: damGrowCost
  { id: 'coat',   ic: '🧥', nm: 'Worker Health', ds: l => `Workers ${fmt(workerHp(l))} HP → ${fmt(workerHp(l + 1))} HP`, max: COAT_N },
  { id: 'heart',  ic: '❤️', nm: 'Your Health',   ds: l => `${fmt(maxHp(l))} HP → ${fmt(maxHp(l + 1))} HP`, max: HEART_N },
];
const dmgStr = d => d < 100 ? d.toFixed(1) : fmt(d);
// Family: a bigger dam means a bigger pond and room for more beavers (like AoE houses).
// Room in the family: POP_BASE (3; 4 until the owner's cut, 2026-12-20) to begin with, POP_DAM (2, the owner's, 2026-12-22; 3 and 4 before) for every dam you build, and POP_PER (1) for every Grow
// at any dam. It was 2 + 6 a level; the owner cut it because a family grew far faster than the tools could matter
// (15 workers in 5 minutes). A Grow gave 4 until the owner halved it: a new dam plus its first Grow was 8 beavers in an instant.
const POP_BASE = 3, POP_DAM = 2, POP_PER = 1; // a Grow gives 1 (the owner's, 2026-12-19; it was 2)
const popCap = () => POP_BASE + state.lv.dam * POP_PER + outposts.reduce((n, o) => n + POP_DAM + (o.lv - 1) * POP_PER, 0);
// Fighters. Enemies don't scale with the family. Every fighter stat climbs its ladder in fixed steps (the owner's,
// 2026-12-18): a level adds 5% of the starting value and a tier-up 20%, 4 levels' worth as on Chop, Haul and Blast (the owner's, 2026-12-29; 10% and 30% before), on all four ladders, so health keeps pace with damage (a warrior's health is always 20x its jab, an archer's 5x its shot).
// THE ANCHOR (the owner's, 2026-12-28): the two are inverse units, 200 health / 10 damage and 100 / 20, so at the same
// upgrades and age their health x damage is equal. Enemy stats are to be planned around these, not the other way round:
//   warriors are the wall:   a jab 10, +0.5 a level, +2 a tier (10 -> 53); health WAR_HP 200, +10 / +40 (200 -> 1,060)
//   archers are the damage:  a shot twice the jab, +1 / +4 (20 -> 106); health BOW_HP 100, +5 / +20 (100 -> 530)
const F_DMG = 10, WAR_DMG = 1, BOW_DMG = 2, WAR_HP = 200, BOW_HP = 100, F_LV = 0.05, F_TIER = 0.2;
const fAdd = (id, l, base) => base + ladAdd(handLv(id, l), base * F_LV, base * F_TIER); // a fighter's stat at level l of its ladder
const n1 = v => +v.toFixed(1);
const spearDmg = (l = state.lv.arms) => fAdd('arms', l, WAR_DMG * F_DMG);
const armorHp = (l = state.lv.armor) => fAdd('armor', l, WAR_HP);
const bowDmg = (l = state.lv.bow) => fAdd('bow', l, BOW_DMG * F_DMG); // always twice the warrior's jab at the same upgrades (the owner's)
const garbHp = (l = state.lv.garb) => fAdd('garb', l, BOW_HP);
// HEALERS (the owner's, 2026-12-28): they heal together. While somebody is hurt, every MEND_CD (3) seconds all of them flick their
// wands at once, and the healN() beavers with the least health (as a share of their own top) are each healed by the
// SUM of what every healer gives, in health: one healer at the start heals 3 beavers by 5, four heal the same 3 by
// 20. Flat, the owner's (2026-12-28): 5, +1 a level and +3 a tier-up. These were the warrior's jab's steps;
// the jab's were cut on 2026-12-29 and the owner kept the healer's. Each new wand also heals MEND_N_UP more beavers (3 -> 21).
const MEND_CD = 3, MEND_HP = 5, MEND_N = 3, MEND_N_UP = 2;
const healHp = (l = state.lv.bless) => MEND_HP + ladAdd(handLv('bless', l), 1, 3);
const healN = (l = state.lv.bless) => MEND_N + MEND_N_UP * tierOf('bless', handLv('bless', l));
// STALKERS (see their section): a stab from behind every STAB_CD secs, STAB_DMG (60, the same 20 a second as an archer's
// shot), a level 5% of base and a tool 20% as the fighters' (60 -> 318; 80 was tried: unseen beavers hardly die, so it was too good). An ambush blow is AMB_X times a stab.
const STAB_CD = 3, STAB_DMG = 60, AMB_X = 1.5; // (AMB_X the owner's, 2026-12-30; 2 before)
const stabDmg = (l = state.lv.stab) => fAdd('stab', l, STAB_DMG);
// Archers stand off and shoot: anything within BOW_RANGE and in a clear line (cliffs block it), one arrow every
// BOW_CD seconds, flying at ARROW_SPEED. Arrows reach an eagle at any height, and one shot drops a wasp (the owner asked for archers to shoot them; they used to ignore wasps).
// ONE ATTACK RATE (the owner's rule, to make balance easy to ballpark): every attack in the game lands once a
// second, so a unit's damage a second IS its damage. Jabs, shots, bites and clubs all use ATK_CD. Maturity still
// speeds a beaver up (AGE_SPD). Not attack rates, so left alone: an eagle's dive cycle, a hunter's musket (aim and
// reload are its telegraph), a gator's grab, a demolition beaver's throw at a cliff, a worker's swing at a tree.
// (Before: shots 1.5 s, wolf bites 1.3, zombie bites 1.2, clubs 1.1, wolverines 0.5, bears 1.6.)
const ATK_CD = 1;
const BOW_RANGE = 230, BOW_CD = ATK_CD, ARROW_SPEED = 640, SHOT_TRAIL = 46; // SHOT_TRAIL: px of pale streak drawn behind a shot
const isWar = b => b.job === 'warrior' || b.job === 'badger' || b.job === 'walrus' || b.job === 'raccoon'; // fights up close (a badger friend fights as a warrior does)
const isFighter = b => isWar(b) || isArch(b);
const JOBS = ['idle', 'worker', 'warrior', 'archer', 'demo', 'healer', 'stalker']; // the order jobs are saved in (new ones go on the end). In a save before v10 the sixth row is its foragers, not healers: load() frees them
const JOBS_FIRST = JOBS.slice(1).concat('idle'); // free kits last: the order the family is rebuilt in on load
const perJob = f => Object.fromEntries(JOBS.map(j => [j, f(j)])); // { idle: f('idle'), worker: f('worker'), ... }
const JOB_NM = { idle: 'kit', worker: 'worker', warrior: 'warrior', archer: 'archer', demo: 'blaster', healer: 'healer', stalker: 'stalker', badger: 'badger', walrus: 'walrus', porcupine: 'porcupine', raccoon: 'raccoon', sloth: 'sloth' };
// Combat is kept plain on purpose (the owner's call: simplify, then build up only what works smoothly). Warriors
// and melee foes walk straight at each other, stop when in reach and trade blows. MELEE is the one reach for all
// of them (a warrior's jab, a wolf's or zombie's bite, a hunter's club), and everyone stops MELEE_STOP short of its
// target, so nobody chases anybody. There is NO knockback anywhere, no lunge, and no ring of slots round a foe
// (ringSlot is gone: it made fights wander). FOE_GUARD still caps jabs on one foe to about six a second.
// FIGHT_SZ: how much room everyone takes in a fight (the owner's, 2026-12-26: "more visible space, so I can discern how
// many units there are"). It multiplies reach, stopping distance and every gap between fighting bodies TOGETHER, so as
// many fit round a foe and who can hit whom stays the same, while nobody is drawn bigger. A new distance in a melee
// should be x FIGHT_SZ. ?fight=1.2 in the address tries another size.
const FIGHT_SZ = +(/[?&]fight=([\d.]+)/.exec(location.search) || [])[1] || 1.35;
const MELEE = 44 * FIGHT_SZ, MELEE_STOP = 36 * FIGHT_SZ, FOE_GUARD = 0.16;
const BITE_OUT = 36 * (FIGHT_SZ - 1); // px a snake or biome animal is drawn forward as it bites, to cover the extra room
// A fight stands still until it is over (the owner saw fights slide about): a melee foe that has reached its prey
// (MELEE_STOP) is planted and doesn't step again until the prey is out of reach (MELEE), so being nudged a few px
// doesn't set it walking. d: how far its prey is.
// A big solo's body (e.big, px; see the big solos) pushes all of this out: everyone stands and reaches that much farther
// from its middle, and more warriors fit round it.
const bigOf = e => e.big || 0;
function planted(e, d) {
  if (d < MELEE_STOP + bigOf(e)) e.planted = true; else if (d > MELEE + bigOf(e) - 2) e.planted = false;
  return e.planted;
}
// The ring round one foe: room for RING_FIT warriors of that size shoulder to shoulder (7 kits, 5 teens, 4 adults).
// assignFighters sends no more than that at one foe; one left over waits a row back (RING_WAIT) instead of pushing
// in: pushing in shoved its neighbours into the foe and slid the whole fight about (10 kit warriors on a moose, 19px
// a second).
const RING_FIT = (g, big = 0) => Math.max(2, Math.floor(2 * Math.PI * (MELEE_STOP + big - 3 * FIGHT_SZ) / g)), RING_WAIT = 30 * FIGHT_SZ;
// Where a warrior walking in goes: the free place on the ring (MELEE_STOP round the foe) nearest the side it comes
// from, between the warriors already standing there. They used to walk at the foe's middle, so those coming from
// one side stood behind the first few and pushed, and never went round to the open side (in a forest, with
// warriors all coming one way, the whole fight was shoved along). null: no warrior there yet (walk straight in);
// false: no room left (wait with the reserves). A place is free when no warrior standing in reach and no other melee
// foe is on it (a pack stands close, so much of one wolf's ring lies inside its neighbours'), and it isn't in a cliff;
// RING_TRY places round the ring are tried, nearest b's side first.
const RING_TRY = 24;
function ringSpot(b, foe) {
  const R = MELEE_STOP + bigOf(foe), gap = ageGap(WAR_GAP, b, b) * 0.9, N = RING_TRY;
  const mates = [], others = [];
  for (const o of buddies) if (o !== b && isWar(o) && o.foe === foe && o.inReach) mates.push(o);
  if (!mates.length) return null;
  for (const l of MELEE_FOES) for (const o of l) if (o !== foe && FOE_UP(o) && Math.hypot(o.x - foe.x, o.y - foe.y) < R + CROSS_GAP + bigOf(o) + 4) others.push(o);
  const a0 = Math.atan2(b.y - foe.y, b.x - foe.x);
  let best = null, bd = Infinity;
  for (let i = 0; i < N; i++) {
    const a = a0 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI * 2 / N), d = Math.ceil(i / 2); // nearest the side it comes from first
    if (d >= bd) break;
    const x = foe.x + Math.cos(a) * R, y = foe.y + Math.sin(a) * R;
    if (mates.some(o => Math.hypot(o.x - x, o.y - y) < gap) || others.some(o => Math.hypot(o.x - x, o.y - y) < CROSS_GAP + bigOf(o) + 4) || !canStand(x, y)) continue;
    best = [x, y]; bd = d;
  }
  return best || false;
}
// Bodies in a melee never stand on top of each other (the owner: fights were "a jumbled mess of stacked bodies").
// It is the archers' rule, shared: apartStep gives the step that moves `e` away from every other body in `list`
// nearer than gapOf(o) px, harder the nearer, up to APART_PUSH px/s, plus at once whatever a pair is short of
// APART_MIN of its gap. Two on exactly one spot part by their place in the list. Fighting warriors keep WAR_GAP
// from each other and each kind of melee foe its own gap from its own kind. And a melee foe with prey keeps
// CROSS_GAP from every beaver, as a fighting warrior does from every melee foe: it must stay under MELEE_STOP, so a
// foe and its prey (who stand MELEE_STOP apart) never push each other, and it only moves a body off the OTHER
// bodies it would stand on (a wolf used to stand inside the warriors beside the one it was biting). Reach, stop
// distance and targeting are untouched, so this is no ring of slots: those on one target slide sideways round it
// into an arc, and one that finds no room waits just behind.
const APART_PUSH = 320, APART_MIN = 0.7, WAR_GAP = 28 * FIGHT_SZ, WOLF_GAP = 30 * FIGHT_SZ, SNAKE_GAP = 26 * FIGHT_SZ, ZOMBIE_GAP = 26 * FIGHT_SZ, CROSS_GAP = 30 * FIGHT_SZ;
function apartStep(e, list, gapOf, dt, ok) {
  let px = 0, py = 0, hx = 0, hy = 0;
  for (const o of list) {
    if (o === e || (ok && !ok(o))) continue;
    const gap = gapOf(o);
    let dx = e.x - o.x, dy = e.y - o.y, d = Math.hypot(dx, dy);
    if (d >= gap) continue;
    const real = d;
    if (d < 0.01) { const a = list.indexOf(e) * 2.4; dx = Math.cos(a); dy = Math.sin(a); d = 1; }
    const k = (1 - real / gap) / d;
    px += dx * k; py += dy * k;
    const min = gap * APART_MIN; // never nearer than this, however they came together: step the shortfall at once
    if (real < min) { hx += dx / d * (min - real); hy += dy / d * (min - real); }
  }
  const p = Math.hypot(px, py);
  if (p < 0.001 && !hx && !hy) return null;
  if (p >= 0.001) { const sp = APART_PUSH * Math.min(1, p * 2) * dt; hx += px / p * sp; hy += py / p * sp; }
  return [hx, hy];
}
// a melee foe with prey steps apart from its own kind (after it has moved)
function foeApart(e, list, gap, dt, rad, ok) {
  if (!e.target) return;
  const st = apartStep(e, list, () => gap, dt, ok), cr = apartStep(e, buddies, () => CROSS_GAP + bigOf(e), dt, b => !unseen(b)); /* (a hidden stalker shoves nobody: one going round to its back pushed a moose 1,000px) */ // its own kind, then the beavers
  if (st || cr) moveCollide(e, e.x + (st ? st[0] : 0) + (cr ? cr[0] : 0), e.y + (st ? st[1] : 0) + (cr ? cr[1] : 0), rad);
}
// ONE STEP FOR EVERY MELEE FOE (wolves, snakes, biome animals, zombies; they each had their own copy, and fixes had
// to be made four times). The caller decides whom it is after (e.target) or, with nobody, where it is going
// (tx, ty) at what speed (sp). With a target it walks at it, stands planted once in reach and bites (C.bite) every
// time its bite is ready; it keeps a little apart from its own kind (a capped nudge on its velocity, C.push), moves
// (slower in water, C.wade), steps off its own kind and off beavers (foeApart), stays out of dams' rings and faces
// its prey. C: { list, gap, rad, pad, push, acc (how fast it changes speed), wade, turn (0: face its way at once),
// stride, ok(o) (others of its kind that count, and whether it counts itself), wob(e) (a lurch, radians), bite(e, t) }.
// In Retreat a foe's lock goes stale (the owner's, 2026-12-21): every RETREAT_REPICK seconds it switches to the
// nearest beaver (or you) when one is RETREAT_MARGIN px nearer than the one it was after. Locked, a pack ran on top
// of a fleeing family for nothing: a wolf (180) never catches the beaver it picked, while stragglers it ran over
// (measured: in reach of some beaver 47% of the time, of its own 1.7%) were safe. Outside Retreat the lock holds, so
// warriors still pull aggro.
const RETREAT_REPICK = 0.4, RETREAT_MARGIN = 20;
function meleeStep(e, dt, C, tx, ty, sp) {
  if (state.stance === 'retreat' && e.target && (!C.ok || C.ok(e)) && (e.repickT = (e.repickT || 0) - dt) <= 0) {
    e.repickT = RETREAT_REPICK;
    const n = nearestTarget(beaverTargets(), e.x, e.y, Math.hypot(e.target.x - e.x, e.target.y - e.y) - RETREAT_MARGIN);
    if (n) e.target = n;
  }
  if (!C.ok || C.ok(e)) { // the death whistle and the duck (see what the items do)
    if (feared(e)) { e.target = null; [tx, ty] = fleeFrom(e); sp = Math.max(sp, C.run); }
    else if (!C.calm && lured(e)) { e.target = duck; sp = Math.max(sp, C.run); }
  }
  sp *= C === ZOMBIE_STEP || C.calm ? frostX(e) : frenzy(e);
  const t = C.ok && !C.ok(e) ? null : e.target; // (a leaving wolf is after nobody)
  if (t) {
    tx = t.x; ty = t.y;
    const d = Math.hypot(tx - e.x, ty - e.y);
    if (planted(e, d)) sp = 0;
    if (d < MELEE + bigOf(e) && e.biteCd <= 0) C.bite(e, t);
    if (e.via && sp) [tx, ty] = e.via; // (a fox slipping round a warrior)
  }
  if (sp > 0) { // round the cliffs
    if (e.target && e.via && !clearLine(e.x, e.y, tx, ty)) { tx = e.target.x; ty = e.target.y; }
    const w = feared(e) || (C.ok && !C.ok(e)) ? fleeWay(e, tx, ty, C.rad) : foeWay(e, tx, ty, C.rad);
    if (w) [tx, ty] = w; else sp = 0;
  }
  let nx = 0, ny = 0;
  for (const o of C.list) {
    if (o === e || (C.ok && !C.ok(o))) continue;
    const dx = e.x - o.x, dy = e.y - o.y, d = Math.hypot(dx, dy);
    if (d > 0 && d < C.gap) { nx += dx / d * (1 - d / C.gap); ny += dy / d * (1 - d / C.gap); }
  }
  const nl = Math.hypot(nx, ny); if (nl > 1) { nx /= nl; ny /= nl; }
  const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy) || 1;
  let ux = dx / d, uy = dy / d;
  if (C.wob) { const w = C.wob(e), c = Math.cos(w), sn = Math.sin(w); [ux, uy] = [ux * c - uy * sn, ux * sn + uy * c]; }
  const k = Math.min(1, dt * C.acc);
  e.vx += (ux * sp + nx * C.push - e.vx) * k;
  e.vy += (uy * sp + ny * C.push - e.vy) * k;
  const wade = C.wade !== 1 && inWaterAt(e.x, e.y) ? C.wade : 1;
  moveCollide(e, e.x + e.vx * wade * dt, e.y + e.vy * wade * dt, C.rad);
  const me = !C.ok || C.ok(e); // (a leaving wolf doesn't keep apart or out of the rings)
  if (me) { foeApart(e, C.list, C.gap, dt, C.rad, C.ok); pushOutOfZones(e, C.pad); }
  const v = Math.hypot(e.vx, e.vy);
  e.moving = v > 8;
  if (facePrey(e, dt)) { if (v > 25) e.walk += dt * v * C.stride; }
  else if (v > 8) { const a = Math.atan2(e.vy, e.vx); e.a = C.turn ? e.a + angTo(e.a, a) * Math.min(1, dt * C.turn) : a; e.walk += dt * v * C.stride; }
}
const CLIFF_HP = 400;                                        // a low cliff block's HP (only a demolition beaver's dynamite takes it off)
const cliffHp = (cx, cy) => CLIFF_HP * (1 + Math.max(0, cliffLv(cx, cy))); // by height: 400, 800, 1,200 (the owner's, 2026-12-26; 1,000, 2,000, 4,000 before)
const cliffDmg = new Map();                                 // 'cx,cy' → damage taken (saved in db3_build.h, so a half-blasted block keeps its damage over a reload)
// what the next Grow costs at dam d (an allDams() entry)
function damGrowCost(d) {
  if (d.main) return HOME_GROWS[Math.min(d.lv, HOME_GROWS.length - 1)];
  return Math.round(damBuildCost(outposts.indexOf(d.ref)) * GROW_PART);
}
const damTop = d => d.main ? HOME_GROWS.length : DAM_GROWS; // how many Grows this dam can have
const damFull = d => d.lv >= (d.main ? 0 : 1) + damTop(d); // a dam that has had all its Grows (a built dam starts at lv 1, the home dam at 0)
const cost = u => u.id === 'dam' ? damGrowCost(curDam()) : u.id === 'coat' ? coatCost(state.lv.coat) : heartCost(state.lv.heart); // the dam you're standing in, or your next tier of health

const state = {
  wood: 0, gems: 0, meat: 0, total: 0, felledCount: 0, hp: 200, cycle: 0, grace: 0,
  lv: { chop: 0, haul: 0, coat: 0, arms: 0, armor: 0, bow: 0, garb: 0, blast: 0, bless: 0, stab: 0, dam: 0, heart: 0 }, // track levels (TRACKS) plus the home dam and your health's tier
  kills: 0, lost: 0,                  // running tallies: enemies killed, beavers lost
  stance: 'natural',                  // the family's strategy: 'natural' | 'defensive' | 'retreat' (see STANCES)
  // Weather is switched off for now (the owner asked: disabled, not deleted). Set WEATHER_ON to true to bring storms
  // back; nothing else was removed. `__beaver.startStorm()` still starts one by hand for testing.
  wx: '',      // the biomes with their weather on today, e.g. 'NW' (see day weather)
  day: 0,      // days survived (storms come every STORM_EVERY)
  storm: null, // { k: 'N'|'E'|'S'|'W', t: seconds left }
  fam: perJob(() => 0), // kits by job; a new game starts with nobody: the first thing to do is find a female (it began with 2 workers)
  mates: 0,      // litters born so far (counted and saved; nothing reads it since the females' ring stopped growing with it)
  ventured: false, // true once the player chose Venture forth at the safe zone's edge: the zone is gone for good
  quick: 0,      // how many of the game's first QUICK_KITS females have nested (they give their kit at once)
  females: [],   // [{ st: 'wild'|'follow'|'nest', x, y, t }]: several wild at once, any number following
  felled: new Set(),
  px: (START_CX + 0.5) * CELL, py: 0.5 * CELL,
};
const hp = new Map();      // key -> remaining hp
const hitT = new Map();    // key -> last hit time
const falling = [];
const parts = [];
const texts = [];
const buddies = [];
let shake = 0, now = 0;
const field = { load: 0, cap: 0 }; // everything being carried right now, and how much could be (the HUD 🧺 bar)

// ---------- wasps ----------
// Wasps are a nuisance, not a threat (the owner's, 2026-12-17): one kind, 3 to 5 a nest, at every threat. Levels
// were tried and taken out the same day.
const MAX_HP = 200, WASP_DMG = 2.5, /* the owner's (was 5) */ WASP_LIFE = 10;

// ---------- day / night + wolves ----------
// Three minutes of day and three of night (the owner's numbers; it was 2 and 1). The night is long on purpose: it is
// meant to become the time for special rewards. It is also optional: inside a dam's ring the Sleep button (sleepNight)
// skips to SLEEP_LEFT seconds before dawn.
const DAY_LEN = 180, NIGHT_LEN = 180, CYCLE = DAY_LEN + NIGHT_LEN, TWILIGHT = 7, SLEEP_LEFT = TWILIGHT; // TWILIGHT: the sunset (the day's last seconds) and the sunrise (the night's last); Sleep skips to the start of the sunrise
// THREE BASE SPEEDS, shared by beavers and animals (the owner's rule: clearly apart, no ratios, no speeds of an
// enemy's own): slow 150, medium 180, fast 200 px/s. A worker at work is slow (KIT_SPEED), a fighter in a fight
// medium (FIGHTER_SPEED). You walk at SPEED 210, faster than everything, so you can always run (the owner's). Any
// beaver FOLLOWING you (holding its place in the fan, the herd or the ranks, falling back to you, a led female)
// moves at your SPEED, faster while it has ground to make up. Every enemy has one of the three (see each one);
// the zombie's shamble (70) is the one exception, and the eagle flies. There is no speed upgrade.
const SLOW_SP = 150, MED_SP = 180, FAST_SP = 200;
const SPEED = 210;
const KIT_SPEED = SLOW_SP, FIGHTER_SPEED = MED_SP, MATE_SPEED = SPEED;
// HEALTH WAS DOUBLED FOR EVERY BEAVER AND EVERY ENEMY on 2026-12-16 (the owner: battles "end so soon before I know
// what's going on"), and no damage was changed, so a fight is the same fight at half the pace. The numbers doubled:
// BUDDY_HP, W_HP, WAR_HP, BOW_HP, MAX_HP (you), WOLF_HP, SNAKE_HP, ZOMBIE_HP, EAGLE_HP, HUNTER_HP, WILD's and BEAST's hp, and
// with them a kit's healing at a dam (50 a second) and what makes a gator let go (120). Wasps still die in one hit.
const WOLF_DMG = 25, /* the owner's, 2026-12-28, trimmed later the same day (30 before) */ /* the owner's, 2026-12-26 (25 before) */ /* 2026-12-21 (20 for a moment the same day) */ WOLF_BITE_CD = ATK_CD, WOLF_SPEED = MED_SP, PACK = 3, /* wolves in a threat 1 pack (the owner's, 2026-12-21; 5 before); packSize grows it */ PACK_EVERY = 60, PACK_FIRST = 10, BUDDY_HP = 100; /* the owner's, 2026-12-17 (200 since health was doubled) */ // PACK + 1 for each whole threat level: 5 throughout threat 1 (the owner's; it was 3 + 1), 6 in threat 2
const WOUNDED = 0.5; // a kit at or below half HP limps home to heal (dormant while RETREAT_HURT is off); at 0 it dies for good
// The first QUICK_KITS females of a game give their kit the moment they nest, so a new family starts at once (the
// owner asked). It's counted for the whole game, not per dam: a new dam's first females wait like any others.
const QUICK_KITS = 3; // the starting room (POP_BASE): 4 from the owner's raise from 2 (a whole starting family at once) until room fell to 3, 2026-12-20, and only at the home dam
const WOLF_HP = 300, /* the owner's, 2026-12-28; worth 2.1 new kits: sqrt(health x damage a second / 2,000), measured by the fighters' anchor (see WAR_HP), 2026-12-28; 325 before */ /* the owner's, 2026-12-26 (300 before) */ JAB_CD = ATK_CD, GESTATION = 45; // seconds a nesting female is pregnant (the owner cut it from 120 to 80, then to 45)
const famSize = () => { let n = growing.length * GROW_N; for (const j of JOBS) n += state.fam[j]; return n; }; // beavers growing up in a pond still take their places
// Who follows you: every beaver with a job. With a mercenary along, MERC_ROOM fewer of them may (the owner's,
// 2026-12-27): with room for 25, 19 follow and the rest are free ones resting at a dam. It takes no room in the family.
const crewSize = () => JOBS.reduce((n, j) => n + (j === 'idle' ? 0 : state.fam[j]), 0);
const crewTop = () => popCap() - (band.on ? MERC_ROOM : 0);
const crewFull = () => !!band.on && crewSize() >= crewTop();
// Growing up: GROW_N kits become one teen, GROW_N teens one adult, for good, freeing GROW_N - 1 places in the
// population (GROW_N 1 since 2026-12-18, the owner's: one kit is one teen, so no places are freed; it was 4, 3 tried once). b.age: 0 kit, 1 teen, 2 adult.
// Health is the point of growing up: AGE_HP (x2.5 an age) on health, AGE_X (x1.5 an age) on damage (chop, jab, shot,
// blast) and load. Both were x3 (1, 3, 9); the owner found that far too strong, since lost kits are replaced at once.
// Cut on 2026-12-17 (the owner's balance pass: players have more beavers sooner than planned): both 1 / 1.25 / 1.5
// (were 1 / 1.5 / 2 and 1 / 2 / 4).
// 2026-12-29 (the owner's: teens and adults too strong): 1.15 / 1.3 for health and damage. What isn't health or
// damage keeps 1.25 / 1.5 in AGE_LOAD: the wood and meat a beaver carries and what a healer gives.
const GROW_N = 1, AGE_X = [1, 1.15, 1.3], AGE_HP = [1, 1.15, 1.3], AGE_LOAD = [1, 1.25, 1.5];
// Action speed: how fast a beaver repeats its action (a worker's chop swing, a warrior's jab, an archer's
// shot, a demolition beaver's throw). Kits 1×, teens 1.25×, adults 1.5×: every cooldown is divided by it. The owner
// added it to make growing up more worth it; with it, 4 kits → 1 teen keeps 1.5 × 1.25 / 4 = 47% of their output,
// and 16 kits → 1 adult 21%.
// Removed on 2026-12-17 (the owner's): every age acts at 1x. Kept as a table so it can come back.
const AGE_SPD = [1, 1, 1];
const ageSpd = b => AGE_SPD[b.age || 0];
// How each age looks, so you can tell them apart at a glance: kits are small and light tan, teens a true brown and
// a step bigger, adults a deep brownish gray and a step bigger again. (Fighters are a shade darker than workers.)
// (An adult is 32% bigger than a kit, the owner's, 2026-12-24, and a teen an even step between; it was 25% a step, 56%.)
const AGE_SC = [0.9 * KIT_SZ, 1.034 * KIT_SZ, 1.188 * KIT_SZ];
const AGE_ROOM = [1, 1.25, 1.556]; // how much room each age takes in a FIGHT (ageGap): the old sizes, so as many fit round a foe as before
const AGE_FUR = { worker: ['#d6aa72', '#8b5a2b', '#5d524a'], warrior: ['#cb9c64', '#7f5027', '#544a43'], archer: ['#cb9c64', '#7f5027', '#544a43'] };
const FUR_DOWN = '#a39a92'; // wounded: ashen, paler than any healthy coat
const AGES = [['kit', 'kits', 'Kits'], ['teen', 'teens', 'Teens'], ['adult', 'adults', 'Adults']];
const ageX = b => AGE_X[b.age || 0], ageHp = b => AGE_HP[b.age || 0], ageLoad = b => AGE_LOAD[b.age || 0];
const capOf = b => Math.round(kitCap() * ageLoad(b) * (b.job === 'worker' && hunt.item === 'basket' ? BASKET_X : 1));                                        // what one worker carries
const ageN = (job, age) => { let n = 0; for (const b of buddies) if (b.job === job && (b.age || 0) === age) n++; return n; };
const wolves = [];
// Zombies: slow, tanky undead beavers that come in hordes. Lots of HP, weak bites, shamble at well
// under half your speed. Two hordes rise each night (at dusk and at midnight) and crumble at dawn.
const ZOMBIE_HP = 500, ZOMBIE_DMG = 5, // (the owner's: 220 and 6 made hordes too strong; the horde's size was kept)
   ZOMBIE_BITE_CD = ATK_CD, ZOMBIE_SPEED = 70, ZOMBIE_AGGRO = Infinity, /* sees anywhere (650 before the senses' tiers) */ ZOMBIE_MAX = 90;
const zombies = [];
// (Treasure chests and the warrior gear they held are gone: a fighter is what its two tracks make it.)
const jabDmg = () => spearDmg();
// Eagles: always out, day and night. Each one owns a territory and circles over it; get too close
// and it dive-bombs you (or any beaver). Tougher than wolves: more HP, bigger hits, and spears only
// reach it when it swoops low.
// ENEMY SENSES (the owner's tiers, 2026-12-20; distances mine, accepted): how close a beaver must come before an
// enemy that lives in one place locks on (see), and how far from that enemy's home its prey may get before it lets go
// (leash: measured from the home to the prey). One tier to an animal, by its nature:
//   predator    (eagle, hawk, jaguar, fox, hunter)  300 px (16 m) / 600 (32 m): just off a phone's screen, so they
//               surprise and punish loggers spread wide, but 16 + 32 m stays well inside the ~90 m between hawk homes,
//               so one chase rarely pulls a second predator;
//   territorial (snake, rock-throwing rodent)        200 (11 m) / 420 (22.5 m);
//   grazer      (moose, warthog)                     120 (6.5 m) / 280 (15 m): inside the screen, so they can be seen and
//               walked round.
// Night wolves and zombies are the fourth tier: they see anywhere and never give up (only death, a dam's ring or dawn).
// Everything lets go of prey that reaches a dam's ring. A new placed enemy takes one of these, not numbers of its own.
const SENSE = { predator: { see: 300, leash: 600 }, territorial: { see: 200, leash: 420 }, grazer: { see: 120, leash: 280 } };
const EAGLE_HP = 650, /* the owner's, 2026-12-28: not too high, since mostly archers hit it; 500 before */ /* the owner's, 2026-12-26 (450 before) */ EAGLE_DMG = 150, /* 200 until 2026-12-28: kills an archer kit outright, not a warrior */ /* the owner's, 2026-12-21: a fragile beast that one-shots a lot; levels multiply it from its first appearance (700 / 250 before) */ /* the owner's, 2026-12-20 (200 before; 120 before that, 80 before health was doubled) */ /* the owner's: solo, so strong; a dive almost one-shots a kit worker (they were 260 and 25) */ EAGLE_EVERY = 3, /* seconds between dives; 2 until the owner asked for 3 */ EAGLE_AGGRO = SENSE.predator.see, EAGLE_LEASH = SENSE.predator.leash; /* 165 / 520 before the tiers */
const eagles = [];
let nightSpawned = false, warned = false, hordeTwo = false, packCd = 0;
const isNight = () => state.cycle >= DAY_LEN;
// The sunset is the last TWILIGHT seconds of the day and the sunrise the last TWILIGHT of the night (the owner's: 7s
// each). twilight() gives how far through one the clock is, { t: 0 to 1, rise }, or null outside them.
function twilight() {
  const c = state.cycle;
  if (c >= DAY_LEN - TWILIGHT && c < DAY_LEN) return { t: (c - (DAY_LEN - TWILIGHT)) / TWILIGHT, rise: false };
  if (c >= CYCLE - TWILIGHT) return { t: Math.min(1, (c - (CYCLE - TWILIGHT)) / TWILIGHT), rise: true };
  return null;
}
// 0 = full day, 1 = full night, easing through the sunset and the sunrise
function darkness() {
  const tw = twilight();
  if (!tw) return isNight() ? 1 : 0;
  const e = tw.t * tw.t * (3 - 2 * tw.t);
  return tw.rise ? 1 - e : e;
}
// every dam (the main one plus outposts) is a safe zone and a wood drop-off. Every kit and foe asks for this list
// several times a frame, so it is kept and only rebuilt (as new objects) when a dam was built, grown or changed:
// the list and its entries are snapshots to read, never to write to.
let damList = [];
function allDams() {
  let same = damList.length === outposts.length + 1 && damList[0].lv === state.lv.dam;
  for (let i = 0; same && i < outposts.length; i++) { const d = damList[i + 1], o = outposts[i]; same = d.ref === o && d.lv === o.lv && d.x === o.x && d.y === o.y && d.cx === o.cx && d.cy === o.cy && d.pd === o.pd; }
  if (same) return damList;
  damList = [{ x: DAM_X, y: DAM_Y, cx: 0, cy: 0, r: damZone(), lv: state.lv.dam, pd: [0, -1], main: true, n: 1 }];
  outposts.forEach((o, i) => damList.push({ x: o.x, y: o.y, cx: o.cx, cy: o.cy, r: damZone(sizeLv(o)), lv: o.lv, pd: o.pd, main: false, ref: o, n: i + 2 }));
  return damList;
}
function damAt(x, y) { for (const d of allDams()) if (Math.hypot(x - d.x, y - d.y) < d.r || inCove(d, x, y)) return d; return null; } // the lily cove is part of the safe zone
const inSafeZone = (x, y) => !!damAt(x, y);
function nearestDam(x, y) {
  let best = null, bd = Infinity;
  for (const d of allDams()) { const dd = Math.hypot(x - d.x, y - d.y); if (dd < bd) { bd = dd; best = d; } }
  return best;
}
// THE DAM YOU WERE LAST IN: every free beaver and nesting female is there (the owner's, 2026-12-28; each used to stay at
// the dam nearest it, so they ended up scattered over dams you had left). updateNap sets restKey as you step in.
function restDam() {
  let d = allDams().find(q => damKey(q) === restKey);
  if (!d) { d = nearestDam(player.x, player.y); restKey = damKey(d); } // (an older save doesn't say: the one nearest you)
  return d;
}
// the dam you're standing in (or the closest one): what "Grow the Dam" upgrades
const curDam = () => damAt(player.x, player.y) || nearestDam(player.x, player.y);
const lvOf = u => u.id === 'dam' ? curDam().lv : state.lv[u.id];
function pushOutOfZones(e, pad) {
  for (const d of allDams()) {
    const zd = Math.hypot(e.x - d.x, e.y - d.y), keep = d.r + pad;
    if (zd < keep) { e.x = d.x + (e.x - d.x) / (zd || 1) * keep; e.y = d.y + (e.y - d.y) / (zd || 1) * keep; }
    const c = coveOf(d), cd = Math.hypot(e.x - c.x, e.y - c.y), ck = c.r + pad; // and out of its lily cove
    if (cd < ck && Math.hypot(e.x - d.x, e.y - d.y) >= keep - 1) { e.x = c.x + (e.x - c.x) / (cd || 1) * ck; e.y = c.y + (e.y - c.y) / (cd || 1) * ck; }
  }
}
// ---------- the quiet woods ----------
// The quiet woods were an invisible circle of 40 cells around the home dam where nothing hostile appeared.
// THE SAFE ZONE NOW (the owner's rework): a circle 160 m across (PEACE_R 26.67 cells from the start) that the player
// cannot walk out of. At its edge a popup offers "Stay safe" or "Venture forth" (see `// ---------- venture forth`).
// Until the player ventures forth (state.ventured) NOTHING spawns anywhere: no pack, horde, storm beast or wasp
// nest. Venturing ends the zone for good: the land inside it becomes threat 1 like the rest of the first circle.
// Eagle territories and hunter camps are fixed features of the world, so they keep the distances they had (46 and 49
// cells: moving them would move camps, and their clearings, in existing worlds).
const PEACE_R = 80 / 3;                                                        // cells from the start: 80 m, at 3 m a cell (160 m across)
const PEACE_HUNTER = 49; // (PEACE_EAGLE, 46, went 2026-12-20: eagles start at THREAT.EAGLE)
const zoneR = () => THREAT.SAFE * CELL;                                        // world px; follows the ?safe= knob
// THE FAMILY IS WALLED IN TOO (the owner's rule: beavers were chopping trees across the edge the player can't cross).
// While the zone stands, inZone() says whether a spot is inside it (always true once ventured) and holdKit() pulls a
// point back onto the edge. Workers only take trees whose trunk is inside, demolition beavers only blocks inside,
// every kit's walk goal (kitWalk), fan spot (workFan) and body (after the kit loop) is held inside, and so are the
// females you lead. Anything new that sends a beaver somewhere must go through kitWalk or check inZone.
const inZone = (x, y) => state.ventured || Math.hypot(x, y) <= zoneR();
function holdKit(p) {
  if (state.ventured) return p;
  const R = zoneR(), d = Math.hypot(p.x, p.y);
  if (d > R) { p.x *= R / d; p.y *= R / d; }
  return p;
}

// ---------- the threat curve ----------
// One number says how dangerous a place is. THREAT 1 IS THE WHOLE INSIDE OF THE FIRST CIRCLE (SAFE + SPAN cells, 200 m)
// and every threat after it a band STEP cells wide (275 m): 1 inside SAFE, 1 + ((cells - SAFE) / SPAN) ^ CURVE up to
// the circle, then 2 + (cells past the circle) / STEP (foeThreat;
// enemies see 0 until the player ventures forth, threatCell). Trees and cliffs go by it too. It never changes what one enemy of a kind can do: a brown wolf is
// the same brown wolf everywhere, so a player is never killed by something that looks like what they just beat.
// Threat does two things: it sends MORE (bigger packs and hordes), and past a milestone it brings in a tougher KIND
// that looks different (WOLF_KINDS). Nothing scales with the size of the family. These are knobs for the owner to
// turn: each can be set from the URL (?span=50&curve=0.7&gray=3 ...). The top-right readout (#where) shows the
// player's distance from the start in metres (a cell is 3 m, as on the dam arrows) and the threat there.
const THREAT = {
  SAFE: PEACE_R, // cells: out to here threat is exactly 1; it climbs from here
  SPAN: 40,      // cells past SAFE where threat 2 begins (120 m, so 200 m from the start)
  STEP: 275 / 3, // cells each threat from 2 on is long: 275 m, all the same (the owner's, 2026-12-22; before, they
                 // followed CURVE outward and grew: 182 m, 217, 243, 264, 282 ...)
  CURVE: 0.75,   // how threat climbs from 1 to 2 inside threat 1 only; 1 = a straight line, below 1 quick, then slower
  WOLF: 2,       // + wolves in a pack at threat 2; each threat after adds one more than the last (packSize; the owner's, 2026-12-23)
  ZOMBIE: 2,     // + zombies in each horde per point
  GRAY: 2,       // threat where gray wolves start to appear
  WHITE: 5,      // threat where white wolves start to appear
  RAMP: 3,       // points of threat past its milestone until a kind makes up the whole pack
  UNDEAD: 2,     // threat where zombie hordes start (the owner: none in threat 1, they're too advanced for it)
  HUNTER: 2,     // threat where hunter camps start (the same)
  HAWK: 1,       // threat where hawk territories start: threat 1, once you've ventured (the owner's hawk, 2026-12-20)
  EAGLE: 2,      // threat where eagle territories start (the owner's, 2026-12-20; they were from PEACE_EAGLE, 138 m, inside threat 1)
  WILD: 2,       // threat where the biome animals start (foxes, warthogs, jaguars, moose: the owner's)
  HERD: 2,       // threat where the herds to hunt start (the owner's)
  RODENT: 1,     // threat where the rock-throwing rodents start: threat 1, so anywhere once you've ventured (the owner's)
};
try {
  const q = new URLSearchParams(location.search);
  for (const k in THREAT) { const v = parseFloat(q.get(k.toLowerCase())); if (isFinite(v) && v >= 0 && (v > 0 || (k !== 'SPAN' && k !== 'STEP' && k !== 'CURVE' && k !== 'RAMP'))) THREAT[k] = v; }
} catch (e) {}
// THE THREAT OF A PLACE is foeThreat, a pure function of where it is: 1 from home out to the first ring (200 m), 2 at
// that ring, 3 at the next, and so on. It is the number the screen shows and the rings mark, and EVERYTHING goes by
// it: enemies, tree kinds and cliff heights (the owner's, 2026-12-19: trees and cliffs used to read landThreat, one
// lower, a leftover from moving enemies a ring in on 2026-12-16; their numbers were shifted up by one, so nothing in
// the world moved). landThreat (0 at the safe zone's edge, 1 at 200 m) is only the curve foeThreat is built on.
// threatCell is foeThreat once you have ventured forth (nothing hostile exists before that).
const foeThreat = (cx, cy) => 1 + landThreat(cx, cy);
// PACKS GROW FASTER EACH THREAT (the owner's, 2026-12-23: "mini armies fighting each other"): each whole threat adds
// one more than the threat before it did. packGrow(n, first) = how many n such steps add, the first of them adding
// `first`. Wolves step +2, +3, +4 ... from threat 2 (THREAT.WOLF is the first step): 3 / 5 / 8 / 12 / 17 / 23 / 30 / 38.
// Every other pack steps +1, +2, +3 ... from the threat after it first appears: snakes 2 / 3 / 5 / 8 / 12 / 17 (snakeGroup),
// foxes from threat 2 3 / 4 / 6 / 9 / 13, warthogs one fewer (wildMix). (Wolves were +2 a threat, the rest +1 or less.)
const packGrow = (n, first) => n <= 0 ? 0 : n * first + n * (n - 1) / 2;
const packSize = th => PACK + packGrow(Math.floor(th) - 1, THREAT.WOLF);
// how much wider a big group's camp, den or home spreads than one of n0, so its members don't start in a heap
const packRoom = (n, n0) => Math.max(1, Math.sqrt(n / n0));
const landThreat = (cx, cy) => { const d = Math.hypot(cx, cy) - THREAT.SAFE; return d <= 0 ? 0 : d < THREAT.SPAN ? Math.pow(d / THREAT.SPAN, THREAT.CURVE) : 1 + (d - THREAT.SPAN) / THREAT.STEP; };
const threatCell = (cx, cy) => state.ventured ? foeThreat(cx, cy) : 0;
const threatAt = (x, y) => threatCell(x / CELL, y / CELL);                        // world px
const threatHere = () => threatAt(player.x, player.y);
const M_PER_CELL = 3;
let whereTxt = '';
// The threat levels drawn on the ground (the owner asked, to tune the safe zone by eye): one faint dotted circle
// where the safe zone ends (THREAT.SAFE cells from the start, while it stands) and one where each threat level
// from 2 on begins (threat 1 is everything inside the threat 2 circle and has no line), all one colour, each named
// where it passes nearest the player. A test aid: THREAT_RINGS false hides them all.
const THREAT_RINGS = true, RING_COL = '255,255,255';
const threatR = n => (THREAT.SAFE + (n < 2 ? THREAT.SPAN * Math.pow(Math.max(0, n - 1), 1 / THREAT.CURVE) : THREAT.SPAN + (n - 2) * THREAT.STEP)) * CELL; // where threat n begins (0: the safe zone's edge), world px from the start
function ringsNear(d, reach, f) { // f(n, r) for every ring whose radius is within `reach` px of distance d
  for (let n = state.ventured ? 2 : 0; n < 400; n++) { // the safe zone's ring goes when the zone does
    if (n === 1) continue; // threat 1 has no line
    const r = threatR(n); if (r > d + reach) break; if (r > d - reach) f(n, r); }
}
const ringName = n => n ? 'threat ' + n : 'safe zone';
function drawThreatRings() {
  if (!THREAT_RINGS || godTiling) return;
  const k = GODVIEW ? Math.max(1, 0.25 / ZOOM) : 1; // (far out in the god's-eye view: as wide on screen as at its 30%)
  const d = Math.hypot(player.x, player.y), reach = Math.hypot(VW(), VH()) / 2 + 40 + Math.abs(lead.x), a0 = Math.atan2(player.y, player.x);
  ctx.save(); ctx.lineCap = 'round'; ctx.lineWidth = 3.5 * k; ctx.setLineDash([7 * k, 13 * k]);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `900 ${(k > 1 ? 44 : 15) * k}px Trebuchet MS, sans-serif`;
  ringsNear(d, reach, (n, r) => {
    const da = r > reach ? Math.asin(reach / r) + Math.abs(d - r) / r : Math.PI;   // only the stretch on screen
    ctx.strokeStyle = `rgba(${RING_COL},0.55)`;
    ctx.beginPath(); ctx.arc(0, 0, r, a0 - da, a0 + da); ctx.stroke();
    const al = a0 + 110 * k / r, lx = Math.cos(al) * r, ly = Math.sin(al) * r - 16 * k;   // a little along the ring, clear of the player
    ctx.fillStyle = `rgba(${RING_COL},0.7)`; ctx.fillText(ringName(n), lx, ly);
  });
  ctx.restore();
}
// Under the minimap: how far you are from home, or the dam's name while you stand in one (the wood-style HUD), and
// under that the threat here (a test aid the owner asked for; it was a corner readout of its own, #where).
// an icon then text, as the design's chips are (the text may be a player's dam name, so it goes in as text)
function setIcText(el, ic, txt) {
  const i = document.createElement('i'); i.className = 'em'; i.textContent = ic;
  el.replaceChildren(i, txt);
}
const homeDist = () => `${Math.round(Math.hypot(player.x, player.y) / CELL * M_PER_CELL).toLocaleString()} m`;
function refreshWhere() {
  const d = damAt(player.x, player.y), t = d ? damName(d) : homeDist(), th = state.ventured ? `threat ${threatHere().toFixed(2)}` : '';
  if (t + th === whereTxt) return;
  whereTxt = t + th; const el = document.getElementById('where'), et = document.getElementById('threatTx');
  if (el) setIcText(el, '🏠', t);
  if (et) et.textContent = th;
}
// ENEMY LEVELS (the owner's rule): an enemy comes in levels told apart by colour, brown, then gray, then white, and
// each level is KIND_X (50%) stronger than the one before in health and damage: x1, x1.5, x2.25. (Wolves were x1.75 /
// x1.4 and x3 / x2 before.) Speed and the one attack rate don't change. Levels come in with threat the way tree kinds
// do: a level starts at its THREAT knob (GRAY, WHITE) and takes a growing share over the next RAMP points, the
// toughest first, while the count goes on rising too. KIND_AT[k] names level k's knob.
const KIND_X = 1.5, KIND_AT = [null, 'GRAY', 'WHITE'], kindX = k => Math.pow(KIND_X, k);
// ---------- enemy density and home areas ----------
// How thick an enemy that lives in one place is (a den, a nest, a territory, a camp), on one shared scale of five
// levels (THE OWNER'S NUMBERS): 1 rare, 2 uncommon, 3 common, 4 frequent, 5 everywhere = DENSITY_KM2 20 / 40 / 70 /
// 120 / 200 of them a square km. Each such enemy has one level (DENSITY), and it is FLAT: the same at every distance
// (the owner's rule). Threat sends bigger groups and tougher kinds, never more places; an enemy may still start at
// some distance (hunters at threat 2), which is a gate, not a density. Night waves (wolf packs, zombie hordes) come
// at a time, not from a place, and aren't on this scale. An event that wants more of something raises its level
// (DENSITY_KM2 has room above 5).
// HOME AREAS (the owner's: natural, unpredictable, never permanent). The ground is cut into squares sized so that
// one enemy a square gives its density (homeSize: 224 / 158 / 120 / 91 / 71 m a side for levels 1-5), and EVERY
// square holds exactly one, somewhere inside it: no dice a square, so no big empty stretches and no piles. When the
// player clears it (homeCleared) the square rests for the enemy's respawn time and then it is back at ANOTHER place
// in the same square (homePick: another quarter of the square, at a new hashed spot in it, at least a
// quarter of the square's side from the last). So how common an enemy is sets how far it moves: one number each.
// The place it picked (at), the times cleared (g) and its timer (t) are saved (`homes`, localStorage db3_homes), so a reload neither
// resets places nor refills what was just cleared. EVERY NEW PLACED ENEMY GOES THROUGH THESE (the owner's rule).
// Changing a DENSITY_KM2 number or an enemy's level is safe at any time: it re-cuts that enemy's squares, so its
// places all move once and its saved records point at other squares (harmless: at worst something comes back early).
const DENSITY_KM2 = [0, 20, 40, 70, 120, 200, 400, 800];
const DENSITY = { hunter: 1, /* rare, the owner's, 2026-12-22 (uncommon, 2, before) */ eagle: 2, hawk: 4, snake: 4, wasp: 5, wild: 3, rodent: 3, herd: 1 /* the owner's: rare */ }; // rare-ish camps, eagles here and there, snakes in many places, wasps all over; the rock-throwing rodents common
const HOME_SEED = { hunter: 80, eagle: 70, hawk: 75, snake: 90, wasp: 30, wild: 110, rodent: 120, herd: 700 };
const homeSize = kind => Math.sqrt(1e6 / DENSITY_KM2[DENSITY[kind]]) / M_PER_CELL; // a home area's side, in cells
const homeGen = (kind, key) => { const r = homes[kind].get(key); return r ? r.g : 0; };
const homeResting = (kind, key) => { const r = homes[kind].get(key); return !!r && r.t > 0; };
// Secs a cleared home stays empty, by the enemy's rarity level (THE OWNER'S, 2026-12-21: the rarer, the longer):
// frequent 4 min, common 7, uncommon 9. Rare's 12 (hunter camps) is mine, not the owner's; 5 and up rest as frequent.
const HOME_REST = [0, 720, 540, 420, 240, 240, 240, 240];
const homeRest = kind => HOME_REST[DENSITY[kind]];
function homeCleared(kind, key) {
  const m = homes[kind], r = m.get(key) || { g: 0, t: 0 }, [kx, ky] = key.split(',').map(Number);
  const was = homePlace(kind, kx, ky), B = homeSize(kind);
  r.g++; r.t = homeRest(kind);
  if (was) {
    const q = (was.cx + 0.5 >= (kx + 0.5) * B ? 1 : 0) + (was.cy + 0.5 >= (ky + 0.5) * B ? 2 : 0);
    if (kind === 'hunter') r.old = [...(r.old || []), was].slice(-CAMP_KEEP); // old campsites stay clear of trees
    r.at = homePick(kind, kx, ky, r.g, q + 1, homesRound(kind, kx, ky, true)) || was;
  }
  m.delete(key); m.set(key, r); homesDirty = true;
  if (m.size > 3000) for (const [k, o] of m) { if (o.t <= 0) { m.delete(k); break; } } // forget the oldest one that is lived in again
}
function tickHomes(dt) { for (const k in homes) for (const r of homes[k].values()) if (r.t > 0) r.t = Math.max(0, r.t - dt); }
// NO STACKS (the owner's, 2026-12-22: a hawk by a snake is natural, a hawk on a hunter camp with a snake den is not).
// Each kind has its own grid, so homes of different kinds used to land on each other blindly. Now a spot is taken
// only if it leaves no home in a group of three or more: groups are homes within STACK_M metres of one another, and
// two together are fine. Densities don't change. A home's FIRST place is a pure function of the world: kinds are placed
// in HOME_ORDER, and within a kind square by square (homeTurn), each looking only at those placed before it. A home
// that has been cleared picks its next place among everyone's PRESENT places, and that place is kept in its record
// (r.at, saved), so one home moving never moves another. Wasp nests aren't in it: they are hidden in their trees.
const STACK_M = 24; // about a phone screen's width (mine)
const HOME_ORDER = ['hunter', 'eagle', 'wild', 'snake', 'hawk', 'rodent', 'herd']; // (a new kind goes last, or the first places of those after it move)
const HOME_OK = { // may this kind live on this cell?
  hunter: (cx, cy) => campOk(cx, cy),
  eagle: (cx, cy) => foeThreat(cx, cy) >= BIRD.eagle.from(),
  hawk: (cx, cy) => foeThreat(cx, cy) >= BIRD.hawk.from(),
  snake: (cx, cy) => !isCliff(cx, cy) && !isWater(cx, cy) && !lakeIn(cx, cy, 1),
  wild: (cx, cy) => foeThreat(cx, cy) >= THREAT.WILD && !isCliff(cx, cy) && !isWater(cx, cy) && !lakeIn(cx, cy, 1),
  herd: (cx, cy) => foeThreat(cx, cy) >= THREAT.HERD && !isCliff(cx, cy) && !isWater(cx, cy) && !lakeIn(cx, cy, 1),
  rodent: (cx, cy) => foeThreat(cx, cy) >= THREAT.RODENT && !isCliff(cx, cy) && !isWater(cx, cy) && !lakeIn(cx, cy, 1),
};
const homeTurn = (kx, ky) => (kx & 1) + 2 * (ky & 1); // neighbouring squares never share a turn
// the places of every home that could matter to one in this square: all of them as they are now, or (now false) the
// first places of those placed before it
function homesRound(kind, kx, ky, now) {
  const S = homeSize(kind), R = 2 * STACK_M / M_PER_CELL, rank = HOME_ORDER.indexOf(kind), out = [];
  HOME_ORDER.forEach((k, i) => {
    if ((!now && i > rank) || (k === 'rodent' && !RODENTS_ON)) return;
    const B = homeSize(k);
    for (let y = Math.floor((ky * S - R) / B); y <= Math.floor(((ky + 1) * S + R) / B); y++)
      for (let x = Math.floor((kx * S - R) / B); x <= Math.floor(((kx + 1) * S + R) / B); x++) {
        if (k === kind && ((x === kx && y === ky) || (!now && homeTurn(x, y) >= homeTurn(kx, ky)))) continue;
        const c = now ? homePlace(k, x, y) : firstPlace(k, x, y);
        if (c) out.push(c);
      }
  });
  return out;
}
// how many homes too many a home at this cell would be with: 0 when it is alone or makes a pair
function homeCrowd(cx, cy, others) {
  const R = STACK_M / M_PER_CELL, by = (x, y) => others.filter(o => Math.hypot(o.cx - x, o.cy - y) < R);
  const n = by(cx, cy);
  return n.length > 1 ? n.length : n.length ? by(n[0].cx, n[0].cy).length - 1 : 0;
}
// a place in home area (kx, ky): the first spot that suits the kind and makes no stack, looking from quarter q
// round, or the least crowded one if none will do; null if nowhere suits it
function homePick(kind, kx, ky, gen, q0, others) {
  const B = homeSize(kind), sd = HOME_SEED[kind], ok = HOME_OK[kind];
  let best = null, least = Infinity;
  for (let qi = 0; qi < 4; qi++) {
    if (qi === 3 && gen && best) break; // a cleared home doesn't come back to the quarter it was in if it can help it
    const q = (q0 + qi) % 4;
    for (let i = 0; i < 6; i++) {
      const n = gen * 64 + qi * 8 + i;
      const cx = Math.floor((kx + (q & 1) * 0.5 + 0.1 + hash(kx * 31 + n, ky, sd + 1) * 0.28) * B);
      const cy = Math.floor((ky + (q >> 1) * 0.5 + 0.1 + hash(kx, ky * 31 + n, sd + 2) * 0.28) * B);
      if (!ok(cx, cy)) continue;
      const c = homeCrowd(cx, cy, others);
      if (c < least) { least = c; best = { cx, cy }; }
      if (!c) return best;
    }
  }
  return best;
}
const firstMemo = new Map(); // 'kind,kx,ky' -> its first place, { cx, cy } or null
function firstPlace(kind, kx, ky) {
  const id = kind + ',' + kx + ',' + ky;
  let c = firstMemo.get(id);
  if (c === undefined) {
    c = homePick(kind, kx, ky, 0, Math.floor(hash(kx, ky, HOME_SEED[kind]) * 4), homesRound(kind, kx, ky, false));
    if (firstMemo.size > 20000) firstMemo.clear();
    firstMemo.set(id, c);
  }
  return c;
}
// where it is now: the place it picked when last cleared, else its first (also for a record from before places were
// saved, or one from another DENSITY, whose place isn't in this square)
function homePlace(kind, kx, ky) {
  const r = homes[kind].get(kx + ',' + ky), B = homeSize(kind);
  return r && r.at && Math.floor(r.at.cx / B) === kx && Math.floor(r.at.cy / B) === ky ? r.at : firstPlace(kind, kx, ky);
}
// Where kind's enemy lives in home area (kx, ky) now: { key, kx, ky, cx, cy, x, y }, or null if nowhere in it will do
function homeSite(kind, kx, ky) {
  const c = homePlace(kind, kx, ky);
  return c && { key: kx + ',' + ky, kx, ky, cx: c.cx, cy: c.cy, x: (c.cx + 0.5) * CELL, y: (c.cy + 0.5) * CELL };
}
// every home area of this kind that reaches within r px of the player
function homesNear(kind, r, f) {
  const B = homeSize(kind) * CELL;
  for (let ky = Math.floor((player.y - r) / B); ky <= Math.floor((player.y + r) / B); ky++)
    for (let kx = Math.floor((player.x - r) / B); kx <= Math.floor((player.x + r) / B); kx++) f(kx, ky);
}
// may this home's enemy come out now? Near enough to matter, not in view, and not while its home rests
const homeReady = (kind, t, r) => !homeResting(kind, t.key) && Math.hypot(t.x - player.x, t.y - player.y) < r && !onScreen(t.x, t.y, 160);
// the share of each level at this threat, weakest first (they add up to 1)
// ENEMY LEVELS (the owner's, 2026-12-20; this replaced whole-base levels and LV_BLEND's 10 / 30 / 50 / 10 by whole
// threat). Level 2 adds LV_STEP (40%) of the enemy's base health and damage and each level after LV_GROW (0: flat) of base more than the last: level 1 x1, 2 x1.4, 3 x1.8, 4 x2.2 ... 20 x8.6 (a flat half a level before: x1.5, x2 ... x10.5),
// so a step up is one beaver tier's five levels' worth, not a doubling. Level k + 1 is stored as e.k = k.
// Which levels a place sends: level 1 before threat 3 (LV_FROM; some level 2s in threat 2, see LV_EARLY). From there the MAIN level rises one every half
// threat, 2 at threat 3.0, 3 at 3.5, 4 at 4.0 ... 17 at 10.5 (mainLevel), and a place sends levels around it by its kind
// (the owner's, 2026-12-20): PACKS (each member rolls: wolves, snakes, foxes, warthogs) LV_PACK, two below 20%, one
// below 50%, the main level 30%, never above, since packs grow in number; SOLOS (one roll for a whole home: eagles,
// jaguars, moose, rodents, hunter camps) LV_SOLO, one below 35%, the main level 55%, one above 10%, harder on purpose,
// since the family grows to swamp them. THE ONE ABOVE ONLY IN THE SECOND HALF OF A THREAT (the owner's, after a level
// 3 eagle at the very start of threat 2): in the first half its 10% goes to the main level. A level under 1 counts as
// level 1. So the toughest thing in threat T is a level 2T - 2 solo, only past T.5. Levels aren't capped past threat 10.
// Every enemy is drawn as its first kind; a "Lv" tag shows the level.
// RE-CUT 2026-12-21 (the owner's, after 21 beavers swept threat 2's foxes): solos one below 30%, main 60%, one above
// 10% (30 / 70 in a threat's first half; were 35 / 55 / 10). Packs keep 20 / 50 / 30 except in the first half threat of leveling,
// which is level 1 / 2 at LV_PACK_FIRST 50 / 50 (it was 70 / 30 there).
// LEVELING STARTS AT THREAT LV_FROM 3, FOR EVERY ENEMY (the owner's, 2026-12-22; it was threat 2, and for a moment only
// threat 2's newcomers waited): threats 1 and 2 are all level 1. The curve above already counts from 3. Group sizes don't wait: packs still grow in threat 2.
// THREAT 2 WARMS UP (the owner's, 2026-12-27): there, enemies already met in threat 1 (wolves, snakes, hawks) roll level 2
// LV_EARLY half the time (the owner's, 2026-12-28; 30% before), each pack member for itself. Enemies that first appear in
// threat 2, foxes and warthogs too, stay level 1 there. LV_PACK_FIRST is every pack's from 3 to 3.5. `from` is the threat an
// enemy starts at: whoever rolls for one that starts in threat 1 passes it.
const LV_EARLY = 0.5;
const LV_FROM = 3, LV_PACK_FIRST = [0.5, 0.5];
const LV_STEP = 0.4, LV_GROW = 0, /* flat since 2026-12-28: every level adds 40% of base, so a threat (2 levels) adds 80% (a fighter's tier added the same until 2026-12-29; it adds 45% now); 15% more a level before; */ /* the owner's, 2026-12-23: level 2 adds 25% of base, and each level after adds 15% of base more than the last (40%, 55% ...); 5% on 2026-12-21; 30% and 2%, and 40% and 5%, earlier that day, a flat 50% before */ LV_PACK = [[-2, 0.2], [-1, 0.5], [0, 0.3]], LV_SOLO = [[-1, 0.3], [0, 0.6], [1, 0.1]], LV_TOP_FROM = 0.5;
const lvMul = k => 1 + LV_STEP * k + LV_GROW * k * (k - 1) / 2; // level 1 x1, 2 x1.4, 3 x1.8, 4 x2.2, 5 x2.6, 6 x3, 10 x4.6, 20 x8.6
const mainLevel = th => th < LV_FROM ? 1 : 2 + Math.floor((th - LV_FROM) * 2);
function kindShares(th, blend = LV_SOLO, from = 2) {
  if (th < LV_FROM) return th >= 2 && from < 2 ? [1 - LV_EARLY, LV_EARLY] : [1];
  if (blend === LV_PACK && th < LV_FROM + 0.5) return LV_PACK_FIRST.slice();
  const M = mainLevel(th), early = th - Math.floor(th) < LV_TOP_FROM, out = [];
  for (const [d, f] of blend) { const k = Math.max(0, M + Math.min(d, early ? 0 : d) - 1); out[k] = (out[k] || 0) + f; }
  for (let k = 0; k < out.length; k++) out[k] = out[k] || 0;
  return out;
}
// Kinds of wolf, weakest first. Each has fixed stats (kindX of WOLF_HP / WOLF_DMG) and its own coat and size,
// so you can tell what you're up against.
const WOLF_KINDS = [
  { nm: 'Brown wolf', sc: 1,    dark: '#4a3423', mid: '#6b4a30', coat: '#8c6239', tip: '#e0cfb4', hurt: '#f0dcc0' },
  { nm: 'Gray wolf',  sc: 1.12, dark: '#4b4e57', mid: '#5d616b', coat: '#7a7e88', tip: '#d8dae0', hurt: '#e8e0d0' },
  { nm: 'White wolf', sc: 1.25, dark: '#aab1be', mid: '#cdd3dc', coat: '#f1f4f8', tip: '#ffffff', hurt: '#ffb3a6' },
].map((w, k) => ({ ...w, hp: kindX(k), dmg: kindX(k) }));
// how many of each kind in a pack of n at this threat: the toughest kind takes its share first
// one level for a whole home (an eagle's territory, a hunter camp): a fixed roll against the levels'
// shares at the threat of that place, so it never changes
function kindRoll(th, roll, blend = LV_SOLO, from = 2) { const sh = kindShares(th, blend, from); let c = 0; for (let k = 0; k < sh.length; k++) if (roll < (c += sh[k])) return k; return sh.length - 1; }
// how many of each level in a group of n at this threat: each member rolls its own level
function wolfMix(n, th, from = 2) {
  const sh = kindShares(th, LV_PACK, from), out = sh.map(() => 0);
  for (let i = 0; i < n; i++) out[kindRoll(th, Math.random(), LV_PACK, from)]++;
  return out;
}
// Kinds of eagle, the same three levels: a brown eagle (white head), a gray one and a white one, each bigger. An
// eagle is alone, so its territory has one kind for good: eagleTerritory picks it from the threat there (foeThreat, the place's own, so it never changes).
const EAGLE_KINDS = [
  { nm: 'Brown eagle', sc: 1,    body: '#5a3b1f', wing: '#3a2410', head: '#f7f4ea', tail: '#f2eee0', hurt: '#e8e0d0' },
  { nm: 'Gray eagle',  sc: 1.15, body: '#6a6f7a', wing: '#3d414a', head: '#c9ccd4', tail: '#9a9eaa', hurt: '#f0e8d8' },
  { nm: 'White eagle', sc: 1.3,  body: '#eef1f6', wing: '#8f97a6', head: '#ffffff', tail: '#dfe4ec', hurt: '#ffb3a6' },
].map((e, k) => ({ ...e, hp: kindX(k), dmg: kindX(k) }));
const wasps = [];
const nestPopped = new Set();
let hurtT = -9, invulnUntil = 0;
// Wasp nests are on the density scale (DENSITY.wasp): one to a home area, in a tree of it that isn't a sapling
// (the first such among 40 hashed cells; an area of nothing but saplings has none, so the sapling woods round home
// have fewer). It goes by the world's trees as generated, so felling one doesn't move it. Nests don't come back:
// the tree is gone.
const nestMemo = new Map();
function nestCell(kx, ky) {
  const mk = kx * 100003 + ky;
  if (nestMemo.has(mk)) return nestMemo.get(mk);
  const B = homeSize('wasp'); let key = null;
  for (let i = 0; i < 40 && !key; i++) {
    const cx = Math.floor((kx + hash(kx * 31 + i, ky, 31)) * B), cy = Math.floor((ky + hash(kx, ky * 31 + i, 32)) * B);
    if (!bareCell(cx, cy) && treeKind(cx, cy) > 0 && !isWater(cx, cy) && !riverTree(cx, cy) && !isCliff(cx, cy) && !hillBare(cx, cy)) key = cx + ',' + cy;
  }
  if (nestMemo.size > 20000) nestMemo.clear();
  nestMemo.set(mk, key);
  return key;
}
const hasNest = t => { if (!(t.t > 0) || !state.ventured || graced(t.cx, t.cy) || nestPopped.has(t.key)) return false; const B = homeSize('wasp'); return nestCell(Math.floor(t.cx / B), Math.floor(t.cy / B)) === t.key; };

// ---------- save (browser cookies) ----------
const COOKIE_AGE = 60 * 60 * 24 * 365 * 2; // 2 years
function setCookie(name, val) {
  if (NOSAVE) return; // (the formation test and the god's-eye view never write a save)
  document.cookie = `${name}=${val}; max-age=${COOKIE_AGE}; path=/; SameSite=Lax`;
}
function getCookie(name) {
  const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return m ? m[1] : null;
}
function delCookie(name) { document.cookie = `${name}=; max-age=0; path=/; SameSite=Lax`; }

// The forest map (every felled tree) is too big for cookies: cookies ride along on every request,
// and a big one gets the page refused. So progress lives in cookies, and the stump map lives in
// localStorage, packed as one 256-bit bitmap per 16×16-cell chunk (≈45 bytes per chunk).
const CH = 16;
function encodeFelled() {
  const chunks = new Map();
  for (const k of state.felled) {
    const i = k.indexOf(','), cx = +k.slice(0, i), cy = +k.slice(i + 1);
    const kx = Math.floor(cx / CH), ky = Math.floor(cy / CH), ck = kx + ',' + ky;
    let a = chunks.get(ck);
    if (!a) { a = new Uint8Array(CH * CH / 8); chunks.set(ck, a); }
    const bit = (cy - ky * CH) * CH + (cx - kx * CH);
    a[bit >> 3] |= 1 << (bit & 7);
  }
  const o = {};
  for (const [ck, a] of chunks) o[ck] = btoa(String.fromCharCode(...a));
  return JSON.stringify(o);
}
function decodeFelled(str) {
  const o = JSON.parse(str), out = [];
  for (const ck in o) {
    const [kx, ky] = ck.split(',').map(Number), bin = atob(o[ck]);
    for (let bit = 0; bit < CH * CH; bit++) {
      if (bin.charCodeAt(bit >> 3) & (1 << (bit & 7))) out.push((kx * CH + bit % CH) + ',' + (ky * CH + Math.floor(bit / CH)));
    }
  }
  return out;
}

// Three games share this site: the original (db_…), dam-beaver (db2_…) and this one. Cookies (path=/) and localStorage
// are shared across the whole origin, so every key here is 'db3_…': the games never read or overwrite each other.
const famAge = perJob(() => [0, 0, 0]); // per job: kits, teens, adults (only used to build the family on load)
const SAVE_STANCE = ['natural', 'defensive', 'retreat'], SAVE_FEM = ['wild', 'follow', 'nest']; // the numbers a strategy (sm) and a female's state are saved as
// what level l cost on the ladders before save v4 (10 levels a tier, 10% more each, the tenth 3x), for load()'s refunds
const oldCost = (tiers, l, x) => Math.ceil(x * tiers[Math.floor(l / 10)] * Math.pow(1.1, l % 10) * (l % 10 === 9 ? 3 : 1));
function load() {
  if (NOSAVE) return; // the formation test and the god's-eye view start from nothing and leave the save alone
  if (/[?&]reset\b/.test(location.search)) {
    delCookie('db3_save'); delCookie('db3_build_open');
    for (const k of ['db3_forest', 'db3_build', 'db3_camps', 'db3_homes', 'db3_secs', 'db3_event', 'db3_hunt', 'db3_friends', 'db3_band', 'db3_float']) localStorage.removeItem(k);
    { const q = new URLSearchParams(location.search); q.delete('reset'); const rest = q.toString(); history.replaceState(null, '', location.pathname + (rest ? '?' + rest : '')); }
    return;
  }
  try {
    const c = getCookie('db3_save');
    if (!c) return; // a new game
    const s = JSON.parse(decodeURIComponent(c));
    let felled = [];
    try { const fm = localStorage.getItem('db3_forest'); if (fm) felled = decodeFelled(fm); } catch (e) {}
    try {
      const bd = JSON.parse(localStorage.getItem('db3_build') || 'null');
      if (bd) {
        for (const k of bd.c || []) canals.add(k);
        if (!bd.rv) riverKeep();
        for (const k of bd.x || []) blasted.add(k);
        for (const [k, d] of bd.h || []) cliffDmg.set(k, d); // damage on blocks still standing (saved since blocks got 10x the health)
        for (const [cx, cy, lv, px, py] of bd.d || []) outposts.push({ cx, cy, x: (cx + 0.5) * CELL, y: (cy + 0.5) * CELL, lv: lv || 1, pd: px === undefined ? pondDir(cx, cy) : [px, py] });
        // dv 2: built dams went from 5 Grows to 2 (3 since, which needs no change to a save), and got cheaper (2026-12-22). An older save's built dams keep about
        // their size (0 Grows > 0, 1 or 2 > 1, 3 or more > 2) and the wood they cost above today's prices comes back, once
        if (!(bd.dv >= 2)) outposts.forEach((o, i) => {
          const was = Math.min(6, o.lv); o.lv = was < 2 ? 1 : was < 4 ? 2 : 3;
          damRefund += Math.max(0, oldDamCost(i) * (1 + GROW_PART * (was - 1)) - damBuildCost(i) * (1 + GROW_PART * (o.lv - 1)));
        });
        // (an older save's `n`, its nurseries, is ignored: nurseries were removed on 2026-12-18, the owner's)
        // fisheries are gone (lily ponds replaced them): their wood comes back, once (`f` is never written again)
        (bd.f || []).forEach((_, i) => { fisheryRefund += Math.round(800 * Math.pow(1.6, i)); });
        // (`l`, the lily ponds' stock and foragers, is ignored and never written again)
        for (const [key, age, , t, carry] of bd.g || []) if (age === 0 || age === 1) growing.push({ key, age, /* the third field was a job and is no longer read: they come out free */ t: Math.max(0, +t || 0), carry: Math.max(0, +carry || 0) });
        if (typeof bd.rk === 'string') restKey = bd.rk;
        for (const [k, nm] of bd.nm || []) { const c = cleanDamName(nm); if (c) damNames.set(k, c); }
      }
    } catch (e) {}
    // (an older save's `db3_camps`, its razed and refounded hunter camps, is ignored: camps live in home areas now)
    try {
      const hm = JSON.parse(localStorage.getItem('db3_homes') || 'null');
      if (hm) for (const k in homes) for (const [key, g, t, at, old] of hm[k] || []) if (typeof key === 'string' && g > 0) {
        const cell = c => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]) ? { cx: c[0], cy: c[1] } : null, r = { g: g | 0, t: Math.max(0, +t || 0) };
        if (cell(at) && (k === 'eagle' || k === 'hawk' || (riverD(at[0], at[1]) > 3 && !lakeIn(at[0], at[1], k === 'hunter' ? 3 : 1)))) r.at = cell(at); // (one the river or a lake runs through now goes back to its first place) (none in an older save: it is at its first place)
        if (Array.isArray(old)) r.old = old.map(cell).filter(Boolean);
        homes[k].set(key, r);
      }
    } catch (e) {}
    const lv = s.lv || {}, v = s.v | 0;
    // v2 removed every machine, and the machine tiers with them: a track past its last hand tier comes back to its
    // top level, and the wood spent on those levels (at the old prices), and on the Earth Mover, is refunded, once
    if (v < 2) {
      const OLD = { chop: [12, 150, 900, 3000, 8000, 40000, 100000, 250000, 500000, 1000000], haul: [15, 120, 700, 2400, 6500, 32000, 80000, 200000, 400000, 800000],
        rock: [60, 300, 1500, 5000, 14000, 40000, 90000, 220000, 450000, 900000], arms: [60, 250, 1500, 5000, 9000, 16000, 28000, 50000, 90000, 160000, 280000, 500000, 900000] };
      let back = s.mv ? 1000000 : 0;
      for (const id in OLD) for (let l = (id === 'arms' ? 29 : 49); l < Math.min((lv[id] | 0), OLD[id].length * 10 - 1); l++) back += oldCost(OLD[id], l, 1); // 10 levels a tier then; 49 / 29 were the top hand levels
      s.wood = (s.wood || 0) + back;
    }
    // v3 removed treasure chests and warrior gear: the wood a save spent upgrading gear (saved as `g`, one level
    // per piece, 1 = just found) comes back, once
    if (v < 3 && Array.isArray(s.g)) {
      const BASE = [150, 200, 220, 250, 300, 350, 450, 550, 650, 800];
      let back = 0;
      s.g.forEach((lvl, i) => { for (let l = 1; l < Math.min(10, lvl | 0) && i < BASE.length; l++) back += Math.ceil(UP_X * BASE[i] * Math.pow(1.55, l - 1)); });
      s.wood = (s.wood || 0) + back;
    }
    // v4 re-cut every ladder (7 tiers of 5 levels, new tools, new prices, the top three tiers locked). The old
    // levels don't map onto the new ones, so a save from before starts every ladder again and gets back all the
    // wood it spent on them, at the prices of the time (10 levels a tier, the tier step 3x)
    if (v < 4) {
      const OLD = { chop: [12, 150, 900, 3000, 8000], haul: [15, 120, 700, 2400, 6500], arms: [60, 250, 1500], armor: [50, 200, 800, 3000, 10000],
        bow: [60, 250, 1500], garb: [50, 200, 800, 3000, 10000], blast: [60, 300, 1500, 5000, 14000] };
      let back = 0;
      for (const id in OLD) {
        const top = OLD[id].length * 10 - 1;
        for (let l = 0, n = Math.min(top, lv[id] | 0); l < n; l++) back += oldCost(OLD[id], l, 1.25);
        lv[id] = 0;
      }
      s.wood = (s.wood || 0) + back;
    }
    // v5: a tier is its tool plus 5 bought levels (it was 4, the fifth coming with the tier), and prices fell. A save
    // from before keeps each ladder's tier and level, and gets back what it paid above today's prices.
    if (v === 4) {
      let back = 0;
      for (const t of TRACKS) {
        const o = Math.max(0, Math.min(19, lv[t.id] | 0)), n = Math.floor(o / 5) * TIER_N + o % 5;
        for (let l = 0; l < o; l++) back += Math.ceil(1.25 * (t.p0 / UP_X) * (l % 5 === 4 ? Math.pow(8, Math.floor(l / 5) + 1) * 6 : Math.pow(8, Math.floor(l / 5)) * Math.pow(1.1, l % 5)));
        for (let l = 0; l < n; l++) back -= trackCost(t.id, l);
        lv[t.id] = n;
      }
      s.wood = (s.wood || 0) + Math.max(0, back);
    }
    // v11: Worker Health went from 7 upgrades of +100 (2,000 x n) to 10 levels of +50. Each old one becomes two new, so
    // workers keep their health up to the new top, and whatever was paid above today's prices comes back
    if (v < 11) {
      const o = Math.max(0, Math.min(7, lv.coat | 0));
      let back = 1000 * o * (o + 1);
      lv.coat = Math.min(COAT_N, o * 2);
      for (let l = 0; l < lv.coat; l++) back -= coatCost(l);
      s.wood = (s.wood || 0) + Math.max(0, back);
    }
    for (const t of TRACKS) state.lv[t.id] = Math.max(0, Math.min(trackMax(t.id), lv[t.id] | 0));
    state.lv.dam = Math.max(0, lv.dam | 0);
    state.lv.coat = Math.max(0, Math.min(COAT_N, lv.coat | 0));
    state.lv.heart = Math.max(0, Math.min(HEART_N, lv.heart | 0)); // (a save from before the health upgrade has none)
    const fam = s.fam || {};
    // fa: a row per job, in JOBS order, of [kits, teens, adults]. A save without it (before growing up) is all
    // kits, and one from before archers, demolition beavers or foragers has no row for them (none of that kind).
    JOBS.forEach((j, i) => {
      const a = j === 'healer' && v < 10 ? [0, 0, 0] : Array.isArray(s.fa) && Array.isArray(s.fa[i]) ? s.fa[i] : [fam[j] | 0, 0, 0]; // (that row was the foragers then, freed below)
      famAge[j] = [0, 1, 2].map(k => Math.max(0, a[k] | 0));
      state.fam[j] = famAge[j][0] + famAge[j][1] + famAge[j][2];
    });
    state.day = s.dy | 0;
    state.kills = s.kk | 0; state.lost = s.kl | 0;
    // save v10: lilies and foragers are gone. Foragers (a sixth row of `fa`, or fam.forager) become free beavers, and
    // lilies in hand come back as wood at LILY_WOOD each (a teen cost 3 lilies; it was 1,000 wood when lilies went)
    if (v < 10) {
      const a = Array.isArray(s.fa) && Array.isArray(s.fa[5]) ? s.fa[5] : [fam.forager | 0, 0, 0];
      for (let k = 0; k < 3; k++) { const n = Math.max(0, a[k] | 0); famAge.idle[k] += n; state.fam.idle += n; }
      fisheryRefund += Math.max(0, v >= 7 ? s.fi | 0 : Math.floor((s.fi | 0) * 0.3)) * LILY_WOOD; // added to the wood just below
    }
    const played = Object.values(fam).some(n => n > 0) || (s.total | 0) > 0; // the save ever had a family or wood
    // save v9: the safe zone. An older save has left it if it ever had a family or wood, or stands outside it
    state.ventured = v >= 9 ? !!s.vf : played || Math.hypot(+s.px || 0, +s.py || 0) > zoneR();
    state.grace = state.ventured ? Math.max(0, Math.min(GRACE_T, +s.gr || 0)) : 0; // a save without gr has no grace left
    // a save from before the quick first kits has used them up if it ever had a family or wood
    state.quick = s.qk !== undefined ? (v < 8 && (s.qk | 0) >= 2 ? QUICK_KITS : s.qk | 0) : played ? QUICK_KITS : 0;
    if (WEATHER_ON && Array.isArray(s.st) && 'NESW'.includes(s.st[0]) && s.st[1] > 0) state.storm = { k: s.st[0], t: Math.min(60, s.st[1]) }; // 60 = STORM_LEN (declared further down); a save from when storms lasted a whole cycle is cut to it
    state.wx = String(s.wx || '').replace(/[^NESW]/g, ''); // (a save without it has a plain day)
    state.mates = s.mates || 0;
    // females: compact [st, x, y, t] (st 0 wild, 1 follow, 2 nest)
    if (Array.isArray(s.fem)) state.females = s.fem.filter(f => Array.isArray(f) && typeof f[1] === 'number').map(f => ({ st: SAVE_FEM[f[0]] || 'wild', x: f[1], y: f[2], t: f[3] || 0 }));
    // the waits before the next wild females appear (a save without `fd` has none running)
    if (Array.isArray(s.fd)) mateDebt = s.fd.filter(t => typeof t === 'number' && t > 0).map(t => Math.min(t, MATE_RESPAWN));
    state.stance = SAVE_STANCE[s.sm | 0] || 'natural';
    // a save from before v6 kept time on a 120s day + 60s night: keep its place in the day or the night
    if (v < 6 && typeof s.cycle === 'number') { const c = s.cycle % 180; s.cycle = c < 120 ? c * 1.5 : DAY_LEN + (c - 120) * 3; }
    state.cycle = typeof s.cycle === 'number' ? s.cycle % CYCLE : 0;
    state.hp = typeof s.hp === 'number' && s.hp > 0 ? Math.min(s.hp, maxHp()) : maxHp(); state.wood = (s.wood || 0) + fisheryRefund + damRefund; fisheryRefund = damRefund = 0;
    // The workers' Rock track was removed (only demolition beavers break cliffs now): a save that bought levels of
    // it gets that wood back at today's prices, once (lv.rock isn't saved again)
    for (let l = 0, n = Math.min(49, lv.rock | 0), RC = [60, 300, 1500, 5000, 14000]; l < n; l++) state.wood += oldCost(RC, l, 1.25);
    // Zoomies was removed (everyone moves at one fixed pace now): a save that bought it gets that wood back, once
    for (let l = 0, n = Math.min(15, lv.speed | 0); l < n; l++) state.wood += Math.ceil(15 * Math.pow(1.6, l));
    state.gems = Math.max(0, s.or | 0); // (`or`: gems were ore until 2026-12-26, and a save's ore became gems one for one)
    state.meat = Math.max(0, s.mt | 0); // (nor meat)
    state.total = s.total || 0; state.felledCount = s.felledCount || 0;
    state.felled = new Set(felled);
    if (typeof s.px === 'number') { state.px = s.px; state.py = s.py; }
  } catch (e) {}
}
const roleN = j => state.fam[j]; // kits in a role
function save() {
  if (NOSAVE) return;
  const r = n => Math.round(n * 100) / 100;
  setCookie('db3_save', encodeURIComponent(JSON.stringify({
    v: 11, vf: state.ventured ? 1 : 0, gr: Math.ceil(state.grace), wood: r(state.wood), or: state.gems, mt: state.meat, total: r(state.total), felledCount: state.felledCount,
    lv: state.lv, hp: Math.ceil(player.hp), cycle: Math.round(state.cycle),
    fam: perJob(j => state.fam[j]), fa: JOBS.map(j => [0, 1, 2].map(a => ageN(j, a))), mates: state.mates,
    sm: SAVE_STANCE.indexOf(state.stance), dy: state.day, wx: state.wx, kk: state.kills, kl: state.lost, qk: state.quick, st: state.storm ? [state.storm.k, Math.round(state.storm.t)] : 0,
    fem: state.females.map(f => [SAVE_FEM.indexOf(f.st), Math.round(f.x), Math.round(f.y), Math.round(f.t || 0)]), fd: mateDebt.map(t => Math.ceil(t)), px: Math.round(state.px), py: Math.round(state.py),
  })));
  // beavers growing up always tick, so this is written every save
  try { localStorage.setItem('db3_build', JSON.stringify({ dv: 2, rv: 1, rk: restKey, c: [...canals], x: [...blasted], h: [...cliffDmg].map(([k, d]) => [k, Math.round(d * 10) / 10]), d: outposts.map(o => [o.cx, o.cy, o.lv, o.pd[0], o.pd[1]]), nm: [...damNames], g: growing.map(g => [g.key, g.age, 0, Math.round(g.t), r(g.carry)]) })); } catch (e) {}
  saveEvent(); saveHunt(); saveFriends(); saveBand(); saveFloats();
  if (homesDirty) { // (a home's timer runs while it is dirty, so this is written until every one has run out)
    const out = {}; let ticking = false;
    for (const k in homes) out[k] = [...homes[k]].map(([key, r]) => { if (r.t > 0) ticking = true; const o = [key, r.g, Math.ceil(r.t)]; if (r.at) o.push([r.at.cx, r.at.cy]); if (r.at && r.old) o.push(r.old.map(c => [c.cx, c.cy])); return o; });
    try { localStorage.setItem('db3_homes', JSON.stringify(out)); homesDirty = ticking; } catch (e) {}
  }
  if (state.felled.size !== savedFelled) {
    try { localStorage.setItem('db3_forest', encodeFelled()); savedFelled = state.felled.size; } catch (e) {}
  }
}
let savedFelled = -1;
load();
setInterval(save, 4000);
window.addEventListener('beforeunload', save);
window.addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
// ---------- keep the screen awake ----------
// The owner plays on a phone and it went dark when put down. A screen wake lock keeps the display on while the game
// is the visible tab (iOS 16.4+, Chrome, Firefox; ignored elsewhere). The browser drops the lock whenever the tab is
// hidden, and may refuse it (Low Power Mode), so ask again each time the tab shows and on every tap until one holds.
let wakeLock = null, wakeBusy = false;
async function keepAwake() {
  if (wakeLock || wakeBusy || document.hidden || !navigator.wakeLock) return;
  wakeBusy = true;
  try { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } catch (e) {}
  wakeBusy = false;
}
document.addEventListener('visibilitychange', keepAwake);
addEventListener('pointerdown', keepAwake);
keepAwake();

if (isCliff(Math.floor(state.px / CELL), Math.floor(state.py / CELL))) { state.px = (START_CX + 0.5) * CELL; state.py = 0.5 * CELL; }
const player = { x: state.px, y: state.py, a: 0, moving: false, chomp: 0, walk: 0, hp: state.hp }; // chomp stays 0: drawBeaver reads it on every beaver
const maxHpOf = b => Math.round((isMerc(b) ? mercHp(b.job) : b.job === 'badger' ? armorHp() * BADGER_HP : b.job === 'warrior' ? armorHp() : b.job === 'archer' ? garbHp() : b.job === 'worker' ? workerHp() : BUDDY_HP) * ageHp(b));
function newKit(job, x, y, age = 0) {
  const b = { job, age, hp: 0, down: false, carry: 0, logs: 0, x, y, a: Math.random() * 7, target: null, chompT: Math.random(), chomp: 0, jab: 0, jabCd: 0, walk: 0, moving: false };
  b.hp = maxHpOf(b);
  buddies.push(b);
  return b;
}
// Build the family from the saved job counts.
// On load every beaver with a job appears round you, where you left it (the owner: after a refresh the workers were
// gone and took ages to come back; everyone was made at the home dam, and only fighters and demolition beavers jump to
// you when left 800px behind). Free kits start at the dam you were last in (restDam), where they rest anyway.
function syncBuddies() {
  buddies.length = 0;
  const rest = restDam();
  for (const job of JOBS_FIRST) for (let age = 0; age < 3; age++) for (let i = 0; i < famAge[job][age]; i++) {
    let x = rest.x + (Math.random() - .5) * 80, y = rest.y + (Math.random() - .5) * 40;
    if (job !== 'idle') {
      const a = Math.random() * Math.PI * 2, r = 50 + Math.random() * 70;
      x = player.x + Math.cos(a) * r; y = player.y + Math.sin(a) * r;
      if (isCliff(Math.floor(x / CELL), Math.floor(y / CELL))) { x = player.x; y = player.y; }
    }
    newKit(job, x, y, age);
  }
}
syncBuddies();
let lockNag = -9; // when nag() last spoke
const nag = (msg) => { if (now - lockNag > 1.5) { lockNag = now; floatText(player.x, player.y - 44, msg, '#ffd678', 15); } };
// You hand out the jobs: + makes a free kit a worker, a warrior, an archer or a demolition beaver, − sends one home to rest.
const onFoot = (job, age) => buddies.filter(b => b.job === job && (b.age || 0) === age).sort((p, q) => (p.down - q.down) || (inSafeZone(q.x, q.y) - inSafeZone(p.x, p.y)));
// age: which kind to move (0 kit, 1 teen, 2 adult); the panel passes the one picked in its tabs
let selAge = 0;
function assign(job, dir, age = selAge) {
  let b;
  if (dir > 0) {
    if (crewFull()) return nag(`⚔️ Only ${crewTop()} can follow`);
    b = onFoot('idle', age)[0];
    if (!b) return nag(`🍼 No free ${state.fam.idle ? AGES[age][1] : 'kits'}`);
  } else {
    b = onFoot(job, age)[0];
    if (!b) return;
  }
  const to = dir > 0 ? job : 'idle', f = b.hp / maxHpOf(b);
  state.fam[b.job]--; state.fam[to]++;
  b.job = to; b.target = null; b.hauling = false; b.rockT = null; stalkOff(b); b.hp = f * maxHpOf(b);
  refreshUI(); save();
}
// Growing up: GROW_N of one kind and GROW_MEAT meat become one of the next, for good, GROW_T seconds later. Free ones
// go first, then workers, warriors, archers, demolition beavers (the JOBS order). They leave the family at once and
// spend the time in the lily pond of the dam you're at (a group in `growing`); the grown one keeps their wood and
// steps out of the pond at full health, always free, whatever job they had: it waits at the dam (the owner's, 2026-12-30).
const ageNm = (n, age) => AGES[age][n === 1 ? 0 : 1]; // '1 kit', '4 kits'
function growUp(age = selAge) {
  if (age >= 2) return;
  const pool = JOBS.flatMap(j => onFoot(j, age));
  if (pool.length < GROW_N) return nag(`🌱 Not enough ${ageNm(2, age)}`);
  if (!inSafeZone(player.x, player.y)) return nag('🔒 Must be at a dam');
  if (pondBusy(damKey(curDam())) >= POND_MAX) return nag('🌱 Pond is full');
  const price = GROW_MEAT[age];
  if (state.meat < price) return nag(`${MEAT_IC} Not enough meat`);
  state.meat -= price;
  const gone = pool.slice(0, GROW_N);
  let carry = 0;
  for (const b of gone) { carry += b.carry || 0; state.meat += b.meat || 0; state.fam[b.job]--; buddies.splice(buddies.indexOf(b), 1); }
  growing.push({ key: damKey(curDam()), age, carry, t: 0 });
  floatText(player.x, player.y - 60, `🌱 ${AGES[age + 1][0][0].toUpperCase() + AGES[age + 1][0].slice(1)} in ${GROW_TXT[age]}`, '#9bffb0', 17);
  refreshUI(); save();
}
// everyone rests: every kit is free
function restAll() {
  for (const b of buddies) if (b.job !== 'idle' && b.job !== 'badger' && !isMerc(b)) { state.fam[b.job]--; state.fam.idle++; b.job = 'idle'; b.target = null; b.hauling = false; b.rockT = null; b.hp = Math.min(b.hp, maxHpOf(b)); }
  refreshUI(); save();
}


// ---------- input ----------
const $ = id => document.getElementById(id);
const buildEl = $('build'), panelEl = $('panel'), panelOpen = () => !panelEl.classList.contains('hidden');
const keys = {};
// U and G open the panel on their page, or close it when it already shows that page
const panelKey = fam => { if (!panelOpen() || panelEl.classList.contains('famMode') !== fam) openUpgrades(fam); else setPanel(true); };
// what a key does, by its lower-case name (the number keys buy upgrades: HOTKEYS)
const KEY_DO = {
  u: () => panelKey(false), g: () => panelKey(true), z: sleepNight, b: toggleBuild, c: () => setDigging(!digging), v: placeOutpost,
  q: () => assign('worker', 1), e: () => assign('warrior', 1), r: () => assign('archer', 1), t: () => assign('demo', 1), y: () => assign('healer', 1), h: () => assign('stalker', 1), f: cycleStance, i: () => setBag(true), x: () => useItem(),
};
window.addEventListener('keydown', e => {
  if (e.target && e.target.matches && e.target.matches('input, textarea')) return; // typing a dam's name
  const k = e.key.toLowerCase();
  if (e.key === 'Escape' && !helpEl.classList.contains('hidden')) { setHelp(false); return; }
  if (!unitEl.classList.contains('hidden')) { if (e.key === 'Escape') setUnit(null); return; }
  if (e.key === 'Escape' && mapOpen && !setEl.classList.contains('hidden')) { openSet(false); return; }
  if (k === 'm' || (e.key === 'Escape' && mapOpen)) { setMap(!mapOpen); return; }
  if (mapOpen) return;
  if (bagOpen) { if (k === 'i' || e.key === 'Escape') setBag(false); return; }
  if (e.key === 'Escape' && !foundEl.classList.contains('hidden')) { setFound(null); return; }
  if (e.key === 'Escape' && hireAt) { setHire(null); return; }
  if (e.key === 'Escape' && offerR) { setOffer(null); return; }
  keys[k] = true;
  const hk = /^\d$/.test(e.key) ? HOTKEYS[(+e.key + 9) % 10] : undefined;
  const hu = hk && UPS.find(u => u.id === hk);
  if (hu) buy(hu); else if (hk) buyTrack(hk);
  if (e.key === 'Escape' && !wxInfoEl.classList.contains('hidden')) { setWxInfo(false); return; }
  if (e.key === 'Escape' && panelOpen()) { setPanel(true); return; }
  if (KEY_DO.hasOwnProperty(k)) KEY_DO[k]();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
});
window.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
// Phones/tablets: touch & hold anywhere, drag in a direction to steer (floating joystick).
// Desktop: click & hold to walk toward the cursor.
const IS_TOUCH = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window || navigator.maxTouchPoints > 0;
document.body.classList.toggle('touch', IS_TOUCH);
const JOY_R = 60;
let pointer = null; // { id, x, y, ox, oy, touch }: where it is, the joystick's base, and whether it steers as a joystick
cv.addEventListener('pointerdown', e => {
  if (pointer) return;
  if (buildEl.classList.contains('open')) setBuild(false); // the build menu: "tap outside to close" (the touch still steers)
  pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: e.clientX, oy: e.clientY, touch: e.pointerType !== 'mouse' || IS_TOUCH, x0: e.clientX, y0: e.clientY, t0: performance.now(), far: 0 };
  try { cv.setPointerCapture(e.pointerId); } catch (err) {}
  e.preventDefault();
});
cv.addEventListener('pointermove', e => {
  if (!pointer || e.pointerId !== pointer.id) return;
  pointer.x = e.clientX; pointer.y = e.clientY;
  pointer.far = Math.max(pointer.far, Math.hypot(e.clientX - pointer.x0, e.clientY - pointer.y0));
  if (pointer.touch) {
    // drag the base along if the finger goes past the rim, so steering never "runs out"
    const dx = pointer.x - pointer.ox, dy = pointer.y - pointer.oy, d = Math.hypot(dx, dy);
    if (d > JOY_R) { pointer.ox = pointer.x - dx / d * JOY_R; pointer.oy = pointer.y - dy / d * JOY_R; }
  }
});
const endPtr = e => { if (pointer && e.pointerId === pointer.id) pointer = null; };
// A TAP: down and up within TAP_MS without moving TAP_MOVE px. It steers nobody (too short to walk anywhere); it
// points the demolition crew at a cliff block (tapBlock).
const TAP_MS = 300, TAP_MOVE = 12;
cv.addEventListener('pointerup', e => {
  const p = pointer;
  if (p && e.pointerId === p.id && performance.now() - p.t0 <= TAP_MS && Math.max(p.far, Math.hypot(e.clientX - p.x0, e.clientY - p.y0)) <= TAP_MOVE && !tapStalk(e.clientX, e.clientY)) tapBlock(e.clientX, e.clientY);
  endPtr(e);
});
cv.addEventListener('pointercancel', endPtr);
cv.addEventListener('contextmenu', e => e.preventDefault());

// ---------- upgrades UI ----------
const upsEl = $('ups'), pTabsEl = $('pTabs'), unitEl = $('unit'); // (#unit: a unit's help page, see setUnit)
// THE MENUS IN WOOD (the owner's design set, 2026-12-20). The panel is a modal with two pages. Family: the whole
// family by job and age at a glance, the job rows and growing up. Upgrades: a tab for each unit, You and the dam
// you stand in, each with its cards and, for a unit, a table of what one beaver of each age does. (It was a
// full-screen list of collapsible sections, with the stats in a section of their own.)
// The family's colours are the units' own on the field (the owner's): the head bands (workers blue, demolition yellow,
// warriors red) and the archers' green cloak; free beavers are grey. The design set them to these shades.
const FAM_BRK = ['worker', 'demo', 'warrior', 'archer', 'stalker', 'healer']; // the HUD's family bar and the Family page, in the owner's order
const FAM_COL = { worker: '#5aa6f0', demo: '#ffd84d', warrior: '#ff6a5a', archer: '#7cc84a', healer: '#ffffff', stalker: '#b06cff', idle: '#b7ae9f' }; // (healers: white, the owner's)
const UP_TABS = [ // tab id, the unit whose cards and stats it holds, icon, name, colour strip
  { id: 'work', job: 'worker', ic: '🪓', nm: 'Workers' },
  { id: 'fight', job: 'warrior', ic: '🗡️', nm: 'Warriors' },
  { id: 'arch', job: 'archer', ic: '🏹', nm: 'Archers' },
  { id: 'stalk', job: 'stalker', ic: '🥷', nm: 'Stalk' },
  { id: 'heal', job: 'healer', ic: '✨', nm: 'Heal' },
  { id: 'demo', job: 'demo', ic: '🧨', nm: 'Demo' },
  { id: 'you', ic: '👑', nm: 'You', col: '#c9a6ff' },
  { id: 'dam', ic: '🏗️', nm: 'Dam', col: FAM_COL.idle },
];
let upTab = 'work'; // the Upgrades page's open tab (not saved)
const panes = {};
for (const t of UP_TABS) {
  const w = document.createElement('div');
  w.className = 'uTab';
  w.innerHTML = `<button role="tab"><span class="strip" style="background:${t.col || FAM_COL[t.job]}"></span><i class="em">${t.ic}</i><b>${t.nm}</b></button><span class="badge"></span>`;
  t.$b = w.querySelector('button'); t.$n = w.querySelector('.badge');
  t.$b.onclick = () => { upTab = t.id; upsEl.scrollTop = 0; refreshUI(); };
  pTabsEl.appendChild(w);
  const p = document.createElement('div'); p.className = 'pane'; upsEl.appendChild(p); panes[t.id] = p;
}
const famPane = document.createElement('div');
famPane.className = 'pane fam';
upsEl.appendChild(famPane);
const fmtP = n => n < 1e6 ? Math.floor(n).toLocaleString('en-US') : fmt(n); // a price or stat in full: 3,070
const numStr = v => v >= 100 ? fmtP(Math.round(v)) : String(+v.toFixed(2));
// One upgrade card: icon, name, what it does now, level, the tool ladder (tracks only), pips and the buy button
function upCard(pane, ic, nPips, ladder) {
  const el = document.createElement('div');
  el.className = 'uCard';
  el.innerHTML = `<div class="uTop"><span class="uIc em">${ic}</span><span class="uTx"><span class="uNm"></span><span class="uNow"></span></span><b class="uLv"></b></div>
    ${ladder ? '<div class="ladder"></div>' : ''}<div class="pips">${'<i></i>'.repeat(nPips)}</div>
    <button class="buy"><span class="bL"><span class="bMain"></span><span class="bWhy"></span></span><span class="bCost"></span></button>`;
  pane.appendChild(el);
  const q = s => el.querySelector(s);
  // the parts the refresh writes to, found once (the card's HTML is never rebuilt, only what is inside these)
  return { el, $ic: q('.uIc'), $nm: q('.uNm'), $now: q('.uNow'), $lv: q('.uLv'), $ladder: q('.ladder'), pips: [...el.querySelectorAll('.pips i')], $buy: q('.buy'), $main: q('.bMain'), $why: q('.bWhy'), $cost: q('.bCost'), ok: false };
}
// A buy button: what one more buys, a line under it (why not, or the new tool), and the price. One that can't be
// bought is striped, not disabled, so it still reads; a tap on it does nothing (buy and buyTrack check the price).
function setBuy(c, main, why, price, ok, max, tier, gems = 0) {
  c.$main.textContent = main; c.$why.textContent = why;
  const cost = max ? '' : `<i class="em">🪵</i>${fmtP(price)}${gems ? ` <i class="em">${GEM_IC}</i>${gems}` : ''}`;
  if (c.$cost.dataset.h !== cost) { c.$cost.dataset.h = cost; c.$cost.innerHTML = cost; }
  c.$buy.classList.toggle('no', !ok); c.$buy.classList.toggle('max', max); c.$buy.classList.toggle('tier', !!tier && ok);
  c.$buy.setAttribute('aria-disabled', String(!ok));
  c.ok = ok;
}
const levelTx = (c, l, n) => { const h = `${l}<small>/${n}</small>`; if (c.$lv.dataset.h !== h) { c.$lv.dataset.h = h; c.$lv.innerHTML = h; } };
// What a ladder's level does, in a few words: the card's second line
function trackDesc(id, l) {
  const T = tierOf(id, l);
  if (id === 'chop') { const c = chopHand(l); return `${numStr(c.dmg)} damage a swing${c.n > 1 ? ` · ${c.n} trees at once` : ''}`; }
  if (id === 'haul') return `Each worker carries ${numStr(kitCap(l))}`;
  if (id === 'arms') return `${numStr(spearDmg(l))} damage a jab`;
  if (id === 'armor') return `${numStr(armorHp(l))} HP each`;
  if (id === 'bow') return `${numStr(bowDmg(l))} damage a${T ? 'n arrow' : ' stone'}`;
  if (id === 'blast') { const d = demoDmg(l), n = blastBlocks(l); return `${numStr(d)} a throw to ${n} block${n > 1 ? 's' : ''}`; }
  if (id === 'bless') { const n = roleN('healer'); return `Each heals ${numStr(healHp(l))} HP to the ${healN(l)} most hurt` + (n > 1 ? ` · all ${n}: ${numStr(healTotal(l))}` : ''); }
  if (id === 'stab') return `${numStr(stabDmg(l))} a stab · ${numStr(stabDmg(l) * AMB_X)} in an ambush`;
  return `${numStr(garbHp(l))} HP each`;
}
// [what the ladder governs (the grey word by its name), its stat at level l, the stat's unit]: the buy button says
// only the stat before and after (the owner's: the new value, not the tool's name and a sentence)
const TRACK_UI = {
  chop: ['tree cutting', l => chopHand(l).dmg, ''],
  haul: ['wood carried', l => kitCap(l), ''],
  arms: ['spear damage', l => spearDmg(l), ''],
  armor: ['warrior health', l => armorHp(l), ' HP'],
  bow: ['shot damage', l => bowDmg(l), ''],
  garb: ['archer health', l => garbHp(l), ' HP'],
  blast: ['cliff breaking', l => demoDmg(l), ''],
  stab: ['stab damage', l => stabDmg(l), ''],
  bless: ['healing every 3s', l => healHp(l), ' HP'],
};
const trackStep = (id, l) => { const U = TRACK_UI[id]; return `⬆ ${numStr(U[1](l))} → ${numStr(U[1](l + 1))}${U[2]}` + (id === 'bless' && isTierUp(id, l) ? ` · 🦫 ${healN(l + 1)}` : ''); };
const trackCards = TRACKS.map(tr => {
  const tab = UP_TABS.find(t => t.job === tr.job), c = upCard(panes[tab.id], tr.tiers[0][0], TIER_L, true);
  c.$nm.innerHTML = `${tr.nm} <small>${TRACK_UI[tr.id][0]}</small>`;
  c.$buy.onclick = () => buyTrack(tr.id);
  c.tr = tr; c.tab = tab.id;
  return c;
});
// the dam's name, first on the Dam tab: type and press Enter (or tap away) to keep it; empty brings back the old name
const damNameRow = document.createElement('div');
damNameRow.className = 'damNm';
damNameRow.innerHTML = `<label for="damNmIn">✏️ Name</label><input id="damNmIn" type="text" maxlength="${DAM_NAME_MAX}" autocomplete="off" enterkeyhint="done" aria-label="Name this dam"><button id="damNmOk" aria-label="Save the dam's name">Save</button>`;
panes.dam.appendChild(damNameRow);
const $damNmIn = damNameRow.querySelector('input');
const keepDamName = () => { if (inSafeZone(player.x, player.y)) nameDam(curDam(), $damNmIn.value); };
$damNmIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $damNmIn.blur(); } if (e.key === 'Escape') { $damNmIn.value = damNames.get(damKey(curDam())) || ''; $damNmIn.blur(); } });
$damNmIn.addEventListener('blur', keepDamName);
damNameRow.querySelector('button').onclick = () => $damNmIn.blur(); // blur saves; a tap on Save already blurs, this covers a click while unfocused
// The upgrades that aren't ladders (UPS): growing the dam you stand in, the workers' Health, your own health
const damGrows = d => d.lv - (d.main ? 0 : 1); // Grows bought at this dam (a built dam starts at lv 1)
const UP_UI = { // tab, name, grey word, pips, the second line, the buy button's step, the level shown
  dam: { tab: 'dam', nm: 'Grow the Dam', n: HOME_GROWS.length, top: () => damTop(curDam()), now: () => `Room for ${popCap()} in the family · +${POP_PER} a Grow`, step: () => `⬆ Room ${popCap()} → ${popCap() + POP_PER}`, lv: () => damGrows(curDam()) },
  coat: { tab: 'work', nm: 'Health', n: COAT_N, now: l => `${fmtP(workerHp(l))} HP each`, step: l => `⬆ ${fmtP(workerHp(l))} → ${fmtP(workerHp(l + 1))} HP`, lv: l => l },
  heart: { tab: 'you', nm: 'Your Health', n: HEART_N, now: l => `${fmtP(maxHp(l))} HP`, step: l => `⬆ ${fmtP(maxHp(l))} → ${fmtP(maxHp(l + 1))} HP`, lv: l => l },
};
const btns = UPS.map(u => {
  const U = UP_UI[u.id], c = upCard(panes[U.tab], u.ic, U.n, false);
  c.$nm.textContent = U.nm;
  c.$buy.onclick = () => buy(u);
  c.u = u; c.tab = U.tab;
  return c;
});
// Stats: what one beaver of the tab's unit does at each age, with the upgrades bought so far (the owner asked for
// it). Everything is read from the same functions the game uses, so it can't drift from play.
const statEls = {};
for (const t of UP_TABS) if (t.job) { const el = document.createElement('div'); el.className = 'dTab'; el.setAttribute('role', 'table'); panes[t.id].appendChild(el); statEls[t.job] = el; }
const STAT_NM = { worker: 'worker', warrior: 'warrior', archer: 'archer', demo: 'demolition beaver', healer: 'healer', stalker: 'stalker' };
function statRows(job) {
  const n1 = v => v >= 100 ? fmt(Math.round(v)) : String(Math.round(v * 10) / 10), sec = v => (Math.round(v * 100) / 100) + 's';
  const A3 = f => [0, 1, 2].map(a => f({ age: a }, a));
  if (job === 'worker') { const c = chopHand(); return [
    ['Health', A3(b => Math.round(workerHp() * ageHp(b)))],
    ['Chop a swing' + (c.n > 1 ? ` (${c.n} trees)` : ''), A3(b => n1(c.dmg * ageX(b)))],
    ['A swing every', A3(b => sec(c.cd / ageSpd(b)))],
    ['Chop a second', A3(b => n1(c.dmg * ageX(b) * ageSpd(b) / c.cd))],
    ['Load', A3(b => fmt(capOf({ ...b, job: 'worker' })))],
    ['Meat carried', A3(b => meatCap(b))],
    ['Haul speed vs you', A3((b, a) => Math.round(HAUL_SPEED[a] / SPEED * 100) + '%')]]; }
  if (job === 'warrior') return [
    ['Health', A3(b => fmt(Math.round(armorHp() * ageHp(b))))],
    ['Damage a jab', A3(b => n1(jabDmg() * ageX(b)))],
    ['A jab every', A3(b => sec(JAB_CD / ageSpd(b)))],
    ['Damage a second', A3(b => n1(jabDmg() * ageX(b) * ageSpd(b) / JAB_CD))]];
  if (job === 'archer') return [
    ['Health', A3(b => fmt(Math.round(garbHp() * ageHp(b))))],
    ['Damage a shot', A3(b => n1(bowDmg() * ageX(b)))],
    ['A shot every', A3(b => sec(BOW_CD / ageSpd(b)))],
    ['Damage a second', A3(b => n1(bowDmg() * ageX(b) * ageSpd(b) / BOW_CD))],
    ['Range', A3(() => Math.round(BOW_RANGE / CELL * M_PER_CELL) + ' m')]];
  if (job === 'stalker') return [
    ['Health', A3(b => Math.round(BUDDY_HP * ageHp(b)))],
    ['Damage a stab', A3(b => n1(stabDmg() * ageX(b)))],
    ['A stab every', A3(() => sec(STAB_CD))],
    ['Ambush damage', A3(b => n1(stabDmg() * AMB_X * ageX(b)))],
    ['Spots enemies', A3(() => Math.round(SCOUT_R / CELL * M_PER_CELL) + ' m')],
    ['Hides you by', A3(() => Math.round(HUSH * 100) + '%')]];
  if (job === 'healer') return [
    ['Health', A3(b => Math.round(BUDDY_HP * ageHp(b)))],
    ['Heals by', A3(b => numStr(healHp() * ageLoad(b)) + ' HP')],
    ['A heal every', A3(() => sec(MEND_CD))],
    ['Beavers healed', A3(() => healN())]];
  return [
    ['Health', A3(b => Math.round(BUDDY_HP * ageHp(b)))],
    ['Cliff damage a throw', A3(b => n1(demoDmg() * ageX(b)))],
    ['A throw every', A3(b => sec(DEMO_CD / ageSpd(b)))],
    ['Throws to open a low block', A3(b => Math.ceil(CLIFF_HP / (demoDmg() * ageX(b))))],
    ['Blocks a throw hits', A3(() => blastBlocks())],
    ['Gems carried', A3(() => GEM_CAP)]];
}
function refreshStats() { // only the open tab's table is written
  const t = UP_TABS.find(x => x.id === upTab), el = t && t.job && statEls[t.job];
  if (!el) return;
  const html = `<h4>One ${STAT_NM[t.job]} of each age</h4><div class="dRow hd"><span></span>${AGES.map(g => `<span>${g[2]}</span>`).join('')}</div>`
    + statRows(t.job).map(([nm, v]) => `<div class="dRow"><span>${nm}</span>${v.map(x => `<span>${x}</span>`).join('')}</div>`).join('');
  if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; }
}
// Family: who's in the family and what they do. One budget: every beaver is free (resting at a dam) or has one of
// the jobs below; + only ever takes a free one of the chosen age, − frees one.
const KJOBS = [ // the Family page's rows, in the design's order
  { j: 'worker', ic: '🪓', nm: 'Workers', key: 'Q', col: FAM_COL.worker },
  { j: 'demo', ic: '🧨', nm: 'Demolition', key: 'T', col: FAM_COL.demo },
  { j: 'warrior', ic: '🗡️', nm: 'Warriors', key: 'E', col: FAM_COL.warrior },
  { j: 'archer', ic: '🏹', nm: 'Archers', key: 'R', col: FAM_COL.archer },
  { j: 'stalker', ic: '🥷', nm: 'Stalkers', key: 'H', col: FAM_COL.stalker },
  { j: 'healer', ic: '✨', nm: 'Healers', key: 'Y', col: FAM_COL.healer },
];
const FCOLS = KJOBS.map(k => [k.j, k.col, `<i class="em">${k.ic}</i>`, k.nm]).concat([['idle', FAM_COL.idle, '<small>FREE</small>', 'Free']]); // the table's columns
famPane.innerHTML = `<div class="dTab fTab" role="table" aria-label="Family by job and age">
    <div class="fHd"><b id="fTot"></b>${FCOLS.map(([j, col, hd, nm]) => `<div class="fCol" title="${nm}"><div>${hd}<b id="fc_${j}" style="color:${col}"></b></div><i style="background:${col}"></i></div>`).join('')}</div>
    ${AGES.map((g, a) => `<div class="dRow">${['<span>' + g[2] + '</span>'].concat(FCOLS.map(([j]) => `<span id="fa_${j}_${a}"></span>`)).join('')}</div>`).join('')}
  </div>
  <div class="kAges" role="tablist">${AGES.map((g, a) => `<button class="kAge" data-a="${a}" role="tab"><i class="em" style="font-size:${[16, 21, 26][a]}px">🦫</i><span><b>${g[2]}</b><small></small></span></button>`).join('')}</div>
  <div class="kFree" role="status"><b id="kFree">0</b><span><b id="kFreeLb">Free kits</b></span></div>
  <div class="kTip">Tap a job below to see what it does</div>
  <div class="kRows">${KJOBS.map(k => `<div class="kRow" id="kr_${k.j}"><span class="strip" style="background:${k.col}"></span><i class="em">${k.ic}</i><span class="kNm" role="button" tabindex="0" aria-label="About ${k.nm}">${k.nm} <span class="key">[${k.key}]</span></span><b class="kN"></b>
    <button class="kB" data-j="${k.j}" data-d="-1" aria-label="Free one of the ${k.nm}">−</button><button class="kB plus" data-j="${k.j}" data-d="1" aria-label="Add one to the ${k.nm}">+</button></div>`).join('')}
    <button class="kAll" id="kAll"><i class="em">🔄</i>Reset all kits</button></div>
  <button class="kGrow" id="kGrow"><span class="gMain"></span><span class="gWhy"></span></button>
  <div class="famNote" id="famNote"></div>`;
// the parts refreshKits writes to, found once (the page's HTML is never rebuilt)
const kAgeTabs = [...famPane.querySelectorAll('.kAge')].map(el => ({ el, $n: el.querySelector('small') }));
const kRows = KJOBS.map(k => { const row = famPane.querySelector('#kr_' + k.j); return { k, row, $n: row.querySelector('.kN'), $minus: row.querySelector('[data-d="-1"]'), $plus: row.querySelector('[data-d="1"]') }; });
const fCells = FCOLS.map(([j]) => ({ j, $n: $('fc_' + j), ages: AGES.map((g, a) => $(`fa_${j}_${a}`)) }));
const $kFree = famPane.querySelector('.kFree'), $kGrow = $('kGrow'), $gMain = $kGrow.querySelector('.gMain'), $gWhy = $kGrow.querySelector('.gWhy');
famPane.querySelectorAll('.kB').forEach(b => { b.onclick = () => assign(b.dataset.j, +b.dataset.d); });
for (const { el } of kAgeTabs) el.onclick = () => { selAge = +el.dataset.a; growArm = -1e9; refreshUI(); };
// growing up can't be undone, so the button asks for a second tap
let growArm = -1e9; // (not -9: performance.now() starts near 0, so the button looked armed for 4s after loading)
$kGrow.onclick = () => {
  if ($kGrow.classList.contains('no')) return;
  if (performance.now() - growArm < 4000) { growArm = -1e9; growUp(); }
  else { growArm = performance.now(); refreshUI(); }
};
$('kAll').onclick = restAll;
function buyTrack(id) {
  const tr = TR[id], l = state.lv[id];
  if (l >= trackMax(id)) return;
  if (!inSafeZone(player.x, player.y)) return nag('🔒 Must be at a dam');
  const c = trackCost(id, l), g = trackGems(id, l);
  if (state.wood < c || state.gems < g) return;
  const up = isTierUp(id, l), hpWas = new Map(buddies.map(b => [b, maxHpOf(b)]));
  state.wood -= c; state.gems -= g; state.lv[id]++;
  const [ic, nm] = tr.tiers[tierOf(id)];
  if (up) { floatText(player.x, player.y - 56, `${ic} NEW TIER: ${nm.toUpperCase()}!`, '#9bffb0', 21); shake = Math.max(shake, 6); }
  for (const b of buddies) b.hp += maxHpOf(b) - hpWas.get(b); // new armor or garb counts right away
  refreshUI(); save();
}
function refreshKits(fs, capN) {
  const A = AGES[selAge], nm = n => n === 1 ? A[0] : A[1];
  const all = AGES.map((g, a) => JOBS.reduce((n, j) => n + ageN(j, a), 0)), frees = AGES.map((g, a) => ageN('idle', a)), free = frees[selAge]; // by age: every beaver, and the free ones
  $('fTot').innerHTML = `${fs}<small> /${capN}</small>`;
  for (const { j, $n, ages } of fCells) {
    $n.textContent = j === 'idle' ? state.fam.idle : roleN(j);
    ages.forEach((el, a) => { const n = ageN(j, a); el.textContent = n || '–'; el.classList.toggle('z', !n); });
  }
  kAgeTabs.forEach(({ el, $n }, a) => {
    el.classList.toggle('on', a === selAge); el.setAttribute('aria-selected', a === selAge);
    $n.textContent = all[a];
  });
  $('kFree').textContent = free;
  $('kFreeLb').textContent = `Free ${nm(free)}`;
  $kFree.classList.toggle('has', free > 0);
  for (const { k, row, $n, $minus, $plus } of kRows) {
    const n = ageN(k.j, selAge);
    $n.textContent = n;
    row.classList.toggle('zero', !n);
    $minus.disabled = !n;
    $plus.disabled = !free || crewFull();
  }
  // Grow up: GROW_N of the picked age into one of the next
  const have = all[selAge], armed = performance.now() - growArm < 4000;
  $kGrow.style.display = selAge >= 2 ? 'none' : '';
  if (selAge < 2) {
    const N = AGES[selAge + 1];
    const fc = GROW_MEAT[selAge], short = state.meat < fc;
    const d = curDam(), inPond = d ? pondBusy(damKey(d)) : 0, full = inPond >= POND_MAX, no = have < GROW_N || short || full;
    const main = `<i class="em">🌱</i><span>${GROW_N} ${ageNm(GROW_N, selAge)} +</span><i class="em">${MEAT_IC}</i><span>${fc} → 1 ${N[0]}</span>`;
    if ($gMain.dataset.h !== main) { $gMain.dataset.h = main; $gMain.innerHTML = main; }
    $kGrow.classList.toggle('no', no);
    $kGrow.classList.toggle('arm', armed && !no);
    $gWhy.textContent = full ? 'Pond is full'
      : have < GROW_N ? `Not enough ${nm(2)}`
      : short ? 'Not enough meat'
      : armed ? `⚠️ Tap again: this can't be undone` : '';
  }
  $('kAll').disabled = !KJOBS.some(k => roleN(k.j));
}
function refreshTracks(safeNow) {
  for (const c of trackCards) {
    const tr = c.tr, id = tr.id, l = state.lv[id], T = tierOf(id), st = stepOf(id), maxed = l >= trackMax(id), price = trackCost(id, l), gems = trackGems(id, l), up = isTierUp(id, l);
    const [ic] = tr.tiers[T], nx = tr.tiers[T + 1]; // nx: the next tier's [icon, name], if there is one
    if (c.$ic.textContent !== ic) c.$ic.textContent = ic;
    c.$now.textContent = trackDesc(id, l);
    levelTx(c, st, TIER_L);
    const lad = tr.tiers.map((t, k) => `<span class="${k >= woodTiers(id) ? 'lock' : k < T ? 'done' : k === T ? 'cur' : ''}" title="${t[1]}"><i class="em">${k >= woodTiers(id) ? '🔒' : t[0]}</i></span>`).join('');
    if (c.$ladder.dataset.h !== lad) { c.$ladder.dataset.h = lad; c.$ladder.innerHTML = lad; }
    c.pips.forEach((p, k) => p.classList.toggle('on', k < st));
    const ok = !maxed && state.wood >= price && state.gems >= gems && safeNow;
    if (maxed) setBuy(c, 'Maxed', nx ? '🔒 Locked' : 'Last tool', 0, false, true);
    else setBuy(c, trackStep(id, l), up ? `New tool: ${nx[0]} ${nx[1]}` : ok ? '' : 'Not enough wood', price, ok, false, up, gems);
    if (up && !ok && !maxed) c.$why.textContent = state.wood < price ? 'Not enough wood' : state.gems < gems ? 'Not enough gems' : `New tool: ${nx[1]}`;
  }
}
// The Family & Upgrades panel only opens inside a dam's safe ring (the Family and Upgrades buttons, or G / U),
// and closes itself as soon as you walk out.
function setPanel(hidden) {
  if (!hidden && !inSafeZone(player.x, player.y)) hidden = true;
  panelEl.classList.toggle('hidden', hidden);
  if (hidden && !unitEl.classList.contains('hidden')) setUnit(null);
  document.body.classList.toggle('panelOpen', !hidden);
  if (hidden && document.activeElement === $damNmIn) $damNmIn.blur();
  if (!hidden && buildEl.classList.contains('open')) setBuild(false); // one thing at a time
}
// One panel, two pages (the owner asked for Family apart from Upgrades): #panel.famMode shows the Family page, without
// it the tabs and the open tab's page.
function openUpgrades(fam) {
  fam = fam === true;
  if (!inSafeZone(player.x, player.y)) return nag('🔒 Must be at a dam');
  panelEl.classList.toggle('famMode', fam);
  $('pTitle').textContent = fam ? 'Family' : 'Upgrades'; $('pIc').textContent = fam ? '🦫' : '🛠️';
  upsEl.scrollTop = 0;
  setPanel(false); refreshUI();
}
$('famBtn').onclick = () => openUpgrades(true);
$('crew').onclick = () => openUpgrades(true); // the family bar on the HUD (a nudge outside a dam's ring)
$('sleepBtn').onclick = sleepNight;
// The Upgrades button sits on screen above Build and shows only inside a dam's ring (body.safe, set each frame).
// It used to be a button drawn in the world under every dam; the owner asked for it on screen.
$('upBtn').onclick = () => openUpgrades(false);
$('toggle').onclick = () => setPanel(true);
$('pClose').onclick = () => setPanel(true); // (hidden: the ✕ in the header closes it now)
// the dim behind an open menu: a tap on it closes the topmost (How to play, then the map, then the panel)
$('shade').onclick = () => { if (!helpEl.classList.contains('hidden')) setHelp(false); else if (mapOpen) setMap(false); else if (bagOpen) setBag(false); else setPanel(true); };
setPanel(true);
function buy(u) {
  const l = lvOf(u);
  if (l >= u.max || (u.id === 'dam' && damFull(curDam()))) return;
  if (!inSafeZone(player.x, player.y)) return nag('🔒 Must be at a dam');
  const c = cost(u);
  if (state.wood < c) return;
  state.wood -= c;
  if (u.id === 'dam') {
    const d = curDam();
    growDam(d);
    floatText(d.x, d.y - 20, `🦫 Room ${popCap()}`, '#7fd3ff', 22);
    shake = Math.max(shake, 6);
  } else if (u.id === 'coat') {
    state.lv.coat++;
    floatText(player.x, player.y - 70, `🧥 Workers ${fmt(workerHp())} health!`, '#9fd0ff', 22);
  } else {
    state.lv.heart++; player.hp = maxHp(); // your health: the new tier comes full
    floatText(player.x, player.y - 70, `❤️ ${fmt(maxHp())} health!`, '#ff9eb0', 22);
  }
  refreshUI();
}
const $meat = $('meat'), $ore = $('ore'), $wood = $('wood'), $ring = $('ring'), $ringArc = $('ringArc'), $ringIc = $('ringIc');
const $hpFill = $('hpFill'), $hpN = $('hpN'), $famHud = $('famHud'), $brk = $('famBrk'), $upN = $('upN'), $pWood = $('pWood');
const RING_C = 2 * Math.PI * 20;
// the menus' header writes big numbers short, as the design does: 1.2K, 12K, 1.2M
function fmtS(n) {
  n = Math.floor(n);
  if (n < 10000) return '' + n; // in full up to 9999 (the owner's), then 10K, 12.4K …
  const u = ['K', 'M', 'B', 'T']; let i = -1, v = n;
  while (v >= 1000 && i < u.length - 1) { v /= 1000; i++; }
  return (v < 100 ? Math.floor(v * 10) / 10 : Math.floor(v)) + u[i];
}
const resHtml = () => `<span><i class="em">🪵</i>${fmtS(state.wood)}</span><span><i class="em">${GEM_IC}</i>${fmtS(state.gems)}</span><span><i class="em">${MEAT_IC}</i>${fmtS(state.meat)}</span>`;
function refreshUI() {
  const safeNow = inSafeZone(player.x, player.y), open = panelOpen(), fam = panelEl.classList.contains('famMode');
  if (!safeNow && open) setPanel(true);
  const d = curDam();
  for (const c of btns) {
    const u = c.u, U = UP_UI[u.id], l = lvOf(u), maxed = l >= u.max || (u.id === 'dam' && damFull(d)), price = cost(u), ok = !maxed && state.wood >= price && safeNow;
    c.$now.textContent = U.now(l);
    const top = U.top ? U.top() : U.n; // a built dam has fewer Grows than the home dam, so it shows fewer pips
    levelTx(c, U.lv(l), top);
    c.pips.forEach((p, k) => { p.classList.toggle('on', k < U.lv(l)); p.style.display = k < top ? '' : 'none'; });
    if (u.id === 'dam') { const h = `Grow the Dam <small>${damName(d)}</small>`; if (c.$nm.dataset.h !== h) { c.$nm.dataset.h = h; c.$nm.innerHTML = h; } }
    if (maxed) setBuy(c, 'Maxed', u.id === 'dam' ? 'Fully grown' : '', 0, false, true);
    else setBuy(c, U.step(l), ok ? '' : 'Not enough wood', price, ok, false);
  }
  refreshTracks(safeNow);
  refreshBuild();
  $wood.textContent = fmtS(state.wood); // short, as the design writes them: 1.2K
  if ($ore) $ore.textContent = fmtS(state.gems);
  if ($meat) $meat.textContent = fmtS(state.meat);
  const capN = popCap(), fs = famSize();
  // the kits on the way, in pink: only from nests with room, so one waiting for room isn't counted (the owner's)
  const due = LITTER * byState('nest').filter(nestHasRoom).length, fh = fs + (due ? `<i class="due">+${due}</i>` : '') + '/' + capN;
  if ($famHud.dataset.h !== fh) { $famHud.dataset.h = fh; $famHud.innerHTML = fh; }
  // beside it, the family at a glance (the owner's): workers, demolition, warriors, archers and the free ones, each in
  // its colour, as long as its share
  const brk = FAM_BRK.concat('idle').map(j => [j, state.fam[j]]).filter(x => x[1]).map(([j, n]) => `<span style="flex:${n};background:${FAM_COL[j]}">${n}</span>`).join('') + (band.on ? `<span style="flex:${MERC_ROOM};background:#c79af2">⚔️</span>` : ''); // (and the mercenary's room)
  if ($brk.dataset.h !== brk) { $brk.dataset.h = brk; $brk.innerHTML = brk; }
  refreshKits(fs, capN);
  // the tabs: what you could buy on each right now, and which is open
  let total = 0;
  for (const t of UP_TABS) {
    const n = trackCards.filter(c => c.tab === t.id && c.ok).length + btns.filter(c => c.tab === t.id && c.ok).length;
    total += n;
    t.$n.textContent = n || '';
    const on = t.id === upTab; t.$b.classList.toggle('on', on); t.$b.setAttribute('aria-selected', on); panes[t.id].classList.toggle('on', on && !fam);
  }
  famPane.classList.toggle('on', fam);
  $upN.textContent = total || '';
  $('famFree').textContent = state.fam.idle || '';
  if (open && !fam) refreshStats();
  $damNmIn.placeholder = damDefault(d); if (document.activeElement !== $damNmIn) $damNmIn.value = damNames.get(damKey(d)) || '';
  const rh = resHtml(); if ($pWood.dataset.h !== rh) { $pWood.dataset.h = rh; $pWood.innerHTML = rh; }
  // under the grow button: nests and females being led (it also said "find females" all the time; that is on the free count now)
  const fol = byState('follow').length, nests = byState('nest');
  const parts = [];
  if (nests.length) {
    const due = nests.filter(nestHasRoom);
    if (!due.length) parts.push('🦫 No room for kits: grow the dam');
    else {
      const left = Math.ceil(GESTATION - Math.max(...due.map(f => f.t)));
      parts.push(`🪺 ${nests.length} nesting · kits in ${fmtT(left)}` + (due.length < nests.length ? ' · 🦫 no room for the rest' : ''));
    }
  }
  if (fol) parts.push(nestRoom() >= 1 ? `💕 Leading ${fol}: bring them to a dam` : `💕 Leading ${fol}: no room for their kits yet`);
  if (band.on) parts.push(`⚔️ ${mercQ(band.on).nm} along: ${crewSize()}/${crewTop()} following`);
  $('famNote').textContent = parts.join(' · ');
  refreshTally();
  // day/night ring drains through the current phase
  const night = isNight();
  const phaseLeft = night ? CYCLE - state.cycle : DAY_LEN - state.cycle;
  const frac = phaseLeft / (night ? NIGHT_LEN : DAY_LEN);
  $ringArc.style.strokeDasharray = `${RING_C * frac} ${RING_C}`;
  $ringArc.style.stroke = night ? '#9aa6ff' : '#ffcf5a';
  $ringIc.textContent = night ? '🌙' : '☀️';
  $ring.classList.toggle('dusk', !night && phaseLeft <= 10);
  $ring.setAttribute('aria-label', night ? `Night, ${fmtT(phaseLeft)} to dawn` : `Day, ${fmtT(phaseLeft)} to dusk`);
  const hpF = Math.max(0, player.hp) / maxHp();
  $hpFill.style.width = (hpF * 100) + '%';
  $hpFill.style.background = hpF > 0.5 ? '#ff6b8a' : hpF > 0.25 ? '#ff8a3d' : '#ff3d3d';
  $hpN.textContent = Math.ceil(Math.max(0, player.hp));
}
function fmt(n) {
  n = Math.floor(n);
  if (n < 1e4) return n.toString();
  const u = ['K', 'M', 'B', 'T', 'Qa', 'Qi'];
  let i = -1; let v = n;
  while (v >= 1000 && i < u.length - 1) { v /= 1000; i++; }
  return v.toFixed(v < 10 ? 2 : v < 100 ? 1 : 0) + u[i];
}
setInterval(refreshUI, 150);
// How to play: opened from the ? on the map's header (the wood-style HUD; it was a ? button in the bottom-right corner)
const helpEl = $('help');
const setHelp = open => { helpEl.classList.toggle('hidden', !open); if (!open) setRestart(false); if (open) helpEl.querySelector('#helpBody').scrollTop = 0; };
$('mapHelp').onclick = e => { e.stopPropagation(); setHelp(true); };
$('helpX').onclick = e => { e.stopPropagation(); setHelp(false); };
// Restart (at the bottom of the help card): wipes this game's save and starts over. It needs a second tap within 4s,
// and not sooner than half a second after the first, because a fast double tap is turned into two clicks.
let restartArm = -1e9, restartT = 0;
const restartBtn = $('restart');
function setRestart(armed) {
  restartArm = armed ? performance.now() : -1e9;
  restartBtn.classList.toggle('armed', armed);
  restartBtn.innerHTML = armed ? '<i class="em">⚠️</i>Tap again to erase your save' : '<i class="em">🔄</i>Restart game';
  clearTimeout(restartT);
  if (armed) restartT = setTimeout(() => setRestart(false), 4000);
}
restartBtn.onclick = e => {
  e.stopPropagation();
  const since = performance.now() - restartArm;
  if (since > 4000) { setRestart(true); return; }
  if (since < 500) return;
  const q = new URLSearchParams(location.search); q.set('reset', '1');
  location.search = q.toString(); // load() sees ?reset and wipes the save; the other settings in the address stay
};

// ---------- building: canals and new dams ----------
// Canal digging is a toggle: while it's on you dig with a ROUND BRUSH CENTRED ON YOU (the owner's rule: the canal
// must be even around the player at all times; it used to be the cell you stood on plus one beside it, which put
// you in one half of it). Every dry, tree-free, rock-free cell whose centre is within DIG_R cells of you becomes
// canal, as long as it is joined to water (directly, or through the other cells of the brush), so canals still
// always branch off the river. Walked in a straight line along the grid the canal comes out 3 cells wide wherever
// you are in the cell (at 1.25 it was 2 or 3 by where you walked, the owner saw it bounce). The price is still CANAL_COST a step: it is charged once for each cell YOU stand in while
// anything is dug (`digAt`), however many cells the brush takes there.
let digging = false, digAt = '';
const DIG_R = 1.5; // the owner's, 2026-12-21: 1.25 dug 2 or 3 wide by where you walked in the cell; 1.5 digs 3 on a straight line
function canalSpot() {
  const fx = player.x / CELL, fy = player.y / CELL, cx = Math.floor(fx), cy = Math.floor(fy), R = Math.ceil(DIG_R);
  const spot = { cx, cy, ok: false, why: '', cells: [], cost: digAt === cx + ',' + cy ? 0 : CANAL_COST };
  const cand = [];
  for (let y = cy - R; y <= cy + R; y++) for (let x = cx - R; x <= cx + R; x++) {
    if (Math.hypot(x + 0.5 - fx, y + 0.5 - fy) > DIG_R || isWater(x, y) || isCliff(x, y) || treeAt(x, y) || huntSoil.has(x + ',' + y)) continue; // canals need clear ground (the owner's rule: they used to plough through trees)
    cand.push([x, y]);
  }
  // keep the ones joined to water, through each other
  const got = new Set(), wet = (x, y) => got.has(x + ',' + y) || isWater(x, y);
  for (let grew = true; grew;) {
    grew = false;
    for (const [x, y] of cand) {
      if (got.has(x + ',' + y)) continue;
      if (wet(x + 1, y) || wet(x - 1, y) || wet(x, y + 1) || wet(x, y - 1)) { got.add(x + ',' + y); spot.cells.push([x, y]); grew = true; }
    }
  }
  if (!spot.cells.length) spot.why = cand.length ? 'Must be by water' : isCliff(cx, cy) || treeAt(cx, cy) ? 'Land must be clear' : 'Must be on land';
  else if (state.wood < spot.cost) spot.why = 'Not enough wood';
  else { spot.ok = true; spot.why = 'Digs around you'; }
  return spot;
}
function setDigging(on) {
  if (on && state.wood < CANAL_COST) { floatText(player.x, player.y - 44, 'Not enough wood', '#ff8a6b', 14); on = false; }
  if (on && !buildEl.classList.contains('open')) setBuild(true);
  if (on === digging) { refreshBuild(); return; }
  digging = on; digAt = '';
  refreshBuild();
}
function updateDigging() {
  if (!digging) return;
  const sp = canalSpot();
  if (sp.ok) digCanal(sp);
  if (state.wood < CANAL_COST) { digging = false; floatText(player.x, player.y - 60, 'Out of wood: digging off', '#ff8a6b', 16); refreshBuild(); }
}
// Drop a new dam (a full dam, starting at Lv1) on the nearest canal cell you dug.
function outpostSpot() {
  const pcx = Math.floor(player.x / CELL), pcy = Math.floor(player.y / CELL);
  let best = null, bd = CELL * 1.4;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const cx = pcx + dx, cy = pcy + dy;
    if (!canals.has(cx + ',' + cy)) continue;
    const x = (cx + 0.5) * CELL, y = (cy + 0.5) * CELL, d = Math.hypot(x - player.x, y - player.y);
    if (d < bd) { bd = d; best = { cx, cy, x, y }; }
  }
  const spot = best || { cx: pcx, cy: pcy, x: (pcx + 0.5) * CELL, y: (pcy + 0.5) * CELL };
  spot.ok = false;
  if (!best) spot.why = 'Must be in water';
  else if (allDams().some(d => Math.hypot(d.x - spot.x, d.y - spot.y) < DAM_MIN_GAP)) spot.why = 'Too close to a dam';
  else if (huntBlocks(spot.x, spot.y)) spot.why = RAVENS.some(q => Math.hypot(q.x - spot.x, q.y - spot.y) < HUNT_CLEAR) ? 'Too close to a raven' : MERCS.some(q => Math.hypot(q.x - spot.x, q.y - spot.y) < HUNT_CLEAR) ? 'Too close to a camp' : CAGES.some(q => Math.hypot(q.x - spot.x, q.y - spot.y) < HUNT_CLEAR) ? 'Too close to a camp' : HOLES.some(q => Math.hypot(q.x - spot.x, q.y - spot.y) < HUNT_CLEAR) ? 'Too close to a waterhole' : SETTS.some(q => Math.hypot(q.x - spot.x, q.y - spot.y) < HUNT_CLEAR) ? 'Too close to a burrow' : ROOSTS.some(q => Math.hypot(q.x - spot.x, q.y - spot.y) < HUNT_CLEAR) ? 'Too close to a nest' : 'Too close to a treasure';
  else if ((spot.block = damBlockers(spot)).length) {
    spot.why = spot.block.some(q => q.k === 'foe') ? '⚠️ Enemies nearby' : 'Land must be clear';
  }
  else if (state.wood < outpostCost()) spot.why = 'Not enough wood';
  else { spot.ok = true; spot.why = `A new Lv1 dam: drop-off, safe, +${POP_DAM} population`; }
  return spot;
}
// A new dam needs clear ground (the owner's): its pond (the Lv1 circle) and its lily cove, with the cove's tree-free
// bank, must hold no cliff block (any cell that reaches into them, not only the ones whose centre is in: a block on
// the cove's edge used to stand on top of the pond), no standing tree and no enemy. Returns what is in the way.
function damBlockers(sp) {
  const d = { cx: sp.cx, cy: sp.cy, x: sp.x, y: sp.y, lv: 1 }, r = damZone(1), c = coveOf(d), out = [];
  const reach = (x, y, pad, bank) => Math.hypot(x - d.x, y - d.y) < r + pad || Math.hypot(x - c.x, y - c.y) < c.r + pad + bank;
  const R = Math.ceil((Math.hypot(c.x - d.x, c.y - d.y) + c.r + 40) / CELL);
  for (let cy = sp.cy - R; cy <= sp.cy + R; cy++) for (let cx = sp.cx - R; cx <= sp.cx + R; cx++) {
    if (isCliff(cx, cy) && (cliffTouches(cx, cy, d.x, d.y, r) || cliffTouches(cx, cy, c.x, c.y, c.r))) out.push({ k: 'cliff', x: (cx + 0.5) * CELL, y: (cy + 0.5) * CELL });
    else { const t = treeAt(cx, cy); if (t && reach(t.x, t.y, 10, 20)) out.push({ k: 'tree', x: t.x, y: t.y }); }
  }
  for (const f of foesNear(d.x, d.y, Math.hypot(c.x - d.x, c.y - d.y) + c.r + 60)) if (reach(f.x, f.y, 40, 0)) out.push({ k: 'foe', x: f.x, y: f.y });
  return out;
}
// does cell (cx, cy) reach into the circle at (x, y) of radius r?
// a cliff block reaches into the circle as it is DRAWN: raised up the screen by its height, so one just south of the
// water stood over it
function cliffTouches(cx, cy, x, y, r) {
  const nx = Math.max(cx * CELL, Math.min(x, (cx + 1) * CELL)), ny = Math.max(cy * CELL - CLIFF_H * (rawCliff(cx, cy) + 1), Math.min(y, (cy + 1) * CELL));
  return Math.hypot(nx - x, ny - y) < r;
}
// A dam's pond and cove turn the cells whose centre is inside them to water, which hides cliffs there; a block whose
// centre is just outside still stood, drawn over the water. This opens every such block (rubble, as a blast would):
// run for every dam on load (fixes dams built before) and when a dam grows.
function clearDamGround(d) {
  const c = coveOf(d), R = Math.ceil((Math.hypot(c.x - d.x, c.y - d.y) + c.r) / CELL) + 1;
  let n = 0;
  for (let cy = d.cy - R; cy <= d.cy + R; cy++) for (let cx = d.cx - R; cx <= d.cx + R; cx++)
    if (!blasted.has(cx + ',' + cy) && rawCliff(cx, cy) >= 0 && (cliffTouches(cx, cy, d.x, d.y, d.r) || cliffTouches(cx, cy, c.x, c.y, c.r))) { openCliff(cx, cy); n++; }
  return n;
}
// A Grow destroys whatever the wider water lands on, trees (dammed: no wood for them) and cliff blocks (the owner's);
// only a NEW dam needs clear ground.
function growDam(d) {
  const R = Math.ceil((d.r + 400) / CELL), had = [];
  for (let cy = d.cy - R; cy <= d.cy + R; cy++) for (let cx = d.cx - R; cx <= d.cx + R; cx++) { const t = treeAt(cx, cy); if (t) had.push(t); }
  if (d.main) state.lv.dam++; else d.ref.lv++;
  clearDamGround(allDams().find(q => damKey(q) === damKey(d)));
  for (const t of had) if (!treeAt(t.cx, t.cy)) for (let i = 0; i < 6; i++) chip(t.x + (Math.random() - .5) * 30, t.y - Math.random() * 40, i % 2 ? '#8b5a2b' : TYPES[t.t].leaf);
}
function digCanal(sp) {
  if (sp.cost) { state.wood -= sp.cost; digAt = sp.cx + ',' + sp.cy; }
  for (const [cx, cy] of sp.cells) {
    canals.add(cx + ',' + cy);
    for (let i = 0; i < 6; i++) chip((cx + 0.5) * CELL + (Math.random() - .5) * 40, (cy + 0.5) * CELL - Math.random() * 10, i % 2 ? '#7fc3ef' : '#8b6a3a');
  }
  // no save() here: this runs every frame while digging, and the regular 4s autosave writes the canals
}
// ---------- canal outlines ----------
// Canals are dug cell by cell but drawn as ONE SMOOTH BODY OF WATER (the owner asked: a dig at an angle showed as a
// staircase of blobs). canalArt() walks the outline of the canal cells in view (canal on the right hand, so loops
// run clockwise and islands the other way; where two cells touch only at a corner they are joined), takes the
// middle of every unit edge of that outline, which turns each stair into a slope, and rounds the corners with a
// curve through the middles of the lines between those points. The water rules don't change: isWater() still goes
// by cells, so the drawn bank and the real one differ by up to a third of a cell at a corner. The river, pond or
// cove cell beside a canal cell counts as part of the shape, so a canal keeps its full width into the water it
// joins and its rounded end is hidden inside that water. Rebuilt only when the view moves a cell or the water changes.
let canalArtMemo = null;
function canalArt(c0x, c0y, c1x, c1y) {
  const x0 = c0x - 2, y0 = c0y - 2, W = c1x - c0x + 5, H = c1y - c0y + 5; // 2 cells past the view, so outlines close off screen
  let lv = state.lv.dam; for (const o of outposts) lv += o.lv + 100;
  const key = x0 + ',' + y0 + ',' + W + ',' + H + ',' + canals.size + ',' + lv + ',' + (state.storm ? Math.floor(now) : 0);
  if (canalArtMemo && canalArtMemo.key === key) return canalArtMemo;
  const art = canalArtMemo = { key, path: new Path2D() };
  const g = new Uint8Array(W * H);
  let any = false;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (canals.has((x0 + x) + ',' + (y0 + y))) { g[y * W + x] = 1; any = true; }
  if (!any) return art;
  const at = (x, y) => x >= 0 && y >= 0 && x < W && y < H && g[y * W + x] !== 0;
  const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1], VN = W + 1, edges = new Set(); // an edge: (the corner it starts at) × 4 + its direction
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (g[y * W + x] !== 1) continue;
    for (let d = 0; d < 4; d++) { // the other water it runs into
      const nx = x + DX[d], ny = y + DY[d];
      if (nx >= 0 && ny >= 0 && nx < W && ny < H && !g[ny * W + nx] && isWater(x0 + nx, y0 + ny)) g[ny * W + nx] = 2;
    }
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!g[y * W + x]) continue;
    if (!at(x, y - 1)) edges.add((y * VN + x) * 4);
    if (!at(x + 1, y)) edges.add((y * VN + x + 1) * 4 + 1);
    if (!at(x, y + 1)) edges.add(((y + 1) * VN + x + 1) * 4 + 2);
    if (!at(x - 1, y)) edges.add(((y + 1) * VN + x) * 4 + 3);
  }
  for (const e0 of edges) {
    const pts = [];
    let e = e0;
    for (let guard = 0; guard < 20000; guard++) {
      const d = e & 3, v = e >> 2, vx = v % VN, vy = (v - vx) / VN;
      pts.push((x0 + vx + DX[d] / 2) * CELL, (y0 + vy + DY[d] / 2) * CELL); // the middle of this edge
      const n = ((vy + DY[d]) * VN + vx + DX[d]) * 4, L = n + ((d + 3) & 3), S = n + d, Rt = n + ((d + 1) & 3);
      e = L === e0 || edges.has(L) ? L : S === e0 || edges.has(S) ? S : Rt; // left first: joins cells that touch at a corner
      if (e === e0 || !edges.has(e)) break;
      edges.delete(e);
    }
    edges.delete(e0);
    const n = pts.length / 2;
    if (n < 3) continue;
    art.path.moveTo((pts[2 * n - 2] + pts[0]) / 2, (pts[2 * n - 1] + pts[1]) / 2);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; art.path.quadraticCurveTo(pts[2 * i], pts[2 * i + 1], (pts[2 * i] + pts[2 * j]) / 2, (pts[2 * i + 1] + pts[2 * j + 1]) / 2); }
    art.path.closePath();
  }
  return art;
}
function placeOutpost() {
  const sp = outpostSpot();
  if (!sp.ok) { floatText(player.x, player.y - 44, sp.why, '#ff8a6b', 14); return; }
  state.wood -= outpostCost();
  outposts.push({ cx: sp.cx, cy: sp.cy, x: sp.x, y: sp.y, lv: 1, pd: pondDir(sp.cx, sp.cy) });
  for (let i = 0; i < 30; i++) chip(sp.x + (Math.random() - .5) * 70, sp.y - Math.random() * 20, i % 2 ? '#8b5a2b' : '#e1b77e');
  floatText(sp.x, sp.y - 50, `🦫 Room ${popCap()}`, '#7fffa0', 22);
  shake = Math.max(shake, 6);
  refreshUI(); save();
}
// ---------- lily ponds ----------
// where a dam's lily pond is: its cove on the bank (coveOf), which is part of the safe zone
function lilyC(d) { return coveOf(d); } // a declaration: syncBuddies runs before this section
function lilyXY(d, l) { const c = lilyC(d), R = coveOf(d).r - 20; return { x: c.x + Math.cos(l.a) * l.f * R, y: c.y + Math.sin(l.a) * l.f * R }; }
function pondOf(d) { const k = damKey(d); let p = ponds.get(k); if (!p) ponds.set(k, p = { lilies: [] }); return p; }
// a free place on the pond for the next lily (angle and fraction of the radius, so it moves with the pond as it grows)
function lilySpot(d, p) {
  const R = coveOf(d).r - 20; let best = null, bd = -1;
  for (let i = 0; i < 24; i++) {
    const s = { a: Math.random() * 6.283, f: Math.sqrt(Math.random()) * 0.95 };
    let near = 1e9;
    for (const o of p.lilies) near = Math.min(near, Math.hypot(Math.cos(s.a) * s.f - Math.cos(o.a) * o.f, Math.sin(s.a) * s.f - Math.sin(o.a) * o.f) * R);
    if (near > bd) { bd = near; best = s; }
    if (near > 40) break;
  }
  return best;
}
// Every pond keeps pondSize lilies (scenery: they never run out), and the beavers growing up eat at them.
function updatePonds(dt) {
  const dams = allDams();
  for (const d of dams) {
    const p = pondOf(d), n = pondSize(d.lv);
    if (p.lilies.length > n) p.lilies.length = n;
    while (p.lilies.length < n) { const sp = lilySpot(d, p) || { a: p.lilies.length * 2.4, f: 0.5 }; p.lilies.push({ a: sp.a, f: sp.f, born: now }); }
  }
  const seen = new Map(); // dam key -> groups placed there so far this frame
  for (let i = 0; i < growing.length; i++) {
    const g = growing[i], d = dams.find(q => damKey(q) === g.key) || dams[0], p = pondOf(d);
    g.key = damKey(d); g.t += dt;
    if (g.t >= GROW_T[g.age]) { growing.splice(i--, 1); grownUp(g, d); continue; }
    // the first group stands round the pond's one lily pad with a steak on it; any more each have a steak floating
    // at their own place round the cove (so groups don't stand on each other), biting at it now and then
    const k = seen.get(g.key) || 0; seen.set(g.key, k + 1);
    const L0 = p.lilies[0], L = k < p.lilies.length ? p.lilies[k] : { a: L0.a + k * 2.1, f: 0.62 };
    const q = lilyXY(d, L), R = 30 * KIT_SZ * AGE_SC[g.age] / AGE_SC[0];
    if (!g.kits) g.kits = Array.from({ length: GROW_N }, () => ({ job: 'idle', age: g.age, eat: true, down: false, moving: false, walk: 0, chomp: 0, jab: 0, carry: 0, logs: 0, cd: Math.random() * 1.5, x: 0, y: 0, a: 0 }));
    g.at = q; g.lily = k < p.lilies.length ? L : null; // where the countdown and their steak go
    g.kits.forEach((m, j) => {
      const a = L.a + 2.2 + j * 6.283 / GROW_N;
      m.x = q.x + Math.cos(a) * R; m.y = q.y + Math.sin(a) * R; m.a = a + Math.PI;
      m.chomp = Math.max(0, m.chomp - dt * 3);
      if ((m.cd -= dt) <= 0) { m.cd = 0.8 + Math.random() * 0.9; m.chomp = 1; L.hit = now; g.hit = now; if (onScreen(q.x, q.y)) chip(q.x + (Math.random() - .5) * 10, q.y - 4, Math.random() < 0.5 ? '#bfe9ff' : '#d9534a'); }
    });
  }
}
// its time in the pond is up: one grown beaver steps out, free: it waits at the dam until you give it a job (the owner's)
function grownUp(g, d) {
  const c = lilyC(d), b = newKit('idle', c.x + (Math.random() - .5) * 30, c.y + (Math.random() - .5) * 30, g.age + 1);
  state.fam.idle++; b.carry = Math.min(g.carry || 0, capOf(b));
  const nm = AGES[g.age + 1][0], say = `🌱 ${nm[0].toUpperCase() + nm.slice(1)} grown`;
  floatText(player.x, player.y - 60, say, '#9bffb0', 18);
  if (onScreen(b.x, b.y)) { for (let i = 0; i < 16; i++) chip(b.x + (Math.random() - .5) * 40, b.y - 10, i % 2 ? '#9bffb0' : '#ffe08a'); shake = Math.max(shake, 4); }
  refreshUI(); save();
}
// A lily, drawn like a tree: its own object in the world, y-sorted with the beavers. stage 0..1 is the growing bud
// (a bare pad, then a closed bud from halfway); a full lily has an open flower that loses petals as it is picked.
function drawLily(x, y, s, tilt, bloom, petals) {
  ctx.fillStyle = 'rgba(20,70,80,0.35)'; ctx.beginPath(); ctx.ellipse(x + 3, y + 5, 19 * s, 12 * s, 0, 0, 7); ctx.fill(); // shadow on the water
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s * 0.72); ctx.rotate(tilt);
  ctx.fillStyle = '#2f8f4e'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 18, 0.3, 5.98); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#48a862'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 14, 0.42, 5.86); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(30,110,60,0.6)'; ctx.lineWidth = 1;
  for (let i = 0; i < 5; i++) { const a = 1 + i * 1.07; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * 13, Math.sin(a) * 13); ctx.stroke(); }
  ctx.restore();
  if (!bloom) return;
  ctx.save(); ctx.translate(x, y - 3 * s); ctx.scale(s, s);
  if (bloom < 1) { // a closed bud
    ctx.fillStyle = '#ff9ecf'; ctx.beginPath(); ctx.ellipse(0, -2, 4, 6.5, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffc4e6'; ctx.beginPath(); ctx.ellipse(-1, -3, 2, 4.5, 0, 0, 7); ctx.fill();
  } else {
    for (let i = 0; i < 6; i++) if (i < petals) { const a = i * 1.047 + 0.2; ctx.fillStyle = i % 2 ? '#ff9ecf' : '#ffc4e6'; ctx.beginPath(); ctx.ellipse(Math.cos(a) * 6.5, Math.sin(a) * 4.6, 7, 3.6, a, 0, 7); ctx.fill(); }
    for (let i = 0; i < 6; i++) if (i < petals) { const a = i * 1.047 + 0.72; ctx.fillStyle = '#fff0f8'; ctx.beginPath(); ctx.ellipse(Math.cos(a) * 3.4, Math.sin(a) * 2.4 - 1, 4.4, 2.4, a, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#ffd84d'; ctx.beginPath(); ctx.arc(0, -1, 3, 0, 7); ctx.fill();
  }
  ctx.restore();
}
// the cove's shore and water go down with the dams' ponds (rims first, then water), so the two read as one body
function drawCoveRim(d) { const c = coveOf(d); ctx.fillStyle = '#c9b27a'; ctx.beginPath(); ctx.arc(c.x, c.y, c.r + 7, 0, 7); ctx.fill(); }
function drawCoveWater(d) {
  const c = coveOf(d);
  ctx.fillStyle = '#3f9aa3'; ctx.beginPath(); ctx.arc(c.x, c.y, c.r, 0, 7); ctx.fill();          // shallows
  ctx.fillStyle = '#4aa8ac'; ctx.beginPath(); ctx.ellipse(c.x - Math.cos(c.a) * c.r * 0.12, c.y - Math.sin(c.a) * c.r * 0.12, c.r * 0.68, c.r * 0.6, 0, 0, 7); ctx.fill();
}
// what sits on the water and the bank: ripples round the beavers growing up, stones, reeds and cattails on the land side
function drawCove(d) {
  const c = coveOf(d), R = c.r, p = pondOf(d), dk = damKey(d);
  for (const g of growing) if (g.key === dk) for (const b of g.kits || []) {
    const ph = (now * 0.7 + b.x * 0.01) % 1, sc = AGE_SC[b.age || 0];
    ctx.strokeStyle = `rgba(223,244,255,${0.55 * (1 - ph)})`; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(b.x, b.y + 2, (18 + ph * 14) * sc, (10 + ph * 7) * sc, 0, 0, 7); ctx.stroke();
    if (b.chomp > 0) { ctx.strokeStyle = `rgba(255,255,255,${0.7 * b.chomp})`; ctx.beginPath(); ctx.ellipse(b.x, b.y + 2, (34 - b.chomp * 14) * sc, (18 - b.chomp * 7) * sc, 0, 0, 7); ctx.stroke(); }
  }
  for (const l of p.lilies) if (now - (l.hit || -9) < 0.6) { // a ring off a lily that was just bitten
    const q = lilyXY(d, l), k = (now - l.hit) / 0.6; ctx.strokeStyle = `rgba(223,244,255,${0.5 * (1 - k)})`; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(q.x, q.y + 3, 18 + k * 14, 11 + k * 8, 0, 0, 7); ctx.stroke();
  }
  // the bank on the land side: about a reed every 0.27 rad over the outer 2/3 of the rim, with a few stones
  const n = 15, seed = d.cx * 7 + d.cy * 13;
  for (let i = 0; i < n; i++) {
    const h = hash(i, seed, 61), a = c.a + (i / (n - 1) - 0.5) * 4.1 + (h - 0.5) * 0.14, rr = R + 1 + hash(i, seed, 62) * 6;
    const x = c.x + Math.cos(a) * rr, y = c.y + Math.sin(a) * rr;
    if (Math.hypot(x - d.x, y - d.y) < d.r + 10) continue; // not where the cove opens into the dam's pond
    if (h < 0.2) { ctx.fillStyle = '#9a9488'; ctx.beginPath(); ctx.ellipse(x, y, 8, 5.5, a, 0, 7); ctx.fill(); ctx.fillStyle = '#b6b0a2'; ctx.beginPath(); ctx.ellipse(x - 1.5, y - 1.5, 4.5, 2.6, a, 0, 7); ctx.fill(); continue; }
    const tall = 26 + hash(i, seed, 63) * 16, sway = Math.sin(now * 1.4 + i * 1.7) * 2.2, lean = Math.cos(a) * 6;
    ctx.strokeStyle = '#3f7d3a'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + lean * 0.4, y - tall * 0.5, x + lean + sway, y - tall); ctx.stroke();
    ctx.strokeStyle = '#59a04c'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x + 2, y); ctx.quadraticCurveTo(x + 8 + lean * 0.3, y - tall * 0.4, x + 11 + sway * 0.6, y - tall * 0.62); ctx.stroke();
    if (h > 0.45) { ctx.fillStyle = '#6b4423'; ctx.beginPath(); ctx.ellipse(x + lean + sway, y - tall - 5, 3.6, 8, lean * 0.03, 0, 7); ctx.fill(); }
  }
}
// the lilies, the beavers growing up round them and their countdowns, as y-sorted sprites
function lilySprites(d, sprites) {
  const p = pondOf(d), dk = damKey(d);
  for (const l of p.lilies) {
    const q = lilyXY(d, l);
    sprites.push({ x: q.x, y: q.y, f: () => {
      const age = now - l.born, pop = age < 0.45 ? 1 + Math.sin(age / 0.45 * Math.PI) * 0.3 : 1, hit = Math.max(0, 1 - (now - (l.hit || -9)) * 4);
      const y = q.y + Math.sin(now * 1.3 + l.a * 5) * 1.3, x = q.x + Math.sin(now * 40) * hit * 1.5;
      // a pad that a group is eating at carries a steak in place of its flower, shrinking as they eat (the owner's:
      // beavers grow up on meat now); with several groups on one pad, the one furthest along sets its size
      let left = 0;
      for (const g of growing) if (g.key === dk && g.lily === l) left = Math.max(left, 1 - g.t / GROW_T[g.age]);
      drawLily(x, y, pop, l.a + Math.sin(now * 0.8 + l.a) * 0.1, left ? 0 : 1, 6);
      if (left) drawSteak(x, y - 4, 36 * pop * (0.45 + 0.55 * left), Math.sin(now * 0.8 + l.a) * 0.15 + 0.3);
    } });
  }
  for (const g of growing) if (g.key === dk && g.kits) {
    const sc = 0.8 * AGE_SC[g.age];
    if (!g.lily && g.at) sprites.push({ x: g.at.x, y: g.at.y, f: () => { // a group with no lily: its steak floats on the water
      const left = 1 - g.t / GROW_T[g.age], hit = Math.max(0, 1 - (now - (g.hit || -9)) * 4), x = g.at.x + Math.sin(now * 40) * hit * 1.5, y = g.at.y + Math.sin(now * 1.3 + g.at.x * 0.1) * 1.3;
      ctx.strokeStyle = 'rgba(223,244,255,0.5)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(x, y + 4, 16, 7, 0, 0, 7); ctx.stroke();
      drawSteak(x, y - 2, 36 * (0.45 + 0.55 * left), Math.sin(now * 0.8 + g.at.x) * 0.15 + 0.3);
    } });
    for (const m of g.kits) sprites.push({ x: m.x, y: m.y, f: () => {
      drawBeaver(m, sc, AGE_FUR.worker[g.age]);
      ctx.fillStyle = 'rgba(63,154,163,0.5)'; ctx.beginPath(); ctx.ellipse(m.x, m.y + 5, 21 * sc / 0.8, 9 * sc / 0.8, 0, 0, Math.PI); ctx.fill(); // half under water
    } });
    // the countdown, over their heads (drawn after the four)
    sprites.push({ x: g.at.x, y: g.at.y + 60 * AGE_SC[g.age], gy: g.at.y, f: () => {
      const t = '🌱 ' + fmtT(Math.max(0, GROW_T[g.age] - g.t)), y = g.at.y - 46 * KIT_SZ * AGE_SC[g.age] / AGE_SC[0];
      ctx.font = '900 15px Trebuchet MS, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(15,40,30,0.8)'; ctx.strokeText(t, g.at.x, y);
      ctx.fillStyle = '#eafff2'; ctx.fillText(t, g.at.x, y); ctx.textBaseline = 'alphabetic';
    } });
  }
}
const booms = []; // explosion flashes
const BOOM_R = [20, 34, 50, 68, 88, 108, 128]; // by Blast tier: a small pop for the small dynamite, bigger with each tool
const $digTag = $('digTag'), $bCanal = $('bCanal'), $bDam = $('bDam'); // #bNursery stays in the page, hidden, for an older game.js
function setBuild(open) {
  buildEl.classList.toggle('open', open);
  // digging keeps running with the menu collapsed so you can see where you walk; the Build button shows it's on
  setCookie('db3_build_open', open ? '1' : '0');
  // the panel is full screen, so only one of the two is open at a time
  if (open && panelOpen()) setPanel(true);
  refreshBuild();
}
function toggleBuild() { setBuild(!buildEl.classList.contains('open')); }
$('buildBtn').onclick = toggleBuild;
// Dig canal: turning it on closes the menu, so the next touch walks you away from the water (the design's "Tap, then
// walk from the water"); the Build button then glows blue with a 🌊 until you turn it off. New dam closes it once built.
$bCanal.onclick = () => { setDigging(!digging); if (digging) setBuild(false); };
$bDam.onclick = () => { const n = outposts.length; placeOutpost(); if (outposts.length > n) setBuild(false); };
function refreshBuild() {
  buildEl.classList.toggle('digging', digging);
  $digTag.textContent = digging ? '🌊' : '';
  if (!buildEl.classList.contains('open')) return;
  const c = digging ? canalSpot() : null, d = outpostSpot(); // the canal spot only matters while digging
  const shortC = !digging && state.wood < CANAL_COST;
  $bCanal.classList.toggle('on', digging);
  $bCanal.classList.toggle('no', shortC);
  $bCanal.querySelector('.nm').textContent = digging ? 'Digging: tap to stop' : 'Dig canal';
  $bCanal.querySelector('.ds').textContent = digging ? (c.ok ? 'Walk from the water' : c.why) : shortC ? '📍 Not enough wood' : 'Tap, then walk from the water';
  $bDam.classList.toggle('no', !d.ok);
  $bDam.querySelector('.ds').textContent = d.ok || !/^[A-Z]/.test(d.why) ? d.why : '📍 ' + d.why; // (a reason that starts with its own icon keeps it)
  const dc = `<i class="em">🪵</i>${fmtP(outpostCost())}`, $dc = $bDam.querySelector('.cost');
  if ($dc.dataset.h !== dc) { $dc.dataset.h = dc; $dc.innerHTML = dc; }
}
// placement preview while the build menu is open
function drawBuildGhost() {
  const open = buildEl.classList.contains('open');
  if (!open && !digging) return;
  if (digging) { // the brush: always shown while digging is on (cells are dug the moment it reaches them), red when wood is short
    const short = canalSpot().why === 'Not enough wood';
    ctx.strokeStyle = short ? 'rgba(255,138,107,0.9)' : 'rgba(127,211,255,0.75)'; ctx.fillStyle = short ? 'rgba(255,138,107,0.15)' : 'rgba(127,211,255,0.12)';
    ctx.lineWidth = 3; ctx.setLineDash([6, 6]);
    ctx.beginPath(); ctx.arc(player.x, player.y - hillH(player.x, player.y), DIG_R * CELL, 0, 7); ctx.fill(); ctx.stroke(); ctx.setLineDash([]); // the brush
  }
  if (!open) return; // menu collapsed: only the canal brush is shown
  const d = outpostSpot();
  if (canals.has(d.cx + ',' + d.cy)) { // the new dam's pond and cove, and a red ring on whatever is in the way
    // drawn to be seen (the owner's, 2026-12-21: the thin dotted line was hard to make out): a tinted footprint, a dark
    // edge under a thick bright dashed line that crawls, green where it can go and red where it can't
    const z = zoneOutline({ cx: d.cx, cy: d.cy, x: d.x, y: d.y, lv: 1, r: damZone(1) }), pulse = 0.75 + 0.25 * Math.sin(now * 5);
    ctx.fillStyle = d.ok ? `rgba(127,255,160,${0.16 * pulse})` : `rgba(255,110,90,${0.16 * pulse})`; ctx.fill(z);
    ctx.strokeStyle = 'rgba(42,24,11,0.55)'; ctx.lineWidth = 7; ctx.stroke(z);
    ctx.strokeStyle = d.ok ? 'rgba(150,255,175,0.95)' : 'rgba(255,120,95,0.95)'; ctx.lineWidth = 4; ctx.setLineDash([14, 9]); ctx.lineDashOffset = -now * 30;
    ctx.stroke(z); ctx.setLineDash([]); ctx.lineDashOffset = 0;
    ctx.strokeStyle = 'rgba(255,90,70,0.85)'; ctx.lineWidth = 3;
    for (const b of d.block || []) { ctx.beginPath(); ctx.arc(b.x, b.y - hillH(b.x, b.y) - (b.k === 'tree' ? 10 : b.k === 'cliff' ? 8 : 0), b.k === 'cliff' ? 22 : 16, 0, 7); ctx.stroke(); }
  }
}

// ---------- gameplay ----------
function nearbyTrees(x, y, rad) {
  const out = [];
  const c0x = Math.floor((x - rad) / CELL) - 1, c1x = Math.floor((x + rad) / CELL) + 1;
  const c0y = Math.floor((y - rad) / CELL) - 1, c1y = Math.floor((y + rad) / CELL) + 1;
  for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) {
    const t = treeAt(cx, cy);
    if (!t) continue;
    const d = Math.hypot(t.x - x, t.y - y);
    if (d <= rad + TYPES[t.t].r * 0.4) { t.d = d; out.push(t); }
  }
  out.sort((a, b) => a.d - b.d);
  return out;
}

function damage(t, amt, fromX, by) {
  const T = TYPES[t.t];
  const cur = hp.has(t.key) ? hp.get(t.key) : T.hp;
  const left = cur - amt;
  hitT.set(t.key, now);
  if (hasNest(t)) popNest(t);
  for (let i = 0; i < 2; i++) chip(t.x + (Math.random() - .5) * 10, t.y - 6, '#d9a066');
  if (left <= 0) fell(t, t.x >= fromX ? 1 : -1, false, by);
  else hp.set(t.key, left);
}

function popNest(t) {
  nestPopped.add(t.key);
  if (hunt.item === 'wasp') return; // the queen's jar: wild nests leave you alone
  const T = TYPES[t.t];
  const nx = t.x + T.r * 0.5, ny = t.y - T.r * 0.9;
  const n = 3 + Math.floor(hash(t.cx, t.cy, 31) * 3);
  for (let i = 0; i < n; i++) {
    wasps.push({ x: nx + (Math.random() - .5) * 20, y: ny + (Math.random() - .5) * 20, vx: 0, vy: 0, born: now, cd: 0.6 + Math.random() * 0.5, ph: Math.random() * 7, sp: SLOW_SP });
  }
  shake = Math.max(shake, 5);
}

function hurtPlayer(amt) {
  if (now < invulnUntil || inSafeZone(player.x, player.y)) return;
  player.hp -= amt; hurtT = now;
  floatText(player.x + (Math.random() - .5) * 20, player.y - 34, '-' + numStr(amt), '#ff5a4a', 18);
  shake = Math.max(shake, 5);
  if (player.hp <= 0) faint();
}

function faint() {
  floatText(player.x, player.y - 60, 'FAINTED!', '#ff5a4a', 30);
  wasps.length = 0;
  const home = nearestDam(player.x, player.y);
  if (home.main) { player.x = (START_CX + 0.5) * CELL; player.y = 0.5 * CELL; }
  else { player.x = home.x + 40; player.y = home.y + 50; }
  player.hp = maxHp();
  invulnUntil = now + 2.5;
  for (const b of buddies) { b.x = player.x + (Math.random() - .5) * 80; b.y = player.y + (Math.random() - .5) * 80; b.target = null; }
  for (const w of wolves) w.target = null;
}

// Sleep: only inside a dam's ring, only at night. It jumps the clock to SLEEP_LEFT seconds before dawn (the start of
// the sunrise, so waking plays the whole of it: the owner's); whatever
// the night would still have sent (the pack, the hordes) is skipped, and wolves and zombies already out leave at dawn
// as usual.
const canSleep = () => isNight() && state.cycle < CYCLE - SLEEP_LEFT && inSafeZone(player.x, player.y);
function sleepNight() {
  if (!canSleep()) return;
  state.cycle = CYCLE - SLEEP_LEFT; nightSpawned = true; hordeTwo = true; packCd = PACK_EVERY;
  // a night's sleep heals everyone (the owner's), wherever they are; your dam's water shows its green Full health
  let hurt = player.hp < maxHp();
  player.hp = state.hp = maxHp();
  for (const b of buddies) { const m = maxHpOf(b); if (b.hp < m) { b.hp = m; hurt = true; } b.down = false; }
  band.hp = {}; // (the mercenaries at their camps slept too)
  if (hurt) damHeal.set(damKey(damAt(player.x, player.y)), { heal: false, t0: now });
  save();
}
// Morning heals everyone in a dam at once, as Sleep does (the owner's, 2026-12-28: nobody heals at night, so a family that
// waited out the night in a dam came out hurt). "In a dam" is the daytime healing's rule (home, in the kit loop): you, those
// napping with you, and free beavers at any dam. Each dam where someone was hurt shows its green Full health.
function dawnHeal() {
  const pd = damAt(player.x, player.y), healed = new Set();
  if (pd && player.hp < maxHp()) { player.hp = state.hp = maxHp(); healed.add(damKey(pd)); }
  for (const b of buddies) {
    const d = damAt(b.x, b.y), m = maxHpOf(b);
    if (!d || b.hp >= m || !(b.down || b.job === 'idle' || (napDam && damKey(napDam) === damKey(d)))) continue;
    b.hp = m; b.down = false; healed.add(damKey(d));
  }
  for (const k of healed) damHeal.set(k, { heal: false, t0: now });
}
function updateCycle(dt) {
  const wasNight = isNight();
  state.cycle = (state.cycle + dt) % CYCLE;
  if (!warned && state.cycle >= DAY_LEN - TWILIGHT && state.cycle < DAY_LEN) {
    warned = true;
    floatText(player.x, player.y - 80, `🌙 ×${NIGHT_WOOD} wood`, '#c9d6ff', 18);
  }
  const quiet = !state.ventured; // the safe zone still stands: no pack, no horde. Venture forth at night and they come then
  if (isNight() && !nightSpawned && !quiet) { if (state.cycle >= DAY_LEN + PACK_FIRST) { spawnPack(); packCd = PACK_EVERY; } } // the first pack, PACK_FIRST seconds into the night (the owner's) // (a horde rose at nightfall too, until the owner asked for one a night, at midnight)
  // Packs keep coming all night (the owner's rule): one pack at a time, and a new one PACK_EVERY (60) seconds after
  // the last wolf of the pack before it is dead or gone. The clock only runs while no wolf is out.
  else if (isNight() && !quiet) {
    if (wolves.some(w => !w.leaving && !w.guard)) packCd = PACK_EVERY;
    else if ((packCd -= dt) <= 0) { spawnPack(); packCd = PACK_EVERY; }
  }
  if (state.cycle >= DAY_LEN + NIGHT_LEN / 2 && !hordeTwo) { hordeTwo = true; if (!quiet && ZOMBIES_ON) spawnHorde(); } // the night's one horde, at exactly midnight (hordeTwo: it has come, or been slept through)
  if (wasNight && !isNight()) {
    nightSpawned = false; warned = false; hordeTwo = false;
    state.day++;
    dawnHeal();
    rollDayWx();
    if (WEATHER_ON && !state.storm && state.day % STORM_EVERY === 0) startStorm();
    if (zombies.some(z => z.night)) floatText(player.x, player.y - 110, '☀️ The zombies crumble in the sun', '#d4f5a8', 18);
    floatText(player.x, player.y - 80, '☀️ Morning! The wolves slink away.', '#fff3a0', 20);
    for (const w of wolves) if (!w.guard) w.leaving = true; // the wolves holding stranded beavers stay
  }
}

// A wolf of kind k (WOLF_KINDS). orbit: where on its circle it starts (a guard's circle is round the stranded kits).
function newWolf(k, x, y, orbit, guard) {
  const hp = Math.round(WOLF_HP * lvMul(k));
  const w = { k, x, y, vx: 0, vy: 0, a: 0, walk: 0, hp, mhp: hp, hurt: 0, target: null, biteCd: 0, orbit, leaving: false, bite: 0 };
  if (guard) { // a big guard spreads its circle outward, wolf by wolf, so it doesn't stand in a heap
    w.guard = guard;
    w.wide = Math.max(1, Math.sqrt((wolves.filter(o => o.guard === guard).length + 1) / 8));
  }
  wolves.push(w);
}
function spawnPack() {
  nightSpawned = true;
  const a = Math.random() * Math.PI * 2, dist = 620 * Math.max(1, ZOOM0 / ZOOM); // (farther when the view is zoomed out, or they would appear in sight)
  const cx = player.x + Math.cos(a) * dist, cy = player.y + Math.sin(a) * dist;
  const th = threatHere();
  const n = packSize(th); // the farther out, the bigger the pack
  const mix = wolfMix(n, th, 1), wide = 90 * packRoom(n, 7);
  for (let k = 0; k < mix.length; k++) for (let i = 0; i < mix[k]; i++) {
    newWolf(k, cx + (Math.random() - .5) * wide, cy + (Math.random() - .5) * wide, Math.random() * 7);
  }
  edgePulse(cx, cy, PULSE_WOLF);
  shake = Math.max(shake, 6);
}

// ---------- events ----------
// The bank of events (the owner's design). Two rolls: at each sunset there is an EVENT_NIGHT chance that the night has
// an event, and at each dawn an EVENT_DAY chance that the day has one (flat chances, the owner's: quiet stretches and
// busy ones are fine); then a second roll picks which, among the events of the bank that can happen here and now,
// weighted by rarity. One event at a time, none until the player has ventured forth. The player has until the end of
// that night (or day) to finish it; Sleep skips to the sunrise, so it gives a night event up. The running event is
// saved (localStorage db3_event), so a reload mid-event keeps it.
// An entry of the bank:
//   id, nm, ic       its key (saved: never rename one), name and icon
//   when             'night' | 'day' | 'both': which roll can pick it
//   rarity           'common' | 'uncommon' | 'rare' (RARITY: its weight in the second roll)
//   threat, biome    optional gates: the least threat where the player stands, and one biome ('N' 'E' 'S' 'W')
//   ok()             optional: any other condition
//   start()          set it up; false when it can't (no room for it here), and another event is picked
//   update(dt)       each frame; return true when it is won, false when it is lost by its own rules
//   end(won)         clean up and pay out; called on a win, a loss, or when time runs out (won false)
//   save(), restore(d)   what a reload needs, and setting it up again from that (false: drop it)
// Difficulty follows the threat rule: more enemies and tougher kinds further out, never stronger copies.
const EVENT_NIGHT = 0.4, EVENT_DAY = 0.2; // (the night's was 0.5 for a moment; 0.4 is the owner's)
const RARITY = { common: 6, uncommon: 3, rare: 1 }; // weights: of 10 picks among one event of each, 6 / 3 / 1
function eventPool(ph) {
  const th = threatHere(), bi = biome(Math.floor(player.x / CELL), Math.floor(player.y / CELL)).dir;
  const here = 'NESW'.split('').reduce((a, k) => (bi[k] || 0) > (bi[a] || 0) ? k : a, 'N');
  const pool = EVENTS.filter(e => (e.when === 'both' || e.when === ph) && th >= (e.threat || 0) && (!e.biome || e.biome === here) && (!e.ok || e.ok()));
  const fresh = pool.filter(e => e.id !== eventLast); // not the same event twice running, when there is another
  return fresh.length ? fresh : pool;
}
// An event presents itself with a banner across the screen (the owner's): its name, large, and a 5 to 10 word
// objective (ev.hint) under it, gone BANNER_T seconds after it starts. Drawn in screen space by drawEventBanner.
const BANNER_T = 3, BANNER_IN = 0.25, BANNER_OUT = 0.6;
let eventBanner = null; // { ev, t0 }
function drawEventBanner() {
  const b = eventBanner; if (!b) return;
  const t = now - b.t0;
  if (t < 0 || t >= BANNER_T) { eventBanner = null; return; }
  const a = Math.min(1, t / BANNER_IN, (BANNER_T - t) / BANNER_OUT), col = b.ev.col || '#ffe14a';
  const big = Math.round(Math.min(40, W * 0.078)), small = Math.round(Math.min(19, W * 0.041)), h = big + small + 46, y = Math.round(H * 0.24);
  ctx.save(); ctx.globalAlpha = a;
  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, 'rgba(12,18,28,0)'); g.addColorStop(0.18, 'rgba(12,18,28,0.82)'); g.addColorStop(0.82, 'rgba(12,18,28,0.82)'); g.addColorStop(1, 'rgba(12,18,28,0)');
  ctx.fillStyle = g; ctx.fillRect(0, y, W, h);
  const ln = ctx.createLinearGradient(0, 0, W, 0);
  ln.addColorStop(0, 'rgba(255,255,255,0)'); ln.addColorStop(0.5, col); ln.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = ln; ctx.fillRect(0, y, W, 2); ctx.fillRect(0, y + h - 2, W, 2);
  const slide = (1 - Math.min(1, t / BANNER_IN)) * 24; // the words slide in a little
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0c121c';
  ctx.font = `900 ${big}px Trebuchet MS, sans-serif`; ctx.lineWidth = 5;
  outText(`${b.ev.ic} ${b.ev.nm.toUpperCase()}`, W / 2 - slide, y + 20 + big, col);
  ctx.font = `700 ${small}px Trebuchet MS, sans-serif`; ctx.lineWidth = 4;
  outText(b.ev.hint, W / 2 + slide, y + 32 + big + small, '#fff3dc');
  ctx.restore();
}
function startEvent(ev, ph = isNight() || state.cycle >= DAY_LEN - TWILIGHT ? 'night' : 'day') {
  if (typeof ev === 'string') ev = EVENTS.find(e => e.id === ev);
  if (!ev || event || !state.ventured || !ev.start()) return false;
  event = { ev, ph, begun: false }; eventLast = ev.id;
  eventBanner = { ev, t0: now };
  save();
  return true;
}
function endEvent(won) {
  const e = event; if (!e) return;
  event = null; e.ev.end(!!won); save();
}
// the two rolls. chance: whether there is an event at all; then a weighted pick, trying another when one can't start
function rollEvent(ph, chance = ph === 'night' ? EVENT_NIGHT : EVENT_DAY) {
  if (event || !state.ventured || Math.random() >= chance) return false;
  const pool = eventPool(ph);
  while (pool.length) {
    let r = Math.random() * pool.reduce((t, e) => t + RARITY[e.rarity], 0), i = 0;
    while (i < pool.length - 1 && (r -= RARITY[pool[i].rarity]) >= 0) i++;
    if (startEvent(pool[i], ph)) return true;
    pool.splice(i, 1);
  }
  return false;
}
function updateEvents(dt) {
  if (!event) {
    if (!state.ventured) return;
    if (!isNight() && state.cycle >= DAY_LEN - TWILIGHT && eventRolled.n !== state.day) { eventRolled.n = state.day; rollEvent('night'); }
    else if (!isNight() && state.cycle < 3 && eventRolled.d !== state.day) { eventRolled.d = state.day; rollEvent('day'); }
    return;
  }
  const e = event;
  if ((e.ph === 'night') === isNight()) e.begun = true; // (a night event starts at sunset, before its night has)
  else if (e.begun) { endEvent(false); return; } // its night (or day) is over
  const res = e.ev.update(dt);
  if (res === true || res === false) endEvent(res);
}
function saveEvent() {
  try {
    localStorage.setItem('db3_event', JSON.stringify({ n: eventRolled.n, d: eventRolled.d, l: eventLast, c: event ? { id: event.ev.id, ph: event.ph, b: event.begun ? 1 : 0, s: event.ev.save() } : 0 }));
  } catch (e) {}
}
// (called on the script's last lines: the bank and everything an event sets up are declared by then)
function loadEvent() {
  if (NOSAVE) return;
  try {
    const d = JSON.parse(localStorage.getItem('db3_event') || 'null'); if (!d) return;
    eventRolled.n = d.n ?? -1; eventRolled.d = d.d ?? -1; eventLast = d.l || '';
    const ev = d.c && EVENTS.find(e => e.id === d.c.id);
    if (ev && state.ventured && ev.restore(d.c.s)) event = { ev, ph: d.c.ph, begun: !!d.c.b };
  } catch (e) {}
}

// ---------- stranded beavers ----------
// The first event of the bank (the owner's; the vision's "stranded beavers", first form; it used to run by itself
// every 4th night): RESCUE_KITS (2) kits cry for help RESCUE_M (100) metres from the
// player, held by a pack of wolves the size and kinds of a night pack at that spot. Kill every guard before
// morning and the kits join the family (as free kits, even past the population limit: they're a reward);
// at dawn they're gone (so sleeping through that night gives them up).
// Guard wolves (w.guard) don't follow the player around and don't hold up the night's own packs:
// they circle the kits and only go for a beaver that comes within RESCUE_AGGRO of the camp, out to RESCUE_LEASH.
// Saved with the running event: the place, and each guard's kind and health.
const RESCUE_M = 100, RESCUE_KITS = 2, RESCUE_AGGRO = 330, RESCUE_LEASH = 700;
let rescue = null; // { x, y, kits: [{x, y, a, ...}] }
// A place for an event about m metres from the player, never near a dam: by default 3×3 cells clear of cliff and
// water; ok(cx, cy), when given, decides instead. Null when the sweep finds none.
const clear3 = (cx, cy) => { for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) if (isCliff(cx + ox, cy + oy) || isWater(cx + ox, cy + oy) || lakeIn(cx + ox, cy + oy)) return false; return true; };
function eventSpot(m, ok = clear3) {
  const dist = m / M_PER_CELL * CELL, a0 = Math.random() * Math.PI * 2;
  for (let i = 0; i < 48; i++) { // sweep the compass from a random start, a little nearer or farther each lap
    const a = a0 + i * 2.4, d = dist * (1 + ((i / 12 | 0) % 2 ? -0.06 : 0.06) * (i / 12 | 0));
    const x = player.x + Math.cos(a) * d, y = player.y + Math.sin(a) * d, cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    if (ok(cx, cy) && allDams().every(dm => Math.hypot(x - dm.x, y - dm.y) > dm.r + 500)) return { x: (cx + 0.5) * CELL, y: (cy + 0.5) * CELL, cx, cy };
  }
  return null;
}
// an event's payout in wood: base at threat 1 and double for each threat level after (about how fast the forest's
// own wood grows with distance), straight into the stash
const eventWood = (base, th) => Math.round(base * Math.pow(2, Math.max(0, Math.floor(th) - 1)));
function giveWood(n) { state.wood += n; state.total += n; }
function rescueCamp(x, y) {
  rescue = { x, y, kits: [] };
  for (let i = 0; i < RESCUE_KITS; i++) { const a = i / RESCUE_KITS * Math.PI * 2; rescue.kits.push({ job: 'idle', age: 0, x: x + Math.cos(a) * 15, y: y + Math.sin(a) * 15, a: a + Math.PI, walk: 0, moving: false, chomp: 0, jab: 0, carry: 0, logs: 0, down: false }); }
}
// a foe as a save left it: never above its top health (which a balance change may have lowered since)
function savedHp(w, hp) { w.hp = Math.min(hp, w.mhp); }
function rescueStart() {
  if (rescue) return false;
  const sp = eventSpot(RESCUE_M); if (!sp) return false;
  rescueCamp(sp.x, sp.y);
  const th = threatAt(sp.x, sp.y), n = packSize(th), mix = wolfMix(n, th, 1);
  for (let k = 0; k < mix.length; k++) for (let i = 0; i < mix[k]; i++) {
    const a = Math.random() * 7;
    newWolf(k, sp.x + Math.cos(a) * 70, sp.y + Math.sin(a) * 70, a, rescue);
  }
  return true;
}
function rescueEnd(saved) {
  const r = rescue; if (!r) return; rescue = null;
  for (const w of wolves) if (w.guard === r) { w.guard = null; w.leaving = true; }
  if (saved) {
    for (const k of r.kits) { newKit('idle', k.x, k.y); state.fam.idle++; }
    floatText(r.x, r.y - 56, `🦫 RESCUED! ${r.kits.length} kits join the family`, '#7fffa0', 24);
    shake = Math.max(shake, 6); refreshUI();
  }
}
function rescueUpdate(dt) {
  const r = rescue; if (!r) return false;
  if (!wolves.some(w => w.guard === r)) return true; // every guard is dead: saved
  for (const k of r.kits) k.a += Math.sin(now * 5 + k.x) * dt * 2; // they fidget
}
const rescueSave = () => ({ x: rescue.x, y: rescue.y, w: wolves.filter(w => w.guard === rescue).map(w => [w.k, Math.ceil(w.hp)]) });
function rescueRestore(d) {
  if (!d || !d.w || !d.w.length) return false;
  rescueCamp(d.x, d.y);
  for (const [k, hp] of d.w) { const a = Math.random() * 7; newWolf(k, d.x + Math.cos(a) * 70, d.y + Math.sin(a) * 70, a, rescue); savedHp(wolves[wolves.length - 1], hp); }
  return true;
}
const rescueMark = () => rescue && { x: rescue.x, y: rescue.y, ic: '🆘', label: '🆘 HELP', r: 150 };

// ---------- more night events ----------
// (the owner picked these from a brainstorm; every number in them is mine until the owner tunes it)
// Moonlit grove (common): a stand of trees GROVE_M metres off glows until dawn; a tree felled inside it gives GROVE_X
// times its wood (in place of the night's 1.5). A wolf pack holds it (the owner's): a night pack for that place, as
// guards (w.guard = the grove, the stranded beavers' rules), so they go for whoever comes to chop. Nothing to win or
// lose: it ends with the night, and the wolves still alive leave.
const GROVE_M = 100, GROVE_R = 5.4 * CELL, GROVE_X = 5; // (the owner's: ×5 and 20% wider, since at ×4 and 4.5 cells it "isn't worth it"; the golden sparkle is theirs too)
let grove = null; // { x, y }
const inGrove = (x, y) => grove && Math.hypot(x - grove.x, y - grove.y) < GROVE_R;
function groveStart() {
  const wooded = (cx, cy) => { let n = 0; for (let ox = -4; ox <= 4; ox++) for (let oy = -4; oy <= 4; oy++) if (ox * ox + oy * oy <= 16 && treeAt(cx + ox, cy + oy)) n++; return n >= 22; };
  const sp = eventSpot(GROVE_M, wooded); if (!sp) return false;
  grove = { x: sp.x, y: sp.y };
  const th = threatAt(sp.x, sp.y), mix = wolfMix(packSize(th), th, 1);
  for (let k = 0; k < mix.length; k++) for (let i = 0; i < mix[k]; i++) groveWolf(k);
  return true;
}
function groveWolf(k, hp) {
  const a = Math.random() * 7;
  newWolf(k, grove.x + Math.cos(a) * 90, grove.y + Math.sin(a) * 90, a, grove);
  if (hp) savedHp(wolves[wolves.length - 1], hp);
}
function groveEnd() { const g = grove; for (const w of wolves) if (w.guard === g) { w.guard = null; w.leaving = true; } grove = null; }
function groveGround() {
  const g = grove, p = 0.5 + 0.5 * Math.sin(now * 1.6);
  const gr = ctx.createRadialGradient(g.x, g.y, GROVE_R * 0.2, g.x, g.y, GROVE_R);
  gr.addColorStop(0, `rgba(255,214,110,${0.3 + 0.08 * p})`); gr.addColorStop(0.7, `rgba(255,200,80,${0.14 + 0.04 * p})`); gr.addColorStop(1, 'rgba(255,200,80,0)');
  ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(g.x, g.y, GROVE_R, 0, 7); ctx.fill();
  ctx.save(); ctx.strokeStyle = `rgba(255,224,130,${0.55 + 0.25 * p})`; ctx.lineWidth = 3; ctx.setLineDash([6, 12]); ctx.beginPath(); ctx.arc(g.x, g.y, GROVE_R, 0, 7); ctx.stroke(); ctx.restore();
}

// a four-pointed twinkle
function twinkle(x, y, r, col) {
  ctx.fillStyle = col; ctx.beginPath();
  ctx.moveTo(x, y - r); ctx.lineTo(x + r * 0.28, y - r * 0.28); ctx.lineTo(x + r, y); ctx.lineTo(x + r * 0.28, y + r * 0.28);
  ctx.lineTo(x, y + r); ctx.lineTo(x - r * 0.28, y + r * 0.28); ctx.lineTo(x - r, y); ctx.lineTo(x - r * 0.28, y - r * 0.28); ctx.fill();
}
// over the sprites: a golden wash on every tree of the grove and three sparkles twinkling in its crown
function groveOver() {
  const g = grove, c0x = Math.floor((g.x - GROVE_R) / CELL), c1x = Math.floor((g.x + GROVE_R) / CELL), c0y = Math.floor((g.y - GROVE_R) / CELL), c1y = Math.floor((g.y + GROVE_R) / CELL);
  for (let cx = c0x; cx <= c1x; cx++) for (let cy = c0y; cy <= c1y; cy++) {
    const t = treeAt(cx, cy);
    if (!t || !inGrove(t.x, t.y) || !onScreen(t.x, t.y, 120)) continue;
    const r = TYPES[t.t].r, top = t.y - r * 1.5 - hillH(t.x, t.y);
    const gl = ctx.createRadialGradient(t.x, top, 0, t.x, top, r * 1.5);
    gl.addColorStop(0, 'rgba(255,220,110,0.34)'); gl.addColorStop(1, 'rgba(255,220,110,0)');
    ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(t.x, top, r * 1.5, 0, 7); ctx.fill();
    for (let i = 0; i < 3; i++) {
      const h = hash(cx, cy, 60 + i), h2 = hash(cx, cy, 70 + i), tw = Math.max(0, Math.sin(now * (2.2 + h * 2.5) + h2 * 40));
      if (tw < 0.05) continue;
      twinkle(t.x + (h - 0.5) * r * 1.7, top + (h2 - 0.5) * r * 1.5, 2 + 6 * tw, `rgba(255,${236 + Math.round(19 * tw)},${150 + Math.round(90 * tw)},${0.4 + 0.6 * tw})`);
    }
  }
}

// Gem vein (rare): a cliff face glows; every block opened within VEIN_R cells of its middle holds gems (as many as
// a gem rock of that threat) until dawn. Won when the whole face is mined out.
const VEIN_R = 3, VEIN_MIN = 10;
let vein = null; // { cx, cy, x, y, t }
const inVein = (cx, cy) => vein && Math.hypot(cx - vein.cx, cy - vein.cy) <= VEIN_R;
function veinBlocks(cx, cy) { let n = 0; for (let ox = -VEIN_R; ox <= VEIN_R; ox++) for (let oy = -VEIN_R; oy <= VEIN_R; oy++) if (Math.hypot(ox, oy) <= VEIN_R && isCliff(cx + ox, cy + oy)) n++; return n; }
function veinStart() {
  const pcx = Math.floor(player.x / CELL), pcy = Math.floor(player.y / CELL), a0 = Math.random() * 7;
  for (let i = 0; i < 240; i++) { // look 60 to 170 m out, all round, for a thick piece of cliff
    const a = a0 + i * 2.4, d = (20 + (i * 7) % 37), cx = pcx + Math.round(Math.cos(a) * d), cy = pcy + Math.round(Math.sin(a) * d);
    if (!isCliff(cx, cy) || veinBlocks(cx, cy) < VEIN_MIN) continue;
    const x = (cx + 0.5) * CELL, y = (cy + 0.5) * CELL;
    if (!allDams().every(dm => Math.hypot(x - dm.x, y - dm.y) > dm.r + 300)) continue;
    vein = { cx, cy, x, y, t: 0 };
    return true;
  }
  return false;
}
function veinUpdate(dt) { if ((vein.t -= dt) <= 0) { vein.t = 1; if (!veinBlocks(vein.cx, vein.cy)) return true; } }
function veinEnd(won) { vein = null; if (won) floatText(player.x, player.y - 112, '💎 The vein is mined out!', '#7fffa0', 18); }
function veinOver() { // twinkles on the blocks still standing
  const v = vein;
  for (let ox = -VEIN_R; ox <= VEIN_R; ox++) for (let oy = -VEIN_R; oy <= VEIN_R; oy++) {
    const cx = v.cx + ox, cy = v.cy + oy;
    if (Math.hypot(ox, oy) > VEIN_R || !isCliff(cx, cy)) continue;
    const h = hash(cx, cy, 77), tw = Math.max(0, Math.sin(now * (2 + h * 2) + h * 40)), lift = (cliffLv(cx, cy) + 1) * CLIFF_H;
    const x = (cx + 0.25 + h * 0.5) * CELL, y = (cy + 0.3 + hash(cx, cy, 78) * 0.4) * CELL - lift, r = 2 + 5 * tw;
    ctx.fillStyle = `rgba(170,225,255,${0.35 + 0.6 * tw})`;
    ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r * 0.3, y - r * 0.3); ctx.lineTo(x + r, y); ctx.lineTo(x + r * 0.3, y + r * 0.3); ctx.lineTo(x, y + r); ctx.lineTo(x - r * 0.3, y + r * 0.3); ctx.lineTo(x - r, y); ctx.lineTo(x - r * 0.3, y - r * 0.3); ctx.fill();
  }
}

// Blood moon (uncommon): until dawn the night is red and every wolf of the night's packs pays out when it dies. The
// packs themselves are the ordinary ones (the owner's: "No special wolves for blood moon"; they came twice as fast
// and one kind tougher at first). The pay: wood by threat
// (BLOOD_WOOD at threat 1, × its kind's strength) and, BLOOD_GEM of the time, 1 gem. Nothing to win or lose.
const BLOOD_WOOD = 40, BLOOD_GEM = 0.1;
let bloodMoon = false;
function bloodStart() {
  bloodMoon = true;
  return true;
}
function bloodEnd() { bloodMoon = false; }
function bloodKill(w) {
  const n = Math.round(eventWood(BLOOD_WOOD, threatAt(w.x, w.y)) * lvMul(w.k || 0));
  giveWood(n); let txt = `+${fmt(n)} 🪵`;
  if (Math.random() < BLOOD_GEM) { state.gems++; txt += ` +1 ${GEM_IC}`; }
  floatText(w.x, w.y - 64, txt, '#ffd0c0', 16); refreshUI();
}
function bloodSky() { // a red cast over the night
  const dk = darkness(); if (dk <= 0) return;
  ctx.save(); ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = `rgba(170,14,26,${0.2 * dk})`; ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

// The lost female (uncommon): a female is cornered LOSTF_M metres off by a group of snakes (as many and of the
// same kinds as a den at that place). Kill them all before morning and she gives a kit on the spot (a free kit, past
// the population limit like the stranded beavers: a reward), then goes her way.
const LOSTF_M = 100;
let lostF = null; // { x, y, den, f: what is drawn }
function lostCamp(x, y) {
  const den = { x: x + 34, y: y + 10, cx: Math.floor(x / CELL), cy: Math.floor(y / CELL), key: 'event', ev: true };
  lostF = { x, y, den, f: { job: 'idle', age: 2, st: 'event', x, y, a: Math.PI, walk: 0, moving: false, chomp: 0, jab: 0, carry: 0, logs: 0, down: false, bow: true } };
}
function lostSnake(k, hp, i) {
  const D = lostF.den, a = i * 2.4, r = snakeRing(i), top = Math.round(SNAKE_HP * lvMul(k));
  snakes.push({ k, den: D, r, x: D.x + Math.cos(a) * 26 * r, y: D.y + Math.sin(a) * 20 * r, a, vx: 0, vy: 0, walk: Math.random() * 7, hp: Math.min(hp || top, top), mhp: top, hurt: 0, biteCd: 0, bite: 0, target: null, ph: a });
}
function lostStart() {
  const sp = eventSpot(LOSTF_M); if (!sp) return false;
  lostCamp(sp.x, sp.y);
  const th = threatAt(sp.x, sp.y), mix = wolfMix(snakeGroup(th), th, 1); let i = 0;
  for (let k = 0; k < mix.length; k++) for (let j = 0; j < mix[k]; j++) lostSnake(k, 0, i++);
  return true;
}
function lostUpdate(dt) {
  const L = lostF;
  if (!snakes.some(s => s.den === L.den)) return true;
  L.f.a += Math.sin(now * 5) * dt * 2;
}
function lostEnd(won) {
  const L = lostF; lostF = null;
  for (let i = snakes.length - 1; i >= 0; i--) if (snakes[i].den === L.den) snakes.splice(i, 1);
  if (won) {
    newKit('idle', L.x, L.y); state.fam.idle++;
    leavers.push({ x: L.x, y: L.y, a: Math.atan2(L.y - player.y, L.x - player.x), walk: 0, moving: true, chomp: 0, bow: true, t: 0 });
    floatText(L.x, L.y - 56, '💕 FREED! She leaves you a kit', '#7fffa0', 22);
    shake = Math.max(shake, 5); refreshUI();
  }
}
const lostSave = () => ({ x: lostF.x, y: lostF.y, s: snakes.filter(s => s.den === lostF.den).map(s => [s.k, Math.ceil(s.hp)]) });
function lostRestore(d) {
  if (!d || !d.s || !d.s.length) return false;
  lostCamp(d.x, d.y); d.s.forEach(([k, hp], i) => lostSnake(k, hp, i));
  return true;
}
function lostSprites(sprites) {
  const f = lostF.f;
  sprites.push({ x: f.x, y: f.y, f: () => {
    drawBeaver(f, 0.85 * KIT_SZ, '#a4683c');
    ctx.font = '900 15px Trebuchet MS, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('🆘', f.x, f.y - 30 - Math.abs(Math.sin(now * 4)) * 4);
  } });
}

// The alpha (rare, at every threat): a huge black wolf and its pack hold a spot ALPHA_M metres off. The pack is a
// night pack for that place; the alpha is a wolf of the pack's toughest kind with ALPHA_HP times its health and
// ALPHA_DMG times its bite, half as big again and black, so it never looks like a wolf the player has beaten. Kill
// the alpha before morning (the rest then slink off) for wood (ALPHA_WOOD at threat 1, doubling a threat level) and
// gems (1 + the threat level). They are guards (w.guard), like the stranded beavers' wolves.
const ALPHA_M = 110, ALPHA_HP = 5, ALPHA_DMG = 2, ALPHA_SC = 1.5, ALPHA_WOOD = 1000;
const ALPHA_LOOK = { nm: 'Alpha', dark: '#101016', mid: '#1c1c26', coat: '#2c2c38', tip: '#8d8da0', hurt: '#ff8a7a' };
let alphaEv = null; // { x, y } (the guards' camp)
function alphaWolf(k, hp) {
  const a = Math.random() * 7, top = Math.round(WOLF_HP * lvMul(k) * ALPHA_HP);
  newWolf(k, alphaEv.x + Math.cos(a) * 40, alphaEv.y + Math.sin(a) * 40, a, alphaEv);
  const w = wolves[wolves.length - 1]; w.alpha = true; w.mhp = top; w.hp = Math.min(hp || top, top);
}
function alphaPack(k, hp) {
  const a = Math.random() * 7;
  newWolf(k, alphaEv.x + Math.cos(a) * 80, alphaEv.y + Math.sin(a) * 80, a, alphaEv);
  if (hp) savedHp(wolves[wolves.length - 1], hp);
}
function alphaStart() {
  const sp = eventSpot(ALPHA_M); if (!sp) return false;
  alphaEv = { x: sp.x, y: sp.y };
  const th = threatAt(sp.x, sp.y), mix = wolfMix(packSize(th), th, 1); let top = 0;
  for (let k = 0; k < mix.length; k++) for (let i = 0; i < mix[k]; i++) { top = k; alphaPack(k); }
  alphaWolf(top);
  shake = Math.max(shake, 6);
  return true;
}
function alphaUpdate() { if (!wolves.some(w => w.alpha && w.guard === alphaEv)) return true; }
function alphaEnd(won) {
  const A = alphaEv; alphaEv = null;
  for (const w of wolves) if (w.guard === A) { w.guard = null; w.leaving = true; }
  if (won) {
    const th = threatAt(A.x, A.y), wood = eventWood(ALPHA_WOOD, th), gems = 1 + Math.floor(th);
    giveWood(wood); state.gems += gems;
    floatText(player.x, player.y - 112, `👑 THE ALPHA IS DEAD! +${fmt(wood)} 🪵 +${gems} ${GEM_IC}`, '#7fffa0', 22);
    shake = Math.max(shake, 10); refreshUI();
  }
}
const alphaSave = () => { const g = wolves.filter(w => w.guard === alphaEv), a = g.find(w => w.alpha); return { x: alphaEv.x, y: alphaEv.y, a: a ? [a.k, Math.ceil(a.hp)] : 0, w: g.filter(w => !w.alpha).map(w => [w.k, Math.ceil(w.hp)]) }; };
function alphaRestore(d) {
  if (!d || !d.a) return false;
  alphaEv = { x: d.x, y: d.y };
  for (const [k, hp] of d.w || []) alphaPack(k, hp);
  alphaWolf(d.a[0], d.a[1]);
  return true;
}

const EVENTS = [
  { id: 'rescue', col: '#ffe14a', hint: 'Beat the wolves guarding them before dawn', nm: 'Stranded beavers', ic: '🆘', when: 'night', rarity: 'common', start: rescueStart, update: rescueUpdate, end: rescueEnd, save: rescueSave, restore: rescueRestore, mark: rescueMark },
  { id: 'grove', col: '#ffe08a', hint: `Fell its trees for ×${GROVE_X} wood. Wolves guard it.`, nm: 'Moonlit grove', ic: '✨', when: 'night', rarity: 'common', start: groveStart, update() {}, end: groveEnd, save: () => ({ x: grove.x, y: grove.y, w: wolves.filter(w => w.guard === grove).map(w => [w.k, Math.ceil(w.hp)]) }), restore: d => { if (!d) return false; grove = { x: d.x, y: d.y }; for (const [k, hp] of d.w || []) groveWolf(k, hp); return true; },
    mark: () => grove && { x: grove.x, y: grove.y, ic: '✨', label: '✨ GROVE', col: '#ffe08a', r: GROVE_R + 40 }, ground: groveGround, over: groveOver },
  { id: 'blood', col: '#ff8a7a', hint: 'Every wolf killed tonight pays out wood', nm: 'Blood moon', ic: '🩸', when: 'night', rarity: 'uncommon', start: bloodStart, update() {}, end: bloodEnd, save: () => 1, restore: () => (bloodMoon = true), sky: bloodSky },
  { id: 'lostf', col: '#ffb0d8', hint: 'Kill the snakes around her before dawn', nm: 'The lost female', ic: '💕', when: 'night', rarity: 'uncommon', start: lostStart, update: lostUpdate, end: lostEnd, save: lostSave, restore: lostRestore,
    mark: () => lostF && { x: lostF.x, y: lostF.y, ic: '💕', label: '💕 HELP', col: '#ffb0d8', r: 150 }, sprites: lostSprites },
  { id: 'vein', col: '#bfe6ff', hint: 'Blast its blocks: every one holds gems', nm: 'Gem vein', ic: '💎', when: 'night', rarity: 'rare', start: veinStart, update: veinUpdate, end: veinEnd, save: () => ({ cx: vein.cx, cy: vein.cy }), restore: d => !!(d && veinBlocks(d.cx, d.cy) && (vein = { cx: d.cx, cy: d.cy, x: (d.cx + 0.5) * CELL, y: (d.cy + 0.5) * CELL, t: 0 })),
    mark: () => vein && { x: vein.x, y: vein.y, ic: '💎', label: '💎 GEMS', col: '#bfe6ff', r: (VEIN_R + 1.5) * CELL }, over: veinOver },
  { id: 'alpha', col: '#ffd0a0', hint: 'Kill the alpha before dawn for a rich reward', nm: 'The alpha', ic: '🐺', when: 'night', rarity: 'rare', start: alphaStart, update: alphaUpdate, end: alphaEnd, save: alphaSave, restore: alphaRestore,
    mark: () => alphaEv && { x: alphaEv.x, y: alphaEv.y, ic: '🐺', label: '🐺 ALPHA', col: '#ffd0a0', r: 150 } },
];
const eventMark = () => event && event.ev.mark ? event.ev.mark() : null;

function beaverTargets() {
  const out = [];
  if (now >= invulnUntil && !inSafeZone(player.x, player.y)) out.push(player);
  for (const b of buddies) if (!unseen(b) && !inSafeZone(b.x, b.y)) out.push(b); // (no enemy sees a hidden stalker) wounded kits limping home can still be finished off
  return out;
}
// The nearest of `targets` to (x, y) that is closer than max (and that ok() accepts, when given), or null; the first
// wins a tie. It is how every foe picks the beaver it then stays locked on.
function nearestTarget(targets, x, y, max, ok) {
  let best = null;
  for (const t of targets) { const d = Math.hypot(t.x - x, t.y - y); if (d < max && (!ok || ok(t))) { max = d; best = t; } }
  return best;
}
// is (x, y) within pad px of a dam's ring? (foes and their camps don't turn up that near one)
function damWithin(x, y, pad) { return allDams().some(d => Math.hypot(d.x - x, d.y - y) < d.r + pad); }

function biteBeaver(w, t) {
  w.biteCd = WOLF_BITE_CD; w.bite = 1;
  hurtBeaver(t, Math.round(WOLF_DMG * lvMul(w.k || 0) * (w.alpha ? ALPHA_DMG : 1)), w);
}
// src: whoever did it, when the caller says (a bite or a club: it makes a hit archer give ground, see archerAI).
// A hit beaver's tail blinks red for HIT_T seconds, and each new hit restarts the count (b.hitT). The owner's: with a
// long leash a worker can be bitten out of sight, so the blink is the alarm, and a worker that's been hit leaves
// its tree and runs back to its place in the fan until the blinking stops (a hauling one keeps running to its dam).
const HIT_T = 5, FIGHT_BLINK = 3; // FIGHT_BLINK: how long a fighter's tail goes on blinking after its fight ends (the owner's)
function hurtBeaver(t, amt, src) {
  if (t.duck) { t.hit = now; for (let i = 0; i < 3; i++) chip(t.x, t.y - 10, '#b9803f'); return; } // the decoy
  if (t === player) { hurtPlayer(amt); return; }
  if (t.seated) amt *= RIDE_HURT; // up on a giraffe
  t.hp -= amt;
  t.hitT = HIT_T;
  cryOut(t); // (out of view: an orange pulse on the screen's edge)
  if (t.job === 'archer' && src) t.backT = ARCHER_BACK;
  if (t.hp <= 0) killKit(t);
  else if (RETREAT_HURT && !t.down && t.hp <= maxHpOf(t) * WOUNDED) { // off: nobody limps home any more, see RETREAT_HURT
    t.down = true; t.target = null; floatText(t.x, t.y - 44, JOB_NM[t.job] + ' wounded! limping home', '#ff8a6b', 13); }
}
// Kits die for good: the family shrinks and only a new female can replace them.
const graves = [];
// running tallies in the HUD (saved as kk / kl)
function tally() { state.kills++; refreshTally(); }
function refreshTally() { const el = document.getElementById('tally'); if (el) el.textContent = `☠️ ${state.kills.toLocaleString()} killed · 🪦 ${state.lost.toLocaleString()} lost`; }
function killKit(b) {
  const i = buddies.indexOf(b); if (i < 0) return;
  if (b.job === 'badger') { badgerDown(b); return; } // never dies: it limps home
  if (isMerc(b)) { mercDown(b); return; } // (nor does a mercenary)
  ghostRises(b);
  buddies.splice(i, 1); state.lost++; refreshTally();
  state.fam[b.job] = Math.max(0, state.fam[b.job] - 1);
  graves.push({ x: b.x, y: b.y, t0: now });
  if (b.meat > 0) { putMeat(b.x, b.y, b.meat); b.meat = 0; } // what it carried lies where it died, with a fresh timer
  floatText(b.x, b.y - 44, '💀 ' + JOB_NM[b.job] + ' lost!', '#ff5a4a', 18);
  for (let k = 0; k < 10; k++) chip(b.x + (Math.random() - .5) * 24, b.y - 8, k % 2 ? '#7d6a5a' : '#ff5a4a');
  shake = Math.max(shake, 5);
  refreshUI(); save();
}

// ---------- the big solos ----------
// The jaguar, the moose and the eagle are a pack in one body (the owner's, 2026-12-23: packs grew with the family while
// big solos just got swamped). By the threat of its home, on top of its level:
//   hits    every blow lands on this many beavers: its prey and those nearest its prey within SOLO_AREA px of the
//           solo's body. 2 in threat 2 and one more a threat, 8 at most (the owner's).
//   health  SOLO_HP 50% more of its health each threat after 2 (the owner's, 2026-12-28): x1, 1.5, 2, 2.5, 3, 3.5, 4 at
//           threats 2 to 8, times what its level gives. Health only: damage goes by the level alone.
//   body    SOLO_SC 30% bigger from the start (the owner's) and SOLO_GROW 4% more a threat to threat 8 (mine). len is
//           half its length, so its reach and the ring of warriors round it move out with it (e.big, see bigOf).
// Hawks and hunters are not in it.
const SOLO_SC = 1.3, SOLO_GROW = 0.04, SOLO_HITS = 2, SOLO_HITS_MAX = 8, SOLO_HP = 0.5, SOLO_AREA = 90 * FIGHT_SZ;
const SOLO = { jaguar: { len: 33 }, moose: { len: 40 }, eagle: { len: 24 },
  dragon: { len: 46, base: 30 } }; // the treasures' guardian (the owner's: he scales as a big solo does); base: his reach before any growth, he is long
function soloStats(id, th) {
  const S = SOLO[id]; if (!S) return { sc: 1, big: 0, hits: 1, hpX: 1 };
  const n = Math.max(0, Math.floor(th) - 2), sc = SOLO_SC * (1 + SOLO_GROW * Math.min(n, 6));
  return { sc, big: Math.round(S.len * (sc - 1)) + (S.base || 0), hits: Math.min(SOLO_HITS_MAX, SOLO_HITS + n), hpX: 1 + SOLO_HP * n };
}
const swipes = []; // { e, x, y, r, a, t0, id }: the blows being drawn
const SWIPE_T = 0.35, FIRE_T = 0.55; // (the dragon's fire hangs longer)
function soloHit(e, id, t, dmg, src) {
  const R = SOLO_AREA + bigOf(e), near = [];
  if (!t.duck) for (const o of inTheOpen()) if (o !== t && /* (a sweep hits a stalker nobody sees too) */ Math.hypot(o.x - e.x, o.y - e.y) < R) near.push([Math.hypot(o.x - t.x, o.y - t.y), o]);
  near.sort((a, b) => a[0] - b[0]);
  swipes.push({ x: e.x, y: e.y, r: R, a: Math.atan2(t.y - e.y, t.x - e.x), t0: now, id });
  for (const o of [t, ...near.slice(0, e.hits - 1).map(p => p[1])]) hurtBeaver(o, dmg, src);
}
// a blow's reach, drawn for SWIPE_T: the jaguar's three claw lines and the moose's one broad sweep run round from its
// prey, the eagle's landing throws out a ring of dust
function drawSwipes() {
  for (let i = swipes.length - 1; i >= 0; i--) {
    const s = swipes[i], p = (now - s.t0) / (s.id === 'dragon' ? FIRE_T : SWIPE_T);
    if (p >= 1 || p < 0) { swipes.splice(i, 1); continue; }
    if (s.id === 'dragon') { raised(s.x, s.y, () => drawFire(s, p)); continue; }
    ctx.save(); ctx.translate(s.x, s.y - hillH(s.x, s.y)); ctx.scale(1, s.id === 'eagle' ? 1 : 0.8); ctx.lineCap = 'round'; ctx.globalAlpha = 0.75 * (1 - p);
    if (s.id === 'eagle') {
      ctx.strokeStyle = '#efe2c4'; ctx.lineWidth = 12 * (1 - p) + 2;
      ctx.beginPath(); ctx.arc(0, 0, s.r * (0.3 + 0.7 * Math.sqrt(p)), 0, 7); ctx.stroke();
    } else {
      const a = s.a - 1 + p * 3.6, claws = s.id === 'jaguar';
      ctx.strokeStyle = claws ? '#fff4e0' : '#e8dcc0'; ctx.lineWidth = claws ? 3.5 : 16;
      for (const f of claws ? [0.62, 0.74, 0.86] : [0.74]) { ctx.beginPath(); ctx.arc(0, 0, s.r * f, a - 1.7, a); ctx.stroke(); }
    }
    ctx.restore();
  }
}

// the dragon's fire: a fan of flame from his mouth over all his blow reaches
function drawFire(s, p) {
  ctx.save();
  for (const [k, c] of [[1, '#e8481c'], [0.68, '#ff9a26'], [0.36, '#ffe9a0']]) {
    ctx.fillStyle = c; ctx.globalAlpha = 0.85 * Math.min(1, (1 - p) * 2);
    for (let i = 0; i < 18; i++) {
      const h = hash(i, Math.round(s.t0 * 60), 431), a = s.a + (i / 17 - 0.5) * 1.15 + Math.sin(now * 20 + i) * 0.04, d = 70 + (s.r - 60) * Math.min(1, p * 2.4) * (0.15 + 0.85 * h);
      blob(s.x + Math.cos(a) * d, s.y - 10 + Math.sin(a) * d * 0.9 - p * 14, (8 + 13 * h) * k * (1 - p * 0.4), (8 + 13 * h) * k * (1 - p * 0.4));
    }
  }
  ctx.restore();
}

// ---------- eagles ----------
// Eagles and hawks are one kind of enemy, the bird (the owner's hawk, 2026-12-20: "a small nuisance bird like snakes
// that prepares the user to face eagles later on"). Both live in the `eagles` list, circle a territory, lock on,
// dive every `every` seconds, perch and climb; a spear reaches them only low, arrows at any height. BIRD holds what
// differs. A hawk is from threat 1 (once ventured) and stays everywhere; an eagle from threat 2. Hawk numbers: the
// owner's damage and pace (60 every 2s), the rest mine (health 150, lock-on 130, leash 360, common, meat low).
const HAWK_HP = 200, /* the owner's, 2026-12-28 (150 before) */ HAWK_DMG = 70, HAWK_EVERY = 2, HAWK_AGGRO = SENSE.predator.see, HAWK_LEASH = SENSE.predator.leash;
const BIRD = {
  eagle: { hp: EAGLE_HP, dmg: EAGLE_DMG, every: EAGLE_EVERY, aggro: EAGLE_AGGRO, leash: EAGLE_LEASH, meat: 'eagle', seed: 73, ring: 150, from: () => THREAT.EAGLE },
  hawk:  { hp: HAWK_HP,  dmg: HAWK_DMG,  every: HAWK_EVERY,  aggro: HAWK_AGGRO,  leash: HAWK_LEASH,  meat: 'hawk',  seed: 77, ring: 110, from: () => THREAT.HAWK },
};
// A bird's territory is its home area's place (see enemy density): one to an area, none before threat BIRD.from
// (eagles: the owner's, 2026-12-20; they were from PEACE_EAGLE, 138 m, inside threat 1), and it moves within the area each time the bird is killed.
function birdTerritory(kind, kx, ky) {
  const B = BIRD[kind], t = homeSite(kind, kx, ky);
  if (!t) return null;
  // its level, fixed for this home area: a solo's roll against the levels' shares at the threat here
  t.k = kindRoll(foeThreat(t.cx, t.cy), hash(kx, ky, B.seed), LV_SOLO, B.from());
  t.bird = kind;
  return t;
}
const eagleTerritory = (kx, ky) => birdTerritory('eagle', kx, ky);
const hawkTerritory = (kx, ky) => birdTerritory('hawk', kx, ky);
// placed enemies come out when their place is within HOME_IN px of you (and off screen), and are put away past HOME_OUT
const HOME_IN = 2200, HOME_OUT = 2600;
let eagleScanT = 0;
// AN EAGLE'S DIVE CAN BE DODGED (the owner's, 2026-12-29: "a split second to react before losing 2 workers"). A dive no
// longer homes: as it starts, the eagle picks the SPOT its prey stands on (e.spot) and lands there EAGLE_WARN secs later,
// hitting whoever is still within eagleR of it; its shadow shrinks on the spot all the while (drawBirdShadow). It hovers EAGLE_WIND of that, then swoops.
// Hawks still home in on their one beaver.
// The owner's, 2026-12-30: it hits only what it lands on (it reached 128px and more, far past the bird, so beavers running
// clear were hit all the same), dives a little longer, and one that hits nobody lies stunned EAGLE_STUN secs on the ground.
const EAGLE_WARN = 1.3, /* the owner: "just by a little" (1 before) */ EAGLE_WIND = 0.9, EAGLE_PERCH = 0.45, EAGLE_STUN = 1.5;
const EAGLE_R = 50; // px, about its wings on the ground, at threat 2; it grows only as the bird does
const eagleR = e => EAGLE_R * (e.sc || 1) / SOLO_SC; // how far from the spot its landing hits
function eagleLand(e, dmg) {
  const { x, y } = e.spot, R = eagleR(e), D = o => Math.hypot(o.x - x, o.y - y);
  swipes.push({ x, y, r: R, a: 0, t0: now, id: 'eagle' });
  if (e.target && e.target.duck) { hurtBeaver(e.target, dmg); return true; } // the duck takes it all
  const near = inTheOpen().filter(o => D(o) < R).sort((a, b) => (b === e.target) - (a === e.target) || D(a) - D(b)); // its prey first, then the nearest
  for (const o of near.slice(0, e.hits)) hurtBeaver(o, dmg);
  return near.length > 0; // did it hit anybody?
}
// A bird's shadow on the ground (e.sh) runs after a goal: the prey as it locks on, from the screen's edge when the bird
// is out of view; the spot or the prey in a dive; else the ground under the bird.
const SH_BIG = 1.9, SH_LAND = 0.22; // its size sweeping in, and as the bird lands
function birdShadow(e, dt) {
  const T = e.target;
  if (!e.sh) e.sh = { x: e.x, y: e.y, a: e.a, sweep: 0 };
  const s = e.sh;
  if (e.st === 'circle') s.on = false;
  else if (!s.on && T) {
    s.on = true; s.sweep = 0.7; s.x = e.x; s.y = e.y;
    const w = VW() / 2, h = VH() / 2, seen = (x, y) => Math.abs(x - viewX()) < w && Math.abs(y - player.y) < h;
    if (seen(T.x, T.y)) for (let k = 0; k < 20 && !seen(s.x, s.y); k++) { s.x += (T.x - e.x) / 20; s.y += (T.y - e.y) / 20; }
  }
  s.sweep = Math.max(0, s.sweep - dt);
  const to = e.st === 'dive' ? e.spot || T || e : s.sweep > 0 && T ? T : e;
  const k = 1 - Math.exp(-dt * (e.st === 'dive' ? 14 : s.sweep > 0 ? 6 : 9)), dx = to.x - s.x, dy = to.y - s.y;
  s.x += dx * k; s.y += dy * k;
  const z = e.st === 'dive' && e.spot ? SH_BIG + (SH_LAND - SH_BIG) * Math.min(1, e.t / EAGLE_WARN) : s.sweep > 0 ? SH_BIG : SH_LAND + (1.1 - SH_LAND) * e.alt;
  s.z = s.z === undefined ? z : s.z + (z - s.z) * (1 - Math.exp(-dt * 16)); // its size
  s.a = to === e || Math.hypot(dx, dy) < 12 ? (to === e ? e.a : s.a) : Math.atan2(dy, dx);
}
function updateEagles(dt) {
  // keep the eagles of nearby territories alive; forget far ones
  eagleScanT -= dt;
  if (eagleScanT <= 0) {
    eagleScanT = 1;
    for (const kind in BIRD) {
      if (!state.ventured) break; // nothing hostile before you venture forth
      homesNear(kind, HOME_IN, (kx, ky) => {
        const t = birdTerritory(kind, kx, ky);
        if (!t || nearRoost(t) || nearCamp(t) || eagles.some(e => e.bird === kind && e.key === t.key) || !homeReady(kind, t, HOME_IN) || graced(t.cx, t.cy)) return;
        if (damWithin(t.x, t.y, 260)) return; // dams scare them off
        const B = BIRD[kind], a = Math.random() * 7, { hpX, ...solo } = soloStats(kind, foeThreat(t.cx, t.cy)), ehp = Math.round(B.hp * lvMul(t.k) * hpX);
        eagles.push({ ...solo, bird: kind, k: t.k, key: t.key, hx: t.x, hy: t.y, x: t.x + Math.cos(a) * B.ring, y: t.y + Math.sin(a) * B.ring, ang: a, a: 0, alt: 1,
          st: 'circle', target: null, cd: 0, hp: ehp, mhp: ehp, hurt: 0, t: 0, vx: 0, vy: 0, flap: Math.random() * 7 });
      });
    }
    for (let i = eagles.length - 1; i >= 0; i--) if (Math.hypot(eagles[i].hx - player.x, eagles[i].hy - player.y) > HOME_OUT) eagles.splice(i, 1);
  }
  const targets = beaverTargets();
  for (const e of eagles) {
    const B = BIRD[e.bird || 'eagle'];
    e.hurt = Math.max(0, e.hurt - dt); e.flap += dt; e.t += dt;
    // ONE DIVE EVERY EAGLE_EVERY (3) SECONDS, no exceptions (the owner's rule): e.cd is the time until the next dive may
    // start. It is set when a dive starts and runs down in every state, so a kill doesn't bring the next one sooner.
    const fz = frenzy(e);
    e.cd -= dt * fz;
    let gx, gy, sp = 170;
    const lu = !feared(e) && lured(e); // (the duck; the death whistle just below)
    if (lu) { if (e.st === 'circle') { e.st = 'hunt'; e.cd = Math.max(e.cd, 0.7); } e.target = duck; }
    else if (e.target && (!targets.includes(e.target) || leashTo(e, e.target, e.hx, e.hy) > B.leash * shadeX()) && !(e.st === 'dive' && e.spot) && !(e.st === 'perch' && e.stun)) { // (a dive at a spot goes on though its prey got away, and a stunned eagle stays down)
      e.target = null; e.st = 'circle'; }
    if (feared(e)) { e.target = null; e.stun = false; e.st = 'circle'; e.t = 0; [gx, gy] = fleeFrom(e); sp = 230; e.alt = Math.min(1, e.alt + dt * 1.5); }
    else if (e.st === 'circle') {
      e.ang += dt * 0.55;
      const c = callOf(e); // (wheels over a hunted animal's cry for a while)
      gx = (c ? c.x : e.hx) + Math.cos(e.ang) * B.ring; gy = (c ? c.y : e.hy) + Math.sin(e.ang) * B.ring;
      e.alt = Math.min(1, e.alt + dt);
      e.target = nearestTarget(targets, e.x, e.y, (e.sett && e.sett.mad ? B.leash : B.aggro * hushX()) * shadeX()); // (a circling eagle has no target)
      if (e.target) { e.st = 'hunt'; e.cd = Math.max(e.cd, 0.7); e.lockT = now; }
    } else if (e.st === 'hunt') {
      // hover around the prey, then dive
      const T = e.target, ha = Math.atan2(e.y - T.y, e.x - T.x) + dt * 1.2;
      gx = T.x + Math.cos(ha) * 130; gy = T.y + Math.sin(ha) * 130; sp = 230;
      e.alt = Math.min(1, e.alt + dt * 1.5);
      if (e.cd <= 0) { e.st = 'dive'; e.t = 0; e.cd = B.every + pester(e); e.spot = e.bird === 'hawk' ? null : { x: T.x, y: T.y }; }
    } else if (e.st === 'dive' && e.spot) {
      if (lu) { e.spot.x = duck.x; e.spot.y = duck.y; }
      e.t -= dt * (1 - Math.min(1, fz)); // (the frost slows the dive too)
      const S = e.spot, d = Math.hypot(S.x - e.x, S.y - e.y);
      if (e.t < EAGLE_WIND) { const ha = Math.atan2(e.y - S.y, e.x - S.x) + dt * 1.2; gx = S.x + Math.cos(ha) * 130; gy = S.y + Math.sin(ha) * 130; sp = 230; } // wheels over it
      else { gx = S.x; gy = S.y; sp = d / Math.max(EAGLE_WARN - e.t, dt); } // so it always lands on time
      e.alt = Math.min(1, d / 140);
      if (e.t >= EAGLE_WARN) {
        e.x = S.x; e.y = S.y; e.alt = 0; sp = 0;
        e.stun = !eagleLand(e, Math.round(B.dmg * lvMul(e.k || 0))); // a miss stuns it
        shake = Math.max(shake, 6);
        e.st = 'perch'; e.t = 0; e.vx *= 0.1; e.vy *= 0.1; e.spot = null; // on the ground for a moment
      }
    } else if (e.st === 'dive') {
      const T = e.target, d = Math.hypot(T.x - e.x, T.y - e.y);
      gx = T.x; gy = T.y; sp = 430;
      e.alt = Math.min(1, d / 140);
      if (d < 24) {
        const dmg = Math.round(B.dmg * lvMul(e.k || 0));
        hurtBeaver(T, dmg);
        shake = Math.max(shake, 3);
        e.st = 'perch'; e.t = 0; e.vx *= 0.1; e.vy *= 0.1; // lands on its prey for a moment
      } else if (e.t > 1.4) { e.st = 'climb'; e.t = 0; }
    }
    if (e.st === 'perch') {
      gx = e.x; gy = e.y; sp = 0; e.alt = 0;
      if (e.t > (e.stun ? EAGLE_STUN : EAGLE_PERCH)) { e.st = 'climb'; e.t = 0; e.stun = false; }
    }
    if (e.st === 'climb') {
      // swoop on through and back up: low and spearable for a moment
      gx = e.x + Math.cos(e.a) * 200; gy = e.y + Math.sin(e.a) * 200; sp = 260;
      e.alt = Math.min(1, e.t / 0.9);
      if (e.t > 0.9) e.st = e.target ? 'hunt' : 'circle';
    }
    const dx = gx - e.x, dy = gy - e.y, d = Math.hypot(dx, dy) || 1;
    sp *= fz;
    const turn = e.st !== 'dive' ? 3 : e.spot && e.t >= EAGLE_WIND ? 60 : 9;
    e.vx += (dx / d * sp - e.vx) * Math.min(1, dt * turn);
    e.vy += (dy / d * sp - e.vy) * Math.min(1, dt * turn);
    e.x += e.vx * dt; e.y += e.vy * dt;
    if (Math.hypot(e.vx, e.vy) > 5) e.a = Math.atan2(e.vy, e.vx);
    pushOutOfZones(e, 20);
    birdShadow(e, dt);
  }
}
function hitEagle(e, amt) {
  e.hp -= amt; e.hurt = 0.18;
  for (let i = 0; i < 4; i++) chip(e.x, e.y - 10, i % 2 ? '#5a3b1f' : '#f2eee0');
  // A hit does NOT stop a swoop (the owner's rule: no complicated mechanics, things just attack). It used to send the
  // eagle back up, so any fighter in reach cancelled every dive.
  if (e.hp > 0) return;
  const B = BIRD[e.bird || 'eagle'];
  eagles.splice(eagles.indexOf(e), 1); tally(); dropMeat(B.meat, e.x, e.y, e.k);
  if (e.roost) { if (--e.roost.left <= 0) freeRoost(e.roost); }
  else if (e.sett) { if (--e.sett.left <= 0) freeSett(e.sett); }
  else homeCleared(e.bird || 'eagle', e.key); // its home rests, then it is back at another place in it
  for (let i = 0; i < 18; i++) chip(e.x + (Math.random() - .5) * 40, e.y - Math.random() * 20, i % 3 ? '#5a3b1f' : '#f2eee0');
  shake = Math.max(shake, 6);
}

// ---------- snakes ----------
// The owner's: between wasps and eagles in strength. A snake has SNAKE_HP health and bites for SNAKE_DMG once a second
// (ATK_CD), out day and night, once you have ventured forth. They live in dens, groups of 2 in threat 1,
// then +1, +2, +3 ... a threat (snakeGroup: 2, 3, 5, 8, 12, 17), on the same three levels as
// every enemy: green, blue, red, each KIND_X (1.5×) the last in health and damage (green 100 / 10, blue 150 / 15,
// red 225 / 22.5), mixed by the threat at the den the way wolf packs are (wolfMix: blue from threat 2, red from 5).
// A den is its home area's place (see enemy density): one to an area, the same everywhere. A den's snakes come out
// when you're near, off screen; they lie coiled round it until a beaver comes within
// SNAKE_AGGRO, then lock onto it (rule 1 of targeting, see hitFoe) and slither after it at SNAKE_SPEED (slower than
// any beaver, so you can outrun them), letting go past SNAKE_LEASH from their den. Kill a den's last snake and it
// rests (homeRest) and then is somewhere else in its home area; a den you leave half-killed fills up
// again, where it was, once you're far away.
const SNAKE_HP = 150, /* the owner's, 2026-12-21 (200 before) */ SNAKE_DMG = 30, /* the owner's, 2026-12-28; 25 before */ SNAKE_BITE_CD = ATK_CD, SNAKE_SPEED = SLOW_SP;
const SNAKE_AGGRO = SENSE.territorial.see, SNAKE_LEASH = SENSE.territorial.leash, /* 170 / 420 before the tiers */
  SNAKE_N = 2; // snakes to a den in threat 1
const snakeGroup = th => SNAKE_N + packGrow(Math.floor(th) - 1, 1); // 2, 3, 5, 8, 12, 17 ... (packGrow)
const snakeRing = i => Math.max(1, Math.sqrt((i + 1) / 2)); // the i-th snake's place from the den, x the coil: a big den lies in a spiral, not a heap
const SNAKE_KINDS = [
  { nm: 'Green snake', sc: 1,   body: '#4f9a3a', belly: '#c9e39a', dark: '#2f6a22', hurt: '#f0e8c0' },
  { nm: 'Blue snake',  sc: 1.1, body: '#3a6fb0', belly: '#b8d4f0', dark: '#203f70', hurt: '#f0e8d0' },
  { nm: 'Red snake',   sc: 1.2, body: '#c0392b', belly: '#f4c06a', dark: '#6e1a12', hurt: '#ffe0b0' },
].map((s, k) => ({ ...s, hp: kindX(k), dmg: kindX(k) }));
const snakes = [];
const SNAKE_STEP = { run: SNAKE_SPEED, list: snakes, gap: SNAKE_GAP, rad: 10, pad: 12, push: 30, acc: 6, wade: 1, turn: 10, stride: 0.06,
  bite: (s, t) => { s.biteCd = SNAKE_BITE_CD; s.bite = 1; s.a = Math.atan2(t.y - s.y, t.x - s.x); hurtBeaver(t, SNAKE_DMG * lvMul(s.k), s); } };
const snakeDen = (kx, ky) => homeSite('snake', kx, ky);
let snakeScanT = 0;
function updateSnakes(dt) {
  snakeScanT -= dt;
  if (snakeScanT <= 0 && state.ventured) {
    snakeScanT = 1;
    homesNear('snake', HOME_IN, (kx, ky) => {
      const den = snakeDen(kx, ky);
      if (!den || nearCamp(den) || snakes.some(s => s.den.key === den.key) || !homeReady('snake', den, HOME_IN) || graced(den.cx, den.cy)) return;
      if (damWithin(den.x, den.y, 260)) return; // never near a dam
      const th = threatCell(den.cx, den.cy), mix = wolfMix(snakeGroup(th), th, 1);
      let i = 0;
      for (let k = 0; k < mix.length; k++) for (let j = 0; j < mix[k]; j++, i++) {
        const a = i * 2.4 + hash(kx, ky, 93) * 7, hp = Math.round(SNAKE_HP * lvMul(k));
        const r = snakeRing(i);
        snakes.push({ k, den, r, x: den.x + Math.cos(a) * 26 * r, y: den.y + Math.sin(a) * 20 * r, a, vx: 0, vy: 0, walk: Math.random() * 7, hp, mhp: hp, hurt: 0, biteCd: 0, bite: 0, target: null, ph: a });
      }
    });
    for (let i = snakes.length - 1; i >= 0; i--) if (!snakes[i].den.ev && Math.hypot(snakes[i].den.x - player.x, snakes[i].den.y - player.y) > HOME_OUT) snakes.splice(i, 1); // (an event's snakes stay)
  }
  if (!snakes.length) return;
  const targets = beaverTargets();
  for (const s of snakes) {
    s.biteCd -= dt * frenzy(s); s.bite = Math.max(0, s.bite - dt * 4); s.hurt = Math.max(0, s.hurt - dt);
    const D = s.den;
    const lash = roused(s) ? Infinity : SNAKE_LEASH;
    if (s.target && (!targets.includes(s.target) || leashTo(s, s.target, D.x, D.y) > lash)) s.target = null;
    if (!s.target) s.target = nearestTarget(targets, s.x, s.y, roused(s) ? Infinity : SNAKE_AGGRO * hushX(), t => leashTo(s, t, D.x, D.y) < lash);
    // with a target meleeStep goes after it; with none it lies coiled round the den
    let tx = D.x + Math.cos(s.ph) * 26 * (s.r || 1), ty = D.y + Math.sin(s.ph) * 20 * (s.r || 1);
    const called = callOf(s); if (called) [tx, ty] = callSpot(s); // (to a hunted animal's cry)
    meleeStep(s, dt, SNAKE_STEP, tx, ty, s.target || called && Math.hypot(tx - s.x, ty - s.y) > 12 ? SNAKE_SPEED : Math.hypot(tx - s.x, ty - s.y) > 6 ? SNAKE_SPEED * 0.5 : 0);
  }
}
function hitSnake(s, amt) {
  s.hp -= amt; s.hurt = 0.18;
  for (let i = 0; i < 3; i++) chip(s.x, s.y - 4, SNAKE_KINDS[0].body);
  if (s.hp > 0) return;
  snakes.splice(snakes.indexOf(s), 1); tally(); dropMeat('snake', s.x, s.y, s.k);
  if (!s.den.ev && !snakes.some(o => o.den === s.den)) homeCleared('snake', s.den.key); // the den rests, then is back at another place in its home area
  for (let i = 0; i < 12; i++) chip(s.x + (Math.random() - .5) * 26, s.y - Math.random() * 10, i % 2 ? SNAKE_KINDS[0].body : SNAKE_KINDS[0].belly);
  shake = Math.max(shake, 3);
}

// ---------- biome animals ----------
// The owner's: one mid-level enemy to each biome, out day and night from threat THREAT.WILD (2) on. Foxes in the
// west and warthogs in the east go about in threes, the jaguar of the south and the moose of the north alone. The
// base stats are the owner's (fox 100 health / 30 a bite, warthog 600 / 10, jaguar 450 / 70, moose 900 / 40); the
// three levels are the shared ones (brown, gray, white, kindX 1.5x each in health and damage; speed never changes).
// A fox is frail and bites hard, a warthog soaks up damage and barely hurts, the jaguar is the fastest thing on the
// ground and kills a kit in a bite or two, the moose is slower than every beaver and has the most health.
// They share ONE grid of home areas ('wild', DENSITY 3 common: one to a square of 120 m) and the animal is whichever
// biome is strongest at the home's place, so each is only ever in its own biome, right up to the borders. A group
// stays 3 at every threat; only the levels rise (packs mix them as wolf packs do, a lone one has one level per home).
// They behave as snakes do: stay by their home, lock onto the nearest beaver that comes within `aggro` px, let go
// past `leash` px from home, bite once a second at MELEE. Clear a home and it rests (homeRest), then is at
// another place in its area. Not saved.
const DRAGON_HP = 2000, DRAGON_DMG = 40, /* the owner's, 2026-12-26 (1,600 / 30 before) */ DRAKE_HP = 120, DRAKE_DMG = 15, DRAKE_N = 3; // level 1, before a treasure's threat; DRAKE_N of the small ones in threat 3, then +1, +2, +3 a threat
const wildKinds = rows => rows.map(([nm, sc, coat, mid, dark, tip, hurt], k) => ({ nm, sc, coat, mid, dark, tip, hurt, hp: kindX(k), dmg: kindX(k) }));
const WILD = {
  fox: { biome: 'W', n: 3, hp: 200, dmg: 50, /* the owner's, 2026-12-28, trimmed later the same day (70 before) */ /* damage 45 until 2026-12-28 */ /* the owner's, 2026-12-26 (150 / 40; 60, then 50 before); groups of 3 (175 for a while the same day; 4 of 250 / 40 before) */ speed: MED_SP, aggro: SENSE.predator.see, leash: SENSE.predator.leash, rad: 9, gap: 24, roam: 34, bar: [26, 26], icon: '🦊', nm: 'FOX', draw: drawFox,
    kinds: wildKinds([['Brown fox', 1, '#b8622a', '#96481c', '#3a2418', '#f4ead8', '#f0d8b8'], ['Gray fox', 1.12, '#858a94', '#646974', '#33363d', '#eceef2', '#e8e0d0'], ['White fox', 1.25, '#f3f5f8', '#d3d9e2', '#8f98a8', '#ffffff', '#ffb3a6']]) },
  hog: { biome: 'E', n: 2, hp: 800, dmg: 35, /* the owner's, 2026-12-28, trimmed later the same day (1,000 / 50 before) */ /* the owner's, 2026-12-28; 750 / 25 before */ /* the owner's, 2026-12-26 (700 / 20; 750 / 25, then 750 / 20 before); pairs (800 earlier that day; 4 of 1,200 / 20 before) */ speed: MED_SP, aggro: SENSE.grazer.see, leash: SENSE.grazer.leash, rad: 12, gap: 32, roam: 40, bar: [34, 32], icon: '🐗', nm: 'WARTHOG', draw: drawHog,
    kinds: wildKinds([['Brown warthog', 1, '#7a5a40', '#4e3524', '#3a281c', '#f3ead2', '#e8d0b0'], ['Gray warthog', 1.12, '#7d7f86', '#4c4e56', '#36383f', '#f3ead2', '#e8e0d0'], ['White warthog', 1.25, '#eceae4', '#b9b6ae', '#8a8780', '#fffdf2', '#ffb3a6']]) },
  jaguar: { biome: 'S', n: 1, hp: 700, dmg: 100, /* the owner's, 2026-12-28, trimmed later the same day (800 / 125 before) */ /* the owner's, 2026-12-28 (500 / 100 before): one-shots a new archer */ /* the owner's, 2026-12-22 (600 the day before; 800, then 700 earlier that day; 900 / 120 before) */ speed: FAST_SP, aggro: SENSE.predator.see, leash: SENSE.predator.leash, rad: 12, gap: 30, roam: 30, bar: [38, 34], icon: '🐆', nm: 'JAGUAR', draw: drawJaguar,
    kinds: wildKinds([['Brown jaguar', 1, '#c98f3c', '#a8702a', '#2a1c10', '#f6e6c4', '#f4e0b8'], ['Gray jaguar', 1.12, '#8f939c', '#6f737c', '#22242a', '#e4e6ea', '#e8e0d0'], ['White jaguar', 1.25, '#f1f3f6', '#d2d7df', '#5a6170', '#ffffff', '#ffb3a6']]) },
  moose: { biome: 'N', n: 1, hp: 1800, dmg: 45, /* the owner's, 2026-12-28, trimmed later the same day (1,600 / 60 before) */ /* the owner's, 2026-12-28 (1,800 / 30 before) */ /* the owner's, 2026-12-26 (1,500; 1,600 / 40, 1,700, 1,800 before) */ speed: SLOW_SP, aggro: SENSE.grazer.see, leash: SENSE.grazer.leash, rad: 16, gap: 40, roam: 30, bar: [48, 50], icon: '🦌', nm: 'MOOSE', draw: drawMoose,
    kinds: wildKinds([['Brown moose', 1, '#6a4a30', '#4a3120', '#2e1e14', '#d9c39a', '#e8d0b0'], ['Gray moose', 1.12, '#767a84', '#555962', '#32353c', '#dcd6c6', '#e8e0d0'], ['White moose', 1.25, '#f0f2f5', '#c9cfd9', '#7c8494', '#e6d9b8', '#ffb3a6']]) },
};
// THE ROCK-THROWING RODENTS (2026-12-19, the owner asked for "a new common enemy for each biome that is based on a
// rodent... comes solo, and throws rocks"; the species, stats, looks and every number here are mine, proposed to the
// owner): a ground rodent a biome, alone at a burrow, on a home grid of their own ('rodent', DENSITY 3 common, so as
// many again as the four animals above) from THREAT.RODENT (threat 1, the owner's: anywhere once ventured, the old safe
// zone included; it was THREAT.WILD, 2), with the same levels. North the hoary marmot,
// west the groundhog, south the agouti, east the ground squirrel; one body drawn four ways (drawRodent, S.look). It
// is the hunter's little brother: RODENT_HP 300 (a kit warrior's), RODENT_DMG 20 a rock once a second (ATK_CD, a
// wolf's bite) from up to ROCK_RANGE 200 px (an archer's 230 outranges it), at the slow speed, so a warrior catches
// it. A rock is lobbed at where its prey stands and lands ROCK_FLY 0.6s later on whoever is within ROCK_HIT px of
// that spot (a red ring marks it): a beaver standing still at a tree is hit, one on the move can dodge. Mid meat
// (an eagle's). In `wilds` with the animals above, so every fighting, targeting and drawing rule reaches it; S.rock
// is what sets it apart (it stands off and throws, never bites).
const RODENT_HP = 350, /* the owner's, 2026-12-21 (400 before) */ RODENT_DMG = 40, ROCK_RANGE = 200, ROCK_FLY = 0.6, ROCK_HIT = 24, ROCK_ARC = 46;
const rodentKinds = row => wildKinds([row, row, row]); // (every level is drawn as its first look now)
const rodent = (biome, icon, nm, look, row) => ({ biome, n: 1, rock: true, meat: 'rodent', hp: RODENT_HP, dmg: RODENT_DMG, speed: SLOW_SP, aggro: SENSE.territorial.see, leash: SENSE.territorial.leash, rad: 10, gap: 26, roam: 22, bar: [30, 26], icon, nm, draw: drawRodent, look, kinds: rodentKinds(row) });
Object.assign(WILD, {
  marmot: rodent('N', '🐿️', 'MARMOT', { tail: 'bushy', mask: true, rock: '#9aa3ad', mound: '#e8edf2' }, ['Hoary marmot', 1.35, '#a09a8e', '#77716a', '#2e2a26', '#ece8de', '#ffd0c0']),
  groundhog: rodent('W', '🐿️', 'GROUNDHOG', { tail: 'flat', rock: '#8a8178', mound: '#6e5236' }, ['Groundhog', 1.3, '#8a6236', '#6a4726', '#33231a', '#c9a77a', '#f0d8b8']),
  agouti: rodent('S', '🐿️', 'AGOUTI', { tail: 'stub', rump: true, rock: '#6f7768', mound: '#3e3324' }, ['Agouti', 1.3, '#b8742c', '#6e401a', '#2c1c12', '#e0b070', '#f4e0b8']),
  squirrel: rodent('E', '🐿️', 'GROUND SQUIRREL', { tail: 'plume', stripe: true, rock: '#b0603c', mound: '#b27a4e' }, ['Ground squirrel', 1.2, '#c9a06a', '#a57d4c', '#4a3622', '#f6eedc', '#f4e0b8']),
});
// THE GUARDIAN OF THE TREASURES (the owner's, 2026-12-24; see the dragon in ravens and treasures): one red dragon, a
// big solo by scaling, with small orange dragons that grow as packs do. In `wilds` with a treasure as their home
// (home.t), so every fighting, targeting and item rule reaches them; no home area ever spawns one. The base stats,
// speeds and distances are mine.
Object.assign(WILD, {
  dragon: { n: 1, hp: DRAGON_HP, dmg: DRAGON_DMG, speed: MED_SP, aggro: 420, leash: 700, rad: 20, gap: 60, roam: 70, bar: [64, 66], icon: '🐉', nm: 'DRAGON', draw: drawDragon,
    kinds: wildKinds([['Red dragon', 1.12, '#c9301f', '#96201a', '#4a1212', '#f0c987', '#dc4a34']]) },
  drake: { n: DRAKE_N, hp: DRAKE_HP, dmg: DRAKE_DMG, speed: MED_SP, aggro: 420, leash: 700, rad: 10, gap: 32, roam: 80, bar: [28, 34], icon: '🐉', nm: 'SMALL DRAGON', draw: drawDragon,
    kinds: wildKinds([['Orange dragon', 0.58, '#ee8a2a', '#c5651b', '#5e2c10', '#ffe3a6', '#f8a24a']]) },
});
const WILD_OF = { W: 'fox', E: 'hog', S: 'jaguar', N: 'moose' }, RODENT_OF = { W: 'groundhog', E: 'squirrel', S: 'agouti', N: 'marmot' };
const wilds = [], rocks = []; // rocks: { x0, y0, tx, ty, t, arc, dmg, by, col } lobbed by the rodents
// the strongest biome at a cell, and the animal (or rodent) that lives there
function biomeOf(cx, cy) { const d = biome(cx, cy).dir; let best = 'N'; for (const k of ['E', 'S', 'W']) if (d[k] > d[best]) best = k; return best; }
function wildAt(cx, cy) { return WILD_OF[biomeOf(cx, cy)]; }
// home area (kx, ky)'s place, with its animal (sp) and, for one that lives alone, its level (k), or null. kind:
// 'wild' (the four animals) or 'rodent' (the rock throwers, a grid of their own)
function wildHome(kx, ky, kind = 'wild') {
  const t = homeSite(kind, kx, ky);
  if (!t) return null;
  t.kind = kind;
  t.sp = (kind === 'rodent' ? RODENT_OF : WILD_OF)[biomeOf(t.cx, t.cy)];
  t.k = kindRoll(foeThreat(t.cx, t.cy), hash(kx, ky, kind === 'rodent' ? 123 : 113), LV_SOLO, kind === 'rodent' ? THREAT.RODENT : THREAT.WILD);
  return t;
}
const rodentHome = (kx, ky) => wildHome(kx, ky, 'rodent');
const RODENTS_ON = false; // the owner's, 2026-12-21: rock-throwing rodents removed from the game (no burrows spawn)
// (Since 2026-12-23 it grows by packGrow, +1, +2, +3 ... a threat, and each member rolls its level; what follows is older.)
// A group's levels (foxes, warthogs): S.n (4) at threat 2, split by the levels' shares as a wolf pack is, plus one
// more for each whole threat level past 2 (the owner's, 2026-12-17: "start at 4 in threat 2, and add +1 of the most
// recent low tier"), each extra one of the lowest level in the group, so the growing group fills out with the
// weaker kind while the tougher kinds come in by their shares. (It was 3 at every threat.)
function wildMix(n, th) {
  return wolfMix(n + packGrow(Math.floor(th) - Math.floor(THREAT.WILD), 1), th); // +1, +2, +3 ... a threat (packGrow); each rolls its level
}
function newWild(sp, k, home, i = 0, room = 1) { // room: how much wider than usual a big group roams
  const S = WILD[sp], a = i * 2.1 + hash(home.kx, home.ky, 117) * 7, { hpX, ...solo } = soloStats(sp, foeThreat(home.cx, home.cy)), hp = Math.round(S.hp * lvMul(k) * hpX), r = S.n > 1 ? S.roam * room : 0;
  return { ...solo, sp, k, home, room, x: home.x + Math.cos(a) * r, y: home.y + Math.sin(a) * r, a, vx: 0, vy: 0, walk: Math.random() * 7, hp, mhp: hp, hurt: 0, biteCd: 0, bite: 0, target: null, ph: a, pr: r, roamT: 2 + Math.random() * 6 };
}
// ---------- pack tactics ----------
// Each pack fights its own way (the owner's, 2026-12-26). Only WHOM a foe with nobody picks, and HOW it comes in, differ;
// the lock and the aggro ranks (see hitFoe) are the same for all: once a warrior pulls one, it is that warrior's.
//  WARTHOGS charge: one wakes, the herd wakes, and all go for the same beaver at a run. Only those with no room round
//    it (packRoomOn) take the next.
//  FOXES (and the jaguar, alone) are opportunists: the weakest in reach first (workers, demolition and free ones, then archers and you, then
//    warriors; the more hurt the sooner), slipping round warriors in the way (slipBy) until one pulls them off.
//  WOLVES circle: near the family the pack fans out round it (wolfCircle), then comes in from all its sides at once,
//    each at a beaver of its own where it can, and their duels drift apart (spreadFights).
const packRoomOn = gap => Math.max(1, Math.floor(2 * Math.PI * MELEE_STOP / (gap * FIGHT_SZ) * 0.75)); // how many of a pack go for one beaver (5 warthogs, 7 foxes)
const onIt = (list, t, me) => { let n = 0; for (const o of list) if (o !== me && o.target === t && !o.leaving) n++; return n; };
function hogPick(w, targets, see, ok) {
  const room = packRoomOn(WILD.hog.gap);
  let best = null, bn = 0;
  for (const o of wilds) if (o !== w && o.home === w.home && o.target && targets.includes(o.target) && ok(o.target)) {
    const n = onIt(wilds, o.target, w);
    if (n < room && n > bn) { best = o.target; bn = n; }
  }
  if (best) return best;
  const up = wilds.some(o => o.home === w.home && o.target); // the herd is up: it charges too, however far off its prey is
  return nearestTarget(targets, w.x, w.y, up ? Infinity : see, t => ok(t) && onIt(wilds, t, w) < room) || nearestTarget(targets, w.x, w.y, see, ok);
}
// The herd turns together: when a warrior (or archer) pulls one of them, the rest leave softer prey for it, as many as
// have room. Only ever up the aggro ranks, as a hit pulls, so nobody is taken off a warrior.
function herdTurn(w, targets, ok) {
  const mine = aggroRank(w.target), room = packRoomOn(WILD.hog.gap);
  let best = null, br = mine;
  for (const o of wilds) if (o !== w && o.home === w.home && o.target && aggroRank(o.target) > br && targets.includes(o.target) && ok(o.target) && onIt(wilds, o.target, w) < room) { best = o.target; br = aggroRank(best); }
  return best;
}
const PICKY = w => w.sp === 'fox' || w.sp === 'jaguar'; // who hunts the weakest (the jaguar too, the owner's)
function foxPick(w, targets, see, ok) {
  const room = packRoomOn(WILD.fox.gap);
  let best = null, bs = Infinity;
  for (const t of targets) {
    const d = Math.hypot(t.x - w.x, t.y - w.y);
    if (d >= see || !ok(t)) continue;
    const tier = t === player || isArch(t) ? 1 : isWar(t) ? 2 : 0;
    const sc = tier * 1e4 + (onIt(wilds, t, w) >= room ? 5e3 : 0) + d + 150 * t.hp / (t === player ? maxHp() : maxHpOf(t));
    if (sc < bs) { bs = sc; best = t; }
  }
  return best;
}
// the way round the nearest warrior standing between a fox and softer prey, or null when it is clear
const SLIP = 75, SLIP_SEE = 170;
function slipBy(e) {
  const t = e.target;
  if (!t || isWar(t) || e.planted) return null;
  const dx = t.x - e.x, dy = t.y - e.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
  let near = null, nd = Math.min(d, SLIP_SEE), side = 1;
  for (const b of buddies) if (isWar(b) && b !== t) {
    const bx = b.x - e.x, by = b.y - e.y, on = bx * ux + by * uy, off = bx * uy - by * ux;
    if (on > 0 && on < nd && Math.abs(off) < SLIP * 0.8) { near = b; nd = on; side = off > 0 ? -1 : 1; }
  }
  return near && [near.x + uy * SLIP * side, near.y - ux * SLIP * side];
}
// WOLVES. CIRCLE_OUT: how far outside the family the ring runs; CIRCLE_T: the longest they take over it; CIRCLE_NEAR: a
// beaver this near is taken at once. w.tac: undefined on its way, 'circle', 'in' (after somebody). One hit is in too.
const CIRCLE_OUT = 90, CIRCLE_T = 4, CIRCLE_NEAR = 70, WOLF_APART = 140;
function wolfPick(w, targets, max, ok) { // the nearest, each wolf already on a beaver making it WOLF_APART px farther
  let best = null, bs = Infinity;
  for (const t of targets) {
    const d = Math.hypot(t.x - w.x, t.y - w.y);
    if (d >= max || (ok && !ok(t))) continue;
    const sc = d + WOLF_APART * onIt(wolves, t, w);
    if (sc < bs) { bs = sc; best = t; }
  }
  return best;
}
// where a wolf with no prey goes while the pack works round the family, or null: time to go in
function wolfCircle(w, targets, dt) {
  if (w.tac === 'in' || state.stance === 'retreat') return null;
  const near = targets.filter(t => Math.hypot(t.x - player.x, t.y - player.y) < 420);
  if (!near.length) return null;
  const cx = near.reduce((a, t) => a + t.x, 0) / near.length, cy = near.reduce((a, t) => a + t.y, 0) / near.length;
  const R = Math.min(260, Math.max(...near.map(t => Math.hypot(t.x - cx, t.y - cy)))) + CIRCLE_OUT, d = Math.hypot(w.x - cx, w.y - cy);
  if (nearestTarget(targets, w.x, w.y, CIRCLE_NEAR)) return null;
  if (!w.tac) {
    if (d > R + 60) return [cx, cy, WOLF_SPEED];
    // the first to get there gives the whole pack its places: spread about the side it came from, in the order they stand
    const pack = wolves.filter(o => !o.guard && !o.leaving && !o.tac && !o.target), n = pack.length;
    if (n < 2) return null;
    const a0 = Math.atan2(pack.reduce((a, o) => a + o.y, 0) / n - cy, pack.reduce((a, o) => a + o.x, 0) / n - cx), span = Math.min(2.4, 0.6 + 0.25 * n);
    const off = o => angTo(a0, Math.atan2(o.y - cy, o.x - cx));
    pack.sort((p, q) => off(p) - off(q)).forEach((o, i) => { o.tac = 'circle'; o.slot = a0 + (i / (n - 1) * 2 - 1) * span; o.circT = 0; });
  }
  const pack = wolves.filter(o => o.tac === 'circle' && !o.target);
  if ((w.circT += dt) > CIRCLE_T) return null;
  const a = Math.atan2(w.y - cy, w.x - cx), left = angTo(a, w.slot);
  w.there = Math.abs(left) < 0.2;
  if (pack.every(o => o.there)) { for (const o of pack) o.circT = CIRCLE_T; return null; }
  const to = a + Math.max(-0.5, Math.min(0.5, left));
  return [cx + Math.cos(to) * R, cy + Math.sin(to) * R, w.there ? WOLF_SPEED * 0.4 : FAST_SP];
}
// Separate wolf duels slide apart, so a wolf fight reads as many small ones. A KNOT is a wolf with the warriors standing
// in reach of it, and moves as one piece, so nobody's place round it, reach or stop distance changes. Knots nearer than
// FIGHT_ROOM.gap to each other slide apart at up to FIGHT_ROOM.sp px/s; a wolf is never parted from the beaver it is
// biting (the ties): the two swing round. Only duels a warrior is in move (wolves on an archer or a worker slid away
// from the warriors coming for them). Runs once a frame, after everyone has moved.
const FIGHT_ROOM = { gap: 110, sp: 90 };
function spreadFights(dt) {
  const G = FIGHT_ROOM.gap, knots = [], of = new Map();
  if (!G) return;
  for (const f of wolves) if (f.target && FOE_UP(f) && !feared(f)) {
    const k = { f, on: [f], x: 0, y: 0 };
    knots.push(k); of.set(f, k);
  }
  for (const b of buddies) if (b.inReach && b.fighting && of.has(b.foe)) { const k = of.get(b.foe); k.on.push(b); of.set(b, k); }
  const duels = knots.filter(k => k.on.length > 1 || (k.f.planted && isWar(k.f.target)));
  if (duels.length < 2) return;
  for (let i = 0; i < duels.length; i++) for (let j = i + 1; j < duels.length; j++) {
    const p = duels[i], q = duels[j];
    if (Math.hypot(p.f.x - q.f.x, p.f.y - q.f.y) > G + 160 + bigOf(p.f) + bigOf(q.f)) continue;
    if (p.f.target === q.f.target) continue; // both on one beaver: they stand round it as they always have
    for (const a of p.on) for (const b of q.on) {
      if (a.target === b || b.target === a) continue; // these two are fighting each other
      const g = G + (a === p.f ? bigOf(a) : 0) + (b === q.f ? bigOf(b) : 0), dx = a.x - b.x, dy = a.y - b.y, d = Math.hypot(dx, dy);
      if (d >= g || d < 0.01) continue;
      const w = (1 - d / g) / d;
      p.x += dx * w; p.y += dy * w; q.x -= dx * w; q.y -= dy * w;
    }
  }
  for (const k of duels) { // the push, as px/s
    const n = Math.hypot(k.x, k.y);
    if (n < 0.04) { k.x = k.y = 0; continue; } // (as good as clear: stand still)
    const sp = FIGHT_ROOM.sp * Math.min(1, n * 2);
    k.x *= sp / n; k.y *= sp / n;
  }
  // the ties: whatever would part a foe from the beaver it is biting is taken off both
  for (let pass = 0; pass < 3; pass++) for (const k of duels) {
    const t = k.f.target, o = of.get(t);
    if (o === k) continue;
    const dx = t.x - k.f.x, dy = t.y - k.f.y, d = Math.hypot(dx, dy) || 1;
    if (d < MELEE_STOP + bigOf(k.f)) continue;
    const part = (((o ? o.x : 0) - k.x) * dx + ((o ? o.y : 0) - k.y) * dy) / d;
    if (part <= 0) continue;
    const h = o ? part / 2 : part;
    k.x += dx / d * h; k.y += dy / d * h;
    if (o) { o.x -= dx / d * h; o.y -= dy / d * h; }
  }
  for (const k of duels) if (k.x || k.y) for (const e of k.on) {
    if (e === k.f) { moveCollide(e, e.x + k.x * dt, e.y + k.y * dt, 12); pushOutOfZones(e, 14); }
    else { e.x += k.x * dt; e.y += k.y * dt; cliffPush(e, 12); outOfDams(e, 2); if (!state.ventured) holdKit(e); }
  }
}
let wildScanT = 0;
function updateWilds(dt) {
  wildScanT -= dt;
  if (wildScanT <= 0 && state.ventured) {
    wildScanT = 1;
    const come = h => {
      if (!h || nearCamp(h) || SETTS.some(q => q.x && !q.joined && Math.hypot(q.x - h.x, q.y - h.y) < 600) || wilds.some(w => w.home.kind === h.kind && w.home.key === h.key) || !homeReady(h.kind, h, HOME_IN) || damWithin(h.x, h.y, 260) || graced(h.cx, h.cy)) return;
      const S = WILD[h.sp];
      if (S.n === 1) { wilds.push(newWild(h.sp, h.k, h)); return; }
      const mix = wildMix(S.n, foeThreat(h.cx, h.cy));
      let i = 0;
      for (let k = 0; k < mix.length; k++) for (let j = 0; j < mix[k]; j++, i++) wilds.push(newWild(h.sp, k, h, i, packRoom(mix.reduce((a, b) => a + b, 0), S.n)));
    };
    homesNear('wild', HOME_IN, (kx, ky) => come(wildHome(kx, ky)));
    if (RODENTS_ON) homesNear('rodent', HOME_IN, (kx, ky) => come(rodentHome(kx, ky)));
    for (let i = wilds.length - 1; i >= 0; i--) if (!wilds[i].home.t && Math.hypot(wilds[i].home.x - player.x, wilds[i].home.y - player.y) > HOME_OUT) wilds.splice(i, 1);
  }
  if (!wilds.length) return;
  const targets = beaverTargets();
  for (const q of SETTS) q.mad = wilds.some(w => w.home.set === q && w.target) || eagles.some(e => e.sett === q && e.target); // the pack and the eagle come at once
  for (const w of wilds) {
    const S = WILD[w.sp], H = w.home;
    w.biteCd -= dt * frenzy(w); w.bite = Math.max(0, w.bite - dt * 4); w.hurt = Math.max(0, w.hurt - dt);
    const sh = S.leash === SENSE.predator.leash ? shadeX() : 1, leash = roused(w) ? Infinity : S.leash * sh;
    if (w.target && (!targets.includes(w.target) || leashTo(w, w.target, H.x, H.y) > leash)) w.target = null;
    const ok = t => leashTo(w, t, H.x, H.y) < leash;
    if (w.sp === 'hog' && w.target) { const t = herdTurn(w, targets, ok); if (t) { w.target = t; w.charge = true; } }
    if (!w.target) {
      const see = roused(w) || H.set && H.set.mad ? Infinity : S.aggro * sh * hushX();
      w.target = (w.sp === 'hog' ? hogPick : PICKY(w) ? foxPick : (e, l, m, f) => nearestTarget(l, e.x, e.y, m, f))(w, targets, see, ok);
      w.charge = w.sp === 'hog' && !!w.target;
    }
    let tx = w.x, ty = w.y, sp = S.speed;
    if (!w.target && H.set) [tx, ty, sp] = settRing(w); // round the badgers' burrow
    else if (callOf(w) && !w.target) { [tx, ty] = callSpot(w); if (Math.hypot(tx - w.x, ty - w.y) < 12) sp = 0; } // to a hunted animal's cry
    else if (!w.target) { // at home: amble from spot to spot around it
      w.roamT -= dt;
      if (w.roamT <= 0) { w.roamT = 5 + Math.random() * 7; w.ph += 1.5 + Math.random() * 3; w.pr = S.roam * (w.room || 1) * (0.4 + Math.random() * 0.8); }
      tx = H.x + Math.cos(w.ph) * w.pr; ty = H.y + Math.sin(w.ph) * w.pr * 0.8;
      const d = Math.hypot(tx - w.x, ty - w.y);
      sp = d > 90 ? sp * 0.7 : d > 6 ? Math.min(sp, 45) : 0;
    }
    const C = S.step || (S.step = { list: wilds, run: S.speed, gap: S.gap * FIGHT_SZ, rad: S.rad, pad: S.rad + 2, push: 30, acc: 6, wade: WOLF_WADE, turn: 8, stride: 0.07,
      bite: (e, t) => { e.biteCd = ATK_CD; e.bite = 1; e.a = Math.atan2(t.y - e.y, t.x - e.x); if (e.hits > 1) soloHit(e, e.sp, t, S.dmg * lvMul(e.k), e); else hurtBeaver(t, S.dmg * lvMul(e.k), e); } });
    w.throwing = false;
    w.via = PICKY(w) ? slipBy(w) : null;
    if (w.charge) { // a warthog's run at its prey: the fast speed until it is in reach, kicking up dust
      if (!w.target || w.planted && Math.hypot(w.target.x - w.x, w.target.y - w.y) < MELEE) w.charge = false;
      else { sp = FAST_SP; if (Math.random() < dt * 9) chip(w.x - Math.cos(w.a) * 14, w.y, '#cdb98f'); }
    }
    if (!S.rock || feared(w)) { meleeStep(w, dt, C, tx, ty, sp); if (H.set && !w.target && !sp) settSnap(w, dt); continue; }
    // a rodent stands off: it walks in until its prey is well inside ROCK_RANGE, then stands and throws once a
    // second, walking again only once the prey is out of range (so it doesn't dither at the edge)
    const t = w.target;
    if (t) {
      const d = Math.hypot(t.x - w.x, t.y - w.y);
      if (d > ROCK_RANGE) w.closing = true; else if (d < ROCK_RANGE * 0.85) w.closing = false;
      tx = t.x; ty = t.y; sp = w.closing ? S.speed : 0;
      w.throwing = d <= ROCK_RANGE; // (an archer treats it as already in a fight, so steps up to it)
      if (w.throwing && w.biteCd <= 0) throwRock(w, t, S);
    }
    w.target = null; meleeStep(w, dt, C, tx, ty, sp); w.target = t; // walked as if after nobody: it is going to a spot, not into a bite
    if (t) w.a += angTo(w.a, Math.atan2(t.y - w.y, t.x - w.x)) * Math.min(1, dt * 10);
  }
}
function throwRock(w, t, S) {
  w.biteCd = ATK_CD; w.bite = 1;
  const a = Math.atan2(t.y - w.y, t.x - w.x), d = Math.hypot(t.x - w.x, t.y - w.y);
  rocks.push({ x0: w.x + Math.cos(a) * 8, y0: w.y, tx: t.x, ty: t.y, t: 0, arc: 12 + ROCK_ARC * Math.min(1, d / ROCK_RANGE), dmg: S.dmg * lvMul(w.k), by: w, col: S.look.rock });
}
// a rock lands on whoever stands nearest its spot, within ROCK_HIT px (not in a dam's ring, as every foe's hit)
function updateRocks(dt) {
  for (let i = rocks.length - 1; i >= 0; i--) {
    const r = rocks[i];
    if ((r.t += dt) < ROCK_FLY) continue;
    rocks.splice(i, 1);
    const hit = nearestTarget(beaverTargets(), r.tx, r.ty, ROCK_HIT);
    if (hit) hurtBeaver(hit, r.dmg, r.by);
    for (let k = 0; k < 4; k++) chip(r.tx + (Math.random() - .5) * 14, r.ty - 2, k % 2 ? r.col : '#d9cdb4');
  }
}
// ---------- melee hits ----------
// A warrior's jab (the owner's, 2026-12-21: "more pronounced", a bigger spear and "some small blood spatter"):
// jabExt(b) is how far the spear is out, 0 to 1: out fast over the first JAB_OUT of the 0.25s jab, then back.
// Each jab that lands throws BLOOD_N drops from the near side of the foe, away from the warrior, in a short arc;
// they land as small stains that fade over BLOOD_STAIN seconds. Zombies bleed green. Not saved.
const JAB_REACH = 22, JAB_LUNGE = 6, JAB_OUT = 0.3, BLOOD_N = 9, BLOOD_STAIN = 1.6, BLOOD_MAX = 400;
function jabExt(b) {
  const j = b.jab || 0;
  if (j <= 0) return 0;
  const p = 1 - j; // 0 at the hit, 1 when the jab is over
  if (p < JAB_OUT) { const u = p / JAB_OUT; return 1 - (1 - u) * (1 - u); } // out, fast
  const u = (p - JAB_OUT) / (1 - JAB_OUT); return 1 - u * u * (3 - 2 * u); // back, eased
}
const bloods = []; // {x, y, z, vx, vy, vz, r, c, t (secs on the ground, -1 while flying)}
function bloodSpray(foe, from) {
  const a = Math.atan2(foe.y - from.y, foe.x - from.x), c = zombies.includes(foe) ? ['#5f7d2a', '#3f5a1a'] : ['#b3121b', '#7a0a10'];
  const x = foe.x - Math.cos(a) * 8, y = foe.y - Math.sin(a) * 8;
  for (let i = 0; i < BLOOD_N; i++) {
    const da = a + (Math.random() - 0.5) * 1.6, sp = 30 + Math.random() * 80;
    bloods.push({ x, y, z: 8 + Math.random() * 8, vx: Math.cos(da) * sp, vy: Math.sin(da) * sp, vz: 30 + Math.random() * 60, r: 1.2 + Math.random() * 1.8, c: c[i % 2], t: -1 });
  }
  if (bloods.length > BLOOD_MAX) bloods.splice(0, bloods.length - BLOOD_MAX);
}
function updateBlood(dt) {
  for (let i = bloods.length - 1; i >= 0; i--) {
    const d = bloods[i];
    if (d.t >= 0) { if ((d.t += dt) > BLOOD_STAIN) bloods.splice(i, 1); continue; }
    d.x += d.vx * dt; d.y += d.vy * dt; d.vz -= 420 * dt; d.z += d.vz * dt;
    if (d.z <= 0) { d.z = 0; d.t = 0; d.r *= 1.35; }
  }
}
function drawBloodStains() { // on the ground, under the sprites
  for (const d of bloods) if (d.t >= 0) {
    ctx.globalAlpha = 0.75 * (1 - d.t / BLOOD_STAIN); ctx.fillStyle = d.c;
    ctx.beginPath(); ctx.ellipse(d.x, d.y - hillH(d.x, d.y), d.r, d.r * 0.65, 0, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
}
function drawBloodDrops() { // in the air, over the sprites
  for (const d of bloods) if (d.t < 0) {
    ctx.fillStyle = d.c;
    ctx.beginPath(); ctx.arc(d.x, d.y - d.z - hillH(d.x, d.y), d.r, 0, 7); ctx.fill();
  }
}
// in flight: the rock over its shadow, and a red ring on the spot it will land, filling in as it comes down
function drawRocks() {
  for (const r of rocks) {
    const u = Math.min(1, r.t / ROCK_FLY), gx = r.x0 + (r.tx - r.x0) * u, gy = r.y0 + (r.ty - r.y0) * u, h = r.arc * 4 * u * (1 - u) + 8 * (1 - u);
    ctx.strokeStyle = `rgba(255,70,50,${0.25 + 0.5 * u})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(r.tx, r.ty, ROCK_HIT * (1.15 - 0.35 * u), ROCK_HIT * (1.15 - 0.35 * u) * 0.55, 0, 0, 7); ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.beginPath(); ctx.ellipse(gx, gy, 4.5, 2.2, 0, 0, 7); ctx.fill();
    ctx.fillStyle = r.col; ctx.strokeStyle = '#1f1b17'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.ellipse(gx, gy - h, 5.2, 4.4, u * 6, 0, 7); ctx.fill(); ctx.stroke();
  }
}
function hitWild(w, amt) {
  const S = WILD[w.sp], K = S.kinds[0];
  w.hp -= amt; w.hurt = 0.18;
  for (let i = 0; i < 3; i++) chip(w.x, w.y - 8, K.coat);
  if (w.hp > 0) return;
  if (w.sp === 'dragon') { dragonBeaten(w); return; } // he never dies: he flies away
  wilds.splice(wilds.indexOf(w), 1); tally(); if (!w.home.t) dropMeat(S.meat || w.sp, w.x, w.y, w.k); // (no meat from the dragons, the owner's)
  // its own MEAT_DROP (the rodents share one)
  if (w.home.set) { if (--w.home.set.left <= 0) freeSett(w.home.set, w); }
  else if (!w.home.t && !wilds.some(o => o.home === w.home)) homeCleared(w.home.kind, w.home.key); // the home rests, then is at another place in its area
  for (let i = 0; i < 14; i++) chip(w.x + (Math.random() - .5) * 30, w.y - Math.random() * 14, i % 2 ? K.coat : K.tip);
  shake = Math.max(shake, 3);
}
// Drawing: seen from above like the wolf, facing +x, each a shape of its own. K: the level's colours (coat, mid a
// darker back, dark legs and markings, tip the pale parts), st the stride, b how far the bite has the head forward.
function drawWild(w) {
  const S = WILD[w.sp], K = S.kinds[0], sc = K.sc * (w.sc || 1);
  ctx.save();
  const out = S.rock ? 0 : w.bite * BITE_OUT; // (drawn only: it snaps forward to reach its prey)
  ctx.translate(w.x + Math.cos(w.a) * out, w.y + Math.sin(w.a) * out);
  ctx.scale(sc, sc);
  S.draw(w, K, Math.sin(w.walk) * 5, w.bite * 5, w.hurt > 0 ? K.hurt : K.coat);
  ctx.restore();
  foeBar(w, w.y - S.bar[1] * sc, S.bar[0] * (w.sc || 1), 4, '#ffb347');
}
// a fox: small and slim, a huge brush of a tail with a pale tip, big pointed ears, pale muzzle, dark socks
function drawFox(w, K, st, b, coat) {
  shadow(0, 5, 19, 7, 0.22);
  ctx.translate(0, -5); ctx.rotate(w.a);
  ctx.fillStyle = K.dark;
  ctx.fillRect(-10 + st, -9, 5, 3); ctx.fillRect(-10 - st, 6, 5, 3); ctx.fillRect(6 - st, -9, 5, 3); ctx.fillRect(6 + st, 6, 5, 3);
  const tw = Math.sin(w.walk * 0.5) * 4;
  ctx.fillStyle = K.coat; blob(-22, tw * 0.5, 12, 6.5, tw * 0.03);
  ctx.fillStyle = K.tip; blob(-31, tw, 5.5, 4.5);
  ctx.fillStyle = coat; blob(-1, 0, 15, 7.5);
  ctx.fillStyle = K.mid; blob(-3, 0, 11, 2.6);
  const hx = 15 + b;
  ctx.fillStyle = K.dark; // ears, big
  ctx.beginPath(); ctx.moveTo(hx - 5, -4); ctx.lineTo(hx - 8, -14); ctx.lineTo(hx + 3, -7); ctx.fill();
  ctx.beginPath(); ctx.moveTo(hx - 5, 4); ctx.lineTo(hx - 8, 14); ctx.lineTo(hx + 3, 7); ctx.fill();
  ctx.fillStyle = K.coat; blob(hx, 0, 7.5, 7.5);
  ctx.beginPath(); ctx.moveTo(hx + 3, -5); ctx.lineTo(hx + 15, 0); ctx.lineTo(hx + 3, 5); ctx.fill();
  ctx.fillStyle = K.tip;
  ctx.beginPath(); ctx.moveTo(hx + 2, -6); ctx.lineTo(hx + 14, 0); ctx.lineTo(hx + 6, -1.5); ctx.fill();
  ctx.beginPath(); ctx.moveTo(hx + 2, 6); ctx.lineTo(hx + 14, 0); ctx.lineTo(hx + 6, 1.5); ctx.fill();
  ctx.fillStyle = '#111'; blob(hx + 14.5, 0, 1.6, 1.6);
  if (w.bite > 0.3) { ctx.fillStyle = '#fff'; ctx.fillRect(hx + 9, -2.5, 2.5, 1.6); ctx.fillRect(hx + 9, 1, 2.5, 1.6); }
}
// a warthog: a barrel of a body with a dark mane down the back, a thin tufted tail, a long flat head and big tusks
function drawHog(w, K, st, b, coat) {
  shadow(0, 6, 26, 11, 0.25);
  ctx.translate(0, -6); ctx.rotate(w.a);
  ctx.fillStyle = K.dark;
  ctx.fillRect(-14 + st, -14, 6, 4); ctx.fillRect(-14 - st, 10, 6, 4); ctx.fillRect(7 - st, -14, 6, 4); ctx.fillRect(7 + st, 10, 6, 4);
  const tw = Math.sin(w.walk * 0.5) * 3;
  ctx.strokeStyle = K.dark; ctx.lineWidth = 2; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-20, 0); ctx.lineTo(-29, tw); ctx.stroke();
  ctx.fillStyle = K.mid; blob(-31, tw, 3.2, 2.6);
  ctx.fillStyle = coat; blob(-2, 0, 20, 13);
  ctx.fillStyle = K.mid; // the mane: a ragged ridge along the spine
  ctx.beginPath(); ctx.moveTo(-16, 0);
  for (let i = 0; i <= 8; i++) ctx.lineTo(-14 + i * 3.6, i % 2 ? -3.4 : -1.2);
  for (let i = 8; i >= 0; i--) ctx.lineTo(-14 + i * 3.6, i % 2 ? 3.4 : 1.2);
  ctx.fill();
  const hx = 19 + b;
  ctx.fillStyle = K.dark; blob(hx - 5, -8, 3.2, 2.2, -0.6); blob(hx - 5, 8, 3.2, 2.2, 0.6); // ears
  ctx.fillStyle = K.coat; blob(hx + 2, 0, 11, 8.5); // head, long
  ctx.fillStyle = K.mid; ctx.fillRect(hx + 8, -5, 7, 10); blob(hx + 15, 0, 3, 5); // snout, flat at the end
  ctx.fillStyle = K.dark; blob(hx + 3, -6.5, 2, 1.6); blob(hx + 3, 6.5, 2, 1.6); // the warts
  ctx.strokeStyle = K.tip; ctx.lineWidth = 2.6; // tusks, curling out and forward
  ctx.beginPath(); ctx.moveTo(hx + 11, -5); ctx.quadraticCurveTo(hx + 14, -13, hx + 21, -10); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(hx + 11, 5); ctx.quadraticCurveTo(hx + 14, 13, hx + 21, 10); ctx.stroke();
  ctx.fillStyle = '#111'; blob(hx + 16.5, -2, 1.1, 1.1); blob(hx + 16.5, 2, 1.1, 1.1);
}
// a jaguar: long and low, the coat covered in dark rosettes, a long thin tail with dark rings, a broad round head
function drawJaguar(w, K, st, b, coat) {
  shadow(0, 6, 28, 9, 0.25);
  ctx.translate(0, -6); ctx.rotate(w.a);
  ctx.fillStyle = K.mid;
  ctx.fillRect(-17 + st, -12, 7, 4.5); ctx.fillRect(-17 - st, 7.5, 7, 4.5); ctx.fillRect(9 - st, -12, 7, 4.5); ctx.fillRect(9 + st, 7.5, 7, 4.5);
  const tw = Math.sin(w.walk * 0.5) * 6;
  ctx.lineCap = 'round'; ctx.lineWidth = 4; ctx.strokeStyle = K.coat;
  ctx.beginPath(); ctx.moveTo(-22, 0); ctx.quadraticCurveTo(-34, tw, -44, tw * 1.6 - 4); ctx.stroke();
  ctx.strokeStyle = K.dark; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(-41, tw * 1.42 - 3.4); ctx.lineTo(-44, tw * 1.6 - 4); ctx.stroke();
  ctx.fillStyle = coat; blob(-2, 0, 24, 9.5);
  ctx.fillStyle = K.dark; // rosettes
  for (let r = -1; r <= 1; r++) for (let x = -21 + (r ? 3 : 0); x <= 18; x += 6) if (((x + 2) / 24) ** 2 + (r * 5.2 / 9.5) ** 2 < 0.82) blob(x, r * 5.2, 2.1, 1.7, x);
  const hx = 22 + b;
  ctx.fillStyle = K.dark; blob(hx - 4, -7, 3.2, 3.2); blob(hx - 4, 7, 3.2, 3.2); // round ears
  ctx.fillStyle = K.coat; blob(hx, 0, 9.5, 9);
  ctx.fillStyle = K.tip; blob(hx + 7, 0, 5, 5.5); // muzzle
  ctx.fillStyle = K.dark; blob(hx - 1, -3, 1.3, 1.1); blob(hx - 1, 3, 1.3, 1.1); blob(hx + 2, 0, 1.2, 1.1);
  ctx.fillStyle = '#111'; blob(hx + 11, 0, 2, 1.8);
  if (w.bite > 0.3) { ctx.fillStyle = '#fff'; ctx.fillRect(hx + 9, -4.5, 2.6, 2); ctx.fillRect(hx + 9, 2.5, 2.6, 2); }
}
// a moose: the biggest thing in the woods. Long legs, a dark hump over the shoulders, a long head with a heavy
// muzzle, and wide flat antlers with points. Outlined, so the white one shows on snow.
function drawMoose(w, K, st, b, coat) {
  shadow(0, 8, 38, 14, 0.27);
  ctx.translate(0, -8); ctx.rotate(w.a);
  ctx.fillStyle = K.dark;
  ctx.fillRect(-22 + st, -19, 7, 5); ctx.fillRect(-22 - st, 14, 7, 5); ctx.fillRect(11 - st, -19, 7, 5); ctx.fillRect(11 + st, 14, 7, 5);
  ctx.strokeStyle = K.dark; ctx.lineWidth = 1.5;
  ctx.fillStyle = coat; ctx.beginPath(); ctx.ellipse(-4, 0, 29, 15, 0, 0, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = K.mid; blob(9, 0, 13, 11); blob(-8, 0, 18, 4); // the hump and the back
  ctx.fillStyle = K.dark; blob(-33, 0, 3.5, 3); // a stub of a tail
  const hx = 30 + b;
  ctx.fillStyle = K.tip; ctx.strokeStyle = K.dark; ctx.lineWidth = 1.2; // antlers: a flat palm each side, points along its front edge
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(hx - 3, s * 5);
    ctx.lineTo(hx - 7, s * 15); ctx.lineTo(hx - 12, s * 27); ctx.lineTo(hx - 5, s * 23); ctx.lineTo(hx - 3, s * 31); ctx.lineTo(hx + 2, s * 24);
    ctx.lineTo(hx + 6, s * 30); ctx.lineTo(hx + 8, s * 22); ctx.lineTo(hx + 13, s * 24); ctx.lineTo(hx + 9, s * 15); ctx.lineTo(hx + 2, s * 7);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  ctx.fillStyle = K.dark; blob(hx - 5, -7, 4, 2.4, -0.5); blob(hx - 5, 7, 4, 2.4, 0.5); // ears
  ctx.fillStyle = K.coat; ctx.strokeStyle = K.dark; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.ellipse(hx + 4, 0, 13, 7.5, 0, 0, 7); ctx.fill(); ctx.stroke(); // the long head
  ctx.fillStyle = K.mid; blob(hx + 14, 0, 6.5, 6.5); // the heavy muzzle
  ctx.fillStyle = '#111'; blob(hx + 18, -2.4, 1.3, 1.3); blob(hx + 18, 2.4, 1.3, 1.3); blob(hx + 1, -5, 1.2, 1.2); blob(hx + 1, 5, 1.2, 1.2);
}
// a ground rodent, from above like the wolf, facing +x: a pear of a body (narrow shoulders, wide haunches) with big
// hind feet showing at the sides, a blunt wedge of a head with round ears and a pale muzzle, whiskers, and a tail of
// its own (L.tail). L.mask: the marmot's black-and-white face and silver mantle; L.rump: the agouti's long legs, slim
// body and dark rump; L.stripe: the squirrel's white side stripes. Everything outlined in its dark, so the pale ones
// show on snow and sand. Throwing (b), a forepaw comes up with the next rock in it.
function drawRodent(w, K, st, b, coat) {
  const L = WILD[w.sp].look, D = K.dark, slim = L.rump ? 0.82 : 1, leg = L.rump ? 2.5 : 0;
  const tw = Math.sin(w.walk * 0.5) * 4, s2 = st * 0.55;
  shadow(0, 6, 22, 10 * slim, 0.24);
  ctx.translate(0, -6); ctx.rotate(w.a);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.strokeStyle = D; ctx.lineWidth = 1.4;
  const ink = () => { ctx.fill(); ctx.stroke(); };
  // the tail, under the body
  const tail = (len, wid, col, end) => {
    const x0 = -14, x1 = x0 - len, y1 = tw * len / 14;
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(x0, -wid * 0.7);
    ctx.quadraticCurveTo(x0 - len * 0.5, -wid * 1.15 + y1 * 0.4, x1, y1 - wid * end);
    ctx.quadraticCurveTo(x1 - wid * 1.1, y1, x1, y1 + wid * end);
    ctx.quadraticCurveTo(x0 - len * 0.5, wid * 1.15 + y1 * 0.4, x0, wid * 0.7); ink();
    return y1;
  };
  if (L.tail === 'bushy') { const y = tail(15, 5.5, K.mid, 0.9); ctx.fillStyle = D; blob(-27, y, 4.5, 4.2); }
  else if (L.tail === 'flat') tail(11, 4.2, K.mid, 0.75);
  else if (L.tail === 'stub') { ctx.fillStyle = D; blob(-17.5, tw * 0.15, 3, 2.4); }
  else if (L.tail === 'plume') {
    const y = tail(24, 6.5, K.tip, 0.8); // a pale fringe round a darker middle with a black line down it
    ctx.fillStyle = K.mid; ctx.beginPath(); ctx.moveTo(-14, -3.4);
    ctx.quadraticCurveTo(-25, -5 + y * 0.4, -35, y - 2.4); ctx.quadraticCurveTo(-38, y, -35, y + 2.4);
    ctx.quadraticCurveTo(-25, 5 + y * 0.4, -14, 3.4); ctx.fill();
    ctx.strokeStyle = D; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-16, 0); ctx.quadraticCurveTo(-25, y * 0.4, -34, y); ctx.stroke(); ctx.lineWidth = 1.4;
  }
  // feet: big hind feet at the haunches, small forepaws at the shoulders (the agouti's on longer legs)
  ctx.fillStyle = D;
  for (const s of [-1, 1]) {
    const hy = s * (10.5 + leg) * slim, fy = s * (7.5 + leg) * slim;
    if (leg) { ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(-7, s * 6); ctx.lineTo(-7 + s * s2, hy); ctx.moveTo(8, s * 4.5); ctx.lineTo(8 - s * s2, fy); ctx.stroke(); ctx.lineWidth = 1.4; }
    blob(-6 + s * s2, hy, 5, 2.6, 0.1 * s);
    if (!(s < 0 && b > 0.05)) blob(9 - s * s2, fy, 2.8, 2);
  }
  // the body: a pear, haunches behind, shoulders in front
  ctx.save(); ctx.scale(1, slim);
  const body = new Path2D();
  body.moveTo(15, 0);
  body.bezierCurveTo(15, -7, 8, -9.5, 0, -11);
  body.bezierCurveTo(-9, -12.5, -17, -9, -17, 0);
  body.bezierCurveTo(-17, 9, -9, 12.5, 0, 11);
  body.bezierCurveTo(8, 9.5, 15, 7, 15, 0);
  ctx.fillStyle = coat; ctx.fill(body); ctx.stroke(body);
  ctx.save(); ctx.clip(body);
  ctx.globalAlpha = 0.55; ctx.fillStyle = K.mid; blob(-3, 0, 15, 6.5); ctx.globalAlpha = 1; // the darker back, soft
  if (L.rump) { ctx.fillStyle = D; blob(-13, 0, 6, 11); ctx.fillStyle = K.mid; blob(-9, 0, 6, 10); }
  if (L.mask) { ctx.globalAlpha = 0.45; ctx.fillStyle = K.tip; blob(8, 0, 11, 13); ctx.globalAlpha = 1; } // the silver mantle over the shoulders
  if (L.stripe) { // a white stripe down each side, edged dark
    for (const s of [-1, 1]) { ctx.fillStyle = D; blob(-1, s * 7.6, 11, 1.4); ctx.fillStyle = K.tip; blob(-1, s * 6.4, 11, 1.4); }
  }
  ctx.restore(); ctx.restore();
  // the throwing arm, raised forward with the next rock in its paw
  if (b > 0.05 || w.throwing) {
    const px = 12 + b * 7, py = -9 * slim - b * 3;
    ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(8, -6 * slim); ctx.lineTo(px, py); ctx.stroke(); ctx.lineWidth = 1.4;
    ctx.fillStyle = D; blob(px, py, 2.6, 2.2);
    if (w.throwing && w.biteCd < 0.65) { ctx.fillStyle = L.rock; ctx.strokeStyle = '#1f1b17'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(px + 1.5, py - 2.5, 4, 0, 7); ink(); ctx.strokeStyle = D; ctx.lineWidth = 1.4; }
  }
  // the head: a blunt wedge, round at the back, a pale muzzle in front
  const hx = 18 + b * 1.5;
  ctx.fillStyle = D; for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(hx - 3.5, s * 6.2, 3, 0, 7); ink(); }
  ctx.fillStyle = '#c98f7a'; blob(hx - 3.2, -6, 1.5, 1.5); blob(hx - 3.2, 6, 1.5, 1.5);
  const head = new Path2D();
  head.moveTo(hx - 6, 0);
  head.bezierCurveTo(hx - 6, -8, hx + 3, -8, hx + 7, -4.5);
  head.quadraticCurveTo(hx + 11, -2.5, hx + 11, 0);
  head.quadraticCurveTo(hx + 11, 2.5, hx + 7, 4.5);
  head.bezierCurveTo(hx + 3, 8, hx - 6, 8, hx - 6, 0);
  ctx.fillStyle = K.coat; ctx.fill(head); ctx.stroke(head);
  ctx.save(); ctx.clip(head);
  if (L.mask) { ctx.fillStyle = D; blob(hx + 1, 0, 6, 8); ctx.fillStyle = K.tip; blob(hx + 9, 0, 3.6, 4.4); blob(hx + 6, -4.5, 2.2, 1.6); blob(hx + 6, 4.5, 2.2, 1.6); } // black face, white nose and cheeks
  else { ctx.fillStyle = K.mid; blob(hx - 2, 0, 5, 2.4); ctx.fillStyle = K.tip; blob(hx + 8.5, 0, 3.8, 4.2); }
  if (L.stripe) { ctx.fillStyle = K.tip; blob(hx + 2.5, -4, 2.2, 1.2); blob(hx + 2.5, 4, 2.2, 1.2); } // pale eye rings
  ctx.restore();
  ctx.fillStyle = '#111'; blob(hx + 2.5, -4, 1.6, 1.4); blob(hx + 2.5, 4, 1.6, 1.4);
  ctx.fillStyle = '#fff'; blob(hx + 3, -4.4, 0.5, 0.5); blob(hx + 3, 3.6, 0.5, 0.5);
  ctx.fillStyle = '#2a1712'; blob(hx + 10.6, 0, 1.4, 1.8); // nose
  ctx.strokeStyle = 'rgba(25,18,14,0.55)'; ctx.lineWidth = 0.6; // whiskers
  ctx.beginPath();
  for (const s of [-1, 1]) { ctx.moveTo(hx + 9, s * 2); ctx.lineTo(hx + 15, s * 6.5); ctx.moveTo(hx + 9, s * 2.5); ctx.lineTo(hx + 13.5, s * 8.5); }
  ctx.stroke();
}
// a rodent's burrow: a ring of dug earth round a dark hole, at its home (drawn on the ground under everything)
function drawBurrow(h, L) {
  ctx.fillStyle = L.mound; ctx.beginPath(); ctx.ellipse(h.x, h.y, 17, 11, 0, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.beginPath(); ctx.ellipse(h.x + 2, h.y + 2, 12, 7, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#1c140e'; ctx.beginPath(); ctx.ellipse(h.x, h.y, 7.5, 5, 0, 0, 7); ctx.fill();
}
function hitWolf(w, amt) {
  w.hp -= amt; w.hurt = 0.18;
  for (let i = 0; i < 3; i++) chip(w.x, w.y - 8, '#7a7e88');
  if (w.hp > 0) return;
  wolves.splice(wolves.indexOf(w), 1); tally(); dropMeat(w.alpha ? 'alpha' : 'wolf', w.x, w.y, w.k);
  if (bloodMoon && !w.guard) bloodKill(w);
  for (let i = 0; i < 14; i++) chip(w.x + (Math.random() - .5) * 30, w.y - Math.random() * 14, i % 2 ? '#7a7e88' : '#d8dae0');
  shake = Math.max(shake, 5);
}

// ---------- herds ----------
// THE OWNER'S (2027-01-01): plant eaters to hunt for meat, one kind to a biome, rare, in herds of 3 from threat
// THREAT.HERD 2. Capybaras in the south, Dall sheep in the north, white-tailed deer in the west, zebras in the east.
// They never fight. Hit one and the whole herd runs at half your speed (HERD_RUN), away from the nearest beaver, until
// nobody has been within HERD_NEAR of it for HERD_CALM secs; then it grazes where it ended up.
// Killing one makes it CRY: every enemy within CRY_R of it comes to look (bleat).
// They are NOT enemies, so they have a list of their own (herd) and foesNear, foesUp and the rest leave them out. Only
// Defensive's fighters, with nothing else to fight, and a double tap's stalkers go for them. The numbers are mine but
// for those above: 1 more animal each threat after 2, HERD_HP x the enemy levels' multiple, 1 piece of meat each, always.
const HERD_RUN = SPEED / 2, HERD_HP = 150, HERD_N = 3, HERD_NEAR = 300, HERD_CALM = 4;
const CRY_R = 373, CALL_T = 12, CALL_STAY = 3; // 20 m (the owner's; 25 at first); secs an enemy gives it to get there, and looks round once it has
const HERD_OF = { S: 'capybara', N: 'sheep', W: 'deer', E: 'zebra' };
const HERD = {
  capybara: { icon: '🐹', draw: drawCapybara, coat: '#c98f55', tip: '#e3bd8a', bar: 30 },
  sheep: { icon: '🐏', draw: drawSheep, coat: '#f3ead6', tip: '#c98d3e', bar: 32 },
  deer: { icon: '🦌', draw: drawDeer, coat: '#b67a48', tip: '#ffffff', bar: 34 },
  zebra: { icon: '🦓', draw: drawZebra, coat: '#f3ecdf', tip: '#3b3436', bar: 36 },
};
const herd = [], bleats = []; // the animals; the cries, { x, y, t0 }
const herdSize = th => HERD_N + Math.max(0, Math.floor(th) - 2);
function herdHome(kx, ky) { const t = homeSite('herd', kx, ky); if (t) { t.kind = 'herd'; t.sp = HERD_OF[biomeOf(t.cx, t.cy)]; } return t; }
function newGrazer(H, k, i) {
  const a = i * 2.4 + hash(H.kx, H.ky, 704) * 7, r = 30 + 22 * Math.sqrt(i), hp = Math.round(HERD_HP * lvMul(k));
  return { sp: H.sp, k, i, home: H, x: H.x + Math.cos(a) * r, y: H.y + Math.sin(a) * r, a: Math.random() * 7, vx: 0, vy: 0, walk: Math.random() * 7, hp, mhp: hp, hurt: 0, target: null, ph: a, pr: r, roamT: Math.random() * 6 };
}
const HERD_STEP = { calm: true, list: herd, run: HERD_RUN, gap: 44, rad: 10, pad: 14, push: 30, acc: 6, wade: WOLF_WADE, turn: 8, stride: 0.07 };
let herdScanT = 0;
function updateHerds(dt) {
  for (let i = bleats.length - 1; i >= 0; i--) if (now - bleats[i].t0 > BLEAT_T) bleats.splice(i, 1);
  if ((herdScanT -= dt) <= 0 && state.ventured) {
    herdScanT = 1;
    homesNear('herd', HOME_IN, (kx, ky) => {
      const H = herdHome(kx, ky);
      if (!H || nearCamp(H) || herd.some(w => w.home.key === H.key) || !homeReady('herd', H, HOME_IN) || damWithin(H.x, H.y, 260)) return;
      const th = foeThreat(H.cx, H.cy); let i = 0;
      wolfMix(herdSize(th), th).forEach((n, k) => { for (let j = 0; j < n; j++) herd.push(newGrazer(H, k, i++)); });
    });
    // (one chased far from its home stays while you are near it)
    for (let i = herd.length - 1; i >= 0; i--) { const w = herd[i], H = w.home; if (Math.hypot(H.x - player.x, H.y - player.y) > HOME_OUT && Math.hypot(w.x - player.x, w.y - player.y) > HOME_OUT / 2) herd.splice(i, 1); }
  }
  if (!herd.length) return;
  for (const H of new Set(herd.map(w => w.home))) if (H.run) { // on the run
    const all = herd.filter(w => w.home === H), x = all.reduce((a, w) => a + w.x, 0) / all.length, y = all.reduce((a, w) => a + w.y, 0) / all.length;
    const by = nearestTarget([...beaverTargets(), ...buddies.filter(unseen)], x, y, HERD_NEAR);
    if (by) { H.run = Math.max(H.run, now + HERD_CALM); H.fx = by.x; H.fy = by.y; }
    if (now > H.run) { H.run = 0; H.x = x; H.y = y; for (const w of all) { w.fearT = 0; w.roamT = 0; } }
    else for (const w of all) { w.fearT = now + 0.5; w.fx = H.fx; w.fy = H.fy; w.thru = now + 0.5; } // (feared: meleeStep runs it away; thru: past the trunks, as beavers go)
  }
  for (const w of herd) {
    const H = w.home;
    w.hurt = Math.max(0, w.hurt - dt);
    // grazing: a few steps, then head down for a while
    if ((w.roamT -= dt) <= 0) { w.roamT = 5 + Math.random() * 8; w.ph += 0.6 + Math.random() * 1.4; w.pr = (34 + 20 * Math.sqrt(w.i)) * (0.6 + Math.random() * 0.7); }
    const tx = H.x + Math.cos(w.ph) * w.pr, ty = H.y + Math.sin(w.ph) * w.pr * 0.8;
    meleeStep(w, dt, HERD_STEP, tx, ty, Math.hypot(tx - w.x, ty - w.y) > 8 ? 40 : 0);
    w.graze = (w.graze || 0) + ((w.moving || H.run ? 0 : 1) - (w.graze || 0)) * Math.min(1, dt * 4);
  }
}
function hitHerd(w, amt, from) {
  const S = HERD[w.sp], H = w.home, by = from || nearestTarget([player, ...buddies], w.x, w.y, Infinity);
  w.hp -= amt; w.hurt = 0.18;
  for (let i = 0; i < 3; i++) chip(w.x, w.y - 8, S.coat);
  H.run = now + HERD_CALM; if (by) { H.fx = by.x; H.fy = by.y; }
  if (w.hp > 0) return;
  herd.splice(herd.indexOf(w), 1); dropMeat('herd', w.x, w.y);
  for (let i = 0; i < 12; i++) chip(w.x + (Math.random() - .5) * 30, w.y - Math.random() * 14, i % 2 ? S.coat : S.tip);
  if (!herd.some(o => o.home === H)) homeCleared('herd', H.key);
  bleat(w.x, w.y);
}
// THE CRY. Whatever lives within CRY_R of it comes to the spot, its whole pack with it, noticing beavers on the way and there
// as it always does; its leash is measured from the spot too until it goes home (callOf, leashTo). Not called: what
// guards something (burrows, chickadee trees, cages, treasures, events), what is already after somebody, and the
// night's wolves and zombies, who are coming anyway. A new enemy that lives in one place needs its line here.
function bleat(x, y) {
  const near = e => Math.hypot(e.x - x, e.y - y) < CRY_R;
  const hear = e => { e.call = { x, y, t: now + CALL_T }; e.heardT = now; };
  for (const e of wilds) if (!e.home.t && !e.home.set && near(e)) for (const o of packOf(e)) if (!o.target) hear(o);
  for (const e of snakes) if (!e.den.ev && near(e)) for (const o of packOf(e)) if (!o.target) hear(o);
  for (const e of eagles) if (!e.sett && !e.roost && e.st === 'circle' && near(e)) hear(e);
  for (const h of hunters) if (!h.camp.cage && (h.st === 'watch' || h.st === 'return') && !feared(h) && near(h)) { h.st = 'search'; h.t = 0; h.lx = x; h.ly = y; h.heard = true; h.heardT = now; }
  bleats.push({ x, y, t0: now });
}
// the cry an enemy is answering, or null; over once it has looked round with nobody to go for
function callOf(e) {
  const c = e.call;
  if (!c) return null;
  if (e.target) c.t = Math.max(c.t, now + CALL_STAY);
  else if (now > c.t || feared(e)) return e.call = null;
  else if (Math.hypot(e.x - c.x, e.y - c.y) < 110) c.t = Math.min(c.t, now + CALL_STAY);
  return c;
}
const leashTo = (e, t, x, y) => { const d = Math.hypot(t.x - x, t.y - y); return e.call ? Math.min(d, Math.hypot(t.x - e.call.x, t.y - e.call.y)) : d; };
const callSpot = e => [e.call.x + Math.cos(e.ph) * 34, e.call.y + Math.sin(e.ph) * 26];
// On screen, over the night: two white rings run out to just how far it is heard, always white (the owner's: three, red
// when somebody heard, with pulses at the screen's edge, was too busy); whoever heard it has a red ! over it.
const BLEAT_T = 1.5, BLEAT_LAG = 0.3;
function drawBleats() {
  for (const b of bleats) for (const lag of [0, BLEAT_LAG]) {
    const u = (now - b.t0 - lag) / (BLEAT_T - BLEAT_LAG); if (u <= 0 || u >= 1) continue;
    const f = (1 - u) ** 0.7;
    ctx.beginPath(); ctx.arc(b.x, b.y - hillH(b.x, b.y), CRY_R * (1 - (1 - u) ** 2.2), 0, 7);
    for (const w of [6, 9, 12, 15]) { ctx.strokeStyle = `rgba(40,70,110,${0.07 * f})`; ctx.lineWidth = w; ctx.stroke(); } // (a soft shade round it, or it is lost on snow; a hard edge reads as more rings)
    ctx.strokeStyle = `rgba(255,255,255,${0.9 * f})`; ctx.lineWidth = 4; ctx.stroke();
  }
  ctx.font = '900 24px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 5; ctx.strokeStyle = '#000b';
  for (const l of [wilds, snakes, eagles, hunters]) for (const e of l) { const u = now - (e.heardT ?? -9); if (u < 1.2) outText('!', e.x, e.y - hillH(e.x, e.y) - 52 - (e.alt || 0) * 70 - 8 * Math.min(1, u * 5), '#ff6a50'); }
}
// Drawing: from above, facing +x, as the biome animals. st the stride; g 0 to 1, how far the head is down to graze.
function drawGrazer(w) {
  const S = HERD[w.sp];
  ctx.save(); ctx.translate(w.x, w.y);
  S.draw(w, Math.sin(w.walk) * 5, w.graze || 0, w.hurt > 0 ? '#ffb3a6' : S.coat);
  ctx.restore();
  if (w.hp < w.mhp) hpBar(w.x - S.bar / 2, w.y - 34, S.bar, 4, S.bar * Math.max(0, w.hp) / w.mhp, '#ffb347'); // (no level tag: it is no enemy)
}
const legs = (x0, x1, y, st, l, h) => { for (const s of [-1, 1]) { ctx.fillRect(x0 + st * s, s < 0 ? -y - h : y, l, h); ctx.fillRect(x1 - st * s, s < 0 ? -y - h : y, l, h); } };
function oval(x, y, a, b, rot = 0) { ctx.beginPath(); ctx.ellipse(x, y, a, b, rot, 0, 7); ctx.fill(); ctx.stroke(); }
// a capybara: a barrel with no tail, and a big blunt box of a head with tiny ears set far back
function drawCapybara(w, st, g, coat) {
  ctx.scale(1.15, 1.15); shadow(0, 5, 23, 10, 0.24);
  ctx.translate(0, -5); ctx.rotate(w.a);
  ctx.fillStyle = '#4b2f1b'; legs(-13, 7, 9, st * 0.7, 6, 4);
  ctx.strokeStyle = '#4b2f1b'; ctx.lineWidth = 1.5;
  ctx.fillStyle = coat; oval(-3, 0, 19, 12);
  ctx.fillStyle = 'rgba(110,66,32,0.3)'; blob(-6, 0, 14, 5.5);
  const hx = 15 - g * 2;
  ctx.fillStyle = '#5d3b22'; blob(hx - 4, -7.5, 2.8, 2.2); blob(hx - 4, 7.5, 2.8, 2.2);
  ctx.fillStyle = coat; ctx.beginPath(); ctx.roundRect(hx - 6, -7.5, 20, 15, 5); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#7d5230'; ctx.beginPath(); ctx.roundRect(hx + 7, -6.5, 7, 13, 3.5); ctx.fill();
  ctx.fillStyle = '#17100b'; blob(hx + 1, -5.6, 1.5, 1.3); blob(hx + 1, 5.6, 1.5, 1.3); blob(hx + 12.5, -2.3, 1.1, 1); blob(hx + 12.5, 2.3, 1.1, 1);
}
// a Dall sheep: a woolly cream body, outlined dark so that it shows on snow, and great amber horns curled round the cheeks
function drawSheep(w, st, g, coat) {
  shadow(0, 6, 23, 11, 0.28);
  ctx.translate(0, -7); ctx.rotate(w.a);
  ctx.fillStyle = '#4a3d33'; legs(-14, 6, 10, st, 6, 3.6);
  ctx.strokeStyle = '#6b5a49'; ctx.lineWidth = 2;
  ctx.fillStyle = coat; ctx.beginPath(); // the wool, scalloped
  for (let i = 0; i <= 12; i++) { const a = i / 12 * Math.PI * 2, x = -3 + Math.cos(a) * 18, y = Math.sin(a) * 11.5, p = a - Math.PI / 12; if (i) ctx.quadraticCurveTo(-3 + Math.cos(p) * 22.5, Math.sin(p) * 15, x, y); else ctx.moveTo(x, y); }
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#dccfb6'; blob(-5, 0, 13, 4.5);
  const hx = 19 - g * 3;
  ctx.fillStyle = '#fffaf0'; ctx.lineWidth = 1.6; oval(hx + 3, 0, 9, 5.5);
  ctx.fillStyle = '#8d7a6b'; blob(hx + 10, 0, 2.6, 3);
  for (const s of [-1, 1]) { // back from the brow, out and round to the front
    ctx.lineCap = 'round';
    for (const [c, lw] of [['#5d3b17', 7.5], ['#d0933f', 4.8]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(hx + 1, s * 3.5); ctx.bezierCurveTo(hx - 9, s * 5, hx - 9, s * 16, hx + 1, s * 15); ctx.quadraticCurveTo(hx + 6, s * 14, hx + 7, s * 10.5); ctx.stroke(); }
  }
  ctx.fillStyle = '#17100b'; blob(hx + 4, -4, 1.3, 1.2); blob(hx + 4, 4, 1.3, 1.2);
}
// a white-tailed deer: slim, tan, a paler back end; the tail goes up as a white flag when it runs. The first of a herd is a buck,
// with thin branching antlers
function drawDeer(w, st, g, coat) {
  shadow(0, 6, 22, 8, 0.24);
  ctx.translate(0, -8); ctx.rotate(w.a);
  const run = w.home.run > 0;
  ctx.fillStyle = '#5f3d24'; legs(-15, 8, 7.5, st * 1.3, 7, 2.8);
  ctx.strokeStyle = '#5f3d24'; ctx.lineWidth = 1.4;
  ctx.fillStyle = coat; oval(-3, 0, 18, 8.5);
  ctx.fillStyle = '#8f5b33'; blob(-3, 0, 13, 2.6);
  const wag = run ? Math.sin(now * 16) * 2.5 : 0;
  ctx.fillStyle = '#fff'; if (run) oval(-24, wag, 8, 5.2, wag * 0.05); else oval(-21, 0, 4.5, 3);
  const hx = 23 - g * 4;
  ctx.fillStyle = coat; ctx.beginPath(); ctx.moveTo(10, -5.5); ctx.lineTo(hx, -3.2); ctx.lineTo(hx, 3.2); ctx.lineTo(10, 5.5); ctx.fill(); // the neck
  for (const s of [-1, 1]) { ctx.fillStyle = '#8f5b33'; blob(hx - 3, s * 7, 5.2, 2.5, -s * 0.9); }
  if (!w.i) for (const s of [-1, 1]) for (const [c, lw] of [['#5f4a30', 3.6], ['#e9d8b4', 2]]) {
    ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.beginPath();
    ctx.moveTo(hx, s * 2.5); ctx.quadraticCurveTo(hx - 9, s * 12, hx + 5, s * 17); // the beam, sweeping back then forward
    ctx.moveTo(hx - 3.5, s * 9); ctx.lineTo(hx + 4, s * 9); ctx.moveTo(hx - 2, s * 13.2); ctx.lineTo(hx - 7, s * 18); ctx.stroke();
  }
  ctx.strokeStyle = '#5f3d24'; ctx.lineWidth = 1.3; ctx.fillStyle = coat; oval(hx + 4, 0, 8.5, 4.6);
  ctx.fillStyle = '#fbeedb'; blob(hx + 9, 0, 3, 3);
  ctx.fillStyle = '#17100b'; blob(hx + 12, 0, 1.6, 1.8); blob(hx + 3, -3.6, 1.4, 1.2); blob(hx + 3, 3.6, 1.4, 1.2);
}
// a zebra: a plain cream coat with a few short tapering stripes in from each flank (never bands right across: the owner saw a
// prison outfit), a dark mane, a plain face with a dark muzzle
function drawZebra(w, st, g, coat) {
  shadow(0, 7, 26, 10, 0.25);
  ctx.translate(0, -8); ctx.rotate(w.a);
  const D = '#3b3436', hx = 25 - g * 4, tw = Math.sin(w.walk * 0.5 + now) * 3;
  ctx.fillStyle = D; legs(-16, 8, 9, st * 1.2, 6, 3.4);
  ctx.strokeStyle = D; ctx.lineWidth = 2; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-22, 0); ctx.lineTo(-29, tw); ctx.stroke(); blob(-31, tw, 3.6, 2.2);
  ctx.lineWidth = 1.5; ctx.fillStyle = coat;
  ctx.beginPath(); ctx.moveTo(10, -7.5); ctx.lineTo(hx, -4.4); ctx.lineTo(hx, 4.4); ctx.lineTo(10, 7.5); ctx.fill(); ctx.stroke(); // the neck
  oval(-3, 0, 20, 11.5);
  ctx.fillStyle = D;
  for (const s of [-1, 1]) for (const [x, l] of [[-14, 5], [-5, 6.5], [4, 6]]) { // the stripes: broad at the flank, to a point
    const y = s * 11.5 * Math.sqrt(1 - ((x + 3) / 20) ** 2);
    ctx.beginPath(); ctx.moveTo(x - 2.2, y); ctx.quadraticCurveTo(x - 1, y - s * l * 0.5, x - 3, y - s * l); ctx.quadraticCurveTo(x + 2, y - s * l * 0.5, x + 2.2, y); ctx.fill();
  }
  ctx.beginPath(); ctx.roundRect(6, -1.8, hx - 5, 3.6, 1.8); ctx.fill(); // the mane
  for (const s of [-1, 1]) { ctx.fillStyle = coat; ctx.lineWidth = 1.3; oval(hx, s * 6, 3.8, 2, -s * 0.8); }
  ctx.lineWidth = 1.5; ctx.fillStyle = coat; oval(hx + 5, 0, 9.5, 5.4);
  ctx.fillStyle = D; blob(hx + 11.5, 0, 3.6, 4); blob(hx + 4.5, -3.7, 1.4, 1.2); blob(hx + 4.5, 3.7, 1.4, 1.2);
}

// ---------- hunters ----------
// The hardest foes: humans with muskets, 2 per camp, far from home. They sit around their fire and
// scan with a vision cone (drawn on the ground, so you can sneak around it). Spot a beaver and the
// whole camp aims (a red danger lane narrows onto the target) and each hunter fires once every AIM_T (2s) for as long
// as it can see its target: the lane locks LOCK_T before each shot (step out of it to dodge). Lose them and they walk
// to where they last saw you, look about, and go back to camp.
// Kept simple on purpose (the owner's rule: one shot each every 2 seconds). There used to be a 2.6s reload with a
// chase, a faster aim within 120px and a musket-butt club up close; all three are gone, so don't bring them back.
// Levels of hunter (2026-12-17, the owner's balance pass), the shared rule: each KIND_X (1.5x) the last in health and
// in the musket's shot; a camp has one level for good (kindRoll at its place, as an eagle's territory). The looks are
// mine: an olive coat and blaze-orange vest, a gray coat and red vest, a white winter coat and black vest.
const HUNTER_KINDS = [
  { nm: 'Hunter',     coat: '#4b5a32', vest: '#e07a1f', hat: '#3a2a1a', crown: '#e07a1f' },
  { nm: 'Trapper',    coat: '#5d616b', vest: '#c0392b', hat: '#2b2b30', crown: '#c0392b' },
  { nm: 'Marksman',   coat: '#e6eaf0', vest: '#1f1f24', hat: '#cfd5de', crown: '#1f1f24' },
].map((h, k) => ({ ...h, hp: kindX(k), dmg: kindX(k) }));
const HUNTER_HP = 1400, MUSKET_DMG = 90, /* the owner's, 2026-12-28 (1,250 / 80 before) */ /* the owner's, 2026-12-21: one a camp, 1,250 / 80 (two a camp, 800 / 70 before) */ /* the owner's, raised from 40 when health was doubled */ HUNTER_SIGHT = SENSE.predator.see, /* 340 before the tiers */ HUNTER_FOV = 0.55; // HP was 420 until the owner's 400
// Aiming: a shot every AIM_T seconds; the last LOCK_T of each the aim is frozen, so that's your window to dodge.
const AIM_T = 2, LOCK_T = 0.5;
const MUSKET_W = 16, LANE_W = 22; // hit half-width around the shot line; the drawn danger lane is a bit wider, to be fair
const HUNTER_LEASH = SENSE.predator.leash, /* 800 before the tiers */ HUNTER_MIN_D = Math.max(PEACE_HUNTER, threatR(THREAT.HUNTER) / CELL + 9); // cells: where threat reaches HUNTER, plus a hunter's sight
const camps = [];   // { key, cx, cy, x, y, hunters: [] }
const hunters = [];
const shots = [];   // musket tracers
// A camp is its home area's place (see enemy density): one to an area, from HUNTER_MIN_D cells out. Raze it and the
// area rests (homeRest), then there is a camp at another place in it. (It used to be razed for good,
// with a new camp founded near wherever the player then stood: camps followed the player and piled up round them.)
const campMemo = new Map(); // 'kx,ky' -> { g, c, old }: the camp for the home's present place, and its earlier places
const campOk = (cx, cy) => Math.hypot(cx, cy) >= HUNTER_MIN_D && riverD(cx, cy) >= 5 && campFits(cx, cy) && !lakeIn(cx, cy, 3);
const CAMP_KEEP = 3; // how many earlier places stay cleared of trees (old campsites)
function campHome(kx, ky) {
  const key = kx + ',' + ky, g = homeGen('hunter', key);
  let m = campMemo.get(key);
  if (!m || m.g !== g) {
    if (campMemo.size > 4000) campMemo.clear();
    m = { g, c: homeSite('hunter', kx, ky), old: (homes.hunter.get(key) || {}).old || [] };
    campMemo.set(key, m);
  }
  return m;
}
const huntCamp = (kx, ky) => campHome(kx, ky).c;
// a camp needs its 5×5 cells free of cliff (and, with dry, of water)
function campFits(cx, cy, dry) {
  for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) if (rawTerrain(cx + ox, cy + oy) === T_CLIFF || (dry && isWater(cx + ox, cy + oy))) return false;
  return true;
}
// no trees on a camp's 5×5 clearing, nor on the last few places the camp stood (old campsites stay open ground).
// A place is at least a tenth of the home area in from its edge, so a clearing never crosses into the next one.
function campClearing(cx, cy) {
  if (huntCells && huntCells.has(cx * 100003 + cy)) return true; // a raven's tree or a treasure: open ground too
  const B = homeSize('hunter'), m = campHome(Math.floor(cx / B), Math.floor(cy / B));
  const near = c => !!c && Math.abs(cx - c.cx) <= 2 && Math.abs(cy - c.cy) <= 2;
  return near(m.c) || m.old.some(near);
}
// the last hunter is down: the camp burns, its home area rests, and then hunters camp somewhere else in it
function razeCamp(c) {
  camps.splice(camps.indexOf(c), 1);
  if (c.cage) openCage(c.cage); else homeCleared('hunter', c.key); // (a cage's camp never comes back)
  for (let i = 0; i < 40; i++) { const a = Math.random() * 7, v = 40 + Math.random() * 160; parts.push({ x: c.x + (Math.random() - .5) * 40, y: c.y - 20, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 100, life: 0.8 + Math.random() * 0.6, t: 0, c: i % 3 ? '#ff8a3d' : '#ffd23f', s: 3 + Math.random() * 5 }); }
  floatText(c.x, c.y - 80, '🔥 CAMP DESTROYED!', '#ffb347', 24);
  shake = Math.max(shake, 8);
  save();
}
const angDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const sightOf = () => HUNTER_SIGHT * (isNight() ? 0.7 : 1) * shadeX();
const shooting = h => h.st === 'aim'; // it has a beaver in its sights
function newHunter(c, i) {
  const k = c.k || 0, hp = Math.round(HUNTER_HP * lvMul(k));
  const ang = i * Math.PI + hash(c.cx, c.cy, 83) * 3, seat = [c.x + Math.cos(ang) * 46, c.y + Math.sin(ang) * 30];
  return { camp: c, x: seat[0], y: seat[1], a: ang, base: ang, ph: Math.random() * 7, st: 'watch', t: 0, target: null,
    k, hp, mhp: hp, hurt: 0, post: seat, postT: 4 + Math.random() * 8, walk: 0, moving: false, lx: 0, ly: 0, locked: false, aimX: 0, aimY: 0 };
}
// can hunter h see t? (inside the cone, in range, no cliff in between; anything right next to them is heard)
function hunterSees(h, t, wide) {
  const d = Math.hypot(t.x - h.x, t.y - h.y), range = sightOf() * (wide ? 1.3 : hushX());
  if (d > range) return false;
  if (d > 55 && !wide && Math.abs(angDiff(Math.atan2(t.y - h.y, t.x - h.x), h.a)) > HUNTER_FOV) return false;
  return clearLine(h.x, h.y, t.x, t.y, 2);
}
function alertCamp(h, t) {
  for (const m of h.camp.hunters) {
    if (shooting(m) || feared(m)) continue;
    m.heard = false; m.st = 'aim'; m.t = m === h ? 0 : -0.5; m.target = t; m.locked = false; m.lx = t.x; m.ly = t.y;
    floatText(m.x, m.y - 50, '❗', '#ff5a4a', 22);
  }
}
function fireMusket(h) {
  const ang = Math.atan2(h.aimY - h.y, h.aimX - h.x) + (Math.random() - .5) * 0.04;
  h.a = ang;
  const ca = Math.cos(ang), sa = Math.sin(ang), mx = h.x + ca * 50, my = h.y - 8 + sa * 50;
  let hit = null, along = sightOf() * 1.4; // the first beaver on the line of the shot, out to its range
  for (const t of lured(h) ? [duck, ...beaverTargets()] : beaverTargets()) {
    const dx = t.x - mx, dy = t.y - my, al = dx * ca + dy * sa;
    if (al < 0 || al > along) continue;
    const perp = Math.abs(-dx * sa + dy * ca);
    if (perp < MUSKET_W && clearLine(mx, my, t.x, t.y, 1)) { hit = t; along = al; }
  }
  shots.push({ x1: mx, y1: my, x2: mx + ca * along, y2: my + sa * along, t0: now });
  for (let i = 0; i < 8; i++) parts.push({ x: mx, y: my - 6, vx: ca * 60 + (Math.random() - .5) * 50, vy: sa * 60 - 30 - Math.random() * 30, life: 0.8, t: 0, c: i % 2 ? '#ddd' : '#aaa', s: 4 + Math.random() * 4 });
  floatText(mx, my - 30, 'BANG!', '#fff3b0', 15);
  if (Math.hypot(h.x - player.x, h.y - player.y) < 700) shake = Math.max(shake, 4);
  if (hit) hurtBeaver(hit, MUSKET_DMG * lvMul(h.k || 0));
}
function hitHunter(h, amt, from) {
  h.hp -= amt; h.hurt = 0.18;
  for (let i = 0; i < 3; i++) chip(h.x, h.y - 10, '#c0392b');
  if (!shooting(h)) alertCamp(h, from);
  else if (!h.locked) h.target = from; // turn on whoever is hitting them (but a locked shot goes where the lane showed)
  if (h.hp > 0) return;
  hunters.splice(hunters.indexOf(h), 1); tally();
  h.camp.hunters.splice(h.camp.hunters.indexOf(h), 1);
  if (!h.camp.hunters.length) razeCamp(h.camp);
  for (let i = 0; i < 16; i++) chip(h.x + (Math.random() - .5) * 30, h.y - Math.random() * 20, i % 2 ? '#4b5a32' : '#e07a1f');
  shake = Math.max(shake, 6);
}
let campScanT = 0;
const HUNTERS_PER_CAMP = 1; // the owner's, 2026-12-21 (2 before)
function updateHunters(dt0) {
  campScanT -= dt0;
  if (campScanT <= 0) {
    campScanT = 1;
    homesNear('hunter', 2800, (kx, ky) => {
      const t = huntCamp(kx, ky);
      if (!t || camps.some(c => c.key === t.key) || !homeReady('hunter', t, 2800)) return;
      if (damWithin(t.x, t.y, 350) || nearCamp(t) || RESCUES.some(q => Math.hypot(q.x - t.x, q.y - t.y) < 700)) return; // dams keep hunters away, a cage has its own, and none sits at a waterhole
      const c = { ...t, hunters: [], k: kindRoll(foeThreat(t.cx, t.cy), hash(t.cx, t.cy, 127)) };
      camps.push(c);
      for (let i = 0; i < HUNTERS_PER_CAMP; i++) { const h = newHunter(c, i); c.hunters.push(h); hunters.push(h); }
    });
    for (let i = camps.length - 1; i >= 0; i--) {
      const c = camps[i];
      if (Math.hypot(c.x - player.x, c.y - player.y) > 3200) { for (const h of c.hunters) hunters.splice(hunters.indexOf(h), 1); camps.splice(i, 1); }
    }
  }
  for (let i = shots.length - 1; i >= 0; i--) if (now - shots[i].t0 > 0.25) shots.splice(i, 1);
  const targets = beaverTargets();
  const spot = h => nearestTarget(targets, h.x, h.y, 1e9, t => hunterSees(h, t));
  const turnTo = (h, ang, rate, dt) => { const d = angDiff(ang, h.a); h.a += Math.max(-rate * dt, Math.min(rate * dt, d)); };
  for (const h of hunters) {
    const dt = dt0 * frostX(h); // (the frost orb slows all it does)
    h.hurt = Math.max(0, h.hurt - dt); h.t += dt;
    if (feared(h)) { h.target = null; h.locked = false; h.st = 'return'; h.t = 0; const [fx, fy] = fleeFrom(h); kitWalk(h, fx, fy, MED_SP, dt); pushOutOfZones(h, 10); continue; }
    if (lured(h) && !h.locked && h.target !== duck) { if (h.st !== 'aim') { h.st = 'aim'; h.t = 0; } h.target = duck; h.lx = duck.x; h.ly = duck.y; }
    const T = h.target;
    if (T && !targets.includes(T) && !(T === duck && lured(h)) && shooting(h)) { h.target = null; h.st = 'search'; h.t = 0; }
    if (Math.hypot(h.x - h.camp.x, h.y - h.camp.y) > HUNTER_LEASH * shadeX() && h.st !== 'return') { h.st = 'return'; h.target = null; }
    if (h.st === 'watch') {
      if (Math.hypot(h.post[0] - h.x, h.post[1] - h.y) > 8) { kitWalk(h, h.post[0], h.post[1], SLOW_SP * 0.5, dt); }
      else { h.moving = false; h.a = h.base + Math.sin(now * 0.7 + h.ph) * 1.1; }
      h.postT -= dt;
      if (h.postT <= 0) { // stroll somewhere near camp, or back to the fire
        h.postT = 8 + Math.random() * 7;
        const ra = Math.random() * 7, rr = Math.random() < 0.5 ? 50 : 90 + Math.random() * 120;
        h.post = [h.camp.x + Math.cos(ra) * rr, h.camp.y + Math.sin(ra) * rr * 0.8];
        if (h.camp.cage) { const q = cageAt(h.camp.cage); if (Math.hypot(h.post[0] - q.x, h.post[1] - q.y) < 80) h.post = [h.camp.x - 60, h.camp.y + 40]; } // (not into the cage)
        h.base = Math.atan2(h.post[1] - h.camp.y, h.post[0] - h.camp.x);
      }
      const t = spot(h); if (t) alertCamp(h, t);
    } else if (h.st === 'aim') {
      h.moving = false;
      if (h.t < 0) { turnTo(h, Math.atan2(T.y - h.y, T.x - h.x), 6, dt); continue; } // a campmate still getting up
      if (!h.locked) turnTo(h, Math.atan2(T.y - h.y, T.x - h.x), 5, dt);
      if (hunterSees(h, T, true)) { h.lx = T.x; h.ly = T.y; }
      else if (!h.locked) { h.st = 'search'; h.t = 0; continue; }
      if (!h.locked && h.t >= AIM_T - LOCK_T) { h.locked = true; h.aimX = T.x; h.aimY = T.y; }
      if (h.t >= AIM_T) { fireMusket(h); h.t = 0; h.locked = false; } // and straight on to the next shot, while it can still see them
    } else if (h.st === 'search') {
      const d = Math.hypot(h.lx - h.x, h.ly - h.y);
      if (d > 20) { kitWalk(h, h.lx, h.ly, SLOW_SP, dt, 18); h.t = 0; }
      else { h.moving = false; h.a += Math.sin(now * 2 + h.ph) * dt * 2.2; if (h.t > 5) { h.st = 'return'; } }
      const t = spot(h); if (t) alertCamp(h, t);
    } else if (h.st === 'return') {
      kitWalk(h, h.post[0], h.post[1], SLOW_SP * 0.6, dt, 8);
      if (!h.moving) { h.st = 'watch'; h.t = 0; }
      const t = Math.hypot(h.x - h.camp.x, h.y - h.camp.y) < HUNTER_LEASH * 0.8 * shadeX() ? spot(h) : null; if (t) alertCamp(h, t);
    }
    pushOutOfZones(h, 10);
  }
}

const ESCORT_BACK = 60 * KIT_SZ, ESCORT_GAP = 32; // fighters with nothing to fight: first rank this far behind you, ranks and files this far apart
// How far past the edge of the screen a warrior will follow a foe (the owner's number). Archers stand and shoot,
// so they have no such limit.
const CHASE_OFF = 150;
// ---------- who fights what ----------
// NATURAL ONLY RETALIATES (the owner's, 2026-12-28; until 2026-12-30 it was every stance's rule): a fighter leaves an enemy alone until that enemy has
// noticed the family and is after somebody (you included), so you can walk round a moose. It goes in the moment the
// enemy picks its prey, not when the first bite lands; once the enemy gives up, so do the fighters. Night wolves and
// zombies come for the family, so they always count. One that has just killed its prey and sees nobody else is still in
// the fight for GRUDGE seconds, and one the whistle sent running counts only if it was after somebody when it blew.
const GRUDGE = 5;
function engaged(f) {
  if (wolves.includes(f) ? !f.guard : zombies.includes(f) || beasts.includes(f)) return true;
  if (hunters.includes(f) ? shooting(f) || f.st === 'search' && !f.heard : /* (not one only looking into a hunted animal's cry) */ eagles.includes(f) ? f.st !== 'circle' : f.target) { f.prey = f.target; f.preyT = now; return true; }
  if (feared(f)) return !!f.fearOn;
  const p = f.prey;
  return !!p && p !== player && !p.duck && !buddies.includes(p) && now - f.preyT < GRUDGE;
}
// DEFENSIVE GOES FOR THEM FIRST (the owner's, 2026-12-30): any enemy within GO_R px of you, whether it has noticed anybody
// or not, and until it is GO_LEAVE away. "Take care that this range doesn't jump ahead of the stalkers' ambush" (the
// owner's): GO_R stays well inside AMB_REACH, and from the double tap until the blades land nobody else goes for that
// enemy or its pack (holdOff). The numbers are mine. The scouts' marks and Natural go by engaged alone.
const GO_R = 336, GO_LEAVE = 430; // 18 and 23 m
let holdOff = new Set();
function goFor(f) {
  if (state.stance !== 'defensive' || holdOff.has(f)) return f.going = false;
  return f.going = Math.hypot(f.x - player.x, f.y - player.y) - bigOf(f) < (f.going ? GO_LEAVE : GO_R);
}
const fairGame = f => engaged(f) || goFor(f);
// Every enemy a fighter b could go for, shown to see(foe, kind, how far). Only fair game.
function foeScan(b, see) {
  const war = isWar(b), dist = f => Math.hypot(f.x - b.x, f.y - b.y);
  // a warrior doesn't chase past CHASE_OFF px beyond the edge of the screen: it lets that foe go and comes back
  const cw = VW() / 2 + CHASE_OFF, ch = VH() / 2 + CHASE_OFF, far = f => war && (Math.abs(f.x - player.x) > cw || Math.abs(f.y - player.y) > ch);
  //  - wolves, snakes, zombies and storm foes (a gator only once it surfaces) within 520px, if within 300px of b or 600px of you
  //  - hunters within 460px, once they're after someone
  //  - eagles within 380px that have left their circle. A spear can't reach an eagle up high, so a warrior leaves it
  //     alone until it swoops; archers shoot it at any height.
  // AN ARCHER SPOTS FROM RANGE (the owner: they ran at things instead of shooting from where they stood). It shoots
  // anything inside its range, and only walks toward a foe that is already on somebody (within ARCHER_HELP px of
  // its prey, to back that fight up) or is shooting (a hunter). A foe still on its way it waits for, in its rank,
  // and one minding its own business out of range (a coiled snake, a hunter on watch, a guard wolf) it leaves alone,
  // unless Defensive sends it (goFor): then it walks into range.
  const arch = isArch(b);
  const idleFar = (f, d) => arch && d > BOW_RANGE + 12 && !(f.going && !engaged(f)) && !(hunters.includes(f) ? shooting(f) : f.throwing || f.target && Math.hypot(f.target.x - f.x, f.target.y - f.y) < ARCHER_HELP); // (a rodent throwing at someone is in a fight)
  const ground = (f, kind) => { if (!fairGame(f) || far(f) || idleFar(f, dist(f))) return; const d = dist(f); if (d < 520 && (d < 300 || Math.hypot(f.x - player.x, f.y - player.y) < 600)) see(f, kind, d); };
  for (const w of wolves) if (!w.leaving) ground(w, 'wolf');
  for (const n of snakes) ground(n, 'snake');
  for (const n of wilds) ground(n, 'wild');
  for (const n of herd) ground(n, 'herd'); // (only Defensive: see fairGame)
  for (const z of zombies) if (z.rise >= 1) ground(z, 'zombie');
  for (const e of beasts) if (!e.leaving && !lurking(e)) ground(e, 'beast');
  for (const h of hunters) { if (!fairGame(h) || far(h)) continue; const d = dist(h); if (d < 460 && !idleFar(h, d)) see(h, 'hunter', d); }
  for (const e of eagles) { if (!fairGame(e) || (war && e.alt >= 0.5) || far(e)) continue; const d = dist(e); if (d < 380) see(e, 'eagle', d); }
}
// ONE PASS HANDS OUT EVERY FIGHTER'S ENEMY, once a frame. It used to be each fighter on its own going for the
// nearest, with a separate "take the aggro" rule in Defensive only, so twelve warriors could all pick one wolf while
// another ate a logger. THE OWNER'S RULE: WARRIORS ARE THE ONLY ONES WHO GO TO PULL AGGRO, from every other beaver
// and from you; ARCHERS AIM TO KILL, the nearest; they still pull an enemy off a worker or you by hitting it (hitFoe's rank rule),
// but never leave a target to go and pull one. For a warrior an enemy is COVERED
// when it is already on a warrior or another warrior has been sent at it this frame; uncovered ones (on an archer, a
// worker, a demolition beaver, a free kit, you, or on nobody yet) come first, one warrior to each, then the covered.
// Within each the nearest comes first, with FOE_STICK px of favour for last frame's, so nobody flips between two at
// the same distance. The best pair in the whole family is settled first, then the next, and so on. A warrior
// standing in reach of its enemy keeps it (it is fighting). Only RING_FIT warriors are sent at one enemy; one left
// over when every ring it could join is full waits a row back from the nearest (b.reserve) and gets the next free
// place. Wasps only for a fighter with nothing bigger. Retreat: nobody.
const FOE_STICK = 60;
function assignFighters() {
  holdOff = new Set(ambs.filter(g => !g.done && foeAlive(g.f)).flatMap(g => packOf(g.f)));
  const F = [];
  for (const b of buddies) if (isFighter(b)) {
    b.lastFoe = b.foe; b.foe = null; b.foeKind = null; b.reserve = false;
    if (!noFight() && !b.down && !napDam) { if (b.job === 'raccoon') mercFoe(b); else F.push(b); } // (the raccoon picks its own)
  }
  if (!F.length) return;
  const claims = new Map(); // foe → { r: the highest aggro rank sent at it, war: warriors sent }
  const claim = (b, f) => { const c = claims.get(f) || { r: -1, war: 0 }; c.r = Math.max(c.r, aggroRank(b)); if (isWar(b)) c.war++; claims.set(f, c); };
  const room = (b, f) => !isWar(b) || ((claims.get(f) || {}).war || 0) < RING_FIT(ageGap(WAR_GAP, b, b), bigOf(f));
  let left = [];
  for (const b of F) {
    let opts = [];
    foeScan(b, (f, kind, d) => opts.push({ f, kind, d }));
    if (opts.some(o => o.kind !== 'herd')) opts = opts.filter(o => o.kind !== 'herd'); // enemies before the hunt
    b.opts = opts;
    const keep = isWar(b) && b.inReach && opts.find(o => o.f === b.lastFoe);
    if (keep) { b.foe = keep.f; b.foeKind = keep.kind; claim(b, keep.f); }
    else if (opts.length) left.push(b);
  }
  while (left.length) {
    let bb = null, bo = null, bs = Infinity;
    for (const b of left) {
      const r = aggroRank(b);
      for (const o of b.opts) {
        if (!room(b, o.f)) continue;
        const c = claims.get(o.f), covered = r < 2 || aggroRank(o.f.target) >= r || (c && c.r >= r); // (a badger goes for what is on a warrior too) // (archers: all alike, the nearest)
        const sc = (covered ? 1e4 : 0) + o.d - (o.f === b.lastFoe ? FOE_STICK : 0);
        if (sc < bs) { bs = sc; bb = b; bo = o; }
      }
    }
    if (!bb) break;
    bb.foe = bo.f; bb.foeKind = bo.kind; claim(bb, bo.f);
    left.splice(left.indexOf(bb), 1);
  }
  for (const b of left) { // every ring it could join is full: wait by the nearest
    let o = b.opts[0];
    for (const p of b.opts) if (p.d < o.d) o = p;
    b.foe = o.f; b.foeKind = o.kind; b.reserve = true;
  }
  for (const b of F) { // wasps, for a fighter with nothing bigger. An archer skips one that already has a shot on its way
    if (b.foe) continue;
    const war = isWar(b), cw = VW() / 2 + CHASE_OFF, ch = VH() / 2 + CHASE_OFF;
    let best = 240;
    for (const w of wasps) {
      if ((!war && arrows.some(a => a.foe === w)) || (war && (Math.abs(w.x - player.x) > cw || Math.abs(w.y - player.y) > ch))) continue;
      const d = Math.hypot(w.x - b.x, w.y - b.y);
      if (d < best) { best = d; b.foe = w; b.foeKind = 'wasp'; }
    }
  }
}
// what assignFighters handed b this frame (kept for the debug hook and older tests)
const pickFoe = b => [b.foe, b.foeKind];
// A fighter's place when there's nothing to fight: ranks stacked straight behind you (opposite the workers' fan),
// a few abreast. Warriors take the front ranks, archers the ranks behind them and demolition beavers the last; within
// each, kits stand in front, then teens, then adults, and the ranks open up to fit the biggest beaver in them.
const rankAge = b => b.job === 'badger' ? -1 : b.age || 0; // badgers stand with the warriors, first among them (the owner's: with them)
// THE HEALERS' PLACES (the owner's, 2026-12-28). Natural and Retreat: a straight rank of their own, up to HEAL_WIDE
// abreast (more start another behind it), in front of the archers' and warriors' ranks and behind the demolition
// beavers' fan. Defensive: the innermost fan (defSpot).
const HEAL_WIDE = 8;
function healRank() { // the healers standing in it, and the gap between them (by the biggest)
  const list = buddies.filter(b => b.job === 'healer' && !b.down);
  let big = 0; for (const b of list) big = Math.max(big, b.age || 0);
  return { list, gap: ESCORT_GAP * AGE_SC[big] };
}
const healDepth = () => { const { list, gap } = healRank(); return Math.ceil(list.length / HEAL_WIDE) * gap; }; // how deep its ranks are
// the i-th of m beavers in those rings: each ring filled from its middle outward, alternating sides, everyone facing out
function fanPlace(rs, m, i, ha) {
  for (const [r, cap] of rs) {
    const c = Math.min(cap, m);
    if (i < c) { const da = (i % 2 ? 1 : -1) * (c % 2 ? Math.ceil(i / 2) : Math.floor(i / 2) + 0.5) * Math.min(2 * FAN_HALF / c, 0.8); return [player.x + Math.cos(ha + da) * r, player.y + Math.sin(ha + da) * r, ha + da]; }
    i -= c; m -= c;
  }
  return [player.x + Math.cos(ha) * FAN_R0, player.y + Math.sin(ha) * FAN_R0, ha];
}
// THE DEFENSIVE FAN (the owner's, 2026-12-30, tuned in defensive-preview.html): healers nearest you, then archers, then
// warriors, then stalkers, each kind in full rings of the work fan's reach (FAN_HALF to each side). The more beavers in
// front, the closer they stand: the wide spacing (DEF_WIDE, about what it was before) up to `from` of them, closing
// evenly to DEF_TIGHT at `full`. All px, for kits: side = the least room between neighbours before a kind opens another
// ring, ring = between two rings of one kind, group = from one kind to the next, stalk = the stalkers from the warriors,
// first = the first ring from you. Teens and adults get DEF_GROW of their extra size as extra room, but no more than the wide spacing.
const DEF_TIGHT = { side: 20, ring: 23, group: 38, stalk: 50, first: 55, from: 6, full: 18 }, DEF_WIDE = { side: 36.8, ring: 36.8, group: 39.2, stalk: 39.2, first: 62.4 }, DEF_GROW = 0.5;
// gs: the kinds from the inside out as [how many, the oldest's age, is it the stalkers]; all: how many are in front.
// Each kind's rings as [radius, how many stand in it]; two rings of one kind fill evenly
function defRings(gs, all) {
  const t = Math.max(0, Math.min(1, (all - DEF_TIGHT.from) / (DEF_TIGHT.full - DEF_TIGHT.from)));
  const px = (k, z, loose = DEF_WIDE[k]) => loose + (Math.max(DEF_TIGHT[k], Math.min(DEF_WIDE[k], DEF_TIGHT[k] * z)) - loose) * t;
  let r = 0, was = 0;
  return gs.map(([m, big, stalk]) => {
    if (!m) return [];
    const z = 1 + (AGE_SC[big] / AGE_SC[0] - 1) * DEF_GROW, rs = [];
    let room = 0;
    while (room < m) {
      r += rs.length ? px('ring', z) : !was ? px('first', 1 + (z - 1) * 0.25) : stalk ? px('stalk', (was + z) / 2, STALK_GAP) : px('group', (was + z) / 2);
      const cap = Math.max(2, Math.floor(2 * FAN_HALF * r / px('side', z)));
      rs.push([r, cap]); room += cap;
    }
    was = z;
    let left = m;
    return rs.map(([rr, cap]) => { const c = Math.round(left * cap / room); room -= cap; left -= c; return [rr, c]; });
  });
}
let defAt = new Map(), defT = -1; // each beaver's place in it this frame: [its kind's rings, how many of its kind, which one it is]
function defSpot(b) {
  if (defT !== now || !defAt.has(b)) { // (one back from a fight this frame has no place yet: they are given out afresh)
    defT = now; defAt = new Map();
    const kinds = [[], [], [], []], ages = [0, 0, 0, 0]; let all = 0;
    for (const o of buddies) {
      const k = o.down || isMerc(o) ? -1 : o.job === 'healer' ? 0 : o.job === 'archer' ? 1 : isWar(o) ? 2 : o.job === 'stalker' ? 3 : -1;
      if (k < 0) continue;
      all++; // (fighters away fighting count, or the fan would open up in the middle of a fight)
      if ((k === 1 || k === 2) && !o.following && o !== b) continue;
      kinds[k].push(o); ages[k] = Math.max(ages[k], rankAge(o) < 0 ? 2 : rankAge(o)); // (a badger is as broad as an adult)
    }
    const rings = defRings(kinds.map((l, k) => [l.length, ages[k], k === 3]), all);
    kinds.forEach((l, k) => l.sort((x, y) => rankAge(x) - rankAge(y)).forEach((o, i) => defAt.set(o, [rings[k], l.length, i])));
  }
  const [rs, m, i] = defAt.get(b) || [[], 0, 0];
  return fanPlace(rs, m, i, heading());
}
function healSpot(b) {
  const { list, gap } = healRank(), i = Math.max(0, list.indexOf(b)), ha = heading();
  if (state.stance === 'defensive') return defSpot(b);
  const row = Math.floor(i / HEAL_WIDE), side = (i % HEAL_WIDE - (Math.min(HEAL_WIDE, list.length - row * HEAL_WIDE) - 1) / 2) * gap;
  const back = (herdBack ? herdBack + gap : ESCORT_BACK) + row * gap, c = Math.cos(ha), n = Math.sin(ha);
  return [player.x - c * back - n * side, player.y - n * back + c * side, ha];
}
function escortSpot(b) {
  if (isMerc(b)) return mercSpot(b); // beside you
  if (b.job === 'healer') return healSpot(b); // a rank of their own
  if (b.job === 'stalker') return stalkSpot(b); // out in front
  // one pass over the family, no lists: how many stand in each kind's ranks, the biggest of them, and b's place
  // among its own kind (k: the youngest first, and in family order within an age)
  const gi = b.job === 'demo' ? 2 : b.job === 'archer' ? 1 : 0, age = rankAge(b), len = [0, 0, 0];
  const hd = gi === 2 && herdDemo.get(b);
  if (hd) return hd; // herded: in line behind the workers
  const noDemo = herdDemo.size > 0; // (herded demolition beavers aren't in the ranks)
  let big = 0, k = 0, found = false;
  for (const o of buddies) {
    const g = isMerc(o) ? -1 : isWar(o) ? 0 : o.job === 'archer' ? 1 : o.job === 'demo' ? (noDemo ? -1 : 2) : -1;
    if (g < 0 || o.down || !o.following) continue;
    const a = rankAge(o);
    len[g]++; if (a < 0) big = 2; else if (a > big) big = a; // (a badger is as broad as an adult)
    if (o === b) found = true; else if (g === gi && (a < age || (a === age && !found))) k++;
  }
  if (!found) k = 0;
  if (state.stance === 'defensive') {
    if (gi !== 2) return defSpot(b);
    const ha = heading(), mid = (i, c) => (i % 2 ? 1 : -1) * (c % 2 ? Math.ceil(i / 2) : Math.floor(i / 2) + 0.5); // the i-th place of c, counted from the middle
    const tg = ESCORT_GAP * AGE_SC[big], r = (herdBack || tg) + tg;
    return [player.x - Math.cos(ha + mid(k, len[2]) * tg / r) * r, player.y - Math.sin(ha + mid(k, len[2]) * tg / r) * r, ha];
  }
  const gap = ESCORT_GAP * AGE_SC[big], wide = Math.max(3, Math.min(8, Math.ceil(Math.sqrt((len[0] + len[1] + len[2]) * 1.5))));
  const healRoom = healDepth(); // the healers' rank comes first
  const r = Math.floor(k / wide);
  let row = r; for (const i of gi === 0 ? [1] : gi === 1 ? [] : [0, 1]) row += Math.ceil(len[i] / wide); // each kind starts a new rank behind the last: archers, then warriors (the owner's order)
  const inRow = Math.min(wide, len[gi] - r * wide), col = k % wide;
  const ha = heading(), back = (herdBack ? herdBack + gap : ESCORT_BACK) + healRoom + row * gap, side = (col - (inRow - 1) / 2) * gap;
  return [player.x - Math.cos(ha) * back - Math.sin(ha) * side, player.y - Math.sin(ha) * back + Math.cos(ha) * side, ha];
}
const heading = () => fanA === null ? player.a : fanA; // the way the family faces: the work fan's heading
// Nothing to fight or blast: walk to its place in the ranks, and once there turn to face the way you face. The
// farther it has dropped behind its place, the faster it runs (up to 1.7×), so the ranks keep up with you.
// far: the 1.6× every fighter gets when it is more than 350px from you.
// How near its place a following beaver must be to stand still. A beaver at rest only sets off once its place is
// FOLLOW_START px away, but one already walking keeps on until it is right on it. (With one threshold a beaver
// caught its moving place, stood for a frame while the place moved on, and set off again: it stopped on one frame
// in every four or five while you walked, which the owner saw as a jitter, as if the herd kept bumping together.)
const FOLLOW_START = 6, FOLLOW_STOP = 0.6;
const followStop = b => b.moving ? FOLLOW_STOP : FOLLOW_START;
// walk to its place in a formation, turning smoothly (kitWalk alone snaps to face each step, and a beaver right on
// its place takes very short steps whose direction swings as the formation turns)
function followTo(b, tx, ty, sp, dt) {
  const a0 = b.a;
  kitWalk(b, tx, ty, sp, dt, followStop(b));
  if (b.moving) b.a = a0 + angTo(a0, b.a) * Math.min(1, 12 * dt);
}
// KEEPING A PLACE IN A FORMATION, SMOOTHLY (the owner saw the ends of the arcs "turn in sharp increments", 2026-12-30). On
// a turn the places at the inside end barely move or slide backward; followTo runs flat out to its place, stops dead,
// waits and snaps round. Here a beaver goes at the pace its place moves plus GLIDE_CATCH of the gap a second (easing
// into it at GLIDE_EASE, `top` x your speed at most), and faces a mix of the family's way (ha when you stand still) and
// its own. With a cliff or a shut dam in between it walks round as before.
const GLIDE_CATCH = 5, GLIDE_EASE = 20, GLIDE_FACE = 0.6;
// When you start, stop or turn, a beaver whose place does the same does it with you, at once (youStep: the change in
// your own pace this frame). Eased like the rest, everyone coasted 3px on as you stopped and slid 7px back (the owner saw it).
const youPace = { x: 0, y: 0, px: 0, py: 0, dx: 0, dy: 0 };
function youStep(dt) {
  if (dt <= 0) return;
  let vx = (player.x - youPace.px) / dt, vy = (player.y - youPace.py) / dt;
  if (Math.hypot(vx, vy) > SPEED * 6) vx = vy = 0; // (you were moved, not running)
  Object.assign(youPace, { dx: vx - youPace.x, dy: vy - youPace.y, x: vx, y: vy, px: player.x, py: player.y });
}
function glide(b, tx, ty, ha, dt, top) {
  if (dt <= 0) return;
  if (!(now - b.glT < dt * 2.5)) { b.glX = tx; b.glY = ty; b.gvx = b.gvy = b.gpx = b.gpy = b.gfx = b.gfy = 0; } // it was doing something else
  let px = (tx - b.glX) / dt, py = (ty - b.glY) / dt;
  if (Math.hypot(px, py) > SPEED * 6) px = py = 0; // it was given another place
  const ax = px - b.gpx, ay = py - b.gpy; // how its place's pace changed
  b.glT = now; b.glX = tx; b.glY = ty; b.gpx = px; b.gpy = py;
  const x0 = b.x, y0 = b.y, dx = tx - x0, dy = ty - y0, d = Math.hypot(dx, dy);
  if (!canStand(tx, ty) || isCliff(Math.floor(x0 / CELL), Math.floor(y0 / CELL)) || (shutTo(b) && (outOfDams({ x: tx, y: ty }, 8) || damDetour(b, tx, ty))) || (d > 14 && !clearLine(x0, y0, tx, ty))) {
    followTo(b, tx, ty, SPEED * top * (1 + 0.7 * Math.min(1, d / 100)) / 1.7, dt);
    b.gfx = b.gvx = (b.x - x0) / dt; b.gfy = b.gvy = (b.y - y0) / dt;
    if (!b.moving) b.a += angTo(b.a, ha) * Math.min(1, 6 * dt);
    return;
  }
  let wx = px + (dx - px * dt) * GLIDE_CATCH, wy = py + (dy - py * dt) * GLIDE_CATCH; // (px * dt: the step it is about to take)
  const w = Math.hypot(wx, wy), cap = SPEED * top * swim(x0, y0), e = 1 - Math.exp(-GLIDE_EASE * dt);
  if (w > cap) { wx *= cap / w; wy *= cap / w; }
  const yd = Math.hypot(youPace.dx, youPace.dy);
  if (yd > 1) { // the part of your change its place shares, never past the pace it wants
    const ux = youPace.dx / yd, uy = youPace.dy / yd, st = Math.min(yd, ax * ux + ay * uy, (wx - b.gvx) * ux + (wy - b.gvy) * uy);
    if (st > 0) { b.gvx += ux * st; b.gvy += uy * st; }
  }
  b.gvx += (wx - b.gvx) * e; b.gvy += (wy - b.gvy) * e;
  b.gfx += (b.gvx - b.gfx) * e; b.gfy += (b.gvy - b.gfy) * e; // it turns by its eased pace, or it would snap round as you turn
  b.x += b.gvx * dt; b.y += b.gvy * dt;
  windPush(b, dt); cliffPush(b, BODY);
  const v = Math.hypot(b.gvx, b.gvy), f = player.moving ? heading() : ha;
  b.moving = v > 6; if (b.moving) b.walk += v * dt * 0.08;
  b.a += angTo(b.a, Math.atan2(Math.sin(f) * GLIDE_FACE + b.gfy / SPEED, Math.cos(f) * GLIDE_FACE + b.gfx / SPEED)) * (1 - Math.exp(-8 * dt));
}
function holdRank(b, dt, far) {
  const [ex, ey, ha] = escortSpot(b), [tx, ty] = placeAt(ex, ey);
  glide(b, tx, ty, ha, dt, 1.7 * far);
}
// a fighter or demolition beaver that has been left far behind turns up beside you
function rejoin(b, w = 160) { [b.x, b.y] = yourSide(player.x + (Math.random() - .5) * w, player.y + (Math.random() - .5) * w); b.nav = null; } // (never across a cliff from you)
function warriorAI(b, dt) {
  if (b.foe && !foeAlive(b.foe)) b.foe = null; // (killed earlier this frame)
  const foe = b.foe, kind = b.foeKind; // (handed out by assignFighters)
  const wasp = kind === 'wasp', far = Math.hypot(b.x - player.x, b.y - player.y) > 350 ? 1.6 : 1;
  b.following = !foe;
  b.fighting = !!foe && !wasp;
  if (b.inFoe !== foe) { b.inFoe = foe; b.inReach = false; }
  // (warriors used to run to guard whoever a high eagle was hunting; it looked like running away from the eagle, and
  // the owner had it removed: they hold their ranks until it swoops)
  if (!foe) holdRank(b, dt, far);
  else {
    const fd = Math.hypot(foe.x - b.x, foe.y - b.y), big = bigOf(foe);
    if (wasp) kitWalk(b, foe.x, foe.y, fightSp(b), dt, 30);
    else {
      // a place in its ring (assignFighters sends no more than fit): walk in, then stand until the foe is out of
      // reach. A reserve waits a row back until a place frees up.
      if (fd <= MELEE_STOP + big + 1 && !b.reserve) b.inReach = true; else if (fd > MELEE + big - 2) b.inReach = false;
      const spot = b.reserve || b.inReach ? null : ringSpot(b, foe);
      if (b.reserve || spot === false) kitWalk(b, foe.x, foe.y, fightSp(b), dt, MELEE_STOP + big + ageGap(WAR_GAP, b, b) + RING_WAIT);
      else if (spot) kitWalk(b, spot[0], spot[1], fightSp(b), dt, 2);
      else if (!b.inReach) kitWalk(b, foe.x, foe.y, fightSp(b), dt, MELEE_STOP + big); else b.moving = false;
    }
    if (!b.moving || Math.hypot(foe.x - b.x, foe.y - b.y) < 60 * FIGHT_SZ + bigOf(foe)) b.a = Math.atan2(foe.y - b.y, foe.x - b.x);
    if (!wasp) kitApart(b, dt, WAR_GAP, o => isWar(o) && o.foe, true); // fighting warriors never stand inside each other
    if (b.jabCd <= 0 && Math.hypot(foe.x - b.x, foe.y - b.y) < (wasp ? 32 : MELEE + bigOf(foe)) && (kind !== 'eagle' || foe.alt < 0.5) // eagles: only when they swoop low
        && (wasp || isMerc(b) || !(foe.guardT > now))) { // no gang-jabbing: one jab per FOE_GUARD per foe
      b.jabCd = isMerc(b) ? mercCd(b.job) : JAB_CD / ageSpd(b); b.jab = 1;
      if (wasp) splat(foe);
      else if (isMerc(b)) mercHit(b, foe);
      else { foe.guardT = now + FOE_GUARD / hornX(b); bloodSpray(foe, b); hitFoe(foe, (b.job === 'badger' ? BADGER_DMG : jabDmg() * ageX(b)), b); }
    }
  }
  if (Math.hypot(b.x - player.x, b.y - player.y) > 800) rejoin(b);
}
// ---------- archers ----------
// An archer walks in until the foe is in range and in a clear line, then stands and shoots. It gives ground only
// when something lands a hit on it: hurtBeaver sets b.backT, and for ARCHER_BACK seconds it runs toward the player
// (never away from the family), then turns and shoots again.
const ARCHER_BACK = 0.9, ARCHER_IN = 0.95, ARCHER_HELP = 90 * FIGHT_SZ;
const arrows = []; // { x, y, tx, ty, foe, dmg, by, a, t, stone }
const foeAlive = f => zombies.includes(f) || wolves.includes(f) || snakes.includes(f) || wilds.includes(f) || herd.includes(f) || hunters.includes(f) || eagles.includes(f) || beasts.includes(f) || wasps.includes(f);
// Archers in a fight never stand on top of each other (the owner's rule: they used to end up in one heap, since
// each walks to the same foe and stops at the same range, and all fall back to the same place when hit). Each one
// is pushed away from any other fighting archer nearer than ARCHER_GAP px (for kits; wider for teens and adults),
// harder the nearer they are (apartStep, the rule every melee body shares).
const ARCHER_GAP = 30 * FIGHT_SZ;
const MELEE_FOES = [wolves, snakes, wilds, zombies], FOE_UP = o => !o.leaving && !o.dust && !(o.rise < 1);
const roomOf = b => b.job === 'walrus' ? 1.8 : b.job === 'badger' || isMerc(b) ? BADGER_ROOM : AGE_ROOM[b.age || 0];
const ageGap = (gap, b, o) => gap * (roomOf(b) + roomOf(o)) / 2; // wider for teens and adults
function kitApart(b, dt, gap, ok, foes) {
  let st = apartStep(b, buddies, o => ageGap(gap, b, o), dt, ok);
  if (foes) for (const l of MELEE_FOES) { // (warriors) and off every melee foe too
    const cr = apartStep(b, l, o => CROSS_GAP + bigOf(o), dt, FOE_UP);
    if (cr) st = st ? [st[0] + cr[0], st[1] + cr[1]] : cr;
  }
  if (!st) return;
  b.x += st[0]; b.y += st[1];
  cliffPush(b, 12);
  if (!state.ventured) holdKit(b);
}
// ---------- healers ----------
// They hold their place close behind you in every stance (Retreat too), never fight, and have BUDDY_HP. One beat for all
// of them: every MEND_CD secs each healer awake within MEND_R of you adds its share, and the total goes to each of the
// healN() worst hurt within MEND_R: you, any beaver on a job (healers too), a badger or a mercenary. Not free kits (they
// rest at a dam), and nobody while the family naps. Day and night. The beat is a
// charge (the owner's): it starts when there is somebody to heal, and is dropped when there no longer is.
const MEND_R = 336; // 18 m, the owner's (30 for a moment)
let mendT = MEND_CD;
const healTotal = (l = state.lv.bless) => buddies.reduce((n, b) => n + (b.job === 'healer' ? healHp(l) * ageLoad(b) : 0), 0); // health a beat, every healer together
function healerAI(b, dt) {
  const fromP = Math.hypot(b.x - player.x, b.y - player.y);
  b.following = true; holdRank(b, dt, fromP > 350 ? 1.6 : 1);
  if (fromP > 800) rejoin(b);
}
function updateHealers(dt) {
  if (NOSAVE) return;
  const near = o => Math.hypot(o.x - player.x, o.y - player.y) < MEND_R, topOf = o => o === player ? maxHp() : maxHpOf(o), share = o => o.hp / topOf(o);
  const all = buddies.filter(b => b.job === 'healer'), healers = napDam ? [] : all.filter(b => !b.down && !b.exiting && near(b));
  const hurt = healers.length ? [player, ...buddies].filter(o => o.job !== 'idle' && o.hp > 0 && share(o) < 0.999 && near(o)) : [];
  mendT = hurt.length ? mendT - dt : MEND_CD;
  // the wands light up as the heal charges, only on the healers giving it, and go out quickly after it (b.wand, 0 to 1)
  for (const b of all) { const to = hurt.length && healers.includes(b) ? 1 - Math.max(0, mendT) / MEND_CD : 0; b.wand = (b.wand || 0) + (to - (b.wand || 0)) * Math.min(1, 12 * dt); }
  if (mendT > 0) return;
  mendT += MEND_CD;
  hurt.sort((p, q) => share(p) - share(q)).splice(healN());
  const sum = healers.reduce((n, b) => n + healHp() * ageLoad(b), 0);
  for (const b of healers) b.prayT = now;
  for (const o of hurt) {
    const was = o.hp;
    o.hp = Math.min(topOf(o), o.hp + sum); if (o === player) state.hp = player.hp;
    o.glowT = now; // (drawHealGlow)
    // a small green +N over it: the health it got from all the healers together (the owner's, 2026-12-30)
    if (onScreen(o.x, o.y, 40)) texts.push({ on: o, x: 0, y: -(o === player ? 34 : 9 + 30 * kitScale(o)), s: `+${Math.max(1, Math.round(o.hp - was))}`, c: '#7fffa0', size: 12, t: 0 });
  }
}
// The light under a heal (the owner's): one soft pool on the ground under every beaver healed, and only them (healers
// have their wands' glow instead, drawWandGlow), swelling quickly and fading over GLOW_T secs. Drawn under the sprites.
const GLOW_T = 1.3;
function drawHealGlow() {
  for (const b of [player, ...buddies]) if (b.glowT !== undefined && onScreen(b.x, b.y, 60)) raised(b.x, b.y, () => drawGlowUnder(b));
}
function drawGlowUnder(b) {
  const u = (now - b.glowT) / GLOW_T;
  if (u < 0 || u >= 1) return;
  const up = smooth(u / 0.15), k = up * (1 - smooth((u - 0.35) / 0.65)), R = (b === player || isMerc(b) ? 46 : 30 + 6 * (b.age || 0)) * (0.7 + 0.3 * up);
  ctx.save(); ctx.translate(b.x, b.y + 3); ctx.scale(1, 0.72); ctx.globalAlpha = k;
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
  g.addColorStop(0, 'rgba(255,250,205,1)'); g.addColorStop(0.5, 'rgba(255,224,110,.85)'); g.addColorStop(0.8, 'rgba(255,196,60,.4)'); g.addColorStop(1, 'rgba(255,190,50,0)');
  ctx.fillStyle = g; blob(0, 0, R, R); ctx.restore();
}
// ---------- stalkers ----------
// THE OWNER'S (2026-12-29 and 30): scouts and backstabbers. One ladder (Daggers), BUDDY_HP.
//   Unseen     no enemy can pick one (beaverTargets leaves it out) until its own stab turns an enemy on it: it is then
//              seen for SEEN_T secs, can't attack, and runs to you. A big solo's sweep hits it all the same (soloHit).
//   Scouts     they walk in front of the family in every stance (stalkSpot). One within SCOUT_R of an enemy that hasn't
//              noticed anybody shows its icon over its head, one mark a group (scoutMarks); a double tap on the mark sends the ambush. Enemies' own senses are as ever.
//   Backstabs  by themselves they only go for an enemy already at blows with another beaver: a puff, behind it, a stab,
//              then they wait there in the shadows for the next. AMB_N at most on one enemy, never a bird, not in Retreat.
//   Ambush     DOUBLE TAP AN ENEMY: the AMB_N nearest free ones walk to it as shadows at AMB_SP x your speed, spread
//              round it, and once all are in place dash through it together, AMB_X times a stab each. Then a purple
//              cloud and they scurry back. In Natural this is the one way the family starts a fight; Defensive's fighters start them too, but hold off for it (holdOff).
// Whatever is ambushed and its pack come for the nearest beaver they can see with no leash for RAGE_T secs (rouse), or a
// moose could be stabbed to death from beyond its leash for nothing.
const AMB_N = 3, AMB_SP = 1.25, AMB_REACH = 560, AMB_LOSE = 800, AMB_WAIT = 4, SEEN_T = 4, RAGE_T = 15, SCOUT_R = 747; // (40 m: past every edge of a phone's screen)
const AMB_WIND = 0.45, STAB_WIND = 0.28, STAB_OUT = 0.75, STALK_RUN = 6, AMB_DASH = 0.16, AMB_HOLD = 0.3; // secs: crouching, the dash through the target, standing beyond it
const ambs = [];       // the ambushes out: { f, m: [stalkers], st: 'go' | 'hit', t, wait, x, y, done }
const smokes = [], slashes = [], puffsMax = 40;
let scoutMarks = [], scoutT = 0; const scoutSeen = new Map(); // one mark: { b, f, ic, t0 }
const unseen = b => b.job === 'stalker' && !(b.seenT > 0);
const inTheOpen = () => [...beaverTargets(), ...buddies.filter(b => unseen(b) && !inSafeZone(b.x, b.y))]; // whoever a blow to an area can catch, hidden or not
const roused = f => f.rage > now;
const byDagger = f => foeAlive(f) && !eagles.includes(f) && !wasps.includes(f) && !f.leaving && !f.dust && !(f.rise < 1) && !lurking(f);
function stalkOff(b) { b.amb = null; b.mark = null; b.at = false; b.stabT = null; b.homing = false; b.seenT = 0; b.lash = 0; }
// Their place (Defensive: defSpot): always in front of everybody (the owner's), shoulder to shoulder in an arc centred dead ahead, just
// STALK_OUT beyond the farthest ring of the others so that they aren't stretched out far
const STALK_OUT = 45, STALK_GAP = 28, STALK_SIDE = 40, STALK_ARC = 1.2;
function stalkSpot(b) {
  if (state.stance === 'defensive') return defSpot(b); // the outermost fan
  const list = buddies.filter(o => o.job === 'stalker' && !o.down);
  const out = state.stance === 'natural' && theFan ? theFan.last : 0;
  let i = Math.max(0, list.indexOf(b)), left = list.length, r = out ? out + STALK_OUT : FAN_R0, cap;
  while (i >= (cap = Math.floor(2 * STALK_ARC * r / STALK_SIDE) + 1)) { i -= cap; left -= cap; r += STALK_GAP; }
  const a = heading() + (i - (Math.min(cap, left) - 1) / 2) * STALK_SIDE / r;
  return [player.x + Math.cos(a) * r, player.y + Math.sin(a) * r, a];
}
// ---- the double tap
let stalkTap = null; // the first of the two: { t, x, y, f }
function foeAtTap(sx, sy) {
  const x = viewX() + (sx - W / 2) / ZOOM, y = player.y + (sy - H / 2) / ZOOM;
  let best = null, bs = 1e9;
  for (const f of new Set([...foesNear(x, y, 160 + HILL_MAX), ...eagles, ...herd])) {
    const d = Math.hypot(f.x - x, f.y - hillH(f.x, f.y) - 8 - (f.alt || 0) * 70 - y) - bigOf(f);
    if (d < 46 && d < bs) { bs = d; best = f; }
  }
  return best;
}
// true when the tap was on an enemy (so it doesn't aim the demolition crew at the rock behind it)
const MARK_TAP = 27; // px of screen from a mark's middle
function tapStalk(sx, sy) {
  if (!state.fam.stalker || panelOpen()) return false;
  const t = performance.now() / 1000, was = stalkTap, twice = was && t - was.t < 0.4 && Math.hypot(sx - was.x, sy - was.y) < 48;
  const mk = nearestTarget(scoutMarks.filter(m => m.sx !== undefined && foeAlive(m.f)).map(m => ({ x: m.sx, y: m.sy, f: m.f })), sx, sy, MARK_TAP); // the mark over a scout's head stands for its enemy (the owner's)
  const f = mk ? mk.f : foeAtTap(sx, sy) || (twice && was.f && foeAlive(was.f) ? was.f : null); // (it may have stepped out from under the finger)
  stalkTap = twice ? null : { t, x: sx, y: sy, f };
  if (twice && f) ambush(was.f && foeAlive(was.f) ? was.f : f);
  return !!f;
}
function ambush(f) {
  const no = m => { lockNag = -9; nag(m); return false; };
  if (napDam) return no('🥷 Leave the dam first');
  if (noFight()) return no('🥷 Not in Retreat');
  if (eagles.includes(f)) return no('🥷 Can\'t reach birds');
  if (!byDagger(f) || ambs.some(g => g.f === f)) return false;
  if (Math.hypot(f.x - player.x, f.y - player.y) > AMB_REACH) return no('🥷 Too far');
  const m = buddies.filter(b => b.job === 'stalker' && !b.amb && !b.down && !b.exiting && unseen(b) && !(b.stabT !== null && b.stabT !== undefined))
    .sort((p, q) => Math.hypot(p.x - f.x, p.y - f.y) - Math.hypot(q.x - f.x, q.y - f.y)).slice(0, AMB_N);
  if (!m.length) return no('🥷 No stalkers free');
  const g = { f, m, st: 'go', t: 0, wait: 0, x: f.x, y: f.y, done: false };
  // evenly round it, starting from the side they come from; each takes the nearest place left
  const a0 = Math.atan2(m[0].y - f.y, m[0].x - f.x), left = m.map((_, i) => a0 + i * Math.PI * 2 / m.length);
  for (const b of m) {
    stalkOff(b); b.amb = g; b.inPlace = false;
    const a = Math.atan2(b.y - f.y, b.x - f.x), k = left.reduce((q, v, i) => Math.abs(angTo(a, v)) < Math.abs(angTo(a, left[q])) ? i : q, 0);
    b.ambA = left.splice(k, 1)[0]; puff(b.x, b.y, 15);
  }
  ambs.push(g);
  return true;
}
// open ground r px from (x, y), as near heading a as there is (null: none)
function shadowSpot(x, y, a, r) {
  for (const da of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05]) { const px = x + Math.cos(a + da) * r, py = y + Math.sin(a + da) * r; if (canStand(px, py) && inZone(px, py)) return [px, py]; }
  return null;
}
const ambR = f => 50 + bigOf(f);
// Everything one ambush or stab sets off: the struck and its pack forget their homes and come for who they can see
function packOf(f) {
  return wilds.includes(f) ? wilds.filter(o => o.home === f.home || f.home.set && o.home.set === f.home.set) : snakes.includes(f) ? snakes.filter(o => o.den === f.den)
    : herd.includes(f) ? herd.filter(o => o.home === f.home) : wolves.includes(f) && f.guard ? wolves.filter(o => o.guard === f.guard) : [f]; // (a hunter's camp wakes by itself, alertCamp)
}
function rouse(pack) {
  const targets = beaverTargets();
  for (const o of pack) if (foeAlive(o) && !hunters.includes(o) && !herd.includes(o)) {
    o.rage = now + RAGE_T;
    if (!o.target) { o.target = nearestTarget(targets, o.x, o.y, Infinity); if (o.sp === 'hog') o.charge = !!o.target; }
  }
}
function endAmbush(g) { for (const b of g.m) if (b.amb === g) { b.amb = null; b.homing = true; b.lash = 0; } ambs.splice(ambs.indexOf(g), 1); }
// at blows with another beaver: what a stalker goes for by itself
const atBlows = f => f.target && f.target.job !== 'stalker' && (hunters.includes(f) ? shooting(f) : Math.hypot(f.target.x - f.x, f.target.y - f.y) < MELEE + bigOf(f) + 16);
function updateStalkers(dt) {
  if (NOSAVE) return;
  const all = buddies.filter(b => b.job === 'stalker');
  for (let i = smokes.length - 1; i >= 0; i--) if (now - smokes[i].t0 > smokes[i].life) smokes.splice(i, 1);
  for (let i = slashes.length - 1; i >= 0; i--) if (now - slashes[i].t0 > 0.5) slashes.splice(i, 1);
  for (const g of ambs.slice()) {
    g.m = g.m.filter(b => b.amb === g && b.job === 'stalker' && buddies.includes(b)); g.t += dt;
    const f = g.f, off = !g.m.length || napDam || noFight();
    if (g.st === 'go') {
      if (g.t > 14) nag('🥷 No way to reach it');
      if (off || !byDagger(f) || Math.hypot(f.x - player.x, f.y - player.y) > AMB_LOSE || g.t > 14) { endAmbush(g); continue; }
      g.x = f.x; g.y = f.y;
      const ready = g.m.filter(b => b.inPlace);
      if (ready.length) g.wait += dt;
      if (ready.length < g.m.length && !(ready.length && g.wait > AMB_WAIT)) continue;
      for (const b of g.m) if (!b.inPlace) { b.amb = null; b.homing = true; } // (one that can't get there is left out)
      g.m = ready; g.st = 'hit'; g.t = 0;
    } else {
      if (off) { endAmbush(g); continue; }
      if (g.t < AMB_WIND && foeAlive(f)) { g.x = f.x; g.y = f.y; }
      else if (!g.dash) { // they are off: straight through it to the far side
        g.dash = true;
        for (const b of g.m) { b.p0 = [b.x, b.y]; const x = 2 * g.x - b.x, y = 2 * g.y - b.y; b.p1 = canStand(x, y) && inZone(x, y) ? [x, y] : b.p0; }
      }
      if (!g.done && g.t >= AMB_WIND + AMB_DASH * 0.5) { // every blade at the same moment
        g.done = true; shake = Math.max(shake, 7);
        const pack = foeAlive(f) ? packOf(f) : [], fresh = pack.length && !f.target;
        for (const b of g.m) {
          slashes.push({ x: g.x, y: g.y - 8, a: Math.atan2(g.y - b.p0[1], g.x - b.p0[0]), t0: now, L: 74 + bigOf(f) });
          if (foeAlive(f)) { bloodSpray(f, { x: b.p0[0], y: b.p0[1] }); hitFoe(f, stabDmg() * AMB_X * ageX(b), null); }
        }
        if (fresh) rouse(pack);
      }
      if (g.t >= AMB_WIND + AMB_DASH + AMB_HOLD) {
        puff(g.x, g.y, 52 + bigOf(f)); for (const b of g.m) { puff(b.x, b.y, 24); b.jabCd = STAB_CD; }
        endAmbush(g);
      }
    }
  }
  // who stabs what, by itself
  const on = new Map(); for (const g of ambs) on.set(g.f, g.m.length);
  const free = [];
  for (const b of all) {
    const f = b.mark; b.missT = Math.max(0, (b.missT || 0) - dt);
    if (f && !b.amb && !napDam && !noFight() && !b.down && !(b.seenT > 0) && (on.get(f) || 0) < AMB_N && byDagger(f) && (b.stabT != null || f.target && f.target.job !== 'stalker' && Math.hypot(f.x - player.x, f.y - player.y) < AMB_LOSE)) { b.slot = on.get(f) || 0; on.set(f, b.slot + 1); }
    else { if (b.mark) { b.mark = null; b.homing = true; b.at = false; b.stabT = null; } if (!b.amb && !b.down && !b.exiting && !(b.seenT > 0) && !b.missT) free.push(b); }
  }
  if (free.length && !napDam && !noFight()) {
    const foes = [...wolves, ...snakes, ...wilds, ...zombies, ...beasts, ...hunters].filter(f => byDagger(f) && atBlows(f) && Math.hypot(f.x - player.x, f.y - player.y) < 600);
    for (const b of free) {
      const f = nearestTarget(foes, b.x, b.y, 460, o => (on.get(o) || 0) < AMB_N);
      if (f) { b.mark = f; b.at = false; b.stabT = null; b.homing = false; b.runT = 0; b.slot = on.get(f) || 0; on.set(f, b.slot + 1); }
    }
  }
  for (const b of all) { // how much of a shadow each is, eased
    const to = !napDam && !b.down && (b.amb || (b.mark && b.stabT == null) || b.homing) ? 1 : 0;
    b.shade = (b.shade || 0) + (to - (b.shade || 0)) * Math.min(1, (to ? 9 : 16) * dt); // (out of it faster than into it)
    if (napDam && (b.mark || b.homing)) stalkOff(b);
  }
  if ((scoutT -= dt) <= 0) { scoutT = 0.2; scout(all.filter(b => !b.amb && !napDam && !b.down && !b.exiting && !inSafeZone(b.x, b.y))); }
}
// ---- scouting: one mark for each group of enemies that hasn't noticed the family, over the stalker nearest it
const FOE_IC = { fox: '🦊', hog: '🐗', jaguar: '🐆', moose: '🦌', dragon: '🐉', drake: '🐲' };
const foeIc = f => wolves.includes(f) ? '🐺' : snakes.includes(f) ? '🐍' : hunters.includes(f) ? '🏹' : eagles.includes(f) ? (f.bird === 'hawk' ? '🐦' : '🦅') : FOE_IC[f.sp] || '🐾';
function scout(list) {
  const near = new Map();
  const add = (f, key) => { if (engaged(f) || ambs.some(g => g.f === f)) return; for (const b of list) { const d = Math.hypot(f.x - b.x, f.y - b.y), q = near.get(key); if (d < SCOUT_R && !(q && q.d <= d)) near.set(key, { b, f, d }); } };
  if (list.length) {
    for (const f of wilds) add(f, f.home);
    for (const f of snakes) add(f, f.den);
    for (const f of hunters) add(f, f.camp);
    for (const f of eagles) add(f, f.roost || f);
    for (const f of wolves) if (f.guard) add(f, f.guard);
  }
  for (const k of scoutSeen.keys()) if (!near.has(k)) scoutSeen.delete(k);
  const busy = new Set(); scoutMarks = [];
  for (const [k, q] of [...near].sort((p, o) => (scoutSeen.has(o[0]) - scoutSeen.has(p[0])) || p[1].d - o[1].d)) {
    const old = scoutSeen.get(k); // a mark stays over the same head while it can, so it can be tapped
    let b = old && list.includes(old.b) && !busy.has(old.b) && Math.hypot(old.b.x - q.f.x, old.b.y - q.f.y) < SCOUT_R ? old.b : q.b;
    if (busy.has(b)) b = nearestTarget(list, q.f.x, q.f.y, SCOUT_R, o => !busy.has(o)); // (two groups: another stalker shows the second)
    if (!b) continue;
    busy.add(b); const m = { b, f: q.f, ic: foeIc(q.f), t0: old ? old.t0 : now };
    scoutSeen.set(k, m); scoutMarks.push(m);
    if (old) { m.sx = old.sx; m.sy = old.sy; }
  }
}
// ---- one stalker's step
function stalkerAI(b, dt) {
  const fromP = Math.hypot(b.x - player.x, b.y - player.y), g = b.amb, f = b.mark, fast = SPEED * AMB_SP;
  b.following = !g && !f; b.lash = Math.max(0, (b.lash || 0) - dt * 4);
  if (b.seenT > 0) { b.seenT -= dt; b.homing = false; kitWalk(b, player.x, player.y, SPEED, dt, 44); return; } // spotted: to you, behind the warriors
  if (g && g.st === 'go') {
    const sp = shadowSpot(g.f.x, g.f.y, b.ambA, ambR(g.f));
    if (!sp) { b.amb = null; b.homing = true; return; }
    const d = Math.hypot(sp[0] - b.x, sp[1] - b.y);
    b.inPlace = d < (b.inPlace ? 24 : 12);
    if (d > (b.moving ? 3 : 9)) kitWalk(b, sp[0], sp[1], fast, dt, 2); else b.moving = false;
    if (b.inPlace) b.a += angTo(b.a, Math.atan2(g.f.y - b.y, g.f.x - b.x)) * Math.min(1, 14 * dt);
    return;
  }
  if (g) { // the strike: crouch, then the dash
    b.moving = false;
    if (!g.dash) { b.a = Math.atan2(g.y - b.y, g.x - b.x); return; }
    const u = Math.min(1, (g.t - AMB_WIND) / AMB_DASH), k = u * u * (3 - 2 * u);
    b.x = b.p0[0] + (b.p1[0] - b.p0[0]) * k; b.y = b.p0[1] + (b.p1[1] - b.p0[1]) * k; b.lash = 1;
    return;
  }
  if (f) { // an ordinary fight: it runs in as a shadow, steps out of it to stab, and is a shadow again until the next
    const T = f.target || player, back = Math.atan2(f.y - T.y, f.x - T.x) + [0, 0.8, -0.8][b.slot % 3], R = 44 + bigOf(f), sp = shadowSpot(f.x, f.y, back, R);
    if (!sp || (b.runT = b.at ? 0 : b.runT + dt) > STALK_RUN) { b.mark = null; b.at = false; b.stabT = null; b.homing = true; b.missT = 3; return; } // no way there: leave it be for a while
    const d = Math.hypot(sp[0] - b.x, sp[1] - b.y);
    if (b.stabT == null) {
      b.at = d < (b.at ? 30 : 14);
      if (d > (b.moving ? 3 : 12)) { // round the enemy, not through it
        const a0 = Math.atan2(b.y - f.y, b.x - f.x), off = angTo(a0, back), by = Math.hypot(b.x - f.x, b.y - f.y) < R + 60 && Math.abs(off) > 0.8 ? shadowSpot(f.x, f.y, a0 + Math.sign(off) * 0.7, R + 14) : null, to = by || sp;
        kitWalk(b, to[0], to[1], fast, dt, 2);
      } else { b.moving = false; b.a += angTo(b.a, Math.atan2(f.y - b.y, f.x - b.x)) * Math.min(1, 12 * dt); }
      if (b.at && b.jabCd <= 0) { b.stabT = 0; b.struck = false; }
      return;
    }
    b.moving = false; b.stabT += dt; b.a = Math.atan2(f.y - b.y, f.x - b.x);
    if (!b.struck && b.stabT >= STAB_WIND) {
      b.struck = true; b.lash = 1; b.jabCd = STAB_CD;
      if (Math.hypot(f.x - b.x, f.y - b.y) < 90 + bigOf(f)) {
        slashes.push({ x: f.x - Math.cos(b.a) * 8, y: f.y - 8, a: b.a + 1.2, t0: now, L: 42 });
        bloodSpray(f, b); hitFoe(f, stabDmg() * ageX(b), b);
        if (foeAlive(f) && f.target === b) { b.seenT = SEEN_T; b.mark = null; b.at = false; b.stabT = null; return; } // it turned on the stalker
      }
    } else if (b.stabT >= STAB_OUT) b.stabT = null;
    return;
  }
  if (b.homing) { // scurrying back
    const [ex, ey] = escortSpot(b), [tx, ty] = placeAt(ex, ey);
    kitWalk(b, tx, ty, fast * (fromP > 350 ? 1.3 : 1), dt, 4);
    if (Math.hypot(tx - b.x, ty - b.y) < 40) b.homing = false;
  } else holdRank(b, dt, fromP > 350 ? 1.6 : 1);
  if (fromP > (b.homing ? AMB_LOSE + 200 : 800)) rejoin(b);
}
// ---- how it looks
function puff(x, y, r) { smokes.push({ x, y: y - 6, r, t0: now, s: Math.random() * 100, life: r > 40 ? 1.3 : 0.75 }); if (smokes.length > puffsMax) smokes.shift(); }
function drawStalker(b, sc) {
  const k = b.shade || 0, fur = AGE_FUR.archer[b.age || 0], g = b.amb;
  const one = (x, y, al, s, tint) => { const X = b.x, Y = b.y, A = ctx.globalAlpha; b.x = x; b.y = y; ctx.globalAlpha = A * al; drawBeaver(b, s, tint); ctx.globalAlpha = A; b.x = X; b.y = Y; };
  if (g && g.st === 'hit') {
    if (!g.dash) { // coiled to spring, a purple light gathering at its paws
      const u = Math.min(1, g.t / AMB_WIND);
      ctx.save(); ctx.globalAlpha = 0.7 * u; ctx.fillStyle = '#b06cff'; const x = b.x + Math.cos(b.a) * 14, y = b.y - 4 + Math.sin(b.a) * 14, R = 5 + 12 * u;
      const gr = ctx.createRadialGradient(x, y, 0, x, y, R); gr.addColorStop(0, 'rgba(235,205,255,1)'); gr.addColorStop(1, 'rgba(150,70,255,0)'); ctx.fillStyle = gr; blob(x, y, R, R); ctx.restore();
      one(b.x - Math.cos(b.a) * 7 * u, b.y - Math.sin(b.a) * 7 * u, 0.55 + 0.45 * u, sc * (1 - 0.1 * u), '#3a2456'); return;
    }
    for (let i = 3; i > 0; i--) { const q = i * 0.22; if (g.t < AMB_WIND + AMB_DASH + 0.12) one(b.x + (b.p0[0] - b.x) * q, b.y + (b.p0[1] - b.y) * q, 0.16 * (4 - i), sc, '#7a3fd0'); } // what the dash leaves behind it
    one(b.x, b.y, 1, sc * 1.08, '#3a2456'); return;
  }
  const st = b.stabT, lean = st == null ? 0 : b.struck ? (b.lash || 0) * 18 : -7 * Math.min(1, st / STAB_WIND), x = b.x + Math.cos(b.a) * lean, y = b.y + Math.sin(b.a) * lean; // a stab: it draws back, then lunges
  if (k < 0.97) one(x, y, 1 - k, sc, fur);
  if (k > 0.03) drawShade(b, sc, k);
}
// a stalker as a shadow (the owner's: semi transparent dark purple): the whole beaver as one shape, dyed and then faded, with only its eyes alight
const shadeCv = document.createElement('canvas'), shadeC = shadeCv.getContext('2d'), SHADE_H = 75, SHADE_Q = 2; shadeCv.width = shadeCv.height = SHADE_H * 2 * SHADE_Q;
function drawShade(b, sc, k, fur = '#3a2456', dye = '#45127d', glow = '#a45cff') { // (a ghost is one too, in pale green)
  const main = ctx, X = b.x, Y = b.y, H2 = SHADE_H * 2;
  shadeC.setTransform(1, 0, 0, 1, 0, 0); shadeC.globalCompositeOperation = 'source-over'; shadeC.globalAlpha = 1; shadeC.clearRect(0, 0, shadeCv.width, shadeCv.height);
  shadeC.setTransform(SHADE_Q, 0, 0, SHADE_Q, 0, 0);
  b.x = b.y = SHADE_H; ctx = shadeC;
  try { drawBeaver(b, sc, fur); } finally { ctx = main; b.x = X; b.y = Y; }
  shadeC.setTransform(SHADE_Q, 0, 0, SHADE_Q, 0, 0); shadeC.globalCompositeOperation = 'source-atop'; shadeC.globalAlpha = 0.78; shadeC.fillStyle = dye; shadeC.fillRect(0, 0, H2, H2);
  ctx.save(); ctx.globalAlpha *= 0.66 * k; ctx.shadowColor = glow; ctx.shadowBlur = 9; ctx.drawImage(shadeCv, X - SHADE_H, Y - SHADE_H, H2, H2); ctx.restore();
}
// under the sprites: a broken purple ring round what they are off to ambush, a light on it for each one in place
function drawAmbushMarks() { for (const g of ambs) if (!g.dash) raised(g.x, g.y, () => drawAmbushMark(g)); }
function drawAmbushMark(g) {
  const R = ambR(g.f) - 12, u = g.st === 'hit' ? Math.min(1, g.t / AMB_WIND) : 0;
  ctx.save(); ctx.translate(g.x, g.y + 2); ctx.scale(1, 0.72); ctx.lineCap = 'round';
  const r = R * (1 - 0.35 * u);
  for (const [w, c] of [[6, 'rgba(30,10,50,.45)'], [3, u ? '#e2c4ff' : '#b06cff']]) { ctx.strokeStyle = c; ctx.lineWidth = w; for (let i = 0; i < 3; i++) { const a = now * 1.4 + u * 3 + i * 2.094; ctx.beginPath(); ctx.arc(0, 0, r, a, a + 1.4); ctx.stroke(); } }
  g.m.forEach((b, i) => { const a = -Math.PI / 2 + (i - (g.m.length - 1) / 2) * 0.35; ctx.fillStyle = b.inPlace ? '#ffffff' : 'rgba(60,25,95,.9)'; ctx.strokeStyle = '#b06cff'; ctx.lineWidth = 1.5; blob(Math.cos(a) * (R + 14), Math.sin(a) * (R + 14), 4, 4); ctx.stroke(); });
  ctx.restore();
}
// over the sprites: the crossing slashes, then the smoke
function drawStalkFx() { for (const s of slashes) raised(s.x, s.y, () => drawSlash(s)); for (const s of smokes) raised(s.x, s.y, () => drawSmoke(s)); }
function drawSlash(s) {
  const u = (now - s.t0) / 0.5; if (u < 0 || u >= 1) return;
  const grow = Math.min(1, u / 0.16), thin = 1 - smooth((u - 0.25) / 0.75);
  ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.a);
  for (const [w, c] of [[s.L * 0.17, 'rgba(120,40,230,.55)'], [s.L * 0.1, '#c08bff'], [s.L * 0.045, '#ffffff']]) { // a blade of light, pointed at both ends
    ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(-s.L, 0); ctx.quadraticCurveTo(0, -w * thin * 1.4, -s.L + 2 * s.L * grow, 0); ctx.quadraticCurveTo(0, w * thin * 0.6, -s.L, 0); ctx.fill();
  }
  ctx.restore();
}
function drawSmoke(s) {
  const u = (now - s.t0) / s.life; if (u < 0 || u >= 1) return;
  const big = s.r > 40, n = big ? 13 : 7, out = 1 - (1 - u) ** 3, left = 1 - smooth((u - 0.35) / 0.65); // (the puffs shrink away; fading them showed every circle)
  ctx.save();
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i++) { // dark puffs, then lighter ones on top of them
    const a = i * 2.4 + s.s, q = 0.35 + 0.65 * ((i * 7 + 3) % n) / n, R = s.r * (0.3 + 0.24 * ((i * 5) % 7) / 7) * (0.55 + 0.6 * out) * left;
    const x = s.x + Math.cos(a) * s.r * q * out, y = s.y + Math.sin(a) * s.r * q * out * 0.75 - u * s.r * 0.5;
    ctx.globalAlpha = 0.6 + 0.35 * left; ctx.fillStyle = pass ? ['#8a4fcf', '#7a42bd', '#a56be0'][i % 3] : ['#4a2275', '#5b2c8a', '#40206a'][i % 3];
    if (pass) blob(x - R * 0.2, y - R * 0.25, R * 0.62, R * 0.55); else blob(x, y, R, R * 0.92);
  }
  ctx.restore();
}
// on the screen, over the night: the scouts' marks. One whose stalker is out of view sits at the screen's edge
function drawScoutMarks() {
  const put = []; // (kept a finger apart)
  for (const m of scoutMarks) {
    if (!buddies.includes(m.b) || !foeAlive(m.f)) continue;
    const sx = W / 2 + (m.b.x - viewX()) * ZOOM, sy = H / 2 + (m.b.y - hillH(m.b.x, m.b.y) - 40 - player.y) * ZOOM, x = Math.max(30, Math.min(W - 30, sx)); let y = Math.max(104, Math.min(H - 110, sy - 6));
    for (let i = 0; i < 6; i++) { const o = put.find(p => Math.hypot(p[0] - x, p[1] - y) < 40); if (!o) break; y = o[1] - Math.sqrt(Math.max(0, 1640 - (o[0] - x) ** 2)); }
    put.push([x, y]); m.sx = x; m.sy = y;
    const a = Math.atan2(m.f.y - m.b.y, m.f.x - m.b.x), pop = Math.min(1, (now - m.t0) / 0.18), k = pop * (1 + 0.35 * Math.max(0, 1 - (now - m.t0) / 0.35)), beat = 1 + 0.05 * Math.sin(now * 7);
    const far = Math.hypot(m.f.x - player.x, m.f.y - player.y) > AMB_REACH, sz = far ? 0.8 : k * beat; // too far to ambush: smaller, faded and still
    ctx.save(); ctx.translate(x, y); ctx.scale(sz, sz); ctx.lineJoin = 'round'; if (far) ctx.globalAlpha = 0.55;
    ctx.save(); ctx.rotate(a); ctx.fillStyle = '#b06cff'; ctx.strokeStyle = '#1c1028'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(25, 0); ctx.lineTo(13, -8); ctx.lineTo(13, 8); ctx.closePath(); ctx.stroke(); ctx.fill(); ctx.restore(); // points at the enemy
    ctx.fillStyle = '#2b1f3d'; ctx.strokeStyle = '#b06cff'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(0, 0, 15, 0, 7); ctx.fill(); ctx.stroke();
    ctx.font = '17px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff'; ctx.fillText(m.ic, 0, 1.5);
    ctx.fillStyle = '#ffd23f'; ctx.strokeStyle = '#1c1028'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(11, -11, 6.5, 0, 7); ctx.fill(); ctx.stroke(); ctx.font = '900 11px Trebuchet MS, sans-serif'; ctx.fillStyle = '#1c1028'; ctx.fillText('!', 11, -10.5);
    ctx.restore();
  }
}
const archerApart = (b, dt) => kitApart(b, dt, ARCHER_GAP, o => isArch(o) && o.fighting);
// one shot. up: how high above the ground it is loosed from (an archer riding a giraffe, who also hits harder)
function shootBow(b, foe, up = 10) {
  if (isMerc(b)) { shootQuill(b, foe); return; }
  b.jabCd = BOW_CD / ageSpd(b); b.jab = 1;
  const a = Math.atan2(foe.y - b.y, foe.x - b.x);
  arrows.push({ x: b.x + Math.cos(a) * 14, y: b.y - up + Math.sin(a) * 14, tx: foe.x, ty: foe.y - 10, foe, dmg: bowDmg() * ageX(b) * (b.seated ? RIDE_DMG : 1), by: b, a, t: 0, stone: tierOf('bow') === 0 });
}
function archerAI(b, dt) {
  if (b.mount) return riderAI(b, dt); // (see the giraffes)
  if (b.foe && !foeAlive(b.foe)) b.foe = null; // (killed earlier this frame)
  const foe = b.foe, kind = b.foeKind; // (handed out by assignFighters)
  b.following = !foe;
  b.fighting = !!foe && kind !== 'wasp'; // (for the fight glow)
  const fromP = Math.hypot(b.x - player.x, b.y - player.y), far = fromP > 350 ? 1.6 : 1;
  if (!foe) {
    holdRank(b, dt, far);
    b.closing = false;
  } else {
    const fd = Math.hypot(foe.x - b.x, foe.y - b.y), los = clearLine(b.x, b.y, foe.x, foe.y, 4);
    // It shoots from where it stands. Out of range or with a cliff in the way it walks in, and stops the moment it is
    // just inside range (ARCHER_IN of it; it was 0.8, so archers ran a long way in before the first shot), then holds
    // until the foe is out of reach again (BOW_RANGE + 12, as far as a shot goes), so it doesn't dither at the edge.
    if (fd > BOW_RANGE + 12 || !los) b.closing = true; else if (fd < BOW_RANGE * ARCHER_IN) b.closing = false;
    b.backT = (b.backT || 0) - dt;
    if (b.backT > 0) { kitWalk(b, player.x, player.y, SPEED, dt, 40); archerApart(b, dt); return; } // just been hit: fall back toward you
    if (b.closing) kitWalk(b, foe.x, foe.y, FIGHTER_SPEED, dt, 30); else b.moving = false;
    archerApart(b, dt);
    if (!b.moving || fd < BOW_RANGE) b.a += angTo(b.a, Math.atan2(foe.y - b.y, foe.x - b.x)) * Math.min(1, 12 * dt);
    if (b.jabCd <= 0 && fd < BOW_RANGE + 12 && los) shootBow(b, foe);
  }
  if (fromP > 800) rejoin(b);
}
// ---------- demolition ----------
// Demolition beavers do one thing: they throw dynamite at cliff blocks. With nothing to blast they stand in the ranks
// behind you, after the archers (escortSpot). In Natural, each picks a cliff block within DEMO_SEEK px of you, all
// round, walking or standing, walks to the open ground beside it and throws from up to DEMO_RANGE away, every DEMO_CD
// seconds (÷ its action speed), and keeps at it until the block is gone or DEMO_LEASH px from you. (It used to pick
// only ahead of a walking player and drop a block 60px behind them; but these beavers trail 150px and more behind you
// and are slower than you, so a block you walked past was dropped before anyone got in range: no throw at all.)
// A stick does demoDmg() × its age; see blastAt for the blocks it hits. In Defensive and Retreat they hold their ranks and
// blast nothing; in a dam they nap with everyone else. They have a worker's health (BUDDY_HP) and no way to fight.
const DEMO_RANGE = 187, DEMO_CD = 2, DEMO_SEEK = 280, DEMO_FLY = 0.55; // the owner's: the crew takes a block by itself within DEMO_SEEK 280px (15 m) of you, and throws from DEMO_RANGE 187px (10 m) off the block (120 before)
const DEMO_LEAVE = 560; // the block being worked is kept until it is this far from you: 30 m (the owner's; 15, 20, then the workers' 24 m, so you can stray without pulling the crew off)
const DEMO_LEASH = 448; // a block is dropped this far from you: 24 m, the workers' leash (keep it above DEMO_SEEK)
const dynas = [];            // dynamite in the air
const blastPend = new Map(); // 'cx,cy' → damage already on its way there, so beavers don't waste sticks on a block that's as good as gone
const doomed = key => { const [x, y] = key.split(',').map(Number); const hp = cliffHp(x, y); return Math.min(cliffDmg.get(key) || 0, hp - 1) + (blastPend.get(key) || 0) >= hp; }; // (a save from when blocks had more health can hold more damage than one has now: the next throw opens it)
// (doomed: as good as gone, the damage it has taken and what's in the air will open it)
// Every demolition beaver works the same block (the owner's: "concentrate on one block all together so the user can
// direct them"; each used to pick its own, as workers pick trees). The block is the one nearest the player within
// DEMO_SEEK that has open ground beside it; the one being worked is kept until another is DEMO_SWAP px nearer, so
// it doesn't flip between two at the same distance. Walk up to the block you want gone. A reticle marks it.
const DEMO_SWAP = 30;
// TAP TO TARGET (the owner's, on trial): a single tap on a cliff block pins it as the crew's block, over the
// automatic pick. The pin goes when another block is tapped, when the block is opened, when it is DEMO_LEAVE from
// you, and in Defensive and Retreat. Nothing else unpins it. Not saved.
let demoPin = null; // { cx, cy, key, x, y }
const canStandBy = (cx, cy) => NEAR4.some(([dx, dy]) => !isCliff(cx + dx, cy + dy) && inZone((cx + dx + 0.5) * CELL, (cy + dy + 0.5) * CELL));
// the cliff block drawn at a world point: blocks are raised boxes, so a point may be on the top of the block a cell
// south of it; the one in front (south) is drawn over the other, so it is tried first
function blockAt(wx, wy) {
  const cx = Math.floor(wx / CELL), cy0 = Math.floor(wy / CELL);
  for (const cy of [cy0 + 1, cy0]) if (isCliff(cx, cy) && wy >= cy * CELL - (cliffLv(cx, cy) + 1) * CLIFF_H && wy < (cy + 1) * CELL) return [cx, cy];
  return null;
}
function tapBlock(sx, sy) {
  if (!state.fam.demo || herding() || panelOpen()) return false;
  const wx = viewX() - VW() / 2 + sx / ZOOM, wy = player.y - VH() / 2 + sy / ZOOM;
  let c = blockAt(wx, wy);
  for (let i = 0; !c && i < 8; i++) c = blockAt(wx + Math.cos(i * 0.785) * 20, wy + Math.sin(i * 0.785) * 20); // a finger is not a pin: a near miss counts
  if (!c) return false;
  const [cx, cy] = c, x = (cx + 0.5) * CELL, y = (cy + 0.5) * CELL;
  if (!inZone(x, y)) return false;
  if (Math.hypot(x - player.x, y - player.y) > DEMO_LEAVE) { nag('Too far: get within 30 m of that block'); return false; }
  if (!canStandBy(cx, cy)) { nag('No way to reach that block: start from the edge'); return false; }
  demoPin = { cx, cy, key: cx + ',' + cy, x, y }; demoAimT = -1;
  return true;
}
let demoAim = null, demoAimT = -1; // { cx, cy, key, x, y }, and the frame it was worked out on
function demoFocus() {
  if (demoAimT === now) return demoAim;
  demoAimT = now;
  if (demoPin) { // a tapped block comes first, while it stands and is within the leave distance
    if (isCliff(demoPin.cx, demoPin.cy) && Math.hypot(demoPin.x - player.x, demoPin.y - player.y) <= DEMO_LEAVE) return demoAim = demoPin;
    demoPin = null;
  }
  const pcx = Math.floor(player.x / CELL), pcy = Math.floor(player.y / CELL), R = Math.ceil(DEMO_LEAVE / CELL), cur = demoAim && demoAim.key;
  let best = null, bs = 1e9;
  for (let cx = pcx - R; cx <= pcx + R; cx++) for (let cy = pcy - R; cy <= pcy + R; cy++) {
    if (!isCliff(cx, cy)) continue;
    const key = cx + ',' + cy, x = (cx + 0.5) * CELL, y = (cy + 0.5) * CELL, dp = Math.hypot(x - player.x, y - player.y);
    if (dp > (key === cur ? DEMO_LEAVE : DEMO_SEEK) || !inZone(x, y)) continue;                                         // (nor a block beyond the safe zone's edge)
    if (!canStandBy(cx, cy)) continue; // buried inside the cliff
    const sc = dp - (key === cur ? DEMO_SWAP : 0);
    if (sc < bs) { bs = sc; best = { cx, cy, key, x, y }; }
  }
  return demoAim = best;
}
// where this beaver stands to throw at the crew's block: the open cell beside it nearest the beaver (null: none)
function demoPick(b) {
  const f = demoFocus();
  if (!f || (b.skip && b.skip.has(f.key))) return null;
  let sx = 0, sy = 0, sd = 1e9;
  for (const [dx, dy] of NEAR4) {
    const ox = (f.cx + dx + 0.5) * CELL, oy = (f.cy + dy + 0.5) * CELL;
    if (isCliff(f.cx + dx, f.cy + dy) || !inZone(ox, oy)) continue;
    const d = Math.hypot(ox - b.x, oy - b.y);
    if (d < sd) { sd = d; sx = ox; sy = oy; }
  }
  return sd > 1e8 ? null : { ...f, sx, sy };
}
// THE THROWING FAN (the owner's: "make them fan appropriately while they are throwing", as the archers had to be kept
// from stacking): the crew stands on an arc DEMO_RANGE − 12 from its block, on your side of it, DEMO_FAN_GAP apart
// (for kits), centred on the line from the block to you; a second and third arc form nearer the block when the first
// (±DEMO_FAN_HALF) is full. The fan's heading is set when the block is taken and only swings round once you are
// more than DEMO_FAN_TURN from it, so the crew doesn't shuffle as you move about. A place in a cliff is pulled in
// toward the block until it is clear (null: none, the beaver uses the open cell beside the block as before).
const DEMO_FAN_GAP = 36 * KIT_SZ, DEMO_FAN_HALF = 1.2, DEMO_FAN_TURN = 1.2;
const demoFan = { key: '', a: 0 };
function demoSlot(b, t) {
  const pa = Math.atan2(player.y - t.y, player.x - t.x);
  if (demoFan.key !== t.key || Math.abs(angTo(demoFan.a, pa)) > DEMO_FAN_TURN) { demoFan.key = t.key; demoFan.a = pa; }
  let i = 0, n = 0, big = 0, seen = false;
  for (const o of buddies) {
    if (o.job !== 'demo' || !o.rockT || o.rockT.key !== t.key) continue;
    if (o === b) seen = true; else if (!seen) i++;
    n++; big = Math.max(big, o.age || 0);
  }
  const gap = DEMO_FAN_GAP * AGE_SC[big] / AGE_SC[0];
  for (let j = 0, left = n; left > 0; j++) {
    const r = Math.max(60, DEMO_RANGE - 12 - j * gap), m = Math.min(Math.max(1, Math.floor(2 * DEMO_FAN_HALF * r / gap) + 1), left);
    if (i < m) {
      const a = demoFan.a + (i - (m - 1) / 2) * gap / r;
      for (let rr = r; rr >= 40; rr -= 24) {
        const x = t.x + Math.cos(a) * rr, y = t.y + Math.sin(a) * rr;
        if (canStand(x, y) && inZone(x, y)) return [x, y];
      }
      return null;
    }
    i -= m; left -= m;
  }
  return null;
}
function demoAI(b, dt) {
  const fromP = Math.hypot(b.x - player.x, b.y - player.y), far = fromP > 350 ? 1.6 : 1;
  const held = herding();
  // full of gems: run them to a dam (as a worker hauls wood), then come back. In Defensive and Retreat it keeps its rank and its gems.
  if ((b.gems || 0) >= GEM_CAP && !held) { b.rockT = null; b.following = false; haulHome(b, HAUL_SPEED[b.age || 0], dt); return; }
  let t = b.rockT;
  if (held) t = b.rockT = null;
  // the crew's block (demoFocus): this beaver's target whenever it changes, or is gone
  const f = held ? null : demoFocus();
  if (t && (!f || f.key !== t.key || !isCliff(t.cx, t.cy))) t = b.rockT = null;
  if (!t && f && (b.pickT = (b.pickT || 0) - dt) <= 0) {
    b.pickT = 0.2;
    if (b.skip && b.skip.size > 40) b.skip.clear();
    t = b.rockT = demoPick(b);
  }
  b.following = !t;
  if (!t) holdRank(b, dt, far);
  else {
    const d = Math.hypot(t.x - b.x, t.y - b.y), sl = demoSlot(b, t), ds = sl ? Math.hypot(sl[0] - b.x, sl[1] - b.y) : 0;
    if (sl && ds > (b.atSlot ? 18 : 6)) { // to its place in the throwing fan
      b.atSlot = false;
      if (!kitWalk(b, sl[0], sl[1], KIT_SPEED, dt, 5)) { (b.skip || (b.skip = new Set())).add(t.key); b.rockT = null; } // walled off
    } else if (!sl && d > DEMO_RANGE) {
      // off to the open ground beside the block (each beaver a little apart, so a crew doesn't stand in one heap)
      const j = buddies.indexOf(b) * 2.4;
      if (!kitWalk(b, t.sx + Math.cos(j) * 14, t.sy + Math.sin(j) * 14, KIT_SPEED, dt, 8)) { (b.skip || (b.skip = new Set())).add(t.key); b.rockT = null; } // walled off
    } else {
      b.moving = false; b.atSlot = !!sl;
      b.a += angTo(b.a, Math.atan2(t.y - b.y, t.x - b.x)) * Math.min(1, 12 * dt);
      if (b.jabCd <= 0 && !doomed(t.key)) { // (no throw at a block that what's in the air will already open)
        const dmg = demoDmg() * ageX(b);
        b.jabCd = DEMO_CD / ageSpd(b); b.jab = 1;
        dynas.push({ x0: b.x, y0: b.y - 10, x: b.x, y: b.y - 10, tx: t.x, ty: t.y, cx: t.cx, cy: t.cy, key: t.key, dmg, t: 0, sz: AGE_SC[b.age || 0], by: b, T: LOOK_T(tierOf('blast')) });
        blastPend.set(t.key, (blastPend.get(t.key) || 0) + dmg);
      }
    }
  }
  if (fromP > 800) { rejoin(b); b.rockT = null; }
}
// A blast: dmg goes in full into the block it lands on and the nearest others, blastBlocks() in all
function blastAt(cx, cy, dmg, who) {
  const n = blastBlocks(), R = BLAST_NEAR, near = [];
  for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) { const d = x * x + y * y; if (d <= R * R && isCliff(cx + x, cy + y)) near.push([d, cx + x, cy + y]); }
  near.sort((a, b) => a[0] - b[0]);
  for (const [, x, y] of near.slice(0, n)) chewCliff(x, y, Math.min(dmg, cliffHp(x, y) - (cliffDmg.get(x + ',' + y) || 0)), 5, who);
}
function updateDynas(dt) {
  for (let i = dynas.length - 1; i >= 0; i--) {
    const s = dynas[i];
    s.t += dt;
    const k = Math.min(1, s.t / DEMO_FLY);
    s.x = s.x0 + (s.tx - s.x0) * k; s.y = s.y0 + (s.ty - s.y0) * k - Math.sin(k * Math.PI) * 46; // a lobbed arc
    if (k < 1) continue;
    dynas.splice(i, 1);
    const left = (blastPend.get(s.key) || 0) - s.dmg;
    if (left > 0.01) blastPend.set(s.key, left); else blastPend.delete(s.key);
    blastAt(s.cx, s.cy, s.dmg, s.by);
    booms.push({ x: s.tx, y: s.ty, t0: now, r: BOOM_R[s.T || 0], T: s.T || 0 });
    for (let j = 0; j < 8; j++) { const a = Math.random() * 7, v = 60 + Math.random() * 160; parts.push({ x: s.tx, y: s.ty, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life: 0.4 + Math.random() * 0.3, t: 0, c: j % 2 ? '#ffb347' : '#ffe9a8', s: 2 + Math.random() * 4 }); }
    shake = Math.max(shake, 3);
  }
}
function updateArrows(dt) {
  for (let i = arrows.length - 1; i >= 0; i--) {
    const s = arrows[i], live = foeAlive(s.foe);
    if (live) { s.tx = s.foe.x; s.ty = s.foe.y - 10 - (s.foe.alt || 0) * 70; } // it follows its mark, up into the air too
    const dx = s.tx - s.x, dy = s.ty - s.y, d = Math.hypot(dx, dy), step = ARROW_SPEED * dt;
    s.t += dt;
    if (d <= step + 8 || s.t > 2) { // there: it hits, or lands where the foe fell
      arrows.splice(i, 1);
      if (live && s.t <= 2) { hitFoe(s.foe, s.dmg, s.by, true); if (hunt.item === 'fire' && foeAlive(s.foe)) burn(s.foe, s.dmg, s.by); }
      continue;
    }
    s.a = Math.atan2(dy, dx); s.x += dx / d * step; s.y += dy / d * step;
  }
}
// ---------- foes ----------
// every foe near a spot that can be hit from the ground (lightning uses it): risen zombies, wolves still fighting, hunters, eagles low enough
function foesNear(x, y, r) {
  const out = [];
  for (const z of zombies) if (z.rise >= 1 && Math.hypot(z.x - x, z.y - y) < r) out.push(z);
  for (const w of wolves) if (!w.leaving && Math.hypot(w.x - x, w.y - y) < r) out.push(w);
  for (const n of snakes) if (Math.hypot(n.x - x, n.y - y) < r) out.push(n);
  for (const n of wilds) if (Math.hypot(n.x - x, n.y - y) < r) out.push(n);
  for (const h of hunters) if (Math.hypot(h.x - x, h.y - y) < r) out.push(h);
  for (const e of eagles) if (e.alt < 0.5 && Math.hypot(e.x - x, e.y - y) < r) out.push(e);
  for (const e of beasts) if (!e.leaving && !lurking(e) && Math.hypot(e.x - x, e.y - y) < r) out.push(e);
  return out;
}
// Targeting, kept simple (the owner's rules), the same for every enemy:
//  1. An enemy locks onto the first beaver it picks and stays on it until that beaver dies or reaches a dam's ring
//     (nobody re-picks the nearest every so often any more).
//  2. Aggro by rank (the owner's): warriors 2, archers 1, everyone else 0 (workers, demolition, free kits, you). A
//     hit pulls an enemy onto the attacker only when the attacker's rank is higher than that of the beaver it is on,
//     so warriors take enemies off archers and everyone else, archers off everyone but warriors, and nobody steals
//     from its own kind (a ring of warriors on a moose, or a line of archers on a wolf, used to pull it round
//     several times a second). It replaced a 4s hold after each jab (AGGRO_T) and a lock while a warrior was in reach.
//     Archers pull only by hitting what they shoot at; only warriors go looking to pull (assignFighters).
// Per enemy: a hunter turns unless it has already locked its aim (the shot it telegraphed still goes where it
// showed); a circling eagle starts hunting whoever hit it; a gator only ever takes a beaver that is swimming.
// Hurt beavers used to limp home at half health (`down`). The owner turned that off, first for warriors and then
// for workers: pulling the family back is what the Defensive and Retreat stances and the dam ring are for. It is off
// for every job now; the `down` code is still there behind this flag.
const RETREAT_HURT = false;
const AGGRO_RANK = { badger: 3, walrus: 3, warrior: 2, archer: 1, stalker: 1, porcupine: 1 }; // (badgers above warriors: the owner's)
const aggroRank = t => !t || !(t === player || buddies.includes(t)) ? -1 : t === player ? 0 : AGGRO_RANK[t.job] || 0; // -1: on nobody (or someone gone)
// air: an arrow can hit an eagle at any height
function hitFoe(f, amt, from, air) {
  amt = Math.max(1, Math.round(amt * 64) / 64); // not to whole numbers: a Weapon level is half a point (2026-12-29). In 64ths, which add up exactly, so no foe is left on a hair of health
  if (herd.includes(f)) { hitHerd(f, amt, from); return; } // (it fights nobody)
  if (buddies.includes(from) && !inSafeZone(from.x, from.y) && !wasps.includes(f)) {
    // Defensive's first blow wakes the whole pack and lets it off its leash, as an ambush does: a moose shot from beyond
    // its leash would otherwise stand there and die (birds and hunters see to that themselves)
    if (state.stance === 'defensive' && !eagles.includes(f) && !hunters.includes(f) && !engaged(f)) rouse(packOf(f));
    if (f.target !== from && aggroRank(from) > aggroRank(f.target)) {
      const gator = beasts.includes(f) && f.kind === 'gator', hunter = hunters.includes(f);
      const ok = gator ? !f.hold && wetAt(from.x, from.y) : hunter ? shooting(f) && !f.locked : true;
      if (ok) {
        f.target = from;
        if (eagles.includes(f) && f.st === 'circle') { f.st = 'hunt'; f.cd = Math.max(f.cd, 0.7); }
      }
    }
  }
  if (zombies.includes(f)) hitZombie(f, amt);
  else if (wolves.includes(f)) hitWolf(f, amt);
  else if (snakes.includes(f)) hitSnake(f, amt);
  else if (wilds.includes(f)) hitWild(f, amt);
  else if (hunters.includes(f)) hitHunter(f, amt, from || player);
  else if (eagles.includes(f) && (air || f.alt < 0.5)) hitEagle(f, amt);
  else if (beasts.includes(f)) hitBeast(f, amt);
  else if (wasps.includes(f)) splat(f);
}
function splat(w) { wasps.splice(wasps.indexOf(w), 1); tally(); } // any hit kills a wasp

// ---------- zombies ----------
// Zombies are the one enemy with a single kind (the owner's, 2026-12-17: levels were tried and taken out the same day).
function spawnZombie(x, y, extra) {
  if (zombies.length >= ZOMBIE_MAX) return null;
  const z = Object.assign({ x, y, vx: 0, vy: 0, a: Math.random() * 7, walk: 0, hp: ZOMBIE_HP, mhp: ZOMBIE_HP, hurt: 0, biteCd: 1, bite: 0, rise: 0, moving: false, lurch: Math.random() * 7, target: null }, extra);
  zombies.push(z);
  return z;
}
// a horde rises out of the ground off-screen, in one clump, and shambles toward you
const ZOMBIES_ON = false; // the owner's, 2026-12-21: zombies removed from the game (no midnight horde)
function spawnHorde() {
  const th = threatHere();
  if (th < THREAT.UNDEAD) return; // threat 1 (inside the first circle) has wolves, eagles, snakes and wasps only
  const n = Math.min(45, 6 + Math.round(THREAT.ZOMBIE * th)); // the farther out, the bigger the horde
  for (let tries = 0; tries < 20; tries++) {
    const a = Math.random() * Math.PI * 2, dist = 760 + Math.random() * 200;
    const cx = player.x + Math.cos(a) * dist, cy = player.y + Math.sin(a) * dist;
    if (inSafeZone(cx, cy) || damWithin(cx, cy, 150)) continue;
    let made = 0;
    for (let i = 0; i < n * 3 && made < n; i++) {
      const x = cx + (Math.random() - .5) * 200, y = cy + (Math.random() - .5) * 200, gx = Math.floor(x / CELL), gy = Math.floor(y / CELL);
      if (isCliff(gx, gy) || isWater(gx, gy)) continue;
      if (spawnZombie(x, y, { night: true })) made++;
    }
    if (made) {
      edgePulse(cx, cy, PULSE_HORDE);
      shake = Math.max(shake, 5);
    }
    return;
  }
}
function hitZombie(z, amt) {
  z.hp -= amt; z.hurt = 0.18;
  // no knockback: a horde is fought from one side, so every jab shoved it the same way and the whole fight slid
  // away from the player, sometimes off the screen (the owner saw it). Zombies are heavy: they just take the hit.
  for (let i = 0; i < 2; i++) chip(z.x, z.y - 8, '#6f8a5a');
  if (z.hp > 0) return;
  zombies.splice(zombies.indexOf(z), 1); tally();
  for (let i = 0; i < 12; i++) chip(z.x + (Math.random() - .5) * 26, z.y - Math.random() * 14, i % 2 ? '#6f8a5a' : '#4a5a3a');
}
const ZOMBIE_REACH = MELEE; // the same reach as everyone
// A zombie stops and bites once its prey is in reach, like every melee foe (meleeStep). It used to need 26px, nearer
// than a warrior stands to its foe: so it walked at its warrior for ever, the warrior backed off, and each such pair
// wandered off across the map (the owner saw the mob drift off screen). It lurches as it walks and can't swim.
const ZOMBIE_STEP = { run: ZOMBIE_SPEED, list: zombies, gap: ZOMBIE_GAP, rad: 12, pad: 14, push: 28, acc: 4, wade: 0.5, turn: 0, stride: 0.09, ok: o => o.rise >= 1 && !o.dust,
  wob: z => Math.sin(now * 3 + z.lurch) * 0.5, bite: (z, t) => { z.biteCd = ZOMBIE_BITE_CD; z.bite = 1; hurtBeaver(t, ZOMBIE_DMG, z); } };
function updateZombies(dt) {
  if (!zombies.length) return;
  const targets = beaverTargets();
  const day = !isNight();
  for (let i = zombies.length - 1; i >= 0; i--) {
    const z = zombies[i];
    z.biteCd -= dt * frostX(z); z.bite = Math.max(0, z.bite - dt * 4); z.hurt = Math.max(0, z.hurt - dt);
    const pd = Math.hypot(z.x - player.x, z.y - player.y);
    // night hordes crumble in the morning sun
    if (z.night && day) {
      z.dust = (z.dust || 0) + dt;
      if (Math.random() < 0.4) parts.push({ x: z.x + (Math.random() - .5) * 16, y: z.y - 10, vx: (Math.random() - .5) * 30, vy: -30, life: 0.6, t: 0, c: '#8a8a7a', s: 4 });
      if (z.dust > 1.6 || pd > 1700) zombies.splice(i, 1);
      continue;
    }
    if (z.rise < 1) { // clawing out of the ground
      z.rise = Math.min(1, z.rise + dt / 1.2);
      if (Math.random() < 0.3) chip(z.x + (Math.random() - .5) * 20, z.y + 4, '#6b4a2a');
      continue;
    }
    if (!z.target || !targets.includes(z.target)) z.target = nearestTarget(targets, z.x, z.y, ZOMBIE_AGGRO); // locked on its first pick (see hitFoe)
    // with nobody to go for, it shambles toward you
    meleeStep(z, dt, ZOMBIE_STEP, player.x, player.y, z.target || pd > 8 ? ZOMBIE_SPEED * (z.target ? 1 : 0.7) : 0);
    // night hordes that fall far behind lurch back in from off-screen
    if (z.night && pd > 1500) { const a = Math.random() * 7; z.x = player.x + Math.cos(a) * 850; z.y = player.y + Math.sin(a) * 850; if (inSafeZone(z.x, z.y)) zombies.splice(i, 1); }
  }
}

// ---------- biome names ----------
// Crossing into a biome, from the home woods or from the biome next door, unrolls a small scroll with its name just above
// your beaver: it opens, holds BN_HOLD seconds (the owner's) and rolls up. You are in a biome once it is BN_IN of the land
// under you, and out of it once it is under BN_OUT, so walking along a border doesn't set it off again and again.
const BIOME_NM = { N: 'Snowhere', E: 'Tuskland', S: 'The Painforest', W: 'Rustwood' }; // (the south's is the owner's; the west's and east's the owner's picks)
const BIOME_INK = { N: '#2f6f9f', E: '#b4531c', S: '#1f6b4a', W: '#a8431f' };
const BN_IN = 0.7, BN_OUT = 0.3, BN_OPEN = 0.5, BN_HOLD = 2, BN_SHUT = 0.4;
let biomeNow = null, biomeBanner = null; // the biome you're in ('' = the home woods, null = not looked yet: loading in a biome says nothing); { k, t0 }
function updateBiomeName() {
  const b = biome(Math.floor(player.x / CELL), Math.floor(player.y / CELL));
  const k = ['N', 'E', 'S', 'W'].find(d => b[d] >= BN_IN) || (biomeNow && b[biomeNow] < BN_OUT ? '' : biomeNow || '');
  if (k === biomeNow) return;
  if (k && biomeNow !== null) biomeBanner = { k, t0: now };
  biomeNow = k;
}
function drawBiomeBanner() {
  const B = biomeBanner; if (!B) return;
  const t = now - B.t0, end = BN_OPEN + BN_HOLD + BN_SHUT;
  if (t < 0 || t >= end) { biomeBanner = null; return; }
  const u = Math.min(1, t / BN_OPEN, (end - t) / BN_SHUT), o = 1 - (1 - u) ** 3; // how far open: 0 to 1
  const size = Math.round(Math.max(19, Math.min(25, W * 0.055))), h = size + 20, y = Math.round(H * 0.41);
  ctx.save(); ctx.font = `800 ${size}px Rubik, Trebuchet MS, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const half = (ctx.measureText(BIOME_NM[B.k]).width / 2 + 24) * o, col = BIOME_INK[B.k];
  ctx.globalAlpha = Math.min(1, u * 5); ctx.translate(W / 2, y);
  ctx.fillStyle = 'rgba(30,18,8,0.28)'; ctx.fillRect(-half, -h / 2 + 5, half * 2, h); // its shadow
  ctx.save(); ctx.beginPath(); ctx.rect(-half, -h / 2, half * 2, h); ctx.clip(); // the paper, shown as far as it is unrolled
  ctx.fillStyle = '#fff3dc'; ctx.fillRect(-half, -h / 2, half * 2, h);
  ctx.fillStyle = col; ctx.fillRect(-half, -h / 2 + 3, half * 2, 2); ctx.fillRect(-half, h / 2 - 5, half * 2, 2);
  ctx.fillText(BIOME_NM[B.k], 0, 1);
  for (const d of [-1, 1]) { // the paper darkens as it curls into each roll
    const g = ctx.createLinearGradient(d * half, 0, d * (half - 20), 0);
    g.addColorStop(0, 'rgba(110,70,30,0.45)'); g.addColorStop(1, 'rgba(110,70,30,0)');
    ctx.fillStyle = g; ctx.fillRect(d > 0 ? half - 20 : -half, -h / 2, 20, h);
  }
  ctx.restore();
  const rw = 5 + (1 - o) * 5; // the rolls: fat when shut, thin once the paper is out
  ctx.lineWidth = 2; ctx.strokeStyle = '#3b2412';
  for (const d of [-1, 1]) {
    ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(d * half - rw / 2 - 1, -h / 2 - 6, rw + 2, h + 12, 3); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#e9d3a8'; ctx.beginPath(); ctx.roundRect(d * half - rw, -h / 2 - 1, rw * 2, h + 2, 4); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

// ---------- day weather ----------
// Each biome has one passive (the owner's), rolled for it alone at every dawn (WX_CHANCE) and on until sunset. Not the
// storms below, which are off. None in the home woods or before you venture forth. dayAt(x, y) is the one at a place.
//   N Extra cold       beavers and you MOVE 20% slower, on land and in water; nothing else slows
//   E Extra hot        beavers and you lose 1 health every HEAT_EVERY seconds, never the last one; water and dams stop it
//   S Thick mist       a light fog round the screen's edge, and neither map works
//   W Feeding frenzy   animals move and attack 10% faster (hunters are people: not them)
const WX_CHANCE = 0.2, COLD_X = 0.8, HEAT_EVERY = 5, FRENZY_X = 1.1;
const DAY_WX = { // hint: the banner's line; tx: what the icon's box says
  N: { ic: '❄️', nm: 'Extra cold', col: '#bfe6ff', hint: 'Everyone moves slower until sunset', tx: 'You and your beavers move 20% slower until sunset.' },
  E: { ic: '🥵', nm: 'Extra hot', col: '#ffb14a', hint: 'Heat drains health. Water cools you', tx: 'You and your beavers lose 1 health every 5 seconds until sunset. Water and dams keep you cool.' },
  S: { ic: '☁️', nm: 'Thick mist', col: '#cfe3d6', hint: 'Your map is useless until sunset', tx: 'Your map can\'t be read until sunset. Follow the blue arrow to find a dam.' },
  W: { ic: '🦊', nm: 'Feeding frenzy', col: '#ff8a4a', hint: 'Animals are faster until sunset', tx: 'Animals move and attack 10% faster until sunset.' },
};
let heatT = 0, wxDrawn = 0, wxSeen = '', wxHud = ''; // wxHud: the weather the icon shows; wxSeen: today's weathers that have had their banner
const wxFade = { N: 0, E: 0, S: 0, W: 0 };
function rollDayWx() { state.wx = 'NESW'.split('').filter(() => Math.random() < WX_CHANCE).join(''); wxSeen = ''; }
function dayAt(x, y) {
  const on = WX_FORCE || state.wx;
  if (!on || !state.ventured || isNight()) return '';
  const b = biome(Math.floor(x / CELL), Math.floor(y / CELL));
  for (const k of on) if (b[k] > 0.5) return k;
  return '';
}
function coldSlow(x, y) { return dayAt(x, y) === 'N' ? COLD_X : 1; }
function hotAt(x, y) { return dayAt(x, y) === 'E' && !inWaterAt(x, y) && !damAt(x, y); }
function frenzy(e) { return (dayAt(e.x, e.y) === 'W' ? FRENZY_X : 1) * frostX(e); } // (and the frost orb's slow)
function updateDayWx(dt) {
  if ((heatT += dt) >= HEAT_EVERY) { // straight off the health: not a hit, so no blinking tail and nobody runs from it
    heatT -= HEAT_EVERY;
    for (const b of [player, ...buddies]) if (b.hp > 1 && hotAt(b.x, b.y)) b.hp = Math.max(1, b.hp - 1);
  }
  const k = dayAt(player.x, player.y);
  if (k !== wxHud) { // the icon under the HUD card: there while you're in it
    wxHud = k; setWxInfo(false);
    $('wxBtn').classList.toggle('hidden', !k);
    if (k) { const w = DAY_WX[k]; $('wxIc').textContent = $('wxI').textContent = w.ic; $('wxT').textContent = w.nm; $('wxP').textContent = w.tx; $('wxBtn').setAttribute('aria-label', `Today's weather: ${w.nm}`); }
  }
  if (k && k === biomeNow && !biomeBanner && !wxSeen.includes(k) && !eventBanner) { wxSeen += k; eventBanner = { ev: DAY_WX[k], t0: now }; } // once a day each
}
// what the weather does, in a box over the game (it doesn't pause); OK, Esc or a tap outside closes it
const wxInfoEl = $('wxInfo'), setWxInfo = open => wxInfoEl.classList.toggle('hidden', !open);
$('wxBtn').onclick = () => setWxInfo(true);
$('wxOk').onclick = () => setWxInfo(false);
wxInfoEl.querySelector('.vShade').onclick = () => setWxInfo(false);
// screen space, over the night's dark and under the arrows; light on purpose
function drawDayWx() {
  const here = dayAt(player.x, player.y), R = Math.max(W, H), ease = 1 - Math.exp(-2 * Math.max(0, now - wxDrawn)); wxDrawn = now; // fades by game time, whatever the frame rate
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  for (const k in wxFade) {
    const f = wxFade[k] += ((here === k ? 1 : 0) - wxFade[k]) * ease;
    if (f < 0.02) continue;
    const [col, a, r0] = { N: ['80,140,215', 0.42, 0.14], E: ['255,150,40', 0.3, 0.15], S: ['214,226,220', 0.88, 0.1], W: ['225,95,30', 0.22, 0.25] }[k];
    const g = ctx.createRadialGradient(W / 2, H / 2, R * r0, W / 2, H / 2, R * (k === 'S' ? 0.48 : 0.62));
    g.addColorStop(0, `rgba(${col},0)`); g.addColorStop(1, `rgba(${col},${a * f})`);
    ctx.fillStyle = g;
    if (k === 'S') { // the mist closes in nearer than the rest, and fits the screen's shape, so a phone's sides fog too
      const sx = Math.min(1, W * 0.62 / (R * 0.48)), sy = Math.min(1, H * 0.62 / (R * 0.48));
      ctx.save(); ctx.translate(W / 2, H / 2); ctx.scale(sx, sy); ctx.translate(-W / 2, -H / 2);
      ctx.fillRect(W / 2 - W / sx, H / 2 - H / sy, 2 * W / sx, 2 * H / sy); ctx.restore();
    } else ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < (k === 'S' ? 7 : k === 'E' ? 16 : 40); i++) {
      const h1 = hash(i, 1, 311), h2 = hash(i, 2, 312), h3 = hash(i, 3, 313), wrap = (v, n, m) => ((v % (n + 2 * m)) + n + 2 * m) % (n + 2 * m) - m;
      if (k === 'N') {
        ctx.fillStyle = `rgba(255,255,255,${0.8 * f})`; ctx.beginPath();
        ctx.arc(wrap(h1 * W + now * 18 + Math.sin(now + i) * 14, W, 5), wrap(h2 * H + now * (30 + h3 * 40), H, 5), 1.8 + h3 * 2, 0, 7); ctx.fill(); ctx.strokeStyle = `rgba(90,140,200,${0.6 * f})`; ctx.lineWidth = 1; ctx.stroke(); // (edged, to show on snow)
      } else if (k === 'E') { // wavering lines of hot air
        const x = h1 * W, y = wrap(h2 * H - now * (18 + h3 * 16), H, 50);
        ctx.strokeStyle = `rgba(255,244,205,${0.22 * f})`; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.beginPath();
        for (let j = 0; j <= 8; j++) ctx.lineTo(x + Math.sin(now * 3 + i + j * 0.9) * 5, y - j * 6);
        ctx.stroke();
      } else if (k === 'S') { // slow banks of mist
        const r = R * (0.16 + h3 * 0.12), x = wrap(h1 * (W + 2 * r) + now * (8 + h3 * 10), W, r), y = (i + 0.5) / 7 * H;
        const m = ctx.createRadialGradient(x, y, 0, x, y, r);
        m.addColorStop(0, `rgba(${col},${0.3 * f})`); m.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = m; ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
      } else {
        const x = wrap(h1 * W + now * (70 + h3 * 70), W, 8), y = wrap(h2 * H + now * (25 + h3 * 25) + Math.sin(now * 2 + i) * 12, H, 8);
        ctx.save(); ctx.globalAlpha = 0.85 * f; ctx.translate(x, y); ctx.rotate(now * 3 + i);
        ctx.fillStyle = AUTUMN[i % AUTUMN.length][0]; ctx.beginPath(); ctx.ellipse(0, 0, 4.5, 2.2, 0, 0, 7); ctx.fill(); ctx.restore();
      }
    }
  }
}
// covers a map (either one) in mist
function mapFog(c, w, h) {
  c.fillStyle = '#aebfb6'; c.fillRect(0, 0, w, h);
  for (let i = 0; i < 9; i++) {
    const r = w * (0.2 + hash(i, 3, 321) * 0.2), x = hash(i, 1, 321) * w + Math.sin(performance.now() / 2500 + i) * w * 0.06, y = hash(i, 2, 321) * h;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(232,240,235,0.75)'); g.addColorStop(1, 'rgba(232,240,235,0)');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
  }
}

// ---------- weather ----------
// Every STORM_EVERY-th day a storm rolls in at dawn and lasts STORM_LEN seconds (it was a whole day and night;
// the owner found that too long). It's regional:
// it hits the biome (direction from home) you're standing in at dawn, and only that biome. Home's
// core and the other three biomes stay calm, so you can walk out of it.
//   N ❄️ Blizzard:     -25% speed on land, water freezes (no swim boost), white-out haze. Wolverines.
//   E ⛈️ Thunderstorm: telegraphed lightning (40) that sets trees ablaze. Bears.
//   S 🌫️ Flood & fog:  the river swells 2 cells each side, thick fog, dam healing halved. Gators.
//   W 🌬️ Windstorm:    wind shoves you around, the workers' loads leak 1%/s, trees blow over (30). Raccoons.
const STORM_EVERY = 7, STORM_LEN = 60;
const STORMS = {
  N: { ic: '❄️', nm: 'Blizzard', where: 'the snowy north', foe: 'wolverine' },
  E: { ic: '⛈️', nm: 'Thunderstorm', where: 'the eastern pines', foe: 'bear' },
  S: { ic: '🌫️', nm: 'Flood & Fog', where: 'the southern marsh', foe: 'gator' },
  W: { ic: '🌬️', nm: 'Windstorm', where: 'the autumn west', foe: 'raccoon' },
};
// storm foes, next to the regulars (brown wolf 150 HP / 20 bite, zombie 220 / 6, eagle 300 / 80, hunter 420 / 40):
const BEAST = {
  wolverine: { ic: '🦡', hp: 360, dmg: 8,  cd: ATK_CD, sp: FAST_SP, aggro: 600, r: 12, every: 35 }, // fast, relentless nibbles
  bear:      { ic: '🐻', hp: 1200, dmg: 35, cd: ATK_CD, sp: SLOW_SP, aggro: 520, r: 22, every: 55 }, // the tankiest foe (no knockback any more)
  gator:     { ic: '🐊', hp: 600, dmg: 30, cd: 4,   sp: SLOW_SP, aggro: 420, r: 16, every: 12 }, // lurks underwater, grabs swimmers
  raccoon:   { ic: '🦝', hp: 180, dmg: 0,  cd: 0,   sp: FAST_SP, aggro: 900, r: 11, every: 30 }, // steals wood and runs
};
const beasts = [], strikes = [], fires = new Map(), topples = [];
let stormSpawnCd = 4, stormNext = 3, windA = Math.random() * 7, windTo = windA, windCd = 0, flash = 0, stormHud = '';
function stormRamp() { return state.storm ? Math.max(0, Math.min(1, (STORM_LEN - state.storm.t) / 6, state.storm.t / 6)) : 0; }
// how hard the storm hits a cell: 0 outside its biome or near home, 1 deep inside
function stormCell(cx, cy) {
  if (!state.storm) return 0;
  const b = biome(cx, cy), d = Math.hypot(cx, cy);
  const w = b.dir[state.storm.k] * Math.max(0, Math.min(1, (d - 10) / 20));
  return Math.max(0, Math.min(1, (w - 0.35) / 0.35)) * stormRamp();
}
function stormAt(x, y) { return state.storm ? stormCell(Math.floor(x / CELL), Math.floor(y / CELL)) : 0; }
function stormIs(k) { return !!state.storm && state.storm.k === k; }
function frozenAt(cx, cy) { return stormIs('N') && stormCell(cx, cy) > 0.5; }
function floodAt(cx, cy) { return stormIs('S') && riverD(cx, cy) <= 3.5 && stormCell(cx, cy) > 0.4; }
// speed on land: snow drifts slow everyone
function stormSlow(x, y) { return stormIs('N') ? 1 - 0.25 * stormAt(x, y) : 1; }
// healing at a dam: the flood halves it
function floodHeal(x, y) { return stormIs('S') ? 1 - 0.5 * stormAt(x, y) : 1; }
const windV = () => [Math.cos(windA), Math.sin(windA)];
function startStorm(k) {
  if (!k) {
    const b = biome(Math.floor(player.x / CELL), Math.floor(player.y / CELL));
    k = ['N', 'E', 'S', 'W'].sort((p, q) => b.dir[q] - b.dir[p])[0];
  }
  state.storm = { k, t: STORM_LEN };
  stormSpawnCd = 3; stormNext = 2;
  const S = STORMS[k];
  shake = Math.max(shake, 6);
  save();
}
function endStorm() {
  if (!state.storm) return;
  const S = STORMS[state.storm.k];
  state.storm = null;
  for (const e of beasts) e.leaving = true;
  strikes.length = 0; topples.length = 0;
  save();
}
function spawnBeast(kind, x, y) {
  const B = BEAST[kind];
  const e = { kind, x, y, hx: x, hy: y, vx: 0, vy: 0, a: Math.random() * 7, walk: 0, hp: B.hp, mhp: B.hp, hurt: 0, biteCd: 1, bite: 0, target: null, st: kind === 'gator' ? 'lurk' : 'hunt', loot: 0, alpha: 1 };
  beasts.push(e);
  return e;
}
// a pack (or one gator, or one bear) appears off-screen, deep in the storm
function stormSpawn() {
  const k = state.storm.k, kind = STORMS[k].foe, B = BEAST[kind], th = threatHere(); // more of them the farther out, never by family size
  const want = kind === 'bear' ? Math.min(3, 1 + Math.floor(th / 4)) : Math.min(kind === 'gator' ? 7 : 6, 3 + Math.floor(th / 2));
  const have = beasts.filter(e => e.kind === kind && !e.leaving && Math.hypot(e.x - player.x, e.y - player.y) < 1400).length;
  if (have >= want) return;
  const n = kind === 'gator' || kind === 'bear' ? 1 : Math.min(want - have, kind === 'raccoon' ? 3 : 4);
  for (let tries = 0; tries < 40; tries++) {
    const a = Math.random() * 7, dist = kind === 'gator' ? 380 + Math.random() * 400 : 700 + Math.random() * 250;
    const x = player.x + Math.cos(a) * dist, y = player.y + Math.sin(a) * dist, cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    if (stormCell(cx, cy) < 0.5 || isCliff(cx, cy) || inSafeZone(x, y) || damWithin(x, y, 120)) continue;
    if (kind === 'gator' ? !isWater(cx, cy) : isWater(cx, cy)) continue;
    for (let i = 0; i < n; i++) spawnBeast(kind, x + (Math.random() - .5) * 70, y + (Math.random() - .5) * 70);
    return;
  }
}
function updateStorm(dt) {
  flash = Math.max(0, flash - dt * 3);
  if (state.storm) {
    state.storm.t -= dt;
    if (state.storm.t <= 0) endStorm();
  }
  const I = stormAt(player.x, player.y), k = state.storm && state.storm.k; // (0 with no storm)
  if (I > 0.4 && state.ventured && (stormSpawnCd -= dt) <= 0) { stormSpawnCd = BEAST[STORMS[k].foe].every; stormSpawn(); }
  // ⛈️ lightning: a glowing circle, then the bolt
  if (k === 'E' && I > 0.3 && (stormNext -= dt) <= 0) {
    stormNext = 2.2 + Math.random() * 1.8;
    const tg = beaverTargets().filter(t => Math.hypot(t.x - player.x, t.y - player.y) < 400);
    for (let tries = 0; tries < 8; tries++) {
      const aim = Math.random() < 0.35 && tg.length ? tg[Math.floor(Math.random() * tg.length)] : null;
      const a = Math.random() * 7, r = aim ? Math.random() * 30 : 60 + Math.random() * 340;
      const x = (aim ? aim.x : player.x) + Math.cos(a) * r, y = (aim ? aim.y : player.y) + Math.sin(a) * r;
      if (stormAt(x, y) < 0.3 || inSafeZone(x, y)) continue;
      strikes.push({ x, y, t: 0 }); break;
    }
  }
  for (let i = strikes.length - 1; i >= 0; i--) {
    const s = strikes[i]; s.t += dt;
    if (s.t >= 1 && !s.hit) {
      s.hit = true; flash = 1;
      if (Math.hypot(s.x - player.x, s.y - player.y) < 900) shake = Math.max(shake, 8);
      for (const t of beaverTargets()) if (Math.hypot(t.x - s.x, t.y - s.y) < 50) hurtBeaver(t, 40);
      for (const f of foesNear(s.x, s.y, 50)) hitFoe(f, 60, null);
      const tr = nearbyTrees(s.x, s.y, 60)[0];
      if (tr) igniteTree(tr);
      for (let j = 0; j < 20; j++) { const a = Math.random() * 7, v = 60 + Math.random() * 180; parts.push({ x: s.x, y: s.y - 6, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, life: 0.4 + Math.random() * 0.3, t: 0, c: j % 2 ? '#fff6b0' : '#9fd8ff', s: 3 }); }
    }
    if (s.t > 1.3) strikes.splice(i, 1);
  }
  // 🔥 burning trees: they burn down (no wood) and can catch the trees next to them
  for (const [key, f] of fires) {
    f.t += dt;
    if (Math.random() < 0.5) parts.push({ x: f.x + (Math.random() - .5) * 26, y: f.y - 20 - Math.random() * 30, vx: (Math.random() - .5) * 20, vy: -60, life: 0.5, t: 0, c: Math.random() < 0.3 ? '#555' : Math.random() < 0.5 ? '#ff8a3d' : '#ffe14d', s: 3 + Math.random() * 3 });
    if (f.t > 2.5 && !f.spread) {
      f.spread = true;
      if (fires.size < 24) for (const n of nearbyTrees(f.x, f.y, CELL * 1.5)) if (!fires.has(n.key) && Math.random() < 0.3) igniteTree(n);
    }
    if ((f.hurtCd = (f.hurtCd || 0) - dt) <= 0) { f.hurtCd = 0.5; for (const t of beaverTargets()) if (Math.hypot(t.x - f.x, t.y - f.y) < 34) hurtBeaver(t, 5); }
    if (f.t >= 5) {
      fires.delete(key);
      if (!state.felled.has(key)) { state.felled.add(key); hp.delete(key); }
      for (let j = 0; j < 14; j++) chip(f.x + (Math.random() - .5) * 30, f.y - Math.random() * 20, j % 2 ? '#333' : '#6b4423');
    }
  }
  // 🌬️ wind: shoves you, leaks the workers' loads, blows trees over
  if (k === 'W') {
    if ((windCd -= dt) <= 0) { windCd = 14 + Math.random() * 8; windTo = windA + (Math.random() - .5) * 2.6; }
    windA += (windTo - windA) * Math.min(1, dt * 0.6);
    const [wx, wy] = windV();
    if (I > 0 && !inSafeZone(player.x, player.y)) {
      moveCollide(player, player.x + wx * 80 * I * dt, player.y + wy * 80 * I * dt, 16);
    }
    // everything the workers carry leaks
    for (const b of buddies) if (b.carry > 0 && !inSafeZone(b.x, b.y)) b.carry -= b.carry * 0.01 * stormAt(b.x, b.y) * dt;
    if (I > 0.3 && (stormNext -= dt) <= 0) {
      stormNext = 2.5 + Math.random() * 2.5;
      const cand = nearbyTrees(player.x, player.y, 340).filter(t => t.t >= 1 && !fires.has(t.key) && !topples.some(o => o.tr.key === t.key) && stormAt(t.x, t.y) > 0.3);
      if (cand.length) { const tr = cand[Math.floor(Math.random() * cand.length)]; topples.push({ tr, t: 0, dir: wx >= 0 ? 1 : -1 }); }
    }
  }
  for (let i = topples.length - 1; i >= 0; i--) {
    const o = topples[i]; o.t += dt;
    if (o.t < 1.2) continue;
    topples.splice(i, 1);
    const tr = o.tr;
    if (state.felled.has(tr.key)) continue;
    state.felled.add(tr.key); hp.delete(tr.key);
    falling.push({ ...tr, dir: o.dir, t0: now, storm: true });
    const L = TYPES[tr.t].r * 2.2;
    for (const t of beaverTargets()) {
      const dx = (t.x - tr.x) * o.dir, dy = t.y - tr.y;
      if (dx > -10 && dx < L && Math.abs(dy) < 30) hurtBeaver(t, 30);
    }
    if (Math.hypot(tr.x - player.x, tr.y - player.y) < 600) shake = Math.max(shake, 5);
  }
  updateBeasts(dt);
  // HUD badge
  let txt = '';
  if (state.storm) {
    const S = STORMS[state.storm.k];
    txt = `${S.ic} ${S.nm} in ${S.where} · ${fmtT(state.storm.t)}${I > 0.05 ? ' · YOU\'RE IN IT' : ''}`;
  } else {
    const left = STORM_EVERY - (state.day % STORM_EVERY);
    if (WEATHER_ON && left <= 2) txt = `🌩️ Storm ${left === 1 ? 'tomorrow' : 'in 2 days'} (hits whichever biome you're in)`;
  }
  if (txt !== stormHud) {
    stormHud = txt;
    const el = document.getElementById('storm');
    el.textContent = txt; el.classList.toggle('hidden', !txt); el.classList.toggle('in', I > 0.05);
  }
}
function igniteTree(t) {
  if (fires.has(t.key) || state.felled.has(t.key)) return;
  fires.set(t.key, { x: t.x, y: t.y, t: 0 });
}
// ---------- storm foes ----------
const lurking = e => e.kind === 'gator' && e.st === 'lurk'; // a gator under the water: only its eyes show, and nothing can reach it
function hitBeast(e, amt) {
  if (lurking(e)) return; // underwater: can't be reached
  e.hp -= amt; e.hurt = 0.18; e.taken = (e.taken || 0) + amt;
  floatText(e.x, e.y - 34, '-' + fmt(amt), '#ffd0a0', 13);
  for (let i = 0; i < 2; i++) chip(e.x, e.y - 8, e.kind === 'gator' ? '#4f6b3a' : '#6b4a2a');
  if (e.hp > 0) return;
  beasts.splice(beasts.indexOf(e), 1); tally();
  if (e.hold) release(e);
  for (let i = 0; i < 14; i++) chip(e.x + (Math.random() - .5) * 30, e.y - Math.random() * 14, i % 2 ? '#8b5a2b' : '#4a2c14');
  if (e.loot > 0) {
    const back = Math.round(e.loot * 1.5);
    state.wood += back;
    floatText(e.x, e.y - 50, `🦝 caught! +${fmt(back)} 🪵 back to the stash (+50%)`, '#7fffa0', 17);
  }
  refreshUI();
}
function release(e) {
  e.hold = null; e.st = 'rest'; e.restT = 3; e.biteCd = BEAST.gator.cd;
}
const wetAt = (x, y) => isWater(Math.floor(x / CELL), Math.floor(y / CELL)); // water, frozen or not (inWaterAt says no to ice)
function updateBeasts(dt) {
  if (!beasts.length) return;
  const targets = beaverTargets();
  for (let i = beasts.length - 1; i >= 0; i--) {
    const e = beasts[i], B = BEAST[e.kind];
    e.biteCd -= dt; e.bite = Math.max(0, e.bite - dt * 4); e.hurt = Math.max(0, e.hurt - dt);
    const pd = Math.hypot(e.x - player.x, e.y - player.y);
    if (pd > 1900) { beasts.splice(i, 1); continue; }
    let tx = e.hx, ty = e.hy, sp = B.sp * 0.5;
    if (e.leaving) { // storm's over: off they go
      if (e.hold) release(e);
      e.alpha -= dt * 0.4;
      if (e.alpha <= 0) { beasts.splice(i, 1); continue; }
      tx = e.x + (e.x - player.x); ty = e.y + (e.y - player.y); sp = B.sp;
    } else if (e.kind === 'gator') {
      // lurks underwater; surfaces only to grab a swimmer, holds on, then rests on the surface (vulnerable)
      if (e.st === 'rest') { e.restT -= dt; sp = 0; if (e.restT <= 0) { e.st = 'lurk'; e.taken = 0; } }
      else if (e.st === 'grab') {
        const t = e.hold, alive = t && (t === player || buddies.includes(t));
        e.holdT += dt; sp = 0;
        if (!alive || e.taken >= 120 || e.holdT > (t === player ? 2 : 8) || inSafeZone(e.x, e.y)) { if (alive && e.taken >= 120) floatText(e.x, e.y - 40, '🐊 lets go!', '#fff3a0', 15); release(e); }
        else {
          t.x = e.x + Math.cos(e.a) * 18; t.y = e.y + Math.sin(e.a) * 18;
          if (t !== player) { e.dps = (e.dps || 0) + 6 * dt; if (e.dps >= 3) { hurtBeaver(t, Math.floor(e.dps), e); e.dps -= Math.floor(e.dps); } }
        }
      } else {
        // locked, until its prey leaves the water; swimmers only
        if (!e.target || !targets.includes(e.target) || !wetAt(e.target.x, e.target.y)) e.target = nearestTarget(targets, e.x, e.y, B.aggro * hushX(), t => wetAt(t.x, t.y));
        if (e.target) {
          tx = e.target.x; ty = e.target.y; sp = B.sp;
          if (Math.hypot(tx - e.x, ty - e.y) < 30 && e.biteCd <= 0 && !inSafeZone(tx, ty)) {
            e.st = 'grab'; e.hold = e.target; e.holdT = 0; e.taken = 0; e.bite = 1;
            hurtBeaver(e.target, e.target === player ? B.dmg : 10, e); // you take the full bite; a kit takes 10, then 6 a second while held (up to 8s to rescue it)
            floatText(e.x, e.y - 44, e.target === player ? '🐊 CHOMP! Got you!' : '🐊 A gator grabbed a kit! Help!', '#ff8a6b', 17);
            shake = Math.max(shake, 5);
          }
        } else { e.walk += dt; tx = e.hx + Math.cos(e.walk * 0.3) * 120; ty = e.hy + Math.sin(e.walk * 0.4) * 120; }
      }
    } else if (e.kind === 'raccoon') {
      // sneak up on the nearest beaver carrying wood (failing that, a dam's stash), grab some, run for the trees
      if (e.st === 'flee') {
        tx = e.x + (e.x - player.x); ty = e.y + (e.y - player.y); sp = B.sp;
        if (pd > 1150) { beasts.splice(i, 1); floatText(player.x, player.y - 70, `🦝 A raccoon got away with ${fmt(e.loot)} 🪵`, '#ff8a6b', 15); continue; }
      } else {
        let goal = nearestTarget(buddies, e.x, e.y, B.aggro * hushX(), b => b.carry > 5 && !inSafeZone(b.x, b.y));
        const dm = nearestDam(e.x, e.y);
        if (!goal && state.wood > 50 && Math.hypot(dm.x - e.x, dm.y - e.y) < 1500) goal = dm;
        if (goal) {
          sp = B.sp * 0.85;
          if (goal === dm) {
            const a = Math.atan2(e.y - dm.y, e.x - dm.x); tx = dm.x + Math.cos(a) * (dm.r + 10); ty = dm.y + Math.sin(a) * (dm.r + 10);
            if (Math.hypot(tx - e.x, ty - e.y) < 26) { const take = Math.min(600, Math.round(state.wood * 0.03)); state.wood -= take; e.loot = take; e.st = 'flee'; floatText(e.x, e.y - 40, `🦝 Stole ${fmt(take)} 🪵 from the stash!`, '#ff8a6b', 16); refreshUI(); }
          } else {
            tx = goal.x; ty = goal.y;
            if (Math.hypot(tx - e.x, ty - e.y) < 26) {
              const take = Math.min(goal.carry, Math.max(5, goal.carry * 0.5)); goal.carry -= take; e.loot = take;
              e.st = 'flee'; floatText(e.x, e.y - 40, `🦝 Snatched ${fmt(e.loot)} 🪵!`, '#ff8a6b', 16);
            }
          }
        }
      }
    } else { // wolverines and bears hunt beavers, but won't follow them out of the storm
      if (!e.target || !targets.includes(e.target)) e.target = nearestTarget(targets, e.x, e.y, B.aggro * hushX(), t => stormAt(t.x, t.y) > 0.05);
      if (e.target) {
        tx = e.target.x; ty = e.target.y; sp = B.sp;
        if (Math.hypot(tx - e.x, ty - e.y) < B.r + 16 && e.biteCd <= 0) {
          e.biteCd = B.cd; e.bite = 1; hurtBeaver(e.target, B.dmg, e);
        }
      } else { e.walk += dt * 0.2; tx = e.hx + Math.cos(e.walk + i) * 150; ty = e.hy + Math.sin(e.walk + i) * 150; }
    }
    // move
    const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy) || 1, go = d > 6 ? sp : 0;
    e.vx += (dx / d * go - e.vx) * Math.min(1, dt * 5); e.vy += (dy / d * go - e.vy) * Math.min(1, dt * 5);
    const wade = e.kind === 'gator' ? 1 : inWaterAt(e.x, e.y) ? 0.6 : 1;
    const nx = e.x + e.vx * wade * dt, ny = e.y + e.vy * wade * dt;
    if (e.kind === 'gator') { if (wetAt(nx, ny)) { e.x = nx; e.y = ny; } else { e.vx *= -0.3; e.vy *= -0.3; } }
    else moveCollide(e, nx, ny, B.r);
    if (!e.leaving && e.st !== 'grab') pushOutOfZones(e, B.r + 4);
    const v = Math.hypot(e.vx, e.vy);
    e.moving = v > 8;
    if (e.st !== 'grab' && e.st !== 'flee' && facePrey(e, dt)) { if (e.moving) e.walk += dt * v * 0.08; } else if (e.moving && e.st !== 'grab') { e.a = Math.atan2(e.vy, e.vx); e.walk += dt * v * 0.08; }
  }
}
const BEAST_LOOK = { wolverine: ['#3a2a1e', '#2a1d14', '#c89a5a', 1], bear: ['#6b4423', '#4a2c14', '#8b5a2b', 1.75], raccoon: ['#8d8d92', '#5d5d62', '#d8d8d8', 0.9] }; // body, dark, accent, scale
function drawBeast(e) {
  ctx.save(); ctx.globalAlpha = Math.max(0, e.alpha);
  ctx.translate(e.x, e.y);
  const B = BEAST[e.kind], st = Math.sin(e.walk) * (e.moving ? 4 : 0);
  if (lurking(e)) { // just eyes and a wake
    ctx.rotate(e.a);
    ctx.strokeStyle = 'rgba(220,240,255,0.5)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-34, -12); ctx.lineTo(6, 0); ctx.lineTo(-34, 12); ctx.stroke();
    ctx.fillStyle = '#4f6b3a'; ctx.beginPath(); ctx.ellipse(6, -5, 4, 3, 0, 0, 7); ctx.ellipse(6, 5, 4, 3, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffe14d'; ctx.beginPath(); ctx.arc(7, -5, 1.6, 0, 7); ctx.arc(7, 5, 1.6, 0, 7); ctx.fill();
    ctx.restore(); return;
  }
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(0, 6, B.r * 1.9, B.r * 0.7, 0, 0, 7); ctx.fill();
  ctx.translate(0, -5); ctx.rotate(e.a);
  if (e.hurt > 0) ctx.filter = 'brightness(1.8)';
  if (e.kind === 'gator') {
    const jaw = e.st === 'grab' ? 0.35 : e.bite * 0.4;
    ctx.fillStyle = '#3f5a2e';
    ctx.fillRect(-14 + st, -14, 7, 6); ctx.fillRect(-14 - st, 8, 7, 6); ctx.fillRect(8 - st, -14, 7, 6); ctx.fillRect(8 + st, 8, 7, 6);
    ctx.beginPath(); ctx.moveTo(-20, -6); ctx.quadraticCurveTo(-44, Math.sin(e.walk) * 6, -58, 0); ctx.quadraticCurveTo(-44, Math.sin(e.walk) * 6 + 4, -20, 6); ctx.fill();
    ctx.fillStyle = '#4f6b3a'; ctx.beginPath(); ctx.ellipse(-2, 0, 24, 11, 0, 0, 7); ctx.fill();
    ctx.save(); ctx.translate(20, 0);
    ctx.rotate(-jaw); ctx.fillStyle = '#4f6b3a'; ctx.beginPath(); ctx.roundRect(0, -6, 24, 6, 3); ctx.fill(); ctx.restore();
    ctx.save(); ctx.translate(20, 0); ctx.rotate(jaw); ctx.fillStyle = '#5d7a45'; ctx.beginPath(); ctx.roundRect(0, 0, 24, 6, 3); ctx.fill(); ctx.restore();
    ctx.fillStyle = '#2f4422'; for (let k = -3; k <= 2; k++) { ctx.beginPath(); ctx.arc(k * 6, 0, 2, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#ffe14d'; ctx.beginPath(); ctx.arc(20, -6, 2.2, 0, 7); ctx.arc(20, 6, 2.2, 0, 7); ctx.fill();
  } else {
    const [body, dark, accent, s] = BEAST_LOOK[e.kind];
    ctx.scale(s, s);
    ctx.fillStyle = dark;
    ctx.fillRect(-12 + st, -10, 6, 4); ctx.fillRect(-12 - st, 6, 6, 4); ctx.fillRect(6 - st, -10, 6, 4); ctx.fillRect(6 + st, 6, 6, 4);
    if (e.kind === 'raccoon') { // ringed tail
      for (let k = 0; k < 4; k++) { ctx.fillStyle = k % 2 ? '#3b3b3e' : '#a8a8ad'; ctx.beginPath(); ctx.ellipse(-16 - k * 5, Math.sin(e.walk * 0.5) * 2, 3.5, 4.5, 0, 0, 7); ctx.fill(); }
    } else { ctx.fillStyle = body; ctx.beginPath(); ctx.ellipse(-16, 0, e.kind === 'bear' ? 4 : 8, e.kind === 'bear' ? 3 : 4, 0, 0, 7); ctx.fill(); }
    ctx.fillStyle = body; ctx.beginPath(); ctx.ellipse(0, 0, 15, 10, 0, 0, 7); ctx.fill();
    if (e.kind === 'wolverine') { ctx.fillStyle = accent; ctx.beginPath(); ctx.ellipse(-2, -7, 11, 2, 0, 0, 7); ctx.ellipse(-2, 7, 11, 2, 0, 0, 7); ctx.fill(); }
    ctx.fillStyle = body; ctx.beginPath(); ctx.arc(15 + e.bite * 4, 0, 8, 0, 7); ctx.fill();
    ctx.fillStyle = dark; ctx.beginPath(); ctx.arc(12, -7, 3, 0, 7); ctx.arc(12, 7, 3, 0, 7); ctx.fill();
    if (e.kind === 'raccoon') { ctx.fillStyle = '#222'; ctx.fillRect(15, -6, 5, 12); ctx.fillStyle = '#eee'; ctx.beginPath(); ctx.arc(22, 0, 3, 0, 7); ctx.fill(); }
    else { ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(22 + e.bite * 4, 0, 3.5, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(24 + e.bite * 4, 0, 1.6, 0, 7); ctx.fill();
    if (e.kind === 'raccoon' && e.loot > 0) { ctx.fillStyle = '#c2a06a'; ctx.beginPath(); ctx.arc(-4, 0, 7, 0, 7); ctx.fill(); ctx.fillStyle = '#8b5a2b'; ctx.fillRect(-8, -2, 8, 3); }
  }
  ctx.filter = 'none';
  ctx.restore();
  if (e.hp < e.mhp) {
    const w = Math.max(30, B.r * 2.4), y = e.y - B.r * 1.4 - 22;
    ctx.fillStyle = '#0008'; ctx.fillRect(e.x - w / 2, y, w, 4);
    ctx.fillStyle = '#ffb347'; ctx.fillRect(e.x - w / 2, y, w * Math.max(0, e.hp) / e.mhp, 4);
  }
  if (e.kind === 'raccoon' && e.loot > 0) {
    ctx.font = '900 11px Trebuchet MS, sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = '#3b2412';
    const l = `🪵${fmt(e.loot)}`; outText(l, e.x, e.y - 30, '#ffd98a');
  }
}
// world-space storm marks: ice and floods on the ground, lightning circles, fires, toppling-tree warnings
function drawStormGround(c0x, c1x, c0y, c1y) {
  if (!state.storm) return;
  const k = state.storm.k;
  if (k === 'N' || k === 'S') for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) {
    if (k === 'N') {
      if (!isWater(cx, cy) || !frozenAt(cx, cy)) continue;
      ctx.fillStyle = `rgba(226,240,250,${0.85 * Math.min(1, stormCell(cx, cy) * 1.5)})`;
      ctx.fillRect(cx * CELL - 0.5, cy * CELL - 0.5, CELL + 1, CELL + 1);
      if (hash(cx, cy, 71) < 0.3) { ctx.strokeStyle = 'rgba(150,180,200,0.6)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(cx * CELL + 10, cy * CELL + 14); ctx.lineTo(cx * CELL + 30, cy * CELL + 30); ctx.lineTo(cx * CELL + 44, cy * CELL + 26); ctx.stroke(); }
    } else if (floodAt(cx, cy) && riverD(cx, cy) > RIVER_W) {
      ctx.fillStyle = 'rgba(80,130,150,0.85)';
      ctx.beginPath(); ctx.roundRect(cx * CELL - 4, cy * CELL - 4, CELL + 8, CELL + 8, 16); ctx.fill();
    }
  }
}
function drawStormFx() {
  for (const s of strikes) {
    if (s.t < 1) {
      const k = s.t;
      ctx.fillStyle = `rgba(255,240,140,${0.12 + k * 0.25})`; ctx.strokeStyle = `rgba(255,250,200,${0.5 + k * 0.5})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(s.x, s.y, 50, 0, 7); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(s.x, s.y, 50 * (1 - k), 0, 7); ctx.stroke();
    } else { // the bolt
      const a = 1 - (s.t - 1) / 0.3;
      ctx.strokeStyle = `rgba(255,255,230,${a})`; ctx.lineWidth = 5; ctx.beginPath();
      let x = s.x + (hash(s.x | 0, s.y | 0, 1) - 0.5) * 80, y = s.y - 700; ctx.moveTo(x, y);
      for (let j = 1; j <= 10; j++) { x = s.x + (j < 10 ? (hash(j, s.x | 0, 2) - 0.5) * 60 : 0); y = s.y - 700 + j * 70; ctx.lineTo(x, y); }
      ctx.stroke(); ctx.lineWidth = 2; ctx.strokeStyle = `rgba(160,210,255,${a})`; ctx.stroke();
    }
  }
  for (const [, f] of fires) {
    const fl = 0.8 + Math.sin(now * 20 + f.x) * 0.2;
    ctx.fillStyle = 'rgba(255,120,30,0.35)'; ctx.beginPath(); ctx.arc(f.x, f.y - 30, 34 * fl, 0, 7); ctx.fill();
    ctx.fillStyle = '#ff8a3d'; ctx.beginPath(); ctx.ellipse(f.x, f.y - 34, 14 * fl, 26 * fl, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffe14d'; ctx.beginPath(); ctx.ellipse(f.x, f.y - 26, 7 * fl, 14 * fl, 0, 0, 7); ctx.fill();
  }
  for (const o of topples) { // the shadow of where it'll land
    const L = TYPES[o.tr.t].r * 2.2, p = Math.min(1, o.t / 1.2);
    ctx.fillStyle = `rgba(120,20,10,${0.15 + p * 0.3})`; ctx.strokeStyle = `rgba(255,120,90,${0.5 + p * 0.5})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(o.dir > 0 ? o.tr.x - 10 : o.tr.x - L, o.tr.y - 30, L + 10, 60, 14); ctx.fill(); ctx.stroke();
    // the tree sways
    const sw = Math.sin(now * 18) * 3 * p;
    ctx.fillStyle = '#fff3dc'; ctx.font = '900 12px Trebuchet MS, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('⚠️', o.tr.x + sw, o.tr.y - TYPES[o.tr.t].r * 2 - 6);
  }
}
// screen-space weather: snow, rain, fog and leaves, thickest where the storm is
let stormFade = 0;
function drawStormSky() {
  const I = stormAt(player.x, player.y);
  stormFade += (I - stormFade) * 0.05;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (flash > 0 && stormIs('E')) { ctx.fillStyle = `rgba(255,255,240,${flash * 0.35 * Math.max(0.3, stormFade)})`; ctx.fillRect(0, 0, W, H); }
  const f = stormFade;
  if (f < 0.02 || !state.storm) return;
  const k = state.storm.k, R = Math.min(W, H);
  if (k === 'N' || k === 'S') { // white-out / fog: you only see what's close
    const col = k === 'N' ? '235,242,250' : '150,165,150';
    const g = ctx.createRadialGradient(W / 2, H / 2, R * (k === 'N' ? 0.28 : 0.2), W / 2, H / 2, R * 0.75);
    g.addColorStop(0, `rgba(${col},0)`); g.addColorStop(1, `rgba(${col},${(k === 'N' ? 0.85 : 0.93) * f})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  if (k === 'E') { ctx.fillStyle = `rgba(20,24,45,${0.3 * f})`; ctx.fillRect(0, 0, W, H); }
  const n = Math.round((k === 'S' ? 0 : 140) * f);
  const [wx, wy] = windV();
  for (let i = 0; i < n; i++) {
    const h1 = hash(i, 1, 301), h2 = hash(i, 2, 302), h3 = hash(i, 3, 303);
    if (k === 'N') { // snowflakes drifting down
      const x = ((h1 * W + now * (30 + h3 * 40) + Math.sin(now + i) * 20) % W + W) % W, y = ((h2 * H + now * (60 + h3 * 80)) % H + H) % H;
      ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.beginPath(); ctx.arc(x, y, 1.5 + h3 * 2.5, 0, 7); ctx.fill();
    } else if (k === 'E') { // rain streaks
      const x = ((h1 * W - now * 120) % W + W) % W, y = ((h2 * H + now * (700 + h3 * 300)) % H + H) % H;
      ctx.strokeStyle = 'rgba(170,200,255,0.45)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 5, y + 16); ctx.stroke();
    } else if (k === 'W') { // leaves flying with the wind
      const sp = 260 + h3 * 200, x = ((h1 * W + now * sp * wx) % W + W) % W, y = ((h2 * H + now * sp * wy + Math.sin(now * 3 + i) * 10) % H + H) % H;
      ctx.save(); ctx.translate(x, y); ctx.rotate(now * 6 + i);
      ctx.fillStyle = AUTUMN[i % AUTUMN.length][0]; ctx.beginPath(); ctx.ellipse(0, 0, 5, 2.5, 0, 0, 7); ctx.fill(); ctx.restore();
    }
  }
  if (k === 'W') { // a wind arrow so you know which way it's pushing
    ctx.save(); ctx.translate(W / 2, 196); ctx.rotate(windA); ctx.globalAlpha = 0.5 * f;
    ctx.fillStyle = '#fff3dc'; ctx.beginPath(); ctx.moveTo(26, 0); ctx.lineTo(4, -12); ctx.lineTo(4, -5); ctx.lineTo(-24, -5); ctx.lineTo(-24, 5); ctx.lineTo(4, 5); ctx.lineTo(4, 12); ctx.fill();
    ctx.restore();
  }
}


// ---------- wild females ----------
// WILD_N females wait out in the woods at a time, around YOU: each spawns MATE_NEAR to mateFar() cells from the
// player, in the emptiest quarter of the compass around the player
// (mateSide), so they sit on different sides. One you've left more than mateFar() + MATE_DROP cells behind is taken
// away and the top-up loop puts her back in the ring, so they keep up as you explore. Nobody appears or vanishes on
// screen. (History: they first spawned 14 to 22–60 cells around a random dam and never moved; then around a centre
// that only followed you after 40 cells, at random angles. The owner found them far away and all on one side.)
// Touch one and she follows you; any number can follow at once. Inside a dam ring each takes her own nest spot
// while there is spare population for her kit (nestRoom); one with no room goes back to the wild. After GESTATION each has LITTER kits (one) and wanders off.
// The ring is 45 to 65 m from you (a cell is 3 m), the same all game. The owner has pushed it out twice (it was 8-16
// cells, then 9.2 to 18.4-27.6 growing with each litter) and cut the wild ones to 3 at a time (was 4), to slow how
// fast a family grows. (Led ones were capped at 3, then 2; that cap is gone: see nestRoom.)
const WILD_N = 3, MATE_NEAR = 15, MATE_FAR = 65 / 3, MATE_DROP = 4.6;
// A female you pick up isn't replaced at once (the owner's rule): the next wild one appears MATE_RESPAWN seconds
// later. mateDebt holds one timer (secs left) for each place waiting, saved in the cookie as `fd`. A wild one moved
// nearer because you left her behind (MATE_DROP) is not a respawn and comes back at once.
// (MATE_RESPAWN and mateDebt are declared at the top of the file, beside `homes`: load() fills mateDebt, and it
// runs long before this line.)
const mateFar = () => MATE_FAR;
const mateSide = f => Math.floor(((Math.atan2(f.y - player.y, f.x - player.x) + Math.PI * 2.25) % (Math.PI * 2)) / (Math.PI / 2)); // 0 E, 1 S, 2 W, 3 N
const HILL_MAX = 110; // px: the tallest hill
const onScreen = (x, y, pad = 120) => {
  if (Math.abs(x - viewX()) >= VW() / 2 + pad) return false;
  const d = y - player.y, v = VH() / 2 + pad;
  return Math.abs(d) < v || (d >= v && d - HILL_MAX < v && d - hillH(x, y) < v); // (on a hill just below the screen, its top may be in view)
};
const leavers = [];
const byState = st => state.females.filter(f => f.st === st);
function spawnMate() {
  const far = mateFar();
  // the emptiest quarter around you (ties picked at random)
  const n = [0, 0, 0, 0]; for (const f of byState('wild')) n[mateSide(f)]++;
  const low = Math.min(...n), open = [0, 1, 2, 3].filter(q => n[q] === low), side = open[Math.floor(Math.random() * open.length)];
  for (let i = 0; i < 90; i++) {
    // the last tries take any direction, in case that quarter is all cliff or water
    const a = i < 60 ? (side - 0.5 + Math.random()) * Math.PI / 2 : Math.random() * Math.PI * 2, r = (MATE_NEAR + Math.random() * (far - MATE_NEAR)) * CELL;
    const x = player.x + Math.cos(a) * r, y = player.y + Math.sin(a) * r, cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    if (isCliff(cx, cy) || isWater(cx, cy) || treeAt(cx, cy) || inSafeZone(x, y) || onScreen(x, y)) continue;
    if (!state.ventured && Math.hypot(x, y) > zoneR() - CELL) continue; // while the safe zone stands she must be inside it: the player can't get out
    if (state.females.some(f => Math.hypot(f.x - x, f.y - y) < CELL * 6)) continue; // spread out
    state.females.push({ st: 'wild', x, y, t: 0 });
    return;
  }
}
const famRoom = () => popCap() - famSize();
const LITTER = 1; // kits a female has
// Spare population not already spoken for by a nest. A female can only nest while this covers her kit (the owner's
// rule: lead as many as you like, deposit only as many as you have room for); the rest go back to the wild.
const nestRoom = () => famRoom() - LITTER * byState('nest').length;
// NEST_OVER (2) females may nest past that and wait (the owner's rule): their kits start once room frees up
// (nestHasRoom holds their timers). Any more go back to the wild.
const NEST_OVER = 2;
// nests are served in order: each one needs room for her own kit on top of the ones ahead of her
function nestHasRoom(m) {
  const ahead = byState('nest').indexOf(m);
  return famRoom() - LITTER * Math.max(0, ahead) >= LITTER;
}
// WHERE THE ONES YOU LEAD WALK (the owner's, 2026-12-28; they trailed behind you, through the ranks): to your right and
// left, taking sides in turn, each on the nearest place to you there that is clear of every place in the formation (its
// places, not its beavers, so nobody shuffles when fighters or workers step out), of the giraffes and of each other.
// m.goal = [px ahead of you, px to your right] along heading(). Planned every 0.2s; one that is still clear is kept
// unless another is MATE_KEEP nearer.
const MATE_IN = 34, MATE_CLEAR = 27, MATE_ROOM = 40, MATE_KEEP = 20;
let matePlanT = 0;
function planMates(dt) {
  const led = byState('follow'); if (!led.length || napDam) return;
  if ((matePlanT -= dt) > 0 && led.every(m => m.goal)) return;
  matePlanT = 0.2;
  const ha = heading(), c = Math.cos(ha), n = Math.sin(ha), spots = [];
  const put = (x, y) => { x -= player.x; y -= player.y; spots.push([x * c + y * n, y * c - x * n]); }; // as [ahead, right]
  if (theFan) for (const p of theFan.pts) put(p.x, p.y);
  for (const b of buddies) if (b.following && !b.down && !b.mount && b.job !== 'worker' && b.job !== 'idle') { const [x, y] = escortSpot(b); put(x, y); }
  const tall = giraffes.filter(g => g.goal).map(g => [player.x - c * g.goal[0] - n * g.goal[1], player.y - n * g.goal[0] + c * g.goal[1]]);
  const clear = (f, w) => { // px to the nearest place in the formation (MATE_ROOM at most), 0 = no room here
    let near = MATE_ROOM; for (const [a, b] of spots) near = Math.min(near, Math.hypot(a - f, b - w));
    if (near < MATE_CLEAR) return 0;
    const x = player.x + c * f - n * w, y = player.y + n * f + c * w;
    return tall.some(([gx, gy]) => Math.abs(gx - x) < 58 && y > gy - 108 && y < gy + 22) ? 0 : near;
  };
  const base = (f, w) => Math.abs(w) + Math.abs(f) * 0.8, cost = (f, w) => { const q = clear(f, w); return q ? base(f, w) + (MATE_ROOM - q) * 6 : 1e9; }; // (a tight place counts as farther)
  for (const m of led) {
    if (!m.side) m.side = led.reduce((t, o) => t + (o.side || 0), 0) > 0 ? -1 : 1; // the side with fewer
    let best = null, bs = m.goal && m.goal[1] * m.side > 0 ? cost(m.goal[0], m.goal[1]) - MATE_KEEP : 1e9;
    if (bs < 1e8) best = m.goal; else bs = 1e9;
    for (let w = MATE_IN; w < 460 && w < bs; w += 8) for (const f of [0, 8, -8, 16, -16, 24, 32, 40]) {
      if (base(f, w) >= bs) continue;
      const v = cost(f, w * m.side); if (v < bs) { bs = v; best = [f, w * m.side]; }
    }
    m.goal = best || [0, 460 * m.side];
    spots.push(m.goal);
  }
}
function updateMate(dt) {
  // a wild one you've left far behind is taken away (the loop below puts her back near you), unless you can see her
  const lim = (mateFar() + MATE_DROP) * CELL;
  state.females = state.females.filter(f => f.st !== 'wild' || Math.hypot(f.x - player.x, f.y - player.y) <= lim || onScreen(f.x, f.y));
  for (let i = mateDebt.length - 1; i >= 0; i--) if ((mateDebt[i] -= dt) <= 0) mateDebt.splice(i, 1);
  let wild = byState('wild').length + mateDebt.length; // a place whose timer is running stays empty
  while (wild++ < WILD_N) spawnMate();
  planMates(dt);
  for (const m of state.females.slice()) {
    m.a = m.a || 0; m.walk = m.walk || 0; m.chomp = 0; m.bow = true;
    const walking = m.moving; m.moving = false;
    m.heart = Math.max(0, (m.heart || 0) - dt);
    const pd = Math.hypot(player.x - m.x, player.y - m.y);
    if (m.st === 'wild') {
      m.a += Math.sin(now * 0.7 + m.x) * dt * 0.6;
      if (pd < 70) { // any number can follow (the owner's rule; it was 2): what limits them is room at the dam, see nestRoom
        m.st = 'follow'; m.heart = 2;
        mateDebt.push(MATE_RESPAWN); // her place in the wild stays empty for a while
        const n = byState('follow').length;
        floatText(m.x, m.y - 44, `♀ following (${n})`, '#ff9ecf', 17);
        refreshUI(); save();
      }
    } else if (m.st === 'follow') {
      // beside you (planMates); once you are in a dam she goes on in to its middle, however far out her place was
      const ha = heading(), c = Math.cos(ha), n = Math.sin(ha), [f, w] = m.goal || [0, 34];
      const at = holdKit({ x: player.x + c * f - n * w, y: player.y + n * f + c * w }); // (inside the safe zone while it stands)
      const [tx, ty] = napDam ? [napDam.x, napDam.y] : placeAt(at.x, at.y), lag = Math.min(1, Math.hypot(tx - m.x, ty - m.y) / 100);
      if (pd > 700) { m.x = tx; m.y = ty; m.nav = null; }
      m.moving = walking; // (followTo starts and stops at different distances, so it must know she was walking: without this she stood every other frame)
      followTo(m, tx, ty, MATE_SPEED * (pd > 350 ? 1.6 : 1) * (1 + 0.7 * lag), dt);
      if (!m.moving) m.a += angTo(m.a, ha) * Math.min(1, 6 * dt);
      holdKit(m);
      const home = damAt(m.x, m.y);
      if (home && damKey(home) === damKey(restDam()) && Math.hypot(m.x - home.x, m.y - home.y) < home.r - 10) { // (not in a dam you only walk past)
        if (nestRoom() + NEST_OVER * LITTER < LITTER) {
          // no spare population for her kit and NEST_OVER already waiting: she goes back to the wild (the owner's rule; for a
          // moment they kept following instead). She walks off like a mother after a birth; a new wild one appears.
          floatText(m.x, m.y - 40, '🦫 The dam is full: she heads back to the wild', '#ffd678', 14);
          walkOff(m, Math.atan2(m.y - home.y, m.x - home.x));
          refreshUI(); save();
          break; // the list changed: carry on next frame
        }
        // her own nest spot: a row along the top of the dam's logs
        const taken = byState('nest').length;
        m.slot = nestSlot(); m.st = 'nest'; m.t = 0;
        const room = nestHasRoom(m), quick = home.main && state.quick < QUICK_KITS && room;
        if (quick) { state.quick++; m.t = GESTATION; }
        floatText(home.x, home.y - 60 - taken * 22, room ? '🪺 nesting' : '🪺 waiting for room', '#ff9ecf', 20);
        refreshUI(); save();
      }
    } else if (m.st === 'nest') {
      // her place is at the dam you were last in; her time (m.t) runs on when that changes
      if (m.slot === undefined) m.slot = nestSlot();
      const rest = restDam(), [hx, hy] = nestSpot(rest, m.slot);
      if (strayed(m, rest)) { m.x = hx; m.y = hy; }
      const dx = hx - m.x, dy = hy - m.y, d = Math.hypot(dx, dy);
      if (d > 4) { const sp = Math.min(d / dt, 120); m.a = Math.atan2(dy, dx); m.x += dx / d * sp * dt; m.y += dy / d * sp * dt; m.moving = true; m.walk += dt * 10; }
      if (nestHasRoom(m)) m.t += dt;
      else if (now - (m.nag || -9) > 8 && pd < 400) { m.nag = now; floatText(m.x, m.y - 40, '🦫 No room! Grow the dam', '#7fd3ff', 15); }
      if (m.t >= GESTATION) birth(m);
    }
  }
}
function birth(m) {
  for (let i = 0; i < LITTER; i++) { newKit('idle', m.x + (LITTER > 1 ? (i - (LITTER - 1) / 2) * 32 : 0), m.y + 10); state.fam.idle++; }
  state.mates++;
  floatText(m.x, m.y - 50, LITTER > 1 ? `🍼 ${LITTER} KITS BORN!` : '🍼 A KIT IS BORN!', '#ffe08a', 24);
  for (let i = 0; i < 16; i++) chip(m.x + (Math.random() - .5) * 30, m.y - 10, i % 2 ? '#ff9ecf' : '#ffe08a');
  shake = Math.max(shake, 4);
  walkOff(m, Math.random() * 7);
  refreshUI(); save();
}
// she leaves the list of females and walks away from the dams, fading out (updateLeavers)
function walkOff(m, a) {
  leavers.push({ x: m.x, y: m.y, a, walk: 0, moving: true, chomp: 0, bow: true, t: 0 });
  state.females.splice(state.females.indexOf(m), 1);
}
function updateLeavers(dt) {
  for (let i = leavers.length - 1; i >= 0; i--) {
    const l = leavers[i]; l.t += dt;
    const nd = nearestDam(l.x, l.y), ang = Math.atan2(l.y - nd.y, l.x - nd.x); l.a = ang;
    l.x += Math.cos(ang) * 130 * dt; l.y += Math.sin(ang) * 130 * dt; l.walk += dt * 10;
    if (l.t > 4) leavers.splice(i, 1);
  }
}

// A melee foe FACES ITS PREY once it is close (within FACE_R px), whichever way it is being nudged. They used to face
// the way they moved: one standing in reach still drifts, pushed apart from its packmates, so a wolf could bite a
// warrior with its back to it (the owner saw this). Farther off it faces the way it runs. True when it turned.
const FACE_R = 70 * FIGHT_SZ;
function facePrey(e, dt) {
  const t = e.target;
  if (!t || e.leaving || Math.hypot(t.x - e.x, t.y - e.y) > FACE_R) return false;
  e.a += angTo(e.a, Math.atan2(t.y - e.y, t.x - e.x)) * Math.min(1, dt * 12);
  return true;
}
const WOLF_STEP = { run: WOLF_SPEED, list: wolves, gap: WOLF_GAP, rad: 12, pad: 14, push: 40, acc: 6, wade: WOLF_WADE, turn: 0, stride: 0.07, ok: o => !o.leaving, bite: biteBeaver };
// Where a wolf circling a shut dam goes next. The circle goes round the pond and its lily cove together, PROWL_OUT px
// outside both at any size of dam (the owner's, 2026-12-30: it was round the pond alone, and ran through the lilies).
// Each wolf has its own place on it (w.orbit), and all of them go round at the pace they walk. It runs along the
// circle toward its place, never straight across, and turns back where a dam next door closes the way. (The places used to go round
// faster than a wolf walks at a big dam, so the wolves cut the corner and pushed along the edge.)
const PROWL_OUT = 90, PROWL_SP = 0.6;
function prowlAt(w, d, dt) {
  const c = coveOf(d), off = c.r * 0.675; // (the cove reaches 1.35 of its radius past the ring, so the circle round both is centred half that toward it)
  const X = d.x + Math.cos(c.a) * off, Y = d.y + Math.sin(c.a) * off, R = d.r + off + PROWL_OUT;
  w.round = w.round || 1; w.orbit += w.round * dt * WOLF_SPEED * PROWL_SP * 0.8 / R;
  const a = Math.atan2(w.y - Y, w.x - X), most = Math.hypot(w.x - X, w.y - Y) < R - 40 ? 0.12 : 0.5; // (one right at the edge steps out first)
  const at = o => ({ x: X + Math.cos(o) * R, y: Y + Math.sin(o) * R }), left = angTo(a, w.orbit), way = left < 0 ? -1 : 1;
  let p = at(a + Math.max(-most, Math.min(most, left)));
  if (outOfDams(p, 50)) { // the dam next door is in the way: it turns and goes back round the open side
    const q = at(a - way * 0.5);
    if (!outOfDams(q, 50)) { p = q; w.round = -way; w.orbit = a - way * 0.6; }
  }
  return [p.x, p.y];
}
function updateWolves(dt) {
  if (!wolves.length) return;
  const targets = beaverTargets();
  for (let i = wolves.length - 1; i >= 0; i--) {
    const w = wolves[i];
    w.biteCd -= dt * frenzy(w); w.bite = Math.max(0, w.bite - dt * 4); w.hurt = Math.max(0, (w.hurt || 0) - dt);
    let tx, ty, sp = WOLF_SPEED;
    if (w.leaving) {
      const dx = w.x - player.x, dy = w.y - player.y, d = Math.hypot(dx, dy) || 1;
      tx = w.x + dx / d * 100; ty = w.y + dy / d * 100; sp = 200;
      // it fades out WOLF_GO seconds into the walk away, over WOLF_FADE (the owner's: a leaving wolf could get stuck
      // on a cliff and walk into it for ever, since it only went once it was 950px from you)
      w.leaveT = (w.leaveT || 0) + dt;
      if (d > 950 || w.leaveT >= WOLF_GO + WOLF_FADE) { wolves.splice(i, 1); continue; }
    } else {
      // hunt the closest exposed beaver
      const g = w.guard; // a guard only goes for beavers near the stranded kits, and lets go past its leash
      if (g && w.target && !roused(w) && Math.hypot(w.target.x - g.x, w.target.y - g.y) > RESCUE_LEASH) w.target = null;
      if (!w.target || !targets.includes(w.target)) w.target = null;
      if (!targets.length) w.tac = undefined; // (they went to ground: the pack circles again when they come out)
      const go = !w.target && !g && targets.length ? wolfCircle(w, targets, dt) : null;
      if (w.target) w.tac = 'in';
      else if (go) [tx, ty, sp] = go;
      else if (targets.length) { w.target = wolfPick(w, targets, g ? 1100 : Infinity, g && !roused(w) && (t => !(Math.hypot(t.x - g.x, t.y - g.y) > RESCUE_AGGRO * hushX()))); if (w.target) w.tac = 'in'; }
      // with a target meleeStep walks at it, stands in reach and bites; with none:
      if (w.target || go) { /* (meleeStep) */ }
      else if (g) { // circle the stranded kits
        w.orbit += dt * 0.6;
        tx = g.x + Math.cos(w.orbit) * 75 * w.wide; ty = g.y + Math.sin(w.orbit) * 75 * w.wide; sp = WOLF_SPEED * 0.45;
      } else {
        // nobody to eat: prowl around the edge of the dam's safe zone
        const pd = nearestDam(player.x, player.y);
        const nearDam = Math.hypot(player.x - pd.x, player.y - pd.y) < pd.r + 600;
        [tx, ty] = nearDam ? prowlAt(w, pd, dt) : [player.x, player.y];
        sp = WOLF_SPEED * PROWL_SP;
      }
    }
    meleeStep(w, dt, WOLF_STEP, tx, ty, sp);
    // wolves that fall far behind catch up from off-screen
    if (!w.leaving && !w.guard && Math.hypot(w.x - player.x, w.y - player.y) > 1400) {
      const a = Math.random() * 7; w.x = player.x + Math.cos(a) * 700; w.y = player.y + Math.sin(a) * 700;
    }
    // A wolf that is after someone but has got nowhere for WOLF_STUCK seconds (caught somehow, or its prey out of
    // reach behind cliffs) comes round from another side. One stuck wolf used to hold up the whole night: the next
    // pack only comes once every wolf of this one is dead.
    const after = w.target || (!w.tac && targets.length ? player : null); // (one still on its way to the family counts too)
    if (!w.leaving && !w.guard && after && Math.hypot(after.x - w.x, after.y - w.y) > MELEE + 30) {
      if ((w.stuckT = (w.stuckT || 0) + dt) >= WOLF_STUCK) {
        if (Math.hypot(w.x - (w.sx ?? w.x), w.y - (w.sy ?? w.y)) < 40 && w.sx !== undefined) {
          for (let i = 0; i < 12; i++) {
            const a = Math.random() * 7, x = player.x + Math.cos(a) * 700, y = player.y + Math.sin(a) * 700;
            if (!isCliff(Math.floor(x / CELL), Math.floor(y / CELL))) { w.x = x; w.y = y; break; }
          }
        }
        w.stuckT = 0; w.sx = w.x; w.sy = w.y;
      }
    } else { w.stuckT = 0; w.sx = undefined; }
  }
}

// `by` is whoever felled it and so gets the wood: a worker kit (its own load). With no `by` the wood is lost.
const NIGHT_WOOD = 2;
function fell(t, dir, chained, by, eaten) { // (eaten: crumbled by termites, so nothing falls)
  if (state.felled.has(t.key)) return;
  state.felled.add(t.key);
  if (hasNest(t)) popNest(t);
  hp.delete(t.key);
  const T = TYPES[t.t];
  if (by && !buddies.includes(by)) by = undefined; // died meanwhile
  const room = by ? Math.max(0, capOf(by) - by.carry) : 0;
  // The night's first reward (the owner's): a tree that comes down while it is night gives NIGHT_WOOD times its wood.
  // It is judged at this instant only, whenever the chopping was done: one felled a second after dawn gets nothing.
  const night = isNight(), wood = T.wood * (inGrove(t.x, t.y) ? GROVE_X : night ? NIGHT_WOOD : 1); // (a moonlit grove's trees give more still: see events)
  const gain = Math.min(room, wood);
  let spilled = wood - gain, shared = 0;
  if (by) by.carry += gain;
  // what the feller can't hold goes into the other workers' loads, wherever they are (nearest the tree first);
  // it is only dropped when every worker is full. A storm topple (no `by`) still loses all of it.
  if (by && spilled > 0) {
    const others = buddies.filter(o => o !== by && o.job === 'worker' && capOf(o) - (o.carry || 0) > 0)
      .sort((p, q) => Math.hypot(p.x - t.x, p.y - t.y) - Math.hypot(q.x - t.x, q.y - t.y));
    for (const o of others) {
      const g = Math.min(spilled, capOf(o) - (o.carry || 0));
      o.carry = (o.carry || 0) + g; spilled -= g; shared += g;
      if (spilled <= 0) break;
    }
  }
  state.felledCount++;
  if (!eaten) falling.push({ ...t, dir, t0: now, chained, by });
  if (gain + shared > 0) floatText(t.x, t.y - T.r * 2, '+' + fmt(Math.max(1, gain + shared)) + (night ? ' 🧺🌙' : ' 🧺'), chained ? '#ffb347' : '#ffe0b0', 13 + t.t * 3);
  if (!eaten) shake = Math.max(shake, 2 + t.t * 1.5);
}

function onFallLanded(f) {
  const T = TYPES[f.t], leafCol = treeLook(f).leaf; // leaves fly in the colour the tree wore
  for (let i = 0; i < 8 + f.t * 4; i++) chip(f.x + f.dir * T.r * 1.6 * Math.random(), f.y - Math.random() * 10, i % 2 ? '#8b5a2b' : T.name === 'Birch' ? '#e9e4d6' : leafCol);
  if (f.storm) return; // blown over by the wind: no TIMBER chain, no wood
  // TIMBER! domino
  if (Math.random() < timberChance()) {
    const cand = nearbyTrees(f.x + f.dir * CELL, f.y, CELL * 0.9).filter(t => t.t <= f.t + 1);
    if (cand.length) {
      fell(cand[0], f.dir, true, f.by);
    }
  }
}

function chip(x, y, c) {
  parts.push({ x, y, vx: (Math.random() - .5) * 160, vy: -Math.random() * 160 - 40, life: 0.6 + Math.random() * 0.4, t: 0, c, s: 2 + Math.random() * 3 });
}
// ---------- venture forth ----------
// The edge of the safe zone is a wall until the player chooses to cross it. Walking into it opens #venture: "Stay
// safe" closes the popup (it comes back after the player has stepped VENT_REARM px inside and returns), "Venture
// forth" sets state.ventured, which is what ends the zone (see the quiet woods). The game doesn't pause for it.
const VENT_PAD = 14, VENT_REARM = 50, ventEl = document.getElementById('venture');
let ventArmed = true;
const setVenture = open => ventEl.classList.toggle('hidden', !open);
function holdInZone() {
  if (state.ventured) return;
  const R = zoneR() - VENT_PAD, d = Math.hypot(player.x, player.y);
  if (d > R) { player.x *= R / d; player.y *= R / d; if (ventArmed && !FORMTEST) { ventArmed = false; setVenture(true); } }
  else if (d < R - VENT_REARM) { ventArmed = true; if (d < R - 2 * VENT_REARM) setVenture(false); }
}
function ventureForth() {
  setVenture(false); if (state.ventured) return;
  state.ventured = true;
  state.grace = GRACE_T; // threat 1's nuisances wait a day (see graced)
  rollDayWx(); // the first day out has its own roll
  floatText(player.x, player.y - 80, '⚠️ The safe zone is gone. Enemies roam now.', '#ffd0a0', 20);
  save();
}
document.getElementById('ventStay').onclick = () => setVenture(false);
document.getElementById('ventGo').onclick = ventureForth;

function floatText(x, y, s, c, size) { texts.push({ x, y, s, c, size: size || 16, t: 0 }); }

function moveCollide(e, nx, ny, rad) {
  e.x = nx; e.y = ny;
  cliffPush(e, rad);
  const near = nearbyTrees(e.x, e.y, rad + 20);
  let on = false; // (a foe squeezing past trunks, e.thru, does so until it stands clear of them all)
  for (const t of near) {
    const tr = TYPES[t.t].r * 0.4 + rad;
    const dx = e.x - t.x, dy = e.y - t.y, d = Math.hypot(dx, dy);
    if (e.thru && d < tr) on = true;
    else if (d < tr && d > 0.001) { e.x = t.x + dx / d * tr; e.y = t.y + dy / d * tr; }
  }
  if (e.thru && !on && now > e.thru) e.thru = 0;
  for (const q of huntList) { // a raven's trunk, a chest, a cage
    const tr = (q.rad || 12) + rad, dx = e.x - q.x, dy = e.y - q.y, d = Math.hypot(dx, dy);
    if (d < tr && d > 0.001) { e.x = q.x + dx / d * tr; e.y = q.y + dy / d * tr; }
  }
  cliffPush(e, rad);
}

// your own beaver: keys, a held mouse or the touch joystick. It only leads: no chopping, carrying or fighting.
function movePlayer(dt) {
  let mx = 0, my = 0;
  if (keys['w'] || keys['arrowup']) my -= 1;
  if (keys['s'] || keys['arrowdown']) my += 1;
  if (keys['a'] || keys['arrowleft']) mx -= 1;
  if (keys['d'] || keys['arrowright']) mx += 1;
  if (pointer) {
    const dx = pointer.touch ? pointer.x - pointer.ox : pointer.x - W / 2 + lead.x * ZOOM; // (a mouse steers from where you are drawn)
    const dy = pointer.touch ? pointer.y - pointer.oy : pointer.y - H / 2 + hillH(player.x, player.y) * ZOOM;
    const d = Math.hypot(dx, dy);
    if (d > (pointer.touch ? 8 : 20)) { mx = dx / d; my = dy / d; }
  }
  const ml = Math.hypot(mx, my);
  player.moving = ml > 0;
  playerIdle = player.moving ? 0 : playerIdle + dt;
  if (ml > 0) {
    mx /= ml; my /= ml;
    const inWater = inWaterAt(player.x, player.y);
    // no swimming speed in a canal while you're digging it (the owner's rule: digging must not be a fast way to travel)
    const slowDig = digging && canals.has(Math.floor(player.x / CELL) + ',' + Math.floor(player.y / CELL));
    const sp = SPEED * (slowDig ? 1 : inWater ? swimX() : stormSlow(player.x, player.y)) * coldSlow(player.x, player.y);
    if (inWater && Math.random() < dt * 14) parts.push({ x: player.x - mx * 18 + (Math.random() - .5) * 14, y: player.y - my * 18 + 4, vx: -mx * 40 + (Math.random() - .5) * 30, vy: -my * 40 - 30, life: 0.4, t: 0, c: 'rgba(220,240,255,0.8)', s: 3 }); // wake
    moveCollide(player, player.x + mx * sp * dt, player.y + my * sp * dt, 16);
    player.a = Math.atan2(my, mx);
    player.walk += dt * sp * 0.08;
  }
  holdInZone();
  state.px = player.x; state.py = player.y;
}
// wasps chase the beaver
function updateWasps(dt) {
  for (let i = wasps.length - 1; i >= 0; i--) {
    const w = wasps[i], age = now - w.born;
    if (age > WASP_LIFE) { wasps.splice(i, 1); continue; }
    w.ph += dt * 9;
    const leaving = age > WASP_LIFE - 1;
    let tx = player.x + Math.cos(w.ph * 0.7) * 18, ty = player.y - 10 + Math.sin(w.ph) * 18;
    if (leaving) { tx = w.x + (w.x - player.x); ty = w.y - 300; }
    if (hunt.item === 'wasp' && !leaving) { w.born = now - WASP_LIFE + 1; continue; }
    if (feared(w)) { [tx, ty] = fleeFrom(w); w.cd = Math.max(w.cd, 0.5); }
    const dx = tx - w.x, dy = ty - w.y, d = Math.hypot(dx, dy) || 1;
    const fz = frenzy(w), sp = w.sp * fz;
    w.vx += (dx / d * sp - w.vx) * Math.min(1, dt * 3);
    w.vy += (dy / d * sp - w.vy) * Math.min(1, dt * 3);
    w.x += w.vx * dt + Math.sin(w.ph * 2.3) * 0.8; w.y += w.vy * dt + Math.cos(w.ph * 1.9) * 0.8;
    // wasps can't get into the dam's safe zone either: they buzz around its edge
    pushOutOfZones(w, 10);
    w.cd -= dt * fz;
    if (!leaving && w.cd <= 0 && Math.hypot(w.x - player.x, w.y - (player.y - 6)) < 22) {
      w.cd = 1.1; hurtPlayer(WASP_DMG);
      if (!wasps.length) break; // fainted: swarm cleared
      w.vx = -w.vx * 1.5; w.vy = -w.vy * 1.5; // bounce off after stinging
    }
  }
}
const skipTree = b => { (b.skip || (b.skip = new Set())).add(b.target.key); b.target = null; }; // a worker gives up on its tree, and won't pick it again
// One worker's frame (the kit loop in update() sends it here, as it sends the other jobs to warriorAI, archerAI
// and demoAI). `fan` is this frame's work fan (workFan): the worker's spot, and the trees already claimed.
function workerAI(b, dt, fan) {
  const fromP = Math.hypot(b.x - player.x, b.y - player.y);
  const kcap = capOf(b);
  if (herding()) {
    // Defensive / Retreat: no chopping or hauling. Hold its place in the herd behind you; the farther it is from
    // its place the faster it runs (up to 2.5× a kit's pace). A load is kept, and stashed if you walk through a dam.
    b.target = null; b.hauling = false; b.back = false; b.meatT = null; // (no meat is fetched while herding either)
    if (fromP > 2400) rejoin(b, 200);
    const slot = fan.pts[fan.at.get(b)] || player;
    glide(b, slot.x, slot.y, fan.a + (slot.da || 0), dt, 2);
    return;
  }
  // full: waddle to the nearest dam and stash it there
  const haulSp = HAUL_SPEED[b.age || 0]; // its pace to the dam and back, by age
  if (b.carry >= kcap - 0.001 || (b.meat || 0) >= meatCap(b) || (b.hauling && (b.carry > 0 || b.meat > 0))) { // (full of wood or of meat)
    if (!b.hauling) { b.hauling = true; b.target = null; b.meatT = null; b.way = null; b.dry = false; b.fl = null; b.noFl = false; b.flT = 0; }
    if (b.carry > 0 && haulToFloat(b, haulSp, dt)) return; // wood goes into the nearest water that leads to a dam (floating wood)
    haulHome(b, haulSp, dt);
    return;
  }
  b.hauling = false; b.routeT = 0; b.way = null;
  // b.back: it has just dumped a load at a dam and is running back to the crew, at its age's return pace.
  // Otherwise a kit's pace, faster once it has fallen behind (catching up takes real time, so hauls do too)
  const wsp = b.back ? haulSp : KIT_SPEED; // at work: the slow base speed, flat
  // left very far behind (you fainted, or ran off): it turns up near you
  if (fromP > 2400) { rejoin(b, 200); b.target = null; }
  // its own spot in the fan in front of you: it chops what stands around that spot, and follows it as you move
  const slot = fan.pts[fan.at.get(b)] || player, ds = Math.hypot(slot.x - b.x, slot.y - b.y);
  if (b.back && ds < 90) b.back = false; // back with the crew: the return run is over
  // meat on the ground comes before trees (it spoils): one logger a pile, within the workers' leash of you. Not while
  // its tail blinks from a hit (it runs back to its spot, as it drops a tree)
  if (b.hitT > 0) b.meatT = null;
  else if (!b.meatT && meats.length && (b.meatPick = (b.meatPick || 0) - dt) <= 0) { b.meatPick = 0.25; b.meatT = meatFor(b, FAN_LEASH + fan.r); }
  if (b.meatT) {
    const m = b.meatT;
    if (m.by !== b || Math.hypot(m.x - player.x, m.y - player.y) > FAN_LEASH + fan.r) { if (m.by === b) m.by = null; b.meatT = null; }
    else {
      b.target = null; b.moving = false;
      if (Math.hypot(m.x - b.x, m.y - b.y) <= 16) takeMeat(b, m);
      else if (!kitWalk(b, m.x, m.y, wsp, dt, 8) || (b.meatGo += dt) > 15) { (m.no || (m.no = new Set())).add(b); m.by = null; b.meatT = null; } // can't get there: leave it to another
      return;
    }
  }
  if (b.target) {
    // drop a tree that's felled or that you've left far behind, and any tree while its tail still blinks from a hit (HIT_T)
    const tx = b.target.x - player.x, ty = b.target.y - player.y;
    if (state.felled.has(b.target.key) || b.hitT > 0 || Math.hypot(tx, ty) > FAN_LEASH + fan.r) { b.target = null; b.pickT = 0; } // look for the next one at once, no step back first
  }
  // (while you walk, a worker that's well out of place gets back to its spot before it starts another tree)
  if (!b.target && !(b.hitT > 0) && !(player.moving && ds > 90) && (b.pickT = (b.pickT || 0) - dt) <= 0) {
    b.pickT = 0.2 + Math.random() * 0.15;
    if (b.skip && b.skip.size > 40) b.skip.clear();
    // fill a crew before starting a fresh tree (the owner's, 2026-12-18): the nearest tree to its spot that is
    // already being chopped (a worker on it, or damage on it) and has room; failing that, the nearest untouched one.
    // (It was the other way round: the nearest tree nobody had, and only then a neighbour's, so a crew spread one
    // to a tree and felled nothing for a long time.)
    let best = null, bestA = 0, bs = 1e9;
    const ca = Math.cos(fan.a), sa = Math.sin(fan.a), behind = player.moving ? 0 : -0.33 * fan.r - FAN_BACK; // walking: only what's ahead. Standing: beside and a little behind you too
    for (const t of nearbyTrees(slot.x, slot.y, (fan.idle ? FAN_REACH_IDLE : FAN_REACH) + fan.pad)) {
      if ((b.skip && b.skip.has(t.key)) || !inZone(t.x, t.y)) continue; // (while the safe zone stands, only trees inside it)
      if ((t.x - player.x) * ca + (t.y - player.y) * sa < behind) continue;
      const n = fan.claim.get(t.key) || 0;
      if (n >= TREE_CREW[t.t]) continue;
      const sc = t.d + (n > 0 || hp.has(t.key) ? 0 : 1000);
      if (sc >= bs) continue;
      const a = treeSlot(b, t); // its place round the trunk (none: hemmed in by cliffs, or full)
      if (a !== null) { bs = sc; best = t; bestA = a; }
    }
    if (best) { b.target = best; b.treeA = bestA; b.stuck = 0; b.sx = b.x; b.sy = b.y; fan.claim.set(best.key, (fan.claim.get(best.key) || 0) + 1); }
  }
  // back from a dam with nothing in its paws: by water when that's quicker, to its tree or its fan spot
  if (b.back) {
    let gx = slot.x, gy = slot.y;
    if (b.target) { gx = b.target.x; gy = b.target.y; }
    if (backByWater(b, gx, gy, wsp, dt)) return;
  } else b.bWay = null;
  const walking = b.moving; // (for the smooth following below: was it walking last frame)
  b.moving = false;
  if (b.target) {
    // it stands at its own place round the trunk (treeSlot), on it, not near it
    const R = treeRing(b.target, b), gx = b.target.x + Math.cos(b.treeA) * R, gy = b.target.y + Math.sin(b.treeA) * R, want = 2, stop = 0.5;
    const d = Math.hypot(gx - b.x, gy - b.y);
    if (d > want) {
      if (!kitWalk(b, gx, gy, wsp, dt, stop)) skipTree(b); // walled in by cliffs
      // still stuck (path too long, squeezed by other kits)? give up on that tree
      b.stuck = (b.stuck || 0) + dt;
      if (b.stuck > 2.5) { if (b.target && Math.hypot(b.x - (b.sx || 0), b.y - (b.sy || 0)) < 25) skipTree(b); b.stuck = 0; b.sx = b.x; b.sy = b.y; }
    } else {
      b.back = false; b.a = Math.atan2(b.target.y - b.y, b.target.x - b.x);
      b.chompT -= dt;
      if (b.chompT <= 0) {
        // a swing of the tool (one with n > 1 would cut the trees next to it too; no tier has that now)
        const c = chopHand(), tg = b.target, dmg = c.dmg * ageX(b);
        b.chompT = c.cd / ageSpd(b); b.chomp = 1;
        damage(tg, dmg, b.x, b);
        if (c.n > 1) for (const tr of nearbyTrees(b.x, b.y, 54).filter(o => o.key !== tg.key).slice(0, c.n - 1)) damage(tr, dmg, b.x, b);
      }
    }
  } else {
    // nothing to chop at its spot: keep formation. The farther it has fallen behind its spot, the faster it runs
    // (up to 2.5× a kit's pace, so it out-runs you and the fan closes up again)
    // (smoothly, as the herd and the ranks do: glide; one running back from a dam runs at its own pace)
    if (!b.back) glide(b, slot.x, slot.y, fan.a + (slot.da || 0), dt, 2);
    else if (ds > (walking ? FOLLOW_STOP : 8)) { b.moving = walking; followTo(b, slot.x, slot.y, wsp, dt); }
    else b.a += angTo(b.a, fan.a + (slot.da || 0)) * Math.min(1, 6 * dt); // in place: turn to face outward
  }
}
function update(dt) {
  now += dt;
  if (state.grace > 0) state.grace = Math.max(0, state.grace - dt); // the grace after venturing
  if (FORMTEST) state.cycle = 30; // always day
  movePlayer(dt);

  // healing: fast at the dam, slow trickle elsewhere once you've been left alone a bit
  // (at a dam a full heal takes HEAL_T seconds whatever your top health; the trickle is 2% of it a second)
  const top = maxHp(), pDam = damAt(player.x, player.y);
  const dark = isNight(); // nobody heals at night, your own trickle included: Sleep does it (the owner's, 2026-12-26; see sleepNight)
  if (pDam && !dark) { damIn.add(pDam); if (player.hp < top) hurtIn(pDam, player.hp / top); }
  healSignal();
  if (player.hp < top) {
    const rate = dark ? 0 : pDam ? top / HEAL_T * floodHeal(player.x, player.y) : now - hurtT > 4 && !hotAt(player.x, player.y) ? 0.02 * top : 0; // (no trickle in the heat, or it would undo it)
    player.hp = Math.min(top, player.hp + rate * dt);
  }
  state.hp = player.hp;

  updateWasps(dt);

  // family: kits rest at home, workers chop and haul, warriors and archers fight, demolition beavers blast cliffs. You only lead.
  updateNap();
  updateMercs(dt);
  updateBadgers(dt); // (before the beds are given out: one that comes while you nap needs one)
  const beds = napSpots();
  const fan = workFan(dt);
  assignFighters();
  updateGiraffes(dt);
  updateStalkers(dt);
  updateMeat(dt);
  updateFloats(dt);
  for (const b of buddies) {
    if (b.hitT > 0) b.hitT -= dt;
    // a fighter's tail blinks from the moment it has a foe until FIGHT_BLINK seconds after the fight ends (b.fighting
    // is last frame's: the fighters' AIs set it further down). A hit keeps it on for those seconds too, not HIT_T.
    if (isFighter(b)) {
      if (b.fighting) b.fightT = FIGHT_BLINK; else if (b.fightT > 0) b.fightT -= dt;
      if (b.hitT > FIGHT_BLINK) b.hitT = FIGHT_BLINK;
    } else b.fightT = 0;
  }
  if (FORMTEST) formLayout();
  for (let bi = 0; bi < buddies.length; bi++) {
    const b = buddies[bi], dd = damAt(b.x, b.y); // the dam whose ring (or cove) it is in, if any
    if (FORMTEST) { formMove(b, dt); continue; } // the formation test: everyone just holds its place
    // free kits and the wounded may rest in any dam; everyone else only in yours, while you are in it
    const free = b.down || b.job === 'idle', home = dd && (free || (napDam && damKey(napDam) === damKey(dd)));
    const stash = home || atStore(b.x, b.y); // loads are dropped off anywhere at a dam's edge (or by a beaver napping at its dam)
    b.exiting = false;
    if (b.carry > 0 && stash) {
      const paid = b.carry; // no dam bonus (the owner's, 2026-12-19)
      state.wood += paid; state.total += paid; b.carry = 0;
      if (b.hauling) { b.back = true; b.bT = 0; b.bWay = null; b.dry = false; } // dumped: now it runs back to the crew (HAUL_SPEED), by water if quicker
      floatText(b.x, b.y - 36, '+' + fmt(Math.max(1, paid)) + ' 🪵', '#7fffa0', 15);
      for (let i = 0; i < 6; i++) chip(b.x + (Math.random() - .5) * 20, b.y - 6, i % 2 ? '#8b5a2b' : '#e1b77e');
    }
    if (b.meat > 0 && stash) { // meat too
      state.meat += b.meat;
      if (b.hauling) { b.back = true; b.bT = 0; b.bWay = null; b.dry = false; }
      floatText(b.x, b.y - 50, `+${b.meat} ${MEAT_IC} meat`, '#ffb3a0', 15);
      b.meat = 0;
    }
    if (b.gems > 0 && stash) { // gems are stashed the same way, whoever carries it
      state.gems += b.gems; b.way = null; b.routeT = 0; b.dry = false;
      floatText(b.x, b.y - 36, `+${b.gems} ${GEM_IC}`, GEM_TX, 15);
      b.gems = 0;
    }
    b.logs = !(b.carry > 0) ? 0 : Math.max(1, Math.ceil(Math.min(1, b.carry / capOf(b)) * 4));
    const MX = maxHpOf(b);
    b.chomp = Math.max(0, b.chomp - dt * 5); b.jab = Math.max(0, b.jab - dt * 4); b.jabCd -= dt * hornX(b);
    if (b.hp > MX) b.hp = MX; // (a worker with a Health tier that changes job)
    if (home && !dark) { damIn.add(dd); if (b.hp < MX) hurtIn(dd, b.hp / MX); b.hp = Math.min(MX, b.hp + MX / HEAL_T * floodHeal(b.x, b.y) * dt); }
    if (b.down && b.hp >= MX) { b.down = false; b.target = null; }
    // the nap takes everyone, fighters in a fight included (the owner's rule: in the safe zone everything naps)
    if (b.down || napDam || b.job === 'idle') {
      // go home to a dam: wounded kits until fully healed, unassigned ones until given work (at the dam you were last in),
      // and everyone else while you are inside a dam (to that dam: see the nap). Each has a place in its job's huddle.
      const bed = beds.get(b);
      b.foe = null; b.fighting = false;
      b.target = null;
      if (!b.down && b.job === 'idle' && strayed(b, restDam())) { b.x = bed.x; b.y = bed.y; b.nav = null; b.moving = false; continue; }
      kitWalk(b, bed.x, bed.y, b.down ? 140 : SPEED, dt);
      continue;
    }
    if (dd && !b.seated) { // you have left this dam: it walks straight out, doing nothing else until it is out
      const ex = exitSpot(dd, b);
      b.exiting = true; b.foe = null; b.fighting = false; b.target = null;
      kitWalk(b, ex.x, ex.y, SPEED, dt, 0);
      continue;
    }
    if (isWar(b)) { warriorAI(b, dt); continue; }
    if (isArch(b)) { archerAI(b, dt); continue; }
    if (b.job === 'sloth') { slothAI(b, dt); continue; }
    if (b.job === 'demo') { demoAI(b, dt); continue; }
    if (b.job === 'healer') { healerAI(b, dt); continue; }
    if (b.job === 'stalker') { stalkerAI(b, dt); continue; }
    workerAI(b, dt, fan);
  }
  if (!state.ventured) for (const b of buddies) holdKit(b); // nobody ends a frame beyond the safe zone (catch-up jumps, paths round cliffs)
  if (!napDam && !FORMTEST) for (const b of buddies) if (!b.down && b.job !== 'idle' && !b.exiting) outOfDams(b, 2); // the dams are shut while you are out

  updateHealers(dt);
  updateFriends(dt);
  updateCycle(dt);
  updateEvents(dt);
  updateHunt(dt);
  updateWolves(dt);
  updateZombies(dt);
  updateArrows(dt);
  updateRocks(dt);
  updateBlood(dt);
  updateDynas(dt);
  tickHomes(dt);
  updateEagles(dt);
  updateChicks(dt);
  updateSnakes(dt);
  updateWilds(dt);
  updateHerds(dt);
  spreadFights(dt);
  updateHunters(dt);
  updateMate(dt);
  updatePonds(dt);
  updateBiomeName();
  updateDayWx(dt);
  updateStorm(dt);
  updateDigging();
  updateLeavers(dt);

  // falling trees
  for (let i = falling.length - 1; i >= 0; i--) {
    const f = falling[i];
    const p = (now - f.t0) / 0.7;
    if (p >= 1 && !f.landed) { f.landed = true; onFallLanded(f); }
    if (p >= 1.6) falling.splice(i, 1);
  }
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]; p.t += dt; p.vy += 420 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.t > p.life) parts.splice(i, 1);
  }
  for (let i = texts.length - 1; i >= 0; i--) { texts[i].t += dt; if (texts[i].t > 1.2) texts.splice(i, 1); }
  shake = Math.max(0, shake - dt * 20);
  if (parts.length > 600) parts.splice(0, parts.length - 600);

  // what the family is carrying, for the HUD bar
  field.load = 0; field.cap = 0;
  for (const b of buddies) if (b.job === 'worker') { field.load += b.carry || 0; field.cap += capOf(b); }
}

// ---------- drawing ----------
// Shapes that many sprites share. A soft shadow on the ground:
function shadow(x, y, rx, ry, a) {
  if (ctx !== litC) { shadowOn(ctx, x, y, rx, ry, a); return; }
  litMain.save(); litMain.setTransform(litMain.getTransform().multiply(litBack).multiply(litC.getTransform())); litMain.globalAlpha *= litC.globalAlpha; shadowOn(litMain, x, y, rx, ry, a); litMain.restore(); // (see onHill)
}
function shadowOn(ctx, x, y, rx, ry, a) { ctx.fillStyle = `rgba(0,0,0,${a})`; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, 7); ctx.fill(); }
// a health bar: a dark back w wide with `fill` px of it in col over it
function hpBar(x, y, w, h, fill, col, back = '#0008') { if (ctx === litC) { litAfter.push(() => hpBar(x, y, w, h, fill, col, back)); return; } ctx.fillStyle = back; ctx.fillRect(x, y, w, h); ctx.fillStyle = col; ctx.fillRect(x, y, fill, h); }
// a foe's health bar, w wide and centred on it with its top at y; hidden until the foe is hurt
function foeBar(f, y, w, h, col) {
  if (ctx === litC) { litAfter.push(() => foeBar(f, y, w, h, col)); return; }
  if (f.hp < f.mhp) hpBar(f.x - w / 2, y, w, h, w * Math.max(0, f.hp) / f.mhp, col);
  if (f.k !== undefined && !f.alpha) { // its level, so a level 3 wolf doesn't pass for the level 1 you just beat
    ctx.font = '900 15px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 4; ctx.strokeStyle = '#000b';
    outText('Lv' + (f.k + 1), f.x, y - 4, f.k ? '#ffd27a' : '#e8e2d4');
  }
}
// outlined text in col (set the font, lineWidth and strokeStyle first)
function outText(s, x, y, col) { ctx.strokeText(s, x, y); ctx.fillStyle = col; ctx.fillText(s, x, y); }

// a filled ellipse (the trees' leaves are made of these)
function blob(x, y, a, b, rot = 0) { ctx.beginPath(); ctx.ellipse(x, y, a, b, rot, 0, 7); ctx.fill(); }

// a clean cap of snow on top of one clump of leaves (an ellipse), cropped to it; k = how deep it lies
function snowOn(cx, cy, rx, ry, k = 1, lean = 0) {
  ctx.save();
  ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, 7); ctx.clip();
  ctx.fillStyle = '#f4f8fb';
  ctx.beginPath(); ctx.ellipse(cx + lean * rx, cy - ry * (1.0 - 0.12 * k), rx * 1.1, ry * (0.42 + 0.1 * k), 0, 0, 7); ctx.fill();
  ctx.restore();
}
// moss hanging from the bark: each patch is flat along its top and ragged underneath, in two greens
const MOSS = [[-0.5, 0.8, 0.75, [0.5, 1, 0.65]], [-0.1, 0.52, 0.6, [1, 0.55]], [-0.5, 0.27, 0.5, [0.7, 1]]]; // left edge and height up the trunk, width, how far each tuft hangs
function moss(tw, th) {
  MOSS.forEach(([x0, yf, wf, tufts], i) => {
    const y = -th * yf, w = tw * wf, seg = w / tufts.length;
    tufts.forEach((d, k) => {
      ctx.fillStyle = (i + k) % 2 ? '#5d8a34' : '#7aa83e';
      ctx.beginPath(); ctx.ellipse(tw * x0 + seg * (k + 0.5), y, seg * 0.62, th * 0.13 * d, 0, 0, Math.PI); ctx.fill();
    });
  });
}

function drawTree(t, alpha, hitAgo) {
  const T = hillLit(t, treeLook(t)), r = T.r, x = t.x, y = t.y;
  let wob = 0;
  if (hitAgo < 0.15) wob = Math.sin(hitAgo * 80) * 2.5 * (1 - hitAgo / 0.15);
  ctx.save();
  ctx.translate(x + wob, y);
  ctx.globalAlpha = alpha;
  // trunk
  const th = r * 0.9 * (T.th || 1), tw = T.tw * (T.trunk || 1), S = T.shape, bark = T.bark || '#6b4423';
  ctx.fillStyle = bark;
  if (S === 'baobab') {
    ctx.beginPath(); ctx.moveTo(-tw * 0.6, 0); ctx.lineTo(tw * 0.6, 0); ctx.quadraticCurveTo(tw * 0.55, -th * 0.6, tw * 0.36, -th); ctx.lineTo(-tw * 0.36, -th); ctx.quadraticCurveTo(-tw * 0.55, -th * 0.6, -tw * 0.6, 0); ctx.fill();
  } else if (S === 'kapok' || T.flare) { // trunk and its spreading foot as one shape (drawn apart, a seam shows between them)
    const out = S === 'kapok' ? tw * 1.25 : tw * 0.95, up = th * (S === 'kapok' ? 0.55 : 0.5), k = S === 'kapok' ? 0.5 : 0.56; // k: where the curve's corner sits, as a share of tw
    ctx.beginPath(); ctx.moveTo(-out, 0); ctx.quadraticCurveTo(-tw * k, -up * 0.2, -tw / 2, -up); ctx.lineTo(-tw / 2, -th); ctx.lineTo(tw / 2, -th); ctx.lineTo(tw / 2, -up); ctx.quadraticCurveTo(tw * k, -up * 0.2, out, 0); ctx.closePath(); ctx.fill();
  } else ctx.fillRect(-tw / 2, -th, tw, th);
  if (treeLook(t).bark === '#e9e4d6' || T.stripes) { ctx.fillStyle = T.stripes || '#333'; ctx.fillRect(-tw / 2, -th * 0.6, tw * 0.6, 2); ctx.fillRect(0, -th * 0.3, tw / 2, 2); }
  if (T.moss) moss(tw, th);
  if (T.mossFoot) { // a sprinkle of moss where the bark meets the ground
    for (const [fx, fw, fh, c] of [[-0.58, 0.26, 0.2, '#7aa83e'], [-0.2, 0.2, 0.13, '#5d8a34'], [0.22, 0.18, 0.1, '#7aa83e'], [0.56, 0.24, 0.17, '#5d8a34']]) {
      ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(fx * tw, 0.5, fw * tw, fh * tw + 3, 0, Math.PI, Math.PI * 2); ctx.fill();
    }
  }
  // bite marks if damaged
  const left = hp.get(t.key);
  if (left !== undefined) {
    const frac = 1 - left / T.hp;
    ctx.fillStyle = '#f3d29a';
    ctx.beginPath(); ctx.ellipse(0, -4, tw / 2 + 0.5, 3 + frac * 3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = bark;
    ctx.fillRect(-tw / 2 * (1 - frac * 0.7), -6 - frac * 2, tw * (1 - frac * 0.7), 4 + frac * 4);
  }
  // canopy. Every size comes from r, so nothing here can go negative
  let cw = 0, ch = 0, cyc = 0;
  ctx.lineCap = 'round';
  if (T.cs) { ctx.save(); ctx.translate(0, -th); ctx.scale(T.cs, T.cs); ctx.translate(0, th); } // a bigger crown, grown from the top of the trunk
  if (S === 'pine') {
    for (let i = 0; i < 3; i++) {
      const w = r * (1.15 - i * 0.28), yy = -th - i * r * 0.55;
      ctx.fillStyle = i % 2 ? T.leaf : T.dark;
      ctx.beginPath(); ctx.moveTo(-w, yy + r * 0.2); ctx.lineTo(w, yy + r * 0.2); ctx.lineTo(0, yy - r * 0.9); ctx.closePath(); ctx.fill();
      if (T.snow) {
        const sh = r * 1.1 * 0.42, tipY = yy - r * 0.9, sw = w * 0.42;
        ctx.fillStyle = '#f4f8fb';
        ctx.beginPath(); ctx.moveTo(0, tipY); ctx.lineTo(sw, tipY + sh); ctx.lineTo(sw * 0.3, tipY + sh * 0.8); ctx.lineTo(-sw * 0.2, tipY + sh * 1.05); ctx.lineTo(-sw, tipY + sh); ctx.closePath(); ctx.fill();
      }
    }
  } else if (S === 'acacia') { // a thick flat-bottomed umbrella on a forked trunk
    const y0 = -th - r * 0.3, w = r * 1.3;
    ctx.strokeStyle = bark; ctx.lineWidth = Math.max(3, tw * 0.55);
    ctx.beginPath(); ctx.moveTo(0, -th + 2); ctx.lineTo(-r * 0.7, y0); ctx.moveTo(0, -th + 2); ctx.lineTo(r * 0.7, y0); ctx.stroke();
    ctx.fillStyle = T.dark;
    ctx.beginPath(); ctx.ellipse(0, y0, w, r * 0.75, 0, Math.PI, Math.PI * 2); ctx.ellipse(0, y0, w, r * 0.2, 0, 0, Math.PI); ctx.fill();
    ctx.fillStyle = T.leaf;
    ctx.beginPath(); ctx.ellipse(0, y0 - r * 0.12, w * 0.85, r * 0.55, 0, Math.PI, Math.PI * 2); ctx.ellipse(0, y0 - r * 0.12, w * 0.85, r * 0.12, 0, 0, Math.PI); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; blob(-w * 0.3, y0 - r * 0.42, w * 0.3, r * 0.12);
  } else if (S === 'baobab') { // a fat trunk under a low, wide crown
    const y0 = -th - r * 0.3;
    ctx.strokeStyle = bark; ctx.lineWidth = Math.max(3, tw * 0.2);
    ctx.beginPath(); for (const dx of [-0.75, -0.3, 0.3, 0.75]) { ctx.moveTo(dx * tw * 0.3, -th + 2); ctx.lineTo(dx * r, y0); } ctx.stroke();
    ctx.fillStyle = T.dark; blob(-r * 0.55, y0 - r * 0.05, r * 0.6, r * 0.45); blob(r * 0.55, y0 - r * 0.05, r * 0.6, r * 0.45);
    ctx.fillStyle = T.leaf; blob(0, y0 - r * 0.25, r * 0.85, r * 0.48);
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; blob(-r * 0.25, y0 - r * 0.42, r * 0.3, r * 0.14);
  } else if (S === 'tiers') { // wide flat slabs of canopy
    const n = T.layers || 2;
    for (let i = 0; i < n; i++) {
      const w = r * (1.45 - i * 0.45), yy = n === 1 ? -th - r * 0.25 : -th * (0.62 + i * 0.42) - r * 0.1, hh = r * (n === 1 ? 0.55 : 0.42);
      ctx.fillStyle = T.dark; ctx.beginPath(); ctx.roundRect(-w, yy - hh * 0.55, w * 2, hh * 1.5, hh * 0.6); ctx.fill();
      ctx.fillStyle = T.leaf; ctx.beginPath(); ctx.roundRect(-w * 0.9, yy - hh * 0.8, w * 1.8, hh * 1.05, hh * 0.5); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; blob(-w * 0.4, yy - hh * 0.45, w * 0.35, hh * 0.18);
    }
  } else if (S === 'tall') {
    cyc = -th - r * 0.85; cw = r * 0.72; ch = r * 1.2;
    ctx.fillStyle = T.dark; blob(0, cyc, cw, ch);
    ctx.fillStyle = T.leaf; blob(-r * 0.06, cyc - r * 0.15, r * 0.55, r * 0.95);
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; blob(-r * 0.2, cyc - r * 0.5, r * 0.2, r * 0.35);
  } else if (S === 'kapok') {
    cyc = -th - r * 0.35; cw = r * 1.3; ch = r * 0.7;
    ctx.strokeStyle = bark; ctx.lineWidth = Math.max(3, tw * 0.3);
    ctx.beginPath(); ctx.moveTo(0, -th + 2); ctx.lineTo(-r * 0.8, cyc + r * 0.1); ctx.moveTo(0, -th + 2); ctx.lineTo(r * 0.8, cyc + r * 0.1); ctx.stroke();
    ctx.fillStyle = T.dark; blob(-r * 0.75, cyc + r * 0.12, r * 0.6, r * 0.5); blob(r * 0.75, cyc + r * 0.12, r * 0.6, r * 0.5);
    blob(0, cyc + r * 0.2, r * 0.9, r * 0.5);
    blob(0, cyc - r * 0.05, r * 1.3, r * 0.7);
    ctx.fillStyle = T.leaf; blob(0, cyc - r * 0.32, r * 1.05, r * 0.45); blob(-r * 0.7, cyc - r * 0.2, r * 0.45, r * 0.36); blob(r * 0.7, cyc - r * 0.2, r * 0.45, r * 0.36);
    ctx.fillStyle = 'rgba(255,255,255,0.1)'; blob(-r * 0.35, cyc - r * 0.45, r * 0.4, r * 0.18);
    cyc += r * 0.1;
  } else {
    const rc = r * (T.cr || 1), cy0 = -th - rc * 0.55;
    const five = T.plumes === 5;
    cyc = cy0 - rc * 0.05; cw = rc * (T.thick ? 1.35 : five ? 1.2 : 1.08); ch = rc * 0.82;
    // the crown is clumps of leaves in layers, back to front: [x, y, radius, shade 0 dark .. 1 light]. Snow caps each
    const clumps = T.thick ? [[-0.8, 0.3, 0.55, 0], [0.8, 0.3, 0.55, 0], [-0.45, 0.2, 0.65, 0], [0.45, 0.2, 0.65, 0], [0, 0.4, 0.5, 0], [-0.55, -0.22, 0.42, 1], [0.55, -0.22, 0.42, 1], [0, -0.28, 0.62, 1]]
      : five ? [[-0.66, 0.3, 0.52, 0], [0.66, 0.3, 0.52, 0], [0, 0.32, 0.5, 0], [-0.36, -0.08, 0.52, 0.5], [0.36, -0.08, 0.52, 0.5], [0, -0.42, 0.5, 1]] // three layers: two low, two mid, one on top
      : [[-0.45, 0.2, 0.65, 0], [0.45, 0.2, 0.65, 0], [0, -0.1, 0.75, 1]];
    for (const [lx, ly, lr, sh] of clumps) {
      ctx.fillStyle = sh === 0 ? T.dark : sh === 1 ? T.leaf : T.mid;
      blob(lx * rc, cy0 + ly * rc, lr * rc, lr * rc);
      if (T.snow && five) { if (sh === 1) snowOn(lx * rc, cy0 + ly * rc, lr * rc, lr * rc, T.snow + 2.5); } // the oak: one deeper cap on its top plume (caps on all five were lost against the snow)
      else if (T.snow) snowOn(lx * rc, cy0 + ly * rc, lr * rc, lr * rc, T.snow, sh < 1 ? Math.sign(lx) * 0.25 : 0);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    if (five) blob(-rc * 0.14, cy0 - rc * 0.6, rc * 0.2, rc * 0.2);
    else blob(-rc * 0.25, cy0 - rc * 0.35, rc * 0.3, rc * 0.3);
  }
  if (T.cs) ctx.restore();
  if (alpha === 1 && hasNest(t)) {
    const nx = r * 0.5, ny = -th + 2;
    ctx.strokeStyle = '#4a3526'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(nx, ny - 10); ctx.lineTo(nx, ny - 4); ctx.stroke();
    ctx.fillStyle = '#c9b48a';
    ctx.beginPath(); ctx.ellipse(nx, ny + 4, 7, 9, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#8a7650'; ctx.lineWidth = 1;
    for (let k = -1; k <= 1; k++) { ctx.beginPath(); ctx.ellipse(nx, ny + 4 + k * 4, 6.5, 1.5, 0, 0, Math.PI); ctx.stroke(); }
    ctx.fillStyle = '#3b2412'; ctx.beginPath(); ctx.arc(nx, ny + 10, 1.8, 0, 7); ctx.fill();
    // a couple of idle wasps buzzing around it
    for (let k = 0; k < 2; k++) {
      const a = now * (5 + k) + k * 3 + t.cx;
      ctx.fillStyle = '#ffd400';
      ctx.beginPath(); ctx.arc(nx + Math.cos(a) * 12, ny + 4 + Math.sin(a * 1.3) * 10, 2, 0, 7); ctx.fill();
    }
  }
  ctx.restore();
  // hp bar
  if (left !== undefined && alpha === 1) {
    const bw = Math.max(26, r * 1.2), frac = left / T.hp;
    hpBar(x - bw / 2, y - th - r * 2.2 - 6, bw, 5, bw * frac, frac > 0.5 ? '#9be35a' : frac > 0.25 ? '#ffd23f' : '#ff6b3d');
  }
}

// ---------- cliff looks
// A block is drawn as a true raised box: its top is one whole cell long, shifted up the screen by its height (CLIFF_H px a
// level, so 16, 32 or 48); its front is the drop to the ground, or to the top of a lower block standing south of it. One rule
// for every block, whatever its neighbours: nothing is stretched or squashed. (The old drawing pulled edge blocks in 5 px and
// started every top at the back of its cell, which broke as soon as blocks had different heights.) Top corners are rounded
// unless a block at least as high joins there. Each direction dresses the rock (the owner's, from the design sheet): N cool
// grey under snow with a lip of it over the edge and icicles, W warm grey with fallen leaves, S dark wet stone under a carpet
// of moss that hangs over the edge, E red clay with bands across the face and dry grass. Colours and the snow, moss and clay
// fade in with the biome's weight, so there are no seams.
const CLIFF_H = 16;
const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const CLIFF_LOOK = {
  base: { rock: ['#8d8a83', '#9a968e', '#85827c', '#a09c93'], front: '#5f5b55', crack: '#4c4843' },
  N: { rock: ['#8c97a2', '#98a3ad', '#848f9a', '#a1acb5'], front: '#56616c', crack: '#444e58' },
  W: { rock: ['#93897a', '#9f9585', '#897f70', '#a79c8c'], front: '#5f574b', crack: '#4b443a' },
  S: { rock: ['#55645e', '#5e6d67', '#4d5c56', '#65746d'], front: '#12322a', crack: '#0a211b' },
  E: { rock: ['#b5553a', '#bf5f42', '#aa4c33', '#c7694a'], front: '#7e3323', crack: '#652619' },
};
for (const k in CLIFF_LOOK) { const L = CLIFF_LOOK[k]; L.rock = L.rock.map(hexRgb); L.front = hexRgb(L.front); L.crack = hexRgb(L.crack); }
const CLIFF_MOSS = ['#3c8160', '#44896a', '#357658', '#4a9072'], CLIFF_STRATA = ['#964230', '#682a1c'], CLIFF_LEAF = ['#e8892b', '#d4452c', '#f0c23a', '#e0a040', '#c2552e'];
const cliffLookMemo = new Map();
// one cell's colours and dressing: a mix by the biome's weights, kept (the weights never change)
function cliffLook(cx, cy) {
  const key = cx * 100003 + cy;
  let L = cliffLookMemo.get(key);
  if (L) return L;
  if (cliffLookMemo.size > 20000) cliffLookMemo.clear();
  const b = biome(cx, cy), i = Math.floor(hash(cx, cy, 51) * 4), top = [0, 0, 0], front = [0, 0, 0], crack = [0, 0, 0];
  for (const k in CLIFF_LOOK) {
    const wt = b[k], C = CLIFF_LOOK[k];
    for (let j = 0; j < 3; j++) { top[j] += C.rock[i][j] * wt; front[j] += C.front[j] * wt; crack[j] += C.crack[j] * wt; }
  }
  const rgb = c => `rgb(${c.map(Math.round)})`;
  L = { top: rgb(top), front: rgb(front), crack: rgb(crack), shade: i, pick: pickBiome(cx, cy, 56),
    snow: Math.min(1, b.N * 1.6), moss: Math.min(1, b.S * 1.6), clay: Math.min(1, b.E * 1.6) };
  cliffLookMemo.set(key, L);
  return L;
}
const cliffLift = (cx, cy) => cliffLv(cx, cy) * CLIFF_H; // px a block stands above a low one; negative where there is no block
function drawCliff(cx, cy) {
  const x = cx * CELL, y = cy * CELL, H = CLIFF_H, L = cliffLook(cx, cy);
  const E = cliffLift(cx, cy), Ls = cliffLift(cx, cy + 1);
  const n = cliffLift(cx, cy - 1) >= E, w = cliffLift(cx - 1, cy) >= E, e = cliffLift(cx + 1, cy) >= E; // a neighbour at least as high joins on that side
  const h = H + E, hs = Ls < 0 ? 0 : H + Ls, ty = y - h;
  const front = hs < h, fy = y + CELL - h, fb = y + CELL - hs;
  if (front) {
    ctx.fillStyle = L.front; ctx.fillRect(x, fy, CELL, fb - fy + (Ls < 0 ? 2 : 0));
    if (Ls < 0) { ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(x, y + CELL + 2, CELL, 6); }
    if (L.clay < 1) { // cracks down the face
      ctx.globalAlpha = 1 - L.clay; ctx.strokeStyle = L.crack; ctx.lineWidth = 1.5;
      for (let i = 1; i < 4; i++) { const sx = x + CELL * (i / 4) + (hash(cx, cy, 50 + i) - 0.5) * 8; ctx.beginPath(); ctx.moveTo(sx, fy + 2); ctx.lineTo(sx + 2 + (fb - fy > H ? 3 : 0), fb); ctx.stroke(); }
    }
    if (L.clay > 0.05) { // east: layered earth, bands across the face, repeated down a high one
      ctx.globalAlpha = L.clay;
      for (let by = fy; by < fb - 4; by += H) {
        ctx.fillStyle = CLIFF_STRATA[0]; ctx.fillRect(x, by + 3, CELL, 3);
        ctx.fillStyle = CLIFF_STRATA[1]; ctx.fillRect(x, by + 10, CELL, 2.5);
      }
    }
    ctx.globalAlpha = 1;
  }
  // top face
  ctx.fillStyle = L.top;
  const th = CELL + (front ? 0 : 1), rad = [n || w ? 0 : 8, n || e ? 0 : 8, 0, 0];
  ctx.beginPath(); ctx.roundRect(x - (w ? 1 : 0), ty - (n ? 1 : 0), CELL + (w ? 1 : 0) + (e ? 1 : 0), th + (n ? 1 : 0), rad); ctx.fill();
  if (E > 0) { ctx.fillStyle = `rgba(255,255,255,${0.09 * E / H})`; ctx.fill(); } // a higher block's top catches a little more light, evenly (the same path, so the rounded corners stay clear)
  // texture: a highlight and sometimes a crack
  ctx.fillStyle = 'rgba(255,255,255,0.13)'; blob(x + CELL * (0.25 + hash(cx, cy, 52) * 0.5), ty + 8 + hash(cx, cy, 53) * 10, 9, 4);
  if (hash(cx, cy, 54) < 0.5) {
    ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 1.5;
    const sx = x + CELL * (0.2 + hash(cx, cy, 55) * 0.6), sy = ty + 6;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + 6, sy + 9); ctx.lineTo(sx + 2, sy + 17); ctx.stroke();
  }
  const P = L.pick;
  if (P === 'W') { // fallen leaves caught on the rock
    for (let k = 0; k < 4; k++) {
      if (hash(cx, cy, 70 + k) < 0.35) continue;
      ctx.fillStyle = CLIFF_LEAF[Math.floor(hash(cx, cy, 74 + k) * CLIFF_LEAF.length)];
      blob(x + 6 + hash(cx, cy, 78 + k) * (CELL - 12), ty + 5 + hash(cx, cy, 82 + k) * (th - 10), 4, 2.2, hash(cx, cy, 86 + k) * 6);
    }
  }
  if ((P === 'base' || P === 'W') && hash(cx, cy, 56) < (P === 'W' ? 0.25 : 0.3)) { ctx.fillStyle = 'rgba(90,140,60,0.55)'; blob(x + CELL * (0.3 + hash(cx, cy, 57) * 0.4), ty + 4, 7, 3); } // a dab of moss
  if (P === 'E') { // a tuft of dry grass or a pebble
    const r = hash(cx, cy, 56), px = x + CELL * (0.3 + hash(cx, cy, 57) * 0.4), py = ty + 16 + hash(cx, cy, 58) * 8;
    if (r < 0.4) {
      ctx.lineWidth = 1.5; ctx.lineCap = 'round';
      for (let k = 0; k < 5; k++) { ctx.strokeStyle = k % 2 ? '#e6d17c' : '#b89a4c'; ctx.beginPath(); ctx.moveTo(px + (k - 2) * 3, py); ctx.lineTo(px + (k - 2) * 4.5, py - 7 - hash(cx, cy, 92 + k) * 5); ctx.stroke(); }
      ctx.lineCap = 'butt';
    } else if (r < 0.6) { ctx.fillStyle = '#8f4530'; blob(px, py, 4, 2.6, 0.3); }
  }
  if (L.moss > 0.05) { // south: a carpet of moss that hangs over the edge
    ctx.globalAlpha = L.moss;
    ctx.fillStyle = CLIFF_MOSS[L.shade];
    ctx.beginPath(); ctx.roundRect(x, ty, CELL, th * (front ? 1 : 0.8), [rad[0], rad[1], front ? 0 : 7, front ? 0 : 7]); ctx.fill();
    ctx.fillStyle = '#56a37c'; blob(x + CELL * (0.3 + hash(cx, cy, 57) * 0.4), ty + 9 + hash(cx, cy, 58) * 8, 10, 4.5);
    ctx.fillStyle = '#2f6c50'; blob(x + CELL * (0.25 + hash(cx, cy, 59) * 0.5), ty + 22 + hash(cx, cy, 60) * 6, 8, 3.5);
    if (front) { // hanging tufts: flat along the top, ragged underneath
      const seg = CELL / 5;
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = i % 2 ? '#2f6c50' : '#3c8160';
        ctx.beginPath(); ctx.ellipse(x + seg * (i + 0.5), fy - 0.5, seg * 0.6, Math.min(3 + hash(cx, cy, 90 + i) * 9, (fb - fy) * 0.6), 0, 0, Math.PI); ctx.fill();
      }
    }
  }
  if (L.snow > 0.05) { // north: snow lying on top, a lip of it over the edge, icicles on the face
    ctx.globalAlpha = L.snow;
    ctx.fillStyle = '#f5f8fc';
    ctx.beginPath(); ctx.roundRect(x, ty, CELL, th * 0.65, [rad[0], rad[1], 6, 6]); ctx.fill();
    if (front && L.snow > 0.5) {
      ctx.beginPath(); ctx.roundRect(x - 1, fy - 4, CELL + 2, 7, 3.5); ctx.fill();
      ctx.fillStyle = '#d5e6f3';
      for (let i = 0; i < 4; i++) {
        if (hash(cx, cy, 60 + i) < 0.3) continue;
        const ix = x + CELL * (0.14 + i * 0.24) + (hash(cx, cy, 64 + i) - 0.5) * 6, len = (5 + hash(cx, cy, 68 + i) * 7) * (fb - fy > H ? 1.6 : 1);
        ctx.beginPath(); ctx.moveTo(ix - 2.2, fy + 2); ctx.lineTo(ix + 2.2, fy + 2); ctx.lineTo(ix, fy + 2 + len); ctx.closePath(); ctx.fill();
      }
    }
  }
  ctx.globalAlpha = 1;
}
// the gems in a block: one crystal for each, set in the upper half of its top (a higher block to the south can hide the
// rest), chips of the same colour in the rock round them and on its face, and a glint that wanders from one crystal to
// the next, a few seconds apart and each block at its own time (at night drawn over the dark). One colour in every land, so it always reads as gems.
const GEM_COL = ['#7df0ff', '#22b8e6', '#d9fbff'], GEM_DK = '#0d4f74', GEM_TX = '#8fe9ff';
function gemSpots(cx, cy, n) { // the crystals' feet, world px, spread along the top
  const E = cliffLift(cx, cy), top = cy * CELL - CLIFF_H - E, low = CELL - Math.max(0, cliffLift(cx, cy + 1) - E) - 4, out = []; // low: what a higher block to the south leaves in view
  for (let i = 0; i < n; i++) out.push([(cx + 0.5) * CELL + (i - (n - 1) / 2) * 15 + (hash(cx, cy, 142 + i) - 0.5) * (n > 1 ? 5 : 22), top + Math.min(low, 18 + hash(cx, cy, 146 + i) * 9)]);
  return out;
}
function drawGems(cx, cy) {
  const n = gemsIn(cx, cy); if (!n) return;
  const at = gemSpots(cx, cy, n), E = cliffLift(cx, cy), fy = (cy + 1) * CELL - CLIFF_H - E, face = cliffLift(cx, cy + 1) < E;
  for (let i = 0; i < 3 + n; i++) { // chips
    const low = face && i % 2, x = (cx + 0.14 + hash(cx, cy, 150 + i) * 0.72) * CELL, y = low ? fy + 5 + hash(cx, cy, 160 + i) * 6 : fy - CELL + 9 + hash(cx, cy, 160 + i) * 12;
    ctx.fillStyle = GEM_DK; ctx.fillRect(x - 2, y - 2, 4, 4); ctx.fillStyle = GEM_COL[i % 2]; ctx.fillRect(x - 1.2, y - 1.4, 2.6, 2.6);
  }
  for (let i = 0; i < n; i++) { // crystals: a short six-sided spike, lit from the left
    const [x, y] = at[i], h = 11 + hash(cx, cy, 170 + i) * 4, w = 4;
    ctx.save(); ctx.translate(x, y); ctx.rotate((hash(cx, cy, 174 + i) - 0.5) * 0.7);
    ctx.fillStyle = 'rgba(0,0,0,0.22)'; blob(1, 1, 7, 3);
    ctx.beginPath(); ctx.moveTo(-w, 0); ctx.lineTo(-w, -h * 0.6); ctx.lineTo(0, -h); ctx.lineTo(w, -h * 0.6); ctx.lineTo(w, 0); ctx.lineTo(0, 2); ctx.closePath();
    ctx.fillStyle = GEM_COL[1]; ctx.fill(); ctx.strokeStyle = GEM_DK; ctx.lineWidth = 1.5; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.fillStyle = GEM_COL[0]; ctx.beginPath(); ctx.moveTo(-w + 0.8, -0.4); ctx.lineTo(-w + 0.8, -h * 0.57); ctx.lineTo(0, -h + 1); ctx.lineTo(0, 1); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}
const GEM_GLINT = 2.6; // secs from one glint to the next on a block
function drawGemGlint(cx, cy, k = 1) {
  const n = gemsIn(cx, cy); if (!n) return;
  const T = now / GEM_GLINT + hash(cx, cy, 178), i = Math.floor(T), u = (T - i) / 0.3; // it shines for the first 0.3 of each turn
  if (u >= 1) return;
  const [x, y] = gemSpots(cx, cy, n)[i % n], s = Math.sin(u * Math.PI);
  ctx.globalAlpha = s * k; twinkle(x - 1, y - 9, 3 + 7 * s, '#f2feff'); ctx.globalAlpha = 1;
}
// cracks and a little HP bar on a cliff block the demolition beavers are blasting
function drawCliffDamage(cx, cy) {
  const d = cliffDmg.get(cx + ',' + cy); if (!d) return;
  const f = Math.min(1, d / cliffHp(cx, cy)), x = cx * CELL, y = cy * CELL - CLIFF_H - cliffLift(cx, cy); // on the block's top face, which stands above its cell
  ctx.fillStyle = `rgba(30,25,20,${0.35 * f})`; ctx.fillRect(x + 2, y + 2, CELL - 4, CELL - 4);
  ctx.strokeStyle = 'rgba(20,15,10,0.8)'; ctx.lineWidth = 2;
  for (let i = 0; i < Math.ceil(f * 5); i++) {
    const sx = x + CELL * (0.15 + hash(cx, cy, 60 + i) * 0.7), sy = y + CELL * (0.15 + hash(cx, cy, 70 + i) * 0.5);
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + (hash(cx, cy, 80 + i) - 0.5) * 22, sy + 10); ctx.lineTo(sx + (hash(cx, cy, 85 + i) - 0.5) * 18, sy + 22); ctx.stroke();
  }
  hpBar(x + 8, y - 8, CELL - 16, 5, (CELL - 16) * (1 - f), '#ffb347', '#0009');
}
// a snake: a tapering body that ripples side to side as it slithers, lying in loose coils when still, head raised
// and jaws open as it strikes; a forked tongue flicks now and then
function drawSnake(s) {
  const K = SNAKE_KINDS[0], N = 12, moving = Math.hypot(s.vx, s.vy) > 8;
  ctx.save();
  ctx.translate(s.x, s.y); ctx.scale(K.sc, K.sc);
  shadow(0, 4, 20, 7, 0.2);
  ctx.rotate(s.a);
  const pts = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N, back = u * 44;
    const wig = moving ? Math.sin(s.walk * 2 - u * 6) * 7 * u : Math.sin(u * 7 + s.ph) * 6 * u; // slither, or a lazy curl
    pts.push([-back + (moving ? 0 : u * u * 18), wig + (moving ? 0 : Math.cos(u * 5 + s.ph) * u * 10)]);
  }
  const col = s.hurt > 0 ? K.hurt : K.body;
  for (let i = N; i >= 1; i--) { // tail first, so the head sits on top
    const r = 2 + 5 * (1 - i / N);
    ctx.fillStyle = i % 3 === 0 ? K.dark : col;
    ctx.beginPath(); ctx.arc(pts[i][0], pts[i][1], r, 0, 7); ctx.fill();
  }
  const lunge = s.bite * (8 + BITE_OUT);
  ctx.translate(lunge, 0);
  ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(3, 0, 9, 6.5, 0, 0, 7); ctx.fill();           // head
  ctx.fillStyle = K.belly; ctx.beginPath(); ctx.ellipse(1, 0, 5, 3, 0, 0, 7); ctx.fill();          // chin
  ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(6, -3.4, 1.5, 0, 7); ctx.arc(6, 3.4, 1.5, 0, 7); ctx.fill(); // eyes
  if (s.bite > 0 || Math.sin(now * 3 + s.ph * 5) > 0.85) { // forked tongue
    ctx.strokeStyle = '#e0304a'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(11, 0); ctx.lineTo(17, 0); ctx.lineTo(20, -2.5); ctx.moveTo(17, 0); ctx.lineTo(20, 2.5); ctx.stroke();
  }
  ctx.restore();
  foeBar(s, s.y - 26, 28, 4, '#ffb347');
}
const WOLF_STUCK = 4; // seconds a chasing wolf may make no headway before it comes round another way
const WOLF_GO = 2.5, WOLF_FADE = 1; // a leaving wolf: seconds of walking away before it starts to fade, and the fade
const wolfFade = w => w.leaving ? Math.max(0, Math.min(1, (WOLF_GO + WOLF_FADE - (w.leaveT || 0)) / WOLF_FADE)) : 1;
function drawWolf(w) {
  const K0 = WOLF_KINDS[0], K = w.alpha ? { ...K0, ...ALPHA_LOOK, sc: K0.sc * ALPHA_SC } : K0; // (the alpha: black, and half as big again)
  ctx.save();
  ctx.translate(w.x, w.y);
  ctx.scale(K.sc, K.sc);
  shadow(0, 6, 24, 9, 0.25);
  ctx.translate(0, -6);
  ctx.rotate(w.a);
  const st = Math.sin(w.walk) * 5;
  // legs
  ctx.fillStyle = K.dark;
  ctx.fillRect(-14 + st, -11, 6, 4); ctx.fillRect(-14 - st, 7, 6, 4);
  ctx.fillRect(8 - st, -11, 6, 4); ctx.fillRect(8 + st, 7, 6, 4);
  // tail
  ctx.fillStyle = K.mid;
  ctx.beginPath(); ctx.ellipse(-26, Math.sin(w.walk * 0.5) * 3, 11, 4.5, 0, 0, 7); ctx.fill();
  ctx.fillStyle = K.tip; ctx.beginPath(); ctx.arc(-35, Math.sin(w.walk * 0.5) * 3, 3, 0, 7); ctx.fill();
  // body
  ctx.fillStyle = w.hurt > 0 ? K.hurt : K.coat;
  ctx.beginPath(); ctx.ellipse(-2, 0, 20, 10, 0, 0, 7); ctx.fill();
  ctx.fillStyle = K.mid;
  ctx.beginPath(); ctx.ellipse(-4, 0, 15, 4, 0, 0, 7); ctx.fill();
  // head
  const hx = 19 + w.bite * 5;
  ctx.fillStyle = K.coat;
  ctx.beginPath(); ctx.arc(hx, 0, 8.5, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.moveTo(hx + 4, -5); ctx.lineTo(hx + 15, 0); ctx.lineTo(hx + 4, 5); ctx.fill();
  ctx.fillStyle = K.tip;
  ctx.beginPath(); ctx.moveTo(hx + 5, -2.5); ctx.lineTo(hx + 14, 0); ctx.lineTo(hx + 5, 2.5); ctx.fill();
  ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(hx + 15, 0, 1.8, 0, 7); ctx.fill();
  // ears
  ctx.fillStyle = K.dark;
  ctx.beginPath(); ctx.moveTo(hx - 4, -5); ctx.lineTo(hx - 10, -12); ctx.lineTo(hx + 1, -8); ctx.fill();
  ctx.beginPath(); ctx.moveTo(hx - 4, 5); ctx.lineTo(hx - 10, 12); ctx.lineTo(hx + 1, 8); ctx.fill();
  if (w.bite > 0.3) { ctx.fillStyle = '#fff'; ctx.fillRect(hx + 9, -3, 3, 2); ctx.fillRect(hx + 9, 1, 3, 2); }
  ctx.restore();
  foeBar(w, w.y - 34 * (w.alpha ? ALPHA_SC : 1), w.alpha ? 56 : 32, w.alpha ? 5 : 4, w.alpha ? '#ff5a4a' : '#ffb347');
}
// glowing eyes, drawn over the night darkness
function drawWolfEyes(w, alpha) {
  const sc = WOLF_KINDS[0].sc * (w.alpha ? ALPHA_SC : 1), hx = (19 + w.bite * 5) * sc, c = Math.cos(w.a), s = Math.sin(w.a);
  const eye = `rgba(255,230,80,${alpha})`, glow = `rgba(255,230,80,${alpha * 0.25})`;
  for (const side of [-3.5 * sc, 3.5 * sc]) {
    const ex = w.x + c * (hx + 3 * sc) - s * side, ey = w.y - 6 * sc + s * (hx + 3 * sc) + c * side;
    ctx.fillStyle = eye; ctx.beginPath(); ctx.arc(ex, ey, 2, 0, 7); ctx.fill();
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(ex, ey, 5, 0, 7); ctx.fill();
  }
}

// a hawk: about 60% of an eagle, brown back, pale head, rusty red tail (the look is mine)
const HAWK_LOOK = { sc: 0.6, body: '#7a5234', wing: '#3e2a1a', head: '#d9c4a0', tail: '#b9532c', hurt: '#f0dcc0' };
function drawEagle(e) {
  const K = e.bird === 'hawk' ? HAWK_LOOK : EAGLE_KINDS[0], lift = e.alt * 70, sc = (0.9 + e.alt * 0.3) * K.sc * (e.sc || 1);
  ctx.save();
  ctx.translate(e.x, e.y - lift);
  const lk = now - (e.lockT ?? -9);
  if (lk < EAGLE_FLASH) { // the gold flash as it locks on (the owner's, in place of "SKREEE!")
    const a = 1 - lk / EAGLE_FLASH, r = 34 + 46 * (lk / EAGLE_FLASH);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, `rgba(255,214,70,${0.85 * a})`); g.addColorStop(0.5, `rgba(255,190,40,${0.45 * a})`); g.addColorStop(1, 'rgba(255,190,40,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill();
  }
  ctx.rotate(e.a); ctx.scale(sc, sc);
  // wings: wide and slow when soaring, flapping when hunting, tucked in a dive
  const tuck = e.st === 'dive' ? 0.45 : 1;
  const flap = e.stun ? Math.sin(e.flap * 5) * 0.05 : e.st === 'circle' ? Math.sin(e.flap * 1.5) * 0.12 : Math.sin(e.flap * 11) * 0.35;
  const body = e.hurt > 0 ? K.hurt : K.body, span = 34 * tuck;
  for (const side of [-1, 1]) {
    const tip = side * span * (1 - flap), rear = side * span * 0.95 * (1 - flap); // the wing's leading and trailing tips
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-2, tip); ctx.lineTo(-12, rear); ctx.lineTo(-10, side * 6); ctx.closePath(); ctx.fill();
    // dark flight feathers
    ctx.fillStyle = K.wing;
    ctx.beginPath(); ctx.moveTo(-2, tip); ctx.lineTo(-12, rear); ctx.lineTo(-8, side * span * 0.6 * (1 - flap)); ctx.closePath(); ctx.fill();
  }
  // tail
  ctx.fillStyle = K.tail;
  ctx.beginPath(); ctx.moveTo(-10, 0); ctx.lineTo(-24, -7); ctx.lineTo(-24, 7); ctx.closePath(); ctx.fill();
  // body
  ctx.fillStyle = body; ctx.beginPath(); ctx.ellipse(-2, 0, 13, 6.5, 0, 0, 7); ctx.fill();
  // head + hooked yellow beak
  ctx.fillStyle = K.head; ctx.beginPath(); ctx.arc(11, 0, 5.5, 0, 7); ctx.fill();
  ctx.fillStyle = '#f2c230'; ctx.beginPath(); ctx.moveTo(15, -2.5); ctx.lineTo(22, 0.5); ctx.lineTo(15, 2.5); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(13, -2.2, 1.1, 0, 7); ctx.arc(13, 2.2, 1.1, 0, 7); ctx.fill();
  ctx.restore();
  if (e.stun) { // stars going round its head
    const r = 17 * sc, x = e.x + Math.cos(e.a) * 11 * sc, y = e.y + Math.sin(e.a) * 11 * sc - 13 * sc;
    ctx.save(); ctx.fillStyle = '#ffd93b'; ctx.strokeStyle = '#5a3b1f'; ctx.lineWidth = 2; ctx.lineJoin = 'round';
    for (let i = 0; i < 3; i++) {
      const a = e.flap * 5 + i * Math.PI * 2 / 3, sx = x + Math.cos(a) * r, sy = y + Math.sin(a) * r * 0.4;
      ctx.beginPath();
      for (let j = 0; j < 10; j++) { const q = j * Math.PI / 5 - Math.PI / 2, R = j % 2 ? 3 : 7; ctx.lineTo(sx + Math.cos(q) * R, sy + Math.sin(q) * R); }
      ctx.closePath(); ctx.stroke(); ctx.fill();
    }
    ctx.restore();
  }
  foeBar(e, e.y - lift - 38 * K.sc * (e.sc || 1), e.bird === 'hawk' ? 26 : 36 * (e.sc || 1), 4, '#ffb347');
}

function drawWasp(w) {
  const age = now - w.born;
  const fade = Math.min(1, (WASP_LIFE - age) / 1);
  ctx.save();
  ctx.globalAlpha = Math.max(0, fade);
  ctx.translate(w.x, w.y);
  shadow(0, 26, 5, 2, 0.18);
  ctx.rotate(Math.atan2(w.vy, w.vx));
  // wings
  const flap = Math.sin(now * 60 + w.ph) * 0.5 + 0.5;
  ctx.fillStyle = 'rgba(230,245,255,0.75)';
  ctx.beginPath(); ctx.ellipse(-1, -4 - flap * 2, 5, 3, -0.4, 0, 7); ctx.ellipse(-1, 4 + flap * 2, 5, 3, 0.4, 0, 7); ctx.fill();
  // body
  ctx.fillStyle = '#ffd400';
  ctx.beginPath(); ctx.ellipse(0, 0, 7, 4, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#1a1a1a';
  ctx.fillRect(-3, -4, 2, 8); ctx.fillRect(1, -4, 2, 8);
  ctx.beginPath(); ctx.arc(6.5, 0, 2.6, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-7, -1.2); ctx.lineTo(-10, 0); ctx.lineTo(-7, 1.2); ctx.fill();
  ctx.restore();
}

// ---------- hunter drawing ----------
function drawCampGround(c) {
  ctx.fillStyle = 'rgba(120,90,55,0.45)';
  ctx.beginPath(); ctx.ellipse(c.x, c.y, 120, 90, 0, 0, 7); ctx.fill();
  // log seats
  ctx.fillStyle = '#6b4423';
  ctx.save(); ctx.translate(c.x, c.y + 44); ctx.beginPath(); ctx.roundRect(-26, -5, 52, 10, 5); ctx.fill(); ctx.restore();
  ctx.save(); ctx.translate(c.x - 52, c.y + 4); ctx.rotate(1.3); ctx.beginPath(); ctx.roundRect(-22, -5, 44, 10, 5); ctx.fill(); ctx.restore();
  // fire pit
  ctx.fillStyle = '#888';
  for (let i = 0; i < 9; i++) { const a = i / 9 * 7; ctx.beginPath(); ctx.arc(c.x + Math.cos(a) * 17, c.y + Math.sin(a) * 12, 4.5, 0, 7); ctx.fill(); }
  ctx.strokeStyle = '#4a2c14'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(c.x - 11, c.y - 6); ctx.lineTo(c.x + 11, c.y + 6); ctx.moveTo(c.x - 11, c.y + 6); ctx.lineTo(c.x + 11, c.y - 6); ctx.stroke();
  ctx.lineCap = 'butt';
  // the fire: always burning, since a camp is razed (taken out of `camps`) with its last hunter
  const f = 1 + Math.sin(now * 13) * 0.12 + Math.sin(now * 7.3) * 0.08;
  ctx.fillStyle = '#ff7a1f'; ctx.beginPath(); ctx.ellipse(c.x, c.y - 6 * f, 10 * f, 13 * f, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.ellipse(c.x, c.y - 4 * f, 5.5 * f, 8 * f, 0, 0, 7); ctx.fill();
  if (Math.random() < 0.15) parts.push({ x: c.x + (Math.random() - .5) * 8, y: c.y - 14, vx: (Math.random() - .5) * 20, vy: -50, life: 0.7, t: 0, c: '#ffb347', s: 2 });
}
function drawTent(c) {
  const x = c.x - 6, y = c.y - 58;
  shadow(x + 6, y + 26, 44, 12, 0.2);
  ctx.fillStyle = '#c9b183'; ctx.beginPath(); ctx.moveTo(x - 40, y + 24); ctx.lineTo(x, y - 22); ctx.lineTo(x + 2, y + 24); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e2cfa3'; ctx.beginPath(); ctx.moveTo(x + 2, y + 24); ctx.lineTo(x, y - 22); ctx.lineTo(x + 42, y + 24); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#3b2a1a'; ctx.beginPath(); ctx.moveTo(x - 9, y + 24); ctx.lineTo(x + 1, y); ctx.lineTo(x + 11, y + 24); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x, y - 22); ctx.lineTo(x, y - 30); ctx.stroke();
}
function drawHunter(h) {
  ctx.save();
  ctx.translate(h.x, h.y);
  shadow(0, 8, 22, 10, 0.28);
  ctx.translate(0, -6);
  ctx.rotate(h.a);
  ctx.scale(1.35, 1.35); // people are bigger than beavers
  const st = h.moving ? Math.sin(h.walk * 1.2) * 5 : 0;
  ctx.fillStyle = '#2e2418'; // boots
  ctx.beginPath(); ctx.ellipse(st, -8, 6, 4, 0, 0, 7); ctx.ellipse(-st, 8, 6, 4, 0, 0, 7); ctx.fill();
  const HK = HUNTER_KINDS[0], coat = h.hurt > 0 ? '#d0453a' : HK.coat;
  ctx.fillStyle = coat; ctx.beginPath(); ctx.ellipse(0, 0, 11, 17, 0, 0, 7); ctx.fill();          // shoulders / coat
  ctx.fillStyle = HK.vest; ctx.beginPath(); ctx.ellipse(-2, 0, 6, 13, 0, 0, 7); ctx.fill();         // vest
  // musket held forward
  ctx.save();
  ctx.fillStyle = '#5a3a1f'; ctx.fillRect(2, 3, 22, 4);
  ctx.fillStyle = '#2b2b2b'; ctx.fillRect(22, 4, 18, 2.4);
  ctx.fillStyle = '#e0b48a'; ctx.beginPath(); ctx.arc(10, 8, 3.6, 0, 7); ctx.arc(18, 5, 3.6, 0, 7); ctx.fill(); // hands
  ctx.restore();
  ctx.fillStyle = '#e0b48a'; ctx.beginPath(); ctx.arc(2, 0, 7, 0, 7); ctx.fill();                     // head
  ctx.fillStyle = HK.hat; ctx.beginPath(); ctx.ellipse(1, 0, 10, 11, 0, 0, 7); ctx.fill();         // hat brim
  ctx.fillStyle = HK.crown; ctx.beginPath(); ctx.arc(1, 0, 6.5, 0, 7); ctx.fill();                   // crown
  ctx.restore();
  foeBar(h, h.y - 52, 36, 5, '#ffb347');
  if (h.st === 'search') { ctx.font = '900 18px Trebuchet MS, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffd23f'; ctx.fillText('?', h.x, h.y - 50); }
}
// The shot telegraph. While tracking, a red lane narrows from wide onto the target and a reticle
// ring closes in (how full it is = how soon the lock comes). Once locked the lane freezes at the
// real hit width and flashes: anything inside it when the musket fires gets hit, so step out.
function drawAimLane(h, range) {
  const lockAt = AIM_T - LOCK_T;
  const p = h.locked ? 1 : Math.min(1, h.t / lockAt);
  const tx = h.locked ? h.aimX : h.target.x, gy = h.locked ? h.aimY : h.target.y, ty = gy - hillH(tx, gy);
  const ang = Math.atan2(gy - h.y, tx - h.x), c = Math.cos(ang), sn = Math.sin(ang);
  const mx = h.x + c * 50, my = h.y - 8 + sn * 50, L = range * 1.4;
  const near = h.locked ? LANE_W : LANE_W * 0.5, far = h.locked ? LANE_W : LANE_W + (1 - p) * 90;
  const flash = h.locked ? 0.5 + 0.5 * Math.sin(now * 40) : 0;
  // the lane's two edges, each from beside the muzzle (a) to the far end (b)
  const ax1 = mx - sn * near, ay1 = my + c * near, bx1 = mx + c * L - sn * far, by1 = my + sn * L + c * far;
  const ax2 = mx + sn * near, ay2 = my - c * near, bx2 = mx + c * L + sn * far, by2 = my + sn * L - c * far;
  ctx.fillStyle = h.locked ? `rgba(255,40,30,${0.28 + 0.22 * flash})` : `rgba(255,60,40,${0.1 + 0.18 * p})`;
  ctx.beginPath(); groundLine(ax1, ay1, bx1, by1); groundLine(bx2, by2, ax2, ay2); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = h.locked ? 'rgba(255,30,20,0.95)' : `rgba(255,70,50,${0.4 + 0.4 * p})`;
  ctx.lineWidth = h.locked ? 3 : 2; if (!h.locked) ctx.setLineDash([8, 6]);
  for (const q of [[ax1, ay1, bx1, by1], [ax2, ay2, bx2, by2]]) { ctx.beginPath(); groundLine(...q); ctx.stroke(); } ctx.setLineDash([]);
  // reticle on the target: closes as the lock nears; once locked it marks the frozen aim point
  const rr = h.locked ? LANE_W : LANE_W + (1 - p) * 55;
  ctx.strokeStyle = h.locked ? 'rgba(255,30,20,0.95)' : 'rgba(255,90,60,0.85)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(tx, ty, rr, 0, 7); ctx.stroke();
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + now * (h.locked ? 0 : 3); ctx.beginPath(); ctx.moveTo(tx + Math.cos(a) * (rr - 7), ty + Math.sin(a) * (rr - 7)); ctx.lineTo(tx + Math.cos(a) * (rr + 7), ty + Math.sin(a) * (rr + 7)); ctx.stroke(); }
  ctx.font = '900 22px Trebuchet MS, sans-serif'; ctx.textAlign = 'center';
  ctx.fillStyle = h.locked ? '#ff2a1a' : '#ff5a4a'; ctx.fillText(h.locked ? '‼' : '!', h.x, h.y - 50 - hillH(h.x, h.y));
}
// vision cones, aim lines and musket flashes: drawn over the night so you can always see them
function drawHunterSight() {
  const full = sightOf();
  for (const h of hunters) {
    const range = full * (h.st === 'aim' ? 1 : hushX());
    if (Math.hypot(h.x - player.x, h.y - player.y) > range + 1400) continue;
    const hot = h.st === 'aim', warm = h.st === 'search' || h.st === 'return';
    const col = hot ? '255,70,50' : warm ? '255,170,60' : '255,235,120';
    const hy = h.y - hillH(h.x, h.y), g = ctx.createRadialGradient(h.x, hy, 20, h.x, hy, range);
    g.addColorStop(0, `rgba(${col},${hot ? 0.34 : 0.26})`); g.addColorStop(1, `rgba(${col},0.06)`);
    ctx.fillStyle = g;
    const rim = k => [h.x + Math.cos(h.a + HUNTER_FOV * k) * range, h.y + Math.sin(h.a + HUNTER_FOV * k) * range];
    ctx.beginPath(); groundLine(h.x, h.y, ...rim(-1)); // (it lies over the ground, hills and all)
    for (let i = -9; i < 9; i++) { const [x, y] = rim(i / 9); ctx.lineTo(x, y - hillH(x, y)); }
    groundLine(...rim(1), h.x, h.y); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = `rgba(${col},0.55)`; ctx.lineWidth = 2; ctx.setLineDash([10, 8]); ctx.stroke(); ctx.setLineDash([]);
    if (h.st === 'aim' && h.t >= 0 && h.target) drawAimLane(h, full);
  }
  for (const sh of shots) {
    const f = 1 - (now - sh.t0) / 0.25;
    ctx.strokeStyle = `rgba(255,243,176,${f})`; ctx.lineWidth = 3;
    const y1 = sh.y1 - hillH(sh.x1, sh.y1), y2 = sh.y2 - hillH(sh.x2, sh.y2); ctx.beginPath(); ctx.moveTo(sh.x1, y1); ctx.lineTo(sh.x2, y2); ctx.stroke();
    ctx.fillStyle = `rgba(255,220,120,${f})`; ctx.beginPath(); ctx.arc(sh.x1, y1, 9 * f + 3, 0, 7); ctx.fill();
  }
}
const BAND_W = 5.25; // how wide a job's head band is drawn
// What a demolition beaver throws, by Blast tier, drawn round (0, 0) with its lit fuse to the right (the owner's:
// "from small dynamite with small explosion, to TNT, to something then larger"): a small stick of dynamite, a block
// of TNT, a powder keg, a steel nitro barrel, then a big round bomb. `ph` staggers the fuses' flicker.
function drawCharge(T, ph) {
  let fx = 6; // where the fuse leaves it
  if (T <= 0) { ctx.fillStyle = '#d5352b'; ctx.beginPath(); ctx.roundRect(-5, -1.6, 10, 3.2, 1.4); ctx.fill(); fx = 5; }
  else if (T === 1) {
    ctx.fillStyle = '#c62f26'; ctx.beginPath(); ctx.roundRect(-7, -5, 14, 10, 1.5); ctx.fill();
    ctx.fillStyle = '#f4ead2'; ctx.fillRect(-7, -1.8, 14, 3.6);
    ctx.fillStyle = '#3b2412'; ctx.font = '900 4px Trebuchet MS, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('TNT', 0, 0.2); ctx.textBaseline = 'alphabetic';
    fx = 7;
  } else if (T === 2) {
    ctx.fillStyle = '#7a4b25'; ctx.beginPath(); ctx.roundRect(-8, -6.5, 16, 13, 4); ctx.fill();
    ctx.strokeStyle = '#3b2412'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(-3.5, -6.5); ctx.lineTo(-3.5, 6.5); ctx.moveTo(3.5, -6.5); ctx.lineTo(3.5, 6.5); ctx.stroke();
    fx = 8;
  } else if (T === 3) {
    ctx.fillStyle = '#3d4a5c'; ctx.beginPath(); ctx.roundRect(-9, -7.5, 18, 15, 3); ctx.fill();
    ctx.fillStyle = '#ffd23f'; ctx.fillRect(-5.5, -7.5, 2.6, 15); ctx.fillRect(3, -7.5, 2.6, 15);
    fx = 9;
  } else {
    const r = 9 + (T - 4) * 1.5;
    ctx.fillStyle = '#1d1f26'; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.beginPath(); ctx.arc(-r * 0.35, -r * 0.35, r * 0.3, 0, 7); ctx.fill();
    ctx.fillStyle = '#6b6f7a'; ctx.fillRect(r - 2, -2.2, 3.5, 4.4);
    fx = r + 1.5;
  }
  ctx.strokeStyle = '#3b2412'; ctx.lineWidth = 1.2; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(fx, 0); ctx.lineTo(fx + 4, -2); ctx.stroke();
  ctx.fillStyle = Math.sin(now * 30 + ph) > 0 ? '#fff3a0' : '#ff9a3c'; ctx.beginPath(); ctx.arc(fx + 4.5, -2.5, 2 + Math.min(T, 4) * 0.25, 0, 7); ctx.fill();
}
// A healer's wand: a short stick in its paw with a small bright tip, whose colour is the Blessing tier's. It is flicked
// forward and glows as it heals (k 0 to 1).
const PRAY_T = 0.8, WAND_X = 22; // secs a flick takes; where the tip is
const WAND_COL = ['#a5d86a', '#4fae4a', '#ff9a3c', '#ffd23f', '#a78bff', '#5fd0ff', '#ff7ab8'];
const prayX = b => { const u = (now - (b.prayT === undefined ? -9 : b.prayT)) / PRAY_T; return u < 0 || u >= 1 ? 0 : u < 0.2 ? u / 0.2 : 1 - (u - 0.2) / 0.8; };
function drawWand(T, k) {
  ctx.save(); ctx.translate(WAND_X + k * 5, 13); ctx.lineCap = 'round';
  ctx.strokeStyle = '#3a2418'; ctx.lineWidth = 3.6; ctx.beginPath(); ctx.moveTo(-12, 0); ctx.lineTo(0, 0); ctx.stroke();
  ctx.strokeStyle = '#a3703c'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = WAND_COL[T]; ctx.strokeStyle = '#3a2418'; ctx.lineWidth = 1; blob(0, 0, 3.2, 3.2); ctx.stroke();
  ctx.restore();
}
// THE WANDS' GLOW (the owner's, 2026-12-28): a healer's wand tip glows only while it is healing: dark with
// nobody hurt in reach, growing over the MEND_CD secs a heal charges, brightest as it lands (b.wand, updateHealers). a = its share now: by day it is part of the beaver, by night
// it is drawn over the dark (draw), and it passes from one to the other with darkness().
function drawWandGlow(b, scale, a) {
  const k = b.wand || 0; if (a <= 0 || k < 0.02) return;
  const R = 6 + 7 * k, bob = b.moving ? Math.sin(b.walk) * 1.5 : 0;
  const lx = (WAND_X + prayX(b) * 5) * scale, ly = 13 * scale, c = Math.cos(b.a), n = Math.sin(b.a), x = b.x + lx * c - ly * n, y = b.y + bob - 4 + lx * n + ly * c;
  ctx.save(); ctx.globalAlpha = Math.min(1, k * 5) * (0.4 + 0.6 * k) * a;
  const g = ctx.createRadialGradient(x, y, 0, x, y, R);
  g.addColorStop(0, 'rgba(255,255,240,1)'); g.addColorStop(0.35, 'rgba(255,240,165,.8)'); g.addColorStop(1, 'rgba(255,215,90,0)');
  ctx.fillStyle = g; blob(x, y, R, R); ctx.restore();
}
function drawBeaver(b, scale, tint) {
  if (ctx !== litC && kitLight(b) >= 0.01) { onHill(b, 110, () => drawBeaver(b, scale, tint)); return; }
  ctx.save();
  ctx.translate(b.x, b.y);
  shadow(0, 6, 20 * scale, 9 * scale, 0.25);
  const bob = b.moving ? Math.sin(b.walk) * 1.5 : b.eat ? Math.sin(now * 3 + b.x * 0.05) * 1.6 : 0; // a beaver growing up in the pond bobs in the water
  ctx.translate(0, bob - 4);
  ctx.rotate(b.a);
  ctx.scale(scale, scale);
  if (b.eat && b.chomp > 0) ctx.translate(Math.sin(b.chomp * Math.PI) * 6, 0); // it ducks forward at the lily on each bite
  if (b.job === 'warrior' && b.jab > 0) ctx.translate(jabExt(b) * JAB_LUNGE, 0); // the jab: it lunges in behind the spear
  const body = tint || '#8b5a2b', dark = '#5e3a1a';
  // tail
  const tailWag = b.moving ? Math.sin(b.walk * 0.7) * 0.25 : 0;
  ctx.save(); ctx.rotate(tailWag);
  const hitBlink = (b.hitT > 0 || b.fightT > 0) && Math.floor(now * 6) % 2 === 0; // just hit, or a fighter in a fight: the tail blinks red, 3 times a second
  ctx.fillStyle = hitBlink ? '#ff2a1a' : '#4a3020';
  ctx.beginPath(); ctx.ellipse(-26, 0, 13, 9, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = hitBlink ? '#9a0f08' : '#3a2418'; ctx.lineWidth = 1;
  for (let i = -6; i <= 6; i += 4) { ctx.beginPath(); ctx.moveTo(-36, i); ctx.lineTo(-16, i); ctx.stroke(); }
  ctx.restore();
  // feet
  ctx.fillStyle = dark;
  const st = b.moving ? Math.sin(b.walk) * 4 : 0;
  ctx.beginPath(); ctx.ellipse(-6 + st, -12, 5, 3.5, 0, 0, 7); ctx.ellipse(-6 - st, 12, 5, 3.5, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(8 - st, -11, 4, 3, 0, 0, 7); ctx.ellipse(8 + st, 11, 4, 3, 0, 0, 7); ctx.fill();
  // body
  ctx.fillStyle = b.job === 'stalker' ? '#7d58b8' : body;
  ctx.beginPath(); ctx.ellipse(-2, 0, 18, 13, 0, 0, 7); ctx.fill();
  for (let i = 0; i < b.logs; i++) { // a worker's load: up to 4 logs on its back (b.logs)
    const lx = -8 + (i % 2) * 6, ly = -9 + i * 5.5;
    ctx.fillStyle = '#8b5a2b';
    ctx.fillRect(lx - 3, ly - 2, 14, 4.5);
    ctx.fillStyle = '#e1b77e';
    ctx.beginPath(); ctx.ellipse(lx + 11, ly + 0.2, 1.6, 2.3, 0, 0, 7); ctx.fill();
  }
  // head
  const hx = 15 + b.chomp * 3;
  if (b.job === 'stalker') ctx.fillStyle = body; // (its face is an ordinary beaver's)
  ctx.beginPath(); ctx.arc(hx, 0, 10, 0, 7); ctx.fill();
  // ears
  ctx.fillStyle = dark;
  ctx.beginPath(); ctx.arc(hx - 4, -8, 3, 0, 7); ctx.arc(hx - 4, 8, 3, 0, 7); ctx.fill();
  // snout
  ctx.fillStyle = '#a8764a';
  ctx.beginPath(); ctx.ellipse(hx + 7, 0, 5, 6, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#2b1a10';
  ctx.beginPath(); ctx.arc(hx + 11, 0, 2.2, 0, 7); ctx.fill();
  // teeth
  ctx.fillStyle = '#fffbe8';
  const tl = 4 + b.chomp * 2;
  ctx.fillRect(hx + 11, -2.6, tl, 2.4); ctx.fillRect(hx + 11, 0.2, tl, 2.4);
  // eyes
  ctx.fillStyle = '#111';
  ctx.beginPath(); ctx.arc(hx + 3, -5, 1.8, 0, 7); ctx.arc(hx + 3, 5, 1.8, 0, 7); ctx.fill();
  // Head bands tell the jobs apart at a glance: workers blue, warriors red, demolition yellow (archers have their
  // hood). BAND_W is 1.5x the 3.5 the warriors' band began at; the owner asked for thicker, and for these colours.
  const band = col => { ctx.fillStyle = col; ctx.fillRect(hx - 5.5, -10, BAND_W, 20); };
  if (b.job === 'worker') {
    band('#3f8fe0');
    // what the workers have been given: something to carry wood in (Haul tier) and a tool (Chop tier), swung forward
    // on each chop
    const hT = LOOK_T(Math.floor(handLv('haul') / TIER_N)), cT = LOOK_T(Math.floor(handLv('chop') / TIER_N));
    const ex = (b.chomp || 0) * 9;
    ctx.lineCap = 'round';
    if (hT === 1) { ctx.strokeStyle = '#d9b36a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(-5, 0, 11, 10, 0, 0, 7); ctx.stroke(); }   // bark basket
    else if (hT === 2) { ctx.strokeStyle = '#5e3a1a'; ctx.lineWidth = 2.5; ctx.strokeRect(-17, -11, 22, 22); ctx.beginPath(); ctx.moveTo(-17, -11); ctx.lineTo(5, 11); ctx.moveTo(-17, 11); ctx.lineTo(5, -11); ctx.stroke(); } // pack frame
    else if (hT === 3) { // travois: two poles dragged behind, the load lashed between them
      ctx.strokeStyle = '#7a4b25'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(-8, -7); ctx.lineTo(-46, -12); ctx.moveTo(-8, 7); ctx.lineTo(-46, 12); ctx.stroke();
      ctx.lineWidth = 1.5; for (const px of [-28, -36, -44]) { ctx.beginPath(); ctx.moveTo(px, -9.5 - (px + 28) * -0.13); ctx.lineTo(px, 9.5 + (px + 28) * -0.13); ctx.stroke(); }
      if (b.logs) { ctx.fillStyle = '#9c6a3a'; for (const py of [-5, 2]) { ctx.beginPath(); ctx.roundRect(-43, py, 16, 4.5, 2); ctx.fill(); } }
    } else if (hT === 4) { // wheelbarrow, pushed in front
      ctx.strokeStyle = '#5e3a1a'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(22, -9); ctx.lineTo(34, -8); ctx.moveTo(22, 9); ctx.lineTo(34, 8); ctx.stroke();
      ctx.fillStyle = '#8a8f98'; ctx.beginPath(); ctx.roundRect(33, -10, 17, 20, 4); ctx.fill();
      ctx.fillStyle = b.logs ? '#9c6a3a' : '#6d7279'; ctx.beginPath(); ctx.roundRect(36, -7, 11, 14, 3); ctx.fill();
      ctx.fillStyle = '#222'; ctx.beginPath(); ctx.roundRect(50, -3, 7, 6, 2); ctx.fill();
    } else if (hT >= 5) { // hand cart and log cart, towed behind
      ctx.strokeStyle = '#5e3a1a'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(-34, 0); ctx.lineTo(-44, 0); ctx.stroke();
      ctx.fillStyle = '#222'; ctx.beginPath(); ctx.roundRect(-60, -16, 10, 5, 2); ctx.roundRect(-60, 11, 10, 5, 2); ctx.fill();
      ctx.fillStyle = '#7a4b25'; ctx.beginPath(); ctx.roundRect(-68, -12, 26, 24, 3); ctx.fill();
      if (b.logs) for (let i = 0; i < 3; i++) { ctx.fillStyle = '#9c6a3a'; ctx.beginPath(); ctx.roundRect(-66, -9 + i * 7, 22, 5, 2.5); ctx.fill(); ctx.fillStyle = '#e1b77e'; ctx.beginPath(); ctx.arc(-45, -6.5 + i * 7, 2, 0, 7); ctx.fill(); }
    }
    if (cT >= 1 && cT <= 3) { // flint hatchet, bronze axe, iron axe: a longer haft and a bigger, brighter head each time
      const hx2 = [0, 22, 26, 30][cT] + ex; // where the haft ends and the head sits
      ctx.strokeStyle = '#7a4b25'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(4 + ex, 15); ctx.lineTo(hx2, 15); ctx.stroke();
      ctx.fillStyle = ['', '#5a5a62', '#c98a3c', '#c9d2dc'][cT];
      ctx.beginPath(); ctx.moveTo(hx2 - 3, 15); ctx.lineTo(hx2 + 3, [0, 8, 6.5, 5][cT]); ctx.lineTo(hx2 + [0, 6, 7.5, 9][cT], 12); ctx.lineTo(hx2 + 3, 16); ctx.closePath(); ctx.fill();
    } else if (cT === 4 || cT === 5) { // bow saw, crosscut saw
      ctx.strokeStyle = '#7a4b25'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(2 + ex, 15); ctx.lineTo(9 + ex, 15); ctx.stroke();
      ctx.fillStyle = '#d6dbe0'; ctx.beginPath(); ctx.moveTo(9 + ex, 12); ctx.lineTo(42 + ex, 13.5); ctx.lineTo(42 + ex, 16); ctx.lineTo(9 + ex, 18); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#8a8f98'; for (let i = 0; i < 8; i++) ctx.fillRect(11 + i * 4 + ex, 17, 2, 2.5);
    } else if (cT >= 6) { // chainsaw
      ctx.fillStyle = '#e8762a'; ctx.beginPath(); ctx.roundRect(4 + ex, 10, 15, 10, 3); ctx.fill();
      ctx.fillStyle = '#333'; ctx.fillRect(8 + ex, 8, 7, 3);
      ctx.fillStyle = '#c9d2dc'; ctx.beginPath(); ctx.roundRect(18 + ex, 12.5, 24, 5, 2.5); ctx.fill();
      ctx.fillStyle = '#444'; for (let i = 0; i < 6; i++) ctx.fillRect(20 + i * 4 + ex + (b.chomp > 0 ? (now * 90) % 4 : 0), 12, 2, 1.5);
    }
  }
  if (b.job === 'warrior') {
    // their Armor tier shows as a vest, their Arms tier as the spear
    const aT = LOOK_T(tierOf('armor')), sT = LOOK_T(Math.floor(handLv('arms') / TIER_N));
    if (aT >= 1) { ctx.fillStyle = ['', '#a8763e', '#6b4a2a', '#4a2f1c', '#c98a3c', '#8a8f98', '#c9d2dc'][aT]; ctx.beginPath(); ctx.roundRect(-13, -10, 18, 20, 5); ctx.fill(); if (aT >= 4) { ctx.strokeStyle = '#5a6068'; ctx.lineWidth = 1; for (const py of [-4, 3]) { ctx.beginPath(); ctx.moveTo(-13, py); ctx.lineTo(5, py); ctx.stroke(); } } }
    band('#d0453a'); // the warriors' red headband
    // the jab (the owner's, 2026-12-21: the old 14px slide wasn't enough): b.jab runs 1 -> 0 over 0.25s from the
    // hit. The spear shoots out JAB_REACH px in the first JAB_OUT of it, tilting in toward the foe's middle, and
    // eases back; the body lunges JAB_LUNGE px with it (drawBeaver), and a pale streak trails the head.
    const ext = jabExt(b), tilt = -0.2 * ext, ex = ext * JAB_REACH;
    ctx.save(); ctx.translate(-6, 15); ctx.rotate(tilt); ctx.translate(6, -15);
    ctx.lineCap = 'round';
    // sharpened stick (short, just a point), wooden spear (fire-hardened tip), flint spear, bronze spear, then pikes
    // (longer, bright head). Drawn 1.25x the old size (the owner's: "a bit bigger").
    const tipX = sT >= 4 ? 46 : sT === 0 ? 30 : 37;
    ctx.strokeStyle = '#3a2418'; ctx.lineWidth = 5.6;
    ctx.beginPath(); ctx.moveTo(-22 + ex, 15); ctx.lineTo(tipX + ex, 15); ctx.stroke();
    ctx.strokeStyle = '#8a5a2e'; ctx.lineWidth = 3.8;
    ctx.beginPath(); ctx.moveTo(-22 + ex, 15); ctx.lineTo(tipX + ex, 15); ctx.stroke();
    const hw = sT === 0 ? 2.2 : 5.2, hl = sT === 0 ? 9 : sT >= 4 ? 19 : 14;
    if (ext > 0.35) { // a streak behind the head while it is out
      ctx.strokeStyle = `rgba(255,248,230,${0.55 * ext})`; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(tipX + ex - 22 * ext, 15); ctx.lineTo(tipX + ex + hl * 0.5, 15); ctx.stroke();
    }
    ctx.fillStyle = ['#7a4b25', '#5e3a1a', '#4a4a55', '#c98a3c', '#dfe6ee', '#dfe6ee', '#dfe6ee'][sT];
    ctx.strokeStyle = '#2a1a10'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(tipX - 1 + ex, 15 - hw); ctx.lineTo(tipX + hl + ex, 15); ctx.lineTo(tipX - 1 + ex, 15 + hw); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  if (b.job === 'archer') {
    // Garb tier shows as a cloak over the back and a hood (green at first, so archers never look like the
    // red-banded warriors); Bows tier as what's in hand: a sling, a short bow, a longbow. A quiver once they have a bow.
    const gT = LOOK_T(tierOf('garb')), wT = LOOK_T(tierOf('bow')), col = ['#6f9a3c', '#b39468', '#8a6a48', '#6b4a2a', '#5a4434', '#4a4f5c', '#2f7a72'][gT];
    ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(-15, -9, 15 + gT, 18, 6); ctx.fill();
    if (gT >= 4) { ctx.fillStyle = gT === 6 ? '#e8f4f0' : '#c9b08a'; for (const [px, py] of [[-10, -5], [-10, 5], [-4, 0]]) { ctx.beginPath(); ctx.arc(px, py, 1.4, 0, 7); ctx.fill(); } }
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(hx - 2, 0, 9.5, Math.PI / 2, Math.PI * 1.5); ctx.fill();
    ctx.lineCap = 'round';
    if (wT >= 1) { // quiver across the back
      ctx.strokeStyle = '#5e3a1a'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(-14, -11); ctx.lineTo(-3, -4); ctx.stroke();
      ctx.strokeStyle = '#f2ead8'; ctx.lineWidth = 1.6; for (const o of [-1.5, 1.5]) { ctx.beginPath(); ctx.moveTo(-16 + o, -12 - o); ctx.lineTo(-19 + o, -14 - o); ctx.stroke(); }
    }
    const pull = (b.jab || 0) * 5; // just loosed: the string snaps forward
    if (wT === 0) { // sling: a strap and a stone, whirled out on a shot
      ctx.strokeStyle = '#7a4b25'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(8, 12); ctx.lineTo(17 + pull * 2, 16); ctx.stroke();
      ctx.fillStyle = '#8d8d95'; ctx.beginPath(); ctx.arc(18 + pull * 2, 16, 3, 0, 7); ctx.fill();
    } else {
      // short bow, hunting bow (bigger), recurve (bigger again, pale wood, tips curled forward), then the longbows
      const R = [0, 12, 14, 15.5, 17, 17, 17][wT], bx = 12;
      ctx.strokeStyle = wT >= 4 ? '#c9a15a' : wT === 3 ? '#d9b98a' : '#7a4b25'; ctx.lineWidth = wT >= 3 ? 3 : 2.5;
      ctx.beginPath(); ctx.arc(bx, 0, R, -1.15, 1.15); ctx.stroke();                 // the stave, bowed forward across the body
      const ex = bx + Math.cos(1.15) * R, ey = Math.sin(1.15) * R;
      if (wT === 3) { ctx.beginPath(); ctx.moveTo(ex, -ey); ctx.lineTo(ex + 4, -ey - 2); ctx.moveTo(ex, ey); ctx.lineTo(ex + 4, ey + 2); ctx.stroke(); }
      ctx.strokeStyle = '#f2ead8'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(ex, -ey); ctx.lineTo(ex - 4 + pull, 0); ctx.lineTo(ex, ey); ctx.stroke(); // the string
    }
  }
  if (b.job === 'demo') {
    // a hi-vis vest and a yellow hard hat, and what it's about to throw (drawCharge, by Blast tier)
    const T = LOOK_T(tierOf('blast'));
    ctx.fillStyle = '#f08a24'; ctx.beginPath(); ctx.roundRect(-14, -9, 15, 18, 6); ctx.fill();
    ctx.fillStyle = '#ffe14d'; ctx.fillRect(-11, -9, 2.5, 18); ctx.fillRect(-5, -9, 2.5, 18);
    ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.arc(hx - 1, 0, 10, Math.PI / 2, Math.PI * 1.5); ctx.fill();
    ctx.strokeStyle = '#b8860b'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(hx - 1, -11); ctx.lineTo(hx - 1, 11); ctx.stroke();      // the brim
    ctx.beginPath(); ctx.moveTo(hx - 10, 0); ctx.lineTo(hx - 2, 0); ctx.stroke();         // the ridge
    band('#ffe14d'); ctx.strokeStyle = '#b8860b'; ctx.lineWidth = 1; ctx.strokeRect(hx - 5.5, -10, BAND_W, 20); // the yellow band, edged so it shows on the yellow hat
    if (!(b.jab > 0.35)) { ctx.save(); ctx.translate(14, 14); drawCharge(T, b.x); ctx.restore(); } // in hand (it has just left the hand right after a throw)
  }
  if (b.job === 'healer') { // plain white, their colour (the owner's): a vest, the head band and a little wand
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#8d8478'; ctx.lineWidth = 1; // (edged, so the white shows on snow)
    ctx.beginPath(); ctx.roundRect(-14, -9.5, 17, 19, 6); ctx.fill(); ctx.stroke();
    band('#ffffff'); ctx.strokeRect(hx - 5.5, -10, BAND_W, 20);
    drawWand(LOOK_T(tierOf('bless')), prayX(b));
  }
  if (b.job === 'stalker') { // a solid purple body (above) and one deeper purple head band, nothing more (the owner's); a dagger in each paw
    const T = LOOK_T(tierOf('stab')), out = b.lash || 0;
    ctx.fillStyle = '#7d58b8'; ctx.beginPath(); ctx.arc(hx, 0, 11, Math.PI * 0.67, Math.PI * 1.33); ctx.closePath(); ctx.fill(); // purple right up to the band: no strip of fur behind it
    band('#54368a');
    if (b.shade > 0.4) { ctx.fillStyle = '#ffffff'; blob(hx + 3, -4.6, 1.9, 1.5); blob(hx + 3, 4.6, 1.9, 1.5); } // eyes alight in the shadow
    const L = [9, 11, 13, 15, 16, 18, 20][T], col = ['#efe6cf', '#6d6d78', '#d99a4a', '#c9d2dc', '#eaf0f6', '#dfe6ee', '#c79bff'][T];
    for (const sd of [-1, 1]) { ctx.save(); ctx.translate(10 + out * 9, sd * 13); ctx.rotate(-sd * (0.5 - out * 0.85)); // held out to the sides, crossed in front on a stab
      ctx.fillStyle = '#4a2f1c'; ctx.fillRect(-4, -1.6, 6, 3.2);
      ctx.fillStyle = col; ctx.strokeStyle = '#1a1222'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(2, -2.6); ctx.quadraticCurveTo(L * 0.7, T >= 5 ? -5 : -2.6, L + 2, 0); ctx.lineTo(2, 2.6); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore(); }
  }
  if (b.bow) {
    ctx.fillStyle = '#ff6fb0';
    ctx.beginPath(); ctx.moveTo(hx - 5, 0); ctx.lineTo(hx - 11, -7); ctx.lineTo(hx - 1, -6); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(hx - 5, 0); ctx.lineTo(hx - 11, 7); ctx.lineTo(hx - 1, 6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#d94f93'; ctx.beginPath(); ctx.arc(hx - 5, 0, 2.2, 0, 7); ctx.fill();
  }
  ctx.restore();
  if (b.job === 'archer' && hunt.item === 'fire') { // fire-tipped arrows on: an ember on the quiver (on the stone, with a sling), upright whichever way it faces
    const [ex, ey] = tierOf('bow') ? [-15, -12] : [18 + (b.jab || 0) * 10, 16], c = Math.cos(b.a) * scale, s = Math.sin(b.a) * scale;
    drawEmber(b.x + ex * c - ey * s, b.y + bob - 4 + ex * s + ey * c, scale, b.emb || (b.emb = 1 + Math.random() * 6)); // (its own flicker, the same while it walks)
  }
  if (b.job === 'healer') drawWandGlow(b, scale, 1 - darkness());
  if (b === player) drawCrown(b.x + Math.cos(b.a) * hx * scale, b.y + bob - 4 + Math.sin(b.a) * hx * scale - 7 * scale, scale);
}
// The golden crown on your own beaver's head, so you can pick the leader out of the family at a glance. It's
// drawn upright whichever way the beaver faces (a crown lying on its side or upside down doesn't read as one).
// a small flame that flickers, with a spark rising off it now and then
function drawEmber(x, y, s, ph) {
  const f = 1 + 0.16 * Math.sin(now * 11 + ph) + 0.1 * Math.sin(now * 17 + ph * 2), sway = Math.sin(now * 7 + ph) * 1.6;
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  ctx.fillStyle = 'rgba(255,140,40,.28)'; blob(0, -3, 9 * f, 9 * f);
  for (const [w, h, c] of [[4.6, 13, '#f0561d'], [3.1, 8.5, '#ffa62b'], [1.6, 4.6, '#fff0b0']]) {
    ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(sway, 2 - h * f);
    ctx.quadraticCurveTo(w * 1.3, -1, 0, 3); ctx.quadraticCurveTo(-w * 1.3, -1, sway, 2 - h * f); ctx.fill();
  }
  const u = (now * 0.8 + ph) % 1; ctx.globalAlpha = 1 - u; ctx.fillStyle = '#ffc04a'; blob(Math.sin(ph + u * 5) * 4, -9 - u * 13, 1.2, 1.2);
  ctx.restore();
}
function drawCrown(x, y, s) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  ctx.lineJoin = 'round';
  ctx.beginPath(); // band and three points
  ctx.moveTo(-9, 4); ctx.lineTo(-10, -5); ctx.lineTo(-5, -0.5); ctx.lineTo(0, -8); ctx.lineTo(5, -0.5); ctx.lineTo(10, -5); ctx.lineTo(9, 4); ctx.closePath();
  ctx.fillStyle = '#ffd23f'; ctx.fill();
  ctx.strokeStyle = '#a8740f'; ctx.lineWidth = 1.4; ctx.stroke();
  ctx.fillStyle = '#fff1a8'; ctx.fillRect(-8, 1.2, 16, 1.6); // shine along the band
  ctx.fillStyle = '#ffe680';                                  // a ball on each point
  for (const [px, py] of [[-10, -5.5], [0, -8.5], [10, -5.5]]) { ctx.beginPath(); ctx.arc(px, py, 1.7, 0, 7); ctx.fill(); ctx.stroke(); }
  ctx.fillStyle = '#e0304a'; ctx.beginPath(); ctx.arc(0, -1.5, 1.9, 0, 7); ctx.fill(); // the jewel
  ctx.restore();
}

// zombie beaver: grey-green, arms out, red eyes, a ragged lurch; claws up out of the ground when it rises
function drawZombie(z) {
  ctx.save();
  if (z.rise < 1) { ctx.globalAlpha = z.rise; ctx.translate(0, (1 - z.rise) * 10); }
  if (z.dust) ctx.globalAlpha = Math.max(0, 1 - z.dust / 1.6);
  const fake = { x: z.x, y: z.y, a: z.a + Math.sin(now * 4 + z.lurch) * 0.12, walk: z.walk, moving: z.moving, chomp: z.bite };
  // arms reaching forward
  ctx.save(); ctx.translate(z.x, z.y - 4); ctx.rotate(fake.a);
  ctx.strokeStyle = '#4f6440'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  const reach = 26 + z.bite * 6 + Math.sin(now * 5 + z.lurch) * 2;
  ctx.beginPath(); ctx.moveTo(4, -10); ctx.lineTo(reach, -8); ctx.moveTo(4, 10); ctx.lineTo(reach - 2, 9); ctx.stroke();
  ctx.restore();
  drawBeaver(fake, 0.95, z.hurt > 0 ? '#c86a5a' : '#6f8a5a');
  // red eyes and a stitch over the beaver's own face
  ctx.save(); ctx.translate(z.x, z.y - 4); ctx.rotate(fake.a); ctx.scale(0.95, 0.95);
  const hx = 15 + z.bite * 3;
  ctx.fillStyle = '#ff3b2a'; ctx.beginPath(); ctx.arc(hx + 3, -5, 2.2, 0, 7); ctx.arc(hx + 3, 5, 2.2, 0, 7); ctx.fill();
  ctx.strokeStyle = '#2b2b22'; ctx.lineWidth = 1.2; ctx.beginPath();
  for (let k = -8; k <= 0; k += 4) { ctx.moveTo(k - 2, -6); ctx.lineTo(k + 2, -2); }
  ctx.moveTo(-10, -4); ctx.lineTo(2, -4); ctx.stroke();
  ctx.restore();
  ctx.restore();
  if (!z.dust) foeBar(z, z.y - 34, 32, 4, '#9be36a');
}
// One of the family (the i-th of `buddies`) in its age's size and coat, with what floats over it: the nap's
// z z z, or a health bar once it is hurt.
function drawKit(b, i) {
  const age = b.age || 0, sc = isMerc(b) ? 1.15 : b.job === 'badger' ? 0.72 : kitScale(b);
  if (isMerc(b)) onHill(b, 130, () => drawMerc(b)); else if (b.job === 'badger') onHill(b, 110, () => drawBadger(b)); else if (b.job === 'stalker') drawStalker(b, sc); else drawBeaver(b, sc, b.down ? FUR_DOWN : (AGE_FUR[b.job] || AGE_FUR.worker)[age]);
  if (b.down || (b.job !== 'idle' && napDam && !b.moving)) {
    ctx.font = '900 13px Trebuchet MS, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#c9d6ff';
    ctx.fillText(b.down && !inSafeZone(b.x, b.y) ? '🩹' : 'z z z', b.x, b.y - 24 * sc / 0.8 - Math.sin(now * 3 + i) * 3);
  } else if (b.hp < maxHpOf(b)) {
    const w = 24 * AGE_SC[age], y = b.y - 6 - 30 * sc;
    hpBar(b.x - w / 2, y, w, 4, w * b.hp / maxHpOf(b), '#ff6b8a');
  }
  if (b.meat > 0 && !(napDam && !b.moving)) { // the meat it carries, over its head
    const mc = meatCap(b);
    ctx.font = '900 12px Trebuchet MS, sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = '#3b1410';
    outText(`${MEAT_IC}${b.meat}/${mc}`, b.x, b.y - 14 - 30 * sc, b.meat >= mc ? '#7fffa0' : '#ffd9cf');
  }
  if (b.gems > 0 && !(napDam && !b.moving)) { // the gems it carries, over its head
    ctx.font = '900 12px Trebuchet MS, sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = '#1b2a3b';
    outText(`${GEM_IC}${b.gems}/${GEM_CAP}`, b.x, b.y - 14 - 30 * sc, b.gems >= GEM_CAP ? '#7fffa0' : GEM_TX);
  }
}
function drawMate(m) {
  drawBeaver(m, 0.85 * KIT_SZ, '#a4683c');
  ctx.textAlign = 'center';
  if (m.st === 'wild') { // a small, quiet ♀ so several of them don't clutter the screen
    const bob = Math.sin(now * 3 + m.x) * 2;
    ctx.globalAlpha = 0.75; ctx.font = '900 15px Trebuchet MS, sans-serif'; ctx.fillStyle = '#ff7fbf';
    ctx.lineWidth = 3; ctx.strokeStyle = '#3b2412aa'; ctx.strokeText('♀', m.x, m.y - 26 + bob); ctx.fillText('♀', m.x, m.y - 26 + bob);
    ctx.globalAlpha = 1;
  } else if (m.heart > 0 || m.st === 'follow') {
    ctx.globalAlpha = m.st === 'follow' ? 0.8 : m.heart / 2;
    ctx.font = '13px sans-serif'; ctx.fillText('❤️', m.x + Math.sin(now * 3) * 6, m.y - 28 - (now * 20 % 10));
    ctx.globalAlpha = 1;
  }
  if (m.st === 'nest') {
    const room = nestHasRoom(m), f = Math.min(1, m.t / GESTATION);
    ctx.fillStyle = '#0008'; ctx.beginPath(); ctx.arc(m.x, m.y - 40, 13, 0, 7); ctx.fill();
    ctx.strokeStyle = room ? '#ff9ecf' : '#7fd3ff'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(m.x, m.y - 40, 13, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); ctx.stroke();
    ctx.font = '13px sans-serif'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff';
    ctx.fillText(room ? '🍼' : '🦫', m.x, m.y - 39); ctx.textBaseline = 'alphabetic';
  }
}

// The colour of the water (pass 1) or of the sandy bank round it (pass 0) in biome blend bi: icy up north, clear green in the southern rainforest, a little muddy between ochre banks in the eastern savanna.
const mixRgb = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
function waterCol(pass, bi) {
  let col = pass ? [61, 143, 196] : [201, 178, 122];
  col = mixRgb(col, pass ? [150, 200, 228] : [232, 238, 244], bi.N);
  col = mixRgb(col, pass ? [52, 150, 140] : [92, 80, 54], bi.S);
  col = mixRgb(col, pass ? [92, 142, 156] : [216, 172, 98], bi.E);
  return `rgb(${col.join(',')})`;
}

// Camera zoom (< 1 = zoomed out). The world viewport is the screen size divided by ZOOM.
const ZOOM0 = 0.779; // (0.82 until 2026-12-30: the owner's, 5% farther out)
let ZOOM = ZOOM0; // (the map's settings and the god's-eye view change it)
const VW = () => W / ZOOM, VH = () => H / ZOOM;
// ---------- the view leads you ----------
// Running sideways slides the view that way, so more of what's ahead shows (a trial of the owner's idea, 2026-12-30:
// a phone shows 13 m to each side, less than the 16 m a predator notices you from). lead.x is how far the view's middle
// is from you, in world px: ANYTHING THAT ASKS WHAT IS ON SCREEN, OR TURNS A SCREEN POINT INTO A PLACE, GOES BY viewX(),
// NOT player.x. It goes by how far sideways you run (straight up or down brings it back), stays where it is when you
// stand still, and goes back to the middle in Retreat, where what is behind you matters. A spring that never overshoots
// moves it, so quick zigzags hardly do. A screen wider than LEAD_FULL shows plenty already: less there.
const LEAD_M = 3.5, LEAD_T = 1.5, LEAD_FULL = 600; // metres on a phone; seconds until it is nearly there; world px across
const lead = { x: 0, v: 0, m: LEAD_M, t: LEAD_T };
const viewX = () => player.x + lead.x;
const leadMax = () => Math.min(lead.m / M_PER_CELL * CELL * Math.min(1, LEAD_FULL * ZOOM0 / W), VW() * 0.3); // (the screen's own width: zooming doesn't change it)
function updateLead(dt) {
  if (GODVIEW || dt <= 0) return;
  const w = 3.9 / lead.t, home = state.stance === 'retreat';
  const to = home ? 0 : player.moving ? Math.cos(player.a) * leadMax() : lead.x;
  const n = Math.ceil(dt * w / 0.1), h = dt / n; // (small steps: smooth whatever the frame rate)
  for (let i = 0; i < n; i++) { lead.v += (w * w * (to - lead.x) - 2 * w * lead.v) * h; lead.x += lead.v * h; }
}

// an explosion's flash (booms)
function drawBoom(B) {
  const BR = B.r, k = (now - B.t0) / 0.5; if (k < 0 || k >= 1) return;
  ctx.fillStyle = `rgba(255,220,120,${0.85 * (1 - k)})`; ctx.beginPath(); ctx.arc(B.x, B.y, BR * 0.3 + k * BR * 0.9, 0, 7); ctx.fill();
  ctx.strokeStyle = `rgba(255,140,40,${1 - k})`; ctx.lineWidth = (4 + (B.T || 0) * 1.5) * (1 - k) + 1; ctx.beginPath(); ctx.arc(B.x, B.y, BR * 0.4 + k * BR * 1.1, 0, 7); ctx.stroke();
  if (B.T >= 2) { ctx.fillStyle = `rgba(255,255,235,${0.9 * (1 - k) ** 2})`; ctx.beginPath(); ctx.arc(B.x, B.y, BR * 0.35 * (1 - k * 0.5), 0, 7); ctx.fill(); } // a white-hot core from the keg up
  if (B.T >= 3) { ctx.strokeStyle = `rgba(90,80,70,${0.5 * (1 - k)})`; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(B.x, B.y, BR * 0.6 + k * BR * 1.5, 0, 7); ctx.stroke(); } // and a ring of smoke
}
// the demolition crew's reticle: a tapped block's gold double ring, then the one they picked themselves
function drawPin(x, y) {
  const p = 1 + 0.1 * Math.sin(now * 6), r = 19 * p;
  ctx.save(); ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(40,24,0,0.7)'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke();
  ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, r * 0.5, 0, 7); ctx.stroke();
  ctx.beginPath(); for (const [dx, dy] of NEAR4) { ctx.moveTo(x + dx * (r - 4), y + dy * (r - 4)); ctx.lineTo(x + dx * (r + 8), y + dy * (r + 8)); } ctx.stroke();
  ctx.restore();
}
function drawAim(x, y) {
  const p = 1 + 0.12 * Math.sin(now * 6), r = 17 * p;
  ctx.save(); ctx.strokeStyle = 'rgba(255,90,60,0.9)'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke();
  ctx.beginPath(); for (const [dx, dy] of NEAR4) { ctx.moveTo(x + dx * (r - 5), y + dy * (r - 5)); ctx.lineTo(x + dx * (r + 6), y + dy * (r + 6)); } ctx.stroke();
  ctx.restore();
}
// archers' shots in flight: a slung stone or an arrow, each with a pale streak behind it and a dark outline,
// so they read against any ground (the owner asked for them to be more visible).
function drawShot(s) {
  const lit = hunt.item === 'fire', cx = Math.cos(s.a), cy = Math.sin(s.a), tl = Math.min(SHOT_TRAIL, s.t * ARROW_SPEED);
  if (tl > 4) { // the streak: fades from the shot back along its line
    const g = ctx.createLinearGradient(s.x, s.y, s.x - cx * tl, s.y - cy * tl);
    g.addColorStop(0, lit ? 'rgba(255,170,50,.95)' : 'rgba(255,252,235,0.95)'); g.addColorStop(1, lit ? 'rgba(255,90,20,0)' : 'rgba(255,250,225,0)');
    ctx.strokeStyle = g; ctx.lineWidth = lit ? 9 : s.stone ? 6 : 5;
    ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - cx * tl, s.y - cy * tl); ctx.stroke();
  }
  if (s.stone) {
    ctx.fillStyle = '#b4b4bc'; ctx.strokeStyle = '#26231f'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(s.x, s.y, 5.5, 0, 7); ctx.fill(); ctx.stroke();
    return;
  }
  const L = 22, bx = s.x - cx * L, by = s.y - cy * L, nx = -cy, ny = cx;
  ctx.strokeStyle = '#1e140b'; ctx.lineWidth = 5; // outline
  ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(s.x, s.y); ctx.stroke();
  ctx.strokeStyle = '#c98a4b'; ctx.lineWidth = 2.5; // shaft
  ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(s.x, s.y); ctx.stroke();
  ctx.fillStyle = '#ff5a3c'; ctx.strokeStyle = '#1e140b'; ctx.lineWidth = 1.5; // fletching: two red vanes
  for (const k of [1, -1]) {
    ctx.beginPath(); ctx.moveTo(bx + cx * 2, by + cy * 2); ctx.lineTo(bx + cx * 9, by + cy * 9);
    ctx.lineTo(bx + cx * 1 + nx * 5 * k, by + cy * 1 + ny * 5 * k); ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  ctx.fillStyle = '#eef3f8'; // head: a bright point
  ctx.beginPath(); ctx.moveTo(s.x + cx * 6, s.y + cy * 6); ctx.lineTo(s.x - cx * 2 + nx * 4, s.y - cy * 2 + ny * 4);
  ctx.lineTo(s.x - cx * 2 - nx * 4, s.y - cy * 2 - ny * 4); ctx.closePath(); ctx.fill(); ctx.stroke();
}
// ---------- drawing the biomes' own water ----------
// Two passes, as for the river: 0 the banks, 1 the water and what lies on it.
const SHORE = { // [cells past the edge, colour], the widest first; below 0 is inside the water
  sink: [[0.75, '#83866f'], [0.55, '#bdbca6'], [0, '#0c3b4b'], [-0.28, '#2bb0c6'], [-0.75, '#1583ae'], [-1.3, '#0b568c']],
  ice: [[0.6, '#f8fbfd'], [0, '#cfe8f1'], [-1.2, '#b9dcea'], [-5, '#a6d0e2']],
  lead: [[0.28, '#eaf7fb'], [0, '#2d6b88'], [-0.45, '#1b4a63']],
  drink: [[3.2, '#c6a064'], [1.5, '#a98250'], [0, '#bba872'], [-0.8, '#a5a880'], [-1.9, '#8ea690'], [-3.4, '#7ba29b'], [-5.5, '#6a9b9f'], [-8.5, '#5b92a0'], [-12, '#5089a0']],
  tangle: [[0.13, 'rgb(92,80,54)'], [0, 'rgb(52,150,140)']],
};
// what lies in and round a body of water, worked out once: f(rnd, put) puts [draw kind, x, y, size, turn, colour]
function lakeBits(b) {
  if (b.bits) return b.bits;
  const out = b.bits = [], [x0, y0, x1, y1] = b.box, sd = Math.round(x0 * 7 + y0 * 13); let n = 0;
  const rnd = () => hash(sd, n++, 352), put = (k, x, y, r, a, c) => out.push([k, x * CELL, y * CELL, r, a, c]);
  // n places whose distance to the edge is between lo and hi
  const spots = (many, lo, hi, f) => { for (let i = 0, t = 0; i < many && t < many * 60; t++) { const x = x0 - 6 + rnd() * (x1 - x0 + 12), y = y0 - 6 + rnd() * (y1 - y0 + 12), d = b.sd(x, y); if (d > lo && d < hi) { f(x, y, d); i++; } } };
  const s = b.shapes[0], round = (many, k, f) => { for (let i = 0; i < many; i++) { const q = (i + rnd() * 0.5) / many * 6.283, l = s.R(q) + k; f(s.x + Math.cos(q) * l, s.y + Math.sin(q) * l, q); } };
  const trail = (x, y, q, len) => { for (let i = 0, a = q; i < len; i++) { x += Math.cos(a) * 0.42; y += Math.sin(a) * 0.42; a += (rnd() - 0.5) * 0.35; const o = i % 2 ? 0.1 : -0.1; put('hoof', x - Math.sin(a) * o, y + Math.cos(a) * o, 1, a); } };
  if (b.kind === 'drink') {
    spots(190, 0.15, 3, (x, y) => put('crack', x, y, 9 + rnd() * 11, rnd() * 6));
    for (let i = 0; i < 12; i++) { let x, y; const q = rnd() * 6.28; for (let l = 32; l > 0; l -= 0.3) { x = s.x + Math.cos(q) * l * 1.2; y = s.y + Math.sin(q) * l; if (b.sd(x, y) < 0.4) break; } trail(x, y, q, 24 + rnd() * 20); }
    spots(45, -0.5, 0.25, (x, y) => put('reed', x, y, 13 + rnd() * 9, rnd()));
  }
  if (b.kind === 'sink') { round(17, 0.42, (x, y) => put('stone', x, y, 11 + rnd() * 8, rnd() * 3, rnd() < 0.5 ? 'moss' : 'pale')); for (let i = 0; i < 7; i++) { const q = -Math.PI * (0.15 + 0.7 * rnd()), l = s.R(q) + 0.25; put('vine', s.x + Math.cos(q) * l, s.y + Math.sin(q) * l, 22 + rnd() * 22, rnd()); } }
  if (b.kind === 'ice') { spots(70, 0.15, 0.9, (x, y) => put('stone', x, y, 9 + rnd() * 12, rnd() * 3, 'snow')); spots(90, -16, -1.5, (x, y) => put('drift', x, y, 30 + rnd() * 70, rnd())); spots(85, -16, -1, (x, y) => put('fissure', x, y, 60 + rnd() * 120, rnd() * 6.28)); }
  if (b.kind === 'tangle') spots(200, -1.2, -0.45, (x, y) => put('pad', x, y, 9 + rnd() * 11, rnd() * 6.28, rnd()));
  return out;
}
const LAKE_BIT = {
  stone(r, a, c) { ctx.fillStyle = c === 'pale' || c === 'moss' ? '#a5a58f' : '#8f9496'; blob(0, 0, r, r * 0.72, 0); ctx.fillStyle = c === 'snow' ? '#f7fafc' : c === 'moss' ? '#3f7a4c' : 'rgba(255,255,255,.22)'; blob(-r * 0.1, -r * 0.22, r * 0.75, r * 0.4); },
  crack(r, a) { ctx.strokeStyle = 'rgba(92,62,30,.5)'; ctx.lineWidth = 2; ctx.beginPath(); for (let i = 0; i < 3; i++) { const q = a + i * 2.1; ctx.moveTo(0, 0); ctx.lineTo(Math.cos(q) * r * 0.6, Math.sin(q) * r * 0.5); ctx.lineTo(Math.cos(q + 0.4) * r * 1.2, Math.sin(q + 0.4) * r); } ctx.stroke(); },
  hoof(r, a) { ctx.fillStyle = 'rgba(96,64,30,.55)'; ctx.rotate(a); blob(1, -2.2, 4, 1.7); blob(1, 2.2, 4, 1.7); },
  reed(r, a) { ctx.lineCap = 'round'; ctx.lineWidth = 2.2; for (let i = -2; i <= 2; i++) { ctx.strokeStyle = i % 2 ? '#8f9a4c' : '#74823c'; ctx.beginPath(); ctx.moveTo(i * 3.5, 0); ctx.lineTo(i * 5 + (a - 0.5) * 8, -r * (1 - Math.abs(i) * 0.14)); ctx.stroke(); } },
  vine(r, a) { ctx.lineCap = 'round'; ctx.strokeStyle = '#2f7046'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(0, -4); ctx.quadraticCurveTo((a - 0.5) * 18, r * 0.5, (a - 0.5) * 10, r); ctx.stroke(); ctx.fillStyle = '#4b9a5c'; for (const t of [0.35, 0.65, 0.95]) blob((a - 0.5) * 12, r * t, 4.5, 3); },
  drift(r, a) { ctx.fillStyle = 'rgba(248,252,254,.72)'; blob(0, 0, r, r * 0.3, (a - 0.5) * 0.4); },
  fissure(r, a) { ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 2; ctx.beginPath(); let x = 0, y = 0; ctx.moveTo(0, 0); for (let i = 1; i <= 5; i++) { const q = a + Math.sin(i * 2.7 + a * 5) * 0.6; x += Math.cos(q) * r / 5; y += Math.sin(q) * r / 5; ctx.lineTo(x, y); if (i === 3) { ctx.lineTo(x + Math.cos(a + 1.1) * r * 0.3, y + Math.sin(a + 1.1) * r * 0.3); ctx.moveTo(x, y); } } ctx.stroke(); },
  pad(r, a, c) { ctx.fillStyle = c < 0.5 ? '#3f9350' : '#5aa84e'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.ellipse(0, 0, r, r * 0.72, 0, a, a + 5.7); ctx.closePath(); ctx.fill(); },
};
function drawLakes(pass, c0x, c0y, c1x, c1y) {
  const L = lakesIn(c0x - 6, c0y - 6, c1x + 6, c1y + 6), under = b => b.kind === 'ice' || b.kind === 'lead'; // (a crack's rim lies on the ice, so ice is all drawn with the water)
  for (const b of L) {
    for (const [k, col] of SHORE[b.kind]) if (under(b) ? pass : (k > 0) === !pass) { ctx.fillStyle = col; for (const p of b.at(k)) ctx.fill(p); }
    if (!pass) continue;
    for (const [k, x, y, r, a, c] of lakeBits(b)) {
      if (x < c0x * CELL - 150 || y < c0y * CELL - 150 || x > c1x * CELL + 150 || y > c1y * CELL + 150) continue;
      ctx.save(); ctx.translate(x, y); LAKE_BIT[k](r, a, c); ctx.restore();
    }
  }
}
function draw() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const sx = (Math.random() - .5) * shake, sy = (Math.random() - .5) * shake;
  const camX = viewX() - VW() / 2 + sx, camY = player.y - VH() / 2 + sy + formCamOff();
  ctx.fillStyle = groundCol(Math.floor(player.x / CELL), Math.floor(player.y / CELL));
  ctx.fillRect(0, 0, W, H);
  ctx.scale(ZOOM, ZOOM);
  ctx.translate(-camX, -camY);

  const c0x = Math.floor(camX / CELL) - 2, c1x = Math.floor((camX + VW()) / CELL) + 2;
  const c0y = Math.floor(camY / CELL) - 2, c1y = Math.floor((camY + VH()) / CELL) + 3;

  // ground tiles, tinted by biome
  for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) {
    ctx.fillStyle = groundCol(cx, cy);
    ctx.fillRect(cx * CELL - 0.5, cy * CELL - 0.5, CELL + 1, CELL + 1);
  }
  drawHills(camX, camY, camX + VW(), camY + VH());
  // ground decorations, per biome
  for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) {
    const h = hash(cx, cy, 9), bi = pickBiome(cx, cy, 96), w = bi === 'base' ? 0 : biome(cx, cy)[bi]; // w: how deep into the biome (0 to 1); cover thickens with it
    const px = (cx + hash(cx, cy, 10)) * CELL, gy = (cy + hash(cx, cy, 11)) * CELL, py = gy - hillH(px, gy);
    if (bi === 'base') {
      if (h < 0.35) { ctx.fillStyle = 'rgba(30,70,20,0.13)'; ctx.beginPath(); ctx.ellipse(px, py, 20 + h * 40, 12 + h * 20, 0, 0, 7); ctx.fill(); }
      else if (h > 0.93) { ctx.fillStyle = h > 0.97 ? '#ffe36e' : '#f5f0ff'; ctx.beginPath(); ctx.arc(px, py, 2.5, 0, 7); ctx.fill(); }
    } else if (bi === 'N') {
      if (h < 0.3) { // snow drift
        ctx.fillStyle = 'rgba(150,175,200,0.35)'; ctx.beginPath(); ctx.ellipse(px + 3, py + 4, 22 + h * 30, 8 + h * 10, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#f7fafc'; ctx.beginPath(); ctx.ellipse(px, py, 22 + h * 30, 8 + h * 10, 0, 0, 7); ctx.fill();
      } else if (h > 0.88) { ctx.fillStyle = '#ffffff'; ctx.fillRect(px - 1, py - 4, 2, 8); ctx.fillRect(px - 4, py - 1, 8, 2); }
    } else if (bi === 'E') { // savanna: dry grass that grows tall deeper in, dust, stones, the odd termite mound
      if (h < 0.14 + 0.34 * w) {
        const gh = 7 + 11 * w;
        ctx.lineWidth = 1.5; ctx.lineCap = 'round';
        for (let k = 0; k < 6; k++) {
          const gx = px + (k - 2.5) * 4.5, lean = (hash(cx, cy, 150 + k) - 0.5) * 8;
          ctx.strokeStyle = k % 2 ? '#dcc56e' : '#b3964a';
          ctx.beginPath(); ctx.moveTo(gx, py); ctx.lineTo(gx + lean, py - gh * (0.6 + hash(cx, cy, 160 + k) * 0.6)); ctx.stroke();
        }
      } else if (h > 0.5 && h < 0.64) { ctx.fillStyle = 'rgba(150,108,58,0.24)'; blob(px, py, 16 + h * 22, 8 + h * 10, h * 3); }
      else if (h > 0.97) { // termite mound
        ctx.fillStyle = '#9a6238'; ctx.beginPath(); ctx.moveTo(px - 8, py + 3); ctx.quadraticCurveTo(px - 4, py - 16, px, py - 20); ctx.quadraticCurveTo(px + 5, py - 12, px + 8, py + 3); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#b87a48'; blob(px - 2, py - 8, 2.5, 6, 0.15);
      } else if (h > 0.9) { ctx.fillStyle = '#a89a80'; blob(px, py, 4, 2.8, 0.3); ctx.fillStyle = '#8f826a'; blob(px + 7, py + 3, 2.6, 2, -0.3); }
    } else if (bi === 'W') {
      if (h < 0.22 + 0.3 * w) { // fallen leaves, thicker deeper in
        for (let k = 0, n = 3 + Math.round(3 * w); k < n; k++) {
          const p = AUTUMN[Math.floor(hash(cx, cy, 100 + k) * AUTUMN.length)];
          ctx.fillStyle = p[0]; ctx.beginPath();
          ctx.ellipse(px + (hash(cx, cy, 110 + k) - 0.5) * 34, py + (hash(cx, cy, 120 + k) - 0.5) * 24, 4, 2.2, hash(cx, cy, 130 + k) * 6, 0, 7); ctx.fill();
        }
      } else if (h > 0.93) { ctx.fillStyle = h > 0.965 ? '#e86aa8' : '#b58ce0'; ctx.beginPath(); ctx.arc(px, py, 3, 0, 7); ctx.fill(); }
    } else if (bi === 'S') { // rainforest floor, one motif like the west's leaves: dull ferns on dark, mossy ground
      if (h < 0.1 + 0.2 * w) { ctx.fillStyle = 'rgba(8,36,22,0.32)'; blob(px, py, 22 + h * 50, 12 + h * 26); }
      else if (h > 0.5 && h < 0.6 + 0.22 * w) {
        ctx.lineWidth = 2.6; ctx.lineCap = 'round';
        for (let k = 0; k < 7; k++) {
          const a = -Math.PI / 2 + (k - 3) * 0.42, L = 15 + hash(cx, cy, 140 + k) * 5;
          ctx.strokeStyle = k % 2 ? '#2c6c4c' : '#235a40';
          ctx.beginPath(); ctx.moveTo(px, py); ctx.quadraticCurveTo(px + Math.cos(a) * L * 0.6, py + Math.sin(a) * L, px + Math.cos(a) * L * 1.2, py + Math.sin(a) * L * 0.55); ctx.stroke();
        }
      }
    }
  }

  drawHoles(); drawSetts();
  // river (smooth band): the bank first, then the water over it
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const rivers = riverRuns(c0x, c0y, c1x, c1y);
  for (const pass of [0, 1]) {
    if (WATERS) { drawLakes(pass, c0x, c0y, c1x, c1y); ctx.lineCap = ctx.lineJoin = 'round'; }
    ctx.lineWidth = pass ? CELL * RIVER_W * 2 : CELL * RIVER_W * 2 + 14;
    for (const [h, i0, i1] of rivers) { // each length of one colour in one stroke, then the pieces between two colours blended, over the lengths' round ends
      const P = riverPts[h], tail = h < 2 ? P.length - 2 : P.length - 2 - RIVER_TAIL * 2, last = Math.min(P.length - 2, i1 + 2), end = Math.min(tail, last), at = i => waterCol(pass, biome(Math.floor(P[i]), Math.floor(P[i + 1]))), mix = [];
      if (last > tail) { // an arm's narrowing end, a piece at a time
        const wide = ctx.lineWidth; ctx.strokeStyle = at(last);
        for (let i = Math.max(i0, tail); i < last; i += 2) { ctx.lineWidth = wide - 2 * CELL * riverPinch(h, i); ctx.beginPath(); ctx.moveTo(P[i] * CELL, P[i + 1] * CELL); ctx.lineTo(P[i + 2] * CELL, P[i + 3] * CELL); ctx.stroke(); }
        ctx.lineWidth = wide; if (i0 >= end) continue;
      }
      let was = at(i0), n = 0;
      ctx.strokeStyle = was; ctx.beginPath(); ctx.moveTo(P[i0] * CELL, P[i0 + 1] * CELL);
      for (let i = i0; i < end; i += 2) {
        const c = at(i + 2);
        if (c === was) { ctx.lineTo(P[i + 2] * CELL, P[i + 3] * CELL); n++; continue; }
        if (n) ctx.stroke();
        mix.push(i, was, c); was = c; n = 0;
        ctx.strokeStyle = c; ctx.beginPath(); ctx.moveTo(P[i + 2] * CELL, P[i + 3] * CELL);
      }
      if (n) ctx.stroke();
      ctx.lineCap = 'butt';
      for (let m = 0; m < mix.length; m += 3) {
        const i = mix[m], x = P[i] * CELL, y = P[i + 1] * CELL, X = P[i + 2] * CELL, Y = P[i + 3] * CELL, ex = (X - x) * 0.3, ey = (Y - y) * 0.3; // (a little long at both ends, so a bend leaves no gap)
        const g = ctx.createLinearGradient(x, y, X, Y); g.addColorStop(0, mix[m + 1]); g.addColorStop(1, mix[m + 2]);
        ctx.strokeStyle = g; ctx.beginPath(); ctx.moveTo(x - ex, y - ey); ctx.lineTo(X + ex, Y + ey); ctx.stroke();
      }
      ctx.lineCap = 'round';
    }
    // dug canals: one smooth outline (canalArt), coloured by the biome along the line out from the start
    if (canals.size) {
      const art = canalArt(c0x, c0y, c1x, c1y), mx = (c0x + c1x + 1) / 2, my = (c0y + c1y + 1) / 2, md = Math.hypot(mx, my) || 1;
      const ux = md > 1 ? mx / md : 1, uy = md > 1 ? my / md : 0, L = Math.hypot(c1x - c0x, c1y - c0y) / 2 + 3;
      const grad = ctx.createLinearGradient((mx - ux * L) * CELL, (my - uy * L) * CELL, (mx + ux * L) * CELL, (my + uy * L) * CELL);
      for (const t of [0, 0.5, 1]) grad.addColorStop(t, waterCol(pass, biome(Math.round(mx + ux * L * (2 * t - 1)), Math.round(my + uy * L * (2 * t - 1)))));
      ctx.strokeStyle = ctx.fillStyle = grad;
      if (pass) ctx.fill(art.path); else { ctx.lineWidth = 14; ctx.stroke(art.path); } // the sandy bank is 7px round the water
    }
  }
  for (const q of HOLES) if (q.x && (q.joined || q.full) && onScreen(q.x, q.y, 220)) { ctx.fillStyle = waterCol(1, biome(q.cx, q.cy)); blob(q.x, q.y, HOLE_RX, HOLE_RY); } // a filled waterhole is rounder than its cells
  // every dam sits in its round pond, which is also its safe zone
  const nearDams = allDams().filter(d => Math.abs(d.x - player.x) < VW() + 900 && Math.abs(d.y - player.y) < VH() + 900);
  for (const d of nearDams) {
    ctx.fillStyle = '#c9b27a'; ctx.beginPath(); ctx.arc(d.x, d.y, d.r + 7, 0, 7); ctx.fill();
    drawCoveRim(d);
  }
  for (const d of nearDams) {
    ctx.fillStyle = '#3683b8'; ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, 7); ctx.fill();
  }
  for (const d of nearDams) drawCoveWater(d);
  for (const d of nearDams) drawHealWater(d);
  // shimmer
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 2;
  for (const [h, i0, i1] of rivers) for (let i = i0; i <= i1; i += 2) { // it flows south: in toward the start in the north, out from it in the south
    if (riverPinch(h, i) > 0.4) continue;
    const P = riverPts[h], ph = ((now * 0.8 + hash(h, i, 5) * 6) % 3) / 3, j = i + 2 < P.length ? i + 2 : i, t = h ? ph : 1 - ph;
    const x = (P[i] + (P[j] - P[i]) * t + (hash(1 + h, i, 6) - 0.5) * 1.8) * CELL, y = (P[i + 1] + (P[j + 1] - P[i + 1]) * t + (hash(3 + h, i, 6) - 0.5) * 1.8) * CELL;
    ctx.beginPath(); ctx.moveTo(x - 8, y); ctx.lineTo(x + 8, y); ctx.stroke();
  }
  if (WATERS) { ctx.beginPath(); for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) { // the lakes' and streams': a glint here and there that comes and goes
    if (hash(cx, cy, 353) > 0.16 || lakeAt(cx, cy) !== 1) continue;
    const l = 8 * Math.sin(now * 1.1 + hash(cx, cy, 354) * 6.3), x = (cx + 0.3 + 0.4 * hash(cx, cy, 355)) * CELL, y = (cy + 0.5) * CELL;
    if (l > 1) { ctx.moveTo(x - l, y); ctx.lineTo(x + l, y); }
  } ctx.stroke(); }
  drawFloats();
  for (const d of nearDams) drawCove(d);
  for (const d of nearDams) drawDam(d);
  drawStormGround(c0x, c1x, c0y, c1y);

  // stumps
  for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) {
    const key = cx + ',' + cy;
    if (!state.felled.has(key)) continue;
    if (bareCell(cx, cy) || isWater(cx, cy) || riverTree(cx, cy) || hillBare(cx, cy)) continue;
    const x = (cx + 0.2 + hash(cx, cy, 2) * 0.6) * CELL, gy = (cy + 0.2 + hash(cx, cy, 3) * 0.6) * CELL, y = gy - hillH(x, gy);
    if (dammed(x, gy)) continue; // no stumps in a pond either
    const t = treeKind(cx, cy);
    const tw = TYPES[t].tw, L = hillLit({ x, y: gy }, TYPES[t], 'stump');
    ctx.fillStyle = L.bark || '#6b4423';
    ctx.beginPath(); ctx.ellipse(x, y - 2, tw / 2 + 1, tw / 3 + 1, 0, 0, 7); ctx.fill();
    ctx.fillStyle = L.cut || '#e8c48a';
    ctx.beginPath(); ctx.ellipse(x, y - 4, tw / 2 - 0.5, tw / 3 - 0.5, 0, 0, 7); ctx.fill();
  }

  for (const c of camps) raised(c.x, c.y, () => drawCampGround(c));
  for (const w of wilds) if (WILD[w.sp].rock) raised(w.home.x, w.home.y, () => drawBurrow(w.home, WILD[w.sp].look));
  // rubble where demolition beavers opened a cliff
  if (blasted.size) for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) {
    if (!blasted.has(cx + ',' + cy) || isWater(cx, cy)) continue;
    for (let i = 0; i < 7; i++) {
      const px = (cx + 0.15 + hash(cx, cy, 90 + i) * 0.7) * CELL, py = (cy + 0.15 + hash(cx, cy, 100 + i) * 0.7) * CELL, rr = 3 + hash(cx, cy, 110 + i) * 5;
      ctx.fillStyle = i % 2 ? '#8d8d92' : '#76767c'; ctx.beginPath(); ctx.ellipse(px, py, rr, rr * 0.7, 0, 0, 7); ctx.fill();
    }
  }

  drawThreatRings();
  drawEagleMarks();
  drawBloodStains();
  drawHealGlow();
  drawAmbushMarks();
  if (event && event.ev.ground) { const m = eventMark(); m ? raised(m.x, m.y, event.ev.ground) : event.ev.ground(); }
  itemGround(); mercGround();
  // y-sorted sprites
  const sprites = [];
  huntSprites(sprites); itemSprites(sprites); friendSprites(sprites); giraffeSprites(sprites); badgerSprites(sprites); chickSprites(sprites); mercSprites(sprites);
  for (const c of camps) sprites.push({ x: c.x, y: c.y - 34, gy: c.y, f: () => drawTent(c) });
  for (const h of hunters) sprites.push({ x: h.x, y: h.y, f: () => onHill(h, 130, () => drawHunter(h)) });
  for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) {
    const t = treeAt(cx, cy);
    if (t) sprites.push({ x: t.x, y: t.y, f: () => {
      if (eating.has(t.key)) { drawEaten(t, eating.get(t.key)); return; }
      const R = TYPES[t.t].r;
      treeShadow(t, R);
      drawTree(t, 1, hitT.has(t.key) ? now - hitT.get(t.key) : 9);
    } });
  }
  for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) {
    const tr = terrain(cx, cy);
    if (tr === T_CLIFF) sprites.push({ y: (cy + 1) * CELL - 1, f: () => { drawCliff(cx, cy); drawGems(cx, cy); if (!isNight()) drawGemGlint(cx, cy); drawCliffDamage(cx, cy); } });
  }
  for (const f of falling) sprites.push({ x: f.x, y: f.y, f: () => {
    const p = Math.min(1, (now - f.t0) / 0.7), e = p * p;
    const fade = Math.max(0, 1 - Math.max(0, (now - f.t0) / 0.7 - 1) / 0.6);
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.dir * e * Math.PI / 2 * 0.95); ctx.translate(-f.x, -f.y);
    drawTree(f, fade, 9);
    ctx.restore();
  } });
  for (let i = graves.length - 1; i >= 0; i--) if (now - graves[i].t0 > 60) graves.splice(i, 1);
  const mStacks = new Map();
  for (const m of meats) {
    if (!m.st) sprites.push({ x: m.x, y: m.y, f: () => drawMeat(m) });
    else if (mStacks.has(m.st)) mStacks.get(m.st).push(m);
    else mStacks.set(m.st, [m]);
  }
  for (const [st, ms] of mStacks) sprites.push({ x: st.x, y: st.y, f: () => drawStack(st, ms) });
  for (const g of graves) sprites.push({ x: g.x, y: g.y, f: () => {
    ctx.globalAlpha = Math.min(1, (60 - (now - g.t0)) / 5);
    ctx.font = '22px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('🪦', g.x, g.y);
    ctx.globalAlpha = 1;
  } });
  for (const d of nearDams) if (Math.abs(d.x - player.x) < VW() + 600 && Math.abs(d.y - player.y) < VH() + 600) lilySprites(d, sprites);
  buddies.forEach((b, i) => { if (!b.seated) sprites.push({ x: b.x, y: b.y, f: () => drawKit(b, i) }); }); // (one on a giraffe is drawn with it)
  for (const m of state.females) sprites.push({ x: m.x, y: m.y, f: () => drawMate(m) });
  if (event && event.ev.sprites) event.ev.sprites(sprites);
  if (rescue) for (const k of rescue.kits) sprites.push({ x: k.x, y: k.y, f: () => { // the stranded kits: huddled, calling
    drawBeaver(k, 0.8 * AGE_SC[0], AGE_FUR.worker[0]);
    ctx.font = '900 15px Trebuchet MS, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('🆘', k.x, k.y - 26 - Math.abs(Math.sin(now * 4 + k.x)) * 4);
  } });
  for (const l of leavers) sprites.push({ x: l.x, y: l.y, f: () => { ctx.save(); ctx.globalAlpha = Math.max(0, 1 - l.t / 4); drawBeaver(l, 0.85 * KIT_SZ, '#a4683c'); ctx.restore(); } });
  for (const w of wolves) sprites.push({ x: w.x, y: w.y, f: () => onHill(w, 130, () => { ctx.globalAlpha = wolfFade(w); drawWolf(w); ctx.globalAlpha = 1; }) });
  for (const n of snakes) if (onScreen(n.x, n.y, 80)) sprites.push({ x: n.x, y: n.y, f: () => onHill(n, 90, () => drawSnake(n)) });
  for (const n of wilds) if (onScreen(n.x, n.y, 110)) sprites.push({ x: n.x, y: n.y, f: () => onHill(n, n.sp === 'dragon' ? LIT_MAX : 180, () => drawWild(n)) });
  for (const n of herd) if (onScreen(n.x, n.y, 80)) sprites.push({ x: n.x, y: n.y, f: () => onHill(n, 130, () => drawGrazer(n)) });
  for (const z of zombies) if (onScreen(z.x, z.y, 60)) sprites.push({ x: z.x, y: z.y, f: () => onHill(z, 110, () => drawZombie(z)) });
  for (const w of wasps) sprites.push({ x: w.x, y: w.y + 30, gy: w.y, f: () => drawWasp(w) });
  for (const e of beasts) if (onScreen(e.x, e.y, 80)) sprites.push({ x: e.x, y: lurking(e) ? e.y - 40 : e.y, f: () => onHill(e, 180, () => drawBeast(e)) });
  const hurtFlash = now - hurtT < 0.15 ? '#d0453a' : null;
  const blink = now < invulnUntil && Math.floor(now * 12) % 2 === 0;
  if (!blink && !GODVIEW) sprites.push({ x: player.x, y: player.y, f: () => drawBeaver(player, YOU_SZ, hurtFlash) });
  sprites.sort((a, b) => a.y - b.y);
  for (const s of sprites) s.x === undefined ? s.f() : raised(s.x, s.gy ?? s.y, s.f); // (gy: the ground under it, where its place in the order is another)

  for (const e of eagles) if (e.sh) raised(e.sh.x, e.sh.y, () => drawBirdShadow(e)); // over the trees, or a forest would hide the warning
  for (const e of eagles) raised(e.x, e.y, () => drawEagle(e));
  chicksOver();
  drawStalkFx();
  drawStormFx();
  for (let i = booms.length - 1; i >= 0; i--) {
    if (now - booms[i].t0 >= 0.5) { booms.splice(i, 1); continue; }
    raised(booms[i].x, booms[i].y, () => drawBoom(booms[i]));
  }
  for (const s of dynas) { // a charge in the air, tumbling end over end, fuse sparking
    ctx.save(); ctx.translate(s.x, s.y - hillH(s.x, s.y)); ctx.rotate(s.t * 14); ctx.scale(s.sz, s.sz);
    drawCharge(s.T || 0, s.x);
    ctx.restore();
  }
  { // the block the demolition crew is working: a reticle on its top
    if (herding()) demoPin = null; // Defensive and Retreat let a tapped block go
    const f = !herding() && !napDam && state.fam.demo > 0 ? demoFocus() : null;
    if (f && f === demoPin) { // a tapped block: a gold double ring, so you can see it's yours
      drawPin(f.x, f.y - (cliffLv(f.cx, f.cy) + 1) * CLIFF_H);
    } else if (f) {
      drawAim(f.x, f.y - (cliffLv(f.cx, f.cy) + 1) * CLIFF_H);
    }
  }
  ctx.lineCap = 'round';
  for (const s of arrows) raised(s.x, s.y, () => drawShot(s));
  if (hunt.item === 'fire') for (const s of arrows) flame(s.x + Math.cos(s.a) * 3, s.y + Math.sin(s.a) * 3 + 6 - hillH(s.x, s.y), 0.72, s.t);
  drawRocks(); // the rodents' rocks
  drawSwipes(); // the big solos' blows
  drawBloodDrops();
  for (const p of parts) {
    ctx.globalAlpha = 1 - p.t / p.life;
    p.up ??= hillH(p.x, p.y); // (as high as the ground it flew up from)
    ctx.fillStyle = p.c; ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2 - p.up, p.s, p.s);
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center';
  for (const t of texts) {
    ctx.globalAlpha = Math.min(1, 2 - t.t * 1.6);
    ctx.font = `900 ${t.size}px Trebuchet MS, sans-serif`;
    ctx.lineWidth = t.on ? 3 : 4; ctx.strokeStyle = '#3b2412';
    const y = t.y - t.t * (t.on ? 22 : 50) - (t.on ? hillH(t.on.x, t.on.y) : t.up ??= hillH(t.x, t.y)); // (one `on` a beaver goes with it: x, y are from it, and it rises less)
    outText(t.s, t.x + (t.on ? t.on.x : 0), y + (t.on ? t.on.y : 0), t.c);
  }
  ctx.globalAlpha = 1;

  if (event && event.ev.over) event.ev.over();
  huntOver(); // a raven flying off
  friendsOver(); holeHint(); settHint(); roostHint(); // monkeys in the treetops
  itemOver(); mercOver();
  drawBuildGhost();
  drawTwilight();
  drawNight(camX, camY);
  if (event && event.ev.sky) event.ev.sky(); // (over the dark, or it wouldn't show)
  const wandDk = darkness(); if (wandDk > 0) for (const b of buddies) if (b.job === 'healer' && onScreen(b.x, b.y, 40)) raised(b.x, b.y, () => drawWandGlow(b, kitScale(b), wandDk)); // the healers' wands too
  if (isNight()) for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) if (isCliff(cx, cy)) drawGemGlint(cx, cy, 0.8); // at night the glints shine through the dark
  drawHunterSight();
  drawBleats();
  drawStormSky();
  drawDayWx();

  // hurt vignette
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const hurtA = Math.max(0, 0.45 - (now - hurtT) * 1.2) + (player.hp < 0.3 * maxHp() ? 0.12 + Math.sin(now * 6) * 0.06 : 0);
  if (hurtA > 0) {
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
    vg.addColorStop(0, 'rgba(200,30,20,0)'); vg.addColorStop(1, `rgba(200,30,20,${hurtA})`);
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  }

  // edge arrows: to the nearest dam, to the wild females and to stranded kits
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  drawFightGlow();
  drawScoutMarks();
  drawEdgePulses();
  if (GODVIEW) return; // no arrows, banners or event names: just the land
  const leadingHer = byState('follow').length > 0;
  // the dam's arrow turns red and pulses while a female follows you (she nests at any dam, so it is still the nearest)
  const tgt = nearestDam(player.x, player.y);
  edgeArrow(tgt.x, tgt.y, leadingHer ? '#ff8a6b' : '#7fd3ff', 'DAM', leadingHer, 1);
  // wild females: small faint arrows; only the nearest gets a distance label
  const wildF = byState('wild').filter(m => Math.abs(m.x - viewX()) >= VW() / 2 || Math.abs(m.y - player.y) >= VH() / 2)
    .sort((p, q) => Math.hypot(p.x - player.x, p.y - player.y) - Math.hypot(q.x - player.x, q.y - player.y));
  wildF.forEach((m, i) => edgeArrow(m.x, m.y, '#ff6fb0', i ? null : '♀', false, 0.5, 0.55));
  const mk = eventMark();
  if (mk) edgeArrow(mk.x, mk.y, mk.col || '#ffe14a', mk.label, true, 0.8);
  drawRavenArrow();
  drawCageArrow();
  if (event) { // the running event's name, top centre
    ctx.font = '900 13px Trebuchet MS, sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = '#1b2b3b';
    outText(`${event.ev.ic} ${event.ev.nm}`, W / 2, 20, '#fff3dc');
  }
  drawEventBanner();
  drawBiomeBanner();
}
// ---------- the fight glow ----------
// Fighters that are fighting off screen show as a faint red glow on the edge of the screen, in their direction
// (the owner's: so the player always knows where the fight is). Fighters with a foe (b.fighting) that are out of view
// are gathered into fights (within GLOW_JOIN px of a fight's middle); each fight glows where the line from the
// player to it leaves the screen, so the glow slides along the edge as the player moves. It fades in over the
// first GLOW_IN px past the edge, grows a little with the number fighting, and blinks. The owner tuned it by eye on a staged fight: smaller and
// more solid than the first cut (80 + 9 a fighter up to 150px, at 0.4), and a quicker blink (2.6, then 5.5 rad/s).
const GLOW_JOIN = 260, GLOW_IN = 90, GLOW_A = 0.62, GLOW_BLINK = 13; // GLOW_BLINK: the pulse, in rad/s (a blink every 0.5s; it was 2.6, then 5.5, then 9); GLOW_A was 0.4, then 0.52
function fightsOff() {
  const hw = VW() / 2, hh = VH() / 2, fights = [];
  for (const b of buddies) {
    if (!isFighter(b) || !b.fighting) continue;
    const dx = b.x - viewX(), dy = b.y - player.y, out = Math.max(Math.abs(dx) - hw, Math.abs(dy) - hh);
    if (out <= 0) continue;
    let f = fights.find(f => Math.hypot(f.x / f.n - b.x, f.y / f.n - b.y) < GLOW_JOIN);
    if (!f) fights.push(f = { x: 0, y: 0, n: 0 });
    f.x += b.x; f.y += b.y; f.n++;
  }
  for (const f of fights) { f.x /= f.n; f.y /= f.n; }
  return fights;
}
// a soft glow on the edge of the screen where the line from the player to (wx, wy) leaves it; false when that point
// is in view. a scales the strength; it fades in over the first GLOW_IN px past the edge.
// least: how strong it is at the very edge, 0 to 1. Returns where on the screen it sits.
function edgeGlow(wx, wy, r, rgb, a, least = 0) {
  const dx = (wx - viewX()) * ZOOM, dy = (wy - player.y) * ZOOM; // (from the middle of the view)
  const out = Math.max(Math.abs(dx) - W / 2, Math.abs(dy) - H / 2) / ZOOM;
  if (out <= 0) return false;
  const side = Math.abs(dx) * H > Math.abs(dy) * W, t = side ? (W / 2) / Math.abs(dx) : (H / 2) / Math.abs(dy);
  const ex = W / 2 + dx * t, ey = H / 2 + dy * t;
  a *= Math.max(least, Math.min(1, out / GLOW_IN));
  ctx.save(); ctx.translate(ex, ey); ctx.scale(side ? 1 : 1.7, side ? 1.7 : 1); // spread along the edge it sits on
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(0.45, `rgba(${rgb},${a * 0.45})`); g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill();
  ctx.restore();
  return [ex, ey];
}
function drawFightGlow() {
  for (const f of fightsOff()) edgeGlow(f.x, f.y, Math.min(120, 64 + 7 * f.n), '255,45,30', GLOW_A * (0.78 + 0.22 * Math.sin(now * GLOW_BLINK)));
}

// ---------- arrival pulses
// What arrives off screen pulses twice on the edge of the screen toward where it came from (the owner's, in place of
// the "AWOOOOO!" and "A horde is rising!" texts): pale blue for a wolf pack, green for a zombie horde. Nothing shows
// when the place is in view. Colours, size and timing are mine.
const PULSE_WOLF = '190,215,255', PULSE_HORDE = '150,230,90', PULSE_T = 1.6, PULSE_R = 130, PULSE_A = 0.7;
const pulses = []; // {x, y, rgb, t0, ic, least}
function edgePulse(x, y, rgb, ic = '', least = 0) { pulses.push({ x, y, rgb, t0: now, ic, least }); }
function drawEdgePulses() {
  for (let i = pulses.length - 1; i >= 0; i--) {
    const p = pulses[i], f = (now - p.t0) / PULSE_T;
    if (f >= 1 || f < 0) { pulses.splice(i, 1); continue; }
    const beat = Math.abs(Math.sin(f * Math.PI * 2)), at = edgeGlow(p.x, p.y, PULSE_R, p.rgb, PULSE_A * beat, p.least); // two beats
    if (!at || !p.ic) continue;
    ctx.save(); ctx.globalAlpha = beat; ctx.font = '22px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#000';
    ctx.fillText(p.ic, Math.max(CRY_IN, Math.min(W - CRY_IN, at[0])), Math.max(CRY_IN, Math.min(H - CRY_IN, at[1])));
    ctx.restore();
  }
}
// A beaver hit out of view pulses orange, with a small beaver, on that side of the screen (the owner's: workers were
// lost off screen without a word). Debounced: one pulse an attack. Every further hit from about the same direction
// (within CRY_ARC of it) only keeps that side quiet, until CRY_QUIET seconds pass with none; a hit on a clearly
// different side has its own. A fighter that is fighting doesn't cry: its fight glows red already.
const PULSE_HURT = '255,150,25', CRY_QUIET = 8, CRY_ARC = 1.1, CRY_OUT = 15, CRY_IN = 24; // rad; px past the edge before it counts; the icon's distance from the edge
const cries = []; // the sides being kept quiet: {a: direction from the player, t: the last hit}
function cryOut(b) {
  if (isFighter(b) && b.fighting || onScreen(b.x, b.y, CRY_OUT)) return;
  for (let i = cries.length - 1; i >= 0; i--) if (now - cries[i].t >= CRY_QUIET) cries.splice(i, 1);
  const a = Math.atan2(b.y - player.y, b.x - player.x), c = cries.find(c => Math.abs(angTo(c.a, a)) < CRY_ARC);
  if (c) { c.a = a; c.t = now; return; }
  cries.push({ a, t: now });
  edgePulse(b.x, b.y, PULSE_HURT, b.job === 'badger' ? '🦡' : isMerc(b) ? '⚔️' : '🦫', 0.7);
}

// ---------- the eagle's mark
// A bird that has picked its prey flashes gold (drawEagle, EAGLE_FLASH); under a hawk's prey a gold ring pulses on the ground, under
// the beaver it hunts until its dive lands (the owner's, in place of "SKREEE!"). Look and timing are mine.
const EAGLE_FLASH = 0.5;
// A bird's shadow (the owner's idea, 2026-12-29; looks mine): wings on the ground, faint while it circles, big and dark as
// it sweeps to its prey. In an eagle's dive it comes to rest on the spot and shrinks without a stop until the
// eagle lands, very small by then. No ring (the owner's). A hawk's is smaller: it homes in.
function drawBirdShadow(e) {
  const s = e.sh; if (!s) return;
  const hawk = e.bird === 'hawk', aim = e.st === 'dive' && e.spot, p = aim ? Math.min(1, e.t / EAGLE_WARN) : 0;
  const base = hawk ? 0.7 : 1.15 * (e.sc || 1), up = s.z;
  const dark = aim ? 0.38 + 0.27 * p : s.sweep > 0 ? 0.38 : 0.3 - 0.12 * e.alt;
  ctx.save();
  ctx.translate(s.x, s.y); ctx.rotate(s.a); ctx.scale(base * up, base * up);
  ctx.fillStyle = `rgba(0,0,0,${dark})`;
  ctx.beginPath(); // one path, so nothing overlaps darker: head, right wing, tail, left wing
  ctx.moveTo(18, 0); ctx.quadraticCurveTo(14, 6, 7, 6); ctx.quadraticCurveTo(6, 22, -4, 38); ctx.quadraticCurveTo(-13, 26, -9, 6);
  ctx.lineTo(-24, 8); ctx.lineTo(-24, -8); ctx.lineTo(-9, -6); ctx.quadraticCurveTo(-13, -26, -4, -38); ctx.quadraticCurveTo(6, -22, 7, -6);
  ctx.quadraticCurveTo(14, -6, 18, 0); ctx.fill();
  ctx.restore();
}
function drawEagleMarks() {
  for (const e of eagles) {
    const T = e.target;
    if (!T || e.bird !== 'hawk' || (e.st !== 'hunt' && e.st !== 'dive')) continue; // (an eagle has its shadow)
    const sc = T === player ? 1.1 * YOU_SZ : (AGE_SC[T.age || 0] || KIT_SZ), r = 20 * sc + 3 * Math.sin(now * 9);
    const a = e.st === 'dive' ? 0.95 : 0.6 + 0.25 * Math.sin(now * 9);
    ctx.save();
    ctx.strokeStyle = `rgba(255,205,60,${a})`; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(T.x, T.y + 4 - hillH(T.x, T.y), r, r * 0.55, 0, 0, 7); ctx.stroke();
    ctx.restore();
  }
}
function edgeArrow(wx, wy, col, name, urgent, size, alpha = 1) {
  const dx = wx - viewX(), dy = wy - player.y, dd = Math.hypot(wx - player.x, dy); // it points from the middle of the view; the metres are from you
  if (Math.abs(dx) < VW() / 2 && Math.abs(dy) < VH() / 2) return;
  ctx.save(); ctx.globalAlpha = alpha;
  const a = Math.atan2(dy, dx);
  const pulse = (urgent ? 1.4 * (1 + Math.sin(now * 8) * 0.25) : 1) * size;
  const R = Math.min(W / 2 - 40, H / 2 - 40);
  const ax = W / 2 + Math.cos(a) * R, ay = H / 2 + Math.sin(a) * R;
  ctx.save(); ctx.translate(ax, ay); ctx.rotate(a); ctx.scale(pulse, pulse);
  ctx.fillStyle = col; ctx.strokeStyle = '#1b2b3b'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-10, -11); ctx.lineTo(-5, 0); ctx.lineTo(-10, 11); ctx.closePath(); ctx.stroke(); ctx.fill();
  ctx.restore();
  if (name) {
    const fs = size < 0.7 ? 10 : 12, off = size < 0.7 ? 20 : 30;
    ctx.font = `900 ${fs}px Trebuchet MS, sans-serif`; ctx.textAlign = 'center';
    ctx.lineWidth = 3; ctx.strokeStyle = '#1b2b3b';
    outText(`${name} ${fmt(dd / CELL * M_PER_CELL)}m`, ax, ay + off, col);
  }
  ctx.restore();
}

// ---------- formation test
// A test bench the owner asked for, to design formations by eye: ?formtest starts the real game with FORM_N of each
// job (real beavers, drawn and walking as in play) and a panel that says how each unit stands. Nothing chops, fights
// or naps, it is always day, nothing hostile spawns (the safe zone stands and its popup is off) and nothing is saved
// or loaded, so the player's own game is untouched. A unit has a pattern and a side of the player; units on one side
// stack outward in the panel's order. Three sliders: the space between beavers, the gap between units, and how far
// the first unit stands from the player. The line at the foot of the panel spells the set-up out, to quote back.
const FORM_N = 10;
const FORM_PATS = [['pack', 'Tight pack'], ['ranks', 'Ranks'], ['arcs', 'Tight fan'], ['fan', 'Wide fan'], ['wfan', 'Work fan'], ['def', 'Defensive fan'], ['line', 'Line'], ['column', 'Column'], ['ring', 'Circle']];
const FORM_SIDES = [['front', 'In front', 0], ['back', 'Behind', Math.PI], ['left', 'Left', -Math.PI / 2], ['right', 'Right', Math.PI / 2]];
const FORM_UNITS = { worker: ['Workers', '#4aa3ff'], warrior: ['Warriors', '#ff5a4a'], archer: ['Archers', '#58c26a'], demo: ['Demolition', '#ffd23f'] };
// The two presets are the real stances, place for place (checked against the game with 10 of each), but for one
// thing the owner changed here first: a tight fan behind another keeps its own shape (see formLayout). A unit is
// [job, pattern, side]. 'ranks' is what fighters stand in with nothing to fight, and in Retreat (escortSpot's
// ordinary ranks): rows 3 to 8 abreast by how many stand in ranks in all, ESCORT_GAP apart, wider than a pack.
const FORM_PRESETS = {
  // Natural: the workers' fan in front (its rings fill from the nearest out, where Defensive's fighters fill the
  // outermost first), and everyone else in ranks behind, the first ESCORT_BACK from you
  Natural: { sp: HERD_GAP, gap: 0, r0: ESCORT_BACK, units: [['worker', 'wfan', 'front'], ['demo', 'arcs', 'back'], ['archer', 'ranks', 'back'], ['warrior', 'ranks', 'back']] },
  Defensive: { sp: HERD_GAP, gap: 0, r0: HERD_R0, units: [['archer', 'def', 'front'], ['warrior', 'def', 'front'], ['worker', 'arcs', 'back'], ['demo', 'arcs', 'back']] },
  Retreat: { sp: HERD_GAP, gap: 0, r0: HERD_R0, units: [['worker', 'arcs', 'back'], ['demo', 'arcs', 'back'], ['archer', 'ranks', 'back'], ['warrior', 'ranks', 'back']] },
};
const formCfg = { sp: HERD_GAP, gap: 0, r0: HERD_R0, units: [] };
const formAt = new Map(); // beaver → [x, y, facing]
// on a narrow screen the open panel covers the lower half, so the view is drawn with you a fifth of the screen higher
const formCamOff = () => { const el = FORMTEST && W < 600 && $('ft'); return el && !el.classList.contains('shut') ? VH() * 0.2 : 0; };
// how far apart a pattern's rows (or rings) are, for beavers s apart: the wide fan's rings are the work fan's
const formPitch = (pat, s) => pat === 'fan' ? s * FAN_RING / HERD_GAP : pat === 'wfan' ? s * WORK_RING / HERD_GAP : pat === 'ranks' ? s * ESCORT_GAP * AGE_SC[0] / HERD_GAP : s;
// n beavers of one unit, the first row r from the player, s apart: their places as [forward, sideways, turn from the
// unit's heading] in the unit's own frame, and how far out the last of them stands. The patterns are the game's own:
// 'arcs' is workFan's Defensive herd, 'pack' its Retreat block, 'fan' the work fan's rings as escortSpot gives them
// to Defensive's fighters (first ring FAN_R0 out, the outermost ring filled first, each beaver facing outward), 'wfan' the workers' (workRings).
function formUnit(pat, n, r, s, wideN) {
  const pts = []; let last = r;
  if (pat === 'fan' || pat === 'wfan') {
    const step = formPitch(pat, s), rings = pat === 'wfan' ? workRings(n, 1).map(([rr, m]) => [Math.max(r - WORK_R0, 0) + rr * s / HERD_GAP, m]) : [];
    if (pat === 'fan') for (let k = 0, left = n; left > 0; k++) { const rr = Math.max(r, FAN_R0 * s / HERD_GAP) + k * step, cap = Math.max(2, Math.floor(2 * FAN_HALF * rr / step)); rings.push([rr, cap]); left -= cap; }
    last = rings[rings.length - 1][0];
    if (pat === 'fan') rings.reverse(); // Defensive's fighters fill the outermost ring first; the work fan the nearest
    for (let left = n, k = 0; k < rings.length && left > 0; k++) {
      const [rr, cap] = rings[k], m = Math.min(cap, left), da = Math.min(2 * FAN_HALF / m, 0.8);
      for (let q = 0; q < m; q++) { const a = (q - (m - 1) / 2) * da; pts.push([Math.cos(a) * rr, Math.sin(a) * rr, a]); }
      left -= m;
    }
  } else if (pat === 'arcs' || pat === 'ring') {
    for (let j = 0, left = n; left > 0; j++) {
      const rr = Math.max(r, pat === 'ring' ? s * 1.4 : 0) + j * s;
      const cap = pat === 'ring' ? Math.max(3, Math.floor(2 * Math.PI * rr / s)) : Math.max(1, Math.floor(2 * HERD_WRAP * rr / s) + 1), m = Math.min(cap, left);
      const da = pat === 'ring' ? 2 * Math.PI / m : s / rr;
      for (let q = 0; q < m; q++) { const a = (q - (m - 1) / 2) * da; pts.push([Math.cos(a) * rr, Math.sin(a) * rr, 0]); }
      left -= m; last = rr;
    }
  } else {
    const wide = pat === 'line' ? n : pat === 'column' ? 2 : pat === 'ranks' ? Math.max(3, Math.min(8, Math.ceil(Math.sqrt(wideN * 1.5)))) : Math.max(1, Math.min(HERD_WIDE, Math.ceil(Math.sqrt(n * 0.7))));
    if (pat === 'ranks') s = formPitch(pat, s);
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / wide), inRow = Math.min(wide, n - row * wide);
      pts.push([r + row * s, (i % wide - (inRow - 1) / 2) * s, 0]); last = r + row * s;
    }
  }
  return { pts, last };
}
// Units on one side stack outward in the panel's order: a unit's first row is one of ITS OWN row gaps beyond the last
// row of the unit before it, plus the "extra between units" slider (0 = as the real stances do it).
// A TIGHT FAN BEHIND ANOTHER UNIT KEEPS ITS OWN SHAPE (the owner's: "the same tight fan shape, not a fan that wraps
// around the previous fan"): it is laid out as if it were the first unit and then moved straight out, just far
// enough that none of its beavers is nearer than the spacing (plus the extra) to a beaver already placed there.
function formLayout() {
  const ha = heading(), out = {}, placed = {};
  const inRanks = formCfg.units.reduce((t, [job, pat]) => t + (pat === 'ranks' ? buddies.filter(b => b.job === job).length : 0), 0);
  formAt.clear();
  for (const [job, pat, side] of formCfg.units) {
    const bs = buddies.filter(b => b.job === job); if (!bs.length) continue;
    const sd = FORM_SIDES.find(x => x[0] === side), th = ha + sd[2], c = Math.cos(th), sn = Math.sin(th), s = formCfg.sp;
    const first = out[side] === undefined, prev = placed[side] || (placed[side] = []);
    let u;
    if (pat === 'def') { // the game's own (defRings): every unit with it, in the panel's order, in one fan; the sliders don't move it
      const ds = formCfg.units.filter(x => x[1] === 'def' && x[2] === side).map(x => [x[0], buddies.filter(b => b.job === x[0]).length]), rs = defRings(ds.map(x => [x[1], 0, false]), ds.reduce((t, x) => t + x[1], 0))[ds.findIndex(x => x[0] === job)];
      const pts = bs.map((b, i) => { const [x, y, a] = fanPlace(rs, bs.length, i, 0); return [x - player.x, y - player.y, a]; });
      u = { pts, last: rs[rs.length - 1][0] };
    } else if (pat === 'arcs' && !first) {
      u = formUnit(pat, bs.length, formCfg.r0, s);
      const need = s + formCfg.gap - 0.5; let d = 0;
      while (d < 2000 && u.pts.some(p => prev.some(q => Math.hypot(p[0] + d - q[0], p[1] - q[1]) < need))) d += 1;
      for (const p of u.pts) p[0] += d;
      u.last += d;
    } else u = formUnit(pat, bs.length, first ? formCfg.r0 : out[side] + formPitch(pat, s) + formCfg.gap, s, inRanks);
    bs.forEach((b, i) => { const [f, l, t] = u.pts[i]; prev.push([f, l]); formAt.set(b, [player.x + c * f - sn * l, player.y + sn * f + c * l, ha + (side === 'front' ? t : 0)]); });
    out[side] = u.last;
    if (pat === 'ring') for (const k of FORM_SIDES) out[k[0]] = Math.max(out[k[0]] === undefined ? 0 : out[k[0]], u.last); // a circle goes all round: every side starts beyond it
  }
}
function formMove(b, dt) {
  const p = formAt.get(b); if (!p) return;
  const d = Math.hypot(p[0] - b.x, p[1] - b.y);
  if (d > 900) { b.x = p[0]; b.y = p[1]; return; }
  b.target = null; b.hauling = false; b.following = true; b.rockT = null; b.fighting = false;
  followTo(b, p[0], p[1], SPEED * (1 + Math.min(1, d / 100)), dt);
  if (!b.moving) b.a += angTo(b.a, p[2]) * Math.min(1, 6 * dt);
}
function formTestStart() {
  // a clear place to stand, east of the home dam's ring
  let px = 420, py = 0;
  for (let i = 0; i < 200; i++) { const a = i * 0.7, r = 380 + i * 3, x = Math.cos(a) * r, y = Math.sin(a) * r; if (!isCliff(Math.floor(x / CELL), Math.floor(y / CELL)) && !wetAt(x, y) && !damAt(x, y) && r < zoneR() - 300) { px = x; py = y; break; } }
  player.x = px; player.y = py;
  for (const job of ['worker', 'warrior', 'archer', 'demo']) for (let i = 0; i < FORM_N; i++) { newKit(job, px + (Math.random() - .5) * 200, py + (Math.random() - .5) * 200); state.fam[job]++; }
  const css = document.createElement('style');
  css.textContent = `#hud,#build,#stanceBtn,#famBtn,#helpBtn,#nav,#where{display:none!important}
#ft{position:fixed;left:0;bottom:0;width:100%;max-width:470px;z-index:50;font:700 14px Trebuchet MS,sans-serif;color:#fff3dc;background:rgba(14,22,32,.9);border-top:2px solid #ffd23f;border-radius:0 12px 0 0;max-height:46vh;overflow:auto;-webkit-overflow-scrolling:touch}
#ft button.on{background:#ffd23f;color:#1b2430}
#ft.shut .ftB{display:none}
#ft .ftH{display:flex;align-items:center;gap:5px;padding:6px 6px}
#ft .ftH button{font-size:13px;padding:0 7px;flex:1}
#ft .ftH button[data-tog]{flex:0 0 40px}
#ft .ftH select{flex:1.4}
#ft button{font:700 14px Trebuchet MS,sans-serif;min-height:40px;min-width:40px;border-radius:8px;border:0;background:#35506b;color:#fff3dc;padding:0 10px}
#ft .ftB{padding:0 10px 10px}
#ft .ftU{display:flex;align-items:center;gap:5px;margin:4px 0}
#ft .ftU span{width:86px}
#ft select{font:700 16px Trebuchet MS,sans-serif;min-height:40px;border-radius:8px;border:0;background:#22364a;color:#fff3dc;padding:0 4px;flex:1;min-width:0}
#ft label{display:flex;align-items:center;gap:8px;margin:8px 0}
#ft label i{width:112px;font-style:normal}
#ft input[type=range]{flex:1;height:36px}
#ft label em{width:44px;text-align:right;font-style:normal;color:#ffd23f}
#ft .ftS{font:400 12px ui-monospace,Menlo,monospace;background:#0b1118;border-radius:8px;padding:8px;margin-top:8px;user-select:text;-webkit-user-select:text;white-space:pre-wrap}`;
  document.head.appendChild(css);
  const el = document.createElement('div'); el.id = 'ft'; document.body.appendChild(el);
  const esc = t => String(t).replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
  const sliders = [['sp', 'Between beavers', 14, 70], ['gap', 'Extra between units', -20, 140], ['r0', 'First unit from you', 20, 200]];
  const sum = () => formCfg.units.map(([j, p, sd]) => `${FORM_UNITS[j][0]}: ${FORM_PATS.find(x => x[0] === p)[1]}, ${FORM_SIDES.find(x => x[0] === sd)[1].toLowerCase()}`).join('\n') + `\nspace ${+formCfg.sp.toFixed(1)} · gap ${formCfg.gap} · first ${+formCfg.r0.toFixed(1)}`;
  let tab = 'u';
  const draw = () => {
    el.innerHTML = `<div class="ftH"><button data-tab="u" class="${tab === 'u' ? 'on' : ''}">Units</button><button data-tab="s" class="${tab === 's' ? 'on' : ''}">Spacing</button><select data-pre="1"><option value="">Stance…</option>${Object.keys(FORM_PRESETS).map(k => `<option${formCfg.name === k ? ' selected' : ''}>${k}</option>`).join('')}</select><button data-tog="1">${el.classList.contains('shut') ? '▲' : '▼'}</button></div><div class="ftB">`
      + (tab !== 'u' ? '' : formCfg.units.map(([j, p, sd], i) => `<div class="ftU"><button data-up="${i}">▲</button><span style="color:${FORM_UNITS[j][1]}">${i + 1}. ${FORM_UNITS[j][0]}</span>`
        + `<select data-pat="${i}">${FORM_PATS.map(([v, t]) => `<option value="${v}"${v === p ? ' selected' : ''}>${t}</option>`).join('')}</select>`
        + `<select data-side="${i}">${FORM_SIDES.map(([v, t]) => `<option value="${v}"${v === sd ? ' selected' : ''}>${t}</option>`).join('')}</select></div>`).join(''))
      + (tab !== 's' ? '' : sliders.map(([k, t, lo, hi]) => `<label><i>${t}</i><input type="range" data-sl="${k}" min="${lo}" max="${hi}" value="${formCfg[k]}" step="0.1"><em id="ftv_${k}">${+formCfg[k].toFixed(1)}</em></label>`).join('')
      + `<div class="ftS" id="ftSum">${esc(sum())}</div>`) + '</div>';
  };
  const preset = k => { const p = FORM_PRESETS[k]; formCfg.sp = p.sp; formCfg.gap = p.gap; formCfg.r0 = p.r0; formCfg.units = p.units.map(u => u.slice()); formCfg.name = k; draw(); };
  el.addEventListener('click', e => {
    const d = e.target.dataset; if (!d) return;
    if (d.tab) { tab = d.tab; el.classList.remove('shut'); draw(); }
    else if (d.tog) { el.classList.toggle('shut'); draw(); }
    else if (d.up !== undefined) { const i = +d.up; if (i > 0) { const u = formCfg.units; [u[i - 1], u[i]] = [u[i], u[i - 1]]; draw(); } }
  });
  el.addEventListener('change', e => {
    const d = e.target.dataset;
    if (d.pre) { if (e.target.value) preset(e.target.value); return; }
    formCfg.name = '';
    if (d.pat !== undefined) formCfg.units[+d.pat][1] = e.target.value;
    else if (d.side !== undefined) formCfg.units[+d.side][2] = e.target.value;
    else return;
    draw(); // (the stance picker goes back to "Stance…": this is no longer that stance)
  });
  el.addEventListener('input', e => {
    const k = e.target.dataset.sl; if (!k) return;
    formCfg[k] = +e.target.value; $('ftv_' + k).textContent = formCfg[k]; $('ftSum').textContent = sum();
  });
  for (const t of ['pointerdown', 'touchstart', 'touchmove']) el.addEventListener(t, e => e.stopPropagation(), { passive: true });
  preset('Natural');
}

// ---------- the nap ----------
// There are no SLEEP / WORK buttons any more (the owner asked for them out): the family sleeps while you are inside
// a dam's ring and works while you are outside. napDam is the dam you're in; everyone on a job walks to it and
// dozes (the wounded go to the dam nearest them, free kits to the one you were last in: restDam). Sleep comes before the strategy modes.
// THE DAM IS SHUT UNLESS YOU ARE IN IT (the owner's, 2026-12-21): napDam is set the moment you step into a ring (or
// its cove) and cleared the moment you step out (there used to be a NAP_OUT 16px lag, which let beavers heal and fight
// at once). While it is clear no beaver on a job enters any ring: each ends its frame pushed out of every ring and
// cove (pushOutOfZones), so it stops at the edge as enemies do, and drops off its load there, wherever it arrives (atStore).
// One still inside when you leave walks straight out toward you (exitSpot), and until it is out it neither heals,
// works nor fights. Beavers heal in a dam only while napping in yours (free kits and the wounded anywhere, as before).
let napDam = null;
// where a beaver inside dam d goes when you have left it: just past the ring on your side (or past the cove when you
// left through the cove)
function exitSpot(d, b) {
  const c = coveOf(d), out = (ox, oy, r) => { const a = Math.atan2(player.y - oy, player.x - ox); return { x: ox + Math.cos(a) * (r + 18), y: oy + Math.sin(a) * (r + 18) }; };
  let p = out(d.x, d.y, d.r);
  if (damAt(p.x, p.y)) p = out(c.x, c.y, c.r);
  if (damAt(p.x, p.y)) { const a = Math.atan2(b.y - d.y, b.x - d.x); p = { x: d.x + Math.cos(a) * (d.r + 18), y: d.y + Math.sin(a) * (d.r + 18) }; }
  outOfDams(p, 18); // (never a spot that is itself in a ring or cove)
  return p;
}
// Where everyone sleeps (the owner's layout): in the water above the dam's logs, one huddle to a job, side by side
// across the upper half of the circle in NAP_ORDER. A huddle is a round pack (a sunflower spiral, NAP_C px a beaver,
// wider for teens and adults), the biggest beavers in the middle; when the family is too big for the water the
// huddles all tighten together. Free kits (which rest at the dam you were last in) are the last huddle.
const NAP_ORDER = ['worker', 'warrior', 'badger', 'archer', 'stalker', 'healer', 'demo', ...MERC_JOBS, 'idle'], NAP_C = 20 * KIT_SZ, NAP_GAP = 40 * KIT_SZ;
const napHome = b => b.down ? nearestDam(b.x, b.y) : napDam || restDam(); // (while you are in a dam, restDam is that dam)
function napSpots() {
  const beds = new Map(), byDam = new Map();
  for (const b of buddies) {
    if (!(b.down || napDam || b.job === 'idle')) continue;
    const d = napHome(b);
    let g = byDam.get(d); if (!g) byDam.set(d, g = {});
    (g[b.job] || (g[b.job] = [])).push(b);
  }
  for (const [d, g] of byDam) {
    const huddles = NAP_ORDER.filter(j => g[j]).map(j => {
      const list = g[j].slice().sort((a, b) => b.age - a.age); // stable: the same beaver keeps its place
      const c = NAP_C * list.reduce((s, b) => s + (isMerc(b) ? AGE_SC[2] * 1.5 : b.job === 'badger' ? AGE_SC[2] * 1.2 : AGE_SC[b.age]), 0) / list.length / AGE_SC[0];
      return { list, c, R: c * Math.sqrt(list.length) };
    });
    const total = huddles.reduce((s, h) => s + 2 * h.R, 0) + NAP_GAP * (huddles.length - 1);
    const big = Math.max(...huddles.map(h => h.R));
    const f = Math.min(1, d.r * 1.5 / total, d.r * 0.4 / big); // tighten to fit the water above the logs
    let x = -total * f / 2;
    for (const h of huddles) {
      const hx = x + h.R * f, hy = -d.r * 0.47 + hx * hx / d.r * 0.35; // the row droops at its ends, with the circle
      x += (2 * h.R + NAP_GAP) * f;
      h.list.forEach((b, k) => {
        const rad = h.c * f * Math.sqrt(k + 0.5), a = k * 2.39996;
        beds.set(b, { x: d.x + hx + Math.cos(a) * rad, y: d.y + hy + Math.sin(a) * rad });
      });
    }
  }
  return beds;
}
// a nesting female's place: a row along the top of the logs, from the middle outward
const nestSpot = (d, i) => [d.x + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 36 * KIT_SZ, d.y + damLogTop(d) - 22];
const nestSlot = () => { const used = byState('nest').map(o => o.slot); let i = 0; while (used.includes(i)) i++; return i; }; // the first free place in that row
// A free beaver or nesting female that isn't at the dam you were last in (rest) appears there at once: from another dam,
// or from anywhere you can't see. One in sight on open ground (stranded kits you just freed) walks.
function strayed(o, rest) {
  const d = damAt(o.x, o.y);
  return d ? damKey(d) !== damKey(rest) : !onScreen(o.x, o.y, 40);
}
function updateNap() {
  const d = damAt(player.x, player.y), was = !!napDam;
  if (d) restKey = damKey(d); // the free beavers and nesting females come with you (strayed)
  napDam = d || null; // in the moment you step in, out the moment you step out
  if (was === !!napDam) return;
  for (const b of buddies) { b.target = null; b.pickT = 0; }
}

// ---------- night, dams and the joystick: drawing ----------
// Night is its own canvas of darkness with a hole cut for every light, laid over the finished frame.
const darkCv = document.createElement('canvas');
const dctx = darkCv.getContext('2d');
// The sunset and the sunrise: a wash of colour over the whole view that swells and fades across TWILIGHT seconds,
// while the dark (drawNight, on top) comes in or lifts. Sunset goes gold, then orange, then rose from the top down;
// sunrise is cool: deep blue, then clear sky blue, then pale morning gold from the bottom. Screen space, so it doesn't move with the camera.
const SUNSET = [[255, 196, 92], [255, 128, 62], [214, 84, 120]], SUNRISE = [[96, 118, 214], [128, 196, 236], [255, 238, 168]]; // (the sunrise was rose and peach, too like the sunset: the owner asked for its own colours, and likes the sunset red)
function skyCol(cols, t) { const f = Math.min(0.999, Math.max(0, t)) * 2, i = Math.floor(f); return mixRgb(cols[i], cols[i + 1], f - i); }
function drawTwilight() {
  const tw = twilight();
  if (!tw) return;
  const glow = Math.sin(Math.PI * tw.t), cols = tw.rise ? SUNRISE : SUNSET;
  if (glow <= 0.01) return;
  ctx.save();
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const g = ctx.createLinearGradient(0, 0, 0, H), a = skyCol(cols, tw.t - 0.18), b = skyCol(cols, tw.t + 0.18);
  g.addColorStop(0, `rgba(${tw.rise ? a : b},${0.34 * glow})`); g.addColorStop(1, `rgba(${tw.rise ? b : a},${0.22 * glow})`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.restore();
}
function drawNight(camX, camY) {
  const dk = darkness();
  if (dk <= 0) return;
  if (darkCv.width !== cv.width || darkCv.height !== cv.height) { darkCv.width = cv.width; darkCv.height = cv.height; }
  dctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  dctx.globalCompositeOperation = 'source-over';
  dctx.clearRect(0, 0, W, H);
  const tw = twilight(), warm = tw ? Math.sin(Math.PI * tw.t) : 0; // the dark is a warm plum through a sunset and a lighter blue through a sunrise, navy at night
  dctx.fillStyle = `rgba(${mixRgb([8, 12, 40], tw && tw.rise ? [22, 44, 92] : [58, 22, 54], warm * 0.8)},${0.72 * dk})`;
  dctx.fillRect(0, 0, W, H);
  dctx.globalCompositeOperation = 'destination-out';
  const light = (wx, wy, r, gy = wy) => { // gy: the ground under it
    const x = (wx - camX) * ZOOM, y = (wy - hillH(wx, gy) - camY) * ZOOM;
    r *= ZOOM;
    if (x < -r || y < -r || x > W + r || y > H + r) return;
    const g = dctx.createRadialGradient(x, y, r * 0.25, x, y, r);
    g.addColorStop(0, 'rgba(0,0,0,0.95)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    dctx.fillStyle = g; dctx.beginPath(); dctx.arc(x, y, r, 0, 7); dctx.fill();
  };
  light(player.x, player.y, 210);
  for (const e of eagles) if (e.st !== 'circle') light(e.x, e.y - e.alt * 70, 60, e.y);
  for (const e of eagles) if (e.spot && e.st === 'dive') light(e.spot.x, e.spot.y, 150); // the warning shows in the dark
  for (const b of buddies) light(b.x, b.y, isFighter(b) ? 110 : 80);
  for (const m of state.females) if (m.st !== 'wild') light(m.x, m.y, 80);
  for (const d of allDams()) light(d.x, d.y, d.r + 60);
  { const mk = eventMark(); if (mk) light(mk.x, mk.y, mk.r || 150); } // the running event's place shows in the dark
  for (const t of hunt.found) if (!t.open) light(t.x, t.y - 12, 110);
  for (const m of monkeys) light(m.x, m.y - 40, 70, m.y);
  for (const q of CAGES) if (q.x && !friends.free.has(q.i)) { const c = cageAt(q); light(c.x, c.y - 30, 110); }
  for (const q of HOLES) if (q.x && !q.joined) light(q.x + 60, q.y - 40, 190);
  for (const q of SETTS) if (q.x && !q.joined) light(q.x, q.y, 230);
  for (const q of ROOSTS) if (q.x && !q.joined) light(q.x, q.y - 50, 230);
  for (const q of MERCS) if (q.x) light(q.x - 20, q.y + 20, 220 + Math.sin(now * 9 + q.i) * 6);
  for (const g of giraffes) light(g.x, g.y - 80, 110 * byeA(g) + 1, g.y);
  for (const c of camps) if (c.hunters.length) light(c.x, c.y, 170 + Math.sin(now * 9) * 6); // campfire
  for (const h of hunters) light(h.x, h.y, 70); // lantern
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(darkCv, 0, 0);
  ctx.restore();
  for (const w of wolves) raised(w.x, w.y, () => drawWolfEyes(w, dk * wolfFade(w)));
  for (const z of zombies) if (z.rise >= 1 && !z.dust) { // red eyes glow in the dark
    const c = Math.cos(z.a), sn = Math.sin(z.a), hx = 15 * 0.95;
    for (const side of [-4.5, 4.5]) { const ex = z.x + c * (hx + 3) - sn * side, ey = z.y - 5 - hillH(z.x, z.y) + sn * (hx + 3) + c * side; ctx.fillStyle = `rgba(255,60,40,${dk * 0.3})`; ctx.beginPath(); ctx.arc(ex, ey, 5, 0, 7); ctx.fill(); }
  }
}

// ---------- healing at a dam ----------
// A full heal at a dam takes HEAL_T seconds for every beaver, you included (the owner's: "the user must spend real
// time... He can't just jump in and out"; it was 2 to 4 seconds).
// The red FILLS the water from the bottom up (the owner's), as far as the least healed beaver there has got. And the dam shows it (the owner's): while anybody
// in its ring is short of full health its water pulses red and says Healing; when the last one is full it turns
// green, says Full health, and fades back to blue over HEAL_FADE seconds. If they all leave before they're full
// it just goes back to blue. damHeal: damKey -> { heal: true } or { heal: false, t0 }. damIn / damHurt are the dams
// with a beaver in them / with one still healing, gathered over a frame (the kits' from the frame before).
const HEAL_T = 20, HEAL_FADE = 3; // (25 for an hour; the owner's 20)
const damHeal = new Map(), damIn = new Set(), damHurt = new Map(); // damHurt: dam -> the lowest share of health among the beavers in it
const hurtIn = (d, f) => damHurt.set(d, Math.min(f, damHurt.has(d) ? damHurt.get(d) : 1));
function healSignal() {
  for (const d of allDams()) {
    const k = damKey(d), h = damHeal.get(k);
    if (damHurt.has(d)) damHeal.set(k, { heal: true, f: damHurt.get(d) });
    else if (h && h.heal) { if (damIn.has(d)) damHeal.set(k, { heal: false, t0: now }); else damHeal.delete(k); }
    else if (h && now - h.t0 > HEAL_FADE) damHeal.delete(k);
  }
  damIn.clear(); damHurt.clear();
}
// [colour, strength 0 to 1, label] for a dam's water, or null when it is its plain blue
function healLook(d) {
  const h = damHeal.get(damKey(d));
  if (!h) return null;
  if (h.heal) return ['226,52,52', 0.68 + 0.1 * Math.sin(now * 5), '❤️ Healing…', h.f];
  return ['60,190,90', Math.max(0, 1 - (now - h.t0) / HEAL_FADE), '✅ Full health'];
}
function drawHealWater(d) {
  const L = healLook(d);
  if (!L) return;
  ctx.fillStyle = `rgba(${L[0]},${(L[2][0] === '✅' ? 0.7 : 1) * L[1]})`;
  const c = coveOf(d); // the pond and its cove as one shape, so where they overlap isn't tinted twice
  ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, 7); ctx.closePath(); ctx.moveTo(c.x + c.r, c.y); ctx.arc(c.x, c.y, c.r, 0, 7);
  if (L[3] === undefined) { ctx.fill(); return; }
  // healing: the red fills the water from the bottom up, as far as the least healed beaver in it has got
  const y0 = Math.min(d.y - d.r, c.y - c.r), y1 = Math.max(d.y + d.r, c.y + c.r), x0 = Math.min(d.x - d.r, c.x - c.r), x1 = Math.max(d.x + d.r, c.x + c.r);
  const top = y1 - (y1 - y0) * Math.max(0, Math.min(1, L[3]));
  ctx.save(); ctx.clip();
  ctx.fillRect(x0, top, x1 - x0, y1 - top);
  ctx.fillStyle = 'rgba(255,225,225,0.85)'; ctx.fillRect(x0, top - 1.5, x1 - x0, 3); // the waterline
  ctx.restore();
}
function drawHealLabel(d) {
  const L = healLook(d);
  if (!L) return;
  const heal = L[2][0] !== '✅';
  ctx.save(); ctx.globalAlpha = heal ? 1 : Math.min(1, L[1] * 2);
  ctx.font = '900 18px Trebuchet MS, sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 4; ctx.strokeStyle = heal ? '#4a0d0d' : '#0d3a1a';
  outText(L[2], d.x, d.y - d.r + 40, heal ? '#ffd0d0' : '#d6ffd9');
  ctx.restore();
}
function drawDam(d) {
  const L = d.lv, Z = sizeLv(d);
  const rows = damRows(Z);
  const width = damWidth(Z);
  // logs lie across the lower half of the circle, rows stacking up the screen; the water above them is where the family sleeps
  ctx.save(); ctx.translate(d.x, d.y);
  const baseY = damLogY(d);
  for (let r = 0; r < rows; r++) {
    const w = width * (1 - r * 0.03);
    const n = Math.max(3, Math.round(w / 34));
    for (let i = 0; i < n; i++) {
      const lx = -w / 2 + (i + 0.5) * (w / n) + (r % 2 ? 6 : -6);
      const ly = baseY - r * 7;
      const ang = (hash(i, r, 21) - 0.5) * 0.5;
      ctx.save(); ctx.translate(lx, ly); ctx.rotate(ang);
      ctx.fillStyle = r % 2 ? '#7a4b25' : '#8b5a2b';
      ctx.fillRect(-20, -4, 40, 8);
      ctx.fillStyle = '#e1b77e';
      ctx.beginPath(); ctx.ellipse(20, 0, 2.5, 4, 0, 0, 7); ctx.fill();
      ctx.restore();
    }
  }
  ctx.restore();
  drawZoneRing(d);
  const named = damNames.has(damKey(d));
  if (L > 0 || named) { // a named dam always shows its name; an unnamed one only once it has grown
    ctx.font = '900 14px Trebuchet MS, sans-serif'; ctx.textAlign = 'center';
    ctx.lineWidth = 4; ctx.strokeStyle = '#3b2412';
    const G = damGrows(d), s = `${named ? damName(d) : d.main ? 'THE DAM' : 'DAM ' + d.n}${G > 0 ? ' · LV ' + G : ''}`; // Grows bought, as on the map
    outText(s, d.x, d.y + damLogY(d) + 26, '#ffd98a');
  }
  drawHealLabel(d);
}

// The safe zone's outline: the dam's circle and its lily cove as one shape (the owner's: the ring traces the pond).
// Each circle's arc that lies outside the other, joined where they cross. d: a dam, or {x, y, cx, cy, lv, r}.
function zoneOutline(d) {
  const x = d.x, y = d.y, r = d.r, c = coveOf(d), D = Math.hypot(c.x - x, c.y - y), p = new Path2D();
  if (D >= r + c.r || D <= Math.abs(r - c.r)) { p.arc(x, y, r, 0, 7); if (D > r - c.r) { p.moveTo(c.x + c.r, c.y); p.arc(c.x, c.y, c.r, 0, 7); } return p; }
  const phi = Math.atan2(c.y - y, c.x - x), al = Math.acos((r * r + D * D - c.r * c.r) / (2 * r * D)), be = Math.acos((c.r * c.r + D * D - r * r) / (2 * c.r * D));
  p.arc(x, y, r, phi + al, phi - al + Math.PI * 2);
  p.arc(c.x, c.y, c.r, phi + Math.PI + be, phi + Math.PI - be + Math.PI * 2);
  p.closePath();
  return p;
}
function drawZoneRing(d) {
  const x = d.x, y = d.y, r = d.r;
  ctx.font = '900 13px Trebuchet MS, sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 3;
  if (field.load <= 0) {
    ctx.strokeStyle = `rgba(255,214,120,${0.35 + 0.3 * darkness()})`; ctx.setLineDash([4, 10]);
    ctx.stroke(zoneOutline(d)); ctx.setLineDash([]);
    ctx.lineWidth = 4; ctx.strokeStyle = '#1b1b3b';
    outText('SAFE ZONE', x, y - r - 8, '#ffd678');
  } else {
    const pz = 1 + Math.sin(now * 4) * 0.04;
    ctx.strokeStyle = 'rgba(127,255,160,0.7)'; ctx.setLineDash([10, 8]);
    ctx.save(); ctx.translate(x, y); ctx.scale(pz, pz); ctx.translate(-x, -y); ctx.stroke(zoneOutline(d)); ctx.restore(); ctx.setLineDash([]);
    ctx.lineWidth = 4; ctx.strokeStyle = '#1b3b20';
    const lbl = 'DROP WOOD · SAFE ZONE';
    outText(lbl, x, y - r - 8, '#7fffa0');
  }
}
function drawJoystick() {
  if (!pointer || !pointer.touch) return;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = 'rgba(255,248,230,0.15)'; ctx.strokeStyle = 'rgba(255,248,230,0.5)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(pointer.ox, pointer.oy, JOY_R, 0, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(255,217,138,0.85)'; ctx.strokeStyle = '#3b2412';
  ctx.beginPath(); ctx.arc(pointer.x, pointer.y, 26, 0, 7); ctx.fill(); ctx.stroke();
}

// ---------- map ----------
// A big overhead map. The world is a pure function of cell coords, so it's drawn straight from the
// same functions as the game: one buffer pixel per cell (or per few cells when zoomed far out),
// filled in a few rows per frame, then scaled up pixelated. The game pauses while it's open.
const mapEl = document.getElementById('map'), mapCv = document.getElementById('mapCv'), mctx = mapCv.getContext('2d');
const MAP_MIN = 0.8, MAP_MAX = 12;
let mapOpen = false, mapScale = 2, mapCx = 0, mapCy = 0; // CSS px per cell, view centre in cells
let mapBufs = [];   // [{ cv, c, img, x0, y0, step, w, h, row }] newest last; older ones show under it while it fills
const M_COL = {
  water: [74, 159, 216], ice: [176, 214, 232], cliff: [[141, 141, 146], [116, 116, 122], [92, 92, 100]], // by height level
  // open ground by biome (the owner's, 2026-12-24: the east tan, the north white, so the biomes show while trees keep
  // their colours); the game's own ground, pushed apart a little. Cleared land is a brown none of them comes near.
  open: { base: [126, 178, 90], N: [240, 246, 250], E: [226, 196, 124], S: [24, 72, 62], W: [204, 142, 72] }, cleared: [150, 98, 62],
  tree: TYPES.map(T => { const h = T.leaf.slice(1); return [0, 2, 4].map(i => Math.round(parseInt(h.slice(i, i + 2), 16) * 0.85)); }),
};
const mapOpenCol = [0, 0, 0]; // (one array used over and over: the caller reads it at once)
function mapGround(cx, cy) {
  const b = biome(cx, cy), G = M_COL.open;
  for (let i = 0; i < 3; i++) mapOpenCol[i] = G.base[i] * b.base + G.N[i] * b.N + G.E[i] * b.E + G.S[i] * b.S + G.W[i] * b.W;
  return mapOpenCol;
}
function mapCell(cx, cy) {
  if (isWater(cx, cy)) return M_COL.water;
  if (WATERS && lakeAt(cx, cy) === 2) return M_COL.ice;
  const k = cx + ',' + cy, bl = blasted.size && blasted.has(k);
  const lv = bl ? -1 : rawCliff(cx, cy); // the raw rule: skip the memo so a big map doesn't flush it
  if (lv >= 0) return M_COL.cliff[lv];
  if ((Math.abs(cx - START_CX) <= 1 && Math.abs(cy) <= 1) || bareCell(cx, cy) || riverTree(cx, cy) || campClearing(cx, cy) || hillBare(cx, cy)) return bl ? M_COL.cleared : mapGround(cx, cy);
  if (bl || state.felled.has(k)) return M_COL.cleared;
  return M_COL.tree[treeKind(cx, cy)];
}
function mapSize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1), w = mapCv.clientWidth, h = mapCv.clientHeight;
  if (mapCv.width !== Math.round(w * dpr) || mapCv.height !== Math.round(h * dpr)) { mapCv.width = Math.round(w * dpr); mapCv.height = Math.round(h * dpr); }
  return { w, h, dpr };
}
// start filling a fresh buffer for the current view
function mapRender() {
  const { w, h } = mapSize();
  const step = Math.max(1, Math.ceil(1 / mapScale)), pad = 1.15;
  const wc = Math.ceil(w / mapScale * pad / step), hc = Math.ceil(h / mapScale * pad / step);
  const x0 = Math.floor(mapCx - wc * step / 2), y0 = Math.floor(mapCy - hc * step / 2);
  const cv = document.createElement('canvas'); cv.width = wc; cv.height = hc;
  mapBufs.push({ cv, c: cv.getContext('2d'), img: new ImageData(wc, hc), x0, y0, step, w: wc, h: hc, row: 0 });
  if (mapBufs.length > 2) mapBufs.shift();
}
function mapFill() {
  const b = mapBufs[mapBufs.length - 1];
  if (!b || b.row >= b.h) return;
  const t0 = performance.now(), d = b.img.data, r0 = b.row;
  while (b.row < b.h && performance.now() - t0 < 14) {
    const cy = b.y0 + b.row * b.step + (b.step >> 1);
    for (let i = 0; i < b.w; i++) {
      const c = mapCell(b.x0 + i * b.step + (b.step >> 1), cy), o = (b.row * b.w + i) * 4;
      d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
    }
    b.row++;
  }
  b.c.putImageData(b.img, 0, 0, 0, r0, b.w, b.row - r0);
  if (b.row >= b.h && mapBufs.length > 1) mapBufs = [b]; // finished: drop the old one
}
const mapToScreen = (wx, wy, w, h) => [(wx / CELL - mapCx) * mapScale + w / 2, (wy / CELL - mapCy) * mapScale + h / 2];
// Each biome's name, small, in the middle of what you can see of it (none when that is only a sliver), moved up or
// down off whatever else is written or marked there.
function drawMapBiomes(w, h, rings) {
  const NX = 24, NY = 24, at = {}, busy = [mapToScreen(player.x, player.y, w, h).concat(20, 18), ...rings];
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const x = (i + 0.5) / NX * w, y = (j + 0.5) / NY * h, cx = Math.floor(mapCx + (x - w / 2) / mapScale), cy = Math.floor(mapCy + (y - h / 2) / mapScale);
    if (Math.hypot(cx, cy) < BIOME_FROM) continue; // the home woods have no name
    const q = at[biomeOf(cx, cy)] ||= [0, 0, 0]; q[0]++; q[1] += x; q[2] += y;
  }
  for (const d of allDams()) { const [x, y] = mapToScreen(d.x, d.y, w, h), rr = Math.max(9, d.r / CELL * mapScale); busy.push([x, y - 8, Math.max(60, rr), rr + 16]); } // half width, half height
  for (const q of mapMarks()) busy.push(mapToScreen(q.x, q.y, w, h).concat(12, 12));
  mctx.save(); mctx.font = '800 11px Rubik, Trebuchet MS, sans-serif'; mctx.textAlign = 'center'; mctx.textBaseline = 'middle'; mctx.lineJoin = 'round';
  for (const k in at) {
    const [n, sx, sy] = at[k]; if (n < NX * NY * 0.04) continue;
    const nm = BIOME_NM[k].toUpperCase(), hw = mctx.measureText(nm).width / 2 + 6, x = Math.max(hw, Math.min(w - hw, sx / n)), y0 = sy / n;
    let y = y0;
    for (let m = 0; m < 16; m++) { // 0, then 12 px up, 12 down, 24 up ...
      y = Math.max(14, Math.min(h - 14, y0 + (m % 2 ? -1 : 1) * Math.ceil(m / 2) * 12));
      if (!busy.some(b => Math.abs(b[0] - x) < b[2] + hw && Math.abs(b[1] - y) < b[3] + 9)) break;
    }
    busy.push([x, y, hw, 9]);
    mctx.globalAlpha = 0.85; mctx.lineWidth = 3; mctx.strokeStyle = '#3b2412'; mctx.fillStyle = '#fff3dc';
    mctx.strokeText(nm, x, y); mctx.fillText(nm, x, y);
  }
  mctx.restore();
}
function drawMap() {
  mapFill();
  const { w, h, dpr } = mapSize();
  mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  mctx.fillStyle = '#a9cf72'; mctx.fillRect(0, 0, w, h);
  mctx.imageSmoothingEnabled = false;
  for (const b of mapBufs) {
    const [sx, sy] = mapToScreen(b.x0 * CELL, b.y0 * CELL, w, h);
    mctx.drawImage(b.cv, sx, sy, b.w * b.step * mapScale, b.h * b.step * mapScale);
  }
  // the storm's region, tinted
  if (state.storm) {
    const col = { N: '210,230,255', E: '50,50,110', S: '110,135,115', W: '235,140,60' }[state.storm.k], st = 12;
    for (let sy = 0; sy < h; sy += st) for (let sx = 0; sx < w; sx += st) {
      const I = stormCell(Math.floor(mapCx + (sx + st / 2 - w / 2) / mapScale), Math.floor(mapCy + (sy + st / 2 - h / 2) / mapScale));
      if (I > 0.02) { mctx.fillStyle = `rgba(${col},${0.45 * I})`; mctx.fillRect(sx, sy, st, st); }
    }
  }
  // the threat rings, as on the ground
  const rings = []; // where their names are
  if (THREAT_RINGS) {
    const [ox, oy] = mapToScreen(0, 0, w, h), far = Math.hypot(ox - w / 2, oy - h / 2), k = mapScale / CELL;
    mctx.save(); mctx.lineCap = 'round'; mctx.lineWidth = 1.5; mctx.setLineDash([3, 5]);
    mctx.font = '900 11px Trebuchet MS, sans-serif'; mctx.textAlign = 'center'; mctx.textBaseline = 'middle';
    const ang = far > 1 ? Math.atan2(h / 2 - oy, w / 2 - ox) : -Math.PI / 2;
    ringsNear(far / k, Math.hypot(w, h) / 2 / k, (n, r) => {
      mctx.strokeStyle = `rgba(${RING_COL},0.8)`; mctx.beginPath(); mctx.arc(ox, oy, r * k, 0, 7); mctx.stroke();
      const tx = ox + Math.cos(ang) * r * k, ty = oy + Math.sin(ang) * r * k - 9;
      mctx.fillStyle = `rgba(${RING_COL},0.95)`; mctx.fillText(ringName(n), tx, ty); rings.push([tx, ty, 26, 8]);
    });
    mctx.restore();
  }
  // dams: safe ring, a log icon and a label
  for (const dm of allDams()) {
    const [x, y] = mapToScreen(dm.x, dm.y, w, h), rr = Math.max(7, dm.r / CELL * mapScale);
    mctx.fillStyle = 'rgba(127,255,160,0.25)'; mctx.strokeStyle = 'rgba(40,120,60,0.9)'; mctx.lineWidth = 2;
    mctx.beginPath(); mctx.arc(x, y, rr, 0, 7); mctx.fill(); mctx.stroke();
    mctx.fillStyle = '#8b5a2b'; mctx.strokeStyle = '#3b2412'; mctx.lineWidth = 1.5;
    mctx.beginPath(); mctx.roundRect(x - 9, y - 4, 18, 8, 4); mctx.fill(); mctx.stroke();
    const lbl = (dm.main ? '🏠 ' : '🦫 ') + damName(dm) + ' · Lv' + damGrows(dm); // Grows bought, so a full dam reads Lv4 at home and out (a built dam's lv starts at 1)
    mctx.font = '900 12px Trebuchet MS, sans-serif'; mctx.textAlign = 'center'; mctx.lineWidth = 3; mctx.strokeStyle = '#3b2412'; mctx.fillStyle = '#fff3dc';
    mctx.strokeText(lbl, x, y - Math.max(rr, 9) - 5); mctx.fillText(lbl, x, y - Math.max(rr, 9) - 5);
  }
  for (const q of mapMarks()) {
    const [x, y] = mapToScreen(q.x, q.y, w, h);
    if (q.kind === 'merc') mapMark(mctx, Math.max(14, Math.min(w - 14, x)), Math.max(70, Math.min(h - 14, y)), MARK_SC, q); // (a camp out of view sits at the map's edge toward it, clear of the buttons)
    else mapMark(mctx, x, y, MARK_SC, q);
  }
  drawMapBiomes(w, h, rings);
  // you: a pulsing dot with a heading arrow (pinned to the edge if you're off the map view)
  let [px, py] = mapToScreen(player.x, player.y, w, h);
  px = Math.max(10, Math.min(w - 10, px)); py = Math.max(10, Math.min(h - 10, py));
  mctx.fillStyle = 'rgba(255,217,138,0.35)'; mctx.beginPath(); mctx.arc(px, py, 13 + Math.sin(performance.now() / 200) * 3, 0, 7); mctx.fill();
  mctx.save(); mctx.translate(px, py); mctx.rotate(player.a);
  mctx.fillStyle = '#ffd98a'; mctx.strokeStyle = '#3b2412'; mctx.lineWidth = 2;
  mctx.beginPath(); mctx.moveTo(11, 0); mctx.lineTo(-7, -7); mctx.lineTo(-3, 0); mctx.lineTo(-7, 7); mctx.closePath(); mctx.fill(); mctx.stroke();
  mctx.restore();
  if (dayAt(player.x, player.y) === 'S') { // too misty to read it
    mapFog(mctx, w, h);
    mctx.font = '900 18px Trebuchet MS, sans-serif'; mctx.textAlign = 'center'; mctx.lineWidth = 4; mctx.strokeStyle = '#3b2412'; mctx.fillStyle = '#fff3dc';
    mctx.strokeText('Too misty to see', w / 2, h / 2); mctx.fillText('Too misty to see', w / 2, h / 2);
  }
  // the chips over it: how far you are from home, and the zoom (100% is the map's first scale, 2 px a cell)
  const z = `Zoom ${Math.round(mapScale / 2 * 100)}%`, wh = homeDist();
  if ($mapZoom.textContent !== z) $mapZoom.textContent = z;
  if ($mapWhere.dataset.t !== wh) { $mapWhere.dataset.t = wh; setIcText($mapWhere, '🏠', wh); }
}
const $mapZoom = document.getElementById('mapZoom'), $mapWhere = document.getElementById('mapWhere');
function setMap(open) {
  mapOpen = open;
  mapEl.classList.toggle('hidden', !open);
  document.body.classList.toggle('mapOpen', open);
  if (!open) setHelp(false);
  openSet(false);
  if (open) {
    if (panelOpen()) setPanel(true);
    helpEl.classList.add('hidden');
    mapCx = player.x / CELL; mapCy = player.y / CELL; mapBufs = []; mapRender();
    for (const k in keys) keys[k] = false;
  }
  last = performance.now();
}
function mapZoom(f, ax, ay) { // zoom by f, keeping screen point (ax, ay) fixed
  const { w, h } = mapSize(), ns = Math.max(MAP_MIN, Math.min(MAP_MAX, mapScale * f));
  if (ax !== undefined) { mapCx += (ax - w / 2) / mapScale - (ax - w / 2) / ns; mapCy += (ay - h / 2) / mapScale - (ay - h / 2) / ns; }
  mapScale = ns;
}
document.getElementById('mapBtn').onclick = () => setMap(true);
document.getElementById('mapX').onclick = () => setMap(false);
document.getElementById('mapIn').onclick = () => { mapZoom(1.6); mapRender(); };
document.getElementById('mapOut').onclick = () => { mapZoom(1 / 1.6); mapRender(); };
document.getElementById('mapMe').onclick = () => { mapCx = player.x / CELL; mapCy = player.y / CELL; mapRender(); };
// drag to pan, pinch or wheel to zoom; the detail is redrawn when you let go
const mapPtrs = new Map();
let pinch0 = 0;
mapCv.addEventListener('pointerdown', e => { mapCv.setPointerCapture(e.pointerId); mapPtrs.set(e.pointerId, { x: e.offsetX, y: e.offsetY }); pinch0 = 0; });
mapCv.addEventListener('pointermove', e => {
  const p = mapPtrs.get(e.pointerId); if (!p) return;
  if (mapPtrs.size === 1) { mapCx -= (e.offsetX - p.x) / mapScale; mapCy -= (e.offsetY - p.y) / mapScale; }
  p.x = e.offsetX; p.y = e.offsetY;
  if (mapPtrs.size === 2) {
    const [a, b] = [...mapPtrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch0) mapZoom(d / pinch0, (a.x + b.x) / 2, (a.y + b.y) / 2);
    pinch0 = d;
  }
});
const mapUp = e => { if (mapPtrs.delete(e.pointerId) && !mapPtrs.size) mapRender(); pinch0 = 0; };
mapCv.addEventListener('pointerup', mapUp); mapCv.addEventListener('pointercancel', mapUp);
let wheelT = 0;
mapCv.addEventListener('wheel', e => { e.preventDefault(); mapZoom(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY); clearTimeout(wheelT); wheelT = setTimeout(mapRender, 150); }, { passive: false });
window.addEventListener('resize', () => { if (mapOpen) mapRender(); });
// ---------- the minimap ----------
// The round button top right (the wood-style HUD) is a live map of the land around you, north up, drawn from the same
// mapCell as the big map: MINI_CELLS cells across, one buffer pixel a cell, redrawn when you have moved MINI_STEP
// cells or every MINI_SECS (felled trees, new canals). Dams are green dots and you are the arrow in the middle.
const MINI_CELLS = 44, MINI_STEP = 2, MINI_SECS = 3;
const miniCv = document.getElementById('miniCv'), mini = miniCv && miniCv.getContext('2d');
let miniBuf = null, miniAt = null, miniT = 0;
function drawMini() {
  if (!mini || !miniCv.clientWidth) return;
  if (dayAt(player.x, player.y) === 'S') { // no minimap in the mist
    const S = miniCv.clientWidth, dpr = Math.min(2, window.devicePixelRatio || 1), px = Math.round(S * dpr);
    if (miniCv.width !== px) miniCv.width = miniCv.height = px;
    mini.setTransform(dpr, 0, 0, dpr, 0, 0); mapFog(mini, S, S); return;
  }
  const pcx = Math.floor(player.x / CELL), pcy = Math.floor(player.y / CELL), tNow = performance.now() / 1000;
  if (!miniBuf || Math.abs(pcx - miniAt[0]) >= MINI_STEP || Math.abs(pcy - miniAt[1]) >= MINI_STEP || tNow - miniT > MINI_SECS) {
    if (!miniBuf) { miniBuf = document.createElement('canvas'); miniBuf.width = miniBuf.height = MINI_CELLS; }
    const c = miniBuf.getContext('2d'), img = c.createImageData(MINI_CELLS, MINI_CELLS), d = img.data, h = MINI_CELLS >> 1;
    for (let y = 0; y < MINI_CELLS; y++) for (let x = 0; x < MINI_CELLS; x++) {
      const col = mapCell(pcx - h + x, pcy - h + y), o = (y * MINI_CELLS + x) * 4;
      d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = 255;
    }
    c.putImageData(img, 0, 0); miniAt = [pcx, pcy]; miniT = tNow;
  }
  const dpr = Math.min(2, window.devicePixelRatio || 1), S = miniCv.clientWidth, px = Math.round(S * dpr);
  if (miniCv.width !== px) { miniCv.width = miniCv.height = px; }
  const k = S / MINI_CELLS, h = MINI_CELLS >> 1; // css px a cell
  mini.setTransform(dpr, 0, 0, dpr, 0, 0); mini.imageSmoothingEnabled = false;
  // the buffer is centred on the cell you were in when it was drawn: slide it by how far you've gone since
  const ox = S / 2 - (player.x / CELL - (miniAt[0] - h)) * k, oy = S / 2 - (player.y / CELL - (miniAt[1] - h)) * k;
  mini.fillStyle = '#a9cf72'; mini.fillRect(0, 0, S, S);
  mini.drawImage(miniBuf, ox, oy, MINI_CELLS * k, MINI_CELLS * k);
  for (const dm of allDams()) {
    const x = S / 2 + (dm.x - player.x) / CELL * k, y = S / 2 + (dm.y - player.y) / CELL * k;
    if (x < -4 || y < -4 || x > S + 4 || y > S + 4) continue;
    mini.fillStyle = 'rgba(127,255,160,.35)'; mini.beginPath(); mini.arc(x, y, Math.max(3, dm.r / CELL * k), 0, 7); mini.fill();
    mini.fillStyle = '#8b5a2b'; mini.strokeStyle = '#3b2412'; mini.lineWidth = 1; mini.beginPath(); mini.arc(x, y, 2.5, 0, 7); mini.fill(); mini.stroke();
  }
  for (const q of mapMarks()) { // only while they are in its reach (no pointer to one outside it)
    const x = S / 2 + (q.x - player.x) / CELL * k, y = S / 2 + (q.y - player.y) / CELL * k;
    if (x > -6 && y > -6 && x < S + 6 && y < S + 6) mapMark(mini, x, y, MARK_MINI, q);
  }
  mini.save(); mini.translate(S / 2, S / 2); mini.rotate(player.a);
  mini.fillStyle = '#ffd98a'; mini.strokeStyle = '#3b2412'; mini.lineWidth = 1.5;
  mini.beginPath(); mini.moveTo(6, 0); mini.lineTo(-4, -4); mini.lineTo(-2, 0); mini.lineTo(-4, 4); mini.closePath(); mini.fill(); mini.stroke();
  mini.restore();
}

// ---------- ravens and treasures ----------
// The owner's, 2026-12-24, taken deeper on 2026-12-30. Twelve wise ravens sit in tall dead trees, two in each of threats
// 1 to 6 and spread over the biomes. Feed one meat and he marks a hidden treasure on your map: always RAVEN_FAR 1 threat
// past his own (the owner's) and in another biome, picked at random between the two there. A dragon guards each treasure;
// its chest holds an item.
//   threats 1, 3, 5: ravens N S, whose treasures lie E W in threats 2, 4, 6
//   threats 2, 4, 6: ravens E W, whose treasures lie N S in threats 3, 5, 7
// So each raven has two treasures he could show and there is never a dead end. From threat 2 on a threat's ravens and
// treasures share its two biomes, so a treasure keeps RAVEN_OFF from every raven (the owner's: a tree beside a treasure
// he doesn't tell of looks odd; the distance mine).
// WHERE THEY STAND, the animal friends' places too, is one plan (huntPlan) that spreads them over each biome.
// Places are the same for every player: a pure function of the world, then moved to the nearest good ground when a dam
// or canal of this save is in the way (huntNear). A new dam or canal can't take their ground, so nothing moves in play.
// NOTHING IS SAID ON SCREEN about where a treasure is but the chest on the map and minimap (the owner's: no edge arrow).
const RAVENS = [[1, 'N'], [1, 'S'], [2, 'E'], [2, 'W'], [3, 'N'], [3, 'S'], [4, 'E'], [4, 'W'], [5, 'N'], [5, 'S'], [6, 'E'], [6, 'W']].map(([th, bi], i) => ({ i, th, bi, x: 0, y: 0, cx: 0, cy: 0, armed: true, fly: -1 }));
const RAVEN_MEAT = [0, 5, 10, 15, 20, 25, 30];   // the price by the raven's threat (it rises with where he sits, the owner's; the numbers mine)
const RAVEN_FAR = 1;                     // (the owner's, 2026-12-30; 2 before) threats from a raven out to what he shows
const RAVEN_OFF = 300, PLACE_OFF = 200;  // m between a raven and every treasure, and between any other two places (less where a ring is crowded: huntPlan)
const RAVEN_SEE = 40;                    // m: his arrow shows from here ("not too far", the owner's)
const RAVEN_NEAR = 105, RAVEN_REARM = 230, RAVEN_FOES = 380; // px: he speaks; he may speak again; not with enemies this near
const HUNT_CLEAR = 460;                  // px kept between any raven's tree or marked treasure and a dam you build (a full one's water reaches about 400)
const CHEST_NEAR = 62;                   // px: opens the chest
// The items, one to a treasure. cd: seconds to recharge, for the ones you tap. What they do is
// in the section below (what the items do). tx is written by hand: change it with the numbers.
const ITEMS = [
  { id: 'river', th: 2, bi: 'E', cd: 0, nm: 'River charm', tx: 'The family swims at 2.5× walking speed, up from 1.7×.' },
  { id: 'fire', th: 2, bi: 'W', cd: 0, nm: 'Fire-tipped arrows', tx: 'Each arrow burns for 15% more damage over 3 seconds.' },
  { id: 'duck', th: 3, bi: 'N', cd: 60, nm: 'Duck decoy', tx: 'Enemies nearby attack a wooden duck for 3 seconds.' },
  { id: 'termite', th: 3, bi: 'S', cd: 90, nm: 'Jar of termites', tx: 'Trees within 5 m crumble. Your loggers get the wood.' },
  { id: 'whistle', th: 4, bi: 'E', cd: 60, nm: 'Death whistle', tx: 'Enemies within 10 m flee in fear for 3 seconds.' },
  { id: 'wasp', th: 4, bi: 'W', cd: 0, nm: "Wasp queen's jar", tx: 'Four wasps circle you and sting whatever attacks the family.' },
  { id: 'frost', th: 5, bi: 'N', cd: 60, nm: 'Frost orb', tx: 'Enemies within 8 m move and attack 50% slower for 5 seconds.' },
  { id: 'shadow', th: 5, bi: 'S', cd: 0, nm: 'Shadow lantern', tx: 'Predators notice you from 30% closer and give up 30% sooner.' },
  { id: 'basket', th: 6, bi: 'W', cd: 0, nm: "Giant's basket", tx: 'Workers carry twice as much.' },
  { id: 'horn', th: 6, bi: 'E', cd: 180, nm: 'War horn', tx: 'Fighters attack 50% faster for 8 seconds.' },
  { id: 'mole', th: 7, bi: 'N', cd: 360, nm: 'Mole tunnel', tx: 'A mole takes the whole family to the nearest dam at once, even mid-fight.' },
  { id: 'lantern', th: 7, bi: 'S', cd: 0, nm: 'Ghost lantern', tx: 'A beaver that dies fights on as a ghost for 10 seconds.' },
];
const itemOf = id => ITEMS.find(q => q.id === id);
const BIOME_AT = { E: 0, S: Math.PI / 2, W: Math.PI, N: -Math.PI / 2 };
// dry, cliff-free ground R cells round, by the world's own rules (nothing the player did changes the answer)
function huntGround(cx, cy, th, bi, R = 2) {
  if (Math.floor(foeThreat(cx, cy)) !== th || biomeOf(cx, cy) !== bi || riverD(cx, cy) < 6 || lakeIn(cx, cy, R)) return false;
  for (let y = cy - R; y <= cy + R; y++) for (let x = cx - R; x <= cx + R; x++) if (rawCliff(x, y) >= 0) return false;
  return true;
}
// THE PLAN (the owner's ask, 2026-12-30: places lined up down the middle of a biome, and should stretch it and make you
// explore; the rule and numbers mine, shown on a picture first). Every raven, treasure and animal friend's place in all
// four biomes, from the lowest threat out, the waterholes first in each since they must be by the river. Each looks at
// PLAN_TRY good spots over nearly its biome's whole width (PLAN_HALF to each side of its middle) and takes the one
// farthest from everything placed before: mostly by direction from home, against the threats either side of its own
// (PLAN_TH: a threat apart counts as this many radians), and in metres. The same for everyone.
// CHANGING ANYTHING HERE, OR ADDING A PLACE, MOVES PLACES IN EVERY SAVE. PLAN_SEED was picked out of ten: check again.
const PLAN_SEED = 706, PLAN_TRY = 80, PLAN_HALF = 0.72, PLAN_TH = 0.2;
let plan = null; // the raven, item or rescue -> [cx, cy]
function huntPlan() {
  plan = new Map();
  const L = [...ITEMS.map((q, i) => ({ q, i, t: 1, bi: q.bi, o: 3 })), ...RAVENS.map((q, i) => ({ q, i: 20 + i, r: 1, bi: q.bi, o: 2 })),
    ...RESCUES.map((q, i) => ({ q, i: 40 + i, bi: rescueBiome(q), o: q.hole ? 0 : 1 }))].sort((a, b) => a.q.th - b.q.th || a.o - b.o || a.i - b.i), done = [];
  for (const p of L) {
    const th = p.q.th, hole = p.q.hole, [lo, hi] = th === 1 ? [125 / M_PER_CELL, 185 / M_PER_CELL] : [threatR(th) / CELL + 14, threatR(th + 1) / CELL - 14]; // (threat 1's ravens: out of sight of the safe zone's wall)
    let best = null, top = -1;
    for (const ease of [1, 0.85, 0.7]) { // (threat 2 is crowded)
      if (best) break;
      for (let k = 0, n = 0; k < (hole ? 9000 : 3000) && n < PLAN_TRY; k++) {
        const a = BIOME_AT[p.bi] + (hash(p.i, k, PLAN_SEED) - 0.5) * 2 * PLAN_HALF, d = lo + (hi - lo) * hash(p.i, k, PLAN_SEED + 1), cx = Math.round(Math.cos(a) * d), cy = Math.round(Math.sin(a) * d);
        if (!huntGround(cx, cy, th, p.bi, p.o < 2 ? 4 : 2) || (hole && !holeGround(cx, cy))) continue;
        n++;
        let s = 9;
        for (const q of done) {
          const m = Math.hypot(q.cx - cx, q.cy - cy) * M_PER_CELL;
          if (m < ((p.r && q.t) || (p.t && q.r) ? RAVEN_OFF : PLACE_OFF) * ease) { s = -1; break; }
          s = Math.min(s, Math.hypot(angDiff(a, q.a), (th - q.th) * PLAN_TH), m / 700);
        }
        if (s > top) { top = s; best = { ...p, th, a, cx, cy }; }
      }
    }
    if (!best) { const d = (lo + hi) / 2, a = BIOME_AT[p.bi]; best = { ...p, th, a, cx: Math.round(Math.cos(a) * d), cy: Math.round(Math.sin(a) * d) }; } // (never seen)
    done.push(best); plan.set(p.q, [best.cx, best.cy]);
  }
}
// The plan takes about 170 ms, so what it gave is kept here, in the order ITEMS, RAVENS, RESCUES. If any no longer stands on
// good ground of its threat and biome (the land's rules changed, a ?span= in the address), it is worked out afresh.
// After changing the plan or the land: put __beaver.planText() here. (When the lakes came, 2026-12-31, the four places too
// near one were moved 1 to 3 cells by hand instead, so nothing else did: planText() gives other places now.)
const PLAN = '82,-17 -103,45 131,-176 152,173 247,-154 -250,190 -121,-367 -39,399 -412,181 441,99 -43,-557 77,580 -26,-42 23,57 127,40 -114,-86 -54,-226 -12,223 287,2 -306,47 62,-376 128,372 376,328 -402,-298 -86,112 -132,266 -311,376 127,-66 281,137 434,-135 -145,-12 -267,-107 -507,-52 28,-140 -182,-225 299,-380';
const planned = () => [...ITEMS, ...RAVENS, ...RESCUES], rescueBiome = q => q.hole ? 'E' : q.sett ? 'W' : q.roost ? 'N' : 'S';
const planText = () => { huntPlan(); return planned().map(q => plan.get(q).join()).join(' '); };
function readPlan() {
  const at = PLAN.split(' ').map(s => s.split(',').map(Number)), L = planned();
  if (at.length === L.length && L.every((q, i) => huntGround(...at[i], q.th, q.bi || rescueBiome(q), q.bi ? 2 : 4) && (!q.hole || holeGround(...at[i])))) plan = new Map(L.map((q, i) => [q, at[i]]));
  else huntPlan();
}
const siteOf = q => { if (!plan) readPlan(); return plan.get(q); }; // before this save's dams and canals (huntNear)
const treasureSite = i => siteOf(ITEMS[i]);
// the nearest good ground to (cx, cy) in this save: no water of yours, no dam within HUNT_CLEAR, no other raven or treasure close by
function huntNear(cx, cy, th, bi, R0 = 2) { // (R0: how many cells round it must be clear; past 2, dry too)
  const wet = R0 > 2 ? R0 : 1;
  const ok = (x, y) => {
    for (let v = y - wet; v <= y + wet; v++) for (let u = x - wet; u <= x + wet; u++) if (isWater(u, v)) return false;
    const px = (x + 0.5) * CELL, py = (y + 0.5) * CELL;
    return huntGround(x, y, th, bi, R0) && allDams().every(d => Math.hypot(d.x - px, d.y - py) > HUNT_CLEAR) && !huntSpots().some(s => Math.hypot(s.x - px, s.y - py) < 300);
  };
  for (let R = 0; R <= 45; R++) for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) if (Math.max(Math.abs(x), Math.abs(y)) === R && ok(cx + x, cy + y)) return [cx + x, cy + y];
  return [cx, cy];
}
// every raven's tree and every treasure on the map (opened ones too: the empty chest stays)
function huntSpots() { return [...RAVENS.filter(r => r.x), ...RESCUES.filter(q => q.x), ...MERCS.filter(q => q.x), ...hunt.found]; }
let huntList = []; // the same, kept by huntGrounds() for what asks every frame
// The ground kept free of trees: round a raven's tree, more of it to the south so no crown hides him, and round a chest.
function huntClear() {
  huntCells = new Set();
  for (const r of RAVENS) if (r.x) for (let y = -1; y <= 3; y++) for (let x = -2; x <= 2; x++) if (Math.abs(x) < 2 || (y >= 0 && y < 3)) huntCells.add((r.cx + x) * 100003 + r.cy + y);
  for (const q of CAGES) if (q.x) for (let y = -2; y <= 3; y++) for (let x = -3; x <= 4; x++) huntCells.add((q.cx + x) * 100003 + q.cy + y);
  for (const q of HOLES) if (q.x) for (let y = -2; y <= 3; y++) for (let x = -3; x <= 4; x++) huntCells.add((q.cx + x) * 100003 + q.cy + y);
  for (const q of SETTS) if (q.x) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) if (x * x + y * y < 18) huntCells.add((q.cx + x) * 100003 + q.cy + y);
  for (const q of ROOSTS) if (q.x) for (let y = -2; y <= 4; y++) for (let x = -3; x <= 3; x++) huntCells.add((q.cx + x) * 100003 + q.cy + y);
  for (const q of MERCS) if (q.x) for (let y = -2; y <= 4; y++) for (let x = -3; x <= 3; x++) huntCells.add((q.cx + x) * 100003 + q.cy + y);
  for (const t of hunt.found) for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) if (x * x + y * y < 11) huntCells.add((t.cx + x) * 100003 + t.cy + y);
}
const huntSoil = new Set(); // the cells nothing may be dug in: the trunk's and the chest's, and those round them
function huntSetup() {
  for (const r of RAVENS) { const [cx, cy] = huntNear(...siteOf(r), r.th, r.bi); Object.assign(r, { cx, cy, x: (cx + 0.5) * CELL, y: (cy + 0.5) * CELL }); }
  for (const q of CAGES) { const [cx, cy] = huntNear(...siteOf(q), q.th, 'S', 3); Object.assign(q, { cx, cy, x: (cx + 0.5) * CELL, y: (cy + 0.5) * CELL }); }
  for (const q of HOLES) placeHole(q);
  for (const q of SETTS) { const [cx, cy] = huntNear(...siteOf(q), q.th, 'W', 4); Object.assign(q, { cx, cy, x: (cx + 0.5) * CELL, y: (cy + 0.5) * CELL }); }
  for (const q of ROOSTS) { const [cx, cy] = huntNear(...siteOf(q), q.th, 'N', 3); Object.assign(q, { cx, cy, x: (cx + 0.5) * CELL, y: (cy + 0.5) * CELL }); }
  if (MERCS_ON) for (const q of MERCS) { const [cx, cy] = huntNear(...mercSite(q), q.th, q.bi, 3); Object.assign(q, { cx, cy, x: (cx + 0.5) * CELL, y: (cy + 0.5) * CELL }); } // (last, so no older place moves)
  huntGrounds();
}
function huntGrounds() {
  huntClear(); huntSoil.clear(); huntList = [...huntSpots().filter(q => !q.cage && !q.hole && !q.sett), ...CAGES.filter(q => q.x).map(cageAt)];
  for (const q of HOLES) for (const [x, y] of holeCells(q)) huntSoil.add(x + ',' + y); // (a hole's bed only: you dig right up to it)
  for (const s of huntSpots()) if (!s.hole) for (let R = s.cage || s.sett || s.merc ? 3 : 1, y = -R; y <= R; y++) for (let x = -R; x <= R; x++) huntSoil.add((s.cx + x) + ',' + (s.cy + y));
}
const ravenGone = r => hunt.fed.has(r.i); // fed: he has flown and his tree stands empty
// would a dam at (x, y) be too close to one?
const huntBlocks = (x, y) => huntSpots().some(s => Math.hypot(s.x - x, s.y - y) < HUNT_CLEAR);

// Feeding: the meat goes, he flies off for good, and one of the treasures he knows goes on the map.
function feedRaven(r) {
  const price = RAVEN_MEAT[r.th];
  if (ravenGone(r) || state.meat < price) return false;
  const known = ITEMS.map((q, i) => i).filter(i => ITEMS[i].th === r.th + RAVEN_FAR && ITEMS[i].bi !== r.bi && !hunt.found.some(t => t.i === i));
  if (!known.length) return false; // (never: two ravens and two treasures a pair)
  const i = known[Math.floor(Math.random() * known.length)], q = ITEMS[i], [cx, cy] = huntNear(...treasureSite(i), q.th, q.bi);
  state.meat -= price; hunt.fed.add(r.i); r.fly = now;
  hunt.found.push({ i, cx, cy, x: (cx + 0.5) * CELL, y: (cy + 0.5) * CELL, g: null, out: false, done: false, open: false, openT: -9 });
  huntGrounds(); miniBuf = null;
  floatText(player.x, player.y - 70, '❓ Marked on your map', '#ffd98a', 20);
  refreshUI(); save();
  return true;
}
// THE DRAGON (the owner's, 2026-12-24; he replaced a wolf pack at each treasure). One red dragon guards every treasure:
// come within DRAGON_IN of one and he drops out of the sky beside it with his small orange dragons. Beat him and he
// flies away, his small ones with him, and only then does the chest open. He never dies: he is there at the next.
// He scales as the big solos do (soloStats, one level a treasure), the small ones as packs do (packGrow, each its own
// level). Get more than DRAGON_GO away and he flies off unbeaten; they come back as beaten as you left them (t.g, saved:
// [his level, his health, [[level, health] of each small one]]).
const DRAGON_IN = 5 / M_PER_CELL * CELL, DRAGON_GO = 1100; // px (5 m is the owner's)
const DRAGON_DOWN = 2.2, DRAGON_UP = 2.6, DRAGON_SKY = 780; // secs coming down and flying off; px up the screen he comes from
const flights = []; // { w, t, up, t0, dur, dx }: dragons in the air, out of anyone's reach
const drakesAt = th => DRAKE_N + packGrow(Math.floor(th) - 3, 1);
const guardsOf = t => {
  const all = [...wilds, ...flights.filter(f => !f.up).map(f => f.w)].filter(w => w.home.t === t), d = all.find(w => w.sp === 'dragon');
  return d ? [d.k, Math.ceil(d.hp), all.filter(w => w !== d).map(w => [w.k, Math.ceil(w.hp)])] : t.g;
};
// open ground about r px from the chest, as near angle a as can be
function dragonSpot(t, a, r) {
  for (let k = 0; k < 24; k++) { const b = a + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.27, q = r * (1 - 0.02 * k), x = t.x + Math.cos(b) * q, y = t.y + Math.sin(b) * q; if (canStand(x, y)) return [x, y]; }
  return [t.x, t.y + 30];
}
function dragonComes(t) {
  const th = foeThreat(t.cx, t.cy);
  if (!t.g) { const ks = []; wolfMix(drakesAt(th), th).forEach((n, k) => { for (let j = 0; j < n; j++) ks.push([k, 0]); }); t.g = [kindRoll(th, hash(t.i, 0, 421)), 0, ks]; }
  const home = { kind: 'dragon', key: 'dragon' + t.i, kx: t.i, ky: 0, cx: t.cx, cy: t.cy, x: t.x, y: t.y, t }, [dk, dhp, ks] = t.g, a = Math.atan2(t.y - player.y, t.x - player.x);
  const send = (sp, k, hp, i, b, r, wait) => {
    const w = newWild(sp, k, home, i, packRoom(ks.length || 1, 3)); [w.x, w.y] = dragonSpot(t, b, r); w.a = Math.atan2(player.y - w.y, player.x - w.x); if (hp) savedHp(w, hp);
    flights.push({ w, t, up: false, t0: now + wait, dur: DRAGON_DOWN, dx: (i % 2 ? -1 : 1) * (140 + 60 * hash(i, 1, 423)) });
  };
  t.out = true; t.told = false;
  send('dragon', dk, dhp, 0, a, 105, 0);
  ks.forEach(([k, hp], i) => send('drake', k, hp, i + 1, a + (i + 0.5 - ks.length / 2) * Math.min(0.75, 5.2 / ks.length), 150 + 34 * (i % 2), 0.35 + 0.8 * i / ks.length));
}
// they take off: the ones on the ground, and any still on the way down turn back up
function dragonsLeave(t) {
  for (let i = flights.length - 1; i >= 0; i--) if (flights[i].t === t && !flights[i].up) flights.splice(i, 1);
  let n = 0;
  for (let i = wilds.length - 1; i >= 0; i--) { const w = wilds[i]; if (w.home.t !== t) continue;
    wilds.splice(i, 1); flights.push({ w, t, up: true, t0: now + (w.sp === 'dragon' ? 0 : 0.15 + 0.12 * n++), dur: DRAGON_UP, dx: 420 + 90 * hash(i, 2, 423) }); }
  t.out = false;
}
function dragonBeaten(w) {
  const t = w.home.t; w.hp = 1; w.target = null; t.g = null; t.done = true;
  dragonsLeave(t); shake = Math.max(shake, 6); save();
}
function updateFlights() {
  for (let i = flights.length - 1; i >= 0; i--) {
    const f = flights[i]; if (now < f.t0 + f.dur) continue;
    flights.splice(i, 1); if (f.up) continue;
    f.w.biteCd = 0.6; wilds.push(f.w); // down: a moment before his first blow
    const big = f.w.sp === 'dragon'; if (big) shake = Math.max(shake, 10);
    swipes.push({ x: f.w.x, y: f.w.y, r: big ? 170 : 50, a: 0, t0: now, id: 'eagle' });
  }
}
function updateHunt(dt) {
  updateItems(dt); updateFlights();
  if (!state.ventured) return;
  let by = null;
  for (const r of RAVENS) {
    if (ravenGone(r)) continue;
    const d = Math.hypot(player.x - r.x, player.y - r.y);
    if (d > RAVEN_REARM) { r.armed = true; continue; }
    if (offerR === r) { if (foesNear(player.x, player.y, RAVEN_FOES).length) { setOffer(null); r.armed = true; } else by = r; } // (he asks again once they're gone)
    else if (d < RAVEN_NEAR && r.armed && !offerR && !panelOpen() && !foesNear(player.x, player.y, RAVEN_FOES).length) { setOffer(r); by = r; }
  }
  if (offerR && !by) setOffer(null);
  if (offerR) refreshOffer();
  for (const t of hunt.found) {
    if (t.open) continue;
    const d = Math.hypot(player.x - t.x, player.y - t.y);
    if (!t.done) {
      if (t.out) { if (d > DRAGON_GO) { t.g = guardsOf(t); dragonsLeave(t); } }
      else if (d < DRAGON_IN && !flights.some(f => f.t === t)) dragonComes(t); // (not while he is still flying off)
    }
    if (d < CHEST_NEAR) { if (!t.done) { if (t.out && !t.told) { t.told = true; nag('Beat the dragon first'); } } else if (!flights.some(f => f.t === t)) openChest(t); } // (once they are gone)
  }
}
function openChest(t) {
  const q = ITEMS[t.i];
  t.open = true; t.openT = now; hunt.have.push(q.id);
  shake = Math.max(shake, 5);
  for (let i = 0; i < 26; i++) { const a = Math.random() * 7, v = 40 + Math.random() * 130; parts.push({ x: t.x, y: t.y - 20, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120, life: 0.6 + Math.random() * 0.6, t: 0, c: i % 2 ? '#ffd98a' : '#fff3c4', s: 2 + Math.random() * 3 }); }
  showFound(q);
  refreshBag(); save();
}
// one item at a time, changed only inside a dam's ring
function equipItem(id) {
  if (id && !hunt.have.includes(id)) return false;
  if (!inSafeZone(player.x, player.y)) return false;
  hunt.item = id; refreshBag(); save();
  return true;
}
function saveHunt() {
  try {
    localStorage.setItem('db3_hunt', JSON.stringify({ f: [...hunt.fed], h: hunt.have, i: hunt.item, c: hunt.cd,
      t: hunt.found.map(t => [ITEMS[t.i].id, t.cx, t.cy, t.open ? 2 : t.done ? 1 : 0, t.out ? guardsOf(t) : t.g || 0]) }));
  } catch (e) {}
}
// (called on the script's last lines, before huntSetup: it needs ITEMS)
function loadHunt() {
  if (NOSAVE || !getCookie('db3_save')) return;
  try {
    const d = JSON.parse(localStorage.getItem('db3_hunt') || 'null'); if (!d) return;
    for (const i of d.f || []) if (RAVENS[i]) hunt.fed.add(i);
    hunt.have = (d.h || []).filter(id => itemOf(id));
    hunt.item = hunt.have.includes(d.i) ? d.i : '';
    for (const id of hunt.have) if (d.c && d.c[id] > 0) hunt.cd[id] = Math.min(d.c[id], itemOf(id).cd);
    for (const [id, cx, cy, s, g] of d.t || []) {
      const i = ITEMS.findIndex(q => q.id === id); if (i < 0) continue;
      hunt.found.push({ i, cx, cy, x: (cx + 0.5) * CELL, y: (cy + 0.5) * CELL, g: Array.isArray(g) && Array.isArray(g[2]) && !Array.isArray(g[0]) ? g : null, // (an older save's wolf pack is gone)
        out: false, done: s >= 1, open: s === 2, openT: -9 });
    }
    // one marked while a raven's treasure was two threats out, its chest not opened yet, moves in to where it is now (the
    // owner's, 2026-12-30). Its dragon is a new one, of that threat and unhurt; one already beaten stays beaten.
    for (const t of [...hunt.found]) if (!t.open && Math.floor(foeThreat(t.cx, t.cy)) !== ITEMS[t.i].th) {
      hunt.found.splice(hunt.found.indexOf(t), 1);
      const [cx, cy] = huntNear(...treasureSite(t.i), ITEMS[t.i].th, ITEMS[t.i].bi);
      Object.assign(t, { cx, cy, x: (cx + 0.5) * CELL, y: (cy + 0.5) * CELL, g: null }); hunt.found.push(t);
    }
    // one marked before the river snaked or the lakes came, and now in one, moves to the nearest good ground
    for (const t of [...hunt.found]) if (riverD(t.cx, t.cy) < 4 || lakeIn(t.cx, t.cy, 1)) {
      hunt.found.splice(hunt.found.indexOf(t), 1);
      const [cx, cy] = huntNear(t.cx, t.cy, Math.floor(foeThreat(t.cx, t.cy)), biomeOf(t.cx, t.cy));
      Object.assign(t, { cx, cy, x: (cx + 0.5) * CELL, y: (cy + 0.5) * CELL }); hunt.found.push(t);
    }
  } catch (e) {}
}

// The raven's offer: a popup low on the screen, so it doesn't cover him. The game doesn't pause for it.
let offerR = null;
const offerEl = $('raven'), $feed = $('ravenFeed');
function setOffer(r) {
  offerR = r; offerEl.classList.toggle('hidden', !r);
  if (r) { $('ravenCost').textContent = RAVEN_MEAT[r.th]; r.armed = false; refreshOffer(); }
}
function refreshOffer() {
  const ok = state.meat >= RAVEN_MEAT[offerR.th];
  if ($feed.classList.contains('no') === ok || !$feed.dataset.on) {
    $feed.dataset.on = '1'; $feed.classList.toggle('no', !ok); $feed.setAttribute('aria-disabled', String(!ok));
    $('ravenWhy').textContent = ok ? '' : 'Not enough meat';
  }
}
$feed.onclick = () => { const r = offerR; if (r && feedRaven(r)) setOffer(null); };
$('ravenNo').onclick = () => setOffer(null);

// The Treasures menu (🎒 under the map, once you own something; I), only inside a dam's ring, to look as well as to
// equip (the owner's; the button is hidden elsewhere, body.safe): the slot, the stash and the one you tapped. It
// pauses the game, as the map does.
const bagEl = $('bag'); let bagOpen = false, bagPick = '';
const bagShut = () => !hunt.have.length && !band.have.length && palsHelped().length < 2; // nothing to show in it yet
function setBag(open) {
  if (open && bagShut()) return;
  if (open && !inSafeZone(player.x, player.y)) return nag('🔒 Must be at a dam');
  if (open) { if (panelOpen()) setPanel(true); if (mapOpen) setMap(false); setOffer(null); setFound(null); bagPick = hunt.have.find(id => id !== hunt.item) || hunt.item; for (const k in keys) keys[k] = false; pointer = null; }
  bagOpen = open; bagEl.classList.toggle('hidden', !open); document.body.classList.toggle('bagOpen', open);
  if (open) refreshBag();
  last = performance.now();
}
const cdTx = q => q.cd ? `Tap to use · ${q.cd >= 60 && q.cd % 60 === 0 ? q.cd / 60 + ' min' : q.cd + ' sec'} recharge` : 'Always on';
function itemCanvas(cv, id) { // an item's icon, on a canvas of the page
  const S = +cv.dataset.s || 64, dpr = Math.min(3, window.devicePixelRatio || 1); cv.width = cv.height = Math.round(S * dpr); cv.style.width = cv.style.height = S + 'px';
  const c = cv.getContext('2d'); c.setTransform(cv.width / 68, 0, 0, cv.width / 68, cv.width / 2, cv.width / 2); itemArt(c)[id]();
}
function refreshBag() {
  $('bagBtn').classList.toggle('hidden', bagShut()); refreshItemBtn();
  if (!bagOpen) return;
  const pals = palsHelped(), pal = pals.find(q => q.id === friends.pal); $('bagT').textContent = pals.length || band.have.length ? 'Treasures & friends' : 'Treasures';
  const w = itemOf(hunt.item), p = itemOf(bagPick), on = bagPick === hunt.item;
  $('bagBody').innerHTML = `${pals.length ? `<p class="lab">Travelling with you</p><div id="pals">${pals.map(q => `<button class="pal${q === pal ? ' on' : ''}" data-pal="${q.id}"><canvas data-s="52"></canvas><b>${q.nm(q.n())}</b></button>`).join('')}</div>${pal ? `<p id="palTx">${pal.tx}</p>` : ''}` : ''}${bandHtml()}<div class="worn${w ? '' : ' none'}">${w ? `<canvas data-ic="${w.id}" data-s="82"></canvas><div><small>Equipped</small><b>${w.nm}</b><p>${w.tx}</p></div>` : '<div><small>Equipped</small><b>Nothing</b><p>Pick a treasure below.</p></div>'}</div>
    <p class="lab">Stash</p><div id="stash">${ITEMS.map(q => hunt.have.includes(q.id) ? `<button class="slot${q.id === bagPick ? ' on' : ''}" data-id="${q.id}"><canvas data-ic="${q.id}" data-s="56"></canvas><b>${q.nm}</b></button>` : '<div class="slot empty"><i>?</i><b>Not found</b></div>').join('')}</div>
    ${p ? `<div class="pick"><b>${p.nm}</b><small>${cdTx(p)}</small><p>${p.tx}</p><button id="equipBtn" class="${on ? 'take' : ''}">${on ? 'Take off' : 'Equip'}</button></div>` : ''}`;
  for (const b of $('bagBody').querySelectorAll('[data-pal]')) { palIcon(b.firstElementChild, PALS.find(q => q.id === b.dataset.pal).head); b.onclick = () => { setPal(b.dataset.pal); refreshBag(); }; }
  for (const cv of $('bagBody').querySelectorAll('canvas[data-ic]')) itemCanvas(cv, cv.dataset.ic);
  for (const b of $('bagBody').querySelectorAll('.slot[data-id]')) b.onclick = () => { bagPick = b.dataset.id; refreshBag(); };
  wireBand();
  if (p) $('equipBtn').onclick = () => equipItem(on ? '' : bagPick);
}
$('bagBtn').onclick = () => setBag(true);
$('bagX').onclick = () => setBag(false);
// what the chest held
const foundEl = $('found');
function setFound(q) { foundEl.classList.toggle('hidden', !q); }
function showFound(q) {
  $('foundT').textContent = 'Treasure!'; $('foundNm').textContent = q.nm; $('foundTx').textContent = q.tx; $('foundSub').textContent = 'In your 🎒 stash. Equip it at a dam.';
  itemCanvas($('foundIc'), q.id); setFound(q);
}
$('foundOk').onclick = () => setFound(null);

// ---------- what the items do ----------
// Step 2 of the ravens (the owner's, 2026-12-24; "these are not supposed to be crazy bonuses"). Only the equipped item
// works. Six are always on, six are tapped (#itemBtn between Build and the strategy, or X); a recharge runs from the
// tap, one clock an item (hunt.cd, saved), so swapping at a dam doesn't reset it. Effects already going finish by themselves.
//   river    swimX(): the family swims at RIVER_X (every place that used SWIM reads it, the water routes too)
//   fire     burn(): an arrow leaves BURN_X of its damage on its foe over BURN_T, each arrow by itself
//   wasp     four guard wasps; a wild nest never lets its wasps out
//   shadow   shadeX(): the predator tier's see and leash (eagle, hawk, jaguar, fox, hunter), not night wolves
//   duck     lured(e): foes within DUCK_R of the duck go for it (meleeStep, updateEagles, updateHunters)
//   whistle  feared(e): foes caught by it run from where it was blown and are after nobody
//   frost    frostX(e): half pace and half attack speed near you, through frenzy() (hunters: their whole clock)
//   basket   capOf(): a worker's load is BASKET_X times as big (not the monkeys')
//   horn     hornX(b): warriors, archers and stalkers (friends that fight and ghosts too) are ready again HORN_X as fast
//   mole     you and everyone following are in the nearest dam that instant; enemies stay where they are
//   lantern  ghosts: whoever dies rises in `ghosts`, outside the family, and fights whatever is after it (updateGhosts)
//   termite  eating: trees that crumble, felled by fell(..., true) so the loggers get the wood
// A NEW FOE that doesn't go through meleeStep must ask feared, lured and frostX itself. Dormant storm beasts don't.
const RIVER_X = 2.5, BURN_X = 0.15, BURN_T = 3, BURN_TICK = 0.5, SHADE_X = 0.7;                  // the owner's (the tick mine)
const DUCK_T = 3, DUCK_R = 225, FEAR_T = 3, FEAR_R = 187, FROST_T = 5, FROST_R = 149, FROST_X = 0.5; // the owner's times; 12 m (mine), 10 m, 8 m
const EAT_T = 5, EAT_R = 93;                                                                    // 5 m
const GW_N = 4, GW_BACK = 30, GW_STINGS = 5, GW_DMG = 20, GW_REACH = 260, GW_SPEED = 330;       // a wasp is spent after GW_STINGS stings, GW_DMG x the foe's level each (mine)
const HORN_T = 8, HORN_X = 1.5, HORN_R = 747, GHOST_T = 10, GHOST_SEE = 560, MOLE_T = 2.6; // the times and the 50% as agreed with the owner; HORN_R 40 m: some enemy must be that near (mine); MOLE_T: how long the mole stays up to look at you
let hornEnd = -9, hornAt = null, moleAt = null; const ghosts = [];
let duck = null, frostEnd = -9, whistleT = -9, whistleAt = [0, 0], eatAt = null; // {x, y, t0, duck: true, hit}; the rest by the game clock
const eating = new Map(), burning = new Map(); // tree key -> {t, t0, end}; foe -> {list: [{left, t}], acc, tick, by}
const guardWasps = Array.from({ length: GW_N }, (_, i) => ({ i, x: 0, y: 0, vx: 0, vy: 0, ph: i, n: GW_STINGS, cd: 0, back: 0, f: null, far: true }));
function swimX() { return hunt.item === 'river' ? RIVER_X : SWIM; }
// Stalkers hide the family (the owner's): each one takes HUSH 5% off how far every enemy notices you from, HUSH_MAX 20% at
// most, whatever its upgrades. Only the noticing: not the leash, nor a hunter's aim and shot once he has seen you.
// Whatever sees anywhere (night wolves, zombies) or is roused still does. A new enemy's noticing must be x hushX().
const HUSH = 0.05, HUSH_MAX = 0.2;
function hushX() { return 1 - Math.min(HUSH_MAX, HUSH * (state.fam.stalker || 0)); }
function hornX(b) { return now < hornEnd && (isFighter(b) || b.job === 'stalker' || b.ghost) ? HORN_X : 1; }
function shadeX() { return hunt.item === 'shadow' ? SHADE_X : 1; }
function frostX(e) { return now < frostEnd && Math.hypot(e.x - player.x, e.y - player.y) < FROST_R + bigOf(e) ? FROST_X : 1; }
function feared(e) { return e.fearT > now; }
function lured(e) { return duck && now - duck.t0 < DUCK_T && Math.hypot(e.x - duck.x, e.y - duck.y) < DUCK_R; }
const fleeFrom = e => { const a = Math.atan2(e.y - e.fy, e.x - e.fx); return [e.x + Math.cos(a) * 200, e.y + Math.sin(a) * 200]; };
// every foe that is up and fighting, birds at any height too
const foesUp = () => [...wolves, ...snakes, ...wilds, ...zombies, ...hunters, ...eagles].filter(FOE_UP);
const ITEM_DO = { // what a tap does; false: nothing happened, so nothing is spent
  duck() { duck = { x: player.x, y: player.y, t0: now, duck: true, hit: -9 }; return true; },
  frost() { frostEnd = now + FROST_T; return true; },
  whistle() {
    const list = [...foesUp(), ...wasps].filter(e => Math.hypot(e.x - player.x, e.y - player.y) < FEAR_R + bigOf(e));
    if (!list.length) { nag('No enemies near'); return false; }
    for (const e of list) { e.fearOn = !wasps.includes(e) && engaged(e); e.fearT = now + FEAR_T; e.fx = player.x; e.fy = player.y; e.target = null; }
    whistleT = now; whistleAt = [player.x, player.y]; shake = Math.max(shake, 5);
    return true;
  },
  termite() {
    const list = nearbyTrees(player.x, player.y, EAT_R).filter(t => !eating.has(t.key));
    if (!list.length) { nag('No trees near'); return false; }
    list.forEach((t, i) => eating.set(t.key, { t, t0: now + Math.min(1.3, i * 0.12), end: now + Math.min(EAT_T, 3.7 + i * 0.12) }));
    eatAt = { x: player.x, y: player.y, t0: now };
    return true;
  },
  horn() {
    if (!foesUp().some(e => Math.hypot(e.x - player.x, e.y - player.y) < HORN_R)) { nag('No enemies near'); return false; }
    hornEnd = now + HORN_T; hornAt = [player.x, player.y]; shake = Math.max(shake, 5);
    return true;
  },
  mole() {
    if (inSafeZone(player.x, player.y)) { nag('Already at a dam'); return false; }
    const home = nearestDam(player.x, player.y), from = [player.x, player.y];
    player.x = home.x; player.y = home.y + 20; // (in its water: where fainting puts you at home is outside the ring)
    wasps.length = 0; player.nav = null; pointer = null;
    const near = o => { o.x = player.x + (Math.random() - .5) * 90; o.y = player.y + (Math.random() - .5) * 90; o.nav = null; o.target = null; };
    for (const b of buddies) if (b.job !== 'idle') { near(b); if (b.mount) offGiraffe(b); b.foe = null; b.fighting = false; b.back = false; b.way = b.bWay = null; b.exiting = false; b.moving = false; }
    for (const m of state.females) if (m.st === 'follow') near(m);
    for (const m of monkeys) if (m.st !== 'free') { m.x = player.x + (Math.random() - .5) * 90; m.y = player.y + (Math.random() - .5) * 90; }
    moleAt = { x: player.x + 46, y: player.y + 26, t0: now, from };
    for (let i = 0; i < 24; i++) chip(player.x + (Math.random() - .5) * 90, player.y + (Math.random() - .5) * 60, i % 2 ? '#7a5231' : '#a8763e');
    return true;
  },
};
// A beaver that died with the Ghost lantern on: out of the family (it takes no room, nothing can hurt or see it, it isn't
// saved), it goes for the nearest enemy that is after somebody, straight over everything, with its own blow. A worker,
// healer or demolition beaver has none, so it jabs as a warrior would. Its hits pull no enemy onto it.
function ghostRises(b) {
  if (hunt.item === 'lantern') ghosts.push({ ...b, ghost: true, t0: now, end: now + GHOST_T, foe: null, target: null, mount: null, seated: false, amb: null, carry: 0, logs: 0, meat: 0, gems: 0, hitT: 0, fightT: 0, backT: 0, jab: 0, jabCd: 0.5, moving: false });
}
function updateGhosts(dt) {
  for (let i = ghosts.length - 1; i >= 0; i--) {
    const g = ghosts[i]; if (now >= g.end) { ghosts.splice(i, 1); continue; }
    const bow = g.job === 'archer', ok = f => foeAlive(f) && FOE_UP(f) && fairGame(f) && (bow || !eagles.includes(f) || f.alt < 0.5);
    g.jab = Math.max(0, g.jab - dt * 4); g.jabCd -= dt * hornX(g); g.moving = false;
    if (!g.foe || !ok(g.foe) || Math.hypot(g.foe.x - g.x, g.foe.y - g.y) > GHOST_SEE) g.foe = nearestTarget(foesUp(), g.x, g.y, GHOST_SEE, ok);
    const f = g.foe; if (!f) continue;
    const d = Math.hypot(f.x - g.x, f.y - g.y) || 1, at = bow ? BOW_RANGE * ARCHER_IN : MELEE_STOP + bigOf(f);
    g.a = Math.atan2(f.y - g.y, f.x - g.x);
    if (d > at) { const s = Math.min(d - at, FAST_SP * dt); g.x += (f.x - g.x) / d * s; g.y += (f.y - g.y) / d * s; g.walk += s * 0.08; g.moving = true; }
    if (g.jabCd > 0 || d > (bow ? BOW_RANGE : MELEE + bigOf(f))) continue;
    if (bow) { shootBow(g, f); continue; }
    const stab = g.job === 'stalker'; g.jabCd = stab ? STAB_CD : JAB_CD / ageSpd(g); g.jab = 1;
    bloodSpray(f, g); hitFoe(f, (stab ? stabDmg() : jabDmg()) * ageX(g), g);
  }
}
const ITEM_LASTS = { horn: HORN_T, mole: MOLE_T, duck: DUCK_T, whistle: FEAR_T, frost: FROST_T, termite: EAT_T };
function useItem() {
  const q = itemOf(hunt.item);
  if (!q || !q.cd || !state.ventured || hunt.cd[q.id] > 0 || !ITEM_DO[q.id]()) return false;
  hunt.cd[q.id] = q.cd; refreshItemBtn(); save();
  return true;
}
function burn(f, dmg, by) {
  let B = burning.get(f); if (!B) burning.set(f, B = { list: [], acc: 0, tick: BURN_TICK });
  B.list.push({ rate: dmg * BURN_X / BURN_T, t: BURN_T }); B.by = by;
}
function updateItems(dt) {
  for (const id in hunt.cd) if ((hunt.cd[id] -= dt) <= 0) delete hunt.cd[id];
  refreshItemBtn();
  if (duck && now - duck.t0 > DUCK_T + 1.5) duck = null; // (its splinters lie a moment)
  for (const [f, B] of burning) {
    if (!foeAlive(f)) { burning.delete(f); continue; }
    for (const b of B.list) { B.acc += b.rate * Math.min(dt, b.t); b.t -= dt; }
    B.list = B.list.filter(b => b.t > 0.0001);
    const last = !B.list.length;
    if ((B.tick -= dt) > 0 && !last) continue;
    B.tick = BURN_TICK;
    const n = last ? Math.round(B.acc) : Math.floor(B.acc); B.acc -= n;
    if (last) burning.delete(f);
    if (n > 0) hitFoe(f, n, buddies.includes(B.by) ? B.by : f.target && !f.target.duck ? f.target : player, true);
  }
  for (const [key, E] of eating) {
    if (state.felled.has(key)) { eating.delete(key); continue; }
    if (now < E.end) continue;
    eating.delete(key);
    const crew = buddies.filter(b => b.job === 'worker').sort((p, q) => Math.hypot(p.x - E.t.x, p.y - E.t.y) - Math.hypot(q.x - E.t.x, q.y - E.t.y));
    fell(E.t, 1, false, crew.find(b => capOf(b) > (b.carry || 0)) || crew[0], true);
    for (let i = 0; i < 10; i++) chip(E.t.x + (Math.random() - .5) * 30, E.t.y - Math.random() * 12, i % 2 ? '#f4e3bd' : '#d9b47a');
  }
  updateGuardWasps(dt); updateGhosts(dt);
}
// The queen's four circle you. One darts at a foe that is attacking the family near you, stings it once a second, and
// after GW_STINGS stings is spent: GW_BACK seconds later it is back.
function attacking(f) {
  const t = f.target; if (!t || t.duck) return false;
  if (hunters.includes(f)) return shooting(f);
  if (eagles.includes(f)) return f.st !== 'circle';
  return Math.hypot(t.x - f.x, t.y - f.y) < MELEE + bigOf(f) + 25;
}
function updateGuardWasps(dt) {
  if (hunt.item !== 'wasp') { for (const w of guardWasps) { w.far = true; w.back = Math.max(0, w.back - dt); if (!w.back && !w.n) w.n = GW_STINGS; } return; }
  const prey = guardWasps.some(w => w.n) && !inSafeZone(player.x, player.y) ? foesUp().filter(f => Math.hypot(f.x - player.x, f.y - player.y) < GW_REACH && attacking(f)) : [];
  for (const w of guardWasps) {
    if (!w.n) { if ((w.back -= dt) > 0) continue; w.back = 0; w.n = GW_STINGS; w.far = true; }
    const a = now * 1.9 + w.i * Math.PI / 2, hx = player.x + Math.cos(a) * 64, hy = player.y - 14 + Math.sin(a) * 40;
    if (w.far || Math.hypot(w.x - player.x, w.y - player.y) > 700) { w.x = hx; w.y = hy; w.vx = w.vy = 0; w.f = null; w.far = false; }
    if (!prey.includes(w.f)) w.f = prey.length ? prey.reduce((m, f) => { const n = guardWasps.filter(o => o !== w && o.f === f).length * 60 + Math.hypot(f.x - w.x, f.y - w.y); return !m || n < m[1] ? [f, n] : m; }, null)[0] : null;
    w.ph += dt * 9; w.cd -= dt;
    const f = w.f, up = f ? (f.alt || 0) * 70 : 0, tx = f ? f.x + Math.cos(w.ph + w.i) * 12 : hx, ty = f ? f.y - 12 - up + Math.sin(w.ph) * 8 : hy;
    const dx = tx - w.x, dy = ty - w.y, d = Math.hypot(dx, dy) || 1, sp = Math.min(GW_SPEED, d * 6), k = Math.min(1, dt * 8);
    w.vx += (dx / d * sp - w.vx) * k; w.vy += (dy / d * sp - w.vy) * k;
    w.x += w.vx * dt; w.y += w.vy * dt;
    if (f && d < 28 && w.cd <= 0) {
      w.cd = 1; hitFoe(f, GW_DMG * lvMul(f.k || 0), f.target || player, true); // (in its prey's name, so it pulls nobody)
      if (--w.n <= 0) { w.back = GW_BACK; w.f = null; for (let i = 0; i < 4; i++) chip(w.x, w.y, i % 2 ? '#ffcd46' : '#2a2018'); }
    }
  }
}
// The button: the item's icon; gold while it works, its light draining; grey with the seconds left while it recharges
const $item = $('itemBtn'), $itemN = $('itemN'); let itemWas = '';
$item.onclick = () => useItem();
function refreshItemBtn() {
  const q = itemOf(hunt.item), on = !!(q && q.cd), cd = on ? hunt.cd[q.id] || 0 : 0, left = cd ? cd - (q.cd - ITEM_LASTS[q.id]) : 0;
  const k = on ? q.id + (left > 0 ? 'u' + Math.ceil(left * 10) : cd ? 'c' + Math.ceil(cd) : 'r') : '';
  if (k === itemWas) return;
  if (on && !itemWas.startsWith(q.id)) { itemCanvas($('itemIc'), q.id); $item.title = q.nm + ' [X]'; }
  itemWas = k;
  $item.classList.toggle('hidden', !on); if (!on) return;
  $item.classList.toggle('use', left > 0); $item.classList.toggle('wait', cd > 0 && left <= 0); $item.classList.toggle('ready', !cd);
  $item.setAttribute('aria-disabled', String(cd > 0)); $item.setAttribute('aria-label', q.nm + (cd ? ', ready in ' + Math.ceil(cd) + ' seconds' : ', ready. Tap to use'));
  $item.style.setProperty('--p', left > 0 ? left / ITEM_LASTS[q.id] : cd / q.cd);
  $itemN.textContent = cd && left <= 0 ? Math.ceil(cd) : '';
}

// Their looks, settled on raven-preview.html. itemGround: under the sprites; itemSprites: among them; itemOver: over them.
let flatArt = null; // an item out in the world: flat, no outline
function smallItem(id, x, y, s) { flatArt = flatArt || itemArt(ctx, true); ctx.save(); ctx.translate(x, y); ctx.scale(s, s); flatArt[id](); ctx.restore(); }
function flame(x, y, s, ph) {
  const f = 1 + Math.sin(now * 13 + ph) * 0.16; ctx.save(); ctx.translate(x, y); ctx.scale(s, s * f);
  for (const [k, c] of [[1, '#e8551f'], [0.66, '#ffb02e'], [0.34, '#fff0b0']]) { ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(-9 * k, -1, -7 * k, -9 * k, Math.sin(now * 9 + ph) * 2, -20 * k); ctx.bezierCurveTo(7 * k, -9 * k, 9 * k, -1, 0, 0); ctx.fill(); }
  ctx.restore();
}
function frostField(r) {
  if (r < 4) return;
  const TAU = Math.PI * 2, g = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r); g.addColorStop(0, 'rgba(214,242,255,.35)'); g.addColorStop(0.8, 'rgba(176,226,250,.62)'); g.addColorStop(1, 'rgba(226,247,255,.85)');
  ctx.fillStyle = g; ctx.beginPath(); for (let i = 0; i <= 120; i++) { const a = i / 120 * TAU, q = r * (0.985 + Math.sin(a * 9) * 0.012 + Math.sin(a * 17 + 1) * 0.009); ctx.lineTo(Math.cos(a) * q, Math.sin(a) * q); } ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.beginPath(); // frost ferns growing in from the rim
  for (let i = 0; i < 14; i++) { const a = i / 14 * TAU + 0.2, c = Math.cos(a), s = Math.sin(a), L = r * (0.2 + 0.1 * (i % 3)); ctx.moveTo(c * r * 0.97, s * r * 0.97); ctx.lineTo(c * (r - L), s * (r - L)); for (const m of [0.35, 0.65]) for (const d of [-0.6, 0.6]) { const q = r - L * m; ctx.moveTo(c * q, s * q); ctx.lineTo(c * q - Math.cos(a + d) * 11, s * q - Math.sin(a + d) * 11); } } ctx.stroke();
}
// a hard-driven wake behind a swimmer: a churned white trail, two foaming bow waves and spray
function wake(x, y, a, s, n) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.scale(s, s);
  const L = 92, g = ctx.createLinearGradient(6, 0, -L, 0); g.addColorStop(0, 'rgba(225,252,255,.8)'); g.addColorStop(1, 'rgba(160,235,250,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(8, 0);
  for (const d of [-1, 1]) for (let k = 0; k <= 12; k++) { const q = d < 0 ? k / 12 : 1 - k / 12; ctx.lineTo(8 - q * L, d * (5 + q * 13 + Math.sin(q * 16 + now * 15 + n + d) * 2.6)); } ctx.closePath(); ctx.fill();
  for (const d of [-1, 1]) {
    ctx.fillStyle = 'rgba(255,255,255,.95)'; ctx.beginPath(); ctx.moveTo(24, d * 5);
    for (let k = 1; k <= 10; k++) { const q = k / 10; ctx.lineTo(24 - q * 86, d * (6 + q * 32 + Math.sin(q * 11 + now * 13 + n) * 2)); }
    for (let k = 9; k >= 0; k--) { const q = k / 10; ctx.lineTo(24 - q * 86, d * (6 + q * 32 + Math.sin(q * 11 + now * 13 + n) * 2 - 7.5 * Math.sin(Math.PI * Math.min(1, q * 1.1 + 0.12)))); } ctx.closePath(); ctx.fill();
    for (let k = 0; k < 7; k++) { const q = (now * 2.1 + k / 7 + n * 0.13) % 1; ctx.fillStyle = `rgba(240,253,255,${0.95 * (1 - q)})`; blob(20 - q * 54, d * (9 + q * (20 + k % 3 * 7)) - Math.sin(q * Math.PI) * 9, 3.4 - q * 1.8, 3.4 - q * 1.8); }
  }
  ctx.restore();
}
const frostK = () => Math.max(0, Math.min(1, (FROST_T - frostEnd + now) / 0.45, (frostEnd - now) / 0.4)); // 0 to 1, how far the frost has spread
function itemGround() {
  if (now < hornEnd) { // a warm light under everyone it drives on
    const k = Math.min(1, (hornEnd - now) / 0.5, (HORN_T - hornEnd + now) / 0.3);
    for (const b of buddies) if (hornX(b) > 1 && onScreen(b.x, b.y, 60)) raised(b.x, b.y, () => { const R = 25 + 5 * (b.age || 0) + Math.sin(now * 12 + b.x) * 2, g = ctx.createRadialGradient(b.x, b.y + 3, 0, b.x, b.y + 3, R); g.addColorStop(0, `rgba(255,170,50,${0.7 * k})`); g.addColorStop(1, 'rgba(255,90,20,0)'); ctx.fillStyle = g; blob(b.x, b.y + 3, R, R); });
  }
  if (moleAt && now - moleAt.t0 < 8) { ctx.globalAlpha = Math.min(1, 8 - now + moleAt.t0); raised(...moleAt.from, () => molehill(...moleAt.from)); ctx.globalAlpha = 1; } // the hole you all went down
  if (hunt.item === 'river') [player, ...buddies].forEach((b, i) => { if (b.moving && onScreen(b.x, b.y, 100) && inWaterAt(b.x, b.y)) wake(b.x, b.y, b.a, b === player ? 1.25 * YOU_SZ : KIT_SZ * AGE_SC[b.age || 0] / AGE_SC[0], i); });
  const fk = frostK(); if (fk > 0) { ctx.save(); ctx.translate(player.x, player.y - hillH(player.x, player.y)); frostField(FROST_R * fk * fk * (3 - 2 * fk)); ctx.restore(); }
  if (eatAt) {
    const u = (now - eatAt.t0) / EAT_T; if (u >= 1) eatAt = null;
    else raised(eatAt.x, eatAt.y, () => {
      ctx.fillStyle = `rgba(120,78,40,${0.26 * (1 - Math.max(0, u - 0.85) / 0.15)})`; blob(eatAt.x, eatAt.y, EAT_R, EAT_R * 0.92);
      for (let j = 0; j < 40; j++) { const a = j * 2.39 + now * 0.3, r = EAT_R * Math.sqrt((j + 1) / 40); ctx.fillStyle = j % 2 ? '#f4e3bd' : '#a34a24'; blob(eatAt.x + Math.cos(a) * r, eatAt.y + Math.sin(a) * r * 0.92, 2.2, 1.6, a); }
    });
  }
  if (duck && now - duck.t0 < DUCK_T) raised(duck.x, duck.y, () => { // its countdown
    ctx.strokeStyle = 'rgba(59,36,18,.35)'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(duck.x, duck.y, 40, 0, 7); ctx.stroke();
    ctx.strokeStyle = '#ffd98a'; ctx.beginPath(); ctx.arc(duck.x, duck.y, 40, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - (now - duck.t0) / DUCK_T)); ctx.stroke();
  });
}
// a tree the termites are in: it sinks and thins into sawdust
function drawEaten(t, E) {
  const v = Math.max(0, Math.min(1, (now - E.t0) / (E.end - E.t0)));
  ctx.fillStyle = '#d9b47a'; blob(t.x, t.y + 2, 7 + v * 17, 3 + v * 6);
  ctx.save(); ctx.translate(t.x, t.y); ctx.scale(1 - v * 0.25, 1 - v * 0.85); ctx.translate(-t.x, -t.y); drawTree(t, 1 - Math.max(0, v - 0.6) * 1.8, 9); ctx.restore();
  for (let j = 0; j < 9; j++) { const a = j * 2.4 + now * 2.2 + t.x, r = 7 + (j % 4) * 5, up = (j * 13 + now * 26) % 40 * (1 - v); ctx.fillStyle = j % 2 ? '#f4e3bd' : '#a34a24'; blob(t.x + Math.cos(a) * r, t.y - up + Math.sin(a) * 4, 2.3, 1.7, a); }
}
function molehill(x, y) { ctx.fillStyle = '#7a5231'; blob(x, y + 3, 30, 14); ctx.fillStyle = '#9a6b42'; blob(x, y, 26, 11); ctx.fillStyle = '#24160c'; blob(x, y - 1, 17, 7); }
function itemSprites(sprites) {
  for (const g of ghosts) if (onScreen(g.x, g.y, 80)) sprites.push({ x: g.x, y: g.y, f: () => { // it floats a little, and thins out in its last second
    const up = 7 + Math.sin(now * 4 + g.t0) * 3, k = Math.min(1, (now - g.t0) / 0.4, g.end - now); if (k <= 0) return;
    ctx.globalAlpha = 0.4 * k; ctx.fillStyle = '#1f5a48'; blob(g.x, g.y + 9, 14, 5); ctx.globalAlpha = 1;
    drawShade({ ...g, y: g.y - up }, kitScale(g), 1.25 * k, '#d8f5e6', '#9ff0cf', '#4dffc0');
  } });
  if (moleAt && now - moleAt.t0 < MOLE_T) sprites.push({ x: moleAt.x, y: moleAt.y, f: () => { // he pops up, looks about and is gone
    const u = now - moleAt.t0, h = Math.min(1, u / 0.25, (MOLE_T - u) / 0.3), { x, y } = moleAt; molehill(x, y);
    ctx.save(); ctx.beginPath(); ctx.rect(x - 40, y - 80, 80, 80 + 3); ctx.clip(); ctx.translate(x, y + 26 * (1 - h)); ctx.scale(0.8, 0.8); moleHead(ctx, () => {}, Math.sin(u * 5) * 3); ctx.restore();
  } });
  if (duck) sprites.push({ x: duck.x, y: duck.y + 2, gy: duck.y, f: () => {
    const { x, y } = duck, p = now - duck.t0;
    if (p < DUCK_T) { shadow(x, y + 14, 26, 8, 0.25); ctx.save(); ctx.translate(x, y + 12); ctx.rotate(now - duck.hit < 0.3 ? Math.sin(now * 40) * 0.16 : Math.sin(now * 16) * 0.05); smallItem('duck', 0, -18, 1); ctx.restore(); return; }
    ctx.globalAlpha = Math.max(0, Math.min(1, (DUCK_T + 1.5 - p) / 0.6)); ctx.fillStyle = '#b9803f';
    for (let i = 0; i < 7; i++) { ctx.save(); ctx.translate(x + Math.cos(i * 2.3) * 22, y + 6 + Math.sin(i * 2.3) * 12); ctx.rotate(i); ctx.fillRect(-7, -2, 14, 4); ctx.restore(); }
    ctx.globalAlpha = 1;
  } });
  if (hunt.item === 'river' || hunt.item === 'shadow' || hunt.item === 'basket' || hunt.item === 'lantern' || now < frostEnd) sprites.push({ x: player.x, y: player.y + 0.1, gy: player.y, f: () => { // what you carry
    const c = Math.cos(player.a), s = Math.sin(player.a);
    if (hunt.item === 'river') smallItem('river', player.x - c * 18, player.y - s * 18 + 2, 0.3);
    if (hunt.item === 'basket') smallItem('basket', player.x - c * 18, player.y - s * 18 + 2, 0.36);
    if (hunt.item === 'lantern') {
      const x = player.x + c * 30, y = player.y + s * 30 + 4 + Math.sin(now * 3) * 2, g = ctx.createRadialGradient(x, y, 2, x, y, 34); g.addColorStop(0, 'rgba(150,255,210,.5)'); g.addColorStop(1, 'rgba(90,230,180,0)');
      ctx.fillStyle = g; blob(x, y, 34, 34); smallItem('lantern', x, y, 0.5);
    }
    if (hunt.item === 'shadow') { // a quiet gloom about you: it is always on
      const gx = player.x - c * 14, gy = player.y - s * 14, g = ctx.createRadialGradient(gx, gy, 10, gx, gy, 112); g.addColorStop(0, 'rgba(34,18,66,.24)'); g.addColorStop(0.55, 'rgba(40,22,78,.17)'); g.addColorStop(1, 'rgba(40,22,78,0)');
      ctx.fillStyle = g; blob(gx, gy, 112, 112); smallItem('shadow', player.x + c * 30, player.y + s * 30 + 4 + Math.sin(now * 3) * 2, 0.62);
    }
    if (now < frostEnd) {
      const x = player.x + c * 43, y = player.y + s * 43 - 6, g = ctx.createRadialGradient(x, y, 2, x, y, 24); g.addColorStop(0, 'rgba(230,250,255,.95)'); g.addColorStop(1, 'rgba(180,230,255,0)'); ctx.fillStyle = g; blob(x, y, 24, 24); smallItem('frost', x, y + 1, 0.42);
    }
  } });
  if (hunt.item === 'wasp') for (const w of guardWasps) if (w.n && !w.far) sprites.push({ x: w.x, y: w.y + 30, gy: w.y, f: () => {
    const v = Math.hypot(w.vx, w.vy) || 1; for (let k = 1; k < 6; k++) { ctx.fillStyle = `rgba(255,205,70,${0.45 - k * 0.07})`; blob(w.x - w.vx / v * k * 6, w.y - w.vy / v * k * 6, 3.2 - k * 0.35, 3.2 - k * 0.35); }
    ctx.save(); ctx.translate(w.x, w.y); ctx.scale(1.25, 1.25); drawWasp({ ...w, x: 0, y: 0, born: now }); ctx.restore();
  } });
}
function itemOver() {
  if (now < frostEnd) {
    const k = frostK();
    for (const f of foesUp()) if (frostX(f) < 1) { const y = f.y - 6 - (f.alt || 0) * 70 - hillH(f.x, f.y); ctx.fillStyle = 'rgba(190,232,255,.6)'; blob(f.x, y, 24 + bigOf(f), 11 + bigOf(f) * 0.5, f.a || 0); ctx.fillStyle = '#fff'; for (let j = 0; j < 3; j++) blob(f.x - 10 + j * 10, y - 6 + (j % 2) * 8, 2.6, 2.6); }
    ctx.fillStyle = '#fff'; for (let i = 0; i < 16; i++) { const q = (now * 0.35 + i / 16) % 1, a = i * 2.4, r = FROST_R * 0.82 * ((i * 7 % 10) / 10 + 0.1); ctx.globalAlpha = k * (1 - q); blob(player.x + Math.cos(a) * r, player.y + Math.sin(a) * r - 30 + q * 40 - hillH(player.x, player.y), 2, 2); } ctx.globalAlpha = 1;
  }
  for (const f of burning.keys()) { const y = f.y - 7 - (f.alt || 0) * 70 - hillH(f.x, f.y), s = 1 + bigOf(f) / 30; flame(f.x - 13 * s, y - 2, 0.62 * s, 1); flame(f.x + 1, y + 1, 0.8 * s, 3); flame(f.x + 13 * s, y - 2, 0.55 * s, 5); }
  const hu = now - hornEnd + HORN_T;
  if (hornAt && hu < 1.6) { // the blast rolls out, the horn over it
    const x = hornAt[0], y = hornAt[1] - hillH(...hornAt); ctx.lineWidth = 7;
    for (let i = 0; i < 3; i++) { const q = hu / 1.1 - i * 0.22; if (q > 0 && q < 1) { ctx.strokeStyle = `rgba(255,176,60,${0.8 * (1 - q)})`; ctx.beginPath(); ctx.arc(x, y, 24 + q * 230, 0, 7); ctx.stroke(); } }
    ctx.globalAlpha = Math.min(1, 1.6 - hu); smallItem('horn', x, y - 60 - hu * 14, 0.9 + hu * 0.3); ctx.globalAlpha = 1;
  }
  if (moleAt && now - moleAt.t0 < 0.55) { // out of the dark of the tunnel
    const q = (now - moleAt.t0) / 0.55, R = Math.hypot(VW(), VH()) * 0.75, x = viewX(); ctx.fillStyle = '#1a0f07'; ctx.beginPath(); ctx.rect(x - R * 2, player.y - R * 2, R * 4, R * 4); ctx.arc(player.x, player.y, 12 + q * q * R * 1.5, 0, 7, true); ctx.fill('evenodd');
  }
  const u = now - whistleT;
  if (u < FEAR_T) {
    const x = whistleAt[0], y = whistleAt[1] - hillH(...whistleAt); ctx.lineWidth = 6;
    for (let i = 0; i < 4; i++) { const q = u / 1.1 - i * 0.2; if (q > 0 && q < 1) { ctx.strokeStyle = `rgba(47,154,138,${0.75 * (1 - q)})`; ctx.beginPath(); for (let k = 0; k <= 72; k++) { const a = k / 72 * Math.PI * 2, r = 20 + q * 165 + Math.sin(a * 14) * 4; ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } ctx.stroke(); } }
    if (u < 1.3) { ctx.globalAlpha = Math.min(1, Math.max(0, 1.5 - u * 1.15)); smallItem('whistle', x, y - 58 - u * 22, 0.9 + u * 0.7); ctx.globalAlpha = 1; } // a ghostly skull rises from it
    ctx.strokeStyle = '#2f9a8a'; ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.beginPath();
    for (const f of foesUp()) if (feared(f)) { const fy = f.y - 28 - bigOf(f) - (f.alt || 0) * 70 - hillH(f.x, f.y); for (let k = -1; k <= 1; k++) { ctx.moveTo(f.x + k * 9, fy); ctx.lineTo(f.x + k * 9 + Math.sin(now * 22 + k) * 2, fy - 9); } } ctx.stroke();
  }
}

// ---------- animal friends: the monkeys ----------
// The owner's, 2026-12-25 (branch `monkeys`): help an animal in each biome and it helps the family from then on. The
// monkeys (the Painforest) are the first; the looks were settled on companions-preview.html (untracked): change them
// there first. Three cages in the south, in threats 2, 4 and 6, each in a hunter's camp: beat the hunter and its two
// monkeys join you, for good. What they do (the owner's: they grab the wood from loggers): wait with the workers (monkeyWait),
// take the wood of a logger at least half full, top up from others close by, carry it to the nearest dam's edge straight
// through the treetops, over cliffs and water, and come back. The logger never stops chopping; one that fills up first
// hauls its own as always. Nothing attacks them and they use no beaver room.
// In Defensive and Retreat they take nothing new (loggers aren't chopping) and stay by you; a load on its way still goes home.
// A camp's place works as a raven's does (huntPlan, then huntNear), so no dam or canal can take its ground.
const CAGES = [2, 4, 6].map((th, i) => ({ i, th, cage: true, x: 0, y: 0, cx: 0, cy: 0, openT: -99 }));
const CAGE_N = 2;                  // monkeys to a cage
const CAGE_SEE = 40;               // m: its arrow shows from here, as a raven's does
const MONKEY_SPEED = HAUL_SPEED[0]; // px/s: a hauling kit's
const monkeyLoad = () => kitCap(); // a kit's full load, so it rises with your Haul
const TOP_UP = 260;                // px: how far it goes for a second logger's wood
const PERCH = 120, PERCH_FAR = 170; // px from its place among the workers: where it looks for a tree to wait in, and when it moves on
const MONKEY_UP = 78, SWING = 170, HOPS = 90; // px: how high its hand is in the treetops; one swing; one bound on open ground
const monkeys = [];                // { x, y, st: 'free' | 'wait' | 'fetch' | 'take' | 'home', carry, from, tree, run, a, dir, up, ... }
const cageAt = q => ({ x: q.x + 114, y: q.y + 10, rad: 36 }); // the cage itself, beside the fire
function newMonkey(x, y, st) {
  const m = { x, y, st, t: 0, carry: 0, from: null, tree: null, pick: 0, run: monkeys.length * 65, a: 0, dir: 1, up: 0, ph: monkeys.length * 2.1, moving: false };
  monkeys.push(m); return m;
}
// the hunter is beaten: the front falls open and they climb out
function openCage(q) {
  if (friends.free.has(q.i)) return;
  const c = cageAt(q); q.openT = now; friends.free.add(q.i);
  setPal('monkey');
  for (let i = 0; i < CAGE_N; i++) { const m = newMonkey(c.x - 18 + i * 36, c.y - 11, 'free'); m.i = i; m.q = q; }
}
function monkeyGo(m, tx, ty, sp, dt) { // straight there, over anything
  const dx = tx - m.x, dy = ty - m.y, d = Math.hypot(dx, dy), s = Math.min(d, sp * dt);
  if (d < 0.5) return true;
  m.x += dx / d * s; m.y += dy / d * s; m.run += s; m.a = Math.atan2(dy, dx); m.moving = true;
  if (Math.abs(dx) > 8) m.dir = dx < 0 ? -1 : 1;
  return d - s < 1;
}
const spokenFor = b => monkeys.some(m => m.from === b);
const canGive = b => b.job === 'worker' && !b.hauling && !b.down && b.carry > 0 && !spokenFor(b);
function nearestGiver(m, ok, reach = 1e9) {
  let best = null, bd = reach;
  for (const b of buddies) if (canGive(b) && ok(b)) { const d = Math.hypot(b.x - m.x, b.y - m.y); if (d < bd) { bd = d; best = b; } }
  return best;
}
function updateFriends(dt) {
  if (NOSAVE) return;
  for (const q of CAGES) if (q.x && !friends.free.has(q.i)) {
    const d = Math.hypot(q.x - player.x, q.y - player.y);
    if (d > 2800) continue;
    if (!camps.some(c => c.cage === q)) { // its camp, with the one hunter every camp has
      const c = { key: 'cage' + q.i, cx: q.cx, cy: q.cy, x: q.x, y: q.y, cage: q, hunters: [], k: kindRoll(foeThreat(q.cx, q.cy), hash(q.cx, q.cy, 127)) };
      camps.push(c); const h = newHunter(c, 0); c.hunters.push(h); hunters.push(h);
    }
  }
  updateHoles();
  for (let i = monkeys.length - 1; i >= 0; i--) { // the ones another kind took over from run off
    const m = monkeys[i]; if (!m.bye) continue;
    m.moving = false; m.bye += dt; const a = Math.atan2(m.y - player.y, m.x - player.x); monkeyGo(m, m.x + Math.cos(a) * 200, m.y + Math.sin(a) * 200, MONKEY_SPEED, dt);
    if (m.bye > BYE) monkeys.splice(i, 1);
  }
  const want = friends.pal === 'monkey' ? friends.free.size * CAGE_N : 0;
  for (let n = monkeys.filter(m => !m.bye).length; n < want; n++) { const a = n * 2.4, R = palIn ? Math.hypot(VW(), VH()) / 2 + Math.abs(lead.x) + 60 : 110; newMonkey(player.x + Math.cos(a) * R, player.y + Math.sin(a) * R, 'wait'); } // (a loaded game, or swapped in at a dam)
  if (friends.pal === 'monkey') palIn = false;
  const load = monkeyLoad();
  for (const m of monkeys) {
    if (m.bye) continue;
    m.moving = false; m.t += dt;
    let wood = false; // are there treetops here to swing through?
    if (m.st !== 'free') { const cx = Math.floor(m.x / CELL), cy = Math.floor(m.y / CELL); for (let y = -1; y <= 1 && !wood; y++) for (let x = -1; x <= 1 && !wood; x++) wood = !!treeAt(cx + x, cy + y); }
    m.up += ((wood ? 1 : 0) - m.up) * Math.min(1, 7 * dt);
    if (m.st === 'free') { // out of the cage
      if (m.t > 2.2) { m.st = 'wait'; const c = cageAt(m.q); m.x = m.i ? c.x + 40 : c.x - 10; m.y = c.y + (m.i ? 44 : 6); if (!m.i) meetMonkeys(m); }
      continue;
    }
    if (m.st === 'wait' && (m.pick -= dt) <= 0) {
      m.pick = 0.3;
      if (!herding() && !napDam && (m.from = nearestGiver(m, b => b.carry >= 0.5 * capOf(b)))) { m.st = 'fetch'; m.tree = null; }
    }
    if (m.st === 'fetch') {
      const b = m.from;
      if (!b || !buddies.includes(b) || b.job !== 'worker' || b.hauling || !(b.carry > 0) || herding()) { m.from = null; m.st = m.carry > 0 ? 'home' : 'wait'; }
      else if (monkeyGo(m, b.x, b.y + 1, MONKEY_SPEED, dt) || Math.hypot(b.x - m.x, b.y - m.y) < 10) { m.st = 'take'; m.t = 0; }
    } else if (m.st === 'take') { // hanging over it, a moment
      if (m.t > 0.35) {
        const b = m.from; m.from = null;
        if (b && buddies.includes(b) && b.carry > 0) { const n = Math.min(b.carry, load - m.carry); b.carry -= n; m.carry += n; for (let i = 0; i < 4; i++) chip(b.x, b.y - 14, i % 2 ? '#8b5a2b' : '#e1b77e'); }
        const more = load - m.carry > 0.15 * load && !herding() ? nearestGiver(m, o => o !== b && o.carry >= 0.15 * load, TOP_UP) : null;
        if (more) { m.from = more; m.st = 'fetch'; } else m.st = m.carry > 0 ? 'home' : 'wait'; // (waiting for a fuller load was measured: no better)
      }
    } else if (m.st === 'home') {
      const p = dropSpot(m);
      if (atStore(m.x, m.y) || monkeyGo(m, p.x, p.y, MONKEY_SPEED, dt)) {
        state.wood += m.carry; state.total += m.carry;
        floatText(m.x, m.y - 50, '+' + fmt(Math.max(1, m.carry)) + ' 🪵', '#7fffa0', 15);
        for (let i = 0; i < 6; i++) chip(m.x + (Math.random() - .5) * 20, m.y - 6, i % 2 ? '#8b5a2b' : '#e1b77e');
        m.carry = 0; m.st = 'wait'; m.pick = 0;
      }
    }
    if (m.st === 'wait') monkeyWait(m, dt);
  }
}
// Nothing to carry: with the workers (the owner's). It has a place in their formation in every stance (workFan), after
// the last of them; while you stand still in Natural, or nap, it sits up a tree beside that place if there is one.
function monkeyWait(m, dt) {
  const d = Math.hypot(player.x - m.x, player.y - m.y);
  if (d > 2400) { const a = Math.atan2(m.y - player.y, m.x - player.x); m.x = player.x + Math.cos(a) * 900; m.y = player.y + Math.sin(a) * 900; m.tree = null; } // you fainted, or ran far
  const p = { x: player.x, y: player.y }, i = theFan && theFan.at.get(m);
  if (i !== undefined && theFan && theFan.pts[i]) { p.x = theFan.pts[i].x; p.y = theFan.pts[i].y; }
  outOfDams(p, 22);
  const perch = napDam || (theFan && theFan.idle && !herding());
  if (m.tree && (!perch || state.felled.has(m.tree.key) || Math.hypot(m.tree.x - p.x, m.tree.y - p.y) > PERCH_FAR || !treeAt(m.tree.cx, m.tree.cy))) { m.tree = null; m.look = 0; }
  if (perch && !m.tree && (m.look = (m.look || 0) - dt) <= 0) {
    m.look = 0.5; let bs = 1e9;
    for (const t of nearbyTrees(p.x, p.y, PERCH)) {
      if (hp.has(t.key) || monkeys.some(o => o !== m && o.tree && o.tree.key === t.key)) continue; // (not one being chopped)
      if (t.d < bs) { bs = t.d; m.tree = { key: t.key, x: t.x, y: t.y, cx: Math.floor(t.x / CELL), cy: Math.floor(t.y / CELL), t }; }
    }
  }
  const far = Math.hypot(p.x - m.x, p.y - m.y), sp = Math.max(MONKEY_SPEED, SPEED * 1.2) * (1 + Math.min(1, far / 400)); // (it hurries when you have left it behind)
  if (m.tree) { m.seat = monkeyGo(m, m.tree.x, m.tree.y + 1, sp, dt) || !m.moving; return; }
  m.seat = false;
  if (far > (m.trot ? FOLLOW_STOP : 14)) { m.trot = true; monkeyGo(m, p.x, p.y, sp, dt); } else m.trot = false;
}
// the first pair say what they do; later ones only that they have come
function meetMonkeys(m) {
  if (friends.free.size > 1) { floatText(m.x, m.y - 90, '🐒 +' + CAGE_N + ' monkeys', '#ffd98a', 18); save(); return; }
  showFriend('Two monkeys', 'They carry your loggers\u2019 wood to the dam through the treetops.', palsHelped().length > 1 ? 'One kind travels at a time. Swap at a dam: 🎒' : 'More are caged deeper in the Painforest.', PALS[0].head);
}
function saveFriends() { try { localStorage.setItem('db3_friends', JSON.stringify({ m: [...friends.free], h: [...friends.dug], at: HOLES.map(q => q.x ? [q.cx, q.cy] : friends.at[q.i] || 0), b: [...friends.sett], r: friends.rest.map(s => Math.ceil(s)), c: [...friends.roost], p: friends.pal, pv: 1 })); } catch (e) {} }
function loadFriends() { // (on the script's last lines, before huntSetup)
  if (NOSAVE || !getCookie('db3_save')) return;
  try {
    const d = JSON.parse(localStorage.getItem('db3_friends') || 'null'); if (!d) return;
    for (const i of d.m || []) if (CAGES[i]) friends.free.add(i);
    for (const i of d.h || []) if (HOLES[i]) friends.dug.add(i);
    for (const i of d.b || []) if (SETTS[i]) { friends.sett.add(i); SETTS[i].joined = true; }
    for (const i of d.c || []) if (ROOSTS[i]) { friends.roost.add(i); ROOSTS[i].joined = true; }
    friends.rest = (d.r || []).filter(s => s > 0).slice(0, friends.sett.size * SETT_N);
    friends.at = d.at || [];
    // a save from before the places were spread out (2026-12-30): a hole moves with the rest, unless you have dug close to it
    if (!d.pv) friends.at = friends.at.map((s, i) => s && (friends.dug.has(i) || [...canals].some(c => { const [x, y] = c.split(',').map(Number); return Math.hypot(x - s[0], y - s[1]) < DUG_NEAR; })) ? s : 0);
    friends.pal = d.p || (friends.free.size ? 'monkey' : friends.dug.size ? 'giraffe' : ''); // (a save from when there were only monkeys)
  } catch (e) {}
}
// The art. A capuchin, side on: 'swing' hangs by a hand at (x, y), 'sit' has its seat there. o.log: carrying wood
const MK = { fur: '#4b2f1f', lite: '#6e4830', cream: '#f0dbb0', face: '#e3ab7d' };
const smooth = u => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
function mkLimb(col, w, ...p) { // a rounded stroke through points, bent through the middle one when there are three
  ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = ctx.lineJoin = 'round'; ctx.beginPath(); ctx.moveTo(...p[0]);
  if (p.length === 3) ctx.quadraticCurveTo(...p[1], ...p[2]); else p.slice(1).forEach(q => ctx.lineTo(...q)); ctx.stroke();
}
function monkeyHead(c, x, y, r = 0) {
  const bl = (a, b, d, e) => { c.beginPath(); c.ellipse(a, b, d, e, 0, 0, 7); c.fill(); };
  c.save(); c.translate(x, y); c.rotate(r);
  c.fillStyle = MK.cream; bl(-8.5, 0, 3.6, 4); bl(8.5, 0, 3.6, 4); c.fillStyle = MK.face; bl(-8.7, 0.4, 2, 2.4); bl(8.7, 0.4, 2, 2.4);
  c.fillStyle = MK.cream; bl(0, 0, 9, 8.6); c.fillStyle = MK.fur; c.beginPath(); c.arc(0, -1, 9, Math.PI * 1.02, Math.PI * 1.98); c.quadraticCurveTo(4, -5.5, 0, -3); c.quadraticCurveTo(-4, -5.5, -9, -1); c.fill();
  c.fillStyle = MK.face; bl(0, 3, 5.6, 4.4); c.fillStyle = '#1a1008'; bl(-3, -0.6, 1.5, 1.8); bl(3, -0.6, 1.5, 1.8); bl(-0.9, 2.2, 0.6, 0.6); bl(0.9, 2.2, 0.6, 0.6);
  c.strokeStyle = '#8a4a34'; c.lineWidth = 1.1; c.lineCap = 'round'; c.beginPath(); c.moveTo(-2.2, 4.6); c.quadraticCurveTo(0, 6, 2.2, 4.6); c.stroke(); c.restore();
}
function monkeyLog(x, y, r = 0) { ctx.save(); ctx.translate(x, y); ctx.rotate(r); for (const [a, b] of [[0, 0], [2, -5]]) { ctx.fillStyle = '#8b5a2b'; ctx.beginPath(); ctx.roundRect(-13 + a, -3 + b, 26, 6, 2.5); ctx.fill(); ctx.fillStyle = '#e8c088'; blob(12 + a, b, 2, 2.8); } ctx.restore(); }
function drawMonkey(x, y, pose, o = {}) {
  const s = o.s || 1, t = now * 2 + (o.ph || 0), ang = o.ang || 0;
  if (pose === 'sit' && !o.air) shadow(x, y + 1, 13 * s, 5 * s, 0.22);
  ctx.save(); ctx.translate(x, y); ctx.scale((o.dir || 1) * s, s); if (ang) ctx.rotate(ang);
  if (pose === 'swing') {
    const k = Math.sin(ang) * 5;
    mkLimb(MK.fur, 4, [-3, 34], [-20 - k, 42], [-19 - k, 26]);
    mkLimb(MK.lite, 4.6, [0, 0], [-8, 12], [-5, 31]); ctx.fillStyle = MK.face; blob(0, 0, 3, 3.2); ctx.translate(3, 9);
    mkLimb(MK.fur, 5, [-2, 36], [-9 - k, 42], [-5 - k, 49]); mkLimb(MK.fur, 5, [3, 36], [8 - k, 43], [3 - k, 50]);
    ctx.fillStyle = MK.fur; blob(0, 29, 7.6, 11.5); ctx.fillStyle = MK.cream; blob(1.5, 25, 5, 6);
    if (o.log) monkeyLog(9, 34, 0.25);
    mkLimb(MK.lite, 4.6, [-4, 23], [-8, 32], [o.log ? 5 : -4, o.log ? 34 : 38 + k]);
    monkeyHead(ctx, 3, 13, -ang * 0.6);
  } else {
    mkLimb(MK.fur, 4, [-6, -5], [-24, -2 + Math.sin(t) * 2], [-19, -20 + Math.sin(t) * 3]);
    ctx.fillStyle = MK.fur; blob(0, -11, 9, 12); ctx.fillStyle = MK.cream; blob(1, -15, 6, 6.5);
    mkLimb(MK.fur, 5.4, [-5, -4], [-12, -10], [-9, 0]); mkLimb(MK.fur, 5.4, [5, -4], [12, -10], [9, 0]);
    if (o.log) monkeyLog(2, -9);
    const h = o.hold ? -15 : -6, q = o.hold ? 12 : 8; mkLimb(MK.lite, 4.4, [-7, -17], [-14, -11], [-q, h]); mkLimb(MK.lite, 4.4, [7, -17], [14, -11], [q, h]);
    monkeyHead(ctx, 1, -27 + Math.sin(t) * 0.7, Math.sin(t * 0.6) * 0.1);
  }
  ctx.restore();
}
function drawCage(q) { // lashed poles; the front swings away as it opens
  const { x: gx, y: gy } = cageAt(q), free = friends.free.has(q.i), open = free ? smooth((now - q.openT) / 0.8) : 0, W2 = 46, H2 = 66;
  shadow(gx, gy + 3, 54, 13, 0.28);
  for (let i = 0; i < 5; i++) mkLimb('#6b4423', 5, [gx - W2 + 8 + i * 19, gy - 16], [gx - W2 + 8 + i * 19, gy - H2 - 8]);
  ctx.fillStyle = '#5e3a1a'; ctx.beginPath(); ctx.roundRect(gx - W2 - 5, gy - 14, W2 * 2 + 10, 16, 4); ctx.fill(); ctx.fillStyle = '#7a4b25'; ctx.beginPath(); ctx.roundRect(gx - W2 - 5, gy - 18, W2 * 2 + 10, 10, 4); ctx.fill();
  if (!free) for (const i of [0, 1]) drawMonkey(gx - 18.4 + i * 36.8, gy - 11, 'sit', { hold: 1, ph: i * 3, s: 0.95 });
  ctx.save(); ctx.translate(gx - W2, gy); ctx.scale(1 - open * 1.45, 1); ctx.translate(-gx + W2, -gy);
  for (let i = 0; i < 6; i++) mkLimb('#a8763e', 5.5, [gx - W2 + i * 18.4, gy - 6], [gx - W2 + i * 18.4, gy - H2]); mkLimb('#8a5a2e', 5, [gx - W2, gy - 30], [gx + W2, gy - 30]); ctx.restore();
  ctx.fillStyle = '#8a5a2e'; ctx.beginPath(); ctx.roundRect(gx - W2 - 7, gy - H2 - 9, W2 * 2 + 14, 11, 4); ctx.fill(); for (const x of [gx - W2, gx + W2]) mkLimb('#d9b36a', 3, [x, gy - H2 - 9], [x, gy - H2 + 2]);
  ctx.lineCap = 'butt';
}
// how high its seat is in a tree's crown
const seatOf = t => { const L = treeLook(t); return L.r * 0.9 * (L.th || 1) + L.r * (L.shape === 'pine' ? 0.7 : 0.8); };
const inTops = m => m.st !== 'free' && !(m.st === 'wait' && (m.seat || !m.moving)) && m.up > 0.5;
function drawMonkeyOf(m) {
  if (m.bye && !m.fading) { m.fading = true; ctx.save(); ctx.globalAlpha = byeA(m); drawMonkeyOf(m); ctx.restore(); m.fading = false; return; }
  const log = m.carry > 0;
  if (m.st === 'free') { // from the cage: one up onto its roof, one down to the ground
    const c = cageAt(m.q), u = smooth((m.t - 0.8) / 1.1), hop = Math.sin(u * Math.PI) * 34, x = m.i ? c.x + 21 + 19 * u : c.x - 21 + 11 * u, y = m.i ? c.y - 11 + 55 * u : c.y - 11 - 64 * u;
    return drawMonkey(x, y - hop, 'sit', { s: 0.95, ph: m.ph, air: hop > 1 });
  }
  if (inTops(m)) { // hand over hand: it hangs and swings half of each stretch, and flies the other half
    const u = m.run / SWING % 1, hang = u < 0.5, off = m.moving ? ((hang ? 0 : (u - 0.5) * 2) - u) * SWING : 0, ang = !m.moving ? Math.sin(now * 9) * 0.12 : hang ? 0.9 - 1.8 * smooth(u * 2) : -0.9 + 1.8 * (u - 0.5) * 2;
    return drawMonkey(m.x + Math.cos(m.a) * off, m.y + Math.sin(m.a) * off - MONKEY_UP * m.up - (hang ? 0 : Math.sin((u - 0.5) * 2 * Math.PI) * 14), 'swing', { ang, log, dir: m.dir });
  }
  if (m.st === 'wait' && m.tree && m.seat) return drawMonkey(m.x, m.y - seatOf(m.tree.t), 'sit', { ph: m.ph, dir: m.dir, air: true });
  const u = m.moving ? m.run / HOPS % 1 : 0, h = Math.sin(u * Math.PI) * 24; // bounding over open ground
  if (h > 1) shadow(m.x, m.y + 1, 12, 5, 0.2);
  drawMonkey(m.x, m.y - h, 'sit', { ph: m.ph, dir: m.dir, log, air: h > 1, ang: m.moving ? 0.25 - 0.5 * (1 - u) : 0 });
}
function friendSprites(sprites) {
  for (const q of CAGES) if (q.x && onScreen(q.x, q.y, 260)) sprites.push({ y: cageAt(q).y, f: () => drawCage(q) });
  for (const m of monkeys) if (!inTops(m) && m.st !== 'free' && onScreen(m.x, m.y)) sprites.push({ x: m.x, y: m.y + 0.5, gy: m.y, f: () => onHill(m, 110, () => drawMonkeyOf(m)) });
}
const friendsOver = () => { for (const m of monkeys) if ((inTops(m) || m.st === 'free') && onScreen(m.x, m.y)) raised(m.x, m.y, () => drawMonkeyOf(m)); };
function cageMark(c, x, y, s, q) { // in the god's-eye view, by its animal (the map's marks are general: mapMark)
  c.save(); c.translate(x, y); c.scale(s, s); c.beginPath(); c.arc(0, 0, 14, 0, 7); c.fillStyle = q.hole ? '#7cc4e0' : q.sett ? '#c98a4a' : q.roost ? '#a9c6e8' : '#7fbf6a'; c.fill(); c.strokeStyle = '#3b2412'; c.lineWidth = 2.6; c.stroke(); if (q.hole) { c.scale(0.72, 0.72); giraffeHead(c, -4, 5); } else if (q.sett) { c.scale(0.95, 0.95); badgerHead(c, 0, 0.5); } else if (q.roost) { c.scale(0.95, 0.95); chickHead(c, 0, 0.5); } else { c.scale(0.95, 0.95); monkeyHead(c, 0, 0.5); } c.restore();
}
function drawCageArrow() {
  if (!state.ventured) return;
  let r = null, best = CAGE_SEE / M_PER_CELL * CELL;
  for (const q of RESCUES) if (q.x && !helped(q)) { const d = Math.hypot(q.x - player.x, q.y - player.y); if (d < best) { best = d; r = q; } }
  if (!r || (Math.abs(r.x - viewX()) < VW() / 2 && Math.abs(r.y - player.y) < VH() / 2)) return;
  const a = Math.atan2(r.y - player.y, r.x - viewX()), R = Math.min(W / 2 - 40, H / 2 - 40), p = 1 + Math.sin(now * 3) * 0.06;
  ctx.save(); ctx.translate(W / 2 + Math.cos(a) * R, H / 2 + Math.sin(a) * R);
  ctx.save(); ctx.rotate(a); ctx.scale(p, p); ctx.fillStyle = '#5a3320'; ctx.strokeStyle = '#fff3dc'; ctx.lineWidth = 3.5; ctx.beginPath(); ctx.moveTo(18, 0); ctx.lineTo(-10, -12); ctx.lineTo(-5, 0); ctx.lineTo(-10, 12); ctx.closePath(); ctx.stroke(); ctx.fill(); ctx.restore();
  if (r.hole) giraffeHead(ctx, -20, 36); else if (r.sett) badgerHead(ctx, -14, 32); else if (r.roost) chickHead(ctx, -14, 32); else monkeyHead(ctx, -14, 32); ctx.font = '800 13px Rubik, sans-serif'; ctx.textAlign = 'left'; ctx.lineWidth = 3.5; ctx.strokeStyle = '#3b2412'; outText(Math.round(best / CELL * M_PER_CELL) + 'm', 2, 37, '#fff3dc');
  ctx.restore();
}

// ---------- animal friends: the giraffes ----------
// Tuskland's friends (the owner's, 2026-12-25, branch `giraffes`). Three waterholes in the east have dried up, in threats
// 2, 4 and 6: dig a canal to one, from the river or any water, and its giraffe joins you for good. No enemy guards it.
// Each carries three of your archers in a basket: they shoot RIDE_DMG harder from up there, no farther (the owner's: no
// range), ground animals hit them as they hit anyone (the owner's) but every hit does half (RIDE_HURT). The giraffe
// itself is nobody's target and has no health. When a rider dies the nearest archer climbs up.
// A rider's x, y is on the ground under its seat, so whatever picks, hits or spaces beavers works on it unchanged; only
// its drawing is up in the basket (drawKit is skipped for it). b.mount: its giraffe; b.seat: 0 to 2; b.seated: it is up.
// A hole's place works as a raven's does, but it is SAVED (friends.at): you have to dig right up to it, and the search
// for clear ground would move a hole that has a canal beside it.
const HOLES = [2, 4, 6].map((th, i) => ({ i, th, hole: true, x: 0, y: 0, cx: 0, cy: 0, openT: -99, from: null, joined: false }));
const RIDE_DMG = 1.2, RIDE_HURT = 0.5; // the owner's
const RIDER = [-25, 0, 25];        // px along its back
const SADDLE = 97;                 // px: how high the riders sit
const HOLE_RX = 128, HOLE_RY = 80, FILL_T = 1.6, SIP_T = 5.2; // the bed; secs for the water to run in; until it has drunk and joins you
const DUG_NEAR = 14;                // cells: a canal of yours this near a hole kept it in place when the places were spread
const HOLE_RIVER = [13, 27];       // cells from a hole to the river: 40 to 80 m of digging
const holeCells = q => { const out = []; for (let y = -1; y <= 1; y++) for (let x = -2; x <= 2; x++) if (Math.abs(x) < 2 || !y) out.push([q.cx + x, q.cy + y]); return out; };
const SETTS = [2, 4, 6].map((th, i) => ({ i, th, sett: true, x: 0, y: 0, cx: 0, cy: 0, openT: -99, left: 0, joined: false, mad: false })); // the badgers' (see below)
const ROOSTS = [2, 4, 6].map((th, i) => ({ i, th, roost: true, rad: 16, x: 0, y: 0, cx: 0, cy: 0, openT: -99, left: 0, joined: false })); // the chickadees'
const RESCUES = [...CAGES, ...HOLES, ...SETTS, ...ROOSTS];
const helped = q => (q.hole ? friends.dug : q.sett ? friends.sett : q.roost ? friends.roost : friends.free).has(q.i);
const giraffes = [];               // { x, y, a, dir, moving, walk, nav, closing, bye }
const giraffeN = () => HOLES.filter(q => friends.dug.has(q.i) && q.joined).length;
function holeGround(cx, cy) { // near the river, with a straight, cliff-free way to it three cells wide
  const d = riverD(cx, cy); if (d < HOLE_RIVER[0] || d > HOLE_RIVER[1]) return false;
  const n = riverNear(cx + 0.5, cy + 0.5); if (!n) return false;
  for (let s = 0; s <= n[0]; s++) { const x = Math.floor(cx + 0.5 + (n[1] - cx - 0.5) * s / n[0]), y = Math.floor(cy + 0.5 + (n[2] - cy - 0.5) * s / n[0]); for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) if (rawCliff(x + u, y + v) >= 0) return false; }
  return true;
}
function placeHole(q) { // the saved place, while it is still good ground
  const s = friends.at[q.i], dug = friends.dug.has(q.i);
  const [cx, cy] = s && (dug || huntGround(s[0], s[1], q.th, 'E', 3)) ? s : huntNear(...siteOf(q), q.th, 'E', 3);
  Object.assign(q, { cx, cy, x: (cx + 0.5) * CELL, y: (cy + 0.5) * CELL });
  if (dug) { q.joined = true; for (const [x, y] of holeCells(q)) canals.add(x + ',' + y); }
}
// which kinds you have helped, and the one that travels with you (one at a time, swapped at a dam)
const PALS = [
  { id: 'monkey', n: () => friends.free.size * CAGE_N, nm: n => n + ' monkeys', tx: 'They carry your loggers\u2019 wood to the dam.', head: c => monkeyHead(c, 0, 0.5) },
  { id: 'giraffe', n: giraffeN, nm: n => n === 1 ? '1 giraffe' : n + ' giraffes', tx: 'Three archers ride each: 20% more damage dealt, half the damage taken.', head: c => { c.scale(0.86, 0.86); giraffeHead(c, -6, 5); } },
  { id: 'badger', n: () => badgerN(), nm: n => n + ' badgers' + (friends.rest.length ? ` (${friends.rest.length} resting)` : ''), tx: 'They hit softly but take a lot, and draw the enemies off your warriors. A beaten one rests for 3 minutes.', head: c => badgerHead(c, 0, 0.5) },
  { id: 'chick', n: () => chickN(), nm: n => n + ' chickadees', tx: 'Each four pester a hawk or eagle: it dives 1 second less often and takes damage. They eat wasps too.', head: c => chickHead(c, 0, 0.5) },
];
const palsHelped = () => PALS.filter(p => p.n() > 0);
let palIn = false; // the ones arriving come from off screen
function setPal(id) {
  if (friends.pal === id) return;
  friends.pal = id; palIn = true;
  for (const m of monkeys) if (id !== 'monkey' && !m.bye) { if (m.carry > 0) { state.wood += m.carry; state.total += m.carry; m.carry = 0; } m.from = null; m.tree = null; m.bye = 0.01; m.st = 'wait'; m.seat = false; } // (what it carries is brought home)
  for (const g of giraffes) if (id !== 'giraffe' && !g.bye) g.bye = 0.01;
  if (id !== 'badger') for (const b of buddies.filter(b => b.job === 'badger')) badgerOff(b, false);
  for (const c of chicks) if (id !== 'chick' && !c.bye) c.bye = 0.01;
  save();
}
const BYE = 1.8; // secs it takes to walk off
const byeA = m => m.bye ? Math.max(0, 1 - m.bye / BYE) : 1;
function newcomer(i) { // where one turns up: beside you in a loaded game, else just off screen
  const a = heading() + Math.PI + (i % 2 ? 1 : -1) * (0.4 + i * 0.3), r = palIn ? Math.hypot(VW(), VH()) / 2 + Math.abs(lead.x) + 90 : 150;
  return openSpot(player.x + Math.cos(a) * r, player.y + Math.sin(a) * r);
}
function newGiraffe(x, y) { const g = { x, y, a: 0, dir: 1, moving: false, walk: 0, nav: null, closing: false, bye: 0, ph: giraffes.length * 1.7, isGiraffe: true }; giraffes.push(g); return g; }

// the waterholes: has the water reached one?
function updateHoles() {
  for (const q of HOLES) {
    if (!q.x || q.joined) continue;
    if (friends.dug.has(q.i)) {
      const t = now - q.openT;
      if (t > FILL_T && !q.full) { q.full = true; for (const [x, y] of holeCells(q)) canals.add(x + ',' + y); save(); }
      if (t > SIP_T) { q.joined = true; setPal('giraffe'); palIn = false; const g = newGiraffe(q.x + 136, q.y + 8); g.dir = -1; meetGiraffe(g); }
      continue;
    }
    if (Math.hypot(q.x - player.x, q.y - player.y) > 2000) continue;
    const C = holeCells(q), own = new Set(C.map(c => c + ''));
    for (const [x, y] of C) for (const [u, v] of NEAR4) if (!own.has((x + u) + ',' + (y + v)) && isWater(x + u, y + v) && !q.from) q.from = [(x + u + 0.5) * CELL, (y + v + 0.5) * CELL];
    if (q.from) { q.openT = now; q.full = false; friends.dug.add(q.i); if (digging) setDigging(false); setBuild(false); save(); }
  }
}
function meetGiraffe(g) {
  if (friends.dug.size > 1) { floatText(g.x, g.y - 190, '🦒 +1 giraffe', '#ffd98a', 18); save(); return; }
  showFriend('A giraffe', PALS[1].tx, palsHelped().length > 1 ? 'One kind travels at a time. Swap at a dam: 🎒' : 'More are thirsty deeper in Tuskland.', PALS[1].head);
}
function showFriend(nm, tx, sub, head) {
  $('foundT').textContent = 'New friends!'; $('foundNm').textContent = nm; $('foundTx').textContent = tx; $('foundSub').textContent = sub;
  palIcon($('foundIc'), head); foundEl.classList.remove('hidden'); refreshBag(); save();
}
function palIcon(cv, head) {
  const S = +cv.dataset.s || 64, dpr = Math.min(3, window.devicePixelRatio || 1); cv.width = cv.height = Math.round(S * dpr); cv.style.width = cv.style.height = S + 'px';
  const c = cv.getContext('2d'); c.setTransform(cv.width / 30, 0, 0, cv.height / 30, cv.width / 2, cv.height / 2); head(c);
}

// WHERE THEY WALK (the owner's: on the sides of the archers' formation, wide enough to fit): level with the archers on
// foot, or with where the archers' first rank would be when all of them ride; one to each side, the third in file
// behind one of them. Each takes the nearest place there where it is drawn over nobody's place in the formation
// (it is tall, so it needs more room on the south side). Kept as [back, side] from you, along the heading, so it
// turns with the family; not worked out afresh while fighters are away fighting.
let herdPlanT = 0;
function planHerd(herd) {
  const ha = heading(), c = Math.cos(ha), s = Math.sin(ha), spots = [[player.x, player.y]], out = [];
  let back = 0, n = 0;
  for (const b of buddies) if (b.following && !b.down && !b.mount && (b.job === 'archer' || b.job === 'warrior' || b.job === 'demo' || b.job === 'healer' || b.job === 'stalker' || isMerc(b))) {
    const [x, y] = escortSpot(b); spots.push([x, y]);
    if (b.job === 'archer') { back -= (x - player.x) * c + (y - player.y) * s; n++; }
  }
  if (theFan) for (const p of theFan.pts) spots.push([p.x, p.y]);
  back = n ? back / n : state.stance === 'defensive' ? 0 : herdBack ? herdBack + ESCORT_GAP : ESCORT_BACK;
  herd.forEach((g, i) => {
    let best = null, bs = 1e9;
    for (const sg of i < 2 ? [i ? -1 : 1] : [1, -1]) for (let d = 0; d <= (i < 2 ? 45 : 165); d += 15) for (let w = i < 2 ? 30 : Math.max(30, Math.abs(herd[sg > 0 ? 0 : 1].goal[1]) - 30); w <= 400; w += 10) {
      const cost = w + d * (i < 2 ? 1.5 : 0.6) - (g.off && Math.sign(g.off[1]) === sg ? 25 : 0);
      if (cost >= bs) break;
      const x = player.x - c * (back + d) - s * w * sg, y = player.y - s * (back + d) + c * w * sg;
      if (spots.some(([px, py]) => Math.abs(px - x) < 58 && py > y - 108 && py < y + 22) || out.some(([px, py]) => Math.abs(px - x) < 108 && Math.abs(py - y) < 56)) continue;
      bs = cost; best = [back + d, w * sg, x, y];
    }
    if (!best) best = [back + 120, i ? -160 : 160, 1e9, 1e9];
    out.push([best[2], best[3]]); g.goal = [best[0], best[1]]; if (!g.off) g.off = g.goal.slice();
  });
}
// THE HERD, once a frame, after assignFighters and before the family moves: who rides, and where each giraffe goes.
function offGiraffe(b) { b.mount = null; b.seated = false; b.nav = null; }
function updateGiraffes(dt) {
  if (NOSAVE) return;
  for (let i = giraffes.length - 1; i >= 0; i--) if (giraffes[i].bye > BYE) giraffes.splice(i, 1);
  const want = friends.pal === 'giraffe' ? giraffeN() : 0;
  for (let n = giraffes.filter(g => !g.bye).length; n < want; n++) newGiraffe(...newcomer(n));
  if (giraffes.length) palIn = palIn && friends.pal !== 'giraffe';
  for (const b of buddies) if (b.mount && (b.job !== 'archer' || b.down || napDam || b.mount.bye || !giraffes.includes(b.mount))) offGiraffe(b);
  if (!giraffes.length) return;
  const herd = giraffes.filter(g => !g.bye);
  if (!napDam) for (const g of herd) for (let s = 0; s < 3; s++) {
    if (buddies.some(b => b.mount === g && b.seat === s)) continue;
    const b = nearestTarget(buddies, g.x, g.y, 900, o => o.job === 'archer' && !o.mount && !o.down);
    if (!b) break;
    b.mount = g; b.seat = s; b.seated = false;
  }
  if (!napDam && ((herdPlanT -= dt) <= 0 || herd.some(g => !g.goal))) { herdPlanT = 0.2; if (herd.some(g => !g.goal) || !buddies.some(b => isFighter(b) && !b.mount && b.fighting)) planHerd(herd); }
  herd.forEach((g, i) => {
    if (Math.hypot(g.x - player.x, g.y - player.y) > 800) { [g.x, g.y] = newcomer(i); g.nav = null; } // left far behind
    let foe = null, bd = 1e9;
    for (const b of buddies) if (b.mount === g && b.seated && b.foe && b.foeKind !== 'wasp' && foeAlive(b.foe)) { const d = Math.hypot(b.foe.x - g.x, b.foe.y - g.y); if (d < bd) { bd = d; foe = b.foe; } }
    if (foe) { // it steps up as an archer does, until its riders have the nearest of their enemies in range, and stands
      const los = clearLine(g.x, g.y, foe.x, foe.y, 4);
      if (bd > BOW_RANGE - 16 || !los) g.closing = true; else if (bd < BOW_RANGE * 0.84) g.closing = false;
      if (g.closing) kitWalk(g, foe.x, foe.y, FIGHTER_SPEED, dt, 40); else g.moving = false;
      if (!g.moving && Math.abs(foe.x - g.x) > 30) g.dir = foe.x < g.x ? -1 : 1;
    } else {
      g.closing = false;
      let x, y;
      if (napDam) { // the family naps: it waits at the water's edge
        const a = Math.atan2(g.y - napDam.y, g.x - napDam.x), p = { x: napDam.x + Math.cos(a) * (napDam.r + 74), y: napDam.y + Math.sin(a) * (napDam.r + 74) };
        outOfDams(p, 70); [x, y] = openSpot(p.x, p.y);
        if (!g.moving) g.dir = napDam.x < g.x ? -1 : 1;
      } else { // at the archers' side
        const ha = heading(), e = Math.min(1, 4 * dt); g.off[0] += (g.goal[0] - g.off[0]) * e; g.off[1] += (g.goal[1] - g.off[1]) * e;
        [x, y] = placeAt(player.x - Math.cos(ha) * g.off[0] - Math.sin(ha) * g.off[1], player.y - Math.sin(ha) * g.off[0] + Math.cos(ha) * g.off[1]);
      }
      const lag = Math.hypot(x - g.x, y - g.y);
      if (g.moving || lag > 12) followTo(g, x, y, SPEED * (1 + Math.min(1, lag / 160)), dt); // (it lets you potter about before it moves)
      else if (!napDam && Math.abs(Math.cos(heading())) > 0.25) g.dir = Math.cos(heading()) < 0 ? -1 : 1; // at rest it looks your way
    }
    outOfDams(g, 60);
    if (g.moving && Math.abs(Math.cos(g.a)) > 0.25) g.dir = Math.cos(g.a) < 0 ? -1 : 1;
    // two never stand inside each other
    for (const o of herd) if (o !== g) { const dx = g.x - o.x, dy = g.y - o.y, d = Math.hypot(dx, dy) || 1; if (d < 50) { g.x += (dx || 1) / d * 60 * dt; g.y += dy / d * 60 * dt; cliffPush(g, BODY); } }
  });
  for (const g of giraffes) if (g.bye) { g.bye += dt; const a = Math.atan2(g.y - player.y, g.x - player.x); kitWalk(g, g.x + Math.cos(a) * 200, g.y + Math.sin(a) * 200, MED_SP, dt); g.dir = Math.cos(a) < 0 ? -1 : 1; }
}
// An archer with a giraffe: it walks to it and climbs up, then shoots from there. It never gives ground: it can't get off.
function riderAI(b, dt) {
  const g = b.mount;
  b.following = false; b.closing = false; b.backT = 0;
  if (!b.seated) {
    b.fighting = false;
    if (Math.hypot(b.x - g.x, b.y - g.y) > 30) { kitWalk(b, g.x, g.y, SPEED * 1.6, dt, 4); if (Math.hypot(b.x - player.x, b.y - player.y) > 800) rejoin(b); return; }
    b.seated = true;
  }
  b.x = g.x - g.dir * 5 + RIDER[b.seat]; b.y = g.y; b.moving = false;
  if (b.foe && !foeAlive(b.foe)) b.foe = null;
  const foe = b.foe;
  b.fighting = !!foe && b.foeKind !== 'wasp';
  const aim = foe ? Math.atan2(foe.y - b.y, foe.x - b.x) : g.dir > 0 ? 0.95 : Math.PI - 0.95;
  b.a += angTo(b.a, aim) * Math.min(1, 12 * dt);
  if (foe && b.jabCd <= 0 && Math.hypot(foe.x - b.x, foe.y - b.y) < BOW_RANGE + 12 && clearLine(b.x, b.y, foe.x, foe.y, 4)) shootBow(b, foe, SADDLE);
}

// The art (settled on companions-preview.html: change it there first). Standing up like the trees, seen from the side,
// (x, y) between its feet. o.drink 0..1 lowers the neck; o.riders: the archers in the basket; o.walk: its stride
const GF = { coat: '#f4dca6', far: '#d9b678', patch: '#a9582a', mane: '#7c3f1e', hoof: '#4a3020', muzzle: '#fbeccb' };
const lerp = (a, b, t) => a + (b - a) * t;
function gPatch(x, y, r) { ctx.fillStyle = GF.patch; ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + x, q = r * (0.82 + 0.25 * hash(i, Math.round(x + y * 3), 7)); ctx.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } ctx.closePath(); ctx.fill(); }
function giraffeHead(c, x, y, r = 0.1) {
  const bl = (a, b, d, e, f = 0) => { c.beginPath(); c.ellipse(a, b, d, e, f, 0, 7); c.fill(); }, ln = (col, w, a, b, d, e) => { c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'round'; c.beginPath(); c.moveTo(a, b); c.lineTo(d, e); c.stroke(); };
  c.save(); c.translate(x, y); c.rotate(r);
  ln(GF.coat, 3, -1, -5, -4, -15); ln(GF.coat, 3, 4, -5, 2, -16); c.fillStyle = GF.mane; bl(-4, -16, 2.6, 2.6); bl(2, -17, 2.6, 2.6);
  c.fillStyle = GF.far; bl(-8, -5, 7, 3, 0.35);
  c.fillStyle = GF.coat; bl(3, 0, 11, 7.5); c.fillStyle = GF.muzzle; bl(14, 3, 8, 5, 0.15);
  c.fillStyle = '#3b2412'; bl(18.5, 1.6, 1.1, 1.1); ln('#8a5a3a', 1.2, 13, 6, 19, 5.4);
  c.fillStyle = '#1a1008'; bl(4, -2, 2, 2.4); c.fillStyle = '#fff'; bl(4.6, -2.8, 0.7, 0.7);
  c.restore();
}
function drawGiraffe(x, y, dir = 1, o = {}) {
  const w = o.walk || 0, dr = o.drink || 0, t = now + (o.ph || 0), breathe = Math.sin(t * 1.6) * 0.8;
  shadow(x, y + 2, 50, 12, 0.24);
  ctx.save(); ctx.translate(x, y); ctx.scale(dir, 1);
  const leg = (lx, ph, far) => {
    const s = o.moving ? Math.sin(w + ph) * 9 : 0, up = o.moving ? Math.max(0, Math.cos(w + ph)) * 5 : 0, fx = lx + s + (lx > 0 ? dr * (far ? 12 : -8) : 0), c = far ? GF.far : GF.coat;
    mkLimb(c, 9, [lx, -58], [lx + s * 0.3, -32]); mkLimb(c, 6.5, [lx + s * 0.3, -32], [fx, -4 - up]);
    ctx.fillStyle = GF.hoof; ctx.beginPath(); ctx.roundRect(fx - 4.5, -6 - up, 10, 6, 2); ctx.fill();
  };
  leg(-23, 0, true); leg(27, Math.PI, true);
  mkLimb(GF.coat, 3.5, [-36, -72], [-48, -62], [-45, -42 + Math.sin(t * 2) * 2]); ctx.fillStyle = GF.mane; blob(-45, -38 + Math.sin(t * 2) * 2, 3.5, 6);
  // neck and head: one arm swung from the shoulder
  const ang = lerp(-1.2, 0.98, dr) + Math.sin(t * 1.1) * 0.02, L = 74, sx = 30, sy = -74, ex = sx + Math.cos(ang) * L, ey = sy + Math.sin(ang) * L;
  ctx.save(); ctx.translate(sx, sy); ctx.rotate(ang);
  ctx.fillStyle = GF.mane; ctx.beginPath(); ctx.moveTo(0, -15); ctx.lineTo(L, -9); ctx.lineTo(L, 0); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
  const neck = () => { ctx.beginPath(); ctx.moveTo(-8, -13); ctx.lineTo(L, -6); ctx.lineTo(L, 6); ctx.lineTo(-10, 18); ctx.closePath(); };
  ctx.fillStyle = GF.coat; neck(); ctx.fill(); ctx.save(); neck(); ctx.clip();
  for (const [px, py, r] of [[4, -6, 7], [17, 4, 7], [28, -5, 6], [40, 4, 6], [51, -4, 5], [61, 3, 4.5], [5, 10, 6]]) gPatch(px, py, r);
  ctx.restore(); ctx.restore();
  const body = () => { ctx.beginPath(); ctx.ellipse(0, -66 + breathe * 0.4, 41, 18, -0.13, 0, 7); };
  ctx.fillStyle = GF.coat; body(); ctx.fill(); ctx.save(); body(); ctx.clip();
  for (const [px, py, r] of [[-30, -68, 8], [-15, -75, 8], [-16, -58, 7], [0, -66, 8.5], [14, -78, 7.5], [15, -57, 8], [30, -70, 8.5], [-29, -53, 6]]) gPatch(px, py, r);
  ctx.restore();
  leg(-29, Math.PI, false); leg(21, 0, false);
  giraffeHead(ctx, ex, ey, lerp(0.18, 1.05, dr));
  ctx.restore();
  if (o.riders) drawBasket(x - dir * 5, y - 84, o.riders);
  ctx.lineCap = 'butt';
}
function drawBasket(x, y, riders) { // woven, strapped on its back, the archers looking over the side
  ctx.fillStyle = '#5e3a1a'; ctx.beginPath(); ctx.roundRect(x - 43, y - 15, 86, 22, 8); ctx.fill();
  for (const b of riders) drawBeaver({ ...b, x: x + RIDER[b.seat], y: y - 13 + (b.seat % 2) * 2, moving: false }, kitScale(b), AGE_FUR.archer[b.age || 0]);
  ctx.fillStyle = '#a8763e'; ctx.beginPath(); ctx.roundRect(x - 45, y - 3, 90, 17, 6); ctx.fill();
  for (let i = 0; i < 9; i++) mkLimb(i % 2 ? '#c4935a' : '#8a5a2e', 2.4, [x - 38 + i * 9.5, y], [x - 38 + i * 9.5, y + 11]);
  mkLimb('#d9b36a', 3, [x - 43, y - 2], [x + 43, y - 2]);
  mkLimb('#7a3f22', 4, [x - 24, y + 14], [x - 22, y + 33]); mkLimb('#7a3f22', 4, [x + 24, y + 14], [x + 22, y + 31]);
  for (const b of riders) if (b.hp < maxHpOf(b)) hpBar(x + RIDER[b.seat] - 11, y - 40, 22, 4, 22 * b.hp / maxHpOf(b), '#ff6b8a');
}
function drawGiraffeOf(g) {
  const riders = buddies.filter(b => b.mount === g && b.seated).sort((p, q) => p.seat - q.seat);
  const drink = napDam && !g.moving && !g.bye ? Math.max(0, Math.sin(now * 0.5 + g.ph)) ** 2 * 0.9 : 0; // sips while the family naps
  ctx.save(); ctx.globalAlpha = byeA(g);
  drawGiraffe(g.x, g.y, g.dir, { riders, moving: g.moving, walk: g.walk * 0.55, drink, ph: g.ph });
  ctx.restore();
}
// a waterhole's bed: cracked mud, and the water running in from where the canal met it (then it is canal: canalArt draws it)
function drawHoles() {
  for (const q of HOLES) {
    if (!q.x || !onScreen(q.x, q.y, 220)) continue;
    const { x, y } = q, dug = friends.dug.has(q.i), rx = HOLE_RX, ry = HOLE_RY;
    ctx.fillStyle = '#b8935a'; blob(x, y, rx + 12, ry + 10); ctx.fillStyle = '#8d6a42'; blob(x, y, rx, ry); ctx.fillStyle = '#a17c50'; blob(x, y + 5, rx * 0.88, ry * 0.84);
    ctx.save(); ctx.beginPath(); ctx.ellipse(x, y + 5, rx * 0.88, ry * 0.84, 0, 0, 7); ctx.clip(); ctx.strokeStyle = '#6b4c2c'; ctx.lineWidth = 2.4;
    const v = (i, j) => [x - 130 + i * 30 + hash(i, j, 3) * 18 + (j % 2) * 14, y - 84 + j * 22 + hash(i, j, 4) * 12];
    ctx.beginPath();
    for (let i = 0; i < 9; i++) for (let j = 0; j < 8; j++) { ctx.moveTo(...v(i, j)); ctx.lineTo(...v(i + 1, j)); if ((i + j) % 2) { ctx.moveTo(...v(i, j)); ctx.lineTo(...v(i, j + 1)); } }
    ctx.stroke(); ctx.restore();
    if (dug) {
      const f = q.joined ? 1 : smooth((now - q.openT) / FILL_T), [sx, sy] = q.from || [x, y];
      ctx.save(); ctx.beginPath(); ctx.ellipse(x, y, rx * 0.97, ry * 0.95, 0, 0, 7); ctx.clip();
      ctx.fillStyle = waterCol(1, biome(q.cx, q.cy)); blob(lerp(sx, x, f), lerp(sy, y, f), 30 + rx * f, 26 + ry * f); ctx.restore();
    }
  }
}
function giraffeSprites(sprites) {
  for (const q of HOLES) {
    if (!q.x || !onScreen(q.x, q.y, 320)) continue;
    const t = friends.dug.has(q.i) ? q.joined ? 99 : now - q.openT : -1;
    if (!q.joined) sprites.push({ x: q.x, y: q.y + 8, gy: q.y, f: () => drawGiraffe(q.x + 136, q.y + 8, -1, { drink: t < 0 ? 0.62 : t < FILL_T ? lerp(0.62, 0.3, t / FILL_T) : t > SIP_T - 0.8 ? 0.95 * (SIP_T - t) / 0.8 : 0.3 + 0.65 * smooth((t - FILL_T) / 0.7) }) });
    const b = smooth((t - 2.2) / 0.8); // and it blooms
    if (b > 0) for (const [dx, dy, s] of [[-52, 26, 0.95], [20, 40, 0.8], [-8, -30, 0.85]]) sprites.push({ y: q.y + dy - 30, f: () => drawLily(q.x + dx, q.y + dy, s * b, dx, 1, 6) });
  }
  for (const g of giraffes) if (onScreen(g.x, g.y, 200)) sprites.push({ x: g.x, y: g.y + 0.6, gy: g.y, f: () => onHill(g, LIT_MAX, () => drawGiraffeOf(g)) });
}
function holeHint() { // over a thirsty one, once you are near
  for (const q of HOLES) if (q.x && !friends.dug.has(q.i) && Math.hypot(q.x - player.x, q.y - player.y) < 420) {
    ctx.font = '800 17px Rubik, sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 5; ctx.strokeStyle = '#3b2412'; ctx.lineJoin = 'round';
    outText('Its waterhole dried up', q.x, q.y - 128, '#fff3dc'); outText('🌊 Dig a canal to it', q.x, q.y - 104, '#ffd98a');
  }
}

// ---------- animal friends: the badgers ----------
// Rustwood's friends (the owner's, branch `badgers`): fighters who draw the enemies more than warriors do. Three setts in
// the west, in threats 2, 4 and 6. A fox pack, as big as any there, and one eagle have a pair cornered at each (the
// owner's, 2026-12-28; two packs before); when one comes for you they all do. Beat them all and the pair joins for good. The badgers hold the burrow themselves and can't be hurt there, nor do they fight for you.
// A badger in the family is a beaver with the job 'badger' in `buddies` (never in state.fam: it takes no room, isn't
// saved with the family and can't be assigned), so whatever picks, hits, spaces, heals or naps beavers works on it, and
// it fights with warriorAI: BADGER_DMG a hit whatever your Weapon (the owner's: it is there to tank) and BADGER_HP times a kit warrior's health, by your Armor. Beaten
// (badgerDown), it limps off home and is back REST_T later, however you spend it (friends.rest, saved).
const SETT_N = 2, BADGER_HP = 1.5, BADGER_DMG = 5, BADGER_ROOM = 1.45, REST_T = 180, BADGER_SC = 0.8; // BADGER_SC: drawn size only (0.95 until the owner found them "very large")
const SETT_OUT = 1.6;              // secs: from the last fox falling until they join you
const badgersOff = [];             // the ones walking off, only drawn: { ..., t, hurt }
const badgerN = () => SETTS.filter(q => q.joined).length * SETT_N;
function updateBadgers(dt) {
  if (NOSAVE) return;
  for (const q of SETTS) {
    if (!q.x || q.joined) continue;
    if (friends.sett.has(q.i)) { // free: they climb out, then they are yours
      if (now - q.openT > SETT_OUT) {
        q.joined = true; setPal('badger'); palIn = false;
        for (const s of [-1, 1]) { const b = newKit('badger', q.x + s * 26, q.y + 48); b.a = Math.PI / 2; }
        meetBadgers(q);
      }
      continue;
    }
    const d = Math.hypot(q.x - player.x, q.y - player.y), here = wilds.some(w => w.home.set === q) || eagles.some(e => e.sett === q);
    if (here && d > HOME_OUT) { for (let i = wilds.length - 1; i >= 0; i--) if (wilds[i].home.set === q) wilds.splice(i, 1); for (let i = eagles.length - 1; i >= 0; i--) if (eagles[i].sett === q) eagles.splice(i, 1); } // (left behind: they are all back next time)
    else if (!here && d < HOME_IN && state.ventured) {
      const th = foeThreat(q.cx, q.cy), h = { kind: 'sett', key: 'sett' + q.i, kx: q.cx, ky: q.cy, cx: q.cx, cy: q.cy, x: q.x, y: q.y, sp: 'fox', set: q }, mix = wildMix(WILD.fox.n, th), n = mix.reduce((a, b) => a + b, 0);
      let j = 0;
      mix.forEach((m, k) => { for (let e = 0; e < m; e++, j++) {
        const w = newWild('fox', k, h, j), row = Math.floor(j / 8), c = Math.min(8, n - row * 8); // all round it, eight to a row
        w.ringA = j % 8 / c * Math.PI * 2 + row * 0.35; w.ringR = 88 + row * 34; w.ph = j * 1.7;
        [w.x, w.y] = settRing(w); w.a = Math.atan2(q.y - w.y, q.x - w.x);
        wilds.push(w);
      } });
      const B = BIRD.eagle, k = kindRoll(th, hash(q.cx, q.cy, 474), LV_SOLO, B.from()), { hpX, ...solo } = soloStats('eagle', 2), hp = Math.round(B.hp * lvMul(k) * hpX); // (its level, but not what a lone one gains each threat, as at the roosts: with it 24 fighters never won at threat 4)
      eagles.push({ ...solo, bird: 'eagle', k, key: 'sett' + q.i, sett: q, hx: q.x, hy: q.y, x: q.x + B.ring, y: q.y, ang: 0, a: 0, alt: 1, st: 'circle', target: null, cd: 0, hp, mhp: hp, hurt: 0, t: 0, vx: 0, vy: 0, flap: 0 });
      q.left = n + 1;
    }
  }
  for (let i = friends.rest.length - 1; i >= 0; i--) if ((friends.rest[i] -= dt) <= 0) { friends.rest.splice(i, 1); palIn = palIn || friends.pal === 'badger'; }
  if (friends.pal === 'badger') {
    const want = badgerN() - friends.rest.length;
    for (let n = buddies.filter(b => b.job === 'badger').length; n < want; n++) newKit('badger', ...newcomer(n));
    palIn = false;
  }
  for (let i = badgersOff.length - 1; i >= 0; i--) {
    const b = badgersOff[i]; b.t += dt;
    const d = b.hurt ? nearestDam(b.x, b.y) : null, a = d ? Math.atan2(d.y - b.y, d.x - b.x) : Math.atan2(b.y - player.y, b.x - player.x);
    kitWalk(b, b.x + Math.cos(a) * 200, b.y + Math.sin(a) * 200, b.hurt ? 80 : MED_SP, dt);
    if (b.t > (b.hurt ? LIMP_T : BYE)) badgersOff.splice(i, 1);
  }
}
const LIMP_T = 5; // secs a beaten one is seen limping off
function badgerOff(b, hurt) { const i = buddies.indexOf(b); if (i >= 0) buddies.splice(i, 1); badgersOff.push({ x: b.x, y: b.y, a: b.a, walk: b.walk, moving: true, nav: null, jab: 0, t: 0, hurt }); }
function badgerDown(b) {
  badgerOff(b, true); friends.rest.push(REST_T);
  floatText(b.x, b.y - 44, '🦡 Back in ' + fmtT(REST_T), '#ffd98a', 16); save();
}
// a fox with nobody to chase holds its place in the ring, swaying, and snaps at the burrow
function settRing(w) {
  const q = w.home.set, a = w.ringA + Math.sin(now * 0.7 + w.ph) * 0.09, x = q.x + Math.cos(a) * w.ringR, y = q.y + Math.sin(a) * w.ringR * 0.9;
  return [x, y, Math.hypot(x - w.x, y - w.y) > 14 ? 90 : 0];
}
function settSnap(w, dt) {
  const q = w.home.set; w.a += angTo(w.a, Math.atan2(q.y - w.y, q.x - w.x)) * Math.min(1, 8 * dt);
  if (w.ringR < 100 && Math.sin(now * 3 + w.ph * 3) > 0.985) w.bite = 1;
}
function freeSett(q) {
  if (friends.sett.has(q.i)) return;
  friends.sett.add(q.i); q.openT = now; save();
}
function meetBadgers(q) {
  if (friends.sett.size > 1) { floatText(q.x, q.y - 40, '🦡 +' + SETT_N + ' badgers', '#ffd98a', 18); save(); return; }
  showFriend('Two badgers', PALS[2].tx, palsHelped().length > 1 ? 'One kind travels at a time. Swap at a dam: 🎒' : 'More are cornered deeper in Rustwood.', PALS[2].head);
}
// from above like every fighter, facing +x: low, broad and gray, the head white with two black stripes
function drawBadger(b) {
  const st = b.moving ? Math.sin(b.walk) * 4 : 0, sw = b.jab || 0, sc = BADGER_SC, limp = b.hurt ? Math.abs(Math.sin(b.walk * 0.5)) * 2 : 0;
  shadow(b.x, b.y + 5, 25 * sc, 12 * sc, 0.26);
  ctx.save(); ctx.translate(b.x, b.y - 5 + limp); ctx.rotate(b.a); ctx.scale(sc, sc); ctx.translate(sw * 5, 0);
  ctx.fillStyle = (b.hitT > 0 || b.fightT > 0) && Math.floor(now * 6) % 2 ? '#ff4a3a' : '#cfd0cc'; blob(-25, Math.sin(now * 3 + b.walk) * 1.5, 8, 4.5); // (its tail blinks as a beaver's does)
  const paw = (x, y, f) => { ctx.fillStyle = '#1f1c1e'; blob(x, y, 6.5, 4.8); if (f) for (const d of [-2.6, 0, 2.6]) mkLimb('#f3ead2', 1.7, [x + 5, y + d], [x + 11, y + d * 1.2]); };
  paw(-15 + st, -13); paw(-15 - st, 13); paw(11 - st + sw * 11, -12 + sw * 4, 1); paw(11 + st, 12, 1);
  ctx.fillStyle = '#6f7278'; blob(-4, 0, 22, 15.5);
  ctx.fillStyle = '#8e9196'; blob(-5, 0, 18, 10); ctx.fillStyle = '#b3b5b6'; blob(-7, 0, 13, 4.6);
  for (let i = 0; i < 9; i++) { const y = -9 + (i * 7) % 19, x = -19 + i * 3.4; mkLimb('#d9dad8', 1.2, [x, y], [x - 4, y * 1.05]); }
  const hx = 19;
  ctx.fillStyle = '#1f1c1e'; blob(hx - 5, -9, 4, 3.4); blob(hx - 5, 9, 4, 3.4); ctx.fillStyle = '#f4f1e8'; blob(hx - 5.4, -10, 2, 1.7); blob(hx - 5.4, 10, 2, 1.7);
  ctx.fillStyle = '#f4f1e8'; blob(hx, 0, 11, 9.4); blob(hx + 9, 0, 7.5, 5);
  ctx.fillStyle = '#1f1c1e'; for (const q of [-1, 1]) { ctx.beginPath(); ctx.moveTo(hx - 9, q * 3); ctx.quadraticCurveTo(hx + 2, q * 2.4, hx + 12, q * 1.8); ctx.quadraticCurveTo(hx + 4, q * 8.4, hx - 8, q * 7.4); ctx.closePath(); ctx.fill(); }
  ctx.fillStyle = '#fff'; blob(hx + 4, -4.4, 1.2, 1.2); blob(hx + 4, 4.4, 1.2, 1.2);
  ctx.fillStyle = '#1f1c1e'; blob(hx + 16, 0, 2.6, 2.8);
  if (sw > 0.2) { ctx.globalAlpha *= sw; for (const d of [-5, 0, 5]) mkLimb('#fff8e6', 2, [36, -15 + d], [46 + d * 0.4, -4 + d], [39, 9 + d]); }
  ctx.restore(); ctx.lineCap = 'butt';
}
function badgerHead(c, x, y) { // face on, for the icons
  const bl = (a, b, d, e) => { c.beginPath(); c.ellipse(a, b, d, e, 0, 0, 7); c.fill(); };
  c.save(); c.translate(x, y);
  c.fillStyle = '#1f1c1e'; bl(-7.6, -5.6, 3.2, 3.2); bl(7.6, -5.6, 3.2, 3.2); c.fillStyle = '#f4f1e8'; bl(-7.8, -6, 1.6, 1.6); bl(7.8, -6, 1.6, 1.6);
  c.fillStyle = '#8e9196'; bl(0, 0, 10, 8.6); c.fillStyle = '#f4f1e8'; bl(0, 0.6, 8.8, 8.2); bl(0, 5.4, 4.8, 4.4);
  c.fillStyle = '#1f1c1e'; for (const q of [-1, 1]) { c.beginPath(); c.moveTo(q * 2, -7); c.quadraticCurveTo(q * 8, -5, q * 6.4, 2.4); c.quadraticCurveTo(q * 4.6, 5, q * 2.6, 5); c.quadraticCurveTo(q * 3, 0, q * 2, -7); c.fill(); }
  c.fillStyle = '#fff'; bl(-4.4, -0.4, 1.1, 1.1); bl(4.4, -0.4, 1.1, 1.1); c.fillStyle = '#1f1c1e'; bl(0, 6.6, 2.2, 1.7); c.restore();
}
function drawSetts() { // the burrow; it stays, empty, once they have left
  for (const q of SETTS) {
    if (!q.x || !onScreen(q.x, q.y, 160)) continue;
    const { x, y } = q;
    ctx.fillStyle = '#8d7048'; blob(x, y + 6, 66, 38); ctx.fillStyle = '#a5845a'; blob(x, y, 57, 30); ctx.fillStyle = '#23160c'; blob(x, y + 3, 34, 19); ctx.fillStyle = '#120a05'; blob(x, y + 1, 28, 14);
  }
}
function badgerSprites(sprites) {
  for (const q of SETTS) if (q.x && !q.joined && onScreen(q.x, q.y, 160)) for (const s of [-1, 1]) { // back to back, then out to meet you
    const out = friends.sett.has(q.i) ? smooth((now - q.openT - 0.3) / (SETT_OUT - 0.3)) : 0, y = lerp(q.y + 2, q.y + 48, out), u = (now + (s > 0 ? 0.5 : 0)) % 1;
    sprites.push({ y, f: () => drawBadger({ x: q.x + s * lerp(21, 26, out), y, a: lerp(s > 0 ? 0 : Math.PI, Math.PI / 2, Math.min(1, out * 3)), jab: !friends.sett.has(q.i) && u < 0.3 ? 1 - u / 0.3 : 0, moving: out > 0 && out < 1, walk: out > 0 ? now * 12 : s }) });
  }
  for (const b of badgersOff) if (onScreen(b.x, b.y, 60)) sprites.push({ x: b.x, y: b.y, f: () => {
    ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, ((b.hurt ? LIMP_T : BYE) - b.t) / 1.2)); drawBadger(b);
    if (b.hurt) { ctx.font = '900 13px Trebuchet MS, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.fillText('🩹', b.x, b.y - 28); } ctx.restore(); } });
}
function settHint() { // over a besieged burrow, once you are near
  for (const q of SETTS) if (q.x && !friends.sett.has(q.i) && Math.hypot(q.x - player.x, q.y - player.y) < 480) {
    ctx.font = '800 17px Rubik, sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 5; ctx.strokeStyle = '#3b2412'; ctx.lineJoin = 'round';
    outText('Cornered by foxes and an eagle', q.x, q.y + 156, '#fff3dc'); outText('🗡️ Beat them all', q.x, q.y + 180, '#ffd98a'); // (below: above, a phone's HUD covers it as you come from the south)
  }
}

// ---------- animal friends: the chickadees ----------
// Snowhere's friends (the owner's, branch `chickadees`): small birds that spoil other birds' attacks. Three bare trees in
// the north, in threats 2, 4 and 6, each with FLOCK chickadees huddled in it and hawks and eagles hunting them (ROOST_BIRDS): shoot
// every one down and the four are yours. They fly round your own beaver and land there when all is quiet. Each FLOCK of
// them mobs one hawk or eagle that is after somebody: it waits PESTER secs more between its dives and loses CHICK_DMG a
// second (both the owner's). With more flocks than birds they double up. With no bird about they eat wasps. Nothing
// hurts them. `chicks` holds them all; flockOf[g] is what the g-th four are at: { e: the bird, on: they have reached it, t }.
const FLOCK = 4, PESTER = 1, CHICK_DMG = 4;
const ROOST_BIRDS = [[2, 1], [7, 0], [10, 3]]; // hawks and eagles at each tree (the second is all hawks, the owner's, 2026-12-28)
const ROOST_OUT = 1.2;             // secs from the last bird's fall until they fly to you
const CHICK_SEE = 520, CHICK_LEAVE = 760; // px from you: birds they go for, and where they let one go
const WASP_SEE = 320, CHICK_SPEED = 330;
const PERCHES = [[-38, -118, 1], [56, -104, -1], [30, -144, -1], [-50, -82, 1]]; // on the tree's limbs, from its foot
const chicks = [];                 // { x, y, vx, vy, a, alt, g, ph, land, wasp, eat, bye }
const flockOf = [];
const chickN = () => ROOSTS.filter(q => q.joined).length * FLOCK;
const nearRoost = h => ROOSTS.some(q => q.x && !q.joined && Math.hypot(q.x - h.x, q.y - h.y) < 600); // (no other bird lives by one until it is won)
const pester = e => { let n = 0; for (const f of flockOf) if (f.e === e && f.on) n++; return n * PESTER; };
function newChick(x, y, alt = 40) { const n = chicks.filter(c => !c.bye).length; const c = { x, y, vx: 0, vy: 0, a: 0, alt, g: Math.floor(n / FLOCK), i: n % FLOCK, ph: n * 2.4, land: 0, wasp: null, eat: 0, bye: 0 }; chicks.push(c); return c; }
function updateChicks(dt) {
  if (NOSAVE) return;
  for (const q of ROOSTS) {
    if (!q.x || q.joined) continue;
    if (friends.roost.has(q.i)) {
      if (now - q.openT > ROOST_OUT) {
        q.joined = true; setPal('chick'); palIn = false;
        for (const [x, y] of PERCHES) newChick(q.x + x, q.y, -y);
        meetChicks(q);
      }
      continue;
    }
    const d = Math.hypot(q.x - player.x, q.y - player.y);
    if (d < HOME_IN && state.ventured && !eagles.some(e => e.roost === q)) { // (updateEagles puts them away; left behind, all are back next time)
      const [nh, ne] = ROOST_BIRDS[q.i]; q.left = nh + ne; // (an eagle here has its level but not what a lone one gains to be a match for a family, soloStats past threat 2: with it nobody won at threat 6)
      for (let j = 0; j < q.left; j++) {
        const kind = j < ne ? 'eagle' : 'hawk', R = BIRD[kind].ring, a = (j < ne ? j / ne : (j - ne) / nh) * Math.PI * 2, k = kindRoll(foeThreat(q.cx, q.cy), hash(q.cx + j, q.cy, 473), LV_SOLO, BIRD[kind].from()), { hpX, ...solo } = soloStats(kind, 2), h = Math.round(BIRD[kind].hp * lvMul(k) * hpX);
        eagles.push({ ...solo, bird: kind, k, key: 'roost' + q.i + '-' + j, roost: q, hx: q.x, hy: q.y - 40, x: q.x + Math.cos(a) * R, y: q.y - 40 + Math.sin(a) * R, ang: a, a: 0, alt: 1,
          st: 'circle', target: null, cd: j * 0.35, hp: h, mhp: h, hurt: 0, t: 0, vx: 0, vy: 0, flap: j * 1.3 });
      }
    }
  }
  if (friends.pal === 'chick') {
    const want = chickN();
    for (let n = chicks.filter(c => !c.bye).length; n < want; n++) { const a = n * 2.4, R = palIn ? Math.hypot(VW(), VH()) / 2 + Math.abs(lead.x) + 60 : 60; newChick(player.x + Math.cos(a) * R, player.y + Math.sin(a) * R); }
    palIn = false;
  }
  flockHunt(dt);
  for (let i = chicks.length - 1; i >= 0; i--) if (chickFly(chicks[i], dt)) chicks.splice(i, 1);
}
// what each four are after: the nearest bird to you that has left its circle, one that no other four has first
function flockHunt(dt) {
  const n = friends.pal === 'chick' ? Math.floor(chickN() / FLOCK) : 0; flockOf.length = Math.min(flockOf.length, n);
  while (flockOf.length < n) flockOf.push({ e: null, on: false, t: 0 });
  const D = e => Math.hypot(e.x - player.x, e.y - player.y);
  for (const f of flockOf) if (f.e && (!eagles.includes(f.e) || f.e.st === 'circle' || D(f.e) > CHICK_LEAVE)) { f.e = null; f.on = false; }
  const up = eagles.filter(e => e.st !== 'circle' && D(e) < CHICK_SEE).sort((a, b) => D(a) - D(b)), on = e => flockOf.filter(f => f.e === e).length;
  for (const f of flockOf) {
    const free = up.find(e => !on(e)); // (four that had doubled up go to a bird that has nobody)
    if (free && (!f.e || on(f.e) > 1)) { f.e = free; f.on = false; f.t = 0; }
    else if (!f.e && up.length) { f.e = up.reduce((a, b) => on(b) < on(a) ? b : a); f.on = false; f.t = 0; }
    if (f.e && f.on && (f.t += dt) >= 1) { f.t -= 1; const e = f.e; hitEagle(e, CHICK_DMG); if (!eagles.includes(e)) { f.e = null; f.on = false; } }
  }
}
function chickFly(c, dt) { // true once it has gone
  const f = flockOf[c.g], e = !c.bye && f && f.e; c.eat = Math.max(0, c.eat - dt);
  let gx, gy, ga, sp = CHICK_SPEED, near = 30;
  if (c.bye) { c.bye += dt; const a = Math.atan2(c.y - player.y, c.x - player.x); gx = c.x + Math.cos(a) * 200; gy = c.y + Math.sin(a) * 200; ga = 70; c.land = 0; if (c.bye > BYE) return true; }
  else if (e) { // round and round the bird, at its own height
    const q = now * 3.4 + c.i * Math.PI / 2, r = (40 + Math.sin(now * 7 + c.i * 2) * 14) * (e.sc || 1);
    gx = e.x + Math.cos(q) * r; gy = e.y + Math.sin(q) * r * 0.7; ga = 26 + e.alt * 66; sp = 560; c.wasp = null; c.land = 0;
    if (!f.on && Math.hypot(e.x - c.x, e.y - c.y) < 80) { f.on = true; const s = e.mobbed || (e.mobbed = new Set()); if (!s.has(c.g)) { s.add(c.g); e.cd += PESTER; } } // (the wait it is in already is longer too, or a short fight was over before they mattered)
  } else {
    if (c.wasp && !wasps.includes(c.wasp)) c.wasp = null;
    if (!c.wasp && c.eat <= 0 && wasps.length) c.wasp = wasps.filter(w => Math.hypot(w.x - player.x, w.y - player.y) < WASP_SEE && !chicks.some(o => o.wasp === w)).sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y))[0] || null;
    if (c.wasp) {
      const w = c.wasp; gx = w.x; gy = w.y; ga = 20; sp = 400; c.land = 0;
      if (Math.hypot(w.x - c.x, w.y - c.y) < 16) { splat(w); c.wasp = null; c.eat = 0.6; for (let i = 0; i < 4; i++) chip(w.x, w.y - 10, i % 2 ? '#f2c230' : '#2b2420'); }
    } else { // round you: on the wing while you move, down on the ground beside you when you rest
      const rest = playerIdle > 2 && !foesNear(player.x, player.y, 300).length, q = c.ph + now * (1.1 + c.i * 0.12), r = rest ? 44 + (c.g + c.i) % 3 * 13 : 44 + c.g * 12 + Math.sin(now * 1.7 + c.ph) * 10;
      gx = player.x + Math.cos(rest ? c.ph : q) * r; gy = player.y + Math.sin(rest ? c.ph : q) * r * 0.75; ga = 36 + c.g * 8 + Math.sin(now * 2.3 + c.ph) * 6;
      const d = Math.hypot(gx - c.x, gy - c.y); sp = Math.max(CHICK_SPEED, d * 2.2); if (d > 1600) { c.x = gx + 500; c.y = gy - 300; }
      if (rest && d < 26) { c.land = Math.min(1, c.land + dt * 2.5); if (c.land > 0.6) { c.x += (gx - c.x) * Math.min(1, dt * 5); c.y += (gy - c.y) * Math.min(1, dt * 5); c.vx = c.vy = 0; } ga = 0; } else if (!rest || d > 60) c.land = 0; // (you may have fainted: up and after you)
    }
  }
  if (c.land <= 0.6) {
    const dx = gx - c.x, dy = gy - c.y, d = Math.hypot(dx, dy) || 1, v = sp * Math.min(1, d / near), k = Math.min(1, dt * 9);
    c.vx += (dx / d * v - c.vx) * k; c.vy += (dy / d * v - c.vy) * k; c.x += c.vx * dt; c.y += c.vy * dt;
    if (Math.hypot(c.vx, c.vy) > 20) c.a += angTo(c.a, Math.atan2(c.vy, c.vx)) * Math.min(1, dt * 12);
  }
  c.alt += (ga - c.alt) * Math.min(1, dt * 5);
  return false;
}
function freeRoost(q) {
  if (friends.roost.has(q.i)) return;
  friends.roost.add(q.i); q.openT = now; save();
}
function meetChicks(q) {
  if (friends.roost.size > 1) { floatText(q.x, q.y - 150, '🐦 +' + FLOCK + ' chickadees', '#ffd98a', 18); save(); return; }
  showFriend('Four chickadees', PALS[3].tx, palsHelped().length > 1 ? 'One kind travels at a time. Swap at a dam: 🎒' : 'More are hunted deeper in Snowhere.', PALS[3].head);
}
// Looks settled with the owner on companions-preview.html. On the wing it is seen from above like the hawk; at rest side on
const CD = { cap: '#1c1f27', cheek: '#ffffff', back: '#66758a', wing: '#3d4858', side: '#e2b98a' };
const cdPoly = (col, ...p) => { ctx.fillStyle = col; ctx.beginPath(); p.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])); ctx.closePath(); ctx.fill(); };
function drawChick(x, y, a, ph, alt) {
  shadow(x, y, 6, 2.6, 0.2);
  ctx.save(); ctx.translate(x, y - alt); ctx.rotate(a);
  const f = Math.sin(now * 26 + ph) * 0.45;
  cdPoly(CD.wing, [-6, -2.4], [-17, -3.6], [-17, 3.6], [-6, 2.4]);
  for (const q of [-1, 1]) { ctx.fillStyle = CD.wing; ctx.beginPath(); ctx.moveTo(4, q * 3); ctx.quadraticCurveTo(3, q * 15 * (1 - f), -5, q * 16 * (1 - f)); ctx.quadraticCurveTo(-9, q * 9 * (1 - f), -5, q * 2); ctx.closePath(); ctx.fill(); mkLimb('#dfe6ee', 1.1, [2, q * 5], [-4, q * 12 * (1 - f)]); }
  ctx.fillStyle = CD.side; blob(-1, 0, 8.4, 6); ctx.fillStyle = CD.back; blob(-2, 0, 8, 4.3);
  ctx.fillStyle = CD.cheek; blob(7.5, 0, 4.8, 6); ctx.fillStyle = CD.cap; blob(7.5, 0, 5.2, 3.6);
  cdPoly('#14161c', [12, -1.4], [16, 0], [12, 1.4]); ctx.restore(); ctx.lineCap = 'butt';
}
function drawPerched(x, y, s, dir, ph) {
  const hop = Math.max(0, Math.sin(now * 2.2 + ph)) ** 8 * 3;
  ctx.save(); ctx.translate(x, y - hop); ctx.scale(dir * s, s);
  mkLimb('#2b2420', 1.3, [-1, -3], [-1, 1]); mkLimb('#2b2420', 1.3, [3, -3], [3, 1]);
  cdPoly(CD.wing, [-6, -9], [-19, -3], [-17, 0], [-4, -4]);
  ctx.fillStyle = '#f6efe2'; blob(0, -10, 9.4, 8.4); ctx.fillStyle = CD.side; blob(-1, -6.4, 7.6, 4.4);
  ctx.fillStyle = CD.back; blob(-4, -12, 7.4, 5.4, 0.5); ctx.fillStyle = CD.wing; blob(-4.6, -9, 7.4, 3.4, 0.45); mkLimb('#dfe6ee', 1, [-9, -7.6], [-2, -9]);
  ctx.fillStyle = CD.cheek; blob(4, -18, 7, 6.6);
  ctx.save(); ctx.beginPath(); ctx.ellipse(4, -18, 7.2, 6.8, 0, 0, 7); ctx.clip(); ctx.fillStyle = CD.cap; ctx.fillRect(-6, -26, 20, 7.4); blob(6.5, -11.4, 5, 3); ctx.restore();
  cdPoly('#14161c', [10, -18.6], [15, -17], [10, -15.6]); ctx.fillStyle = '#fff'; blob(7, -19.6, 0.9, 0.9); ctx.restore(); ctx.lineCap = 'butt';
}
function chickHead(c, x, y) { // face on, for the icons
  const bl = (a, b, d, e) => { c.beginPath(); c.ellipse(a, b, d, e, 0, 0, 7); c.fill(); };
  c.save(); c.translate(x, y); c.fillStyle = CD.cheek; bl(0, 0, 9.6, 8.8);
  c.save(); c.beginPath(); c.ellipse(0, 0, 9.7, 8.9, 0, 0, 7); c.clip(); c.fillStyle = CD.cap; bl(0, -8.4, 11, 7.6); bl(0, 8.8, 5.4, 4.4); c.restore();
  c.fillStyle = '#14161c'; bl(-4.2, -1.4, 1.7, 1.7); bl(4.2, -1.4, 1.7, 1.7); c.fillStyle = '#fff'; bl(-3.8, -2, 0.6, 0.6); bl(4.6, -2, 0.6, 0.6);
  c.fillStyle = '#5a5046'; c.beginPath(); c.moveTo(-2, 0.6); c.lineTo(2, 0.6); c.lineTo(0, 4.6); c.closePath(); c.fill(); c.restore();
}
function drawRoost(q) { // an old bare tree with a hollow, under snow; it stays, empty, once they have left
  const { x, y } = q, b = '#6a4a35', d = '#54392a', P = (u, v) => [x + u, y + v];
  shadow(x, y + 2, 34, 9, 0.2);
  mkLimb(d, 9, P(4, -74), P(26, -98), P(32, -176)); mkLimb(b, 9, P(-4, -66), P(-30, -88), P(-52, -156)); mkLimb(b, 8, P(6, -80), P(40, -92), P(74, -142)); mkLimb(b, 6, P(-20, -90), P(-50, -104), P(-68, -118));
  cdPoly(b, P(-22, 2), P(-15, -40), P(-13, -90), P(13, -90), P(15, -40), P(22, 2)); mkLimb(d, 2, P(-8, -8), P(-7, -26)); mkLimb(d, 2, P(9, -70), P(8, -84));
  ctx.fillStyle = d; blob(x, y - 50, 11, 13); ctx.fillStyle = '#1b110b'; blob(x, y - 49, 8, 10);
  mkLimb('#f7fbff', 4.5, P(-27, -95), P(-40, -114), P(-51, -150)); mkLimb('#f7fbff', 4, P(22, -94), P(46, -103), P(70, -142)); ctx.fillStyle = '#f7fbff'; blob(x - 1, y - 91, 14, 5); blob(x, y + 3, 30, 6);
  if (!q.joined) PERCHES.forEach(([u, v, dir], i) => drawPerched(x + u + (friends.roost.has(q.i) ? 0 : Math.sin(now * 34 + i) * 0.5), y + v, 0.95, dir, i * 2)); // (they shiver)
  ctx.lineCap = 'butt';
}
const chickDown = c => c.land > 0.6 && c.alt < 8;
function chickSprites(sprites) {
  for (const q of ROOSTS) if (q.x && onScreen(q.x, q.y, 200)) sprites.push({ x: q.x, y: q.y, f: () => drawRoost(q) });
  for (const c of chicks) if (chickDown(c) && onScreen(c.x, c.y, 30)) sprites.push({ x: c.x, y: c.y, f: () => { shadow(c.x, c.y + 1, 8, 3, 0.2); drawPerched(c.x, c.y, 0.8, c.x < player.x ? 1 : -1, c.ph); } });
}
function chicksOver() { // on the wing, over everything
  for (const c of chicks) if (!chickDown(c) && onScreen(c.x, c.y, 120)) { ctx.save(); ctx.globalAlpha = byeA(c); drawChick(c.x, c.y - hillH(c.x, c.y), c.a, c.ph, c.alt); ctx.restore(); }
}
function roostHint() {
  for (const q of ROOSTS) if (q.x && !friends.roost.has(q.i) && Math.hypot(q.x - player.x, q.y - player.y) < 480) {
    ctx.font = '800 17px Rubik, sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 5; ctx.strokeStyle = '#3b2412'; ctx.lineJoin = 'round';
    outText(!ROOST_BIRDS[q.i][1] ? 'Hunted by hawks' : ROOST_BIRDS[q.i][1] > 1 ? 'Hunted by hawks and eagles' : 'Hunted by hawks and an eagle', q.x, q.y + 40, '#fff3dc'); outText('🏹 Shoot them down', q.x, q.y + 64, '#ffd98a');
  }
}

// ---------- raven and treasure art ----------
// Settled with the owner on raven-preview.html (untracked): change it there first. In the world: flat shapes in two tones
// and no outline, as the game's other things.
// a bare limb: a curve that tapers from w0 to w1
function limb(x0, y0, cx, cy, x1, y1, w0, w1, col, grow = 0) {
  const L = [], R = [], N = 10;
  for (let i = 0; i <= N; i++) {
    const t = i / N, u = 1 - t, x = u * u * x0 + 2 * u * t * cx + t * t * x1, y = u * u * y0 + 2 * u * t * cy + t * t * y1;
    const dx = 2 * u * (cx - x0) + 2 * t * (x1 - cx), dy = 2 * u * (cy - y0) + 2 * t * (y1 - cy), d = Math.hypot(dx, dy) || 1, w = (w0 + (w1 - w0) * t) / 2 + grow;
    L.push([x - dy / d * w, y + dx / d * w]); R.push([x + dy / d * w, y - dx / d * w]);
  }
  ctx.fillStyle = col; ctx.beginPath(); L.concat(R.reverse()).forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath(); ctx.fill();
}
const RT_PERCH = [38, -103]; // where the raven's feet are, from the foot of the trunk
// flat shapes in two tones and no outline, as the game's other trees
const RT_BACK = [ // the far limbs, in the darker tone: x0,y0, bend, x1,y1, widths
  [0, -56, -20, -66, -36, -94, 8, 3], [-24, -76, -38, -78, -46, -86, 4, 2],
  [0, -40, 16, -46, 27, -64, 7, 2.5], [-1, -96, -12, -108, -16, -128, 6, 2],
];
const RT_FRONT = [
  [0, 1, 3, -60, -1, -118, 19, 7],                                    // the trunk
  [1, -72, 14, -96, 56, -106, 10, 5],                                 // the perch
  [-1, -112, 3, -126, 12, -138, 6, 2], [-1, -112, -4, -124, -8, -134, 5, 2], // the forked top
];
function drawRavenTree(x, y) {
  ctx.save(); ctx.translate(x, y);
  for (const l of RT_BACK) limb(...l, '#6f6779');
  for (const l of [[-3, -7, -6, -1, -17, 2, 8, 2], [3, -7, 6, -1, 17, 2, 8, 2]]) limb(...l, '#8b8394'); // the foot spreads a little
  for (const l of RT_FRONT) limb(...l, '#8b8394');
  ctx.fillStyle = '#6f6779'; // bark marks, as the birch has
  ctx.fillRect(-8, -24, 8, 2); ctx.fillRect(1, -40, 6, 2); ctx.fillRect(-6, -58, 6, 2); ctx.fillRect(-1, -86, 5, 2);
  ctx.restore();
}
const ease01 = u => u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u);
// what the raven is doing at time t: something every 4s, a flap and a preen in turn
function ravenPose(t, only) {
  const T = 4; let u = t % (T * 2), flap = u < T; if (!flap) u -= T;
  if (only) flap = only === 'flap';
  u -= T - (flap ? 1.3 : 2.2);
  const len = flap ? 1.3 : 2.2, k = only === 'still' || u < 0 ? 0 : Math.min(ease01(u / 0.25), ease01((len - u) / 0.3));
  return flap ? { open: k, beat: Math.sin(u * 15), preen: 0, bob: 0 } : { open: 0, beat: 0, preen: k, bob: Math.sin(u * 17) };
}
// obsidian: near-black indigo, with cold glints where the light catches a feather
const RV = { body: '#1d1848', wing: '#100d2b', far: '#0b091f', beak: '#08070f', glint: '#5a52b8', old: '#a6a2c4' };
function ravenWing(x, y, ang, len, open, col) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  const w = 11 + open * 7;
  ctx.beginPath(); ctx.moveTo(-5, -5); ctx.quadraticCurveTo(len * 0.45, -w * 0.95, len, -1);
  for (let i = 1; i <= 5; i++) { const fx = len * (1 - i * 0.17), fy = 2 + i * w * 0.2; ctx.lineTo(fx + len * 0.05, fy - 1 + open * 2); ctx.lineTo(fx + len * 0.09 * open, fy + open * 3); }
  ctx.quadraticCurveTo(0, w * 0.9, -5, 4); ctx.closePath(); ctx.fillStyle = col; ctx.fill();
  if (col !== RV.far) { ctx.strokeStyle = RV.glint; ctx.lineCap = 'round'; for (let i = 0; i < 3; i++) { ctx.lineWidth = 1.5 - i * 0.3; ctx.globalAlpha = 0.9 - i * 0.22; ctx.beginPath(); ctx.moveTo(len * (0.16 + i * 0.05), -2.5 + i * 3.4); ctx.lineTo(len * (0.76 - i * 0.16), 0 + i * 3.4); ctx.stroke(); } }
  ctx.restore();
}
// feet at (x, y), facing right; s 1 is the game's size. Hunched, head low, hooded eye, a long shaggy beard
function drawRaven(x, y, s, P, night) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  if (night) { const g = ctx.createRadialGradient(0, -26, 8, 0, -26, 74); g.addColorStop(0, 'rgba(176,170,255,.6)'); g.addColorStop(1, 'rgba(176,170,255,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, -26, 74, 0, 7); ctx.fill(); }
  const lift = P.open * 2.5;
  ctx.strokeStyle = RV.beak; ctx.lineCap = 'round'; ctx.lineWidth = 3; // legs and talons
  for (const lx of [-3, 6]) { ctx.beginPath(); ctx.moveTo(lx, -10 - lift); ctx.lineTo(lx + 1, -1); ctx.moveTo(lx - 4, 1); ctx.lineTo(lx + 1, -1); ctx.lineTo(lx + 7, 1); ctx.stroke(); }
  ctx.translate(0, -lift);
  const fold = 2.5, up = 4.2 + P.beat * 0.5, ang = fold + (up - fold) * P.open, len = 42 + P.open * 18;
  if (P.open > 0.05) ravenWing(6, -32, ang + 0.42 * P.open, len, P.open, RV.far);
  ctx.fillStyle = RV.far; ctx.beginPath(); ctx.moveTo(-8, -22); ctx.lineTo(-41, 7); ctx.lineTo(-37, 9); ctx.lineTo(-36, 13); ctx.lineTo(-31, 11); ctx.lineTo(-28, 14); ctx.lineTo(-3, -8); ctx.closePath(); ctx.fill(); // ragged tail
  ctx.fillStyle = RV.body; // the body, high hunched shoulders
  ctx.beginPath(); ctx.moveTo(-18, -14); ctx.bezierCurveTo(-17, -34, -8, -49, 8, -49); ctx.bezierCurveTo(24, -48, 25, -30, 21, -20); ctx.quadraticCurveTo(15, -6, 0, -7); ctx.quadraticCurveTo(-13, -7, -18, -14); ctx.closePath(); ctx.fill();
  const hx = 20 + (3 - 20) * P.preen, hy = -44 + 4 * P.preen + P.preen * P.bob * 1.4, f = 1 - 2 * P.preen, tilt = 0.1 + P.preen * 0.7;
  const head = () => {
    ctx.save(); ctx.translate(hx, hy); ctx.scale(Math.abs(f) < 0.3 ? (f < 0 ? -0.3 : 0.3) : f, 1); ctx.rotate(tilt);
    ctx.fillStyle = RV.beak; ctx.beginPath(); ctx.moveTo(5, -8); ctx.quadraticCurveTo(24, -9, 33, 4.5); ctx.quadraticCurveTo(28, 2.6, 23, 3.4); ctx.lineTo(6, 6.5); ctx.closePath(); ctx.fill(); // the heavy hooked beak
    ctx.strokeStyle = '#4a4668'; ctx.lineWidth = 1.3; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(13, -4.6); ctx.quadraticCurveTo(22, -4.6, 27.5, 0); ctx.stroke();
    ctx.fillStyle = RV.body; ctx.beginPath(); // the skull and its beard of long throat feathers
    ctx.moveTo(-12, 6); ctx.quadraticCurveTo(-14, -11, 0, -12); ctx.quadraticCurveTo(9, -12, 11, -4); ctx.lineTo(11, 5);
    ctx.lineTo(13, 14); ctx.lineTo(8, 11); ctx.lineTo(8, 21); ctx.lineTo(3, 15); ctx.lineTo(0, 24); ctx.lineTo(-4, 14); ctx.lineTo(-9, 18); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = RV.glint; ctx.lineWidth = 1.1; ctx.globalAlpha = 0.8; for (const [a, b, c, d] of [[7, 9, 7.5, 17], [2, 10, 1, 20], [-3, 9, -5, 14]]) { ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke(); }
    ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(-9, -5); ctx.quadraticCurveTo(-5, -10, 2, -10); ctx.stroke(); ctx.globalAlpha = 1;
    ctx.fillStyle = '#e0ab4c'; ctx.beginPath(); ctx.arc(5, -1.6, 3.5, 0, 7); ctx.fill(); ctx.fillStyle = '#08070f'; ctx.beginPath(); ctx.arc(5.4, -1.1, 1.6, 0, 7); ctx.fill(); // the eye...
    ctx.fillStyle = RV.far; ctx.beginPath(); ctx.moveTo(-2, -2.6); ctx.quadraticCurveTo(5, -2.6, 11, -1.2); ctx.lineTo(11, -5.4); ctx.quadraticCurveTo(4, -8.6, -2, -2.6); ctx.closePath(); ctx.fill(); // ...half hidden under a heavy brow
    ctx.strokeStyle = RV.old; ctx.lineWidth = 1.5; for (const [a, b, c, d, e, g] of [[9.5, -4.6, 1, -7.6, -10, -5], [1, -4.8, -4, -4.6, -10, -1.2]]) { ctx.beginPath(); ctx.moveTo(a, b); ctx.quadraticCurveTo(c, d, e, g); ctx.stroke(); } // grey with age
    ctx.restore();
  };
  if (P.preen < 0.5) head();
  ravenWing(3, -31, ang, len, P.open, RV.wing);
  if (P.preen >= 0.5) head();
  ctx.restore();
}
// the treasure: an old bound chest with the raven's feather on its lock. Flat shapes, no outline, as the world's other things
function drawChest(x, y, s, open, t, glow = 1) {
  shadow(x, y + 1, 30 * s, 8 * s, 0.22);
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  const box = (a, b, w, h, r, c) => { ctx.fillStyle = c; ctx.beginPath(); ctx.roundRect(a, b, w, h, r); ctx.fill(); };
  const wood = '#7a4a26', lid = '#8d5930', dk = '#54301a', gold = '#e5b13a', gd = '#b98620';
  if (open) {
    box(-25, -46, 50, 25, [9, 9, 0, 0], dk); box(-21, -42, 42, 21, [6, 6, 0, 0], '#2f1a0d'); for (const bx of [-19, 12]) box(bx, -46, 7, 5, 0, gd);
    if (glow > 0) { ctx.globalAlpha = glow; const g = ctx.createRadialGradient(0, -25, 3, 0, -25, 54); g.addColorStop(0, 'rgba(255,230,150,.95)'); g.addColorStop(0.4, 'rgba(255,205,90,.4)'); g.addColorStop(1, 'rgba(255,200,80,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, -25, 54, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff3c4'; for (let i = 0; i < 6; i++) { const u = (t * 0.45 + i / 6) % 1, a = i * 2.4; ctx.globalAlpha = (1 - u) * glow; blob(Math.cos(a) * 20, -26 - u * 34, 2, 2); } ctx.globalAlpha = 1; }
  } else { box(-25, -39, 50, 18, [13, 13, 0, 0], lid); ctx.fillStyle = 'rgba(255,255,255,.12)'; blob(-9, -34, 11, 2.6); for (const bx of [-19, 12]) box(bx, -38, 7, 17, [3, 3, 0, 0], gold); }
  box(-25, -22, 50, 23, [0, 0, 3, 3], wood); box(-25, -22, 50, 3, 0, dk); box(-25, -9, 50, 2, 0, dk);
  for (const bx of [-19, 12]) box(bx, -22, 7, 23, 0, gd);
  box(-7, -26, 14, 15, 3, gold);
  ctx.fillStyle = '#1d1848'; ctx.beginPath(); ctx.ellipse(0, -18.5, 2.8, 5.8, 0.5, 0, 7); ctx.fill();
  ctx.restore();
}
// the mole, up to his chest out of his hill; look: px his snout turns aside
function moleHead(ctx, st, look = 0) {
  const P = (f, d) => { ctx.fillStyle = f; ctx.beginPath(); d(); ctx.fill(); };
  P('#4b4450', () => { ctx.moveTo(-19, 8); ctx.bezierCurveTo(-22, -28, 22, -28, 19, 8); ctx.closePath(); }); st();
  P('#f0a8a0', () => ctx.ellipse(-20, 4, 8, 6, -0.4, 0, 7)); st(2); P('#f0a8a0', () => ctx.ellipse(20, 4, 8, 6, 0.4, 0, 7)); st(2);
  P('#6a6270', () => ctx.ellipse(look * 0.7, -5, 11, 8, 0, 0, 7));
  P('#ff8f8f', () => ctx.ellipse(look, -7, 5, 4, 0, 0, 7)); st(1.8);
  P('#15101a', () => { ctx.arc(-9 + look * 0.4, -13, 2.2, 0, 7); ctx.moveTo(11 + look * 0.4, -13); ctx.arc(9 + look * 0.4, -13, 2.2, 0, 7); });
}
// The items' icons on a 64 x 64 square, middle at (0, 0), drawn on whatever context they are given (a button's or a
// menu's own canvas). `flat`: out in the world an item has no outline.
const itemArt = (ctx, flat = false) => {
  const st = (w = 2.4, c = '#2a180b') => { if (flat && c === '#2a180b') return; ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineJoin = ctx.lineCap = 'round'; ctx.stroke(); };
  const P = (f, d) => { ctx.fillStyle = f; ctx.beginPath(); d(); ctx.fill(); };
  function jar(fill, top) {
    P('rgba(214,238,240,.92)', () => ctx.roundRect(-17, -13, 34, 38, 9)); st();
    P(fill, () => ctx.roundRect(-14, top, 28, 22 - top, 7));
    P('#a8763e', () => ctx.roundRect(-14, -23, 28, 10, 3)); st();
    P('rgba(255,255,255,.65)', () => ctx.roundRect(-12, -8, 4, 21, 2));
  }
  return {
    river() {
      P('#0000', () => { ctx.moveTo(-17, -27); ctx.quadraticCurveTo(-13, -10, 0, -8); ctx.quadraticCurveTo(13, -10, 17, -27); }); st(5); st(2.4, '#c98a4a');
      P('#2f9fc4', () => { ctx.moveTo(0, -14); ctx.bezierCurveTo(26, 8, 18, 27, 0, 27); ctx.bezierCurveTo(-18, 27, -26, 8, 0, -14); }); st();
      P('#0000', () => { for (const y of [7, 15]) { ctx.moveTo(-11, y); ctx.quadraticCurveTo(-5.5, y - 6, 0, y); ctx.quadraticCurveTo(5.5, y + 6, 11, y); } }); st(3, '#d8f6ff');
    },
    fire() {
      P('#0000', () => { ctx.moveTo(-24, 24); ctx.lineTo(10, -10); }); st(7); st(3.6, '#b98548');
      P('#d0453a', () => { ctx.moveTo(-26, 14); ctx.lineTo(-15, 15); ctx.lineTo(-14, 26); ctx.lineTo(-22, 29); ctx.lineTo(-29, 22); ctx.closePath(); }); st(2);
      P('#e8551f', () => { ctx.moveTo(4, 6); ctx.bezierCurveTo(-12, -4, -4, -16, 2, -26); ctx.quadraticCurveTo(5, -19, 9, -18); ctx.quadraticCurveTo(13, -28, 26, -30); ctx.quadraticCurveTo(20, -19, 25, -12); ctx.bezierCurveTo(28, 0, 14, 12, 4, 6); }); st();
      P('#ffc23d', () => { ctx.moveTo(7, 2); ctx.bezierCurveTo(-3, -4, 3, -11, 7, -15); ctx.quadraticCurveTo(11, -11, 17, -19); ctx.bezierCurveTo(24, -4, 15, 6, 7, 2); });
      P('#fff2b8', () => ctx.ellipse(10, -5, 4, 5, 0.7, 0, 7));
    },
    duck() {
      P('#b9803f', () => { ctx.moveTo(-28, -4); ctx.quadraticCurveTo(-14, 2, -3, -2); ctx.quadraticCurveTo(-6, -24, 10, -25); ctx.quadraticCurveTo(23, -24, 20, -9); ctx.quadraticCurveTo(28, 8, 16, 18); ctx.lineTo(-16, 18); ctx.quadraticCurveTo(-28, 12, -28, -4); }); st();
      P('#2f7d44', () => { ctx.moveTo(-3, -8); ctx.quadraticCurveTo(-3, -24, 10, -25); ctx.quadraticCurveTo(22, -24, 20, -10); ctx.closePath(); }); st(2);
      P('#f0a53a', () => { ctx.moveTo(20, -18); ctx.lineTo(31, -13); ctx.lineTo(20, -10); ctx.closePath(); }); st(2);
      P('#8a5a2e', () => { ctx.moveTo(-18, 5); ctx.quadraticCurveTo(-4, -1, 10, 5); ctx.quadraticCurveTo(0, 15, -18, 5); }); st(2);
      P('#111', () => ctx.arc(12, -17, 2.4, 0, 7));
      P('#0000', () => { ctx.moveTo(-28, 25); ctx.quadraticCurveTo(-18, 19, -9, 25); ctx.quadraticCurveTo(0, 30, 9, 25); ctx.quadraticCurveTo(18, 19, 28, 25); }); if (!flat) st(3, '#7cc6e8');
    },
    termite() {
      jar('#c89a62', 12);
      for (const [x, y, a] of [[-4, 2, 0.4], [7, 9, -0.7], [-6, 17, -0.2], [7, -4, 1.1]]) { ctx.save(); ctx.translate(x, y); ctx.rotate(a);
        P('#0000', () => { for (const k of [-3, 0, 3]) { ctx.moveTo(k, -4); ctx.lineTo(k, 4); } }); st(1.2, '#54301a');
        P('#f4e3bd', () => ctx.ellipse(-3, 0, 4.6, 2.9, 0, 0, 7)); st(1.2, '#54301a'); P('#c0562b', () => ctx.arc(3.4, 0, 2.6, 0, 7)); st(1.2, '#54301a'); ctx.restore(); }
    },
    whistle() {
      P('#d8cbb0', () => { ctx.moveTo(-17, -13); ctx.quadraticCurveTo(-14, -26, 3, -26); ctx.quadraticCurveTo(24, -25, 23, -4); ctx.quadraticCurveTo(23, 6, 16, 10); ctx.lineTo(15, 21); ctx.lineTo(-7, 21); ctx.lineTo(-8, 11); ctx.quadraticCurveTo(-18, 6, -17, -13); }); st();
      P('#a5673f', () => ctx.roundRect(-30, -21, 17, 9, 3)); st(2);
      P('#2b1a10', () => { ctx.ellipse(-5, -3, 5, 6, 0.2, 0, 7); ctx.moveTo(18, -3); ctx.ellipse(12, -3, 5, 6, -0.2, 0, 7); ctx.moveTo(3.5, 4); ctx.lineTo(0, 10); ctx.lineTo(7, 10); });
      P('#0000', () => { ctx.moveTo(-5, 14.5); ctx.lineTo(14, 14.5); for (const x of [-1, 4, 9]) { ctx.moveTo(x, 11.5); ctx.lineTo(x, 20); } }); st(1.7);
      P('#0000', () => { ctx.moveTo(-8, -15); ctx.lineTo(-2, -19); ctx.lineTo(4, -15); ctx.lineTo(10, -19); ctx.lineTo(16, -15); }); st(2.6, '#2f9a8a');
      P('#c0392b', () => { ctx.arc(-5, -3, 1.8, 0, 7); ctx.moveTo(14, -3); ctx.arc(12, -3, 1.8, 0, 7); });
    },
    wasp() {
      jar('#f0a92a', 4);
      P('rgba(255,255,255,.9)', () => { ctx.ellipse(-3, -6, 4, 7, -0.6, 0, 7); ctx.moveTo(9, -6); ctx.ellipse(5, -6, 4, 7, 0.6, 0, 7); }); st(1.2);
      P('#ffd400', () => ctx.ellipse(1, 6, 7, 10, 0, 0, 7)); st(1.8);
      P('#1a1a1a', () => { ctx.rect(-5.4, 3, 12.8, 3); ctx.rect(-5, 9, 12, 3); });
      P('#1a1a1a', () => ctx.arc(1, -4, 4.4, 0, 7));
      P('#ffe680', () => { ctx.moveTo(-4, -7); ctx.lineTo(-5, -13); ctx.lineTo(-1.5, -10.4); ctx.lineTo(1, -14.5); ctx.lineTo(3.5, -10.4); ctx.lineTo(7, -13); ctx.lineTo(6, -7); ctx.closePath(); }); st(1.2);
    },
    frost() {
      P('#7a5a3a', () => { ctx.moveTo(-15, 17); ctx.lineTo(15, 17); ctx.lineTo(20, 28); ctx.lineTo(-20, 28); ctx.closePath(); }); st();
      const g = ctx.createRadialGradient(-7, -12, 2, 0, -3, 25); g.addColorStop(0, '#fff'); g.addColorStop(0.45, '#a9e2fb'); g.addColorStop(1, '#4a9fdc'); P(g, () => ctx.arc(0, -4, 23, 0, 7)); st();
      P('#0000', () => { for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + Math.PI / 6, c = Math.cos(a), s = Math.sin(a); ctx.moveTo(0, -4); ctx.lineTo(c * 15, -4 + s * 15); for (const k of [-1, 1]) { ctx.moveTo(c * 9, -4 + s * 9); ctx.lineTo(c * 9 + Math.cos(a + k * 0.8) * 5, -4 + s * 9 + Math.sin(a + k * 0.8) * 5); } } }); st(4, '#2f78b5'); st(2, '#fff');
    },
    shadow() {
      const g = ctx.createRadialGradient(0, 5, 4, 0, 5, 32); g.addColorStop(0, 'rgba(120,80,210,.85)'); g.addColorStop(1, 'rgba(60,30,120,0)'); P(g, () => ctx.arc(0, 5, 32, 0, 7));
      P('#0000', () => ctx.arc(0, -19, 8, Math.PI, 0)); st(5.4); st(2.4, '#8d8598');
      P('#8a62e0', () => ctx.roundRect(-13, -9, 26, 28, 4)); st();
      P('#1c1430', () => { ctx.moveTo(0, -7); ctx.bezierCurveTo(12, 4, 9, 17, 0, 17); ctx.bezierCurveTo(-9, 17, -12, 4, 0, -7); });
      P('#4e4560', () => { ctx.moveTo(-9, -19); ctx.lineTo(9, -19); ctx.lineTo(17, -8); ctx.lineTo(-17, -8); ctx.closePath(); }); st();
      P('#4e4560', () => ctx.roundRect(-17, 18, 34, 8, 3)); st();
      P('#0000', () => { ctx.moveTo(-13, -8); ctx.lineTo(-13, 18); ctx.moveTo(13, -8); ctx.lineTo(13, 18); }); st(3.4, '#4e4560');
    },
    basket() {
      for (const [x, y] of [[-10, -13], [9, -14], [0, -19]]) { P('#8a5a2e', () => ctx.roundRect(x - 9, y - 8, 18, 22, 5)); st(2); P('#e8c48a', () => ctx.ellipse(x, y - 7, 8.5, 5, 0, 0, 7)); st(2); P('#0000', () => ctx.ellipse(x, y - 7, 4, 2.2, 0, 0, 7)); st(1.5, '#a8763e'); }
      P('#c98f4a', () => { ctx.moveTo(-27, -5); ctx.lineTo(27, -5); ctx.quadraticCurveTo(25, 26, 15, 27); ctx.lineTo(-15, 27); ctx.quadraticCurveTo(-25, 26, -27, -5); }); st();
      P('#0000', () => { for (const [y, w] of [[5, 24], [13, 22], [20, 18]]) { ctx.moveTo(-w, y); ctx.lineTo(w, y); } for (const x of [-15, -5, 5, 15]) { ctx.moveTo(x * 1.1, -2); ctx.lineTo(x * 0.85, 25); } }); st(2, '#93602b');
      P('#e0ac66', () => ctx.roundRect(-30, -10, 60, 9, 4)); st();
    },
    horn() {
      P('#efe0bd', () => { ctx.moveTo(-27, -21); ctx.bezierCurveTo(-34, 12, -6, 30, 13, 9); ctx.quadraticCurveTo(18, 3, 19, -5); ctx.lineTo(5, -13); ctx.bezierCurveTo(1, 5, -17, 4, -20, -22); ctx.closePath(); }); st();
      P('#8a5a2e', () => ctx.ellipse(13, -11, 16, 8, 0.5, 0, 7)); st(); P('#3b2412', () => ctx.ellipse(13.5, -12, 11, 4.6, 0.5, 0, 7));
      P('#d9a02e', () => { ctx.moveTo(-23, 7); ctx.lineTo(-13, 0); ctx.lineTo(-9, 5); ctx.lineTo(-18, 14); ctx.closePath(); }); st(2);
      P('#d9a02e', () => ctx.roundRect(-29, -26, 11, 7, 2)); st(2);
      if (!flat) { P('#0000', () => { ctx.moveTo(17, -25); ctx.lineTo(19, -31); ctx.moveTo(26, -20); ctx.lineTo(31, -25); ctx.moveTo(30, -9); ctx.lineTo(35 - 3, -9); }); st(3, '#ffb03c'); }
    },
    mole() {
      moleHead(ctx, st);
      P('#8a5c36', () => { ctx.moveTo(-31, 27); ctx.quadraticCurveTo(-25, 7, -12, 9); ctx.quadraticCurveTo(0, 14, 12, 9); ctx.quadraticCurveTo(25, 7, 31, 27); ctx.closePath(); }); st();
      P('#b07a48', () => { for (const [x, y, q] of [[-18, 17, 3], [-4, 21, 2.4], [9, 17, 3], [20, 22, 2.4]]) { ctx.moveTo(x + q, y); ctx.arc(x, y, q, 0, 7); } });
    },
    lantern() {
      const g = ctx.createRadialGradient(0, 5, 4, 0, 5, 32); g.addColorStop(0, 'rgba(110,255,195,.8)'); g.addColorStop(1, 'rgba(40,200,140,0)'); P(g, () => ctx.arc(0, 5, 32, 0, 7));
      P('#0000', () => ctx.arc(0, -19, 8, Math.PI, 0)); st(5.4); st(2.4, '#c9a24a');
      P('#1d5c4a', () => ctx.roundRect(-14, -9, 28, 28, 7)); st();
      P('#e6fff4', () => { ctx.moveTo(-9, 17); ctx.lineTo(-9, 3); ctx.bezierCurveTo(-9, -9, 9, -9, 9, 3); ctx.lineTo(9, 17); ctx.lineTo(4.5, 13); ctx.lineTo(0, 17); ctx.lineTo(-4.5, 13); ctx.closePath(); }); // a little ghost
      P('#123a2f', () => { ctx.ellipse(-3.4, 3, 1.9, 2.6, 0, 0, 7); ctx.moveTo(5.3, 3); ctx.ellipse(3.4, 3, 1.9, 2.6, 0, 0, 7); });
      P('#c9a24a', () => { ctx.moveTo(-8, -19); ctx.lineTo(8, -19); ctx.lineTo(17, -8); ctx.lineTo(-17, -8); ctx.closePath(); }); st();
      P('#c9a24a', () => ctx.roundRect(-17, 18, 34, 8, 3)); st();
    },
  };
};

const RAVEN_POSE_OFF = 1.3; // so no two ravens move together
function drawRavenPlace(r) {
  shadow(r.x, r.y + 2, 24, 7, 0.22);
  drawRavenTree(r.x, r.y);
  if (!ravenGone(r)) drawRaven(r.x + RT_PERCH[0], r.y + RT_PERCH[1], 1, ravenPose(now + r.i * RAVEN_POSE_OFF), darkness() > 0.3);
}
const RAVEN_FLY = 3; // seconds: once fed he beats his wings and is gone, up and away to the right
function drawRavenFlight(r) {
  const u = (now - r.fly) / RAVEN_FLY, x = r.x + RT_PERCH[0] + 620 * u * u + 40 * u, y = r.y + RT_PERCH[1] - 420 * u * u - 60 * u;
  ctx.save(); ctx.globalAlpha = Math.min(1, (1 - u) * 3);
  drawRaven(x, y, 1, { open: Math.min(1, u * 8), beat: Math.sin(now * 15), preen: 0, bob: 0 }, darkness() > 0.3);
  ctx.restore();
}
// The dragons, from above: heading +x, one body for both (the kind's colours and size). open: 0 wings half folded on
// the ground, 1 spread in flight; flap -1 to 1.
function drawDragon(w, K, st, b, coat, open = 0, flap = 0) {
  if (!open) shadow(-6, 10, 58, 22, 0.24);
  ctx.save(); ctx.translate(0, -8); ctx.rotate(w.a); ctx.lineCap = ctx.lineJoin = 'round';
  const red = w.sp === 'dragon', web = red ? '#e0563a' : '#ffb14a', tw = Math.sin(w.walk * 0.4 + now * 1.6) * 9;
  ctx.strokeStyle = coat; // tail, thinning to a spade
  let px = -22, py = 0; for (let i = 1; i <= 7; i++) { const u = i / 7, x = -22 - 52 * u, y = tw * u * u * Math.cos(u * 2); ctx.lineWidth = 15 * (1 - u) + 3.5; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(x, y); ctx.stroke(); px = x; py = y; }
  ctx.fillStyle = K.dark; ctx.beginPath(); ctx.moveTo(px - 15, py); ctx.lineTo(px + 1, py - 8); ctx.lineTo(px - 3, py); ctx.lineTo(px + 1, py + 8); ctx.closePath(); ctx.fill();
  for (const [lx, m] of [[-16, 1], [14, -1]]) for (const q of [-1, 1]) { const x = lx + st * m * q; ctx.fillStyle = K.mid; blob(x, q * 14, 8, 5); ctx.fillStyle = K.tip; for (const c of [-3, 0, 3]) blob(x + 8, q * 14 + c, 2.4, 1.2); }
  const span = (40 + 42 * open) * (1 - 0.3 * Math.max(0, flap) * open), back = open ? -14 : -30; // wings
  for (const q of [-1, 1]) {
    const W1 = [14 + 8 * open, q * span * 0.62], W2 = [back - 6, q * span], W3 = [back - 16, q * span * 0.6], W4 = [back + 4, q * 9];
    ctx.fillStyle = web; ctx.beginPath(); ctx.moveTo(10, q * 7); ctx.lineTo(...W1); ctx.lineTo(...W2);
    ctx.quadraticCurveTo(back + 2, q * span * 0.76, ...W3); ctx.quadraticCurveTo(back + 4, q * span * 0.36, ...W4); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = K.mid; ctx.lineWidth = 2.6; for (const e of [W2, W3, W4]) { ctx.beginPath(); ctx.moveTo(...W1); ctx.lineTo(...e); ctx.stroke(); }
    ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(8, q * 6); ctx.lineTo(...W1); ctx.stroke();
    ctx.fillStyle = K.tip; blob(W1[0] + 3, W1[1], 3.4, 1.8);
  }
  const hx = 42 + b; // body, neck, head
  ctx.strokeStyle = coat; ctx.lineWidth = 14; ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(hx - 6, 0); ctx.stroke();
  ctx.fillStyle = coat; blob(-4, 0, 27, 13.5);
  ctx.fillStyle = 'rgba(255,255,255,.1)'; blob(-2, -5, 20, 4);
  ctx.fillStyle = K.dark; for (let i = 0; i < 8; i++) { const x = 30 - i * 8, z = 3.4 + 2.2 * Math.sin((i + 1) / 9 * Math.PI); ctx.beginPath(); ctx.moveTo(x + 3, -z * 0.75); ctx.lineTo(x - 6, 0); ctx.lineTo(x + 3, z * 0.75); ctx.closePath(); ctx.fill(); }
  ctx.strokeStyle = K.tip; for (const q of [-1, 1]) { ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(hx - 3, q * 7); ctx.quadraticCurveTo(hx - 11, q * 13, hx - 21, q * 11); ctx.stroke(); } // horns
  ctx.fillStyle = coat; blob(hx, 0, 11.5, 9.5); blob(hx + 9, 0, 9, 6.4);
  ctx.fillStyle = K.mid; for (const q of [-1, 1]) blob(hx + 3, q * 6.4, 5.5, 2, q * 0.35); // brows
  ctx.fillStyle = '#ffe14d'; for (const q of [-1, 1]) blob(hx + 5, q * 4.6, 2.6, 1.5, q * 0.5);
  ctx.fillStyle = '#1a0808'; for (const q of [-1, 1]) { blob(hx + 5.6, q * 4.6, 0.9, 1.3); blob(hx + 15, q * 2.4, 1.2, 1); }
  if (w.bite > 0.3) { ctx.fillStyle = red ? '#ffb52e' : '#fff'; blob(hx + 18, 0, 4.5, 4); }
  ctx.restore();
}
function drawFlights() {
  for (const f of flights) {
    const u = Math.max(0, Math.min(1, (now - f.t0) / f.dur)), alt = f.up ? u * u : (1 - u) ** 1.7, w = f.w, K = WILD[w.sp].kinds[0], sc = K.sc * (w.sc || 1);
    const sh = sc * (1.5 - 0.7 * alt); shadow(w.x, w.y + 6, 62 * sh, 30 * sh, 0.34 * (1 - alt) + 0.03);
    if (!f.up && now < f.t0) continue;
    ctx.save(); ctx.globalAlpha = f.up ? Math.min(1, (1 - u) * 5) : Math.min(1, u * 6);
    ctx.translate(w.x + f.dx * alt, w.y - DRAGON_SKY * alt); ctx.scale(sc * (1 + alt * 0.5), sc * (1 + alt * 0.5));
    const a = f.up ? Math.atan2(-DRAGON_SKY, f.dx) : Math.atan2(DRAGON_SKY, -f.dx), k = f.up ? Math.min(1, u * 5) : Math.min(1, (1 - u) * 5); // turns to his prey as he lands
    drawDragon({ ...w, a: w.a + angTo(w.a, a) * k, bite: 0 }, K, 0, 0, K.coat, Math.max(0.05, k), Math.sin(now * (w.sp === 'dragon' ? 9 : 14) + w.ph));
    ctx.restore();
  }
}
function huntSprites(sprites) {
  for (const r of RAVENS) if (r.x && onScreen(r.x, r.y, 220)) sprites.push({ x: r.x, y: r.y, f: () => drawRavenPlace(r) });
  for (const t of hunt.found) if (onScreen(t.x, t.y, 120)) sprites.push({ x: t.x, y: t.y, f: () => { // the lid's glow fades once it's open
    drawChest(t.x, t.y, 1, t.open, now, t.open ? Math.max(0, 1 - (now - t.openT) / 6) : 0);
  } });
}
const huntOver = () => { drawFlights(); for (const r of RAVENS) if (r.fly >= 0 && now - r.fly < RAVEN_FLY) drawRavenFlight(r); };
// The raven's own arrow (the owner's: "a raven indicator when the player is nearby. Not too far"): obsidian, with him
// beside the distance. Only for the nearest unfed one within RAVEN_SEE metres and off screen; treasures have none.
function drawRavenArrow() {
  if (!state.ventured) return;
  let r = null, best = RAVEN_SEE / M_PER_CELL * CELL;
  for (const q of RAVENS) if (!ravenGone(q)) { const d = Math.hypot(q.x - player.x, q.y - player.y); if (d < best) { best = d; r = q; } }
  if (!r || (Math.abs(r.x - viewX()) < VW() / 2 && Math.abs(r.y - player.y) < VH() / 2)) return;
  const a = Math.atan2(r.y - player.y, r.x - viewX()), R = Math.min(W / 2 - 40, H / 2 - 40), p = 1 + Math.sin(now * 3) * 0.06, tx = Math.round(best / CELL * M_PER_CELL) + 'm';
  ctx.save(); ctx.translate(W / 2 + Math.cos(a) * R, H / 2 + Math.sin(a) * R);
  ctx.save(); ctx.rotate(a); ctx.scale(p, p); ctx.fillStyle = '#1d1848'; ctx.strokeStyle = '#fff3dc'; ctx.lineWidth = 3.5; ctx.beginPath(); ctx.moveTo(18, 0); ctx.lineTo(-10, -12); ctx.lineTo(-5, 0); ctx.lineTo(-10, 12); ctx.closePath(); ctx.stroke(); ctx.fill(); ctx.restore();
  drawRaven(-16, 40, 0.42, ravenPose(0, 'still')); ctx.font = '800 13px Rubik, sans-serif'; ctx.textAlign = 'left'; ctx.lineWidth = 3.5; ctx.strokeStyle = '#241c38'; outText(tx, 2, 37, '#fff3dc');
  ctx.restore();
}
// ---------- the marks on the map ----------
// The owner's, 2026-12-30: small, and general, one icon a kind of place, never which one it is (which animal, which
// item, which event). The same list on the map and the minimap: every raven and animal friend's place from
// the moment you venture forth (the owner's), until fed or freed; treasures a raven marked, until opened; the mercenaries' camps; the event under way.
const MARK_SC = 0.62, MARK_MINI = 0.4; // of a disc 14 px round
function mapMarks() {
  const out = [];
  if (!state.ventured) return out; // (a clean map while the safe zone stands)
  for (const q of MERCS) if (q.x) out.push({ kind: 'merc', x: q.x, y: q.y, done: band.have.includes(q.id) });
  for (const r of RAVENS) if (r.x && !ravenGone(r)) out.push({ kind: 'raven', x: r.x, y: r.y });
  for (const q of RESCUES) if (q.x && !helped(q)) out.push({ kind: 'friend', x: q.x, y: q.y });
  for (const t of hunt.found) if (!t.open) out.push({ kind: 'treasure', x: t.x, y: t.y });
  const e = eventMark(); if (e) out.push({ kind: 'event', x: e.x, y: e.y });
  return out;
}
const MARK_BG = { raven: '#cfc8ff', friend: '#7fbf6a', treasure: '#1d1848', event: '#e8662e' };
function mapMark(c, x, y, s, q) { // c: the map's or the minimap's context
  if (q.kind === 'merc') { mercMark(c, x, y, s, q.done); return; }
  const oval = (px, py, rx, ry, a = 0) => { c.beginPath(); c.ellipse(px, py, rx, ry, a, 0, 7); c.fill(); };
  c.save(); c.translate(x, y); c.scale(s, s); c.lineJoin = 'round';
  c.beginPath(); c.arc(0, 0, 14, 0, 7); c.fillStyle = MARK_BG[q.kind]; c.fill(); c.strokeStyle = '#3b2412'; c.lineWidth = 2.6; c.stroke();
  if (q.kind === 'raven') { // a black bird, side on
    c.fillStyle = '#1b1626';
    c.beginPath(); c.moveTo(-11, 7); c.lineTo(-3, -3); c.quadraticCurveTo(0, -9, 5, -8.5); c.quadraticCurveTo(8, -8, 8.4, -5.4); c.lineTo(12, -3.4); c.lineTo(7.6, -2.6); c.quadraticCurveTo(7.6, 6, -1, 6.4); c.closePath(); c.fill();
    c.fillRect(0, 5, 1.8, 5); c.fillRect(3.4, 4, 1.8, 6);
  } else if (q.kind === 'friend') { // a paw print
    c.fillStyle = '#fffbe8'; oval(0, 4.2, 5.8, 4.8);
    oval(-7.6, -0.6, 2.4, 3.2, -0.5); oval(-2.9, -5.6, 2.5, 3.5, -0.15); oval(2.9, -5.6, 2.5, 3.5, 0.15); oval(7.6, -0.6, 2.4, 3.2, 0.5);
  } else if (q.kind === 'treasure') { // a chest
    c.fillStyle = '#ffd98a'; c.beginPath(); c.roundRect(-8.5, -7.5, 17, 6.5, [5, 5, 0, 0]); c.fill(); c.fillRect(-8.5, 0.6, 17, 7.4);
    c.fillStyle = '#1d1848'; c.fillRect(-2.6, -2.6, 5.2, 6.4); c.fillStyle = '#ffd98a'; c.fillRect(-1.2, -1.2, 2.4, 3.4);
  } else { // an event: !
    c.fillStyle = '#fffbe8'; c.beginPath(); c.moveTo(-3, -9.5); c.lineTo(3, -9.5); c.lineTo(1.8, 2.6); c.lineTo(-1.8, 2.6); c.closePath(); c.fill(); oval(0, 7, 2.6, 2.6);
  }
  c.restore();
}

// ---------- the god's-eye view ----------
// ?godview (the owner's, 2026-12-21: "scan the whole map, no beaver, but from the view that the player would have"):
// the camera is the player's position, moved freely through anything; update() never runs, so nothing spawns, moves
// or is saved, and it is always day. Drag (mouse or finger) or WASD / arrow keys to move, Shift to go faster, the
// wheel or − / + to zoom out and in, 🏠 to go back to the start, M or 🗺️ for the map. A corner readout gives the
// distance from the start, the threat and the land under the middle of the screen.
const GOD_SPEED = 900, GOD_FAST = 3, GOD_ZOOMS = [ZOOM0, 0.6, 0.45, 0.33, 0.25, 0.18, 0.13, 0.09, 0.06, 0.04, 0.027, 0.018, 0.012], GOD_LIVE = 4; // screen px/s; the zoom steps (the first is the game's), those past GOD_LIVE drawn from tiles
let godZi = 0, godDrag = null, $godTx = null;
// the build's time, on the readout, so an old cached copy can be told from the new one; ?at=x,y (metres) opens at a place, zoomed out
const GOD_VER = new Date(BUILD * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const godKeys = {};
function godZoom(step) {
  godZi = Math.max(0, Math.min(GOD_ZOOMS.length - 1, godZi + step)); ZOOM = GOD_ZOOMS[godZi];
  $('godZ').textContent = Math.round(ZOOM / GOD_ZOOMS[0] * 100) + '%';
}
// Far out there are too many trees to draw every frame, so the land is drawn once in squares of GOD_TILE cells with
// the game's own draw(), kept, and laid out each frame. The middle of the screen fills in first; until a square is
// ready it shows as plain ground, or as it looked at the last zoom.
const GOD_TILE = 32, GOD_TILE_PX = 24e6; // cells a side; the most canvas pixels kept
const godTiles = new Map(); // 'x,y' → {cv, zi}
let godTiling = false, godTilePx = 0;
function godTile(tx, ty) {
  const S = GOD_TILE * CELL, n = Math.max(1, Math.round(S * ZOOM * DPR)), was = [player.x, player.y, W, H, ZOOM];
  godTiling = true; W = H = n / DPR; ZOOM = W / S; player.x = (tx + 0.5) * S; player.y = (ty + 0.5) * S;
  try { draw(); } finally { godTiling = false; [player.x, player.y, W, H, ZOOM] = was; }
  const c = document.createElement('canvas'); c.width = c.height = n;
  c.getContext('2d').drawImage(cv, 0, 0, n, n, 0, 0, n, n); // (drawn in the screen's corner; the frame then covers it)
  const key = tx + ',' + ty, old = godTiles.get(key);
  if (old) { godTilePx -= old.cv.width ** 2; godTiles.delete(key); }
  godTiles.set(key, { cv: c, zi: godZi }); godTilePx += n * n;
}
function godDraw() {
  if (godZi <= GOD_LIVE) { draw(); return; }
  const S = GOD_TILE * CELL, x0 = player.x - VW() / 2, y0 = player.y - VH() / 2, show = [], z = ZOOM * DPR;
  for (let ty = Math.floor(y0 / S); ty * S < y0 + VH(); ty++) for (let tx = Math.floor(x0 / S); tx * S < x0 + VW(); tx++) show.push([tx, ty, Math.hypot((tx + 0.5) * S - player.x, (ty + 0.5) * S - player.y)]);
  const todo = show.filter(([tx, ty]) => { const t = godTiles.get(tx + ',' + ty); return !t || t.zi !== godZi; }).sort((a, b) => a[2] - b[2]);
  for (const t0 = performance.now(); todo.length && performance.now() - t0 < 14;) { const [tx, ty] = todo.shift(); godTile(tx, ty); }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  for (const [tx, ty] of show) {
    const t = godTiles.get(tx + ',' + ty), l = Math.round((tx * S - x0) * z), u = Math.round((ty * S - y0) * z), w = Math.round(((tx + 1) * S - x0) * z) - l, h = Math.round(((ty + 1) * S - y0) * z) - u;
    if (t) ctx.drawImage(t.cv, l, u, w, h);
    else { ctx.fillStyle = groundCol((tx + 0.5) * GOD_TILE, (ty + 0.5) * GOD_TILE); ctx.fillRect(l, u, w, h); }
  }
  if (godTilePx > GOD_TILE_PX) { // too many kept: let go of those off screen, the oldest first
    const on = new Set(show.map(q => q[0] + ',' + q[1]));
    for (const [k, t] of godTiles) { if (godTilePx <= GOD_TILE_PX) break; if (!on.has(k)) { godTilePx -= t.cv.width ** 2; godTiles.delete(k); } }
  }
  ctx.setTransform(z, 0, 0, z, -x0 * z, -y0 * z);
  drawThreatRings();
}
// Every raven (a disc with his threat's number) and every treasure (its item), the same size at any zoom. Tap a raven
// for the two treasures he could show and how far each is; ❓ hides them all. Where they are before any save's dams.
let godMarks = true, godPick = -1, godSpots = null, godIcons = null;
const godXY = p => [(p.x - player.x) * ZOOM + W / 2, (p.y - player.y) * ZOOM + H / 2];
function godMarkers() {
  if (!godMarks) return;
  if (!godSpots) godSpots = ITEMS.map((q, i) => { const [cx, cy] = treasureSite(i); return { x: (cx + 0.5) * CELL, y: (cy + 0.5) * CELL }; });
  godIcons = godIcons || itemArt(ctx);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.lineJoin = 'round'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const rv = RAVENS[godPick], his = rv ? ITEMS.map((q, i) => i).filter(i => ITEMS[i].th === rv.th + RAVEN_FAR && ITEMS[i].bi !== rv.bi) : [];
  for (const i of his) {
    const [ax, ay] = godXY(rv), [bx, by] = godXY(godSpots[i]);
    ctx.setLineDash([9, 7]); for (const [w, c] of [[6, '#3b2412'], [3, '#ffd98a']]) { ctx.lineWidth = w; ctx.strokeStyle = c; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); }
    ctx.setLineDash([]);
  }
  const disc = (x, y, R, f, st) => { ctx.fillStyle = f; ctx.strokeStyle = st; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x, y, R, 0, 7); ctx.fill(); ctx.stroke(); };
  ITEMS.forEach((q, i) => {
    const [x, y] = godXY(godSpots[i]); if (x < -80 || y < -40 || x > W + 80 || y > H + 40) return;
    ctx.globalAlpha = rv && !his.includes(i) ? 0.4 : 1;
    disc(x, y, 16, '#fff3dc', his.includes(i) ? '#e09a1c' : '#3b2412');
    ctx.save(); ctx.translate(x, y); ctx.scale(0.36, 0.36); godIcons[q.id](); ctx.restore();
    ctx.font = '700 12px Rubik, sans-serif'; ctx.lineWidth = 4; ctx.strokeStyle = '#3b2412';
    const up = RAVENS.some(r => { const [a, b] = godXY(r); return Math.abs(a - x) < 65 && b - y > 4 && b - y < 44; }) ? -1 : 1; // (the name goes above when a raven's disc would cover it)
    outText(q.nm, x, y + 26 * up, '#fff3dc');
    if (his.includes(i)) outText(Math.round(Math.hypot(rv.x - godSpots[i].x, rv.y - godSpots[i].y) / CELL * M_PER_CELL).toLocaleString() + ' m', x, y + 41 * up, '#ffd98a');
    ctx.globalAlpha = 1;
  });
  for (const q of RESCUES) { const [x, y] = godXY(q); cageMark(ctx, x, y, 1.1, q); }
  if (MERCS_ON) for (const q of MERCS) { const [x, y] = godXY(q); mercMark(ctx, x, y, 1.1); }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const r of RAVENS) {
    const [x, y] = godXY(r);
    disc(x, y, 12, '#2b2560', r === rv ? '#ffd98a' : '#cfc8ff');
    ctx.font = '700 14px Rubik, sans-serif'; ctx.fillStyle = '#fff'; ctx.fillText(r.th, x, y + 1);
  }
}
function godTap(x, y) { // a tap: the raven under it, or none
  let best = -1, bd = 26;
  if (godMarks) for (const r of RAVENS) { const [a, b] = godXY(r), d = Math.hypot(a - x, b - y); if (d < bd) { bd = d; best = r.i; } }
  godPick = best === godPick ? -1 : best;
}
function godStart() {
  state.ventured = true; // no safe-zone ring, and the threat reads as it does once ventured
  document.body.classList.add('god');
  const st = document.createElement('style');
  st.textContent = `body.god > *:not(#c):not(#map):not(#shade):not(#help):not(#godUi):not(script) { display: none !important; }
#godUi { position: fixed; left: 8px; top: 8px; z-index: 20; display: flex; flex-direction: column; align-items: flex-start; gap: 6px;
  font: 800 15px var(--hud, sans-serif); color: #fff3dc; pointer-events: none; }
#godTx { background: rgba(59,36,18,.72); padding: 8px 11px; border-radius: 12px; line-height: 1.35; font-variant-numeric: tabular-nums; }
#godBtns { display: flex; gap: 6px; pointer-events: auto; }
#godBtns button { min-width: 48px; height: 48px; border-radius: 12px; border: 2.5px solid #3b2412; background: #8a5a2e; color: #fff3dc;
  font: 900 20px sans-serif; box-shadow: 0 4px 0 #3b2412; touch-action: manipulation; cursor: pointer; }
body.god #map:not(.hidden) ~ #godUi, body.god #help:not(.hidden) ~ #godUi { display: none; }
#godZ { align-self: center; background: rgba(59,36,18,.72); padding: 4px 8px; border-radius: 10px; font-size: 13px; }`;
  document.head.appendChild(st);
  const ui = document.createElement('div'); ui.id = 'godUi';
  ui.innerHTML = `<div id="godTx"></div><div id="godBtns"><button id="godOut" aria-label="Zoom out">−</button><button id="godIn" aria-label="Zoom in">+</button>` +
    `<button id="godHome" aria-label="Back to the start">🏠</button><button id="godMap" aria-label="Map">🗺️</button><button id="godMk" aria-label="Show or hide ravens and treasures">❓</button><button id="godWalk" aria-label="Walk here with a beaver family">🦫</button><span id="godZ">100%</span></div>`;
  document.body.appendChild(ui); $godTx = $('godTx');
  const at = (new URLSearchParams(location.search).get('at') || '').split(',').map(Number);
  if (at.length === 2 && at.every(Number.isFinite)) { player.x = at[0] / M_PER_CELL * CELL; player.y = at[1] / M_PER_CELL * CELL; godZoom(GOD_LIVE); }
  $('godOut').onclick = () => godZoom(1); $('godIn').onclick = () => godZoom(-1);
  $('godHome').onclick = () => { player.x = 0; player.y = 0; };
  $('godMap').onclick = () => setMap(true);
  $('godWalk').onclick = () => goView('walk');
  $('godMk').onclick = () => { godMarks = !godMarks; godPick = -1; $('godMk').style.opacity = godMarks ? 1 : 0.5; };
  // keys: ours, ahead of the game's handler, so no hotkey buys, builds or opens anything (M and Esc still reach the map)
  addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if (k === 'm' || k === 'escape') return;
    godKeys[k] = true; e.stopImmediatePropagation();
    if (k === '-' || k === '_') godZoom(1); else if (k === '=' || k === '+') godZoom(-1);
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  }, true);
  addEventListener('keyup', e => { godKeys[e.key.toLowerCase()] = false; }, true);
  addEventListener('blur', () => { for (const k in godKeys) godKeys[k] = false; });
  // drag the land: ahead of the game's joystick and taps, which never see the canvas here
  cv.addEventListener('pointerdown', e => {
    e.stopImmediatePropagation(); e.preventDefault();
    if (godDrag) return;
    godDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, tap: true };
    try { cv.setPointerCapture(e.pointerId); } catch (err) {}
  }, true);
  cv.addEventListener('pointermove', e => {
    e.stopImmediatePropagation();
    if (!godDrag || e.pointerId !== godDrag.id) return;
    if (Math.hypot(e.clientX - godDrag.x0, e.clientY - godDrag.y0) > 8) godDrag.tap = false;
    player.x -= (e.clientX - godDrag.x) / ZOOM; player.y -= (e.clientY - godDrag.y) / ZOOM;
    godDrag.x = e.clientX; godDrag.y = e.clientY;
  }, true);
  const end = e => { e.stopImmediatePropagation(); if (godDrag && e.pointerId === godDrag.id) { if (godDrag.tap && e.type === 'pointerup') godTap(e.clientX, e.clientY); godDrag = null; } };
  cv.addEventListener('pointerup', end, true); cv.addEventListener('pointercancel', end, true);
  let wheelT = 0; // one step at a time: a trackpad sends dozens of wheel events a swipe
  cv.addEventListener('wheel', e => { e.preventDefault(); if (e.deltaY && e.timeStamp - wheelT > 120) { wheelT = e.timeStamp; godZoom(e.deltaY > 0 ? 1 : -1); } }, { passive: false });
}
// ---------- the walk test ----------
// ?walk&at=x,y (metres): the real game with a small family set down anywhere, to try the land on foot (the owner's:
// "I need to be able to test. Right now I can't in godview"). God view's 🦫 opens it where you are looking and its 👁️ goes back.
// Your save is neither read nor written, it stays day, nobody can be hurt and there are no enemies unless 🐺 is on.
// N, W and S set you at the foot of a hill of that land, the next one at each tap.
const WALK_FAM = { worker: 3, warrior: 3, archer: 3, demo: 1 }, WALK_WOOD = 5000;
let walkFoes = false;
function goView(mode) { // god view or the walk test, at this same place
  const q = new URLSearchParams(location.search), m = v => Math.round(v / CELL * M_PER_CELL);
  const keep = [...q].filter(([k]) => !['godview', 'walk', 'at'].includes(k)).map(([k, v]) => `&${k}=${v}`).join('');
  location.href = `${location.pathname}?${mode}&at=${m(player.x)},${m(player.y)}${keep}`;
}
function walkTo(x, y) {
  [player.x, player.y] = openSpot(x, y);
  buddies.forEach((b, i) => { [b.x, b.y] = openSpot(player.x + Math.cos(i * 2.4) * (40 + i * 5), player.y + Math.sin(i * 2.4) * (40 + i * 5)); b.target = null; b.hauling = b.back = false; });
}
const walkHills = {}, walkNext = {};
function walkHill(land) { // the barest hills from 120 to 600 m out, in turn
  const T = HILL[land].tile, K = Math.ceil(200 / T);
  if (!walkHills[land]) {
    const L = walkHills[land] = []; walkNext[land] = 0;
    for (let y = -K; y < K; y++) for (let x = -K; x < K; x++) { const h = hillIn(land, x, y); if (h && Math.hypot(h.x, h.y) < 200 * CELL && hillK(h) === 1) L.push(h); }
    L.sort((a, b) => b.bare - a.bare);
  }
  const h = walkHills[land][walkNext[land]++ % walkHills[land].length];
  if (h) walkTo(h.x, h.y + h.R + 60);
}
function walkStep() {
  state.cycle = 30; player.hp = maxHp();
  for (const b of buddies) b.hp = maxHpOf(b);
  if (!walkFoes) for (const l of [wolves, snakes, eagles, wilds, hunters, camps, wasps]) l.length = 0;
}
function walkStart() {
  state.ventured = true; state.wood = WALK_WOOD;
  for (const job in WALK_FAM) for (let i = 0; i < WALK_FAM[job]; i++) { newKit(job, player.x, player.y); state.fam[job]++; }
  const at = (new URLSearchParams(location.search).get('at') || '').split(',').map(Number);
  if (at.length === 2 && at.every(Number.isFinite)) walkTo(at[0] / M_PER_CELL * CELL, at[1] / M_PER_CELL * CELL); else walkHill('W');
  const st = document.createElement('style');
  st.textContent = `#walkUi { position: fixed; left: 8px; top: 108px; z-index: 5; display: flex; gap: 5px; }
#walkUi button { min-width: 42px; height: 42px; padding: 0 6px; border-radius: 12px; border: 2.5px solid #3b2412; background: #8a5a2e; color: #fff3dc;
  font: 900 15px sans-serif; box-shadow: 0 4px 0 #3b2412; touch-action: manipulation; cursor: pointer; }
#walkUi button.on { background: #a33a2a; }`;
  document.head.appendChild(st);
  const ui = document.createElement('div'); ui.id = 'walkUi';
  ui.innerHTML = '<button data-h="N" aria-label="A hill in the north">⛰️N</button><button data-h="W" aria-label="A hill in the west">⛰️W</button>' +
    '<button data-w aria-label="Enemies on or off">🐺</button><button data-g aria-label="Back to god view">👁️</button>';
  document.body.appendChild(ui);
  ui.querySelectorAll('[data-h]').forEach(b => { b.onclick = () => { walkHill(b.dataset.h); b.blur(); }; });
  ui.querySelector('[data-w]').onclick = e => { walkFoes = !walkFoes; e.currentTarget.classList.toggle('on', walkFoes); e.currentTarget.blur(); };
  ui.querySelector('[data-g]').onclick = () => goView('godview');
}
const GOD_LAND = { N: 'North (snow)', W: 'West (autumn)', S: 'South (rainforest)', E: 'East (savanna)' };
function godStep(dt) {
  state.cycle = 30; // always day
  const sp = GOD_SPEED / ZOOM * (godKeys.shift ? GOD_FAST : 1) * dt;
  const ax = (godKeys.d || godKeys.arrowright ? 1 : 0) - (godKeys.a || godKeys.arrowleft ? 1 : 0);
  const ay = (godKeys.s || godKeys.arrowdown ? 1 : 0) - (godKeys.w || godKeys.arrowup ? 1 : 0);
  if (ax || ay) { const n = Math.hypot(ax, ay); player.x += ax / n * sp; player.y += ay / n * sp; }
  const cx = Math.floor(player.x / CELL), cy = Math.floor(player.y / CELL), d = Math.hypot(cx, cy);
  const bd = biome(cx, cy).dir; let best = 'N'; for (const k of ['E', 'S', 'W']) if (bd[k] > bd[best]) best = k;
  const land = d < BIOME_FROM ? 'Home woods' : GOD_LAND[best];
  $godTx.innerHTML = `🏠 ${Math.round(d * M_PER_CELL).toLocaleString()} m<br>⚠️ threat ${foeThreat(cx, cy).toFixed(2)}<br>${land}<br>version ${GOD_VER}`;
}

// ---------- the mercenaries ----------
// The owner's, 2026-12-26 (branch `mercenaries`; they replaced goblin traders, never merged). One a biome, each at a camp
// on the map with the same icon: a WALRUS (north, melee), a PORCUPINE (east, ranged), a RACCOON (west, assassin) and a
// SLOTH (south, healer). Hired for meat and gems, then brought along from the 🎒 menu, one at a time; it takes MERC_ROOM
// places among the beavers that follow you (crewTop) and walks beside your own beaver. Each has a ladder of its own (10 levels, no tiers). They have no
// tap ability: that was taken out "for now". The stats at level 0 are the owner's; what a level adds, the prices, the
// places, the rest and who goes for whom are mine.
// One that is with you is a beaver with its own job in `buddies` (as a badger is), never in state.fam: whatever picks,
// hits, spaces, heals or naps beavers works on it. The walrus and the raccoon run warriorAI, the porcupine archerAI.
const MERCS = [
  { id: 'walrus', bi: 'N', nm: 'Walrus', role: 'Melee', hp: 800, dmg: 30, tx: 'Rakes its tusks through several enemies at once. They go for it before your warriors.' },
  { id: 'porcupine', bi: 'E', nm: 'Porcupine', role: 'Ranged', hp: 400, dmg: 70, tx: 'Its quills go through several enemies in a line.' },
  { id: 'raccoon', bi: 'W', nm: 'Raccoon', role: 'Assassin', hp: 200, dmg: 100, tx: 'Goes for the enemy with the most health. Its hits pull none onto it.' },
  { id: 'sloth', bi: 'S', nm: 'Sloth', role: 'Healer', hp: 400, dmg: 0, tx: 'Its staff heals the most hurt beavers near you, day and night.' },
].map((q, i) => ({ ...q, i, th: 2, merc: true, rad: 34, x: 0, y: 0, cx: 0, cy: 0, armed: true }));
const mercQ = id => MERCS.find(q => q.id === id);
const HIRE_MEAT = 40, HIRE_GEMS = 30;    // once each, for good
const MERC_LV = 10, MERC_HP_X = 0.5, MERC_DMG_X = 0.5; // levels; what each adds, as a share of the first health and damage (6x at the top)
const mercCost = l => ({ gems: 20 + 15 * l, meat: 30 + 20 * l }); // the first level's price is the owner's; 875 gems and 1,200 meat a ladder
const MERC_CD = 2, WALRUS_R = 34, RAKE_ARC = 1.9;  // secs between attacks; px past a melee's reach; rad to each side of the one it goes for
// what else a level gives, each its own (the owner's): one more enemy raked, one more pierced, a quicker stab (2s to 0.5s), one more healed
const mercN = (id, l = mercLv(id)) => (id === 'sloth' ? 5 : 3) + l;
const mercCd = (id, l = mercLv(id)) => id === 'sloth' ? SLOTH_CD : id === 'raccoon' ? MERC_CD - 0.15 * l : MERC_CD;
const QUILL_R = 300, QUILL_SPEED = 620, QUILL_W = 17;
const SLOTH_CD = 3, SLOTH_X = 0.1, SLOTH_R = 230; // secs; share of each one's top health (the same at every level); px
const MERC_REST = 300;                   // secs before a beaten one is back
const CAMP_M = [270, 340];               // m from the start (threat 2 begins at 200)
const mercLv = id => band.lv[id] || 0;
const mercHp = (id, l = mercLv(id)) => mercQ(id).hp * (1 + MERC_HP_X * l);
const mercDmg = (id, l = mercLv(id)) => mercQ(id).dmg * (1 + MERC_DMG_X * l);
const fullCd = (id, l) => +mercCd(id, l).toFixed(2) + 's';
const mercStat = (id, l) => `${fmtP(mercHp(id, l))} HP · ` + (id === 'sloth' ? `heals ${mercN(id, l)} by ${SLOTH_X * 100}%` : id === 'raccoon' ? `${fmtP(mercDmg(id, l))} damage` : `${id === 'walrus' ? 'hits' : 'pierces'} ${mercN(id, l)} for ${fmtP(mercDmg(id, l))}`) + ` every ${fullCd(id, l)}`;
const mercBody = () => buddies.find(isMerc) || null;
const fightSp = b => b.job === 'walrus' ? SLOW_SP : b.job === 'raccoon' ? FAST_SP : FIGHTER_SPEED;

// THE CAMPS: in their biome, in threat 2, away from the ravens and the animals' rescues; pure, then moved off this
// save's water and dams by huntNear, last of all, so that no older place moved. No enemy lives near one (nearCamp).
const mercSites = [];
function mercSite(q) {
  if (mercSites[q.i]) return mercSites[q.i];
  const lo = CAMP_M[0] / M_PER_CELL, hi = CAMP_M[1] / M_PER_CELL, off = [...RAVENS, ...RESCUES, ...ITEMS].map(siteOf); // (last, clear of the plan)
  for (let k = 0; k < 2000; k++) {
    const a = BIOME_AT[q.bi] + (hash(q.i, k, 482) - 0.5) * 1.1, r = lo + (hi - lo) * hash(q.i, k, 483), cx = Math.round(Math.cos(a) * r), cy = Math.round(Math.sin(a) * r);
    if (huntGround(cx, cy, 2, q.bi, 3) && off.every(([x, y]) => Math.hypot(x - cx, y - cy) * M_PER_CELL > 90)) return mercSites[q.i] = [cx, cy];
  }
  return mercSites[q.i] = [Math.round(Math.cos(BIOME_AT[q.bi]) * lo), Math.round(Math.sin(BIOME_AT[q.bi]) * lo)]; // (never seen)
}
const nearCamp = h => MERCS.some(q => q.x && Math.hypot(q.x - h.x, q.y - h.y) < 520);

// HIRING: the offer opens as you walk up (as the raven's does; the game goes on) and closes as you walk off
let hireAt = null, hireWas = '';
const hireEl = $('hire'), $hireGo = $('hireGo');
function setHire(q) {
  hireAt = q; hireWas = ''; hireEl.classList.toggle('hidden', !q); if (!q) return;
  q.armed = false; $('hireT').textContent = q.nm; $('hireRole').textContent = q.role; $('hireTx').textContent = q.tx; $('hireSt').textContent = mercStat(q.id, mercLv(q.id));
  palIcon($('hireIc'), MERC_HEAD[q.id]); refreshHire();
}
const hireNo = () => state.meat < HIRE_MEAT ? 'Not enough meat' : state.gems < HIRE_GEMS ? 'Not enough gems' : '';
function refreshHire() {
  const no = hireNo(); if (no + '.' === hireWas) return;
  hireWas = no + '.'; $hireGo.classList.toggle('no', !!no); $hireGo.setAttribute('aria-disabled', String(!!no)); $('hireWhy').textContent = no;
}
function hire(id) {
  const q = mercQ(id); if (band.have.includes(id) || hireNo()) return false;
  state.meat -= HIRE_MEAT; state.gems -= HIRE_GEMS; band.have.push(id); bandPick = id; setHire(null);
  showFriend(q.nm + ' hired', q.tx, `Bring it along at a dam: 🎒. It takes the place of ${MERC_ROOM} beavers.`, MERC_HEAD[id]); $('foundT').textContent = 'New mercenary!';
  refreshUI(); save();
  return true;
}
$hireGo.onclick = () => { if (hireAt) hire(hireAt.id); };
$('hireNo').onclick = () => setHire(null);

// IN THE 🎒 MENU, only at a dam: bring one along (it needs the room; the one before it goes back to its camp), send it
// back, or buy it a level (gems and meat)
let bandPick = '';
function mercNo(id) { // why it can't come ('' when it can)
  if (!band.have.includes(id)) return 'Not hired';
  if (band.on) return ''; // it takes the present one's places
  if (popCap() < MERC_ROOM) return `Needs room for ${MERC_ROOM}`;
  const over = crewSize() - (popCap() - MERC_ROOM);
  return over > 0 ? `Rest ${over} beaver${over > 1 ? 's' : ''} first` : '';
}
function bringMerc(id) { // '' sends the present one back
  if (id === band.on || (id && mercNo(id))) return false;
  if (!inSafeZone(player.x, player.y)) return false;
  const b = mercBody(); if (b) { band.hp[b.job] = b.hp / maxHpOf(b); buddies.splice(buddies.indexOf(b), 1); mercOff.push({ ...b, t: 0, hurt: false }); }
  band.on = id; band.come = true;
  refreshBag(); refreshUI(); save();
  return true;
}
const poorFor = c => state.meat < c.meat ? 'Not enough meat' : state.gems < c.gems ? 'Not enough gems' : '';
function buyMerc(id) {
  const l = mercLv(id), c = mercCost(l);
  if (!band.have.includes(id) || l >= MERC_LV || poorFor(c) || !inSafeZone(player.x, player.y)) return false;
  const b = mercBody(), h = b && b.job === id ? maxHpOf(b) : 0;
  state.gems -= c.gems; state.meat -= c.meat; band.lv[id] = l + 1; if (h) b.hp += maxHpOf(b) - h;
  refreshBag(); refreshUI(); save();
  return true;
}
function bandHtml() {
  if (!band.have.length) return ''; // only the hired ones are listed (the owner's)
  if (!band.have.includes(bandPick)) bandPick = band.on || band.have[0];
  const tabs = `<p class="lab">Mercenaries</p><div id="band">${MERCS.filter(m => band.have.includes(m.id)).map(m => `<button class="pal${m.id === bandPick ? ' on' : ''}" data-merc="${m.id}"><canvas data-s="52"></canvas><b>${m.nm}<small>${band.on === m.id ? 'With you' : 'At camp'}</small></b></button>`).join('')}</div>`;
  const id = bandPick, q = mercQ(id), l = mercLv(id), on = band.on === id, no = on ? '' : mercNo(id), top = l >= MERC_LV, cost = mercCost(l), poor = top ? '' : poorFor(cost), rest = band.rest[id];
  return `${tabs}<div class="pick mercBox"><b>${q.nm}</b><small>Level ${l}/${MERC_LV}</small><p>${q.tx}</p><p class="mSt">${mercStat(id, l)}${top ? '' : `<br><b>Next:</b> ${mercStat(id, l + 1)}`}</p>${rest > 0 ? `<p class="rest">Beaten: resting ${fmtT(rest)}</p>` : ''}<div class="pips">${Array.from({ length: MERC_LV }, (_, i) => `<i class="${i < l ? 'on' : ''}"></i>`).join('')}</div>
    <div class="mBtns"><button id="mercUp" class="${top || poor ? 'no' : ''}"><span>${top ? 'Maxed' : `<i class="em">💎</i>${cost.gems} <i class="em">🥩</i>${cost.meat}`}</span><small>${top ? '' : poor || 'Level ' + (l + 1)}</small></button>
    <button id="mercOn" class="${no ? 'no' : on ? 'take' : ''}"><span>${on ? 'Send back' : 'Bring along'}</span><small>${no || `${on ? 'Frees' : 'Takes'} ${MERC_ROOM} places`}</small></button></div></div>`;
}
function wireBand() {
  for (const b of $('bagBody').querySelectorAll('[data-merc]')) { palIcon(b.firstElementChild, MERC_HEAD[b.dataset.merc]); b.onclick = () => { bandPick = b.dataset.merc; refreshBag(); }; }
  if ($('mercUp')) { $('mercUp').onclick = () => buyMerc(bandPick); $('mercOn').onclick = () => bringMerc(band.on === bandPick ? '' : bandPick); }
}
function saveBand() {
  if (!MERCS_ON) return; // (what was hired stays saved as it was)
  const b = mercBody();
  try { localStorage.setItem('db3_band', JSON.stringify({ h: band.have, on: band.on, lv: band.lv, r: Object.fromEntries(Object.entries(band.rest).map(([k, t]) => [k, Math.ceil(t)])), hp: { ...band.hp, ...(b ? { [b.job]: Math.round(b.hp / maxHpOf(b) * 1000) / 1000 } : {}) } })); } catch (e) {}
}
function loadBand() { // (on the script's last lines, before huntSetup)
  if (!MERCS_ON || NOSAVE || !getCookie('db3_save')) return;
  try {
    const d = JSON.parse(localStorage.getItem('db3_band') || 'null'); if (!d) return;
    band.have = (d.h || []).filter(id => mercQ(id)); band.on = band.have.includes(d.on) ? d.on : '';
    for (const id of band.have) {
      band.lv[id] = Math.max(0, Math.min(MERC_LV, ((d.lv || {})[id]) | 0));
      if ((d.r || {})[id] > 0) band.rest[id] = Math.min(MERC_REST, d.r[id]);
      if ((d.hp || {})[id] > 0) band.hp[id] = Math.min(1, d.hp[id]);
    }
  } catch (e) {}
}
// Once a frame, before the beds are given out (one that comes while you nap needs one)
const rakes = []; // the walrus's swipe marks: { b, a, d, t0 }
const mercOff = [], quills = [], mends = []; // walking off, only drawn: { ..., t, hurt }; a porcupine's quills in the air; a sloth's healing: { a, b, t0 }
function updateMercs(dt) {
  if (NOSAVE) return;
  for (const id in band.rest) if ((band.rest[id] -= dt) <= 0) { delete band.rest[id]; delete band.hp[id]; if (band.on === id) band.come = true; }
  if (band.on && !(band.rest[band.on] > 0) && !mercBody()) {
    const was = palIn; palIn = band.come; const at = newcomer(0); palIn = was; band.come = false;
    const b = newKit(band.on, ...at); b.hp = Math.max(1, maxHpOf(b) * (band.hp[b.job] || 1)); delete band.hp[b.job];
  }
  for (let i = mercOff.length - 1; i >= 0; i--) {
    const b = mercOff[i]; b.t += dt; const a = Math.atan2(b.y - player.y, b.x - player.x);
    kitWalk(b, b.x + Math.cos(a) * 200, b.y + Math.sin(a) * 200, b.hurt ? 80 : MED_SP, dt);
    if (b.t > (b.hurt ? LIMP_T : BYE)) mercOff.splice(i, 1);
  }
  for (const q of MERCS) {
    if (!q.x || band.have.includes(q.id)) continue;
    const d = Math.hypot(player.x - q.x, player.y - q.y - 40), foes = d < 260 && foesNear(player.x, player.y, RAVEN_FOES).length;
    if (d > 240) q.armed = true;
    if (hireAt === q) { if (d > 200 || foes) { setHire(null); if (foes) q.armed = true; } else refreshHire(); }
    else if (d < 125 && q.armed && !hireAt && !offerR && !panelOpen() && !foes) setHire(q);
  }
  for (let i = rakes.length - 1; i >= 0; i--) if (now - rakes[i].t0 > RAKE_FADE) rakes.splice(i, 1);
  for (let i = mends.length - 1; i >= 0; i--) if (now - mends[i].t0 > 0.9) mends.splice(i, 1);
  updateQuills(dt);
}
function mercDown(b) { // beaten: it never dies, it limps off and is back MERC_REST later (its room stays taken)
  buddies.splice(buddies.indexOf(b), 1); mercOff.push({ ...b, t: 0, hurt: true, moving: true }); band.rest[b.job] = MERC_REST;
  floatText(b.x, b.y - 44, `${mercQ(b.job).nm} back in ${fmtT(MERC_REST)}`, '#ffd98a', 16); save();
}

// ITS PLACE: beside your own beaver in every stance (the owner's), on whichever side and as near straight beside as
// leaves the most room from everyone's place in the formation; kept as [angle from the heading, px] and eased
const mercAt = { a: 1.75, r: 50, ta: 1.75, tr: 50, t: 0 };
function mercSpot(b) {
  const ha = heading();
  if (now > mercAt.t || now < mercAt.t - 1) {
    mercAt.t = now + 0.25;
    const pts = theFan ? theFan.pts.map(p => [p.x, p.y]) : [];
    for (const [x, y] of herdDemo.values()) pts.push([x, y]);
    for (const o of buddies) if (o !== b && (isFighter(o) || o.job === 'healer') && o.following && !o.down && !o.mount) { const s = escortSpot(o); pts.push([s[0], s[1]]); }
    let best = -1e9;
    for (const sg of [1, -1]) for (const off of [0, 0.2, -0.2, 0.4, -0.4, 0.6, 0.8]) for (const r of [46, 54, 62, 72, 84]) {
      const a = sg * (Math.PI / 2 + off), x = player.x + Math.cos(ha + a) * r, y = player.y + Math.sin(ha + a) * r;
      let near = 48; for (const [u, v] of pts) near = Math.min(near, Math.hypot(u - x, v - y));
      const sc = near - Math.abs(off) * 8 - (r - 46) * 0.2 + (Math.sign(mercAt.ta) === sg ? 6 : 0) + (mercAt.ta === a && mercAt.tr === r ? 4 : 0);
      if (sc > best) { best = sc; mercAt.na = a; mercAt.nr = r; }
    }
    mercAt.ta = mercAt.na; mercAt.tr = mercAt.nr;
  }
  return [player.x + Math.cos(ha + mercAt.ta) * mercAt.tr, player.y + Math.sin(ha + mercAt.ta) * mercAt.tr, ha];
}
// WHAT THEY DO, every MERC_CD seconds
function mercFoe(b) { // the raccoon's: the one with the most health in reach of a fighter, kept until it falls or gets away
  let best = null;
  foeScan(b, (f, kind) => { const v = f === b.lastFoe ? Infinity : f.hp || 0; if (!best || v > best.v) best = { f, kind, v }; });
  if (best) { b.foe = best.f; b.foeKind = best.kind; }
}
function mercHit(b, foe) {
  const hit = [foe], dmg = mercDmg(b.job), a = Math.atan2(foe.y - b.y, foe.x - b.x);
  if (b.job === 'walrus') { // a rake from one side to the other: what the swipe mark covers is what it hits
    b.rake = { b, a, d: b.rake ? -b.rake.d : 1, t0: now }; rakes.push(b.rake);
    hit.push(...foesNear(b.x, b.y, 400).filter(f => f !== foe && Math.hypot(f.x - b.x, f.y - b.y) < MELEE + WALRUS_R + bigOf(f) && Math.abs(angTo(a, Math.atan2(f.y - b.y, f.x - b.x))) < RAKE_ARC).sort((p, q) => Math.hypot(p.x - b.x, p.y - b.y) - Math.hypot(q.x - b.x, q.y - b.y)).slice(0, mercN('walrus') - 1));
  }
  for (const f of hit) if (foeAlive(f)) { bloodSpray(f, b); hitFoe(f, dmg, b); }
}
function shootQuill(b, foe) {
  b.jabCd = MERC_CD; b.jab = 1;
  const x = b.x, y = b.y - 8, a = Math.atan2(foe.y - (foe.alt || 0) * 70 - y, foe.x - x);
  quills.push({ x, y, a, left: QUILL_R, dmg: mercDmg('porcupine'), n: mercN('porcupine'), by: b, hit: new Set() });
}
function updateQuills(dt) {
  for (let i = quills.length - 1; i >= 0; i--) {
    const s = quills[i], step = Math.min(s.left, QUILL_SPEED * dt), c = Math.cos(s.a), n = Math.sin(s.a);
    const met = [];
    for (const f of [...foesUp(), ...wasps]) {
      if (s.hit.has(f)) continue;
      const dx = f.x - s.x, dy = f.y - (f.alt || 0) * 70 - s.y, al = Math.max(0, Math.min(step, dx * c + dy * n));
      if (Math.hypot(dx - c * al, dy - n * al) < QUILL_W + bigOf(f)) met.push([al, f]);
    }
    met.sort((p, q) => p[0] - q[0]);
    for (const [, f] of met) if (s.hit.size < s.n) { s.hit.add(f); hitFoe(f, s.dmg, s.by, true); }
    if (s.hit.size >= s.n) { quills.splice(i, 1); continue; } // it sticks in the last it can go through
    s.x += c * step; s.y += n * step; if ((s.left -= step) <= 0) quills.splice(i, 1);
  }
}
function slothAI(b, dt) {
  const fromP = Math.hypot(b.x - player.x, b.y - player.y);
  b.following = true; holdRank(b, dt, fromP > 350 ? 1.6 : 1);
  if (b.jabCd <= 0) {
    const share = o => o.hp / (o === player ? maxHp() : maxHpOf(o));
    const hurt = [player, ...buddies].filter(o => share(o) < 0.95 && Math.hypot(o.x - b.x, o.y - b.y) < SLOTH_R).sort((p, q) => share(p) - share(q)).slice(0, mercN('sloth')); // (not for a scratch)
    for (const o of hurt) {
      const m = o === player ? maxHp() : maxHpOf(o); o.hp = Math.min(m, o.hp + m * SLOTH_X); if (o === player) state.hp = player.hp;
      mends.push({ a: b, b: o, t0: now });
    }
    if (hurt.length) { b.jabCd = SLOTH_CD; b.jab = 1; b.mendT = now; }
  }
  if (fromP > 800) rejoin(b);
}

// THE LOOKS: from above like every fighter, facing +x, each with a red neckerchief; the heads (face on) are for the menus
const MC = { red: '#d8412f', dred: '#8f2418', ink: '#2a1c12' };
const mercE = (c, a, b, d, e, r = 0) => { c.beginPath(); c.ellipse(a, b, d, e, r, 0, 7); c.fill(); };
function scarf(x, w) { ctx.fillStyle = MC.dred; blob(x, 0, 5, w + 1.5); ctx.fillStyle = MC.red; blob(x + 0.8, 0, 3.6, w); ctx.beginPath(); ctx.moveTo(x - 2, -3); ctx.lineTo(x - 13, -7 + Math.sin(now * 5)); ctx.lineTo(x - 11, 1); ctx.closePath(); ctx.fill(); }
// the walrus's rake: RAKE_T secs, its head swung back, across to the other side and home (d: which side first)
const RAKE_T = 0.55, RAKE_FADE = 0.95, RAKE_R = 93; // RAKE_R: MELEE + WALRUS_R, what it reaches
const rakeAng = b => { const u = b.rake ? (now - b.rake.t0) / RAKE_T : 1; return u < 0 || u >= 1 ? 0 : b.rake.d * (u < 0.15 ? -smooth(u / 0.15) : u < 0.6 ? -1 + 2 * smooth((u - 0.15) / 0.45) : 1 - smooth((u - 0.6) / 0.4)); };
function drawRake(r) { // the swipe: a broad crescent over the whole reach, drawn out behind the tusks, then fading
  const t = now - r.t0, p = smooth((t / RAKE_T - 0.12) / 0.45), f = 1 - smooth((t - 0.35) / (RAKE_FADE - 0.35)); if (p <= 0.02 || f <= 0) return;
  const a0 = r.a - r.d * RAKE_ARC, N = 30, arc = (R, w) => { ctx.beginPath(); for (let i = 0; i <= N; i++) { const u = i / N * p, a = a0 + r.d * 2 * RAKE_ARC * u; ctx.lineTo(Math.cos(a) * R, Math.sin(a) * R); } for (let i = N; i >= 0; i--) { const u = i / N * p, a = a0 + r.d * 2 * RAKE_ARC * u, q = R - w * Math.sin(Math.PI * Math.min(1, u * 0.92 + 0.04)); ctx.lineTo(Math.cos(a) * q, Math.sin(a) * q); } ctx.closePath(); };
  ctx.save(); ctx.translate(r.b.x, r.b.y - 4); ctx.lineJoin = 'round';
  ctx.globalAlpha = 0.34 * f; ctx.fillStyle = '#fffbe8'; arc(RAKE_R, 46); ctx.fill();
  for (const [R, w] of [[RAKE_R, 9], [RAKE_R - 17, 7]]) { ctx.globalAlpha = 0.95 * f; arc(R, w); ctx.fillStyle = '#fffdf2'; ctx.fill(); ctx.globalAlpha = 0.6 * f; ctx.strokeStyle = '#7a5a40'; ctx.lineWidth = 1.6; ctx.stroke(); } // one line a tusk, edged so it shows on snow
  ctx.restore();
}
// the sloth's staff: where its tip is, in its own drawing and in the world (the healing comes from there)
const STAFF = [32, 15];
function staffTip(b) { const k = MERC_SC.sloth, c = Math.cos(b.a), n = Math.sin(b.a); return [b.x + (STAFF[0] * c - STAFF[1] * n) * k, b.y - 4 + (STAFF[0] * n + STAFF[1] * c) * k]; }
const MERC_DRAW = {
  walrus(st, sw, b) {
    const rk = rakeAng(b); ctx.rotate(rk * 0.3); // (the body turns with the head)
    ctx.fillStyle = '#5e4334'; ctx.beginPath(); ctx.moveTo(-28, 0); ctx.lineTo(-45, -12 + st); ctx.quadraticCurveTo(-42, -2, -37, 0); ctx.quadraticCurveTo(-42, 2, -45, 12 + st); ctx.closePath(); ctx.fill(); // tail flippers
    for (const q of [-1, 1]) { ctx.save(); ctx.translate(4, q * 17); ctx.rotate(q * (0.95 - sw * 0.7) + st * 0.05); ctx.fillStyle = '#5e4334'; blob(0, q * 6, 6, 12); ctx.restore(); }
    ctx.fillStyle = MC.ink; blob(-7, 0, 28.5, 20.5); ctx.fillStyle = '#8a6650'; blob(-7, 0, 27, 19); ctx.fillStyle = '#a17c63'; blob(-9, -2, 21, 12);
    ctx.strokeStyle = '#74533f'; ctx.lineWidth = 1.6; for (const x of [-22, -14, -6]) { ctx.beginPath(); ctx.arc(x + 26, 0, 27, Math.PI - 0.5, Math.PI + 0.5); ctx.stroke(); }
    scarf(13, 14); ctx.save(); ctx.translate(11, 0); ctx.rotate(rk * 0.85); ctx.translate(Math.abs(rk) * 5 - 11, 0);
    for (const q of [-1, 1]) mkLimb('#c9b894', 6.5, [30, q * 6], [38, q * 8.5], [47, q * 6]); for (const q of [-1, 1]) mkLimb('#fffbe8', 4.4, [30, q * 6], [38, q * 8.5], [47, q * 6]); // tusks
    ctx.fillStyle = MC.ink; blob(22, 0, 13, 12.5); ctx.fillStyle = '#8a6650'; blob(22, 0, 11.8, 11.3); ctx.fillStyle = '#c9a58a'; blob(30, -5, 7, 6.2); blob(30, 5, 7, 6.2);
    ctx.fillStyle = MC.ink; blob(33.5, 0, 2.8, 3.4); for (const q of [-1, 1]) { blob(22, q * 6.4, 1.8, 1.8); for (const k of [0, 1, 2]) mkLimb('#fff3dc', 1, [31, q * (5 + k * 1.6)], [35 - k * 3, q * (10 + k * 2.4)]); } ctx.restore();
  },
  porcupine(st, sw) {
    const paw = (x, y) => { ctx.fillStyle = '#2b2019'; blob(x, y, 5.5, 4); }; paw(-10 + st, -12); paw(-10 - st, 12); paw(11 - st, -10); paw(11 + st, 10);
    const up = 1 + sw * 0.28; // the quills lift as it shoots
    for (const [n, L, x0, w] of [[21, 34, -4, 3], [17, 27, -1, 2.8], [13, 20, 3, 2.6]]) for (let i = 0; i < n; i++) {
      const a = Math.PI + (i / (n - 1) - 0.5) * 3.5 * up, l = L * (0.88 + 0.12 * Math.sin(i * 2.7)), c = Math.cos(a), s = Math.sin(a), y0 = s * 9;
      mkLimb('#1d1510', w, [x0 + c * 5, y0], [x0 + c * l, y0 + s * l * 0.72]); mkLimb('#f6ead0', w * 0.62, [x0 + c * l * 0.45, y0 + s * l * 0.32], [x0 + c * l * 0.66, y0 + s * l * 0.475]); mkLimb('#fffbe8', w * 0.62, [x0 + c * l * 0.86, y0 + s * l * 0.62], [x0 + c * l, y0 + s * l * 0.72]);
    }
    ctx.fillStyle = '#4a372a'; blob(3, 0, 12, 10.5); scarf(12, 8.5);
    ctx.fillStyle = MC.ink; blob(19, 0, 10, 8.6); ctx.fillStyle = '#6d5342'; blob(19, 0, 8.9, 7.5); ctx.fillStyle = '#b89478'; blob(26, 0, 5.4, 4.8); ctx.fillStyle = '#1d1510'; blob(30.4, 0, 2.3, 2.6);
    for (const q of [-1, 1]) { ctx.fillStyle = '#4a372a'; blob(14, q * 7.4, 3, 2.8); ctx.fillStyle = '#fff'; blob(21.5, q * 4.6, 2, 2); ctx.fillStyle = '#111'; blob(22.2, q * 4.6, 1.2, 1.2); }
  },
  raccoon(st, sw) {
    const wg = Math.sin(now * 4) * 4; for (let i = 0; i < 6; i++) { ctx.fillStyle = i % 2 ? '#2c2c33' : '#9a9ca6'; blob(-17 - i * 5.2, Math.sin(i * 0.5) * wg, 5.6, 7.4 - Math.abs(i - 2) * 0.7); } // the ringed tail
    ctx.fillStyle = '#25252b'; blob(-9 + st, -10, 5.4, 3.8); blob(-9 - st, 10, 5.4, 3.8); blob(10 - st, -9, 4.6, 3.4);
    ctx.fillStyle = MC.ink; blob(-3, 0, 17.6, 12.4); ctx.fillStyle = '#7e808b'; blob(-3, 0, 16.4, 11.2);
    ctx.fillStyle = '#34344a'; ctx.beginPath(); ctx.moveTo(11, -10); ctx.quadraticCurveTo(-8, -16, -22, -10 + Math.sin(now * 6) * 1.5); ctx.lineTo(-18, 0); ctx.lineTo(-22, 10 + Math.sin(now * 6 + 1) * 1.5); ctx.quadraticCurveTo(-8, 16, 11, 10); ctx.closePath(); ctx.fill(); ctx.strokeStyle = '#1b1b28'; ctx.lineWidth = 1.4; ctx.stroke(); // a cape
    scarf(9, 9);
    ctx.save(); ctx.translate(12 + sw * 14, 11 - sw * 7); ctx.rotate(0.25 - sw * 0.45); mkLimb('#25252b', 5, [-5, 0], [0, 0]); ctx.fillStyle = '#e9eef5'; ctx.strokeStyle = MC.ink; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.moveTo(4, -2.8); ctx.lineTo(18, -1); ctx.lineTo(22, 0.6); ctx.lineTo(4, 2.8); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#ffd98a'; ctx.fillRect(2, -4.4, 2.6, 8.8); ctx.restore(); // the dagger
    for (const q of [-1, 1]) { ctx.fillStyle = '#25252b'; blob(12, q * 8, 3.8, 3.6); ctx.fillStyle = '#e9eef5'; blob(12.6, q * 8, 2, 1.9); }
    ctx.fillStyle = MC.ink; blob(18, 0, 10.6, 9.8); ctx.fillStyle = '#9a9ca6'; blob(18, 0, 9.5, 8.7); ctx.fillStyle = '#f0f2f6'; blob(21, 0, 7.4, 7.4); ctx.fillStyle = '#212128'; blob(20.6, -4.6, 4.6, 3.2, -0.35); blob(20.6, 4.6, 4.6, 3.2, 0.35); ctx.fillStyle = '#9a9ca6'; ctx.fillRect(12, -1.4, 10, 2.8);
    ctx.fillStyle = '#f0f2f6'; blob(26, 0, 4.4, 3.8); ctx.fillStyle = '#111'; blob(29.6, 0, 2, 2.2); ctx.fillStyle = '#fff'; blob(22.4, -4.4, 1.5, 1.5); blob(22.4, 4.4, 1.5, 1.5);
  },
  sloth(st, sw, b) { // built as a beaver is: a round body over small paws, not limbs spread out (the owner: it looked laid flat on the ground)
    const w = b.moving ? b.walk * 0.7 : 0, sway = b.moving ? Math.sin(w) : 0, step = sway * 4.5; // a slow waddle: paws step, the body rolls and the tail swings the other way
    const hit = (b.hitT > 0 || b.fightT > 0) && Math.floor(now * 6) % 2 === 0, [tx, ty] = STAFF;
    const claws = (x, y) => { for (const d of [-2, 0, 2]) mkLimb('#f3ead2', 1.3, [x + 3, y + d], [x + 5.6, y + d]); };
    ctx.save(); ctx.translate(-13, 0); ctx.rotate(-sway * 0.45); ctx.fillStyle = MC.ink; blob(-8, 0, 8.4, 6); ctx.fillStyle = hit ? '#ff2a1a' : '#6e5636'; blob(-8, 0, 7.2, 4.8); ctx.restore(); // a stub of a tail
    for (const [x, y] of [[-9 + step, -11], [-9 - step, 11], [9 - step, -11]]) { ctx.fillStyle = '#4f3c25'; blob(x, y, 5.2, 4); claws(x, y); }
    ctx.save(); ctx.rotate(sway * 0.09);
    ctx.fillStyle = MC.ink; blob(-3, 0, 17.2, 13.7); ctx.fillStyle = '#8f7349'; blob(-3, 0, 16, 12.5); ctx.fillStyle = '#a4875a'; blob(-4, -1, 11.5, 8); // its back, lighter on top
    for (const [x, y] of [[-12, -5], [-12, 4], [-7, 0], [-5, -7], [-5, 7], [0, -3], [0, 4]]) mkLimb('#bfa373', 1.4, [x + 2, y], [x - 2.5, y * 1.08]); // shaggy
    scarf(8, 9);
    ctx.rotate(-sway * 0.05); // (the head stays steadier than the body)
    ctx.fillStyle = MC.ink; blob(14, 0, 10.4, 10); ctx.fillStyle = '#8f7349'; blob(14, 0, 9.3, 8.9); ctx.fillStyle = '#ecd9ae'; blob(17.4, 0, 6.6, 7.2);
    for (const q of [-1, 1]) { ctx.fillStyle = '#5b442a'; blob(16.6, q * 4.4, 4.2, 2.1, q * -0.42); ctx.fillStyle = '#111'; blob(18, q * 4, 1.5, 1.5); ctx.fillStyle = '#fff'; blob(18.5, q * 4 - 0.5, 0.5, 0.5); }
    ctx.fillStyle = '#3a2a1c'; blob(23, 0, 2.2, 2.6);
    ctx.restore();
    const gl = Math.max(0, 1 - (now - (b.mendT ?? -9)) / 0.9), on = 0.25 + 0.08 * Math.sin(now * 3) + gl * 0.6; // the staff, in its right paw: a crook round a golden stone that flares as it heals
    mkLimb(MC.ink, 5, [-12, 16], [tx - 5, ty + 0.5]); mkLimb('#8a5a2e', 3, [-12, 16], [tx - 5, ty + 0.5]);
    for (const [col, lw] of [[MC.ink, 4.8], ['#8a5a2e', 2.8]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(tx, ty, 6, Math.PI * 0.95, Math.PI * 2.45); ctx.stroke(); }
    ctx.fillStyle = `rgba(255,205,90,${on * 0.55})`; blob(tx, ty, 10 + gl * 8, 10 + gl * 8); ctx.fillStyle = '#e39a1c'; blob(tx, ty, 4.1, 4.1); ctx.fillStyle = '#ffe08a'; blob(tx + 0.6, ty - 0.6, 2.8, 2.8); ctx.fillStyle = '#fffbe8'; blob(tx + 1.2, ty - 1.2, 1.1, 1.1);
    ctx.fillStyle = '#4f3c25'; blob(10, 14.5, 4.6, 4); for (const d of [-2, 0, 2]) mkLimb('#f3ead2', 1.3, [10 + d, 15.5], [10 + d, 18]); // the paw round it
  },
};
const MERC_SC = { walrus: 1.19, porcupine: 1.08, raccoon: 1.05, sloth: 0.95 }; // (10% up all round, the owner's; the sloth then cut to a grown beaver's size, the owner's too)
function drawMerc(b) {
  const st = b.moving ? Math.sin(b.walk * 0.8) * 3.5 : 0, sc = MERC_SC[b.job];
  const slo = b.job === 'sloth', bob = slo && b.moving ? Math.sin(b.walk * 1.4) * 1.5 : 0;
  shadow(b.x, b.y + 6, (slo ? 21 : 27) * sc, (slo ? 11 : 15) * sc, 0.26);
  ctx.save(); ctx.translate(b.x, b.y - 4 + bob); ctx.rotate(b.a); ctx.scale(sc, sc); MERC_DRAW[b.job](st, Math.max(0, b.jab || 0), b);
  if (!slo && (b.hitT > 0 || b.fightT > 0) && Math.floor(now * 6) % 2 === 0) { ctx.fillStyle = 'rgba(255,42,26,.75)'; blob(b.job === 'walrus' ? -40 : b.job === 'raccoon' ? -32 : -26, 0, 7, 6); } // (its tail blinks as a beaver's does)
  ctx.restore(); ctx.lineCap = 'butt';
}
const MERC_HEAD = { // face on, in a box 30 across round (0, 0)
  walrus(c) { c.fillStyle = '#6f503d'; mercE(c, 0, -1, 12, 11.4); c.fillStyle = '#8a6650'; mercE(c, 0, -2, 11, 10); c.fillStyle = '#fffbe8'; c.strokeStyle = MC.ink; c.lineWidth = 0.8; for (const q of [-1, 1]) { c.beginPath(); c.moveTo(q * 1.6, 5); c.lineTo(q * 6, 5); c.quadraticCurveTo(q * 5.4, 11, q * 3.2, 14.5); c.quadraticCurveTo(q * 2, 10, q * 1.6, 5); c.fill(); c.stroke(); } c.fillStyle = '#c9a58a'; mercE(c, -4, 3.4, 5.4, 4.4); mercE(c, 4, 3.4, 5.4, 4.4); c.fillStyle = '#111'; mercE(c, 0, -0.4, 2.5, 1.8); mercE(c, -5.4, -4.4, 1.5, 1.6); mercE(c, 5.4, -4.4, 1.5, 1.6); for (const q of [-1, 1]) for (const [x, y] of [[3, 3], [5, 4.6], [6.4, 2.6]]) mercE(c, q * x, y, 0.5, 0.5); },
  porcupine(c) { c.lineCap = 'round'; for (const [w, col, k0, k1] of [[2.4, '#1d1510', 0.3, 1], [1.5, '#f6ead0', 0.55, 0.72], [1.5, '#fffbe8', 0.9, 1]]) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); for (let i = 0; i < 15; i++) { const a = -Math.PI / 2 + (i - 7) * 0.235; c.moveTo(Math.cos(a) * 14 * k0, 3 + Math.sin(a) * 16.5 * k0); c.lineTo(Math.cos(a) * 14 * k1, 3 + Math.sin(a) * 16.5 * k1); } c.stroke(); } c.fillStyle = '#4a372a'; mercE(c, -6.6, -1, 2.4, 2.6); mercE(c, 6.6, -1, 2.4, 2.6); c.fillStyle = '#6d5342'; mercE(c, 0, 4, 8.4, 8); c.fillStyle = '#b89478'; mercE(c, 0, 7.4, 5, 4); c.fillStyle = '#111'; mercE(c, 0, 5.4, 2.2, 1.7); c.fillStyle = '#fff'; mercE(c, -3.6, 2, 2, 2.2); mercE(c, 3.6, 2, 2, 2.2); c.fillStyle = '#111'; mercE(c, -3.2, 2.2, 1.2, 1.4); mercE(c, 3.2, 2.2, 1.2, 1.4); },
  raccoon(c) { for (const q of [-1, 1]) { c.fillStyle = '#25252b'; mercE(c, q * 8, -8, 4.2, 4.6); c.fillStyle = '#e9eef5'; mercE(c, q * 8, -7.6, 2.2, 2.6); } c.fillStyle = '#7e808b'; mercE(c, 0, 0, 12.4, 10.6); c.fillStyle = '#f0f2f6'; mercE(c, -5, 1.4, 6.6, 6.6); mercE(c, 5, 1.4, 6.6, 6.6); c.fillStyle = '#212128'; mercE(c, -5.4, 0.8, 5.6, 3.7, -0.4); mercE(c, 5.4, 0.8, 5.6, 3.7, 0.4); c.fillStyle = '#7e808b'; c.fillRect(-1.6, -8, 3.2, 10); c.fillStyle = '#f0f2f6'; mercE(c, 0, 6, 4.4, 3.8); c.fillStyle = '#111'; mercE(c, 0, 4.2, 2.2, 1.7); c.fillStyle = '#ffe45c'; mercE(c, -4.6, 0.4, 1.7, 1.9); mercE(c, 4.6, 0.4, 1.7, 1.9); c.fillStyle = '#111'; mercE(c, -4.4, 0.5, 0.8, 1.4); mercE(c, 4.4, 0.5, 0.8, 1.4); },
  sloth(c) { c.fillStyle = '#8f7349'; mercE(c, 0, 0, 12.4, 11.6); c.fillStyle = '#ecd9ae'; mercE(c, 0, 1.2, 9.8, 9.2); c.fillStyle = '#5b442a'; mercE(c, -5.2, 1, 4.8, 2.6, -0.45); mercE(c, 5.2, 1, 4.8, 2.6, 0.45); c.fillStyle = '#111'; mercE(c, -4.2, 0.2, 1.6, 1.6); mercE(c, 4.2, 0.2, 1.6, 1.6); c.fillStyle = '#fff'; mercE(c, -3.8, -0.4, 0.5, 0.5); mercE(c, 4.6, -0.4, 0.5, 0.5); c.fillStyle = '#3a2a1c'; mercE(c, 0, 3.4, 2.8, 2); c.strokeStyle = '#3a2a1c'; c.lineWidth = 1.2; c.lineCap = 'round'; c.beginPath(); c.moveTo(-4.4, 5.8); c.quadraticCurveTo(0, 9, 4.4, 5.8); c.stroke(); },
};
const CAMP_COL = { N: ['#dbe7f2', '#7fa3c4'], E: ['#e6c98a', '#b98535'], W: ['#c96f3a', '#7f3c1e'], S: ['#7fae5a', '#47703a'] };
function drawMercCamp(q) { // a round-topped tent with a flag, a fire in front
  const { x, y } = q, [c1, c2] = CAMP_COL[q.bi]; ctx.save(); ctx.translate(x, y); ctx.lineJoin = 'round';
  shadow(4, 12, 66, 19, 0.25); ctx.strokeStyle = MC.ink; ctx.lineWidth = 2.5;
  ctx.fillStyle = c1; ctx.beginPath(); ctx.moveTo(-58, 12); ctx.lineTo(0, -82); ctx.lineTo(58, 12); ctx.quadraticCurveTo(0, 26, -58, 12); ctx.fill(); ctx.stroke();
  ctx.fillStyle = c2; for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(0, -82); ctx.lineTo(s * 43, 16); ctx.lineTo(s * 28, 18.5); ctx.closePath(); ctx.fill(); }
  ctx.fillStyle = '#241810'; ctx.beginPath(); ctx.moveTo(0, -48); ctx.lineTo(18, 19.5); ctx.lineTo(-18, 19.5); ctx.closePath(); ctx.fill(); ctx.stroke();
  mkLimb('#5e3a1a', 4, [0, -80], [0, -112]); const w = Math.sin(now * 3 + q.i) * 3; ctx.fillStyle = MC.red; ctx.beginPath(); ctx.moveTo(2, -112); ctx.quadraticCurveTo(18, -116 + w, 34, -108 + w); ctx.lineTo(30, -94 + w); ctx.quadraticCurveTo(16, -99 + w, 2, -94); ctx.closePath(); ctx.fill(); ctx.lineWidth = 1.8; ctx.stroke();
  ctx.font = '13px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.fillText('⚔️', 16, -99 + w * 0.7);
  ctx.restore(); ctx.lineCap = 'butt';
}
function mercMark(c, x, y, s, done) { // on the map and minimap, the same for all (the owner's); a tick once hired
  c.save(); c.translate(x, y); c.scale(s, s); c.beginPath(); c.arc(0, 0, 14, 0, 7); c.fillStyle = MC.red; c.fill(); c.strokeStyle = '#3b2412'; c.lineWidth = 2.6; c.stroke();
  c.lineCap = 'round'; for (const q of [-1, 1]) { c.strokeStyle = '#3b2412'; c.lineWidth = 5; c.beginPath(); c.moveTo(q * -6.4, -7); c.lineTo(q * 6, 6.4); c.stroke(); c.strokeStyle = '#fffbe8'; c.lineWidth = 2.8; c.beginPath(); c.moveTo(q * -6.4, -7); c.lineTo(q * 3.4, 3.6); c.stroke(); c.strokeStyle = '#ffd98a'; c.beginPath(); c.moveTo(q * 1, 6.4); c.lineTo(q * 6.2, 1.6); c.moveTo(q * 3.6, 4); c.lineTo(q * 6.4, 7); c.stroke(); }
  if (done) { c.fillStyle = '#3f8f35'; c.strokeStyle = '#3b2412'; c.lineWidth = 2; c.beginPath(); c.arc(10, -10, 7, 0, 7); c.fill(); c.stroke(); c.strokeStyle = '#fff'; c.lineWidth = 2.4; c.beginPath(); c.moveTo(6.8, -10); c.lineTo(9.4, -7.4); c.lineTo(13.4, -12.6); c.stroke(); }
  c.restore();
}
function mercGround() { for (const q of MERCS) if (q.x && onScreen(q.x, q.y, 200)) { ctx.fillStyle = 'rgba(122,84,46,.5)'; blob(q.x, q.y + 38, 100, 56); } }
function mercSprites(sprites) {
  for (const q of MERCS) if (q.x && onScreen(q.x, q.y, 220)) {
    sprites.push({ x: q.x, y: q.y + 12, gy: q.y, f: () => drawMercCamp(q) });
    sprites.push({ x: q.x, y: q.y + 44, gy: q.y, f: () => { const x = q.x - 58, y = q.y + 44; mkLimb('#5e3a1a', 6, [x - 11, y + 2], [x + 11, y - 3]); mkLimb('#7a4b25', 6, [x - 11, y - 3], [x + 11, y + 2]); ctx.lineCap = 'butt'; flame(x, y, 1.1, q.i); } });
    if (band.on !== q.id && !mercOff.some(b => b.job === q.id)) { // at home (one resting sleeps)
      const rest = band.rest[q.id] > 0, b = { job: q.id, x: q.x + 22, y: q.y + 52, a: Math.PI / 2 + Math.sin(now * 0.6 + q.i) * 0.12, moving: false, jab: 0 };
      sprites.push({ x: b.x, y: b.y, f: () => { drawMerc(b); if (rest) { ctx.font = '900 13px Trebuchet MS, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#c9d6ff'; ctx.fillText('z z z', b.x, b.y - 30 - Math.sin(now * 3) * 3); } } });
    }
  }
  for (const b of mercOff) if (onScreen(b.x, b.y, 60)) sprites.push({ x: b.x, y: b.y, f: () => { ctx.save(); ctx.globalAlpha = Math.max(0, Math.min(1, ((b.hurt ? LIMP_T : BYE) - b.t) / 1.2)); drawMerc(b); if (b.hurt) { ctx.font = '900 13px Trebuchet MS, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.fillText('🩹', b.x, b.y - 30); } ctx.restore(); } });
}
function mercOver() {
  for (const s of quills) { const c = Math.cos(s.a), n = Math.sin(s.a), t = Math.min(60, QUILL_R - s.left), g = ctx.createLinearGradient(s.x, s.y, s.x - c * t, s.y - n * t); g.addColorStop(0, 'rgba(255,250,225,.9)'); g.addColorStop(1, 'rgba(255,250,225,0)'); if (t > 4) { ctx.strokeStyle = g; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - c * t, s.y - n * t); ctx.stroke(); }
    for (const [w, col, k] of [[6, '#1d1510', 26], [3.4, '#fffbe8', 24], [3.4, '#3a2a1c', 15], [3.4, '#fffbe8', 8]]) mkLimb(col, w, [s.x, s.y], [s.x - c * k, s.y - n * k]); ctx.lineCap = 'butt'; }
  for (const r of rakes) drawRake(r);
  for (const m of mends) { // a warm golden ray from the staff to each one it heals, and a ring and sparks round them
    const k = (now - m.t0) / 0.9, f = 1 - smooth((k - 0.35) / 0.65), [x0, y0] = staffTip(m.a), g = smooth(k / 0.18), x1 = x0 + (m.b.x - x0) * g, y1 = y0 + (m.b.y - 6 - y0) * g; if (k < 0 || f <= 0) continue;
    if (m.a !== m.b) for (const [w, col, al] of [[7, '#ffb52e', 0.16], [3, '#ffcf5c', 0.34], [1.2, '#fff6d6', 0.6]]) { ctx.globalAlpha = al * f; mkLimb(col, w * (0.7 + 0.3 * f), [x0, y0], [x1, y1]); }
    if (g >= 1) { ctx.globalAlpha = 0.16 * f; ctx.fillStyle = '#ffc64a'; blob(m.b.x, m.b.y - 2, 22, 16); ctx.globalAlpha = 0.5 * f; ctx.strokeStyle = '#ffd98a'; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.ellipse(m.b.x, m.b.y + 3, 14 + 15 * k, 9 + 10 * k, 0, 0, 7); ctx.stroke();
      ctx.globalAlpha = 0.7 * f; for (let i = 0; i < 5; i++) { const a = i * 1.26 + m.b.x, q = 15 + (i % 2) * 6; ctx.fillStyle = i % 2 ? '#fff1c0' : '#ffc64a'; blob(m.b.x + Math.cos(a) * q, m.b.y - 4 + Math.sin(a) * q * 0.6 - k * (18 + i * 4), 1.8, 1.8); } }
    ctx.globalAlpha = 1; ctx.lineCap = 'butt';
  }
}

// ---------- unit help ----------
// The owner's, 2026-12-30: tapping a job's bar on the Family page (anywhere but − and +) opens a small page on that
// unit (#unit): a looping scene of it at work, a few words and, where the player can direct it (demolition, stalkers), the
// action with a scene of its own. The scenes are drawn by the game's own sprite functions, with `ctx` pointed at the
// page's canvas (inScene), so a unit always looks here as it does on the field, its tools included. Nothing in them is
// alive: each is worked out afresh from the secs into its loop, and touches no game state.
const HELP_W = 280, HELP_H = 140; // a scene's size, world px; the canvas scales it to fit
const metres = px => Math.round(px / CELL * M_PER_CELL) + ' m';
// lines: [icon, words]. act: what the player can do with them. Read when the page opens, so numbers follow the upgrades
const UNIT_HELP = {
  worker: { len: 7.6, scene: sceneWorker, lines: () => [
    ['🪓', '<b>Chop trees</b> around you and run the wood to the nearest dam.'],
    ['🌊', 'Or drop it in <b>nearer water</b> that leads to a dam: it floats home.'],
    ['🥩', 'Fetch <b>meat</b> before it spoils.'],
    ['⚠️', 'Can\'t fight. Keep them guarded.']] },
  demo: { len: 7.4, scene: sceneDemo, lines: () => [
    ['🧨', '<b>Blast cliffs</b> near you, all on one block at a time.'],
    ['💎', 'Carry home the <b>gems</b> they find in the rock.'],
    ['⚠️', 'Can\'t fight. Keep them guarded.']],
    act: { len: 6.4, scene: sceneAim, nm: 'Tap a cliff block', tx: () => `The whole crew works on that one. It must be within ${metres(DEMO_LEAVE)} of you. Natural strategy only.` } },
  warrior: { len: 5.6, scene: sceneWarrior, lines: () => [
    ['🗡️', '<b>Tough fighters</b> who spear enemies up close.'],
    ['🛡️', 'Pull enemies off your other beavers.'],
    ['🦅', 'Can only reach birds when they swoop low.']] },
  archer: { len: 5.6, scene: sceneArcher, lines: () => [
    ['🏹', '<b>Hit hard from range</b>, behind the warriors.'],
    ['🦅', 'Hit birds even high in the air.'],
    ['⚠️', 'Frail: half a warrior\'s health.']] },
  stalker: { len: 7, scene: sceneStalker, lines: () => [
    ['🥷', '<b>Walk ahead unseen</b> and warn you of enemies.'],
    ['🗡️', 'Run in as shadows and <b>stab from behind</b> whatever is fighting your other beavers.'],
    ['🙈', `Each makes enemies notice you ${Math.round(HUSH * 100)}% later, ${Math.round(HUSH_MAX * 100)}% at most.`]],
    act: { len: 6.4, scene: sceneAmbush, nm: 'Double tap an enemy', tx: () => `Or its icon over a stalker. Up to ${AMB_N} surround it and strike together for ${AMB_X}× damage. It must be within ${metres(AMB_REACH)} of you. Not birds, and not in Retreat.` } },
  healer: { len: 5.4, scene: sceneHealer, lines: () => [
    ['✨', `Every ${MEND_CD} seconds, heal the <b>${healN()} most hurt</b> beavers.`],
    ['💪', 'They heal together: more healers, stronger heals.'],
    ['📏', `Reach ${metres(MEND_R)} from you, in every strategy.`]] },
};
let unitJob = null, unitT0 = 0;
function setUnit(job) { // null closes it
  unitJob = job; unitEl.classList.toggle('hidden', !job);
  if (!job) return;
  const k = KJOBS.find(q => q.j === job), U = UNIT_HELP[job], li = ([ic, tx]) => `<li><i class="em">${ic}</i><span>${tx}</span></li>`;
  unitT0 = now;
  $('unitIc').textContent = k.ic; $('unitT').textContent = k.nm; $('unitStrip').style.background = k.col;
  $('unitUl').innerHTML = U.lines().map(li).join('');
  $('unitAct').classList.toggle('hidden', !U.act);
  if (U.act) { $('unitActT').textContent = U.act.nm; $('unitActTx').textContent = U.act.tx(); }
  $('unitBody').scrollTop = 0;
  for (const c in keys) keys[c] = false; // (or a held key would walk on under it)
}
$('unitX').onclick = () => setUnit(null);
unitEl.onclick = e => { if (e.target === unitEl) setUnit(null); }; // a tap outside it
for (const { k, row, $minus } of kRows) {
  row.onclick = e => { if (!e.target.closest('.kB') && e.clientX < $minus.getBoundingClientRect().left - 3) setUnit(k.j); }; // (a near miss of − or +, or a tap on a greyed one, isn't a tap on the bar)
  row.querySelector('.kNm').onkeydown = e => { if (e.key === 'Enter') { e.stopPropagation(); setUnit(k.j); } };
}
function drawUnitHelp() {
  const U = UNIT_HELP[unitJob], t = now - unitT0;
  inScene($('unitCv'), U, t);
  if (U.act) inScene($('unitActCv'), U.act, t);
}
function inScene(c, S, t) {
  const w = c.clientWidth, dpr = Math.min(3, window.devicePixelRatio || 1), pw = Math.round(w * dpr), ph = Math.round(w * dpr * HELP_H / HELP_W);
  if (!w) return;
  if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; }
  const main = ctx, q = t % S.len;
  ctx = c.getContext('2d');
  try {
    ctx.setTransform(pw / HELP_W, 0, 0, ph / HELP_H, 0, 0);
    ctx.globalAlpha = 1; ctx.lineCap = 'butt'; ctx.lineJoin = 'round'; ctx.textBaseline = 'alphabetic';
    const grass = `rgb(${GROUND.base})`;
    ctx.fillStyle = grass; ctx.fillRect(0, 0, HELP_W, HELP_H);
    ctx.fillStyle = 'rgba(60,120,45,.35)'; for (let i = 0; i < 16; i++) blob(hash(i, 3, 1) * HELP_W, hash(i, 3, 2) * HELP_H, 5 + hash(i, 3, 4) * 9, 2 + hash(i, 3, 5) * 2);
    S.scene(q);
    ctx.globalAlpha = 1 - Math.min(smooth(q / 0.3), smooth((S.len - q) / 0.3)); // the loop's seam: everything fades to bare grass and back
    ctx.fillStyle = grass; ctx.fillRect(0, 0, HELP_W, HELP_H);
  } finally { ctx = main; }
}
// ---- what the scenes are made of
const part = (t, a, b) => Math.max(0, Math.min(1, (t - a) / (b - a)));
const since = (t, list) => list.reduce((n, h) => t >= h ? t - h : n, 99); // secs since the last of these times (99: none yet)
const jabOf = age => age < 0.25 ? 1 - age * 4 : 0;
const actor = (job, o) => ({ job, x: 0, y: 0, a: 0, age: 0, chomp: 0, walk: 0, moving: false, jab: 0, logs: 0, ...o });
// where somebody is on a walk through [secs, x, y] points, and which way they face (`rest`: which way once they stand)
function walkAt(t, pts, rest) {
  let i = 0; while (i < pts.length - 2 && t >= pts[i + 1][0]) i++;
  const [t0, x0, y0] = pts[i], [t1, x1, y1] = pts[i + 1], u = part(t, t0, t1), d = Math.hypot(x1 - x0, y1 - y0), moving = u > 0 && u < 1 && d > 1;
  return { x: x0 + (x1 - x0) * u, y: y0 + (y1 - y0) * u, moving, walk: t * 11, a: moving || rest === undefined ? Math.atan2(y1 - y0, x1 - x0) : rest };
}
function cast(list) { // beavers, wolves and whatever has its own f(), the farthest up first
  for (const b of [...list].sort((p, q) => p.y - q.y)) {
    if (b.f) b.f(); else if (b.wolf) sceneWolf(b);
    else if (b.job === 'stalker') drawStalker(b, kitScale(b)); else drawBeaver(b, kitScale(b), (AGE_FUR[b.job] || AGE_FUR.worker)[0]);
  }
}
const theWolf = (o, hits, dmg, t) => { const n = hits.filter(h => t >= h).length, age = since(t, hits); return { wolf: true, bite: 0, walk: 0, mhp: 1, hp: Math.max(0, 1 - n * dmg), hurt: age < 0.18 ? 1 : 0, gone: n * dmg >= 0.999 ? age : 0, ...o }; };
function sceneWolf(w) {
  if (w.gone > 0.45) return;
  ctx.save(); ctx.globalAlpha = 1 - part(w.gone, 0.1, 0.45);
  ctx.translate(w.x, w.y); ctx.scale(0.85, 0.85); drawWolf({ ...w, x: 0, y: 0 }); ctx.restore();
}
function spray(x, y, a, age, cols, n = 9) { // drops or chips thrown the way of a, gone in 0.6s
  if (age > 0.6) return;
  ctx.save(); ctx.globalAlpha = 1 - part(age, 0.3, 0.6);
  for (let i = 0; i < n; i++) { const b = a + (hash(i, 7, 1) - 0.5) * 1.8, d = (30 + hash(i, 7, 2) * 80) * Math.min(age, 0.35); ctx.fillStyle = cols[i % cols.length]; blob(x + Math.cos(b) * d, y + Math.sin(b) * d - Math.sin(part(age, 0, 0.35) * Math.PI) * 10, 1.8, 1.8); }
  ctx.restore();
}
const BLOODY = ['#b3121b', '#7a0a10'], ROCKY = ['#8d8a83', '#a09c93', '#5f5b55'];
function rise(s, x, y, age, col) { // words that float up
  if (age < 0 || age > 1.2) return;
  ctx.save(); ctx.globalAlpha = 1 - part(age, 0.7, 1.2); ctx.font = '900 14px Trebuchet MS, sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 3.5; ctx.strokeStyle = '#3b2412'; outText(s, x, y - age * 16, col); ctx.restore();
}
function finger(x, y, t, taps) { // a finger that comes, taps at these times and goes
  const k = part(t, taps[0] - 0.7, taps[0] - 0.15) * (1 - part(t, taps[taps.length - 1] + 0.35, taps[taps.length - 1] + 0.7)); if (k <= 0) return;
  ctx.save();
  for (const h of taps) { const u = part(t, h, h + 0.45); if (u > 0 && u < 1) { ctx.strokeStyle = `rgba(255,255,255,${1 - u})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, 5 + 17 * u, 0, 7); ctx.stroke(); } }
  const press = Math.max(0, ...taps.map(h => 1 - Math.abs(t - h) / 0.12));
  ctx.globalAlpha = k; ctx.fillStyle = '#fff'; ctx.font = '26px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('👆', x + 2, y + 31 - 6 * press + 14 * (1 - k)); ctx.restore();
}
// ---- the scenes, t secs into each
function sceneWorker(t) {
  const T = TYPES[1], bites = [0.5, 0.95, 1.4, 1.85, 2.3, 2.75], down = 2.75, tx = 92, ty = 90, n = bites.filter(h => t >= h).length, age = since(t, bites);
  // the dam's edge
  ctx.fillStyle = waterCol(0, { N: 0, S: 0, E: 0 }); blob(292, 74, 71, 71); ctx.fillStyle = waterCol(1, { N: 0, S: 0, E: 0 }); blob(292, 74, 65, 65);
  for (let i = 0; i < 3; i++) { ctx.fillStyle = i % 2 ? '#7a4b25' : '#8b5a2b'; ctx.beginPath(); ctx.roundRect(240 + i * 5, 84 + i * 11, 60, 9, 4); ctx.fill(); ctx.fillStyle = '#e1b77e'; blob(243 + i * 5, 88.5 + i * 11, 3, 4); }
  if (t > down) { ctx.fillStyle = '#6b4423'; blob(tx, ty - 1, 6, 4); ctx.fillStyle = '#e1b77e'; blob(tx, ty - 3, 5, 3); }
  const crew = [[tx - 24, ty + 1, 0, 222, 66], [tx + 15, ty + 20, -2.2, 227, 100]].map(([x, y, a, dx, dy], i) => {
    const s = 3.6 + i * 0.12, w = walkAt(t, [[0, x, y], [s, x, y], [s + 1.4, dx, dy], [s + 1.8, dx, dy], [s + 3.1, x, y]], t < s ? a : t < s + 1.8 ? 0 : a);
    return actor('worker', { ...w, chomp: t < down + 0.2 ? Math.max(0, 1 - age / 0.22) : 0, logs: t > down + 0.3 && t < s + 1.4 ? 3 : 0 });
  });
  const tree = { key: 'help', t: 1, cx: 0, cy: 0, x: tx, y: ty }; // (just under full opacity, so it can hold no wasps' nest)
  cast([...crew, { y: ty, f() {
    if (t < down) {
      shadow(tx + 4, ty, T.r * 0.8, T.r * 0.35, 0.18);
      if (n) hp.set('help', T.hp * (1 - n / bites.length)); try { drawTree(tree, 0.999, age); } finally { hp.delete('help'); }
    } else if (t < down + 1.3) { const p = part(t, down, down + 0.7); ctx.save(); ctx.translate(tx, ty); ctx.rotate(p * p * 1.5); ctx.translate(-tx, -ty); drawTree(tree, 0.999 * (1 - part(t, down + 0.7, down + 1.3)), 9); ctx.restore(); }
  } }]);
  if (age < 0.6) spray(tx, ty - 6, -Math.PI / 2, age, ['#f3d29a', '#6b4423'], 6);
  rise(`+${T.wood} 🪵`, tx, ty - 34, t - down - 0.4, '#ffe9a8'); rise('🪵 ✔', 222, 50, t - 5.05, '#9bffb0');
}
function sceneFight(t, hits, dmg, wx, wy, wa) { // the wolf that comes at them, and the blood
  const w = walkAt(t, [[0, 310, wy - 4], [1.1, wx, wy]], wa), n = part(t % 1, 0.45, 0.6);
  return theWolf({ ...w, bite: t > 1.2 && n > 0 && n < 1 ? Math.sin(n * Math.PI) : 0 }, hits, dmg, t);
}
function sceneWarrior(t) {
  const A = [1.4, 2.4, 3.4], B = [1.9, 2.9, 3.9], hits = [...A, ...B].sort((p, q) => p - q), w = sceneFight(t, hits, 1 / 6, 184, 80, Math.PI);
  const war = (x0, y0, x, y, js, d) => { const k = walkAt(t, [[0, x0, y0], [0.4 + d, x0, y0], [1.2 + d, x, y], [4.3 + d, x, y], [5.2 + d, x0, y0]], t < 0.4 + d || t > 4.6 ? 0 : Math.atan2(80 - y, 184 - x)); return actor('warrior', { ...k, jab: jabOf(since(t, js)) }); };
  cast([actor('worker', { x: 34, y: 82 }), war(80, 54, 140, 66, A, 0), war(80, 108, 143, 102, B, 0.1), w]);
  const age = since(t, hits), low = A.some(h => t - h === age); spray(w.x - 8, w.y - 8, low ? 0.3 : -0.4, age, BLOODY);
}
function sceneArcher(t) {
  const fly = 0.24, S = [[0.7, 0], [1.2, 1], [1.7, 0], [2.2, 1], [2.7, 0], [3.2, 1]], hits = S.map(s => s[0] + fly), w = sceneFight(t, hits, 1 / 6, 196, 78, Math.PI);
  const at = [[62, 46], [54, 112]], arch = at.map(([x, y], i) => actor('archer', { x, y, a: Math.atan2(w.y - y, w.x - x), jab: jabOf(since(t, S.filter(s => s[1] === i).map(s => s[0]))) }));
  if (w.gone) for (const b of arch) b.a = 0;
  cast([...arch, actor('warrior', { x: 151, y: 80, jab: t > 1.2 && t < 3.4 ? jabOf((t + 0.2) % 1) : 0 }), w]);
  for (const [s, i] of S) if (t >= s && t < s + fly) { const b = arch[i], k = (t - s) / fly, gx = w.x - 6, gy = w.y - 8, x0 = b.x + 14, y0 = b.y - 8; drawShot({ x: x0 + (gx - x0) * k, y: y0 + (gy - y0) * k, a: Math.atan2(gy - y0, gx - x0), t: (t - s) / 2, stone: tierOf('bow') === 0 }); }
  spray(w.x - 6, w.y - 8, 0, since(t, hits), BLOODY);
}
// a wall of three blocks. gone: which one is opened, at what time
const WALL = [186, 224, 262], WALL_Y = 88;
function sceneWall(t, which, opens, hits) {
  WALL.forEach((x, i) => {
    const l = x - 19, broke = i === which && t >= opens;
    if (broke) { for (let k = 0; k < 7; k++) { ctx.fillStyle = ROCKY[k % 3]; blob(l + 5 + hash(k, 9, 1) * 28, WALL_Y - 28 + hash(k, 9, 2) * 26, 2.5 + hash(k, 9, 3) * 3, 2 + hash(k, 9, 4) * 2); } return; }
    ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.fillRect(l, WALL_Y, 38, 5);
    ctx.fillStyle = '#5f5b55'; ctx.fillRect(l, WALL_Y - 16, 38, 16);
    ctx.fillStyle = CLIFF_LOOK_TOP[i]; ctx.beginPath(); ctx.roundRect(l, WALL_Y - 52, 38, 37, [i ? 0 : 8, i < 2 ? 0 : 8, 0, 0]); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.13)'; blob(x - 4, WALL_Y - 42, 8, 3.5);
    const n = i === which ? hits.filter(h => t >= h).length : 0; // cracks, more with each blast
    ctx.strokeStyle = '#2f2b27'; ctx.lineWidth = 1.8; ctx.beginPath();
    for (let k = 0; k < n; k++) { const a = k * 2.3 + 0.6; ctx.moveTo(x, WALL_Y - 33); ctx.lineTo(x + Math.cos(a) * 8, WALL_Y - 33 + Math.sin(a) * 7); ctx.lineTo(x + Math.cos(a + 0.35) * 16, WALL_Y - 33 + Math.sin(a + 0.35) * 14); } ctx.stroke();
  });
}
const CLIFF_LOOK_TOP = ['#8d8a83', '#9a968e', '#85827c'];
function sceneBlast(t, which, crew, volleys, gems) { // crew: [x, y] each; volleys: when they throw
  const x = WALL[which], y = WALL_Y - 34, throws = [], T = LOOK_T(tierOf('blast'));
  volleys.forEach(v => crew.forEach((c, i) => throws.push([v + i * 0.14, i])));
  const hits = throws.map(h => h[0] + DEMO_FLY), opens = hits[hits.length - 1];
  sceneWall(t, which, opens, hits);
  cast(crew.map((c, i) => actor('demo', { x: c[0], y: c[1], a: Math.atan2(y - c[1], x - c[0]), jab: jabOf(since(t, throws.filter(h => h[1] === i).map(h => h[0]))) })));
  for (const [s, i] of throws) { const k = (t - s) / DEMO_FLY; if (k < 0 || k >= 1) continue; const [cx, cy] = crew[i]; ctx.save(); ctx.translate(cx + (x - cx) * k, cy - 8 + (y - cy + 8) * k - Math.sin(k * Math.PI) * 34); ctx.rotate(k * 7.7); drawCharge(T, i); ctx.restore(); }
  for (const h of hits) drawBoom({ x, y, t0: now - (t - h), r: Math.min(38, BOOM_R[T]), T });
  spray(x, y, -Math.PI / 2, since(t, hits), t >= opens ? ROCKY : ['#ffb347', '#a09c93'], t >= opens ? 16 : 7);
  if (gems) { const u = t - opens; if (u > 0 && u < 1.6) rise(`+1 ${GEM_IC}`, x, y - 8, u * 0.75, GEM_TX); }
  return opens;
}
function sceneDemo(t) {
  const crew = [[74, 44], [58, 78], [74, 112]], opens = 4.7 + 0.28 + DEMO_FLY;
  sceneBlast(t, 0, crew, [0.7, 2.7, 4.7], true);
  if (t < opens) drawAim(WALL[0], WALL_Y - 34);
}
function sceneAim(t) {
  const crew = [[96, 48], [80, 82], [96, 116]], tap = 1.2, opens = 4.1 + 0.28 + DEMO_FLY;
  sceneBlast(t, 1, crew, [2.1, 4.1], false);
  if (t < tap) drawAim(WALL[0], WALL_Y - 34); else if (t < opens) drawPin(WALL[1], WALL_Y - 34);
  finger(WALL[1], WALL_Y - 34, t, [tap]);
}
const slashAt = (w, a, age, L = 34) => drawSlash({ x: w.x - Math.cos(a) * 8, y: w.y - 8, a: a + 1.2, t0: now - age, L });
function sceneStalker(t) {
  const draws = [1.75, 4.2], hits = draws.map(s => s + STAB_WIND), jabs = [0.6, 1.6, 2.6, 3.6];
  const w = theWolf({ x: 140, y: 76, a: Math.PI, bite: Math.max(0, Math.sin((t % 1) * Math.PI * 2 - 1)) }, [...jabs, ...hits].sort((p, q) => p - q), 1 / 6, t), out = since(t, draws);
  const k = walkAt(t, [[0, 40, 106], [0.4, 40, 106], [1.0, 128, 120], [1.45, 186, 104], [1.65, 186, 76], [5.2, 186, 76], [5.5, 178, 108], [6.6, 40, 106]], t < 0.5 || t > 6.4 ? 0 : Math.PI);
  const open = out < 90 ? smooth(out / 0.18) * (1 - smooth((out - STAB_OUT) / 0.3)) : 0, st = out < STAB_OUT ? out : null, hit = since(t, hits);
  const s = actor('stalker', { ...k, shade: smooth(t / 0.4) * (1 - open) * (1 - smooth((t - 6.3) / 0.3)), stabT: st, struck: st !== null && st >= STAB_WIND, lash: Math.max(0, 1 - hit * 4) });
  cast([actor('warrior', { x: 94, y: 74, jab: jabOf(since(t, jabs)) }), w, s]);
  if (hit < 0.6) { slashAt(w, Math.PI, hit); spray(w.x + 4, w.y - 8, Math.PI, hit, BLOODY); }
}
function sceneAmbush(t) {
  const taps = [0.9, 1.15], go = 1.35, st = 2.7, end = st + AMB_WIND + AMB_DASH, off = end + AMB_HOLD, R = 46, wx = 176, wy = 74;
  const w = theWolf({ x: wx, y: wy, a: 0.3 + Math.sin(t * 1.3) * 0.25 }, [end - 0.06], 1, t);
  const from = [[40, 42], [30, 74], [40, 106]], ang = [-2.0, Math.PI, 2.0].map((a, i) => i === 1 ? a : a * 0.55); // round it: above, before and below
  const g = { f: w, x: wx, y: wy, st: t >= st ? 'hit' : 'go', t: t - st, dash: t >= st + AMB_WIND };
  g.m = from.map(([fx, fy], i) => {
    const p0 = [wx + Math.cos(ang[i]) * R, wy + Math.sin(ang[i]) * R], p1 = [wx - Math.cos(ang[i]) * R, wy - Math.sin(ang[i]) * R], there = go + 1 + i * 0.1, face = Math.atan2(wy - p0[1], wx - p0[0]);
    if (t >= st && t < off) { const u = smooth(part(t, st + AMB_WIND, end)); return actor('stalker', { x: p0[0] + (p1[0] - p0[0]) * u, y: p0[1] + (p1[1] - p0[1]) * u, a: face, p0, p1, amb: g, inPlace: true, lash: g.dash ? 1 : 0 }); }
    const k = t < st ? walkAt(t, [[0, fx, fy], [go, fx, fy], [there, ...p0]], t < go ? 0 : face) : walkAt(t, [[off, ...p1], [off + 1.7, fx, fy]], 0);
    return actor('stalker', { ...k, inPlace: t >= there, shade: smooth((t - go) / 0.25) * (1 - smooth((t - off - 1.3) / 0.3)) });
  });
  if (t >= taps[1] && !g.dash) drawAmbushMark(g);
  cast([w, ...g.m]);
  if (t >= end - 0.06) g.m.forEach((b, i) => slashAt(w, ang[i], t - end + 0.06 - i * 0.04, 38));
  spray(wx, wy - 8, 0, t - end + 0.06 < 0 ? 99 : t - end + 0.06, BLOODY, 14);
  if (t >= off) drawSmoke({ x: wx, y: wy - 6, r: 46, t0: now - (t - off), s: 3, life: 1.3 });
  finger(wx, wy - 6, t, taps);
}
function sceneHealer(t) {
  const beat = 0.3 + MEND_CD, age = t - beat, heal = '+' + numStr(healHp() * 2), wand = t < beat ? part(t, 0.3, beat) : Math.max(0, 1 - age * 6);
  const hurt = [['warrior', 168, 42, 0.3], ['worker', 204, 80, 0.45], ['archer', 168, 116, 0.35]].map(([j, x, y, h]) => actor(j, { x, y, h, glowT: age >= 0 ? now - age : -9 }));
  for (const b of hurt) drawGlowUnder(b);
  cast([...[48, 102].map(y => actor('healer', { x: 84, y, wand, prayT: age >= 0 ? now - age : -9 })), ...hurt]);
  for (const y of [48, 102]) drawWandGlow({ x: 84, y, a: 0, wand, prayT: age >= 0 ? now - age : -9 }, kitScale({}), darkness()); // (at night the beaver itself leaves the glow out)
  for (const b of hurt) { const f = b.h + 0.5 * smooth(age / 0.4); hpBar(b.x - 13, b.y - 27, 26, 4.5, 26 * f, f > 0.6 ? '#7fffa0' : '#ff6b8a'); rise(heal, b.x + 32, b.y - 6, age, '#7fffa0'); }
}

// ---------- loop ----------
let last = performance.now(), miniLast = 0;
function frame(t) {
  // never negative: closing the map sets `last` to the clock, and the browser can hand the next frame a time taken
  // just before that. A negative step runs every countdown backwards; a forager's bite then grew past 1 and its
  // ripple was drawn with a negative radius, which throws and stops this loop for good (seen in a throttled test page).
  const dt = Math.max(0, Math.min(0.05, (t - last) / 1000)); last = t;
  if (mapOpen) { drawMap(); requestAnimationFrame(frame); return; } // the world waits while you read the map
  if (bagOpen) { requestAnimationFrame(frame); return; } // and while you look through your treasures
  if (GODVIEW) { godStep(dt); godDraw(); godMarkers(); requestAnimationFrame(frame); return; }
  if (WALK) walkStep();
  update(dt);
  updateLead(dt);
  document.body.classList.toggle('safe', inSafeZone(player.x, player.y));
  document.body.classList.toggle('canSleep', canSleep());
  refreshWhere();
  if (t - miniLast > 120) { miniLast = t; drawMini(); } // the minimap, about 8 times a second
  draw();
  drawJoystick();
  if (unitJob) drawUnitHelp();
  requestAnimationFrame(frame);
}

// ---------- the view's settings ----------
// The ⚙️ beside the map's ? (the owner's, 2026-12-30): how far the view shifts, how long it takes, and the game's zoom.
// Kept on this device (localStorage db3_view: { m, t, z }), not in the save, so starting over leaves them alone.
// Each: [id, least, most, step, what it starts at, how it reads]. Zoom is in % of ZOOM0, 5 a step (the owner's).
const VIEW_SET = {
  z: [70, 130, 5, 100, v => `${v}%`],
  m: [0, 6, 0.5, LEAD_M, v => v ? `${v} m` : 'Off'],
  t: [0.5, 4, 0.25, LEAD_T, v => `${v} s`],
};
const view = { z: 100, m: LEAD_M, t: LEAD_T }, setEl = $('set');
function applyView() {
  lead.m = view.m; lead.t = view.t;
  if (!GODVIEW) ZOOM = ZOOM0 * view.z / 100;
  for (const k in VIEW_SET) {
    const [lo, hi, , , tx] = VIEW_SET[k], el = setEl.querySelector(`[data-set="${k}"]`);
    el.querySelector('b').textContent = tx(view[k]);
    const [less, more] = el.querySelectorAll('button'); less.disabled = view[k] <= lo; more.disabled = view[k] >= hi;
  }
}
function setView(k, v) {
  const [lo, hi, step] = VIEW_SET[k];
  view[k] = Math.max(lo, Math.min(hi, Math.round(v / step) * step));
  try { localStorage.setItem('db3_view', JSON.stringify(view)); } catch (e) {}
  applyView();
}
function loadView() {
  try { const o = JSON.parse(localStorage.getItem('db3_view')) || {}; for (const k in VIEW_SET) if (isFinite(o[k]) && o[k] !== null) view[k] = Math.max(VIEW_SET[k][0], Math.min(VIEW_SET[k][1], +o[k])); } catch (e) {}
  applyView();
}
function openSet(open) { setEl.classList.toggle('hidden', !open); $('mapSet').classList.toggle('on', open); }
$('mapSet').onclick = e => { e.stopPropagation(); openSet(setEl.classList.contains('hidden')); };
for (const k in VIEW_SET) setEl.querySelectorAll(`[data-set="${k}"] button`).forEach((b, i) => { b.onclick = e => { e.stopPropagation(); setView(k, view[k] + (i ? 1 : -1) * VIEW_SET[k][2]); }; });
$('setReset').onclick = e => { e.stopPropagation(); for (const k in VIEW_SET) setView(k, VIEW_SET[k][3]); };

// ---------- startup ----------
// The build menu reopens if it was open when the game was last saved. This runs here, after every `const` above
// exists: opening it asks canalSpot() -> treeAt() -> campClearing(), which reads constants declared far below the
// build section, and run from there it threw before the first frame whenever a tree cell was in reach of the player
// (a green screen on every load until the cookie was cleared).
loadHunt(); loadFriends(); loadBand(); loadFloats(); huntSetup(); refreshBag(); // (before anything asks for a tree near one)
setBuild(getCookie('db3_build_open') === '1');
loadEvent(); // (an event that was running when the game was last saved)
for (const d of allDams()) clearDamGround(d); // (dams built before ponds needed clear ground: no block over the water)
if (FORMTEST) formTestStart();
if (GODVIEW) godStart();
if (WALK) walkStart();
loadView();
refreshUI();
// a new game starts with no family at all: point the player at the first thing to do
if (!GODVIEW && famSize() === 0 && !state.females.some(f => f.st !== 'wild')) setTimeout(() => { if (famSize() === 0) floatText(player.x, player.y - 70, '💕 Follow a pink arrow: find a female', '#ff9ecf', 17); }, 1500);
requestAnimationFrame(frame);

// the strategy button (wired down here because refreshStance() reads `state`, which is declared after the strategy section)
$('stanceBtn').onclick = cycleStance;
refreshStance();

// ---------- debug hook ----------
// Tests drive the game from the console through window.__beaver (see CLAUDE.md, Running and testing locally).
window.__beaver = { HILL, hillBare, kitLight, shadow, HILL_LOOK, hillLook, WALK, walkHill, walkTo, drawAll: draw, hillK, hillIn, hillH, hillMemo,
  MERCS_ON,
  updateMercs, giraffeN,
  // the mercenaries
  band, MERCS, MERC_ROOM, MERC_LV, hire, hireNo, setHire, get hireAt() { return hireAt; }, bringMerc, mercNo, buyMerc, mercCost, mercHp, mercDmg, mercN, mercCd, mercStat, mercBody, isMerc, mercSpot, setBag, famRoom, quills, rakes, mends,
  // the game itself
  state, player, buddies, field, update, save, SPEED, KIT_SPEED, FIGHTER_SPEED, SLOW_SP, MED_SP, FAST_SP, HAUL_SPEED, VW, VH,
  // run the game fast for `secs` seconds of game time (balance tests)
  sim(secs, step = 1 / 30) { for (let t = 0; t < secs; t += step) update(step); refreshUI(); return { wood: Math.floor(state.wood), felled: state.felledCount }; },
  // the world: trees, terrain, paths, wasp nests
  canStand, openSpot, nearYou, yourSide, treePlaces, treeSlot,
  TYPES, TREE_CREW, NIGHT_WOOD, treeAt, treeKind, fell, biome, terrain, isCliff, isWater, findPath, clearLine, hasNest, popNest, nestCell, wasps, DENSITY, DENSITY_KM2, homes, homeSize, homeSite, firstPlace, STACK_M, homeGen, homeResting, homeCleared, HOME_REST, homeRest,
  // upgrades
  HEART_TIERS, HEART_N, maxHp, heartCost, workerHp, W_HP, COAT_N, coatCost, GEM_SHARE, GEM_CAP, gemShare, gemsIn, dropGems, TRACKS, TR, UPS, TIER_L, TIER_N, LAD_LV, LAD_TIER, LAD_PRICE, TIER_X, ladAdd, LOOK_T, ladX, lvBought, levelCost, WOOD_TIERS, tierOf, stepOf, trackCost, trackGems, TIER_GEMS, trackMax, tierUpCost, trackDesc, buyTrack, buy,
  chopHand, kitCap, kitDmg, capOf, maxHpOf,
  // the family: jobs, growing up, the fan, the nap, strategy
  newKit, addKits(n) { for (let i = 0; i < n; i++) { newKit('idle', player.x + (Math.random() - .5) * 60, player.y + (Math.random() - .5) * 60); state.fam.idle++; } refreshUI(); },
  healHp, healN, healTotal, updateHealers, MEND_CD, MEND_R,
  // stalkers
  hushX, stabDmg, STAB_CD, AMB_X, SCOUT_R, ambs, ambush, tapStalk, foeAtTap, unseen, roused, rouse, stalkSpot, beaverTargets, eagles, scoutMarks: () => scoutMarks,
  assign, restAll, roleN, famSize, crewSize, crewTop, popCap, damGrowCost, damFull, damTop, sizeLv, DAM_GROWS, POP_BASE, POP_PER, hurtBeaver, killKit, graves,
  fightsOff, edgePulse, pulses, cries, hurtBeaver, PULSE_WOLF, PULSE_HORDE, growUp, ageN, setAge: a => { selAge = a; refreshUI(); }, ageSpd, AGE_X, AGE_HP, AGE_LOAD, AGE_SPD, GROW_N, GROW_MEAT, GROW_T, meats, MEAT_DROP, MEAT_SPOIL, MEAT_CAP, meatCap, dropMeat, putMeat, updateMeat, growing, grownUp,
  lead, viewX, updateLead, onScreen, draw, view, setView, get ZOOM() { return ZOOM; }, KIT_SZ, YOU_SZ, AGE_SC, kitScale, escortSpot, defRings, napSpots, treeRing, workFan, fan: () => ({ a: fanA }), get napDam() { return napDam; }, setStance, cycleStance, STANCES,
  // fighters
  FIGHT_SZ, MELEE, FIGHT_ROOM, hogPick, foxPick, wolfPick, newWolf, bloods, bloodSpray, jabExt, JAB_REACH, JAB_LUNGE, pickFoe, assignFighters, foeScan, engaged, goFor, GO_R, GO_LEAVE, holdOff: () => holdOff, CHASE_OFF, jabDmg, spearDmg, armorHp, bowDmg, garbHp, archerAI, arrows, foesNear, hitFoe,
  // demolition and cliffs
  demoAI, demoFocus, demoPick, tapBlock, blockAt, demoSlot, demoFan, get demoPin() { return demoPin; }, DEMO_LEAVE_M: 20, BOOM_R, demoDmg, blastBlocks, BLAST_DMG, BLAST_NEAR, blastAt, dynas, blastPend, DEMO_RANGE, DEMO_CD, DEMO_SEEK, DEMO_LEAVE, DEMO_LEASH, CLIFF_HP, cliffHp, cliffLv, rawCliff, huntGround, holeGround, lakeIn, CLIFF_HIGH, chewCliff, cliffDmg, openCliff, blasted,
  // females and births
  spawnMate, mateFar, MATE_RESPAWN, get mateDebt() { return mateDebt; }, byState, nestRoom, nestHasRoom, LITTER, birth, leavers,
  // dams, canals, water routes
  allDams, outposts, restDam, damAt, damZone, inSafeZone, damGrowCost, damBuildCost, outpostCost, outpostSpot, placeOutpost, damNames, damName, nameDam,
  floats, floatD, floatNext, floatSpot, floatMap, updateFloats, FLOAT_SP, FLOAT_MAX, get flOpen() { return flHeap.length; }, get flR() { return flR; },
  canals, canalSpot, digCanal, setDigging, canalArt, DIG_R, CANAL_SEEK, waterDist, get openWater() { return openWater; }, waterAfresh() { waterKey = waterDams = ''; }, haulRoute, backRoute,

  // lily ponds (where beavers grow up)
  ponds, pondOf, coveOf, inCove, lilyC, pondSize, updatePonds,
  // the safe zone and the threat curve
  PEACE_R, zoneR, inZone, holdKit, holdInZone, ventureForth, THREAT, landThreat, foeThreat, threatR, threatAt, threatCell, threatHere,
  // day and night
  DAY_LEN, NIGHT_LEN, CYCLE, sleepNight,
  // enemies
  herd, HERD, herdHome, herdSize, newGrazer, updateHerds, hitHerd, bleat, bleats, CRY_R, HERD_RUN, homesNear,
  wilds, WILD, wildAt, wildHome, newWild, updateWilds, hitWild, rocks, RODENT_OF, rodentHome, throwRock, updateRocks, RODENT_HP, RODENT_DMG, ROCK_RANGE,
  snakes, SNAKE_KINDS, SNAKE_HP, SNAKE_DMG, snakeDen, snakeGroup, updateSnakes, hitSnake,
  GRACE_T, graced, dropSpot, atStore, exitSpot, STORE_PAD, get napDamNow() { return napDam; }, wolves, WOLF_KINDS, clearingAt, gladeAt, bareCell, CLEARINGS, packSize, packGrow, soloStats, SOLO, swipes, HUNTER_KINDS, kindRoll, wildMix, popNest, wolfMix, kindShares, KIND_X, lvMul, LV_PACK, LV_SOLO, LV_STEP, LV_GROW, mainLevel, LV_FROM, LV_EARLY, EAGLE_KINDS, EAGLE_HP, EAGLE_DMG, BIRD, EAGLE_WARN, eagleR, HAWK_HP, HAWK_DMG, birdTerritory, hawkTerritory, spawnPack, zombies, spawnZombie, spawnHorde, eagles, eagleTerritory,
  hunters, camps, shots, huntCamp, campClearing, hitHunter, hitEagle, fireMusket, razeCamp,
  // ravens and treasures
  mapMarks, mapMark, flights, dragonComes, dragonsLeave, drakesAt, soloStats, RAVENS, ITEMS, hunt, feedRaven, treasureSite, siteOf, huntPlan, planText, RESCUES, ghosts, hornX, useItem, huntSpots, huntBlocks, openChest, equipItem, setBag, setOffer, get offerR() { return offerR; }, updateHunt, saveHunt, useItem, updateItems, guardWasps, burning, eating, feared, lured, frostX, get duck() { return duck; },
  // animal friends
  ROOSTS, ROOST_BIRDS, chicks, chickN, freeRoost, flockOf, SETTS, updateBadgers, badgerN, freeSett, HOLES, holeCells, giraffes, setPal, palsHelped, PALS, updateGiraffes,
  CAGES, cageAt, friends, monkeys, openCage, updateFriends,
  // stranded beavers
  startRescue: () => startEvent('rescue'), endRescue: endEvent, get rescue() { return rescue; }, RESCUE_AGGRO,
  eventSpot, eventWood, get grove() { return grove; }, get vein() { return vein; }, get bloodMoon() { return bloodMoon; }, get lostF() { return lostF; }, get alphaEv() { return alphaEv; }, cliffLv,
  EVENTS, RARITY, get eventBanner() { return eventBanner; }, EVENT_NIGHT, EVENT_DAY, eventPool, rollEvent, startEvent, endEvent, get event() { return event; }, eventRolled,
  // weather
  WATERS, lakeAt, lakesIn, greatWaters, pondIn, riverD, riverNear, riverBuild, get riverPts() { return riverPts; },
  BIOME_NM, get biomeNow() { return biomeNow; }, get biomeBanner() { return biomeBanner; }, DAY_WX, dayAt, rollDayWx, frenzy, coldSlow, hotAt, HEAT_EVERY,
  beasts, fires, strikes, topples, startStorm, endStorm, stormAt, stormCell, spawnBeast, windV,
  setUnit, UNIT_HELP, inScene,
  // the map and the screen
  FORMTEST, formCfg, formAt, formUnit, formLayout, FORM_PRESETS,
  setMap, mapCell, get wakeLock() { return wakeLock; },
};
})();
