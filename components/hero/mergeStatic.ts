"use client";

import { useLayoutEffect, type RefObject } from "react";
import { BufferAttribute, BufferGeometry, InstancedMesh, Matrix4, Mesh, type Material, type Object3D } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const ATTRIBUTES = ["position", "normal", "uv"] as const;

/**
 * Copy of `src` with only position/normal/uv, always indexed, with `matrix` baked in, so
 * every part's geometry can be merged with every other's.
 */
function prepared(src: BufferGeometry, matrix: Matrix4): BufferGeometry | null {
  const position = src.getAttribute("position");
  if (!(position instanceof BufferAttribute)) return null;
  const count = position.count;
  const g = new BufferGeometry();
  for (const name of ATTRIBUTES) {
    const a = src.getAttribute(name);
    if (a instanceof BufferAttribute) g.setAttribute(name, a.clone());
  }
  if (!g.getAttribute("uv")) g.setAttribute("uv", new BufferAttribute(new Float32Array(count * 2), 2));
  if (src.index) g.setIndex(src.index.clone());
  else {
    const index = count > 65535 ? new Uint32Array(count) : new Uint16Array(count);
    for (let i = 0; i < count; i++) index[i] = i;
    g.setIndex(new BufferAttribute(index, 1));
  }
  if (!g.getAttribute("normal")) g.computeVertexNormals();
  g.applyMatrix4(matrix);
  return g;
}

type Bucket = { material: Material; cast: boolean; receive: boolean; parts: BufferGeometry[] };

/**
 * Replaces every mesh under `source` with one mesh per (material, cast shadow, receive shadow),
 * added to `source.parent` with the parts' transforms baked in. `source` is detached from the
 * scene graph, so its meshes cost nothing per frame (no matrix updates, culling or draws).
 * Returns a function that removes the merged meshes, frees their geometry and re-attaches `source`.
 */
export function mergeStatic(source: Object3D): () => void {
  const parent = source.parent;
  if (!parent) return () => {};
  parent.updateWorldMatrix(true, false);
  source.updateWorldMatrix(false, true);
  const toParent = parent.matrixWorld.clone().invert();
  const rel = new Matrix4();

  const buckets = new Map<string, Bucket>();
  source.traverse((o) => {
    if (!(o instanceof Mesh) || o instanceof InstancedMesh || !o.visible) return;
    const material = o.material as Material | Material[];
    if (Array.isArray(material)) return;
    const geo = prepared(o.geometry as BufferGeometry, rel.multiplyMatrices(toParent, o.matrixWorld));
    if (!geo) return;
    const key = `${material.uuid}|${o.castShadow ? 1 : 0}|${o.receiveShadow ? 1 : 0}`;
    let b = buckets.get(key);
    if (!b) {
      b = { material, cast: o.castShadow, receive: o.receiveShadow, parts: [] };
      buckets.set(key, b);
    }
    b.parts.push(geo);
  });

  const merged: Mesh[] = [];
  for (const b of buckets.values()) {
    const geometry = b.parts.length === 1 ? b.parts[0]! : mergeGeometries(b.parts, false);
    if (b.parts.length > 1) for (const p of b.parts) p.dispose();
    if (!geometry) continue;
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    const mesh = new Mesh(geometry, b.material);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.receive;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    merged.push(mesh);
  }
  if (merged.length === 0) return () => {};

  parent.remove(source);
  parent.add(...merged);

  return () => {
    for (const mesh of merged) {
      parent.remove(mesh);
      mesh.geometry.dispose();
    }
    if (!source.parent) parent.add(source);
  };
}

/**
 * Merges the static meshes under `ref` once they have mounted (see mergeStatic). Call it after
 * any layout effect that sets shadow flags on those meshes, since the flags are read here.
 */
export function useMergeStatic(ref: RefObject<Object3D | null>): void {
  useLayoutEffect(() => {
    const source = ref.current;
    if (!source) return;
    return mergeStatic(source);
  }, [ref]);
}

/** Stops per-frame matrix work on an object whose transform never changes. */
export function freeze(o: Object3D | null): void {
  if (!o) return;
  o.updateMatrix();
  o.matrixAutoUpdate = false;
}
