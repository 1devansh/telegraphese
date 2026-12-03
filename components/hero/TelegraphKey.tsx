"use client";

import { RoundedBox } from "@react-three/drei";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { Curve, Mesh, TubeGeometry, Vector3, type Group } from "three";
import type { SceneMaterials } from "./materials";
import { leverAngle, wireNow, type WireSignals } from "./useWireSignals";

const DOWN_ANGLE = -0.06;

/** A helix for the key's return spring. */
class Helix extends Curve<Vector3> {
  constructor(
    private readonly radius: number,
    private readonly height: number,
    private readonly turns: number,
  ) {
    super();
  }
  override getPoint(t: number, target = new Vector3()): Vector3 {
    const a = t * Math.PI * 2 * this.turns;
    return target.set(Math.cos(a) * this.radius, t * this.height, Math.sin(a) * this.radius);
  }
}

/** Marks every mesh under a group as casting and receiving shadows. */
export function useShadows(ref: RefObject<Group | null>) {
  useLayoutEffect(() => {
    ref.current?.traverse((o) => {
      if (o instanceof Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
  }, [ref]);
}

function KnurledNut({ m, position }: { m: SceneMaterials; position: [number, number, number] }) {
  return (
    <group position={position}>
      <mesh material={m.brass} position={[0, -0.03, 0]}>
        <cylinderGeometry args={[0.016, 0.018, 0.06, 16]} />
      </mesh>
      <mesh material={m.darkBrass} position={[0, 0.012, 0]}>
        <cylinderGeometry args={[0.03, 0.03, 0.026, 14]} />
      </mesh>
      <mesh material={m.brass} position={[0, 0.03, 0]}>
        <cylinderGeometry args={[0.008, 0.008, 0.02, 10]} />
      </mesh>
    </group>
  );
}

type Props = {
  m: SceneMaterials;
  signals: WireSignals;
  position: [number, number, number];
  rotationY: number;
  /** Event source element, for the pointer cursor. */
  cursorTarget: HTMLElement | null;
};

/** Straight telegraph key (~0.9 units long). The knob end faces the viewer. */
export function TelegraphKey({ m, signals, position, rotationY, cursorTarget }: Props) {
  const root = useRef<Group>(null);
  const lever = useRef<Group>(null);
  const hover = useRef(false);
  const anim = useRef({ seenChange: -1, down: false, from: 0, changedAt: 0, angle: 0 });
  useShadows(root);

  const spring = useMemo(() => new TubeGeometry(new Helix(0.018, 0.1, 7), 120, 0.0035, 6, false), []);
  useEffect(() => () => spring.dispose(), [spring]);

  useEffect(
    () => () => {
      if (cursorTarget) cursorTarget.style.cursor = "";
    },
    [cursorTarget],
  );

  useFrame((_, delta) => {
    const t = wireNow();
    const a = anim.current;
    if (signals.keyChangedAt !== a.seenChange) {
      a.seenChange = signals.keyChangedAt;
      a.down = signals.keyDown;
      a.from = a.angle;
      a.changedAt = t;
    }
    a.angle = leverAngle(a.down, t - a.changedAt, a.from, DOWN_ANGLE, 0.04, 0.09);
    if (lever.current) lever.current.rotation.x = a.angle;

    const target = hover.current ? 0.35 : 0;
    m.knob.emissiveIntensity += (target - m.knob.emissiveIntensity) * Math.min(1, delta * 10);
  });

  const over = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    hover.current = true;
    if (cursorTarget) cursorTarget.style.cursor = "pointer";
  };
  const out = () => {
    hover.current = false;
    if (cursorTarget) cursorTarget.style.cursor = "";
  };
  const tap = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    signals.tapHi();
  };

  return (
    <group ref={root} position={position} rotation={[0, rotationY, 0]} onClick={tap} onPointerOver={over} onPointerOut={out}>
      {/* Feet */}
      {[
        [-0.15, -0.4],
        [0.15, -0.4],
        [-0.15, 0.4],
        [0.15, 0.4],
      ].map(([x, z], i) => (
        <mesh key={i} material={m.darkBrass} position={[x, 0.006, z]}>
          <cylinderGeometry args={[0.022, 0.026, 0.012, 14]} />
        </mesh>
      ))}
      {/* Walnut base with an ebonite top plate */}
      <RoundedBox args={[0.38, 0.04, 0.94]} radius={0.012} smoothness={3} position={[0, 0.032, 0]} material={m.walnut} />
      <RoundedBox args={[0.32, 0.016, 0.86]} radius={0.006} smoothness={2} position={[0, 0.06, 0]} material={m.ebonite} />

      {/* Trunnion pillars and axle */}
      {[-0.075, 0.075].map((x) => (
        <group key={x} position={[x, 0.068, 0.05]}>
          <mesh material={m.brass} position={[0, 0.06, 0]}>
            <boxGeometry args={[0.03, 0.12, 0.05]} />
          </mesh>
          <mesh material={m.darkBrass} position={[0, 0.005, 0]}>
            <cylinderGeometry args={[0.03, 0.034, 0.012, 16]} />
          </mesh>
        </group>
      ))}
      <mesh material={m.darkBrass} position={[0, 0.17, 0.05]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.011, 0.011, 0.2, 12]} />
      </mesh>

      {/* Lever: pivots about the trunnion; knob end at -z (towards the viewer once rotated) */}
      <group ref={lever} position={[0, 0.17, 0.05]}>
        <mesh material={m.brass} position={[0, 0, -0.06]}>
          <boxGeometry args={[0.036, 0.024, 0.78]} />
        </mesh>
        <mesh material={m.brass} position={[0, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.022, 0.022, 0.05, 16]} />
        </mesh>
        {/* Knob */}
        <group position={[0, 0, -0.41]}>
          <mesh material={m.brass} position={[0, 0.025, 0]}>
            <cylinderGeometry args={[0.011, 0.013, 0.04, 12]} />
          </mesh>
          <mesh material={m.brass} position={[0, 0.047, 0]}>
            <cylinderGeometry args={[0.04, 0.04, 0.006, 24]} />
          </mesh>
          <mesh material={m.knob} position={[0, 0.068, 0]}>
            <cylinderGeometry args={[0.058, 0.054, 0.036, 32]} />
          </mesh>
          <mesh material={m.knob} position={[0, 0.086, 0]} scale={[1, 0.38, 1]}>
            <sphereGeometry args={[0.058, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />
          </mesh>
        </group>
        {/* Contact under the lever */}
        <mesh material={m.darkBrass} position={[0, -0.02, -0.27]}>
          <cylinderGeometry args={[0.01, 0.01, 0.016, 10]} />
        </mesh>
      </group>
      {/* Anvil contact on the base */}
      <mesh material={m.brass} position={[0, 0.085, -0.22]}>
        <cylinderGeometry args={[0.014, 0.018, 0.035, 12]} />
      </mesh>

      {/* Rear adjustment screw on a small bridge over the lever tail */}
      <group position={[0, 0.068, 0.3]}>
        {[-0.05, 0.05].map((x) => (
          <mesh key={x} material={m.brass} position={[x, 0.08, 0]}>
            <cylinderGeometry args={[0.01, 0.012, 0.16, 10]} />
          </mesh>
        ))}
        <mesh material={m.brass} position={[0, 0.165, 0]}>
          <boxGeometry args={[0.13, 0.016, 0.03]} />
        </mesh>
        <mesh material={m.darkBrass} position={[0, 0.17, 0]}>
          <cylinderGeometry args={[0.006, 0.006, 0.09, 8]} />
        </mesh>
        <mesh material={m.darkBrass} position={[0, 0.22, 0]}>
          <cylinderGeometry args={[0.02, 0.02, 0.018, 12]} />
        </mesh>
      </group>

      {/* Return spring between base and lever */}
      <mesh geometry={spring} material={m.darkBrass} position={[0, 0.068, 0.2]} />

      {/* Binding posts */}
      <KnurledNut m={m} position={[-0.115, 0.13, 0.4]} />
      <KnurledNut m={m} position={[0.115, 0.13, 0.4]} />
    </group>
  );
}
