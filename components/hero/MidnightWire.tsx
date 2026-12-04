"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  BufferAttribute,
  CapsuleGeometry,
  CatmullRomCurve3,
  Color,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  OctahedronGeometry,
  Quaternion,
  TubeGeometry,
  Vector3,
  type Group,
} from "three";
import { WALL_Z, WINDOW, WINDOW_INSULATOR_TIE } from "./Atmosphere";
import { SPECTRAL, type SceneMaterials } from "./materials";
import { useMergeStatic } from "./mergeStatic";
import type { WireSignals } from "./useWireSignals";

const GROUND_Y = -1.8;
const ARM_Y = 2.0;
const POLE_TOP = ARM_Y + 0.25;
const INSULATOR_X = 0.32;
/** Insulator tops sit this far above the cross-arm. */
const TIE_ABOVE_ARM = 0.17;

/**
 * Pole positions (x, z). Chosen so every pole is seen through the window from the desktop
 * camera, receding from the upper right of the window towards the horizon.
 */
const POLE_XZ: ReadonlyArray<readonly [number, number]> = [
  [7.0, -9],
  [10.95, -17],
  [14.55, -25],
  [18.1, -33],
  [21.6, -41],
  [25.05, -49],
  [28.5, -57],
];

const PULSES = 48;
const TRAIL = 6; // head + 5 trailing instances, fading out
const INSTANCES = PULSES * TRAIL;
const TRAIL_COLOURS = [1, 0.62, 0.38, 0.22, 0.12, 0.06];
const TRAIL_SCALE = [1, 0.84, 0.7, 0.58, 0.48, 0.4];
/** A ghost pulse is paler and fainter than live current (per-channel tint on the spectral). */
const GHOST_TINT = [0.95, 0.27, 0.3] as const;
const GHOST_SPEED = 0.5;

/** Line sway: a slow swing, largest mid-span, zero at every insulator. */
const SWAY_RATE = 0.6;
const SWAY_INDOOR = 0.003;
const SWAY_OUTDOOR = 0.004;
const SWAY_MAX = 0.045;
const SWAY_DIR = new Vector3(0.85, 0.4, 0.35).normalize();
const GLINT_DECAY = 7;
/** World-space spacing of trail instances, before distance scaling. */
const TRAIL_GAP = 0.055;

const WIRE_SEGMENTS = 2400;
const WIRE_RADIAL = 6;
const WIRE_R_NEAR = 0.01;
const WIRE_R_FAR = 0.005;

type Pole = { position: Vector3; rotationY: number; insulator: Vector3 };

/** Arc length along the curve of the sample nearest to `p`. */
function arcLengthNear(curve: CatmullRomCurve3, length: number, p: Vector3, samples: number): number {
  const q = new Vector3();
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i <= samples; i++) {
    curve.getPointAt(i / samples, q);
    const d = q.distanceToSquared(p);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return (best / samples) * length;
}

/**
 * Where the wire is held (the sounder post, the window insulator, each pole insulator), as
 * arc lengths, and the sway weight and phase of every tube ring between them.
 */
function swayLayout(curve: CatmullRomCurve3, length: number, poles: Pole[]) {
  const ties = [new Vector3(...WINDOW_INSULATOR_TIE), ...poles.map((p) => p.insulator)];
  const glints = ties.map((p) => arcLengthNear(curve, length, p, WIRE_SEGMENTS));
  const anchors = [0, ...glints];
  const rings = WIRE_SEGMENTS + 1;
  const weight = new Float32Array(rings);
  const phase = new Float32Array(rings);
  for (let i = 0; i < rings; i++) {
    const s = (i / WIRE_SEGMENTS) * length;
    let span = anchors.length - 1;
    for (let k = 1; k < anchors.length; k++) {
      if (s <= anchors[k]!) {
        span = k - 1;
        break;
      }
    }
    const a = anchors[span]!;
    const b = span + 1 < anchors.length ? anchors[span + 1]! : length;
    const len = Math.max(1e-3, b - a);
    const u = Math.min(1, Math.max(0, (s - a) / len));
    const amp = Math.min(SWAY_MAX, (span === 0 ? SWAY_INDOOR : SWAY_OUTDOOR) * len);
    weight[i] = amp * Math.sin(Math.PI * u);
    phase[i] = span * 1.3;
  }
  return { ties, glints, weight, phase };
}

function layoutPoles(): Pole[] {
  const poles: Pole[] = POLE_XZ.map(([x, z]) => ({ position: new Vector3(x, GROUND_Y, z), rotationY: 0, insulator: new Vector3() }));
  const up = new Vector3(0, 1, 0);
  for (let i = 0; i < poles.length; i++) {
    const p = poles[i]!;
    const prev = poles[Math.max(0, i - 1)]!.position;
    const next = poles[Math.min(poles.length - 1, i + 1)]!.position;
    // The cross-arm sits perpendicular to the line direction.
    p.rotationY = Math.atan2(next.x - prev.x, next.z - prev.z) + Math.PI / 2;
    const arm = new Vector3(-INSULATOR_X, 0, 0).applyAxisAngle(up, p.rotationY);
    p.insulator.set(p.position.x + arm.x, ARM_Y + TIE_ABOVE_ARM, p.position.z + arm.z);
  }
  return poles;
}

function sagged(a: Vector3, b: Vector3, out: Vector3[], sagPerUnit: number) {
  const sag = sagPerUnit * a.distanceTo(b);
  out.push(new Vector3().lerpVectors(a, b, 0.25).add(new Vector3(0, -sag * 0.75, 0)));
  out.push(new Vector3().lerpVectors(a, b, 0.5).add(new Vector3(0, -sag, 0)));
  out.push(new Vector3().lerpVectors(a, b, 0.75).add(new Vector3(0, -sag * 0.75, 0)));
  out.push(b.clone());
}

/**
 * Wire path: up from the sounder's binding post, across to the porcelain insulator on the
 * window frame, out through the lower-left pane, then pole to pole with catenary sag.
 */
function wireCurve(start: Vector3, poles: Pole[]): CatmullRomCurve3 {
  const tie = new Vector3(...WINDOW_INSULATOR_TIE);
  const pts: Vector3[] = [
    start.clone(),
    start.clone().add(new Vector3(0, 0.09, -0.03)),
    new Vector3().lerpVectors(start, tie, 0.3).add(new Vector3(0, 0.1, 0)),
    new Vector3().lerpVectors(start, tie, 0.65).add(new Vector3(0, 0.06, 0)),
    tie.clone(),
    new Vector3(WINDOW.x0 + 0.14, tie.y + 0.01, WALL_Z - 0.03),
    new Vector3(WINDOW.x0 + 0.4, tie.y + 0.06, WALL_Z - 0.6),
  ];
  sagged(pts[pts.length - 1]!, poles[0]!.insulator, pts, 0.03);
  for (let i = 1; i < poles.length; i++) sagged(poles[i - 1]!.insulator, poles[i]!.insulator, pts, 0.04);
  const curve = new CatmullRomCurve3(pts, false, "centripetal");
  curve.arcLengthDivisions = 3000; // even spacing for getPointAt over a long, uneven path
  return curve;
}

/** Tube along the curve whose radius tapers from WIRE_R_NEAR at the sounder to WIRE_R_FAR. */
function taperedTube(curve: CatmullRomCurve3, length: number): TubeGeometry {
  const tube = new TubeGeometry(curve, WIRE_SEGMENTS, WIRE_R_NEAR, WIRE_RADIAL, false);
  const pos = tube.attributes.position!;
  const nor = tube.attributes.normal!;
  const ring = WIRE_RADIAL + 1;
  for (let i = 0; i <= WIRE_SEGMENTS; i++) {
    const s = (i / WIRE_SEGMENTS) * length;
    const r = Math.max(WIRE_R_FAR, WIRE_R_NEAR - 0.0012 * s);
    const k = r - WIRE_R_NEAR;
    for (let j = 0; j < ring; j++) {
      const v = i * ring + j;
      pos.setXYZ(v, pos.getX(v) + nor.getX(v) * k, pos.getY(v) + nor.getY(v) * k, pos.getZ(v) + nor.getZ(v) * k);
    }
  }
  pos.needsUpdate = true;
  tube.computeBoundingSphere();
  return tube;
}

function TelegraphPole({ m, pole }: { m: SceneMaterials; pole: Pole }) {
  const height = POLE_TOP - GROUND_Y;
  return (
    <group position={[pole.position.x, 0, pole.position.z]} rotation={[0, pole.rotationY, 0]}>
      <mesh material={m.poleWood} position={[0, GROUND_Y + height / 2, 0]}>
        <cylinderGeometry args={[0.05, 0.075, height, 10]} />
      </mesh>
      <mesh material={m.poleWood} position={[0, ARM_Y, 0]}>
        <boxGeometry args={[0.95, 0.07, 0.08]} />
      </mesh>
      {[-INSULATOR_X, INSULATOR_X].map((x) => (
        <group key={x} position={[x, ARM_Y + 0.035, 0]}>
          <mesh material={m.poleWood} position={[0, 0.03, 0]}>
            <cylinderGeometry args={[0.01, 0.01, 0.06, 6]} />
          </mesh>
          <mesh material={m.glass} position={[0, 0.08, 0]}>
            <cylinderGeometry args={[0.03, 0.045, 0.09, 14]} />
          </mesh>
          <mesh material={m.glass} position={[0, 0.125, 0]}>
            <sphereGeometry args={[0.03, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

type Props = { m: SceneMaterials; signals: WireSignals; start: Vector3 };

/** The line wire out of the window, its poles, and the spectral pulses that race along it. */
export function MidnightWire({ m, signals, start }: Props) {
  const poles = useMemo(layoutPoles, []);
  const curve = useMemo(() => wireCurve(start, poles), [start, poles]);
  const length = useMemo(() => curve.getLength(), [curve]);
  const sway = useMemo(() => swayLayout(curve, length, poles), [curve, length, poles]);
  const tube = useMemo(() => {
    const t = taperedTube(curve, length);
    const ring = WIRE_RADIAL + 1;
    const data = new Float32Array(t.attributes.position!.count * 2);
    for (let v = 0; v < data.length / 2; v++) {
      const i = Math.floor(v / ring);
      data[v * 2] = sway.weight[i] ?? 0;
      data[v * 2 + 1] = sway.phase[i] ?? 0;
    }
    t.setAttribute("aSway", new BufferAttribute(data, 2));
    return t;
  }, [curve, length, sway]);
  // The line's own copper, swayed in the vertex shader (one uniform per frame, no re-upload).
  const swayTime = useMemo(() => ({ value: 0 }), []);
  const wireMat = useMemo(() => {
    const mat = m.wireCopper.clone();
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uSwayTime = swayTime;
      shader.uniforms.uSwayDir = { value: SWAY_DIR };
      shader.vertexShader =
        "attribute vec2 aSway;\nuniform float uSwayTime;\nuniform vec3 uSwayDir;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>\ntransformed += uSwayDir * (aSway.x * sin(uSwayTime * ${SWAY_RATE.toFixed(2)} + aSway.y));`,
        );
    };
    mat.customProgramCacheKey = () => "line-wire-sway";
    return mat;
  }, [m.wireCopper, swayTime]);
  const capsule = useMemo(() => new CapsuleGeometry(0.02, 0.1, 4, 10), []);
  const pulseMat = useMemo(
    () => new MeshBasicMaterial({ color: new Color(SPECTRAL).multiplyScalar(4), toneMapped: false, fog: false }),
    [],
  );
  const glintGeo = useMemo(() => new OctahedronGeometry(1, 0), []);
  const glintMat = useMemo(
    () =>
      new MeshBasicMaterial({
        color: new Color(SPECTRAL).multiplyScalar(3),
        toneMapped: false,
        fog: false,
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    [],
  );
  useEffect(() => () => tube.dispose(), [tube]);
  useEffect(() => () => wireMat.dispose(), [wireMat]);
  useEffect(
    () => () => {
      capsule.dispose();
      pulseMat.dispose();
      glintGeo.dispose();
      glintMat.dispose();
    },
    [capsule, pulseMat, glintGeo, glintMat],
  );

  const mesh = useRef<InstancedMesh>(null);
  const glintMesh = useRef<InstancedMesh>(null);
  const poleParts = useRef<Group>(null);
  useMergeStatic(poleParts);
  // Preallocated state and scratch objects: nothing is allocated per frame.
  const state = useMemo(
    () => ({
      s: new Float32Array(PULSES), // distance travelled along the wire (world units)
      speed: new Float32Array(PULSES),
      active: new Uint8Array(PULSES),
      ghost: new Uint8Array(PULSES),
      /** Per-pulse trail tint currently uploaded: 0 live, 1 ghost. */
      tint: new Uint8Array(PULSES),
      glint: new Float32Array(sway.glints.length),
      colour: new Color(),
      pos: new Vector3(),
      tan: new Vector3(),
      up: new Vector3(0, 1, 0),
      q: new Quaternion(),
      scale: new Vector3(),
      mat: new Matrix4(),
      zero: new Matrix4().makeScale(0, 0, 0),
    }),
    [sway],
  );

  useLayoutEffect(() => {
    const im = mesh.current;
    if (!im) return;
    const c = new Color();
    for (let p = 0; p < PULSES; p++) {
      for (let k = 0; k < TRAIL; k++) {
        const i = p * TRAIL + k;
        im.setMatrixAt(i, state.zero);
        im.setColorAt(i, c.setScalar(TRAIL_COLOURS[k]!));
      }
    }
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    const gm = glintMesh.current;
    if (gm) {
      for (let g = 0; g < sway.glints.length; g++) gm.setMatrixAt(g, state.zero);
      gm.instanceMatrix.needsUpdate = true;
    }
  }, [state, sway]);

  /** Swayed position of the wire at arc fraction `tk`, written into `out`. */
  const swayed = (tk: number, time: number, out: Vector3) => {
    curve.getPointAt(tk, out);
    const i = Math.round(tk * WIRE_SEGMENTS);
    const w = sway.weight[i] ?? 0;
    if (w > 0) out.addScaledVector(SWAY_DIR, w * Math.sin(time * SWAY_RATE + (sway.phase[i] ?? 0)));
    return out;
  };

  /** Uploads a pulse's trail colours (live or ghost) when its kind changes. */
  const tintPulse = (im: InstancedMesh, p: number, ghost: number) => {
    const st = state;
    if (st.tint[p] === ghost) return;
    st.tint[p] = ghost;
    for (let k = 0; k < TRAIL; k++) {
      const c = TRAIL_COLOURS[k]!;
      if (ghost) st.colour.setRGB(GHOST_TINT[0] * c, GHOST_TINT[1] * c, GHOST_TINT[2] * c);
      else st.colour.setScalar(c);
      im.setColorAt(p * TRAIL + k, st.colour);
    }
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  };

  useFrame((frameState, delta) => {
    const im = mesh.current;
    if (!im) return;
    const dt = Math.min(delta, 0.1);
    const st = state;
    const time = frameState.clock.elapsedTime;
    swayTime.value = time;

    // Launch waiting pulses from the sounder end; a ghost first, if one is due.
    for (let p = 0; p < PULSES && (signals.pending > 0 || signals.ghosts > 0); p++) {
      if (st.active[p]) continue;
      const ghost = signals.ghosts > 0 ? 1 : 0;
      st.active[p] = 1;
      st.ghost[p] = ghost;
      st.s[p] = 0;
      st.speed[p] = ghost ? GHOST_SPEED : 1.1 + Math.random() * 1.3;
      tintPulse(im, p, ghost);
      if (ghost) signals.ghosts--;
      else signals.pending--;
    }

    for (let p = 0; p < PULSES; p++) {
      const sp = st.s[p]!;
      if (st.active[p]) {
        // Unhurried across the office so it can be followed, then racing away into the night.
        // A ghost drifts: under half the speed of live current all the way out.
        const ghost = st.ghost[p]!;
        st.s[p] = sp + st.speed[p]! * (1 + sp / (ghost ? 5 : 4)) * dt;
        const sn = st.s[p]!;
        // Each insulator the pulse passes throws a brief glint.
        for (let g = 0; g < sway.glints.length; g++) {
          const a = sway.glints[g]!;
          if (sp < a && sn >= a) st.glint[g] = Math.max(st.glint[g]!, ghost ? 0.5 : 1);
        }
        if (sn >= length) st.active[p] = 0;
      }
      const s = st.s[p]!;
      const grow = 1 + s * 0.06; // keeps distant pulses visible
      for (let k = 0; k < TRAIL; k++) {
        const i = p * TRAIL + k;
        const sk = s - k * TRAIL_GAP * grow * (1 + s / 8);
        if (!st.active[p] || sk < 0) {
          im.setMatrixAt(i, st.zero);
          continue;
        }
        const tk = sk / length;
        swayed(tk, time, st.pos);
        curve.getTangentAt(tk, st.tan);
        st.q.setFromUnitVectors(st.up, st.tan);
        const fade = tk > 0.95 ? (1 - tk) / 0.05 : 1;
        const sc = grow * TRAIL_SCALE[k]! * fade;
        st.scale.set(sc, sc * (1 + k * 0.2), sc);
        st.mat.compose(st.pos, st.q, st.scale);
        im.setMatrixAt(i, st.mat);
      }
    }
    im.instanceMatrix.needsUpdate = true;

    const gm = glintMesh.current;
    if (gm) {
      let changed = false;
      for (let g = 0; g < sway.glints.length; g++) {
        const v = st.glint[g]!;
        if (v <= 0) continue;
        const next = v * Math.exp(-dt * GLINT_DECAY);
        st.glint[g] = next < 0.02 ? 0 : next;
        changed = true;
        if (st.glint[g] === 0) {
          gm.setMatrixAt(g, st.zero);
          continue;
        }
        const tie = sway.ties[g]!;
        const grow = 1 + sway.glints[g]! * 0.06;
        const sc = 0.03 * grow * st.glint[g]!;
        st.pos.copy(tie);
        st.q.identity();
        st.scale.set(sc * 2.4, sc * 0.7, sc * 2.4);
        st.mat.compose(st.pos, st.q, st.scale);
        gm.setMatrixAt(g, st.mat);
      }
      if (changed) gm.instanceMatrix.needsUpdate = true;
    }

    // Insulators brighten while the pipeline works.
    m.glass.emissiveIntensity = 0.08 + signals.glow * 0.9 + Math.min(signals.flare, 1) * 0.5;
  });

  return (
    <group matrixAutoUpdate={false}>
      <mesh geometry={tube} material={wireMat} castShadow matrixAutoUpdate={false} />
      <group ref={poleParts}>
        {poles.map((pole, i) => (
          <TelegraphPole key={i} m={m} pole={pole} />
        ))}
      </group>
      <instancedMesh ref={mesh} args={[capsule, pulseMat, INSTANCES]} frustumCulled={false} />
      <instancedMesh ref={glintMesh} args={[glintGeo, glintMat, sway.glints.length]} frustumCulled={false} renderOrder={3} />
    </group>
  );
}
