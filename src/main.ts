import './style.css';
import { buildBuckyball } from './geometry';
import { DENSITIES, generate } from './generator';
import { BallView, PALETTE } from './view';

const geo = buildBuckyball();
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const canvas = $<HTMLCanvasElement>('ball');
const colorsSel = $<HTMLSelectElement>('colors');
const densitySel = $<HTMLSelectElement>('density');
const assistBox = $<HTMLInputElement>('assist');
const movesEl = $('moves');
const timeEl = $('time');
const leftEl = $('left');
const swatches = $('swatches');
const overlay = $('overlay');
const help = $('help');
const busy = $('busy');

for (const d of DENSITIES) densitySel.add(new Option(d.label, d.id));
// Storage may be missing or throw (sandboxed frames); the game works without it.
const store = {
  get(key: string) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* ignore */
    }
  },
};
const saveSettings = () =>
  store.set('bucky.settings', JSON.stringify({ colors: Number(colorsSel.value), density: densitySel.value, assist: assistBox.checked }));
let saved: { colors?: number; density?: string; assist?: boolean } = {};
try {
  saved = JSON.parse(store.get('bucky.settings') ?? '{}');
} catch {
  /* ignore */
}
colorsSel.value = String(saved.colors ?? 4);
densitySel.value = saved.density ?? 'medium';
assistBox.checked = !!saved.assist;

const view = new BallView(canvas, geo);

// ---- game state -----------------------------------------------------------
let patterns: number[][] = []; // per face: color per local edge slot in solved orientation
let rot: number[] = []; // per face: rotation in steps (CCW positive)
let moves = 0;
let startTime = 0;
let solvedAt = 0;
let solved = false;

const mod = (a: number, n: number) => ((a % n) + n) % n;
const shown = (f: number, slot: number) => {
  const n = geo.faces[f].sides;
  return patterns[f][mod(slot - rot[f], n)];
};

function mismatches(): { count: number; faceOk: boolean[] } {
  const faceOk = geo.faces.map(() => true);
  let count = 0;
  for (const e of geo.edges) {
    if (shown(e.f[0], e.slot[0]) !== shown(e.f[1], e.slot[1])) {
      count++;
      faceOk[e.f[0]] = faceOk[e.f[1]] = false;
    }
  }
  return { count, faceOk };
}

function refreshStatus() {
  const { count, faceOk } = mismatches();
  leftEl.textContent = String(count);
  movesEl.textContent = String(moves);
  view.setHighlight(assistBox.checked || solved ? faceOk : null);
  if (count === 0 && !solved && patterns.length) {
    solved = true;
    solvedAt = Date.now();
    view.setHighlight(faceOk);
    $('solved-stats').textContent = `${moves} moves · ${fmtTime(solvedAt - startTime)}`;
    setTimeout(() => overlay.classList.add('show'), 450);
  }
}

function newGame() {
  const colors = Number(colorsSel.value);
  const density = DENSITIES.find((d) => d.id === densitySel.value) ?? DENSITIES[1];
  saveSettings();
  overlay.classList.remove('show');
  busy.classList.add('show');
  // let the "generating" note paint before the (short) blocking generation
  setTimeout(() => {
    const sol = generate(geo, colors, density.fraction);
    patterns = geo.faces.map((f) => f.edges.map((e) => sol.edgeColor[e]));
    do {
      rot = geo.faces.map((f) => Math.floor(Math.random() * f.sides));
    } while (mismatches().count < 10);
    startGame(colors, 0, 0);
    busy.classList.remove('show');
  }, 30);
}

/** Show the current patterns/rotations (fresh game or restored state). */
function startGame(colors: number, moveCount: number, elapsed: number) {
  view.setPatterns(patterns);
  rot.forEach((r, f) => view.setRotation(f, r, true));
  moves = moveCount;
  startTime = elapsed ? Date.now() - elapsed : 0;
  solved = false;
  swatches.innerHTML = PALETTE.slice(0, colors).map((c) => `<i style="background:${c}"></i>`).join('');
  refreshStatus();
  wake();
}

function rotateFace(f: number, dir: 1 | -1) {
  if (solved || f < 0) return;
  rot[f] += dir;
  view.setRotation(f, rot[f]);
  moves++;
  if (!startTime) startTime = Date.now();
  refreshStatus();
  wake();
}

function fmtTime(ms: number) {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ---- input ------------------------------------------------------------------
const pointers = new Map<number, { x: number; y: number }>();
let tap: { x: number; y: number; t: number; button: number; shift: boolean } | null = null;
let pinchDist = 0;
let velocity = { x: 0, y: 0 };
let lastMoveT = 0;

canvas.addEventListener('pointerdown', (ev) => {
  canvas.setPointerCapture(ev.pointerId);
  pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  velocity = { x: 0, y: 0 };
  if (pointers.size === 1) tap = { x: ev.clientX, y: ev.clientY, t: performance.now(), button: ev.button, shift: ev.shiftKey };
  else {
    tap = null;
    const [a, b] = [...pointers.values()];
    pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
  }
});

canvas.addEventListener('pointermove', (ev) => {
  const p = pointers.get(ev.pointerId);
  if (!p) {
    if (ev.pointerType === 'mouse') {
      const f = view.pick(ev.clientX, ev.clientY);
      if (f !== view.hovered) {
        view.hovered = f;
        refreshStatus();
        wake();
      }
    }
    return;
  }
  const dx = ev.clientX - p.x;
  const dy = ev.clientY - p.y;
  p.x = ev.clientX;
  p.y = ev.clientY;
  if (pointers.size === 1) {
    if (tap && Math.hypot(ev.clientX - tap.x, ev.clientY - tap.y) > 8) tap = null;
    if (!tap) {
      view.dragBy(dx, dy);
      const now = performance.now();
      const dt = Math.max(1, now - lastMoveT);
      lastMoveT = now;
      velocity = { x: (dx / dt) * 16, y: (dy / dt) * 16 };
      wake();
    }
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinchDist > 0) setZoom(view.zoom * (d / pinchDist));
    pinchDist = d;
  }
});

function endPointer(ev: PointerEvent) {
  if (!pointers.delete(ev.pointerId)) return;
  if (tap && pointers.size === 0 && ev.type === 'pointerup') {
    const f = view.pick(ev.clientX, ev.clientY);
    rotateFace(f, tap.button === 2 || tap.shift ? 1 : -1);
  }
  if (performance.now() - lastMoveT > 80) velocity = { x: 0, y: 0 };
  tap = null;
  wake();
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('pointerleave', () => {
  if (view.hovered !== -1 && pointers.size === 0) {
    view.hovered = -1;
    refreshStatus();
    wake();
  }
});
canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
canvas.addEventListener(
  'wheel',
  (ev) => {
    ev.preventDefault();
    setZoom(view.zoom * Math.exp(-ev.deltaY * 0.0015));
  },
  { passive: false },
);

function setZoom(z: number) {
  view.zoom = Math.min(2.6, Math.max(0.7, z));
  wake();
}

// ---- UI ---------------------------------------------------------------------
$('new').addEventListener('click', newGame);
$('again').addEventListener('click', newGame);
$('close-solved').addEventListener('click', () => overlay.classList.remove('show'));
$('help-btn').addEventListener('click', () => help.classList.toggle('show'));
$('help-close').addEventListener('click', () => help.classList.remove('show'));
assistBox.addEventListener('change', () => {
  saveSettings();
  refreshStatus();
  wake();
});
colorsSel.addEventListener('change', newGame);
densitySel.addEventListener('change', newGame);
window.addEventListener('resize', () => {
  view.resize();
  wake();
});

// ---- render loop (sleeps when idle) -----------------------------------------
let running = false;
let last = 0;
function wake() {
  if (running) return;
  running = true;
  last = performance.now();
  requestAnimationFrame(loop);
}
function loop(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  let active = view.frame(dt);
  if (pointers.size === 0 && Math.hypot(velocity.x, velocity.y) > 0.05) {
    view.dragBy(velocity.x, velocity.y);
    const decay = Math.exp(-dt * 3);
    velocity = { x: velocity.x * decay, y: velocity.y * decay };
    active = true;
  }
  if (solved) {
    view.dragBy(0.6, 0.15);
    active = true;
  }
  if (active || pointers.size > 0) requestAnimationFrame(loop);
  else running = false;
}

setInterval(() => {
  timeEl.textContent = startTime ? fmtTime((solved ? solvedAt : Date.now()) - startTime) : '0:00';
}, 250);

view.resize();
if (!store.get('bucky.seenHelp')) {
  help.classList.add('show');
  store.set('bucky.seenHelp', '1');
}

// Keep the game in progress across page reloads caused by a new published version.
interface Snapshot {
  colors?: number;
  patterns?: number[][];
  rot?: number[];
  moves?: number;
  elapsed?: number;
}
type Hot = { snapshot(fn: () => Snapshot): void; ready?: (fn: (d: Snapshot) => void) => void; data?: Snapshot };
const hot = (window as unknown as { claude?: { hot?: Hot } }).claude?.hot;
hot?.snapshot(() => ({
  colors: Number(colorsSel.value),
  patterns,
  rot,
  moves,
  elapsed: startTime && !solved ? Date.now() - startTime : 0,
}));
function boot(d: Snapshot) {
  if (d?.patterns?.length === geo.faces.length && d.rot?.length === geo.faces.length && !solvedBy(d)) {
    patterns = d.patterns;
    rot = d.rot;
    startGame(d.colors ?? Number(colorsSel.value), d.moves ?? 0, d.elapsed ?? 0);
  } else newGame();
}
function solvedBy(d: Snapshot) {
  return d.rot!.every((r, f) => mod(r, geo.faces[f].sides) === 0);
}
if (hot?.ready) hot.ready(boot);
else boot(hot?.data ?? {});

// Dev-only helper for testing: window.__bucky.solve() rotates all but one face into place.
if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__bucky = {
    solve(leave = 1) {
      rot.forEach((_, f) => {
        if (f >= leave) {
          rot[f] = 0;
          view.setRotation(f, 0);
        }
      });
      refreshStatus();
      wake();
      return rot.slice(0, leave);
    },
    rot: () => rot,
  };
}
