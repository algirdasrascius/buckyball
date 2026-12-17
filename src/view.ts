// three.js rendering of the buckyball, its faces and the line patterns.

import * as THREE from 'three';
import type { Buckyball, Face } from './geometry';

export const PALETTE = ['#e53935', '#1e88e5', '#fdd835', '#43a047', '#8e24aa', '#fb8c00'];

const HEX_COLOR = new THREE.Color('#efe8d8');
const PENT_COLOR = new THREE.Color('#c9d3e1');
const OUTLINE = '#1a1d26';

interface FaceView {
  face: Face;
  orient: THREE.Group;
  spinner: THREE.Group;
  poly: THREE.Mesh;
  material: THREE.MeshLambertMaterial;
  angle: number;
  target: number;
}

type P2 = [number, number];

export class BallView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(38, 1, 0.1, 50);
  readonly ball = new THREE.Group();
  private faces: FaceView[] = [];
  private polys: THREE.Mesh[] = [];
  private raycaster = new THREE.Raycaster();
  private lineMats: THREE.MeshLambertMaterial[] = PALETTE.map((c) => new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide }));
  private outlineMat = new THREE.MeshBasicMaterial({ color: OUTLINE, side: THREE.DoubleSide });
  private dotMat = new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide });
  private edgeLen: number;
  zoom = 1;
  hovered = -1;

  constructor(
    private canvas: HTMLCanvasElement,
    private geo: Buckyball,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene.add(this.ball);

    const v = geo.vertices;
    const e0 = geo.edges[0].v;
    this.edgeLen = new THREE.Vector3(...v[e0[0]]).distanceTo(new THREE.Vector3(...v[e0[1]]));

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x6a7590, 2.0));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-2, 3, 5);
    this.scene.add(sun);

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.9, 48, 32),
      new THREE.MeshLambertMaterial({ color: '#232838' }),
    );
    this.ball.add(core);

    for (const face of geo.faces) this.buildFace(face);
    this.ball.quaternion.setFromEuler(new THREE.Euler(0.35, -0.5, 0.1));
  }

  private buildFace(face: Face) {
    const c = new THREE.Vector3(...face.center);
    const n = new THREE.Vector3(...face.normal);
    const x = new THREE.Vector3(...this.geo.vertices[face.verts[0]]).sub(c).normalize();
    const y = new THREE.Vector3().crossVectors(n, x);
    const orient = new THREE.Group();
    orient.position.copy(c);
    orient.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, n));
    const spinner = new THREE.Group();
    orient.add(spinner);

    const local = face.verts.map((vi) => {
      const d = new THREE.Vector3(...this.geo.vertices[vi]).sub(c);
      return [d.dot(x), d.dot(y)] as P2;
    });
    const shape = new THREE.Shape(local.map(([a, b]) => new THREE.Vector2(a * 0.95, b * 0.95)));
    const material = new THREE.MeshLambertMaterial({ color: face.sides === 5 ? PENT_COLOR : HEX_COLOR });
    const poly = new THREE.Mesh(new THREE.ShapeGeometry(shape), material);
    poly.userData.faceId = face.id;
    spinner.add(poly);
    this.ball.add(orient);
    this.faces.push({ face, orient, spinner, poly, material, angle: 0, target: 0 });
    this.polys.push(poly);
  }

  /** Rebuild the line drawing of every face from its pattern (color per local edge slot). */
  setPatterns(patterns: number[][]) {
    for (const fv of this.faces) {
      for (const child of [...fv.spinner.children]) {
        if (child === fv.poly) continue;
        fv.spinner.remove(child);
        (child as THREE.Mesh).geometry.dispose();
      }
      this.drawLines(fv, patterns[fv.face.id]);
    }
  }

  private drawLines(fv: FaceView, pattern: number[]) {
    const face = fv.face;
    const n = face.sides;
    const apothem = this.edgeLen / (2 * Math.tan(Math.PI / n));
    const mid = (k: number): P2 => {
      const a = (2 * Math.PI * (k + 0.5)) / n;
      return [Math.cos(a) * apothem, Math.sin(a) * apothem];
    };
    // vertex 0 lies on +x, so edge k's midpoint is at angle (k + 0.5) * 2pi/n
    const W = this.edgeLen * 0.15;
    const O = this.edgeLen * 0.25;

    const byColor = new Map<number, number[]>();
    pattern.forEach((c, k) => {
      if (c >= 0) byColor.set(c, [...(byColor.get(c) ?? []), k]);
    });
    const lines = [...byColor.entries()].sort((a, b) => b[1].length - a[1].length); // terminals last (on top)
    lines.forEach(([color, slots], i) => {
      const z = 0.004 + i * 0.006;
      let pts: P2[];
      if (slots.length === 2) {
        const [p, q] = [mid(slots[0]), mid(slots[1])];
        let sep = Math.abs(slots[0] - slots[1]);
        sep = Math.min(sep, n - sep);
        const pull = sep === 1 ? 0.5 : 0.6;
        const p1: P2 = [p[0] * (1 - pull), p[1] * (1 - pull)];
        const q1: P2 = [q[0] * (1 - pull), q[1] * (1 - pull)];
        pts = bezier(p, p1, q1, q, 24);
      } else {
        pts = [mid(slots[0]), [0, 0]];
      }
      this.addMesh(fv, ribbon(pts, O, z), this.outlineMat);
      this.addMesh(fv, ribbon(pts, W, z + 0.002), this.lineMats[color]);
      if (slots.length === 1) {
        this.addMesh(fv, disc(O * 1.15, z + 0.001), this.outlineMat);
        this.addMesh(fv, disc(W * 1.45, z + 0.003), this.lineMats[color]);
        this.addMesh(fv, disc(W * 0.45, z + 0.004), this.dotMat);
      }
    });
  }

  private addMesh(fv: FaceView, g: THREE.BufferGeometry, m: THREE.Material) {
    const mesh = new THREE.Mesh(g, m);
    mesh.raycast = () => {}; // only polygons are pickable
    fv.spinner.add(mesh);
  }

  /** Set the logical rotation of a face; animate unless instant. */
  setRotation(faceId: number, steps: number, instant = false) {
    const fv = this.faces[faceId];
    fv.target = (steps * 2 * Math.PI) / fv.face.sides;
    if (instant) fv.angle = fv.target;
  }

  setHighlight(matched: boolean[] | null) {
    for (const fv of this.faces) {
      const base = fv.face.sides === 5 ? PENT_COLOR : HEX_COLOR;
      fv.material.color.copy(base);
      if (matched && matched[fv.face.id]) fv.material.color.lerp(new THREE.Color('#b8f0b0'), 0.55);
      fv.material.emissive.set(fv.face.id === this.hovered ? '#3a3a2a' : '#000000');
    }
  }

  pick(clientX: number, clientY: number): number {
    const rect = this.canvas.getBoundingClientRect();
    const p = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(p, this.camera);
    const hit = this.raycaster.intersectObjects(this.polys, false)[0];
    return hit ? (hit.object.userData.faceId as number) : -1;
  }

  /** Rotate the whole ball by a screen-space drag (pixels). */
  dragBy(dx: number, dy: number) {
    const rect = this.canvas.getBoundingClientRect();
    const speed = 3.2 / Math.min(rect.width, rect.height) / this.zoom;
    const angle = Math.hypot(dx, dy) * speed;
    if (angle === 0) return;
    const axis = new THREE.Vector3(dy, dx, 0).normalize();
    this.ball.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, angle));
  }

  resize() {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Advance animations; returns true while anything is still moving. */
  frame(dt: number): boolean {
    const half = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const halfH = Math.atan(Math.tan(half) * this.camera.aspect);
    const d = (1.12 / Math.sin(Math.min(half, halfH))) / this.zoom;
    this.camera.position.set(0, 0, d);
    this.camera.lookAt(0, 0, 0);

    let moving = false;
    const k = 1 - Math.exp(-dt * 18);
    for (const fv of this.faces) {
      const diff = fv.target - fv.angle;
      if (Math.abs(diff) > 1e-4) {
        fv.angle += diff * k;
        moving = true;
      } else fv.angle = fv.target;
      fv.spinner.rotation.z = fv.angle;
    }
    this.renderer.render(this.scene, this.camera);
    return moving;
  }
}

function bezier(p0: P2, p1: P2, p2: P2, p3: P2, steps: number): P2[] {
  const out: P2[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    out.push([a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]]);
  }
  return out;
}

/** Flat strip of the given width along a 2D polyline, at height z. */
function ribbon(pts: P2[], width: number, z: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const h = width / 2;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1;
    tx /= l;
    ty /= l;
    pos.push(pts[i][0] - ty * h, pts[i][1] + tx * h, z, pts[i][0] + ty * h, pts[i][1] - tx * h, z);
    if (i > 0) {
      const j = i * 2;
      idx.push(j - 2, j - 1, j, j - 1, j + 1, j);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  g.setIndex(idx);
  return g;
}

function disc(r: number, z: number): THREE.BufferGeometry {
  const g = new THREE.CircleGeometry(r, 28);
  g.translate(0, 0, z);
  return g;
}
