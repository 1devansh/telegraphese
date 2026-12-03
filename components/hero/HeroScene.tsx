"use client";

import { RoundedBox } from "@react-three/drei";
import { Canvas, useFrame, useThree, type RootState } from "@react-three/fiber";
import { Bloom, EffectComposer, Noise, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { useEffect, useMemo, useRef, useState, type JSX, type RefObject } from "react";
import { ACESFilmicToneMapping, PerspectiveCamera, SRGBColorSpace, Vector3 } from "three";
import { useSounderContext } from "../site/SounderContext";
import { Atmosphere, LAMP_Z } from "./Atmosphere";
import { createMaterials, type SceneMaterials } from "./materials";
import { MidnightWire } from "./MidnightWire";
import { Sounder, SOUNDER_WIRE_POST } from "./Sounder";
import { TelegraphKey } from "./TelegraphKey";
import { useWireSignals } from "./useWireSignals";

const NARROW = 768;
const EXPOSURE = 1.15;

const KEY_POS: [number, number, number] = [1.65, 0, 0.7];
const KEY_ROT = Math.PI - 0.42;
const SOUNDER_POS: [number, number, number] = [2.8, 0, 0.15];
const SOUNDER_ROT = -0.45;

/**
 * Camera framings. Wide: low and close, the instruments fill the right half of the frame
 * (clear of the text column on the left ~45%) and the window sits behind them.
 * Narrow (< 768px): pulled back, instruments centred in the lower half behind the text.
 */
const WIDE = { pos: new Vector3(0.35, 0.8, 3.2), target: new Vector3(1.4, 0.45, 0) };
const SLIM = { pos: new Vector3(2.2, 1.55, 8.0), target: new Vector3(2.2, 0.75, 0.3) };
const INTRO_OFFSET = new Vector3(0.3, 0.6, 1.8);
const INTRO_SECONDS = 2.2;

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
    r.target.copy(frame.target);
    r.target.y -= inp.scroll * 0.6; // tilt down as the page scrolls past the hero
    camera.position.copy(r.pos);
    camera.lookAt(r.target);
  });
  return null;
}

function Desk({ m }: { m: SceneMaterials }) {
  return (
    <group>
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
  );
}

type ContentsProps = {
  clickRef: RefObject<(() => void) | null>;
  cursorTarget: HTMLElement | null;
  onFirstFrame: () => void;
  onContextLost: () => void;
};

function SceneContents({ clickRef, cursorTarget, onFirstFrame, onContextLost }: ContentsProps) {
  const gl = useThree((s) => s.gl);
  const width = useThree((s) => s.size.width);
  const height = useThree((s) => s.size.height);
  const lampX = useMemo(() => lampXFor(width / Math.max(1, height)), [width, height]);
  const narrow = width < NARROW;
  const [lowCores] = useState(() => typeof navigator !== "undefined" && (navigator.hardwareConcurrency ?? 8) <= 4);
  const lowPower = narrow || lowCores;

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

  const drawn = useRef(false);
  useFrame(() => {
    if (drawn.current) return;
    drawn.current = true;
    // The first frame renders right after this callback; reveal on the next animation frame.
    requestAnimationFrame(onFirstFrame);
  });

  const effects: JSX.Element[] = [
    <Bloom key="bloom" mipmapBlur luminanceThreshold={0.82} intensity={0.9} resolutionScale={lowPower ? 0.25 : 0.5} />,
    <ToneMapping key="tone" mode={ToneMappingMode.ACES_FILMIC} />,
    <Vignette key="vignette" darkness={0.65} offset={0.3} />,
  ];
  if (!lowPower) effects.push(<Noise key="noise" opacity={0.035} premultiply />);

  return (
    <>
      <CameraRig narrow={narrow} />
      <Atmosphere m={m} signals={signals} lowPower={lowPower} narrow={narrow} lampX={lampX} />
      <Desk m={m} />
      <TelegraphKey m={m} signals={signals} position={KEY_POS} rotationY={KEY_ROT} cursorTarget={cursorTarget} />
      <Sounder m={m} signals={signals} position={SOUNDER_POS} rotationY={SOUNDER_ROT} />
      <MidnightWire m={m} signals={signals} start={wireStart} />
      <EffectComposer key={lowPower ? "low" : "high"} multisampling={0}>
        {effects}
      </EffectComposer>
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

  const onCreated = (state: RootState) => {
    state.gl.toneMapping = ACESFilmicToneMapping;
    // Read by the ACES ToneMapping effect too (three sets the uniform on every material).
    state.gl.toneMappingExposure = EXPOSURE;
    state.gl.outputColorSpace = SRGBColorSpace;
    state.gl.setClearColor("#0b0907", 1);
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
      dpr={[1, 1.5]}
      shadows="percentage"
      frameloop={frameloop}
      eventSource={eventSource}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      camera={{ fov: 32, position: [0.35, 0.8, 3.2], near: 0.05, far: 500 }}
      onCreated={onCreated}
    >
      <SceneContents
        clickRef={clickRef}
        cursorTarget={eventSource}
        onFirstFrame={onFirstFrame}
        onContextLost={onContextLost}
      />
    </Canvas>
  );
}
