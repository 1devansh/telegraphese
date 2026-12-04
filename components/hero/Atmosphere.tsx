"use client";

import { Environment, Lightformer, Sparkles } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  AdditiveBlending,
  BackSide,
  CanvasTexture,
  Color,
  LatheGeometry,
  MeshBasicMaterial,
  Object3D,
  ShaderMaterial,
  SpriteMaterial,
  Vector2,
  type Group,
  type Mesh,
  type PointLight,
} from "three";
import { CHIMNEY_GAIN, GAS, SPECTRAL, type SceneMaterials } from "./materials";
import { freeze, useMergeStatic } from "./mergeStatic";
import { wireNow, type WireSignals } from "./useWireSignals";

/** Front face of the office's back wall. */
export const WALL_Z = -2.6;
/** The window opening in the back wall (right of centre). 2 columns x 3 rows of panes. */
export const WINDOW = { x0: 2.7, x1: 3.9, y0: 0.32, y1: 2.12 } as const;
/** Where the line wire is tied off on the window frame's porcelain insulator. */
export const WINDOW_INSULATOR_TIE: readonly [number, number, number] = [WINDOW.x0, WINDOW.y0 + 0.5, WALL_Z + 0.2];
const WAINSCOT_TOP = 0.22;

/** The desk lamp stands at the far left of the desk (x is chosen per aspect ratio by the scene). */
export const LAMP_Z = 0.8;
export const FLAME_Y = 0.53;
/** Top of the lamp's glass chimney, above the desk. */
export const CHIMNEY_TOP_Y = 0.755;
/** The moon, seen through the window. */
export const MOON_POS: readonly [number, number, number] = [54, 7.7, -110];
export const MOON_ROT_Y = -0.44;
const FLAME_SCALE = [0.016, 0.042, 0.016] as const;
const WASH_INTENSITY = 0.58;
/** How far the lamp-light dust drifts away from the pointer (world units). */
const DUST_SHY = [0.12, 0.06] as const;

const SKY_VERTEX = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uHorizon;
  uniform vec3 uZenith;
  uniform vec3 uGround;
  uniform float uTime;
  varying vec3 vDir;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
    return v;
  }

  void main() {
    float h = clamp(vDir.y, -1.0, 1.0);
    // Continuous at the horizon: sky above, misty ground falling into darkness below.
    vec3 above = mix(uHorizon, uZenith, smoothstep(0.0, 0.45, h));
    vec3 below = mix(uGround, uHorizon, smoothstep(-0.2, 0.0, h));
    vec3 col = h >= 0.0 ? above : below;
    col += vec3(0.035, 0.03, 0.026) * exp(-abs(h) * 28.0);
    // Faint drifting clouds, strongest just above the horizon.
    vec2 uv = vDir.xz / (abs(vDir.y) + 0.22) * 1.6 + vec2(uTime * 0.004, 0.0);
    float c = smoothstep(0.5, 0.85, fbm(uv));
    float band = smoothstep(0.0, 0.05, h) * (1.0 - smoothstep(0.1, 0.6, h));
    col += vec3(0.075, 0.07, 0.08) * c * band;
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Soft round glow for the moon's halo. */
function haloTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(255,255,255,0.9)");
    g.addColorStop(0.25, "rgba(255,255,255,0.35)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  return new CanvasTexture(canvas);
}

/** Lamp chimney profile: a bulb over the burner narrowing to a tall neck. */
function chimneyGeometry(): LatheGeometry {
  const pts = [
    [0.04, 0],
    [0.058, 0.04],
    [0.066, 0.08],
    [0.058, 0.13],
    [0.04, 0.18],
    [0.034, 0.24],
    [0.036, 0.3],
  ].map(([r, y]) => new Vector2(r, y));
  return new LatheGeometry(pts, 32);
}

/** A brass table lamp standing on the desk: base, stem, font, burner and glass chimney. */
function DeskLamp({ m, chimney, x, flame }: { m: SceneMaterials; chimney: LatheGeometry; x: number; flame: RefObject<Mesh | null> }) {
  const parts = useRef<Group>(null);
  useMergeStatic(parts);
  return (
    <group position={[x, 0, LAMP_Z]}>
      <group ref={parts}>
        <mesh material={m.brass} position={[0, 0.015, 0]}>
          <cylinderGeometry args={[0.13, 0.15, 0.03, 40]} />
        </mesh>
        <mesh material={m.brass} position={[0, 0.03, 0]} scale={[1, 0.35, 1]}>
          <sphereGeometry args={[0.11, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
        </mesh>
        <mesh material={m.brass} position={[0, 0.17, 0]} castShadow>
          <cylinderGeometry args={[0.018, 0.026, 0.24, 16]} />
        </mesh>
        <mesh material={m.darkBrass} position={[0, 0.16, 0]}>
          <torusGeometry args={[0.028, 0.01, 8, 24]} />
        </mesh>
        {/* The font and burner shade the desk directly under the flame, as a real lamp does. */}
        <mesh material={m.brass} position={[0, 0.34, 0]} scale={[1, 0.75, 1]} castShadow>
          <sphereGeometry args={[0.085, 32, 16]} />
        </mesh>
        <mesh material={m.darkBrass} position={[0, 0.425, 0]} castShadow>
          <cylinderGeometry args={[0.042, 0.05, 0.05, 20]} />
        </mesh>
        <mesh material={m.darkBrass} position={[0, 0.452, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.05, 0.006, 6, 28]} />
        </mesh>
      </group>
      <mesh ref={flame} material={m.flame} position={[0, FLAME_Y, 0]} scale={FLAME_SCALE}>
        <sphereGeometry args={[1, 12, 10]} />
      </mesh>
      <mesh geometry={chimney} material={m.chimney} position={[0, 0.455, 0]} />
    </group>
  );
}

/** Back wall: walnut wainscot below, dark plaster above, with a window opening. */
function OfficeWall({ m }: { m: SceneMaterials }) {
  const { x0, x1, y0, y1 } = WINDOW;
  const d = 0.12;
  const z = WALL_Z - d / 2;
  const left = -14;
  const right = 16;
  const top = 9;
  const bottom = WAINSCOT_TOP;
  const plaster: Array<[number, number, number, number]> = [
    // [xMin, xMax, yMin, yMax]
    [left, x0, bottom, top],
    [x1, right, bottom, top],
    [x0, x1, y1, top],
    [x0, x1, bottom, y0],
  ];
  const panels: number[] = [];
  for (let x = left + 0.6; x < right; x += 0.9) panels.push(x);

  const h = y1 - y0;
  const xc = (x0 + x1) / 2;
  const f = 0.1; // frame member width
  const fz = WALL_Z + 0.05;
  const parts = useRef<Group>(null);
  useMergeStatic(parts);
  return (
    <group matrixAutoUpdate={false}>
      <group ref={parts}>
        {plaster.map(([a, b, c, e], i) => (
          <mesh key={i} material={m.plaster} position={[(a + b) / 2, (c + e) / 2, z]} receiveShadow>
            <boxGeometry args={[b - a, e - c, d]} />
          </mesh>
        ))}
        {/* Wainscot with raised panels and a chair rail */}
        <mesh material={m.wainscot} position={[(left + right) / 2, (WAINSCOT_TOP - 3) / 2, z + 0.02]} receiveShadow>
          <boxGeometry args={[right - left, WAINSCOT_TOP + 3, d]} />
        </mesh>
        {panels.map((x) => (
          <mesh key={x} material={m.wainscot} position={[x, -0.25, WALL_Z + 0.032]} receiveShadow>
            <boxGeometry args={[0.7, 0.62, 0.025]} />
          </mesh>
        ))}
        <mesh material={m.frameWood} position={[(left + right) / 2, WAINSCOT_TOP, WALL_Z + 0.05]} receiveShadow>
          <boxGeometry args={[right - left, 0.05, 0.06]} />
        </mesh>

        {/* Window frame: jambs, head, sill, a mullion and two muntins (2 x 3 panes) */}
        <mesh material={m.frameWood} position={[x0 - f / 2 + 0.02, (y0 + y1) / 2, fz]} receiveShadow>
          <boxGeometry args={[f, h + 2 * f, 0.18]} />
        </mesh>
        <mesh material={m.frameWood} position={[x1 + f / 2 - 0.02, (y0 + y1) / 2, fz]} receiveShadow>
          <boxGeometry args={[f, h + 2 * f, 0.18]} />
        </mesh>
        <mesh material={m.frameWood} position={[xc, y1 + f / 2 - 0.02, fz]} receiveShadow>
          <boxGeometry args={[x1 - x0 + 2 * f, f, 0.18]} />
        </mesh>
        <mesh material={m.frameWood} position={[xc, y0 - 0.03, WALL_Z + 0.1]} receiveShadow>
          <boxGeometry args={[x1 - x0 + 3 * f, 0.07, 0.28]} />
        </mesh>
        <mesh material={m.frameWood} position={[xc, (y0 + y1) / 2, WALL_Z - 0.02]}>
          <boxGeometry args={[0.035, h, 0.05]} />
        </mesh>
        {[1, 2].map((k) => (
          <mesh key={k} material={m.frameWood} position={[xc, y0 + (h * k) / 3, WALL_Z - 0.02]}>
            <boxGeometry args={[x1 - x0, 0.035, 0.05]} />
          </mesh>
        ))}
        {/* Porcelain insulator on a bracket on the left jamb, where the line wire is tied off */}
        <group position={[WINDOW_INSULATOR_TIE[0], WINDOW_INSULATOR_TIE[1] - 0.075, WINDOW_INSULATOR_TIE[2]]}>
          <mesh material={m.darkBrass} position={[0, -0.01, -0.07]}>
            <boxGeometry args={[0.02, 0.02, 0.14]} />
          </mesh>
          <mesh material={m.porcelain} position={[0, 0.035, 0]}>
            <cylinderGeometry args={[0.022, 0.03, 0.06, 16]} />
          </mesh>
          <mesh material={m.porcelain} position={[0, 0.065, 0]} scale={[1, 0.6, 1]}>
            <sphereGeometry args={[0.022, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
          </mesh>
        </group>
      </group>
      <mesh material={m.windowGlass} position={[xc, (y0 + y1) / 2, WALL_Z - 0.03]} renderOrder={2}>
        <planeGeometry args={[x1 - x0, h]} />
      </mesh>
    </group>
  );
}

/** Banker's lamp just right of the sounder: the warm key light from above-right. */
const BANKER: [number, number, number] = [3.45, 0, -0.5];
const BANKER_BULB_Y = 0.43;
/** Where the banker's lamp aims: between the key and the sounder. */
const BANKER_TARGET: [number, number, number] = [2.3, 0.05, 0.45];

function BankersLamp({ m, shadowSize }: { m: SceneMaterials; shadowSize: number }) {
  const [target] = useState(() => new Object3D());
  const root = useRef<Group>(null);
  const parts = useRef<Group>(null);
  useMergeStatic(parts);
  useLayoutEffect(() => freeze(root.current), []);
  const shadeR = 0.09;
  const shadeLen = 0.36;
  return (
    <>
      <primitive object={target} position={BANKER_TARGET} />
      <group ref={root} position={BANKER} rotation={[0, 0.5, 0]}>
        <group ref={parts}>
          <mesh material={m.brass} position={[0, 0.016, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.1, 0.115, 0.032, 36]} />
          </mesh>
          <mesh material={m.brass} position={[0, 0.034, 0]} scale={[1, 0.3, 1]} castShadow>
            <sphereGeometry args={[0.08, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
          </mesh>
          <mesh material={m.brass} position={[0, 0.22, 0]} castShadow>
            <cylinderGeometry args={[0.011, 0.014, 0.36, 14]} />
          </mesh>
          {/* Harp holding the shade */}
          <mesh material={m.darkBrass} position={[0, BANKER_BULB_Y + 0.02, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.007, 0.007, shadeLen - 0.04, 8]} />
          </mesh>
          {/* Green glass shade: a half-cylinder trough, open underneath */}
          <group position={[0, BANKER_BULB_Y, 0]}>
            <mesh material={m.bankerShade} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[shadeR, shadeR, shadeLen, 32, 1, true, 0, Math.PI]} />
            </mesh>
            {/* Lit underside: the inside of the trough, seen from below */}
            <mesh rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[shadeR - 0.004, shadeR - 0.004, shadeLen - 0.004, 32, 1, true, 0, Math.PI]} />
              <meshBasicMaterial color="#f2b770" side={BackSide} toneMapped={false} />
            </mesh>
            {[-1, 1].map((s) => (
              <mesh key={s} material={m.bankerShade} position={[(s * shadeLen) / 2, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
                <circleGeometry args={[shadeR, 24, 0, Math.PI]} />
              </mesh>
            ))}
            <mesh material={m.bankerGlow} position={[0, 0.01, 0]} scale={[2.6, 1, 1]}>
              <sphereGeometry args={[0.022, 16, 10]} />
            </mesh>
          </group>
          {/* Pull chain */}
          <mesh material={m.darkBrass} position={[0.07, BANKER_BULB_Y - 0.07, 0.05]}>
            <cylinderGeometry args={[0.0025, 0.0025, 0.1, 4]} />
          </mesh>
        </group>
      </group>
      {/* The warm key light, aimed down-left onto the instruments and slips */}
      <spotLight
        position={[BANKER[0], BANKER_BULB_Y - 0.02, BANKER[2]]}
        target={target}
        color="#ffcf8a"
        intensity={6}
        angle={0.85}
        penumbra={0.65}
        distance={0}
        decay={2}
        castShadow
        shadow-mapSize-width={shadowSize}
        shadow-mapSize-height={shadowSize}
        shadow-bias={-0.0012}
        shadow-radius={3}
        shadow-camera-near={0.05}
      />
    </>
  );
}

type Props = {
  m: SceneMaterials;
  signals: WireSignals;
  lowPower: boolean;
  narrow: boolean;
  /** Lamp x on the desk, so it stands at the frame's left edge whatever the aspect ratio. */
  lampX: number;
  /** Multiplier on the drifting mote counts (lower on the cheapest quality tier). */
  sparkleScale?: number;
  /** Shadow map size of the banker's lamp spot (the only shadow-casting light). */
  shadowSize?: number;
};

/** The room (back wall, window, desk lamp), the night seen through the window, and the lights. */
export function Atmosphere({ m, signals, lowPower, narrow, lampX, sparkleScale = 1, shadowSize = 1024 }: Props) {
  const lamp = useRef<PointLight>(null);
  const wash = useRef<PointLight>(null);
  const flame = useRef<Mesh>(null);
  const dust = useRef<Group>(null);
  const moon = useRef<Group>(null);
  // Mouse position (-1..1 across the window); touch drags scroll the page and are ignored.
  const pointer = useRef({ x: 0, y: 0 });
  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      pointer.current.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.current.y = (e.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => window.removeEventListener("pointermove", move);
  }, []);
  useLayoutEffect(() => freeze(moon.current), []);

  const sky = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
        uniforms: {
          uHorizon: { value: new Color("#2a1d14") },
          uZenith: { value: new Color("#07080c") },
          uGround: { value: new Color("#0b0907") },
          uTime: { value: 0 },
        },
        side: BackSide,
        depthWrite: false,
        fog: false,
      }),
    [],
  );
  const moonMat = useMemo(
    () => new MeshBasicMaterial({ color: new Color("#f4ecd8").multiplyScalar(1.5), toneMapped: false, fog: false }),
    [],
  );
  const halo = useMemo(haloTexture, []);
  const haloMat = useMemo(
    () =>
      new SpriteMaterial({
        map: halo,
        color: "#cfd8e0",
        transparent: true,
        opacity: 0.35,
        blending: AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    [halo],
  );
  const chimney = useMemo(chimneyGeometry, []);
  useEffect(
    () => () => {
      sky.dispose();
      moonMat.dispose();
      haloMat.dispose();
      halo.dispose();
      chimney.dispose();
    },
    [sky, moonMat, haloMat, halo, chimney],
  );

  useFrame((state, delta) => {
    const t = wireNow();
    const dt = Math.min(delta, 0.1);
    sky.uniforms.uTime!.value = state.clock.elapsedTime;

    // Gas flicker: three sines plus a little noise, within 18-26.
    let k =
      10 +
      0.8 * Math.sin(t * 7.3) +
      0.5 * Math.sin(t * 13.1 + 1.3) +
      0.35 * Math.sin(t * 23.7 + 0.4) +
      (Math.random() - 0.5) * 0.8;
    k = Math.min(12, Math.max(8, k));
    // The flame's own waver, -1..1, from the same flicker so the flame and its light agree.
    const f = (k - 10) / 2;
    k += signals.flare * 8;
    const guttering = t < signals.stutterUntil;
    if (guttering) k *= Math.random() > 0.45 ? 0.3 : 0.65;
    // A slow sideways lean of the flame, as a draught catches it.
    const lean = 0.0016 * Math.sin(t * 1.7) + 0.0009 * Math.sin(t * 4.3 + 0.7);
    const fl = flame.current;
    if (fl) {
      const low = guttering ? 0.6 : 1;
      fl.scale.set(FLAME_SCALE[0] * (1 - 0.05 * f), FLAME_SCALE[1] * (1 + 0.1 * f) * low, FLAME_SCALE[2] * (1 - 0.05 * f));
      fl.position.set(lean, FLAME_Y + 0.0025 * f * low, 0.6 * lean);
    }
    if (lamp.current) {
      lamp.current.intensity = k;
      lamp.current.position.set(lampX + lean, FLAME_Y + 0.0025 * f, LAMP_Z + 0.6 * lean);
    }
    // The warm wall wash breathes with the flame, a little.
    if (wash.current) wash.current.intensity = WASH_INTENSITY * (1 + 0.07 * f * (guttering ? 0 : 1) + 0.12 * signals.flare);
    // Dust drifts away from the pointer, damped.
    const d = dust.current;
    if (d) {
      const ease = 1 - Math.exp(-dt * 1.5);
      d.position.x += (-pointer.current.x * DUST_SHY[0] - d.position.x) * ease;
      d.position.y += (pointer.current.y * DUST_SHY[1] - d.position.y) * ease;
    }
    // Chimney follows the flame but stays amber (capped well below white).
    const glow = Math.min(1.25, k / 10);
    m.chimney.color.set(GAS).multiplyScalar(CHIMNEY_GAIN * glow);
    m.flame.color.set(GAS).multiplyScalar(1.6 * glow);
  });

  return (
    <>
      <fog attach="fog" args={["#0b0907", 6, 55]} />
      <color attach="background" args={["#0b0907"]} />

      {/* The night outside: only visible through the window */}
      <mesh material={sky} renderOrder={-1} matrixAutoUpdate={false}>
        <sphereGeometry args={[200, 48, 24]} />
      </mesh>
      <group ref={moon} position={MOON_POS} rotation={[0, MOON_ROT_Y, 0]}>
        <mesh material={moonMat}>
          <circleGeometry args={[2.4, 48]} />
        </mesh>
        <sprite material={haloMat} scale={[18, 18, 1]} />
      </group>

      <OfficeWall m={m} />
      <DeskLamp m={m} chimney={chimney} x={lampX} flame={flame} />
      <BankersLamp m={m} shadowSize={shadowSize} />
      {/* Faint warm wash on the back wall, brightest behind the instruments, falling off to the
          sides. It also carries the banker's bulb spill on the wall (the spot lights everything
          below the shade); behind the gas lamp the flame itself lights the wall. */}
      <pointLight ref={wash} position={[2.2, 1.1, -1.7]} color="#e9a85c" intensity={WASH_INTENSITY} distance={0} decay={2} />

      {/* The gas lamp's light, from the flame */}
      <pointLight
        ref={lamp}
        position={[lampX, FLAME_Y, LAMP_Z]}
        color={GAS}
        intensity={10}
        distance={0}
        decay={2}
      />

      {/* Cool moonlight from behind, through the window, for rim light on the brass */}
      <directionalLight position={[5, 5, -12]} color="#8fb3c9" intensity={0.55} />
      {/* Low ambient so nothing on the right half falls to pure black */}
      <hemisphereLight args={["#3a3040", "#1c140d", 0.35]} />

      {/* Dust in the lamp light, and a few spectral motes drifting along the wire */}
      <group ref={dust}>
        <Sparkles
          count={Math.round((lowPower || narrow ? 25 : 60) * sparkleScale)}
          scale={[3.2, 1.1, 1.8]}
          position={[1.2, 0.65, 0.5]}
          size={2.2}
          speed={0.25}
          opacity={0.5}
          color={GAS}
          noise={0.6}
        />
      </group>
      <Sparkles count={Math.round(12 * sparkleScale)} scale={[0.7, 0.7, 2.2]} position={[3.0, 0.55, -1.2]} size={3} speed={0.4} opacity={0.7} color={SPECTRAL} />

      {/* Reflections from light-formers only: no presets or HDR files */}
      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={1.1} color={GAS} position={[-3, 2.5, 3]} scale={[4, 2, 1]} />
        <Lightformer form="rect" intensity={0.3} color="#f3e9cf" position={[2, 4, 2]} rotation-x={Math.PI / 2} scale={[3, 1, 1]} />
        <Lightformer form="ring" intensity={0.6} color="#8fb3c9" position={[3, 3, -5]} scale={3} />
        <Lightformer form="rect" intensity={1.6} color="#ffd9a0" position={[3.5, 2.2, 1.2]} scale={[1.6, 0.8, 1]} target={[2, 0, 0.3]} />
      </Environment>
    </>
  );
}
