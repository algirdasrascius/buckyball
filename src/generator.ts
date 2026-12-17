// Puzzle generator.
//
// A solution is a coloring of the 90 edges: each edge is empty (-1) or carries
// one line of color c. Rules (per face, per color c = number of edges of c):
//   hexagon : every color appears on 0 or 2 edges   -> at most 3 lines, distinct colors
//   pentagon: exactly one color appears on 1 edge (the line end), the others on 0 or 2
// Each color class is then a set of disjoint simple paths (ending in pentagons)
// and loops in the dual graph; within a face the two edges of one color are joined.
//
// We start with 6 paths pairing the 12 pentagons and grow the drawing with moves
// that keep every rule satisfied (detours around a vertex, small loops, recoloring),
// using annealing when a high density is requested.

import type { Buckyball } from './geometry';

export type Rng = () => number;

export interface Solution {
  colors: number;
  /** Color per edge, -1 = no line. */
  edgeColor: number[];
}

export const DENSITIES = [
  { id: 'low', label: 'Sparse', fraction: 0.4 },
  { id: 'medium', label: 'Medium', fraction: 0.6 },
  { id: 'high', label: 'Dense', fraction: 0.8 },
  { id: 'max', label: 'Full', fraction: 1.0 },
] as const;

const MAXC = 6;

class State {
  color: Int8Array;
  cnt: Int8Array; // face * MAXC + color
  used = 0;
  constructor(public g: Buckyball, public k: number, public rng: Rng) {
    this.color = new Int8Array(g.edges.length).fill(-1);
    this.cnt = new Int8Array(g.faces.length * MAXC);
  }
  clone(): Int8Array {
    return this.color.slice();
  }
  set(e: number, c: number) {
    const old = this.color[e];
    if (old === c) return;
    const [a, b] = this.g.edges[e].f;
    if (old >= 0) {
      this.cnt[a * MAXC + old]--;
      this.cnt[b * MAXC + old]--;
      this.used--;
    }
    if (c >= 0) {
      this.cnt[a * MAXC + c]++;
      this.cnt[b * MAXC + c]++;
      this.used++;
    }
    this.color[e] = c;
  }
  c(f: number, c: number) {
    return this.cnt[f * MAXC + c];
  }
  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.rng() * arr.length)];
  }

  /** Random shortest path between two pentagons for color c (BFS, shuffled). */
  route(p: number, q: number, c: number): boolean {
    const g = this.g;
    const prev = new Map<number, number>([[p, -1]]);
    let frontier = [p];
    while (frontier.length && !prev.has(q)) {
      const next: number[] = [];
      shuffle(frontier, this.rng);
      for (const f of frontier) {
        const face = g.faces[f];
        const order = shuffle([...Array(face.sides).keys()], this.rng);
        for (const k of order) {
          const e = face.edges[k];
          const h = face.neighbors[k];
          if (this.color[e] >= 0 || prev.has(h) || this.c(h, c) > 0) continue;
          if (h !== q && g.faces[h].sides === 5) continue; // keep pentagons free for their own ends
          prev.set(h, f);
          next.push(h);
        }
      }
      frontier = next;
    }
    if (!prev.has(q)) return false;
    for (let f = q; prev.get(f)! >= 0; f = prev.get(f)!) this.set(g.edgeBetween(f, prev.get(f)!), c);
    return true;
  }

  /** Replace edge (u,v) of a line by u-w-v. */
  detour(e: number, side: number): boolean {
    const c = this.color[e];
    if (c < 0) return false;
    const E = this.g.edges[e];
    const [u, v] = E.f;
    const w = E.third[side];
    if (this.c(w, c) > 0) return false;
    const e1 = this.g.edgeBetween(u, w);
    const e2 = this.g.edgeBetween(w, v);
    if (this.color[e1] >= 0 || this.color[e2] >= 0) return false;
    this.set(e, -1);
    this.set(e1, c);
    this.set(e2, c);
    return true;
  }

  /** Inverse of detour: a line u-w-v with u,v adjacent becomes u-v. */
  shortcut(w: number, c: number): boolean {
    if (this.c(w, c) !== 2) return false;
    const face = this.g.faces[w];
    const es = face.edges.filter((e) => this.color[e] === c);
    const [e1, e2] = es;
    const nb = (e: number) => (this.g.edges[e].f[0] === w ? this.g.edges[e].f[1] : this.g.edges[e].f[0]);
    const u = nb(e1);
    const v = nb(e2);
    const e = this.g.edgeBetween(u, v);
    if (e < 0 || this.color[e] >= 0) return false;
    this.set(e1, -1);
    this.set(e2, -1);
    this.set(e, c);
    return true;
  }

  /** Small loop around a vertex. */
  addLoop(vtx: number, c: number): boolean {
    const fs = this.g.vertexFaces[vtx];
    const es = this.g.vertexEdges[vtx];
    if (es.some((e) => this.color[e] >= 0) || fs.some((f) => this.c(f, c) > 0)) return false;
    for (const e of es) this.set(e, c);
    return true;
  }

  removeLoop(vtx: number): boolean {
    const es = this.g.vertexEdges[vtx];
    const c = this.color[es[0]];
    if (c < 0 || es.some((e) => this.color[e] !== c)) return false;
    for (const e of es) this.set(e, -1);
    return true;
  }

  /** Edges of the whole line through edge e. */
  component(e: number): number[] {
    const c = this.color[e];
    const seen = new Set<number>([e]);
    const stack = [e];
    while (stack.length) {
      const x = stack.pop()!;
      for (const f of this.g.edges[x].f)
        for (const y of this.g.faces[f].edges)
          if (this.color[y] === c && !seen.has(y)) {
            seen.add(y);
            stack.push(y);
          }
    }
    return [...seen];
  }

  recolor(e: number, c: number): boolean {
    const old = this.color[e];
    if (old < 0 || old === c) return false;
    const comp = this.component(e);
    const faces = new Set<number>();
    for (const x of comp) for (const f of this.g.edges[x].f) faces.add(f);
    for (const f of faces) if (this.c(f, c) > 0) return false;
    for (const x of comp) this.set(x, c);
    return true;
  }
}

function shuffle<T>(a: T[], rng: Rng): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function initialPaths(s: State): boolean {
  const g = s.g;
  const pents = shuffle(
    g.faces.filter((f) => f.sides === 5).map((f) => f.id),
    s.rng,
  );
  for (let i = 0; i < pents.length; i += 2) {
    const p = pents[i];
    const q = pents[i + 1];
    const colors = shuffle([...Array(s.k).keys()], s.rng).filter((c) => s.c(p, c) === 0 && s.c(q, c) === 0);
    if (!colors.some((c) => s.route(p, q, c))) return false;
  }
  return true;
}

/** One random structure-preserving move. Returns false if it did not apply. */
function randomMove(s: State, allowShrink: boolean, loopRate: number): boolean {
  const g = s.g;
  const r = s.rng();
  if (r < loopRate) return s.addLoop(Math.floor(s.rng() * g.vertices.length), Math.floor(s.rng() * s.k));
  if (r < loopRate + 0.08) {
    const e = Math.floor(s.rng() * g.edges.length);
    return s.recolor(e, Math.floor(s.rng() * s.k));
  }
  if (allowShrink && r < loopRate + 0.4) {
    if (s.rng() < 0.15) return s.removeLoop(Math.floor(s.rng() * g.vertices.length));
    return s.shortcut(Math.floor(s.rng() * g.faces.length), Math.floor(s.rng() * s.k));
  }
  return s.detour(Math.floor(s.rng() * g.edges.length), s.rng() < 0.5 ? 0 : 1);
}

export function generate(g: Buckyball, colors: number, fraction: number, rng: Rng = Math.random): Solution {
  const target = Math.round(g.edges.length * fraction);
  let best: Int8Array | null = null;
  let bestUsed = -1;
  const deadline = Date.now() + 1500;
  for (let attempt = 0; attempt < 200; attempt++) {
    const s = new State(g, colors, rng);
    if (!initialPaths(s)) continue;

    // Greedy growth: mostly detours (they make lines wander), occasionally new loops.
    let fails = 0;
    while (s.used < target && fails < 4000) {
      const before = s.used;
      const ok = randomMove(s, false, 0.04);
      fails = ok && s.used > before ? 0 : fails + 1;
    }

    // Annealing if greedy got stuck below target.
    if (s.used < target) {
      let localBest = s.clone();
      let localBestUsed = s.used;
      const iters = 300000;
      for (let i = 0; i < iters && s.used < target; i++) {
        const T = 1.2 * (1 - i / iters) + 0.05;
        const snapshot = s.used;
        const saved = s.clone();
        if (!randomMove(s, true, 0.06)) continue;
        const delta = s.used - snapshot;
        if (delta < 0 && s.rng() > Math.exp(delta / T)) {
          for (let e = 0; e < saved.length; e++) s.set(e, saved[e]);
          continue;
        }
        if (s.used > localBestUsed) {
          localBestUsed = s.used;
          localBest = s.clone();
        }
        if ((i & 1023) === 0 && Date.now() > deadline) break;
      }
      if (localBestUsed > s.used) for (let e = 0; e < localBest.length; e++) s.set(e, localBest[e]);
    }

    // Shake: a few neutral recolors so colors are well mixed.
    for (let i = 0; i < 200; i++) s.recolor(Math.floor(rng() * g.edges.length), Math.floor(rng() * colors));

    if (Math.abs(s.used - target) < Math.abs(bestUsed - target) || best === null) {
      best = s.clone();
      bestUsed = s.used;
    }
    if (Math.abs(s.used - target) <= 2 || Date.now() > deadline) break;
  }
  if (!best) throw new Error('generation failed');
  return { colors, edgeColor: Array.from(best) };
}

/** Check that an edge coloring satisfies all rules. Returns a list of problems. */
export function validate(g: Buckyball, edgeColor: number[], colors: number): string[] {
  const errs: string[] = [];
  for (const f of g.faces) {
    const cnt = new Array(colors).fill(0);
    for (const e of f.edges) if (edgeColor[e] >= 0) cnt[edgeColor[e]]++;
    const ones = cnt.filter((x) => x === 1).length;
    if (cnt.some((x) => x > 2)) errs.push(`face ${f.id}: color used >2 times`);
    if (f.sides === 6 && ones) errs.push(`hexagon ${f.id}: dangling line`);
    if (f.sides === 5 && ones !== 1) errs.push(`pentagon ${f.id}: ${ones} line ends`);
  }
  return errs;
}
