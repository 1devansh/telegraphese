"use client";

import { PerformanceMonitor, RoundedBox } from "@react-three/drei";
import { Canvas, useFrame, useThree, type RootState } from "@react-three/fiber";
import { Bloom, EffectComposer, Noise, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type RefObject } from "react";
import { ACESFilmicToneMapping, PerspectiveCamera, SRGBColorSpace, Vector3, type Group } from "three";
import { useSounderContext } from "../site/SounderContext";
import { Atmosphere, LAMP_Z } from "./Atmosphere";
import { Kiroween } from "./Kiroween";
import { createMaterials, type SceneMaterials } from "./materials";
import { useMergeStatic } from "./mergeStatic";
import { MidnightWire } from "./MidnightWire";
import { Sounder, SOUNDER_WIRE_POST } from "./Sounder";
import { TelegraphKey } from "./TelegraphKey";
import { budgetDpr, TIER0_FPS, useQualityTier, type QualityTier } from "./useQualityTier";
import { useWireSignals, wireNow, type WireSignals } from "./useWireSignals";

const NARROW = 768;
const EXPOSURE = 1.15;

const KEY_POS: [number, number, number] = [1.65, 0, 0.7];
const KEY_ROT = Math.PI - 0.42;
const SOUNDER_POS: [number, number, number] = [2.8, 0, 0.15];
const SOUNDER_ROT = -0.45;

/**
 * Camera framings. Wide: low and close, the instruments fill the right half of the frame
 * (clear of the text column on the left ~45%) and the window sits behind them.
 * Narrow (< 768px): pulled back and aimed low, so the key, sounder and banker's lamp sit
 * centred in the top third of the frame with a margin at both edges (checked at 375 and 390px
 * wide), above the text; the gas lamp falls off-frame.
 */
const WIDE = { pos: new Vector3(0.35, 0.8, 3.2), target: new Vector3(1.4, 0.45, 0) };
const SLIM = { pos: new Vector3(2.38, 2.55, 11.2), target: new Vector3(2.38, -1.45, 0.2) };
const INTRO_OFFSET = new Vector3(0.3, 0.6, 1.8);
const INTRO_SECONDS = 1.3;
/** Reveal anyway if shader pre-compilation hangs. */
const COMPILE_TIMEOUT_MS = 3000;
/** Below tier 2, shadow maps re-render while the key or sounder moves, and every Nth frame. */
const SHADOW_EVERY = 10;
/** Seconds after a key change during which the lever and sounder armature are still moving. */
const ARMATURE_SETTLE = 0.35;

function sounderPostWorld(): Vector3 {
  const [x, y, z] = SOUNDER_WIRE_POST;
  return new Vector3(x, y, z).applyAxisAngle(new Vector3(0, 1, 0), SOUNDER_ROT).add(new Vector3(...SOUNDER_POS));
}

/**
 * Lamp x so the gas lamp stands at the far left of the wide framing with its chimney in view,
 * whatever the aspect ratio. Runs on resize only, not per frame.
 */
function lampXFor(aspect: number): number {
  const cam = new PerspectiveCamera(32, aspect, 0.05, 500);
  cam.position.copy(WIDE.pos);
  cam.lookAt(WIDE.target);
  cam.updateMatrixWorld();
  const ndc = new Vector3(-0.84, -0.1, 0.5).unproject(cam);
  const dir = ndc.sub(cam.position).normalize();
  const t = (LAMP_Z - cam.position.z) / dir.z;
  const x = cam.position.x + dir.x * t;
  return Math.min(0.6, Math.max(-1.5, x));
}

function easeOutCubic(k: number): number {
  return 1 - (1 - k) ** 3;
}

/** Pointer (-1..1 across the window) and hero scroll progress (0..1), kept in a ref. */
function useWindowInputs() {
  const ref = useRef({ x: 0, y: 0, scroll: 0 });
  useEffect(() => {
    const move = (e: PointerEvent) => {
      // Touch drags scroll the page; they shouldn't swing the camera.
      if (e.pointerType === "touch") return;
      ref.current.x = (e.clientX / window.innerWidth) * 2 - 1;
      ref.current.y = (e.clientY / window.innerHeight) * 2 - 1;
    };
    const scroll = () => {
      ref.current.scroll = Math.min(1, Math.max(0, window.scrollY / Math.max(1, window.innerHeight)));
    };
    scroll();
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("scroll", scroll, { passive: true });
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("scroll", scroll);
    };
  }, []);
  return ref;
}

function CameraRig({ narrow }: { narrow: boolean }) {
  const camera = useThree((s) => s.camera);
  const inputs = useWindowInputs();
  const rig = useMemo(
    () => ({ start: -1, px: 0, py: 0, pos: new Vector3(), target: new Vector3() }),
    [],
  );

  useFrame((state) => {
    const r = rig;
    const now = state.clock.elapsedTime;
    if (r.start < 0) r.start = now;
    const frame = narrow ? SLIM : WIDE;
    const intro = easeOutCubic(Math.min(1, (now - r.start) / INTRO_SECONDS));
    const inp = inputs.current;

    r.px += (inp.x * 0.25 - r.px) * 0.05;
    r.py += (-inp.y * 0.12 - r.py) * 0.05;

    r.pos.copy(frame.pos).addScaledVector(INTRO_OFFSET, 1 - intro);
    r.pos.x += r.px;
    r.pos.y += r.py + inp.scroll * 0.25;
    // Idle breathing: a few millimetres of slow drift, so a still frame never looks frozen.
    r.pos.x += 0.004 * Math.sin(now * 0.31) + 0.0015 * Math.sin(now * 0.73 + 1.1);
    r.pos.y += 0.003 * Math.sin(now * 0.47 + 0.6);
    r.pos.z += 0.0025 * Math.sin(now * 0.23 + 2.0);
    r.target.copy(frame.target);
    r.target.y -= inp.scroll * 0.6; // tilt down as the page scrolls past the hero
    camera.position.copy(r.pos);
    camera.lookAt(r.target);
  });
  return null;
}

/**
 * Below tier 2 the shadow map stops re-rendering every frame. The only shadow casters that move
 * are the key lever and the sounder armature, so refresh while they move, plus a slow heartbeat.
 */
function ShadowThrottle({ tier, signals }: { tier: QualityTier; signals: WireSignals }) {
  const gl = useThree((s) => s.gl);
  const frame = useRef(0);
  useEffect(() => {
    gl.shadowMap.autoUpdate = tier === 2;
    gl.shadowMap.needsUpdate = true;
    return () => {
      gl.shadowMap.autoUpdate = true;
    };
  }, [gl, tier]);
  useFrame(() => {
    if (tier === 2) return;
    frame.current = (frame.current + 1) % SHADOW_EVERY;
    const moving = wireNow() - signals.keyChangedAt < ARMATURE_SETTLE;
    if (moving || frame.current === 0) gl.shadowMap.needsUpdate = true;
  });
  return null;
}

/** Drives an on-demand frame loop at no more than `fps` frames per second. */
function FrameThrottle({ fps }: { fps: number }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const interval = 1000 / fps;
    // Slack so a 60 Hz display renders every other frame instead of drifting to every third.
    const slack = 4;
    let last = -Infinity;
    let raf = 0;
    const tick = (now: number) => {
      if (now - last >= interval - slack) {
        last = now;
        invalidate();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [fps, invalidate]);
  return null;
}

function Desk({ m }: { m: SceneMaterials }) {
  const parts = useRef<Group>(null);
  useMergeStatic(parts);
  return (
    <group matrixAutoUpdate={false}>
      <group ref={parts}>
      <RoundedBox args={[14, 0.35, 3.4]} radius={0.05} smoothness={4} position={[1, -0.175, 0.3]} material={m.walnut} receiveShadow />
      <mesh material={m.walnut} position={[1, -1.9, 0.2]} receiveShadow>
        <boxGeometry args={[13.8, 3.1, 3.0]} />
      </mesh>
      {/* Telegram slips for scale: right half only, never under the text column */}
      {(
        [
          [2.15, 0.002, 1.35, 0.22],
          [2.6, 0.003, 0.85, -0.15],
          [2.0, 0.002, -0.45, 0.4],
        ] as const
      ).map(([x, y, z, r], i) => (
        <mesh key={i} material={m.paper} position={[x, y, z]} rotation={[-Math.PI / 2, 0, r]} receiveShadow>
          <planeGeometry args={[0.42, 0.26]} />
        </mesh>
      ))}
      </group>
    </group>
  );
}

type ContentsProps = {
  clickRef: RefObject<(() => void) | null>;
  cursorTarget: HTMLElement | null;
  onFirstFrame: () => void;
  onContextLost: () => void;
  /** Called once the shaders are compiled (or compilation failed); rendering starts then. */
  onCompiled: () => void;
  tier: QualityTier;
  /** Reports the pixel ratio that keeps the canvas inside its pixel budget. */
  onDpr: (dpr: number) => void;
};

function SceneContents({ clickRef, cursorTarget, onFirstFrame, onContextLost, onCompiled, tier, onDpr }: ContentsProps) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const width = useThree((s) => s.size.width);
  const height = useThree((s) => s.size.height);
  const lampX = useMemo(() => lampXFor(width / Math.max(1, height)), [width, height]);
  const narrow = width < NARROW;
  const [lowCores] = useState(() => typeof navigator !== "undefined" && (navigator.hardwareConcurrency ?? 8) <= 4);
  const lowPower = narrow || lowCores;

  useEffect(() => {
    onDpr(budgetDpr(width, height, narrow, tier));
  }, [width, height, narrow, tier, onDpr]);

  const [m] = useState(createMaterials);
  useEffect(() => () => m.dispose(), [m]);

  const signals = useWireSignals(clickRef);
  const wireStart = useMemo(sounderPostWorld, []);

  useEffect(() => {
    const canvas = gl.domElement;
    const lost = () => onContextLost();
    canvas.addEventListener("webglcontextlost", lost);
    return () => canvas.removeEventListener("webglcontextlost", lost);
  }, [gl, onContextLost]);

  // Compile every shader before the first frame so the reveal doesn't hitch. Runs after the
  // scene graph has mounted; the Canvas renders nothing until it finishes.
  useEffect(() => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      onCompiled();
    };
    const timer = window.setTimeout(finish, COMPILE_TIMEOUT_MS);
    try {
      if (typeof gl.compileAsync === "function") gl.compileAsync(scene, camera).then(finish, finish);
      else finish();
    } catch {
      finish();
    }
    return () => window.clearTimeout(timer);
  }, [gl, scene, camera, onCompiled]);

  const drawn = useRef(false);
  useFrame(() => {
    if (drawn.current) return;
    drawn.current = true;
    // The first frame (after compilation) renders right after this callback; reveal on the
    // next animation frame. The camera intro also starts on this frame.
    requestAnimationFrame(onFirstFrame);
  });

  // Tier 2 is the full look (lighter on low-power devices); tier 1 trims bloom and grain;
  // tier 0 renders straight to the screen, tone-mapped by the renderer (ACES, set in onCreated).
  const cheapFx = lowPower || tier < 2;
  const effects: JSX.Element[] = [
    <Bloom key="bloom" mipmapBlur luminanceThreshold={0.82} intensity={0.9} resolutionScale={cheapFx ? 0.25 : 0.5} />,
    <ToneMapping key="tone" mode={ToneMappingMode.ACES_FILMIC} />,
    <Vignette key="vignette" darkness={0.65} offset={0.3} />,
  ];
  if (!cheapFx) effects.push(<Noise key="noise" opacity={0.035} premultiply />);

  return (
    <>
      <CameraRig narrow={narrow} />
      <ShadowThrottle tier={tier} signals={signals} />
      <Atmosphere m={m} signals={signals} lowPower={lowPower} narrow={narrow} lampX={lampX} sparkleScale={tier === 0 ? 0.5 : 1} shadowSize={tier === 2 ? 1024 : 512} />
      <Desk m={m} />
      <TelegraphKey m={m} signals={signals} position={KEY_POS} rotationY={KEY_ROT} cursorTarget={cursorTarget} hitScale={narrow ? 1.7 : 1} />
      <Sounder m={m} signals={signals} position={SOUNDER_POS} rotationY={SOUNDER_ROT} />
      <MidnightWire m={m} signals={signals} start={wireStart} />
      <Kiroween lampX={lampX} full={!lowPower} />
      {tier > 0 ? (
        <EffectComposer key={cheapFx ? "low" : "high"} multisampling={0}>
          {effects}
        </EffectComposer>
      ) : null}
    </>
  );
}

export type HeroSceneProps = {
  frameloop: "always" | "never";
  /** Element that receives pointer events (the hero section), since the hero text sits above the canvas. */
  eventSource: HTMLElement;
  onFirstFrame: () => void;
  onContextLost: () => void;
};

/** The hero's real-time scene. Loaded only in the browser via next/dynamic. */
export default function HeroScene({ frameloop, eventSource, onFirstFrame, onContextLost }: HeroSceneProps) {
  const { click } = useSounderContext();
  const clickRef = useRef<(() => void) | null>(click);
  useEffect(() => {
    clickRef.current = click;
  }, [click]);

  // Phones: no shadow maps and a smaller pixel budget keep each frame cheap. Read once at mount.
  const [narrow] = useState(() => window.innerWidth < NARROW);
  const [compiled, setCompiled] = useState(false);
  const onCompiled = useCallback(() => setCompiled(true), []);
  const { tier, monitor } = useQualityTier(narrow);
  const [dpr, setDpr] = useState(() => budgetDpr(window.innerWidth, window.innerHeight, narrow, tier));
  const onDpr = useCallback((next: number) => setDpr(next), []);
  // Tier 0 renders on demand, at most TIER0_FPS, so the page's own frames stay fast.
  const loop = !compiled || frameloop === "never" ? "never" : tier === 0 ? "demand" : "always";

  const onCreated = (state: RootState) => {
    state.gl.toneMapping = ACESFilmicToneMapping;
    // Read by the ACES ToneMapping effect too (three sets the uniform on every material).
    state.gl.toneMappingExposure = EXPOSURE;
    state.gl.outputColorSpace = SRGBColorSpace;
    state.gl.setClearColor("#0b0907", 1);
    // The scene root never moves. Left on, its matrix update would force every descendant's
    // world matrix to be recomputed each frame, including the frozen static parts.
    state.scene.matrixAutoUpdate = false;
    // Pointer coordinates relative to the canvas, whichever hero element the event landed on.
    state.setEvents({
      compute: (event, s) => {
        const rect = s.gl.domElement.getBoundingClientRect();
        s.pointer.set(
          ((event.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
          -((event.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
        );
        s.raycaster.setFromCamera(s.pointer, s.camera);
      },
    });
  };

  return (
    <Canvas
      dpr={dpr}
      shadows={narrow ? false : "percentage"}
      frameloop={loop}
      eventSource={eventSource}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      camera={{ fov: 32, position: [0.35, 0.8, 3.2], near: 0.05, far: 500 }}
      onCreated={onCreated}
    >
      <PerformanceMonitor {...monitor} />
      {loop === "demand" ? <FrameThrottle fps={TIER0_FPS} /> : null}
      <SceneContents
        clickRef={clickRef}
        cursorTarget={eventSource}
        onFirstFrame={onFirstFrame}
        onContextLost={onContextLost}
        onCompiled={onCompiled}
        tier={tier}
        onDpr={onDpr}
      />
    </Canvas>
  );
}
