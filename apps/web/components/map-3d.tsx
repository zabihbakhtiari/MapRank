"use client";

import { useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { zoneColor, zoneRgb, type MapNode } from "@/lib/api";

/** What the buttons around a map can ask of it, whichever way it is drawn. */
export interface MapHandle {
  zoom: (factor: number) => void;
  /** Frames these topics, or the whole map. */
  fit: (ids?: string[]) => void;
}

/** How high the camera stands above the table, in radians. */
const HEIGHT = 0.82;
/** How far the view sways to each side by itself, in radians, and how fast. */
const SWAY = 0.09;
const PACE = 0.3;
/** Room between two topics on an island, and how thick an island is. */
const STEP = 3.05;
const THICK = 1.15;
const HOME = 4.4;

interface Spot {
  n: MapNode;
  /** The middle of the hole it sits in, or of the island for a pillar. */
  p: THREE.Vector3;
  r: number;
  /** 1 has a page, 0.5 is weak, 0 is a gap. */
  fill: number;
  island: number;
}
interface Island {
  at: THREE.Vector3;
  r: number;
  spot: number;
  zone: number;
}

/** Rings of evenly spaced places, with as little left over in the last ring as possible. */
function seats(n: number): { places: [number, number][]; r: number } {
  if (!n) return { places: [], r: 2.6 };
  let best: { rings: [number, number][]; score: number; r: number } | null = null;
  for (const [start, first] of [
    [0, 1],
    [1.42, 2],
    [1.6, 3],
    [1.95, 4],
    [2.35, 5],
  ]) {
    const rings: [number, number][] = [];
    let left = n;
    for (let r = start, k = 0; left > 0; r += STEP, k++) {
      const room = k ? Math.floor((Math.PI * 2 * r) / STEP) : first;
      rings.push([r, Math.min(room, left)]);
      left -= room;
    }
    const r = rings[rings.length - 1][0];
    const score = r - left * 0.16;
    if (!best || score < best.score) best = { rings, score, r };
  }
  const places = best!.rings.flatMap(([r, count], k) =>
    Array.from({ length: count }, (_, i): [number, number] => {
      const a = ((i + (k % 2) * 0.5) / count) * Math.PI * 2;
      return [Math.sin(a) * r, -Math.cos(a) * r];
    }),
  );
  return { places, r: best!.r + 1.75 };
}

/** The main topic in the middle of a table, and the pillars as islands on a ring around it that has the shape of the screen. */
function arrange(nodes: MapNode[], shape: number) {
  const spots: Spot[] = [];
  const islands: Island[] = [];
  const at = new Map<string, number>();
  const put = (s: Spot) => {
    at.set(s.n.id, spots.length);
    spots.push(s);
  };
  // on a site that does not exist yet every topic is a gap, which says nothing: show them all as topics
  const blank = nodes.every((n) => n.level !== "cluster" || (n.status === "gap" && n.state !== "done"));
  const fill = (n: MapNode) => (blank || n.state === "done" || n.status === "covered" ? 1 : n.status === "weak" ? 0.5 : 0);
  const root = nodes.find((n) => n.level === "root");
  if (root) {
    islands.push({ at: new THREE.Vector3(), r: HOME, spot: 0, zone: -1 });
    put({ n: root, p: new THREE.Vector3(0, THICK, 0), r: 2, fill: 1, island: 0 });
  }
  const pillars = nodes.filter((n) => n.level === "pillar").map((p) => {
    const kids = nodes.filter((n) => n.level === "cluster" && n.parentId === p.id).sort((a, b) => fill(b) - fill(a) || b.priority - a.priority);
    return { p, kids, ...seats(kids.length) };
  });

  // the smallest ring on which the islands stand clear of each other and of the middle
  const steps = 1440;
  const apart = (a: THREE.Vector3, b: THREE.Vector3) => Math.hypot(a.x - b.x, (a.z - b.z) * 0.76);
  const on = (b: number, i: number) => new THREE.Vector3(Math.sin((i / steps) * Math.PI * 2) * b * shape, 0, -Math.cos((i / steps) * Math.PI * 2) * b);
  const deal = (b: number, gap: number): THREE.Vector3[] | null => {
    const out: THREE.Vector3[] = [];
    let i = 0;
    for (const [k, p] of pillars.entries()) {
      while (k && apart(on(b, i), out[k - 1]) < p.r + pillars[k - 1].r + gap) if (++i >= steps) return null;
      const here = on(b, i);
      if (apart(here, new THREE.Vector3()) < p.r + HOME + 2.4) return null;
      out.push(here);
    }
    const last = out.length - 1;
    return last > 0 && apart(out[last], out[0]) < pillars[last].r + pillars[0].r + gap ? null : out;
  };
  let b = 6;
  while (!deal(b, 3) && b < 900) b *= 1.02;
  let gap = 3;
  while (deal(b, gap + 0.2) && gap < 60) gap += 0.2;
  const hubs = deal(b, gap) ?? [];
  pillars.forEach(({ p, kids, places, r }, i) => {
    const hub = hubs[i] ?? new THREE.Vector3();
    const island = islands.length;
    islands.push({ at: hub, r, spot: spots.length, zone: p.zone });
    put({ n: p, p: hub.clone().setY(THICK), r, fill: 1, island });
    kids.forEach((n, k) => put({ n, p: new THREE.Vector3(hub.x + places[k][0], THICK, hub.z + places[k][1]), r: 0.74 + (n.priority / 100) * 0.24, fill: fill(n), island }));
  });
  return { spots, islands, at, blank, radius: Math.max(16, ...islands.map((s) => s.at.length() + s.r)) };
}

/** A round slab with a soft edge. */
function slab(r: number, h: number) {
  const soft = 0.3;
  const points = [new THREE.Vector2(r - 0.1, 0), new THREE.Vector2(r, 0.1), new THREE.Vector2(r, h - soft - 0.01)];
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8) * (Math.PI / 2);
    points.push(new THREE.Vector2(r - soft + Math.cos(a) * soft, h - soft + Math.sin(a) * soft));
  }
  points.push(new THREE.Vector2(r - soft - 0.02, h), new THREE.Vector2(0, h));
  return new THREE.LatheGeometry(points, 96);
}
/** A flat disc that catches the light like a hollow. */
function hollow() {
  const g = new THREE.RingGeometry(0, 1, 40, 10).rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  const n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const [x, z] = [p.getX(i) * 0.86, p.getZ(i) * 0.86];
    n.setXYZ(i, -x, Math.sqrt(Math.max(0.05, 1 - x * x - z * z)), -z);
  }
  return g;
}
const tone = (zone: number, lightness: number, white = 0) => new THREE.Color().setRGB(...zoneRgb(zone, lightness), THREE.SRGBColorSpace).lerp(new THREE.Color(1, 1, 1), white);
const FADED = new THREE.Color(0.86, 0.9, 0.88);

interface Props {
  nodes: MapNode[];
  selected: string;
  spin: boolean;
  dim: (n: MapNode) => boolean;
  onPick: (id: string) => void;
  onFail: () => void;
  /** Width of the panel that covers the right side while a topic is open. */
  rightRem: number;
  label: string;
  /** Shown beside the chosen topic and carried along with it. */
  children?: ReactNode;
  ref: Ref<MapHandle>;
}

export default function Map3D({ nodes, selected, spin, dim, onPick, onFail, rightRem, label, children, ref }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const tags = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [shape] = useState(() => Math.min(2.1, Math.max(0.5, (window.innerWidth / window.innerHeight) * 0.92)));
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
    const { spots, islands, at, blank, radius } = world;
    const count = spots.length;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const canvas = renderer.domElement;
    host.prepend(canvas);
    canvas.setAttribute("aria-hidden", "true");
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    // nothing on the table moves by itself, so its shadows are only drawn again when something changes
    renderer.shadowMap.autoUpdate = false;
    const redraw = () => void (renderer.shadowMap.needsUpdate = true);

    const scene = new THREE.Scene();
    const bin: { dispose: () => void }[] = [];
    const keep = <T extends { dispose: () => void }>(x: T): T => {
      bin.push(x);
      return x;
    };
    const pmrem = keep(new THREE.PMREMGenerator(renderer));
    const room = new RoomEnvironment();
    scene.environment = keep(pmrem.fromScene(room, 0.04)).texture;
    room.dispose();
    scene.environmentIntensity = 0.5;
    const sun = keep(new THREE.DirectionalLight(0xffffff, 2.5));
    sun.position.set(-0.42, 1, 0.3).multiplyScalar(radius * 2);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(Math.min(4096, renderer.capabilities.maxTextureSize));
    sun.shadow.radius = 5;
    sun.shadow.normalBias = 0.06;
    sun.shadow.intensity = 0.9;
    Object.assign(sun.shadow.camera, { left: -radius * 1.15, right: radius * 1.15, top: radius * 1.15, bottom: -radius * 1.15, near: 1, far: radius * 5 });
    scene.add(sun, new THREE.HemisphereLight(0xffffff, 0xdfeee6, 0.7));
    const camera = new THREE.PerspectiveCamera(9, 1, 10, 30000);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 54;
    controls.maxDistance = radius * 28;
    controls.minPolarAngle = 0.12;
    controls.maxPolarAngle = 1.32;
    controls.screenSpacePanning = false;
    controls.zoomSpeed = 0.9;

    const table = new THREE.Mesh(keep(new THREE.PlaneGeometry(radius * 12, radius * 12).rotateX(-Math.PI / 2)), keep(new THREE.ShadowMaterial({ color: 0x0d3b2c, opacity: 0.24 })));
    table.receiveShadow = true;
    scene.add(table);

    // ── Islands, and the roads from the middle to each of them ──
    const ground = islands.map((s) => {
      const base = s.zone < 0 ? new THREE.Color("#0b3529") : tone(s.zone, 0.8, 0.62);
      const mesh = new THREE.Mesh(keep(slab(s.r, THICK)), keep(new THREE.MeshPhysicalMaterial({ color: base, roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.45 })));
      mesh.position.copy(s.at);
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
      return { mesh, base };
    });
    const roads = islands.slice(spots[0]?.n.level === "root" ? 1 : count).map((s) => {
      const way = s.at.clone().normalize();
      const from = way.clone().multiplyScalar(HOME - 0.25).setY(THICK * 0.62);
      const to = s.at.clone().addScaledVector(way, 0.25 - s.r).setY(THICK * 0.62);
      const middle = from.clone().lerp(to, 0.5);
      middle.y += from.distanceTo(to) * 0.16;
      const base = tone(s.zone, 0.7, 0.12);
      const mesh = new THREE.Mesh(keep(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(from, middle, to), 40, 0.17, 12)), keep(new THREE.MeshStandardMaterial({ color: base, roughness: 0.45 })));
      mesh.castShadow = true;
      scene.add(mesh);
      return { mesh, base, s };
    });

    // ── Topics: a hollow each, with a ball in it when there is a page, half a ball when it is weak, and a rim when it is empty ──
    const topics = spots.flatMap((s, i) => (s.n.level === "cluster" ? [i] : []));
    const full = spots.flatMap((s, i) => (s.n.level !== "pillar" && s.fill > 0 ? [i] : []));
    const empty = topics.filter((i) => !spots[i].fill);
    const noted = topics.filter((i) => spots[i].n.notes);
    const m = new THREE.Matrix4();
    const set = (geometry: THREE.BufferGeometry, material: THREE.Material, size: number) => {
      const mesh = keep(new THREE.InstancedMesh(keep(geometry), keep(material), Math.max(1, size)));
      mesh.count = size;
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      scene.add(mesh);
      return mesh;
    };
    const dishes = set(hollow(), new THREE.MeshStandardMaterial({ roughness: 0.6 }), topics.length);
    const rims = set(new THREE.TorusGeometry(1, 0.085, 14, 48).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ roughness: 0.4 }), empty.length);
    const balls = set(new THREE.SphereGeometry(1, 48, 32), new THREE.MeshPhysicalMaterial({ roughness: 0.38, clearcoat: 0.7, clearcoatRoughness: 0.28 }), full.length);
    const marks = set(new THREE.SphereGeometry(0.27, 20, 14), new THREE.MeshPhysicalMaterial({ color: tone(-1, 0.8).set("#ffb300"), roughness: 0.3 }), noted.length);
    rims.castShadow = balls.castShadow = marks.castShadow = true;
    topics.forEach((i, k) => dishes.setMatrixAt(k, m.makeScale(1.06, 1, 1.06).setPosition(spots[i].p.x, THICK + 0.012, spots[i].p.z)));
    empty.forEach((i, k) => rims.setMatrixAt(k, m.makeScale(1, 1, 1).setPosition(spots[i].p.x, THICK + 0.03, spots[i].p.z)));

    const lift = new Float32Array(count);
    const grown = new Float32Array(count).fill(still ? 1 : 0);
    const seat = (i: number) => {
      const s = spots[i];
      const rest = s.n.level === "root" ? s.r * 0.8 : s.fill === 1 ? s.r * 0.62 : -s.r * 0.2;
      return THICK + rest + lift[i] * 0.3;
    };
    function settle() {
      full.forEach((i, k) => {
        const r = spots[i].r * Math.max(0.001, grown[i]);
        balls.setMatrixAt(k, m.makeScale(r, r, r).setPosition(spots[i].p.x, seat(i), spots[i].p.z));
      });
      noted.forEach((i, k) => marks.setMatrixAt(k, m.makeScale(1, 1, 1).setPosition(spots[i].p.x + 0.72, THICK + 0.3 + (spots[i].fill === 1 ? 1.15 : 0), spots[i].p.z - 0.55)));
      balls.instanceMatrix.needsUpdate = marks.instanceMatrix.needsUpdate = true;
      redraw();
    }
    settle();

    // ── The chosen topic: a ring around it, and arcs to the topics it links with ──
    const halo = new THREE.Mesh(new THREE.BufferGeometry(), keep(new THREE.MeshStandardMaterial({ color: "#0a7a4c", roughness: 0.35 })));
    halo.visible = false;
    scene.add(halo);
    const arcs = new THREE.Group();
    scene.add(arcs);
    const arcMaterial = keep(new THREE.MeshStandardMaterial({ color: "#0a7a4c", roughness: 0.4 }));
    let related = new Set<number>();
    const clearArcs = () => {
      for (const c of arcs.children) (c as THREE.Mesh).geometry.dispose();
      arcs.clear();
    };

    // ── Names ──
    const mine = new Map<number, { all: number; have: number }>();
    for (const i of topics) {
      const c = mine.get(spots[i].island) ?? { all: 0, have: 0 };
      mine.set(spots[i].island, { all: c.all + 1, have: c.have + (spots[i].fill === 1 ? 1 : 0) });
    }
    const span = (className: string, text: string) => {
      const el = document.createElement("span");
      el.className = className;
      el.textContent = text;
      return el;
    };
    const labels = spots.map((s) => {
      const el = document.createElement("div");
      if (s.n.level === "cluster") {
        el.className = `tag ${s.n.notes ? "tag-note" : ""}`;
        el.append(span("tag-name", s.n.title));
      } else {
        el.className = `tag tag-pillar ${s.n.level === "root" ? "tag-root" : ""}`;
        if (s.n.level === "pillar") {
          const plate = span("tag-code", s.n.code);
          plate.style.background = zoneColor(s.n.zone);
          el.append(plate);
        }
        el.append(span("tag-name", s.n.title));
        const c = mine.get(s.island);
        if (c && s.n.level === "pillar") el.append(span("tag-sum", blank ? String(c.all) : `${c.have} of ${c.all}`));
        el.addEventListener("click", () => props.current.onPick(s.n.id));
      }
      names.append(el);
      return el;
    });
    let widths = labels.map((l) => l.offsetWidth);
    let heights = labels.map((l) => l.offsetHeight);
    const shown = new Uint8Array(count);
    const dimmed = new Uint8Array(count);
    /** Middle of the ball on screen, its size there, and where its name hangs from. */
    const sx = new Float32Array(count);
    const sy = new Float32Array(count);
    const sr = new Float32Array(count);
    const ny = new Float32Array(count);
    const nx = new Float32Array(count);
    const v = new THREE.Vector3();
    let W = 1;
    let H = 1;
    let hover = -1;
    let chosen = -1;

    /** Pillar names are pinned over the near rim of their island, topic names sit just under the topic. */
    const hang = (i: number) => (spots[i].n.level === "cluster" ? 1 : heights[i] * -0.3);
    const toScreen = (p: THREE.Vector3) => {
      p.project(camera);
      return [((p.x + 1) / 2) * W, ((1 - p.y) / 2) * H];
    };
    const ahead = new THREE.Vector3();
    function project() {
      const f = H / 2 / Math.tan((camera.fov * Math.PI) / 360);
      // towards the viewer, along the table
      ahead.set(camera.position.x - controls.target.x, 0, camera.position.z - controls.target.z).normalize();
      for (let i = 0; i < count; i++) {
        const s = spots[i];
        const flat = s.n.level === "cluster";
        v.copy(s.p);
        if (flat && s.fill) v.y = seat(i);
        else if (s.n.level === "root") v.y = seat(i);
        const away = -v.clone().applyMatrix4(camera.matrixWorldInverse).z;
        sr[i] = away > 0.5 ? (s.r * f) / away : 0;
        [sx[i], sy[i]] = toScreen(v);
        // names hang from the near edge, so they never lie on what they name
        const edge = flat ? 1.12 : islands[s.island].r;
        [nx[i], ny[i]] = toScreen(v.copy(s.p).setY(flat ? THICK : 0).addScaledVector(ahead, edge));
      }
    }

    /** Pillar names are always there. Topic names come when an island is near enough to read them. */
    function chooseLabels() {
      const f = H / 2 / Math.tan((camera.fov * Math.PI) / 360);
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const open = islands.map((s) => (STEP * f) / Math.max(1, camera.position.distanceTo(s.at)) > 8 * rem);
      // with a topic open, only its own island is named, so the neighbours stay quiet
      if (chosen > 0) open.forEach((_, k) => (open[k] = k === spots[chosen].island));
      const rank = (i: number) => {
        const n = spots[i].n;
        return (i === chosen ? 1e6 : i === hover ? 9e5 : n.level === "root" ? 8e5 : n.level === "pillar" ? 7e5 : related.has(i) ? 6e5 : 0) + n.priority * 3 + (shown[i] ? 140 : 0);
      };
      const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => rank(b) - rank(a));
      const taken: number[][] = [];
      const next = new Uint8Array(count);
      for (const i of order) {
        const s = spots[i];
        const always = i === chosen || i === hover || (s.n.level !== "cluster" && W > 760);
        if (!sr[i] || (!always && s.n.level === "cluster" && (dimmed[i] || !open[s.island]))) continue;
        const y = ny[i] + hang(i);
        const w = widths[i] / 2 + (s.n.level === "cluster" ? 3 : -5);
        const b = [nx[i] - w, y + 2, nx[i] + w, y + heights[i] - 2];
        if (b[2] < 0 || b[0] > W || b[3] < 0 || b[1] > H) continue;
        if (!always && taken.some((t) => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1])) continue;
        taken.push(b);
        next[i] = 1;
      }
      for (let i = 0; i < count; i++) {
        if (next[i] !== shown[i]) labels[i].dataset.on = next[i] ? "true" : "false";
        const chip = i === chosen || i === hover ? "true" : "false";
        if (labels[i].dataset.chip !== chip) labels[i].dataset.chip = chip;
      }
      shown.set(next);
    }

    function moveLabels() {
      for (let i = 0; i < count; i++) {
        if (!shown[i]) continue;
        labels[i].style.transform = `translate(${(nx[i] - widths[i] / 2).toFixed(1)}px, ${(ny[i] + hang(i)).toFixed(1)}px)`;
      }
      if (card.current) {
        const on = chosen >= 0 && sr[chosen] > 0;
        card.current.style.visibility = on ? "visible" : "hidden";
        if (on) {
          const [w, h] = [card.current.offsetWidth / 2, card.current.offsetHeight];
          // above the far rim of the island, where it covers nothing
          const s = islands[spots[chosen].island];
          const below = 4.7 * parseFloat(getComputedStyle(document.documentElement).fontSize);
          const [x, y] = toScreen(v.copy(s.at).setY(THICK + 1.5).addScaledVector(ahead, -s.r));
          card.current.style.transform = `translate(${(Math.min(W - w - 8, Math.max(w + 8, x)) - w).toFixed(1)}px, ${Math.min(H - h - 70, Math.max(below, y - h - 6)).toFixed(1)}px)`;
        }
      }
    }

    // ── Camera ──
    const shift = { x: 0, y: 0, toX: 0, toY: 0 };
    let trip: { t0: number; ms: number; p0: THREE.Vector3; p1: THREE.Vector3; q0: THREE.Vector3; q1: THREE.Vector3 } | null = null;
    /** The part of the screen nothing floats over. */
    const free = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const right = W > 760 ? props.current.rightRem * rem : 0;
      const [top, bottom] = [(chosen >= 0 ? 8.6 : 4.8) * rem, (W > 760 ? 6 : 9.4) * rem];
      shift.toX = right / 2;
      shift.toY = (bottom - top) / 2;
      return [Math.max(200, W - right - 3 * rem), Math.max(160, H - top - bottom)];
    };
    function go(target: THREE.Vector3, from: THREE.Vector3, distance: number, quick = false) {
      const p1 = target.clone().add(from.normalize().multiplyScalar(distance));
      if (still || quick) {
        controls.target.copy(target);
        camera.position.copy(p1);
        shift.x = shift.toX;
        shift.y = shift.toY;
        trip = null;
      } else trip = { t0: performance.now(), ms: 900, p0: camera.position.clone(), p1, q0: controls.target.clone(), q1: target.clone() };
    }
    const looking = () => camera.position.clone().sub(controls.target);
    function fit(ids?: string[], quick = false) {
      const wanted = new Set((ids ?? []).flatMap((id) => at.get(id) ?? []).map((i) => spots[i].island));
      const list = wanted.size ? [...wanted].map((i) => islands[i]) : islands;
      const points = list.flatMap((s) => Array.from({ length: 24 }, (_, i) => new THREE.Vector3(Math.sin((i / 24) * Math.PI * 2) * s.r, i % 2 ? THICK : 0, Math.cos((i / 24) * Math.PI * 2) * s.r).add(s.at)));
      const middle = new THREE.Box3().setFromPoints(points).getCenter(new THREE.Vector3()).setY(0);
      const dir = new THREE.Vector3(0, Math.sin(HEIGHT), Math.cos(HEIGHT));
      const side = new THREE.Vector3(1, 0, 0);
      const up = new THREE.Vector3().crossVectors(dir, side);
      const half = Math.tan((camera.fov * Math.PI) / 360);
      const [w, h] = free();
      const turns = wanted.size ? [0] : [-SWAY, 0, SWAY];
      let distance = radius * 14;
      for (let round = 0; round < 24; round++) {
        let [l, r, b, t] = [Infinity, -Infinity, Infinity, -Infinity];
        // the view sways, so it has to fit at both ends
        for (const turn of turns)
          for (const p of points) {
            const d = p.clone().sub(middle).applyAxisAngle(camera.up, turn);
            const away = Math.max(4, distance - d.dot(dir));
            l = Math.min(l, d.dot(side) / away);
            r = Math.max(r, d.dot(side) / away);
            b = Math.min(b, d.dot(up) / away);
            t = Math.max(t, d.dot(up) / away);
          }
        middle.addScaledVector(side, ((l + r) / 2) * distance);
        middle.z -= (((b + t) / 2) * distance) / Math.sin(HEIGHT);
        distance = Math.max(80, distance * Math.max(((r - l) / 2 / half) * (H / w), ((t - b) / 2 / half) * (H / h)));
      }
      go(middle, dir, distance, quick);
    }
    function select(id: string, quick = false) {
      chosen = at.get(id) ?? -1;
      clearArcs();
      related = new Set();
      halo.visible = chosen >= 0;
      free();
      if (chosen >= 0) {
        const s = spots[chosen];
        const small = s.n.level === "cluster";
        halo.geometry.dispose();
        halo.geometry = new THREE.TorusGeometry(small ? 1.24 : islands[s.island].r + 0.42, small ? 0.06 : 0.1, 14, 96).rotateX(Math.PI / 2);
        halo.position.copy(s.p).setY(small ? THICK + 0.06 : 0.14);
        for (const other of new Set([...s.n.linkTo, ...s.n.linkFrom])) {
          const o = at.get(other);
          if (o === undefined || o === chosen || spots[o].n.level === "root") continue;
          related.add(o);
          // the island itself already shows that a pillar and its topics belong together
          if (spots[o].island === s.island && (!small || spots[o].n.level === "pillar")) continue;
          const end = (i: number) => spots[i].p.clone().setY(spots[i].n.level === "cluster" && spots[i].fill ? seat(i) + spots[i].r * 0.9 : THICK);
          const [a, c] = [end(chosen), end(o)];
          const mid = a.clone().lerp(c, 0.5);
          mid.y += 0.9 + a.distanceTo(c) * 0.26;
          const arc = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, mid, c), 40, 0.045, 10), arcMaterial);
          arc.castShadow = true;
          arcs.add(arc);
        }
        // the whole island stays in view, so going from topic to topic does not throw the map about
        fit(s.n.level === "root" ? undefined : [id], quick);
      }
      redraw();
      chooseLabels();
    }
    function paint() {
      spots.forEach((s, i) => (dimmed[i] = props.current.dim(s.n) ? 1 : 0));
      const c = new THREE.Color();
      const shade = (mesh: THREE.InstancedMesh, list: number[], color: (i: number) => THREE.Color) => {
        list.forEach((i, k) => mesh.setColorAt(k, c.copy(color(i)).lerp(FADED, dimmed[i] ? 0.9 : 0)));
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      };
      shade(balls, full, (i) => (spots[i].n.level === "root" ? new THREE.Color("#9adf2e") : tone(spots[i].n.zone, 0.62)));
      shade(dishes, topics, (i) => tone(spots[i].n.zone, 0.7, 0.3));
      shade(rims, empty, (i) => tone(spots[i].n.zone, 0.6));
      // an island fades only when nothing on it is wanted
      const lit = new Set(topics.filter((i) => !dimmed[i]).map((i) => spots[i].island));
      islands.forEach((s, i) => ground[i].mesh.material.color.copy(ground[i].base).lerp(FADED, s.zone < 0 || lit.has(i) || !dimmed[s.spot] ? 0 : 0.85));
      roads.forEach((r) => r.mesh.material.color.copy(r.base).lerp(FADED, lit.has(islands.indexOf(r.s)) || !dimmed[r.s.spot] ? 0 : 0.85));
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
    let alive = true;
    // the first measure can happen before the typeface has arrived
    void document.fonts.ready.then(() => {
      if (!alive) return;
      widths = labels.map((l) => l.offsetWidth);
      heights = labels.map((l) => l.offsetHeight);
    });

    // ── Pointer: the nearest topic, with some slack so small ones are easy to hit, or else the island under it ──
    const ray = new THREE.Raycaster();
    const top = new THREE.Plane(new THREE.Vector3(0, 1, 0), -THICK);
    const under = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      let best = -1;
      let near = Infinity;
      for (let i = 0; i < count; i++) {
        if (!sr[i] || dimmed[i] || spots[i].n.level === "pillar") continue;
        const d = Math.hypot(sx[i] - x, sy[i] - y);
        if (d < Math.max(sr[i] * 1.2, e.pointerType === "touch" ? 18 : 9) && d < near) {
          best = i;
          near = d;
        }
      }
      if (best >= 0) return best;
      ray.setFromCamera(new THREE.Vector2((x / W) * 2 - 1, 1 - (y / H) * 2), camera);
      const hit = ray.ray.intersectPlane(top, v);
      const on = hit ? topics.find((i) => !dimmed[i] && Math.hypot(hit.x - spots[i].p.x, hit.z - spots[i].p.z) < 1.25) : undefined;
      if (on !== undefined) return on;
      return hit ? (islands.find((s) => Math.hypot(hit.x - s.at.x, hit.z - s.at.z) < s.r)?.spot ?? -1) : -1;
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
    const point = (i: number) => {
      if (i === hover) return;
      hover = i;
      canvas.dataset.hover = String(i >= 0);
      chooseLabels();
    };
    const onMove = (e: PointerEvent) => {
      if (!down && e.pointerType !== "touch") point(under(e));
    };
    const onLeave = () => point(-1);
    const onWheel = () => void (trip = null);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("wheel", onWheel, { passive: true });

    camera.position.set(0, radius * 2, radius * 2);
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();
    paint();

    let frame = 0;
    let lastPick = 0;
    let before = performance.now();
    const born = before;
    let phase = 0;
    let growing = !still;
    const tick = (t: number) => {
      frame = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0, (t - before) / 1000));
      before = t;
      if (trip) {
        const k = Math.min(1, Math.max(0, (t - trip.t0) / trip.ms));
        const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        camera.position.lerpVectors(trip.p0, trip.p1, e);
        controls.target.lerpVectors(trip.q0, trip.q1, e);
        if (k === 1) trip = null;
      }
      // balls grow out of their hollows, island by island, once
      let moved = false;
      if (growing) {
        growing = false;
        for (const i of full) {
          const k = Math.min(1, Math.max(0, (t - born - spots[i].island * 45 - (i - islands[spots[i].island].spot) * 14) / 420));
          grown[i] = 1 - Math.pow(1 - k, 3);
          if (k < 1) growing = true;
        }
        moved = true;
      }
      for (const i of full) {
        const to = i === hover || i === chosen ? 1 : 0;
        if (Math.abs(to - lift[i]) < 0.004) lift[i] = to;
        else {
          lift[i] += (to - lift[i]) * (still ? 1 : 1 - Math.exp(-dt * 14));
          moved = true;
        }
      }
      if (moved) settle();
      controls.autoRotate = props.current.spin && !still && !trip && !down && chosen < 0;
      if (controls.autoRotate) {
        phase += dt * PACE;
        controls.autoRotateSpeed = (Math.cos(phase) * SWAY * PACE * 60) / (Math.PI * 2);
      }
      controls.update(dt);
      const ease = still ? 1 : 0.09;
      shift.x += (shift.toX - shift.x) * ease;
      shift.y += (shift.toY - shift.y) * ease;
      camera.setViewOffset(W, H, shift.x, shift.y, W, H);
      camera.updateMatrixWorld();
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
        trip = { t0: performance.now(), ms: still ? 1 : 260, p0: camera.position.clone(), p1: controls.target.clone().add(looking().setLength(to)), q0: controls.target.clone(), q1: controls.target.clone() };
      },
      fit,
      select,
      paint,
    };
    return () => {
      alive = false;
      live.current = null;
      cancelAnimationFrame(frame);
      ro.disconnect();
      controls.dispose();
      clearArcs();
      halo.geometry.dispose();
      for (const x of bin) x.dispose();
      renderer.dispose();
      canvas.remove();
      names.replaceChildren();
    };
  }, [world]);

  useEffect(() => live.current?.select(selected), [selected]);
  useEffect(() => live.current?.paint(), [dim]);

  return (
    <div ref={box} className="space absolute inset-0 overflow-hidden" role="group" aria-label={label}>
      <div ref={tags} className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden />
      <div ref={card} className="absolute left-0 top-0 z-[3]" style={{ visibility: "hidden" }}>
        {children}
      </div>
    </div>
  );
}
