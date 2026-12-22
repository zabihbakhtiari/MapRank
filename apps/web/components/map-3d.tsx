"use client";

import { useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref, type RefObject } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { zoneRgb, type MapNode } from "@/lib/api";

/** What the buttons around a map can ask of it, whichever way it is drawn. */
export interface MapHandle {
  zoom: (factor: number) => void;
  /** Frames these topics, or the whole map. */
  fit: (ids?: string[]) => void;
}

const BACK = new THREE.Color(0.075, 0.125, 0.125);
const FILL = { covered: 1, weak: 0.5, gap: 0 } as const;
/** How far the map sways to each side by itself, in radians, and how fast. */
const SWAY = 0.26;
const PACE = 0.26;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

interface Spot {
  n: MapNode;
  p: THREE.Vector3;
  r: number;
  color: THREE.Color;
}

/** Even points on a ball. */
function onSphere(i: number, n: number, out = new THREE.Vector3()) {
  const y = n === 1 ? 0 : 1 - ((i + 0.5) / n) * 2;
  const r = Math.sqrt(1 - y * y);
  return out.set(Math.cos(GOLDEN * i) * r, y, Math.sin(GOLDEN * i) * r);
}

/** The home page in the middle, pillars on a ring that has the shape of the screen, and each pillar's topics in a ball around it. */
function arrange(nodes: MapNode[], shape: number): { spots: Spot[]; at: Map<string, number>; radius: number } {
  const spots: Spot[] = [];
  const at = new Map<string, number>();
  const put = (n: MapNode, p: THREE.Vector3, r: number) => {
    at.set(n.id, spots.length);
    const color = n.level === "root" ? new THREE.Color(0.8, 0.95, 0.5) : new THREE.Color(...zoneRgb(n.zone, 0.76)).lerp(new THREE.Color(1, 1, 1), 0.1);
    spots.push({ n, p, r, color });
  };
  const root = nodes.find((n) => n.level === "root");
  const pillars = nodes.filter((n) => n.level === "pillar");
  const kids = pillars.map((p) => nodes.filter((n) => n.level === "cluster" && n.parentId === p.id).sort((a, b) => b.priority - a.priority));
  const ball = kids.map((k) => 5 + Math.sqrt(k.length) * 1.9);
  if (root) put(root, new THREE.Vector3(), 3.2);

  // a ring just long enough for every ball to sit beside the next without touching
  const need = ball.reduce((s, b) => s + b * 2, 0) * 1.2;
  const biggest = Math.max(8, ...ball);
  const flat = Math.sqrt((shape * shape + 1) / 2);
  const b = Math.max(biggest + 9, need / (2 * Math.PI * flat));
  const a = b * shape;
  const steps = 720;
  const along: number[] = [0];
  const on = (i: number) => new THREE.Vector3(Math.sin((i / steps) * Math.PI * 2) * a, Math.cos((i / steps) * Math.PI * 2) * b, 0);
  for (let i = 1; i <= steps; i++) along.push(along[i - 1] + on(i).distanceTo(on(i - 1)));
  const scale = along[steps] / ball.reduce((s, x) => s + x * 2, 0);
  let gone = 0;
  pillars.forEach((p, i) => {
    const middle = (gone + ball[i]) * scale;
    gone += ball[i] * 2;
    const hub = on(Math.max(0, along.findIndex((d) => d >= middle))).setZ(i % 2 ? -4 : 4);
    put(p, hub, 1.9);
    kids[i].forEach((n, k) => {
      // rings like petals: nothing sits in front of the pillar, and every spoke can be followed
      const total = kids[i].length;
      const inner = total > 9 ? Math.round(total * 0.34) : 0;
      const near = k < inner;
      const [spot, count] = near ? [k, inner] : [k - inner, total - inner];
      const angle = ((spot + 0.5) / count) * Math.PI * 2 + (near ? Math.PI / count : 0);
      const reach = ball[i] * (near ? 0.56 : inner ? 0.98 : 0.82);
      put(n, new THREE.Vector3(Math.sin(angle) * reach, -Math.cos(angle) * reach * 0.94, (k % 2 ? 1 : -1) * (near ? 3.2 : 1.8)).add(hub), 0.6 + (n.priority / 100) * 0.6);
    });
  });
  return { spots, at, radius: Math.max(24, ...spots.map((s) => s.p.length() + s.r)) };
}

const NODE_VERTEX = `
attribute vec3 tint; attribute float fill; attribute float dim; attribute float glow;
varying vec3 vTint; varying vec3 vNormalView; varying vec3 vPos; varying float vFill; varying float vDim; varying float vGlow;
void main() {
  vec4 view = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vTint = tint; vFill = fill; vDim = dim; vGlow = glow; vPos = view.xyz;
  vNormalView = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * view;
}`;
// A page that exists is a solid ball. A gap is a glass one: see-through, with a bright edge. Weak is in between.
const NODE_FRAGMENT = `
uniform vec3 back; uniform float near; uniform float far;
varying vec3 vTint; varying vec3 vNormalView; varying vec3 vPos; varying float vFill; varying float vDim; varying float vGlow;
void main() {
  vec3 n = normalize(vNormalView); vec3 v = normalize(-vPos);
  vec3 sun = normalize(vec3(-0.45, 0.8, 0.65));
  float facing = max(dot(n, v), 0.0);
  float edge = pow(1.0 - facing, 2.6);
  float wrap = dot(n, sun) * 0.5 + 0.5;
  float shine = pow(max(dot(reflect(-sun, n), v), 0.0), 38.0);
  vec3 solid = vTint * mix(0.38, 1.08, wrap * wrap) + vTint * edge * 0.35 + shine * 0.3;
  vec3 glass = mix(back * 1.15, vTint, 0.16 + 0.14 * wrap) + vTint * edge * 0.75 + shine * 0.35;
  vec3 c = mix(glass, solid, vFill > 0.75 ? 1.0 : vFill * 0.9);
  c = mix(c, vec3(1.0), vGlow * smoothstep(0.55, 0.15, facing));
  float fog = smoothstep(near, far, -vPos.z) * 0.5;
  c = mix(c, back, max(fog * (1.0 - vGlow), vDim * 0.9));
  gl_FragColor = vec4(c, 1.0);
}`;
const LINE_FRAGMENT = `
uniform vec3 back; uniform float near; uniform float far; uniform float strength;
varying vec3 vTint; varying vec3 vNormalView; varying vec3 vPos; varying float vFill; varying float vDim; varying float vGlow;
void main() {
  float fog = smoothstep(near, far, -vPos.z) * 0.7;
  gl_FragColor = vec4(mix(mix(back, vTint, strength), back, max(fog, vDim * 0.92)), 1.0);
}`;

const UP = new THREE.Vector3(0, 1, 0);
function stick(from: THREE.Vector3, to: THREE.Vector3, thick: number, out: THREE.Matrix4) {
  const along = to.clone().sub(from);
  const len = along.length() || 0.001;
  return out.compose(from.clone().add(to).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(UP, along.divideScalar(len)), new THREE.Vector3(thick, len, thick));
}

interface Props {
  nodes: MapNode[];
  selected: string;
  spin: boolean;
  dim: (n: MapNode) => boolean;
  onPick: (id: string) => void;
  onFail: () => void;
  /** Panels that float over the sides. The scene centres itself in what they leave free. */
  left: RefObject<HTMLElement | null>;
  rightRem: number;
  label: string;
  /** Shown beside the chosen topic and carried along with it. */
  children?: ReactNode;
  ref: Ref<MapHandle>;
}

export default function Map3D({ nodes, selected, spin, dim, onPick, onFail, left, rightRem, label, children, ref }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const tags = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [shape] = useState(() => Math.min(2.3, Math.max(0.6, (window.innerWidth / window.innerHeight) * 1.05)));
  const world = useMemo(() => arrange(nodes, shape), [nodes, shape]);
  const live = useRef<{ zoom: MapHandle["zoom"]; fit: MapHandle["fit"]; select: (id: string) => void; paint: () => void } | null>(null);
  const props = useRef({ selected, dim, onPick, onFail, rightRem, spin });
  useEffect(() => {
    props.current = { selected, dim, onPick, onFail, rightRem, spin };
  });
  useImperativeHandle(ref, () => ({ zoom: (f) => live.current?.zoom(f), fit: (ids) => live.current?.fit(ids) }), []);

  useEffect(() => {
    const host = box.current;
    const names = tags.current;
    if (!host || !names) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      props.current.onFail();
      return;
    }
    const { spots, at, radius } = world;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const canvas = renderer.domElement;
    host.prepend(canvas);
    canvas.setAttribute("aria-hidden", "true");
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 4000);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 9;
    controls.maxDistance = radius * 7;
    controls.zoomSpeed = 0.9;

    // ── Topics ──
    const uniforms = { back: { value: BACK }, near: { value: 1 }, far: { value: 2 } };
    const ball = new THREE.InstancedBufferGeometry().copy(new THREE.SphereGeometry(1, 40, 28) as unknown as THREE.InstancedBufferGeometry);
    const count = spots.length;
    const tint = new Float32Array(count * 3);
    const dimmed = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
    const glow = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
    spots.forEach((s, i) => s.color.toArray(tint, i * 3));
    ball.setAttribute("tint", new THREE.InstancedBufferAttribute(tint, 3));
    ball.setAttribute("fill", new THREE.InstancedBufferAttribute(Float32Array.from(spots, (s) => (s.n.level === "root" ? 1 : FILL[s.n.status])), 1));
    ball.setAttribute("dim", dimmed);
    ball.setAttribute("glow", glow);
    const balls = new THREE.InstancedMesh(ball, new THREE.ShaderMaterial({ vertexShader: NODE_VERTEX, fragmentShader: NODE_FRAGMENT, uniforms }), count);
    const m = new THREE.Matrix4();
    spots.forEach((s, i) => balls.setMatrixAt(i, m.compose(s.p, new THREE.Quaternion(), new THREE.Vector3(s.r, s.r, s.r))));
    balls.frustumCulled = false;
    scene.add(balls);

    // ── Lines from each topic to its pillar, and from pillars to the home page ──
    const rootAt = spots.findIndex((s) => s.n.level === "root");
    const joins = spots.flatMap((s, i) => {
      const to = s.n.level === "pillar" ? rootAt : (at.get(s.n.parentId ?? "") ?? -1);
      return to >= 0 && to !== i ? [{ i, to }] : [];
    });
    const rod = new THREE.InstancedBufferGeometry().copy(new THREE.CylinderGeometry(1, 1, 1, 8, 1, true) as unknown as THREE.InstancedBufferGeometry);
    const rodDim = new THREE.InstancedBufferAttribute(new Float32Array(joins.length), 1);
    const flat = (v: number) => new THREE.InstancedBufferAttribute(new Float32Array(joins.length).fill(v), 1);
    const rodTint = new Float32Array(joins.length * 3);
    joins.forEach((j, k) => spots[j.i].color.toArray(rodTint, k * 3));
    rod.setAttribute("tint", new THREE.InstancedBufferAttribute(rodTint, 3));
    rod.setAttribute("dim", rodDim);
    rod.setAttribute("fill", flat(1));
    rod.setAttribute("glow", flat(0));
    const rods = new THREE.InstancedMesh(rod, new THREE.ShaderMaterial({ vertexShader: NODE_VERTEX, fragmentShader: LINE_FRAGMENT, uniforms: { ...uniforms, strength: { value: 0.42 } } }), Math.max(1, joins.length));
    joins.forEach((j, k) => rods.setMatrixAt(k, stick(spots[j.i].p, spots[j.to].p, spots[j.i].n.level === "pillar" ? 0.1 : 0.035, m)));
    rods.count = joins.length;
    rods.frustumCulled = false;
    scene.add(rods);

    // ── Links in and out of the chosen topic ──
    const arcs = new THREE.Group();
    scene.add(arcs);
    const arcMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color("#c3ef4a") });
    let related = new Set<number>();
    const clearArcs = () => {
      for (const c of arcs.children) (c as THREE.Mesh).geometry.dispose();
      arcs.clear();
    };

    // faint dust, so turning the map reads as depth
    const dust = new THREE.BufferGeometry();
    const grains = new Float32Array(160 * 3);
    for (let i = 0; i < 160; i++) onSphere(i, 160).multiplyScalar(radius * (1.5 + ((i * 7919) % 100) / 55)).toArray(grains, i * 3);
    dust.setAttribute("position", new THREE.BufferAttribute(grains, 3));
    const dustMaterial = new THREE.PointsMaterial({ color: 0x5c8a83, size: 1.5, sizeAttenuation: false, transparent: true, opacity: 0.3 });
    scene.add(new THREE.Points(dust, dustMaterial));

    // ── Names ──
    const labels = spots.map((s) => {
      const el = document.createElement("div");
      el.className = `tag ${s.n.level === "root" ? "tag-root" : s.n.level === "pillar" ? "tag-pillar" : ""} ${s.n.notes ? "tag-note" : ""}`;
      el.textContent = s.n.level === "root" ? s.n.title : s.n.level === "pillar" ? `${s.n.code}  ${s.n.title}` : s.n.title;
      names.append(el);
      return el;
    });
    let widths = labels.map((l) => l.offsetWidth);
    let heights = labels.map((l) => l.offsetHeight);
    const shown = new Uint8Array(count);
    const sx = new Float32Array(count);
    const sy = new Float32Array(count);
    const sr = new Float32Array(count);
    const depth = new Float32Array(count);
    const v = new THREE.Vector3();
    let W = 1;
    let H = 1;
    let hover = -1;
    let chosen = -1;

    function project() {
      const f = H / 2 / Math.tan((camera.fov * Math.PI) / 360);
      for (let i = 0; i < count; i++) {
        v.copy(spots[i].p).applyMatrix4(camera.matrixWorldInverse);
        depth[i] = -v.z;
        sr[i] = depth[i] > 0.5 ? (spots[i].r * f) / depth[i] : 0;
        v.applyMatrix4(camera.projectionMatrix);
        sx[i] = ((v.x + 1) / 2) * W;
        sy[i] = ((1 - v.y) / 2) * H;
      }
    }

    /** Names that would cover another name wait. One that is already on screen keeps its place, so turning does not flicker. */
    function chooseLabels() {
      const near = controls.getDistance();
      const rank = (i: number) => {
        const n = spots[i].n;
        const level = i === chosen ? 1e6 : i === hover ? 9e5 : n.level === "root" ? 8e5 : n.level === "pillar" ? 7e5 : related.has(i) ? 6e5 : 0;
        return level + n.priority * 3 + (n.notes ? 120 : 0) + (shown[i] ? 140 : 0) - (depth[i] / near) * 260;
      };
      const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => rank(b) - rank(a));
      // no name lies across a pillar
      const taken = spots.flatMap((s, i) => (s.n.level === "cluster" ? [] : [[sx[i] - sr[i] * 0.8, sy[i] - sr[i] * 0.8, sx[i] + sr[i] * 0.8, sy[i] + sr[i] * 0.8]]));
      const next = new Uint8Array(count);
      const small = widths.length > 60 && camera.position.distanceTo(controls.target) > radius * 1.2;
      let room = small ? Math.round((W * H) / 38000) : 160;
      for (const i of order) {
        if (room <= 0) break;
        if (sr[i] < 1.6 || (i !== chosen && dimmed.array[i])) continue;
        const y = sy[i] + sr[i] + 3;
        const w = widths[i] / 2 + 5;
        const b = [sx[i] - w, y, sx[i] + w, y + heights[i]];
        if (b[2] < 0 || b[0] > W || b[3] < 0 || b[1] > H) continue;
        if (i !== chosen && taken.some((t) => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1])) continue;
        taken.push(b);
        next[i] = 1;
        room--;
      }
      for (let i = 0; i < count; i++) if (next[i] !== shown[i]) labels[i].style.visibility = next[i] ? "visible" : "hidden";
      shown.set(next);
    }

    function moveLabels() {
      const reach = uniforms.far.value;
      for (let i = 0; i < count; i++) {
        if (!shown[i]) continue;
        labels[i].style.transform = `translate(${(sx[i] - widths[i] / 2).toFixed(1)}px, ${(sy[i] + sr[i] + 3).toFixed(1)}px)`;
        labels[i].style.opacity = i === chosen || i === hover ? "1" : String(Math.max(spots[i].n.level === "cluster" ? 0.6 : 0.9, Math.min(1, 1.35 - depth[i] / reach)).toFixed(2));
      }
      if (card.current) {
        const on = chosen >= 0 && sr[chosen] > 0;
        card.current.style.visibility = on ? "visible" : "hidden";
        if (on) {
          const half = card.current.offsetWidth / 2;
          const x = Math.min(W - half - 8, Math.max(half + 8, sx[chosen]));
          const y = Math.min(H - card.current.offsetHeight - 76, sy[chosen] + sr[chosen] + heights[chosen] + 12);
          card.current.style.transform = `translate(${(x - half).toFixed(1)}px, ${y.toFixed(1)}px)`;
        }
      }
    }

    // ── Camera ──
    const shift = { now: 0, to: 0 };
    let trip: { t0: number; ms: number; p0: THREE.Vector3; p1: THREE.Vector3; q0: THREE.Vector3; q1: THREE.Vector3 } | null = null;
    const free = () => {
      const l = left.current?.offsetWidth ?? 0;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const r = W > 760 && props.current.rightRem ? props.current.rightRem * rem - 8 : 0;
      const open = W > 760 ? [l ? l + 16 : 0, r] : [0, 0];
      shift.to = (open[1] - open[0]) / 2;
      return Math.max(240, W - open[0] - open[1]);
    };
    function go(target: THREE.Vector3, from: THREE.Vector3, distance: number, quick = false) {
      const p1 = target.clone().add(from.normalize().multiplyScalar(distance));
      if (still || quick) {
        controls.target.copy(target);
        camera.position.copy(p1);
        shift.now = shift.to;
        trip = null;
      } else trip = { t0: performance.now(), ms: 950, p0: camera.position.clone(), p1, q0: controls.target.clone(), q1: target.clone() };
    }
    const looking = () => camera.position.clone().sub(controls.target);
    function fit(ids?: string[], quick = false) {
      const list = (ids ?? []).flatMap((id) => at.get(id) ?? []).map((i) => spots[i]);
      const some = list.length ? list : spots;
      const middle = new THREE.Box3().setFromPoints(some.map((s) => s.p)).getCenter(new THREE.Vector3());
      const dir = list.length || !quick ? new THREE.Vector3((middle.x / radius) * 0.4, 0.13, 1) : looking();
      // measured in the plane that faces the viewer, so a wide map uses a wide screen
      dir.normalize();
      const side = new THREE.Vector3().crossVectors(UP, dir).normalize();
      const up = new THREE.Vector3().crossVectors(dir, side);
      const halfV = Math.tan((camera.fov * Math.PI) / 360);
      // names are wider than the balls they belong to
      const halfH = (halfV * (free() - (W > 760 ? 110 : 40))) / H;
      const tall = (halfV * (H - 90)) / H;
      // nearer topics take more room on screen, so centre what is seen rather than what is measured
      let distance = radius * 2.4;
      for (let round = 0; round < 24; round++) {
        let [l, r, b, t] = [Infinity, -Infinity, Infinity, -Infinity];
        // the whole map sways, so it has to fit at both ends of the sway
        for (const turn of list.length ? [0] : [-SWAY, 0, SWAY]) {
          for (const s of some) {
            const d = s.p.clone().sub(middle).applyAxisAngle(UP, turn);
            const away = Math.max(4, distance - d.dot(dir));
            const x = d.dot(side) / away;
            const y = d.dot(up) / away;
            const pad = (s.r + 1.6) / away;
            l = Math.min(l, x - pad);
            r = Math.max(r, x + pad);
            b = Math.min(b, y - pad);
            t = Math.max(t, y + pad);
          }
        }
        middle.addScaledVector(side, ((l + r) / 2) * distance).addScaledVector(up, ((b + t) / 2) * distance);
        distance = Math.max(14, distance * Math.max((r - l) / 2 / halfH, (t - b) / 2 / tall));
      }
      go(middle, dir, distance, quick);
    }
    function select(id: string, quick = false) {
      chosen = at.get(id) ?? -1;
      clearArcs();
      related = new Set();
      glow.array.fill(0);
      free();
      if (chosen >= 0) {
        const s = spots[chosen];
        glow.array[chosen] = 1;
        for (const other of new Set([...s.n.linkTo, ...s.n.linkFrom])) {
          const o = at.get(other);
          if (o === undefined || o === chosen) continue;
          related.add(o);
          const a = s.p;
          const b = spots[o].p;
          const mid = a.clone().add(b).multiplyScalar(0.5);
          mid.addScaledVector(mid.lengthSq() > 1 ? mid.clone().normalize() : UP, a.distanceTo(b) * 0.22);
          arcs.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, mid, b), 28, 0.05, 6), arcMaterial));
        }
        if (s.n.level === "root") fit(undefined, quick);
        // a little from the side it is on, so the rest of the map lies behind it
        else go(s.p, new THREE.Vector3((s.p.x / radius) * 0.55, 0.2, 1), s.n.level === "pillar" ? 46 : 30, quick);
      }
      glow.needsUpdate = true;
      chooseLabels();
    }
    function paint() {
      spots.forEach((s, i) => (dimmed.array[i] = props.current.dim(s.n) ? 1 : 0));
      joins.forEach((j, k) => (rodDim.array[k] = dimmed.array[j.i]));
      dimmed.needsUpdate = rodDim.needsUpdate = true;
      chooseLabels();
    }

    function resize() {
      const w = host!.clientWidth;
      const h = host!.clientHeight;
      if (!w || !h || (w === W && h === H)) return;
      const first = W === 1;
      W = w;
      H = h;
      renderer.setSize(W, H);
      camera.aspect = W / H;
      camera.updateProjectionMatrix();
      widths = labels.map((l) => l.offsetWidth);
      heights = labels.map((l) => l.offsetHeight);
      if (first || chosen < 0) fit(undefined, true);
      if (first && props.current.selected) select(props.current.selected, true);
    }

    // ── Pointer: the nearest ball under it, with some slack so small ones are easy to hit ──
    const under = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      let best = -1;
      let front = Infinity;
      for (let i = 0; i < count; i++) {
        if (!sr[i] || dimmed.array[i]) continue;
        const reach = Math.max(sr[i], e.pointerType === "touch" ? 20 : 11);
        const d = Math.hypot(sx[i] - x, sy[i] - y);
        if (d < reach && depth[i] + (d > sr[i] ? 400 : 0) < front) {
          best = i;
          front = depth[i] + (d > sr[i] ? 400 : 0);
        }
      }
      return best;
    };
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY };
      trip = null;
    };
    const onUp = (e: PointerEvent) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6 && e.button === 0) {
        const i = under(e);
        if (i >= 0) props.current.onPick(spots[i].n.id);
      }
      down = null;
    };
    const onMove = (e: PointerEvent) => {
      if (down || e.pointerType === "touch") return;
      const i = under(e);
      if (i === hover) return;
      hover = i;
      canvas.dataset.hover = String(i >= 0);
      chooseLabels();
    };
    const onLeave = () => {
      hover = -1;
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);
    const onWheel = () => void (trip = null);
    canvas.addEventListener("wheel", onWheel, { passive: true });

    camera.position.set(0, radius * 0.22, radius * 1.7);
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();
    paint();

    let frame = 0;
    let lastPick = 0;
    let before = performance.now();
    let phase = 0;
    const tick = (t: number) => {
      frame = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0, (t - before) / 1000));
      before = t;
      if (trip) {
        const k = Math.min(1, (t - trip.t0) / trip.ms);
        const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        camera.position.lerpVectors(trip.p0, trip.p1, e);
        controls.target.lerpVectors(trip.q0, trip.q1, e);
        if (k === 1) trip = null;
      }
      controls.autoRotate = props.current.spin && !still && !trip && !down && chosen < 0;
      if (controls.autoRotate) {
        phase += dt * PACE;
        controls.autoRotateSpeed = (Math.cos(phase) * SWAY * PACE * 60) / (Math.PI * 2);
      }
      controls.update(dt);
      shift.now += (shift.to - shift.now) * (still ? 1 : 0.09);
      if (Math.abs(shift.now) > 0.5) camera.setViewOffset(W, H, shift.now, 0, W, H);
      else camera.clearViewOffset();
      camera.updateMatrixWorld();
      const d = controls.getDistance();
      uniforms.near.value = d * 0.85;
      uniforms.far.value = d + radius * 1.5;
      project();
      if (t - lastPick > 160) {
        lastPick = t;
        chooseLabels();
      }
      moveLabels();
      renderer.render(scene, camera);
    };
    frame = requestAnimationFrame(tick);

    live.current = {
      zoom: (f) => {
        const to = Math.min(controls.maxDistance, Math.max(controls.minDistance, controls.getDistance() / f));
        const now = performance.now();
        trip = { t0: now, ms: still ? 1 : 260, p0: camera.position.clone(), p1: controls.target.clone().add(looking().setLength(to)), q0: controls.target.clone(), q1: controls.target.clone() };
      },
      fit,
      select,
      paint,
    };
    return () => {
      live.current = null;
      cancelAnimationFrame(frame);
      ro.disconnect();
      controls.dispose();
      clearArcs();
      for (const x of [ball, rod, dust, balls, rods, arcMaterial, dustMaterial, balls.material as THREE.Material, rods.material as THREE.Material]) x.dispose();
      renderer.dispose();
      canvas.remove();
      names.replaceChildren();
    };
  }, [world, left, shape]);

  useEffect(() => live.current?.select(selected), [selected]);
  useEffect(() => live.current?.paint(), [dim]);

  return (
    <div ref={box} className="space absolute inset-0 overflow-hidden" role="group" aria-label={label}>
      <div ref={tags} className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden />
      <div ref={card} className="absolute left-0 top-0" style={{ visibility: "hidden" }}>
        {children}
      </div>
    </div>
  );
}
