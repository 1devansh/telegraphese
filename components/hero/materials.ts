import {
  CanvasTexture,
  Color,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  type Material,
  type Texture,
} from "three";

/** Spectral cyan: the only cold colour in the scene, used for anything "live". */
export const SPECTRAL = "#7ef2e0";
export const GAS = "#f0b35e";
/** Chimney brightness relative to the gas colour (linear). Below ~1.2 so Bloom glows amber, never white. */
export const CHIMNEY_GAIN = 1.05;

export type SceneMaterials = {
  brass: MeshPhysicalMaterial;
  darkBrass: MeshPhysicalMaterial;
  /** The sounder armature's brass, separate so it can catch a highlight on each click. */
  armatureBrass: MeshPhysicalMaterial;
  copper: MeshPhysicalMaterial;
  wireCopper: MeshStandardMaterial;
  ebonite: MeshPhysicalMaterial;
  /** Separate instance so the key's knob can glow on hover without lighting every ebonite part. */
  knob: MeshPhysicalMaterial;
  walnut: MeshStandardMaterial;
  glass: MeshPhysicalMaterial;
  paper: MeshStandardMaterial;
  poleWood: MeshStandardMaterial;
  /** Lamp chimney glass; its colour is driven by the flicker each frame. */
  chimney: MeshBasicMaterial;
  flame: MeshBasicMaterial;
  plaster: MeshStandardMaterial;
  wainscot: MeshStandardMaterial;
  frameWood: MeshStandardMaterial;
  windowGlass: MeshPhysicalMaterial;
  porcelain: MeshPhysicalMaterial;
  /** Banker's lamp: green cased-glass shade, and the lit underside of the shade. */
  bankerShade: MeshPhysicalMaterial;
  bankerGlow: MeshBasicMaterial;
  dispose: () => void;
};

/** Small deterministic PRNG so the wood grain is the same on every visit. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Procedural walnut grain: ~120 wavy darker streaks on #3b2717 in a 1024x256 canvas. */
function walnutTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const rand = mulberry32(1865);
    ctx.fillStyle = "#3b2717";
    ctx.fillRect(0, 0, 1024, 256);
    for (let i = 0; i < 120; i++) {
      const y0 = rand() * 256;
      const amp = 1 + rand() * 6;
      const freq = 0.002 + rand() * 0.01;
      const phase = rand() * Math.PI * 2;
      const dark = rand();
      ctx.strokeStyle = dark > 0.85 ? "rgba(96, 64, 38, 0.35)" : `rgba(18, 10, 5, ${0.15 + rand() * 0.35})`;
      ctx.lineWidth = 0.6 + rand() * 2.6;
      ctx.beginPath();
      for (let x = 0; x <= 1024; x += 8) {
        const y = y0 + Math.sin(x * freq + phase) * amp + Math.sin(x * freq * 3.1 + phase * 2) * amp * 0.3;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(2, 1);
  tex.anisotropy = 8;
  return tex;
}

/** Creates every shared material once. Call `dispose()` on unmount. */
export function createMaterials(): SceneMaterials {
  const grain = walnutTexture();

  const brass = new MeshPhysicalMaterial({ color: "#c9a24a", metalness: 1, roughness: 0.3, clearcoat: 0.25 });
  const armatureBrass = brass.clone();
  armatureBrass.emissive = new Color(GAS);
  armatureBrass.emissiveIntensity = 0;
  const darkBrass = new MeshPhysicalMaterial({ color: "#8a6a2c", metalness: 1, roughness: 0.45 });
  const copper = new MeshPhysicalMaterial({ color: "#b8673a", metalness: 1, roughness: 0.35 });
  const wireCopper = new MeshStandardMaterial({ color: "#5a3020", metalness: 0.8, roughness: 0.45 });
  const ebonite = new MeshPhysicalMaterial({ color: "#0f0c0a", roughness: 0.25, clearcoat: 1 });
  const knob = new MeshPhysicalMaterial({
    color: "#0f0c0a",
    roughness: 0.25,
    clearcoat: 1,
    emissive: new Color(GAS),
    emissiveIntensity: 0,
  });
  const walnut = new MeshStandardMaterial({ color: "#ffffff", map: grain, roughness: 0.72, envMapIntensity: 0.22 });
  // No transmission: on a physical material it makes three re-render every opaque object into
  // a transmission target each frame, for insulators that are a few pixels across.
  const glass = new MeshPhysicalMaterial({
    color: "#9fe9dd",
    roughness: 0.1,
    clearcoat: 1,
    envMapIntensity: 1.6,
    emissive: new Color(SPECTRAL),
    emissiveIntensity: 0.08,
  });
  // Matte and dim: the slips must never read as light sources.
  const paper = new MeshStandardMaterial({ color: "#cbbd98", roughness: 0.9, envMapIntensity: 0.3 });
  const poleWood = new MeshStandardMaterial({ color: "#2a1d14", roughness: 0.9 });
  // Amber, kept under the clipping point so it glows rather than burning white.
  const chimney = new MeshBasicMaterial({
    color: new Color(GAS).multiplyScalar(CHIMNEY_GAIN),
    toneMapped: false,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
  });
  const flame = new MeshBasicMaterial({ color: new Color(GAS).multiplyScalar(1.6), toneMapped: false });
  const plaster = new MeshStandardMaterial({ color: "#3f3127", roughness: 0.95, envMapIntensity: 0.3 });
  const wainscot = new MeshStandardMaterial({ color: "#b09a84", map: grain, roughness: 0.7, envMapIntensity: 0.4 });
  // Darker than the plaster so the window frame reads as a silhouette against the lit wall.
  const frameWood = new MeshStandardMaterial({ color: "#4a3a2e", map: grain, roughness: 0.65, envMapIntensity: 0.4 });
  const windowGlass = new MeshPhysicalMaterial({
    color: "#9fb8c0",
    metalness: 0,
    roughness: 0.04,
    transparent: true,
    opacity: 0.07,
    envMapIntensity: 1.6,
    depthWrite: false,
  });
  const porcelain = new MeshPhysicalMaterial({ color: "#e6ddca", roughness: 0.3, clearcoat: 0.8, envMapIntensity: 0.6 });

  const bankerShade = new MeshPhysicalMaterial({
    color: "#1d5a3c",
    roughness: 0.18,
    clearcoat: 1,
    emissive: new Color("#2f8a55"),
    emissiveIntensity: 0.22,
  });
  const bankerGlow = new MeshBasicMaterial({ color: new Color("#ffd9a0").multiplyScalar(1.6), toneMapped: false });

  const all: Material[] = [
    bankerShade,
    bankerGlow,
    brass,
    armatureBrass,
    darkBrass,
    copper,
    wireCopper,
    ebonite,
    knob,
    walnut,
    glass,
    paper,
    poleWood,
    chimney,
    flame,
    plaster,
    wainscot,
    frameWood,
    windowGlass,
    porcelain,
  ];
  const textures: Texture[] = [grain];

  return {
    brass,
    armatureBrass,
    darkBrass,
    copper,
    wireCopper,
    ebonite,
    knob,
    walnut,
    glass,
    paper,
    poleWood,
    chimney,
    flame,
    plaster,
    wainscot,
    frameWood,
    windowGlass,
    porcelain,
    bankerShade,
    bankerGlow,
    dispose: () => {
      for (const m of all) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
