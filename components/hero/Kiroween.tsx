"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  InstancedMesh,
  LineBasicMaterial,
  Matrix4,
  MeshBasicMaterial,
  PointsMaterial,
  Quaternion,
  Vector3,
  type Group,
  type Mesh,
  type Points,
} from "three";
import { CHIMNEY_TOP_Y, LAMP_Z, MOON_POS, MOON_ROT_Y, WALL_Z, WINDOW } from "./Atmosphere";
import { freeze } from "./mergeStatic";

/*
 * Small things a visitor may notice at the witching hour: moths at the gas lamp, a bat across
 * the moon, a cobweb in a window pane and a thread of smoke from the chimney. Each is one draw
 * call, lit by the existing lights (or unlit), and nothing here casts a shadow.
 */

const MOTHS = 3;
const UP = new Vector3(0, 1, 0);
const FORWARD_AXIS = new Vector3(0, 0, 1);

/** One moth wing: hinged at the origin, spreading along +x, the body facing +z. */
function wingGeometry(): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute(
    "position",
    new Float32BufferAttribute([0, 0, 0.004, 0, 0, -0.005, 0.019, 0, 0.007, 0.013, 0, -0.011], 3),
  );
  g.setAttribute("normal", new Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  g.setIndex([0, 2, 1, 1, 2, 3]);
  return g;
}

/** Two or three moths circling the lamp chimney on lazy, slightly erratic orbits. */
function Moths({ lampX }: { lampX: number }) {
  const geo = useMemo(wingGeometry, []);
  // Dark dusty wings with a warm cast from the flame beside them. Unlit: at this distance the
  // gas light would burn them bright, and they should read as silhouettes.
  const mat = useMemo(() => new MeshBasicMaterial({ color: "#2e1f13", side: DoubleSide }), []);
  useEffect(
    () => () => {
      geo.dispose();
      mat.dispose();
    },
    [geo, mat],
  );
  const mesh = useRef<InstancedMesh>(null);
  const tmp = useMemo(
    () => ({ pos: new Vector3(), yaw: new Quaternion(), flap: new Quaternion(), q: new Quaternion(), one: new Vector3(1, 1, 1), m: new Matrix4() }),
    [],
  );

  useFrame((state) => {
    const im = mesh.current;
    if (!im) return;
    const t = state.clock.elapsedTime;
    for (let i = 0; i < MOTHS; i++) {
      const dir = i % 2 === 0 ? 1 : -1;
      const theta = i * 2.1 + dir * (0.9 + 0.25 * i) * t + 0.35 * Math.sin(t * 2.3 + i);
      const r = 0.1 + 0.035 * i + 0.025 * Math.sin(t * 1.3 + i * 2) + 0.007 * Math.sin(t * 9.1 + i);
      const y = CHIMNEY_TOP_Y - 0.13 + 0.05 * i + 0.04 * Math.sin(t * 0.9 + i * 1.7) + 0.01 * Math.sin(t * 11 + i);
      const c = Math.cos(theta);
      const s = Math.sin(theta);
      tmp.pos.set(lampX + r * c, y, LAMP_Z + r * s);
      // Face along the orbit.
      tmp.yaw.setFromAxisAngle(UP, Math.atan2(-s * dir, c * dir));
      const flap = 0.35 + 0.7 * Math.sin(t * 36 + i * 2.4);
      for (let w = 0; w < 2; w++) {
        tmp.flap.setFromAxisAngle(FORWARD_AXIS, w === 0 ? flap : Math.PI - flap);
        tmp.q.multiplyQuaternions(tmp.yaw, tmp.flap);
        tmp.m.compose(tmp.pos, tmp.q, tmp.one);
        im.setMatrixAt(i * 2 + w, tmp.m);
      }
    }
    im.instanceMatrix.needsUpdate = true;
  });

  return <instancedMesh ref={mesh} args={[geo, mat, MOTHS * 2]} frustumCulled={false} />;
}


/** The bat flies a little in front of the moon's disc, in the moon's own plane. */
const BAT_IN_FRONT = 4;
const BAT_SCALE = 0.55;
const BAT_FLIGHT = 2;
const BAT_FIRST = [18, 28] as const;
const BAT_GAP = [30, 45] as const;
const BAT_FLAP_HZ = 6;

/** Body (diamond plus ears) and two scalloped wings, as flat triangles in the XY plane. */
const BAT_TRIS = 2 + 2 + 4 + 4;

let batOut: Float32Array = new Float32Array(0);
let batAt = 0;
function v(x: number, y: number) {
  batOut[batAt++] = x;
  batOut[batAt++] = y;
  batOut[batAt++] = 0;
}

/** Writes the bat's triangles into `out` with the wings raised by `f` (allocation-free). */
function writeBat(out: Float32Array, f: number) {
  batOut = out;
  batAt = 0;
  // Body
  v(0, 0.22); v(-0.07, 0); v(0.07, 0);
  v(-0.07, 0); v(0, -0.3); v(0.07, 0);
  // Ears
  v(-0.06, 0.12); v(-0.05, 0.3); v(-0.01, 0.16);
  v(0.01, 0.16); v(0.05, 0.3); v(0.06, 0.12);
  for (let side = -1; side <= 1; side += 2) {
    const r1x = 0.05 * side, r1y = 0.1;
    const r2x = 0.05 * side, r2y = -0.1;
    const ex = 0.5 * side, ey = 0.2 + f;
    const tx = 1.0 * side, ty = 0.05 + 1.6 * f;
    const s1x = 0.72 * side, s1y = -0.14 + 1.1 * f;
    const s2x = 0.38 * side, s2y = -0.08 + 0.55 * f;
    v(r1x, r1y); v(ex, ey); v(s2x, s2y);
    v(r1x, r1y); v(s2x, s2y); v(r2x, r2y);
    v(ex, ey); v(tx, ty); v(s1x, s1y);
    v(ex, ey); v(s1x, s1y); v(s2x, s2y);
  }
}

function between([a, b]: readonly [number, number]): number {
  return a + Math.random() * (b - a);
}

/** Every 30-45 s a small bat flutters across the moon and is gone in about two seconds. */
function Bat() {
  const geo = useMemo(() => {
    const g = new BufferGeometry();
    const pos = new Float32Array(BAT_TRIS * 9);
    writeBat(pos, 0);
    g.setAttribute("position", new BufferAttribute(pos, 3));
    return g;
  }, []);
  const mat = useMemo(() => new MeshBasicMaterial({ color: "#0b0907", fog: false, side: DoubleSide }), []);
  useEffect(
    () => () => {
      geo.dispose();
      mat.dispose();
    },
    [geo, mat],
  );
  const frame = useMemo(() => {
    const moon = new Vector3(...MOON_POS);
    const toCamera = new Vector3(0.35, 0.8, 3.2).sub(moon).normalize();
    return moon.addScaledVector(toCamera, BAT_IN_FRONT);
  }, []);
  const mesh = useRef<Mesh>(null);
  const flight = useRef({ start: -1, next: 0 });

  useFrame((state) => {
    const bat = mesh.current;
    if (!bat) return;
    const t = state.clock.elapsedTime;
    const fl = flight.current;
    if (fl.start < 0 && fl.next === 0) fl.next = t + between(BAT_FIRST);
    if (fl.start < 0 && t >= fl.next) fl.start = t;
    if (fl.start < 0) {
      if (bat.visible) bat.visible = false;
      return;
    }
    const k = (t - fl.start) / BAT_FLIGHT;
    if (k >= 1) {
      fl.start = -1;
      fl.next = t + between(BAT_GAP);
      bat.visible = false;
      return;
    }
    bat.visible = true;
    const x = -7 + 14 * k;
    bat.position.set(x, -0.7 + 0.12 * x + 0.3 * Math.sin(k * Math.PI * 3), 0);
    bat.rotation.z = 0.15 * Math.sin(k * Math.PI * 5);
    const attr = geo.attributes.position as BufferAttribute;
    writeBat(attr.array as Float32Array, 0.32 * Math.sin(t * Math.PI * 2 * BAT_FLAP_HZ));
    attr.needsUpdate = true;
  });

  return (
    <group position={frame} rotation={[0, MOON_ROT_Y, 0]}>
      <mesh ref={mesh} geometry={geo} material={mat} scale={BAT_SCALE} visible={false} frustumCulled={false} />
    </group>
  );
}

/** Small deterministic PRNG so the web is the same on every visit. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A corner web: radial threads from the corner and a sagging spiral between them. */
function cobwebGeometry(): BufferGeometry {
  const rand = seeded(1031);
  const radials = 7;
  const rings = 7;
  // Corner in the pane's top-right; threads fan left and down.
  const a0 = Math.PI;
  const a1 = Math.PI * 1.5;
  const angles: number[] = [];
  const lengths: number[] = [];
  for (let i = 0; i < radials; i++) {
    const u = i / (radials - 1);
    angles.push(a0 + (a1 - a0) * u + (i > 0 && i < radials - 1 ? (rand() - 0.5) * 0.12 : 0));
    lengths.push(0.2 + rand() * 0.07);
  }
  const pts: number[] = [];
  const at = (i: number, r: number): [number, number] => [Math.cos(angles[i]!) * r, Math.sin(angles[i]!) * r];
  for (let i = 0; i < radials; i++) {
    const [x, y] = at(i, lengths[i]!);
    pts.push(0, 0, 0, x, y, 0);
  }
  for (let j = 0; j < rings; j++) {
    const r = 0.035 + j * 0.026 + rand() * 0.006;
    for (let i = 0; i < radials - 1; i++) {
      if (r > lengths[i]! || r > lengths[i + 1]!) continue;
      const [x0, y0] = at(i, r);
      const [x1, y1] = at(i + 1, r);
      // Each chord sags a little towards the corner.
      const mx = ((x0 + x1) / 2) * 0.9;
      const my = ((y0 + y1) / 2) * 0.9;
      pts.push(x0, y0, 0, mx, my, 0, mx, my, 0, x1, y1, 0);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pts, 3));
  return g;
}

/** Top-right corner of the middle right-hand pane, just in front of the glass. */
const WEB_AT: readonly [number, number, number] = [WINDOW.x1 - 0.02, WINDOW.y0 + ((WINDOW.y1 - WINDOW.y0) * 2) / 3 - 0.018, WALL_Z - 0.005];

function Cobweb() {
  const geo = useMemo(cobwebGeometry, []);
  const mat = useMemo(
    () => new LineBasicMaterial({ color: "#cfd8e0", transparent: true, opacity: 0.13, depthWrite: false }),
    [],
  );
  useEffect(
    () => () => {
      geo.dispose();
      mat.dispose();
    },
    [geo, mat],
  );
  const root = useRef<Group>(null);
  useLayoutEffect(() => freeze(root.current), []);
  return (
    <group ref={root} position={WEB_AT}>
      <lineSegments geometry={geo} material={mat} />
    </group>
  );
}

const SMOKE = 12;
const SMOKE_RISE = 0.45;

/** Soft round sprite for the smoke particles. */
function puffTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.4, "rgba(255,255,255,0.35)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  return new CanvasTexture(canvas);
}

/** A faint thread of smoke curling up from the lamp chimney. */
function Smoke({ lampX }: { lampX: number }) {
  const tex = useMemo(puffTexture, []);
  const geo = useMemo(() => {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(SMOKE * 3), 3));
    g.setAttribute("color", new BufferAttribute(new Float32Array(SMOKE * 3), 3));
    return g;
  }, []);
  const mat = useMemo(
    () =>
      new PointsMaterial({
        map: tex,
        size: 0.06,
        sizeAttenuation: true,
        vertexColors: true,
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    [tex],
  );
  useEffect(
    () => () => {
      geo.dispose();
      mat.dispose();
      tex.dispose();
    },
    [geo, mat, tex],
  );
  const base = useMemo(() => new Color("#3a3128"), []);
  const points = useRef<Points>(null);

  useFrame((state) => {
    if (!points.current) return;
    const t = state.clock.elapsedTime;
    const pos = geo.attributes.position as BufferAttribute;
    const col = geo.attributes.color as BufferAttribute;
    const p = pos.array as Float32Array;
    const c = col.array as Float32Array;
    for (let i = 0; i < SMOKE; i++) {
      const life = (t * 0.2 + i / SMOKE) % 1;
      const curl = life * life;
      p[i * 3] = lampX + 0.03 * curl * Math.sin(life * 7 + t * 0.6 + i) + 0.025 * life * Math.sin(t * 0.3);
      p[i * 3 + 1] = CHIMNEY_TOP_Y + 0.02 + life * SMOKE_RISE;
      p[i * 3 + 2] = LAMP_Z + 0.03 * curl * Math.cos(life * 6 + t * 0.5 + i);
      const fade = Math.sin(Math.PI * life) * (1 - life);
      c[i * 3] = base.r * fade;
      c[i * 3 + 1] = base.g * fade;
      c[i * 3 + 2] = base.b * fade;
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
  });

  return <points ref={points} geometry={geo} material={mat} frustumCulled={false} />;
}

type Props = {
  /** The gas lamp's x on the desk. */
  lampX: number;
  /** Everything; otherwise (low-power or narrow screens) only the moths. */
  full: boolean;
};

/** The office after midnight on the last night of October. */
export function Kiroween({ lampX, full }: Props) {
  return (
    <>
      <Moths lampX={lampX} />
      {full ? (
        <>
          <Bat />
          <Cobweb />
          <Smoke lampX={lampX} />
        </>
      ) : null}
    </>
  );
}
