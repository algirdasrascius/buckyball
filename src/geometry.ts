// Truncated icosahedron ("buckyball") topology and geometry.
// 12 pentagons + 20 hexagons, 90 edges, 60 vertices. Circumradius = 1.

export type Vec3 = [number, number, number];

export interface Face {
  id: number;
  sides: 5 | 6;
  /** Vertex indices, counter-clockwise when seen from outside. */
  verts: number[];
  /** edges[k] = edge id between verts[k] and verts[k+1]. */
  edges: number[];
  /** neighbors[k] = face across edges[k]. */
  neighbors: number[];
  center: Vec3;
  normal: Vec3;
}

export interface Edge {
  id: number;
  v: [number, number];
  /** The two faces sharing this edge and the local slot of the edge in each. */
  f: [number, number];
  slot: [number, number];
  /** Faces meeting at each endpoint other than the two faces of the edge. */
  third: [number, number];
}

export interface Buckyball {
  vertices: Vec3[];
  faces: Face[];
  edges: Edge[];
  /** For every vertex: the 3 faces and the 3 edges meeting at it. */
  vertexFaces: number[][];
  vertexEdges: number[][];
  edgeBetween(a: number, b: number): number;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const len = (a: Vec3) => Math.sqrt(dot(a, a));
const norm = (a: Vec3) => scale(a, 1 / len(a));

export function buildBuckyball(): Buckyball {
  const phi = (1 + Math.sqrt(5)) / 2;
  const ico: Vec3[] = [];
  for (const s1 of [-1, 1])
    for (const s2 of [-1, 1]) {
      ico.push([0, s1, s2 * phi]);
      ico.push([s1, s2 * phi, 0]);
      ico.push([s2 * phi, 0, s1]);
    }
  const n = ico.length;
  const isEdge = (a: number, b: number) => Math.abs(len(sub(ico[a], ico[b])) - 2) < 1e-6;
  const icoNbr: number[][] = ico.map((_, a) => ico.map((_, b) => b).filter((b) => b !== a && isEdge(a, b)));
  const icoFaces: number[][] = [];
  for (let a = 0; a < n; a++)
    for (const b of icoNbr[a])
      for (const c of icoNbr[a])
        if (a < b && b < c && isEdge(b, c)) icoFaces.push([a, b, c]);

  // Truncation vertex "near a towards b".
  const vertIndex = new Map<string, number>();
  const vertices: Vec3[] = [];
  const tv = (a: number, b: number) => {
    const key = `${a}-${b}`;
    let i = vertIndex.get(key);
    if (i === undefined) {
      i = vertices.length;
      vertIndex.set(key, i);
      vertices.push(add(ico[a], scale(sub(ico[b], ico[a]), 1 / 3)));
    }
    return i;
  };

  const rawFaces: number[][] = [];
  for (let a = 0; a < n; a++) rawFaces.push(icoNbr[a].map((b) => tv(a, b)));
  for (const [a, b, c] of icoFaces) rawFaces.push([tv(a, b), tv(b, a), tv(b, c), tv(c, b), tv(c, a), tv(a, c)]);

  const r = len(vertices[0]);
  for (let i = 0; i < vertices.length; i++) vertices[i] = scale(vertices[i], 1 / r);

  const faces: Face[] = rawFaces.map((vs, id) => {
    let c: Vec3 = [0, 0, 0];
    for (const v of vs) c = add(c, vertices[v]);
    c = scale(c, 1 / vs.length);
    const nrm = norm(c);
    const u = norm(sub(vertices[vs[0]], c));
    const w = cross(nrm, u);
    const ang = (v: number) => {
      const d = sub(vertices[v], c);
      return Math.atan2(dot(d, w), dot(d, u));
    };
    const sorted = [...vs].sort((p, q) => ang(p) - ang(q));
    return { id, sides: vs.length as 5 | 6, verts: sorted, edges: [], neighbors: [], center: c, normal: nrm };
  });

  const edgeMap = new Map<string, number>();
  const edges: Edge[] = [];
  for (const f of faces) {
    for (let k = 0; k < f.sides; k++) {
      const a = f.verts[k];
      const b = f.verts[(k + 1) % f.sides];
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      let e = edgeMap.get(key);
      if (e === undefined) {
        e = edges.length;
        edgeMap.set(key, e);
        edges.push({ id: e, v: [a, b], f: [f.id, -1], slot: [k, -1], third: [-1, -1] });
      } else {
        edges[e].f[1] = f.id;
        edges[e].slot[1] = k;
      }
      f.edges[k] = e;
    }
  }
  for (const f of faces)
    for (let k = 0; k < f.sides; k++) {
      const e = edges[f.edges[k]];
      f.neighbors[k] = e.f[0] === f.id ? e.f[1] : e.f[0];
    }

  const vertexFaces: number[][] = vertices.map(() => []);
  const vertexEdges: number[][] = vertices.map(() => []);
  for (const f of faces) for (const v of f.verts) vertexFaces[v].push(f.id);
  for (const e of edges) for (const v of e.v) vertexEdges[v].push(e.id);
  for (const e of edges)
    e.v.forEach((v, i) => {
      e.third[i] = vertexFaces[v].find((f) => f !== e.f[0] && f !== e.f[1])!;
    });

  const between = new Map<number, number>();
  for (const e of edges) {
    between.set(e.f[0] * 64 + e.f[1], e.id);
    between.set(e.f[1] * 64 + e.f[0], e.id);
  }
  const edgeBetween = (a: number, b: number) => between.get(a * 64 + b) ?? -1;

  if (faces.length !== 32 || edges.length !== 90 || vertices.length !== 60) throw new Error('bad buckyball');
  return { vertices, faces, edges, vertexFaces, vertexEdges, edgeBetween };
}
