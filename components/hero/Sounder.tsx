"use client";

import { RoundedBox } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { LatheGeometry, Vector2, type Group } from "three";
import type { SceneMaterials } from "./materials";
import { freeze, useMergeStatic } from "./mergeStatic";
import { useShadows } from "./TelegraphKey";
import { leverAngle, wireNow, type WireSignals } from "./useWireSignals";

/** Local position (in the sounder's frame) of the binding post the line wire leaves from. */
export const SOUNDER_WIRE_POST: readonly [number, number, number] = [0.2, 0.14, -0.15];

const DOWN_ANGLE = 0.05;
const DELAY = 0.02;
const STRIKE = 0.03;
const BOUNCE = 0.012;
const COIL_HEIGHT = 0.2;

/** Coil profile: a cylinder with fine ridges so it reads as wound wire. */
function coilGeometry(): LatheGeometry {
  const pts: Vector2[] = [new Vector2(0, 0), new Vector2(0.052, 0)];
  const ridges = 22;
  const steps = ridges * 4;
  for (let i = 0; i <= steps; i++) {
    const y = (i / steps) * COIL_HEIGHT;
    const r = 0.052 + 0.0035 * Math.abs(Math.sin((i / steps) * Math.PI * ridges));
    pts.push(new Vector2(r, y));
  }
  pts.push(new Vector2(0.052, COIL_HEIGHT), new Vector2(0, COIL_HEIGHT));
  return new LatheGeometry(pts, 40);
}

type Props = {
  m: SceneMaterials;
  signals: WireSignals;
  position: [number, number, number];
  rotationY: number;
};

/** The sounder: two coils, a yoke and an armature that clacks down 20ms after the key. */
export function Sounder({ m, signals, position, rotationY }: Props) {
  const root = useRef<Group>(null);
  const base = useRef<Group>(null);
  const armature = useRef<Group>(null);
  const armatureParts = useRef<Group>(null);
  const anim = useRef({ seenChange: -1, down: false, from: 0, changedAt: 0, angle: 0 });
  useShadows(root);
  useMergeStatic(base);
  useMergeStatic(armatureParts);
  useLayoutEffect(() => freeze(root.current), []);

  const coil = useMemo(coilGeometry, []);
  useEffect(() => () => coil.dispose(), [coil]);

  useFrame(() => {
    const t = wireNow();
    const a = anim.current;
    if (signals.keyChangedAt !== a.seenChange && t >= signals.keyChangedAt + DELAY) {
      a.seenChange = signals.keyChangedAt;
      a.down = signals.keyDown;
      a.from = a.angle;
      a.changedAt = t;
    }
    const since = t - a.changedAt;
    a.angle = leverAngle(a.down, since, a.from, DOWN_ANGLE, STRIKE, 0.09);
    // On the strike the armature rebounds off the coil cores once or twice before it settles.
    if (a.down && since > STRIKE) {
      const b = since - STRIKE;
      a.angle -= BOUNCE * Math.exp(-b * 38) * Math.abs(Math.sin(b * 75));
    }
    if (armature.current) armature.current.rotation.x = a.angle;
    // The brass catches the lamp on each click: a quick warm blip that fades.
    m.armatureBrass.emissiveIntensity = a.down ? 0.45 * Math.exp(-since * 14) : 0;
  });

  const top = 0.06;
  return (
    <group ref={root} position={position} rotation={[0, rotationY, 0]}>
      <group ref={base}>
        <RoundedBox args={[0.52, 0.06, 0.44]} radius={0.014} smoothness={3} position={[0, 0.03, 0]} material={m.walnut} />

        {/* Yoke and coils */}
        <mesh material={m.brass} position={[0, top + 0.012, 0]}>
          <boxGeometry args={[0.3, 0.024, 0.11]} />
        </mesh>
        {[-0.09, 0.09].map((x) => (
          <group key={x} position={[x, top + 0.024, 0]}>
            <mesh geometry={coil} material={m.copper} />
            <mesh material={m.brass} position={[0, 0.004, 0]}>
              <cylinderGeometry args={[0.064, 0.064, 0.008, 28]} />
            </mesh>
            <mesh material={m.brass} position={[0, COIL_HEIGHT + 0.005, 0]}>
              <cylinderGeometry args={[0.064, 0.064, 0.01, 28]} />
            </mesh>
            <mesh material={m.darkBrass} position={[0, COIL_HEIGHT + 0.016, 0]}>
              <cylinderGeometry args={[0.03, 0.03, 0.012, 16]} />
            </mesh>
          </group>
        ))}

        {/* Rear pillar holding the armature pivot */}
        {[-0.04, 0.04].map((x) => (
          <mesh key={x} material={m.brass} position={[x, top + 0.15, -0.17]}>
            <boxGeometry args={[0.018, 0.3, 0.04]} />
          </mesh>
        ))}
        <mesh material={m.darkBrass} position={[0, top + 0.29, -0.17]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.009, 0.009, 0.12, 10]} />
        </mesh>

        {/* Front stop post with its stop screw over the armature tip */}
        <group position={[0, top, 0.19]}>
          <mesh material={m.brass} position={[0.07, 0.19, 0]}>
            <cylinderGeometry args={[0.012, 0.014, 0.38, 12]} />
          </mesh>
          <mesh material={m.brass} position={[0.035, 0.37, 0]}>
            <boxGeometry args={[0.08, 0.018, 0.03]} />
          </mesh>
          <mesh material={m.darkBrass} position={[0, 0.355, 0]}>
            <cylinderGeometry args={[0.006, 0.006, 0.06, 8]} />
          </mesh>
          <mesh material={m.darkBrass} position={[0, 0.395, 0]}>
            <cylinderGeometry args={[0.018, 0.018, 0.016, 12]} />
          </mesh>
        </group>

        {/* Binding posts; the line wire leaves from the right one */}
        {[-0.2, 0.2].map((x) => (
          <group key={x} position={[x, top, -0.15]}>
            <mesh material={m.brass} position={[0, 0.03, 0]}>
              <cylinderGeometry args={[0.014, 0.016, 0.06, 14]} />
            </mesh>
            <mesh material={m.darkBrass} position={[0, 0.07, 0]}>
              <cylinderGeometry args={[0.026, 0.026, 0.022, 14]} />
            </mesh>
          </group>
        ))}
      </group>

      {/* Armature: lever arm and crossbar over the coils, pivoting at the rear */}
      <group ref={armature} position={[0, top + 0.29, -0.17]}>
        <group ref={armatureParts}>
          <mesh material={m.armatureBrass} position={[0, 0, 0.2]}>
            <boxGeometry args={[0.04, 0.028, 0.42]} />
          </mesh>
          <mesh material={m.armatureBrass} position={[0, -0.022, 0.17]}>
            <boxGeometry args={[0.27, 0.022, 0.05]} />
          </mesh>
          <mesh material={m.armatureBrass} position={[0, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.018, 0.018, 0.06, 14]} />
          </mesh>
        </group>
      </group>
    </group>
  );
}
