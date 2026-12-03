"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
  CapsuleGeometry,
  CatmullRomCurve3,
  Color,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Quaternion,
  TubeGeometry,
  Vector3,
} from "three";
import { WALL_Z, WINDOW, WINDOW_INSULATOR_TIE } from "./Atmosphere";
import { SPECTRAL, type SceneMaterials } from "./materials";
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
const TRAIL = 4; // head + 3 trailing instances
const INSTANCES = PULSES * TRAIL;
const TRAIL_COLOURS = [1, 0.6, 0.34, 0.16];
const TRAIL_SCALE = [1, 0.8, 0.62, 0.46];
/** World-space spacing of trail instances, before distance scaling. */
const TRAIL_GAP = 0.055;

const WIRE_SEGMENTS = 2400;
const WIRE_RADIAL = 6;
const WIRE_R_NEAR = 0.01;
const WIRE_R_FAR = 0.005;

type Pole = { position: Vector3; rotationY: number; insulator: Vector3 };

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
  const tube = useMemo(() => taperedTube(curve, length), [curve, length]);
  const capsule = useMemo(() => new CapsuleGeometry(0.02, 0.1, 4, 10), []);
  const pulseMat = useMemo(
    () => new MeshBasicMaterial({ color: new Color(SPECTRAL).multiplyScalar(4), toneMapped: false, fog: false }),
    [],
  );
  useEffect(() => () => tube.dispose(), [tube]);
  useEffect(
    () => () => {
      capsule.dispose();
      pulseMat.dispose();
    },
    [capsule, pulseMat],
  );

  const mesh = useRef<InstancedMesh>(null);
  // Preallocated state and scratch objects: nothing is allocated per frame.
  const state = useMemo(
    () => ({
      s: new Float32Array(PULSES), // distance travelled along the wire (world units)
      speed: new Float32Array(PULSES),
      active: new Uint8Array(PULSES),
      pos: new Vector3(),
      tan: new Vector3(),
      up: new Vector3(0, 1, 0),
      q: new Quaternion(),
      scale: new Vector3(),
      mat: new Matrix4(),
      zero: new Matrix4().makeScale(0, 0, 0),
    }),
    [],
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
  }, [state]);

  useFrame((_, delta) => {
    const im = mesh.current;
    if (!im) return;
    const dt = Math.min(delta, 0.1);
    const st = state;

    // Launch waiting pulses from the sounder end.
    for (let p = 0; p < PULSES && signals.pending > 0; p++) {
      if (st.active[p]) continue;
      st.active[p] = 1;
      st.s[p] = 0;
      st.speed[p] = 1.1 + Math.random() * 1.3;
      signals.pending--;
    }

    for (let p = 0; p < PULSES; p++) {
      const sp = st.s[p]!;
      if (st.active[p]) {
        // Unhurried across the office so it can be followed, then racing away into the night.
        st.s[p] = sp + st.speed[p]! * (1 + sp / 4) * dt;
        if (st.s[p]! >= length) st.active[p] = 0;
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
        curve.getPointAt(tk, st.pos);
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

    // Insulators brighten while the pipeline works.
    m.glass.emissiveIntensity = 0.08 + signals.glow * 0.9 + Math.min(signals.flare, 1) * 0.5;
  });

  return (
    <group>
      <mesh geometry={tube} material={m.wireCopper} castShadow />
      {poles.map((pole, i) => (
        <TelegraphPole key={i} m={m} pole={pole} />
      ))}
      <instancedMesh ref={mesh} args={[capsule, pulseMat, INSTANCES]} frustumCulled={false} />
    </group>
  );
}
