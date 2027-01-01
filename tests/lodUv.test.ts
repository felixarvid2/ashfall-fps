import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { NodeIO, type Node } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { ASSETS } from '../src/content/assets';
import { LOD_UV_MAX, LOD_UV_STRIDE, meanUvError } from '../src/render/lodUv';

/** Reads the shipped GLBs and applies the renderer's own LOD check, so a LOD it would reject cannot ship. */
const path = (file: string) => fileURLToPath(new URL(`../public/assets/${file}`, import.meta.url));

interface Model {
  /** World-space [x,y,z,u,v] per vertex of the textured-UV meshes. */
  prims: Float64Array[];
  /** Bounds over every vertex, UVs or not (what the renderer normalizes by). */
  min: number[];
  max: number[];
  tris: number;
  noUv: number;
}

async function load(io: NodeIO, file: string): Promise<Model> {
  const doc = await io.read(path(file));
  const m: Model = { prims: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], tris: 0, noUv: 0 };
  const visit = (node: Node) => {
    const w = node.getWorldMatrix();
    for (const prim of node.getMesh()?.listPrimitives() ?? []) {
      const pos = prim.getAttribute('POSITION')!;
      const uv = prim.getAttribute('TEXCOORD_0');
      const out = new Float64Array(pos.getCount() * 5);
      const p: number[] = [];
      const t: number[] = [];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, p);
        for (let a = 0; a < 3; a++) {
          const v = w[a] * p[0] + w[4 + a] * p[1] + w[8 + a] * p[2] + w[12 + a];
          out[i * 5 + a] = v;
          m.min[a] = Math.min(m.min[a], v);
          m.max[a] = Math.max(m.max[a], v);
        }
        if (uv) {
          uv.getElement(i, t);
          out[i * 5 + 3] = t[0];
          out[i * 5 + 4] = t[1];
        }
      }
      m.tris += (prim.getIndices()?.getCount() ?? pos.getCount()) / 3;
      if (uv) m.prims.push(out);
      else m.noUv++;
    }
    node.listChildren().forEach(visit);
  };
  doc.getRoot().listScenes()[0].listChildren().forEach(visit);
  return m;
}

/** The renderer's normalize() + collect(): base centre at the origin, `height` tall, every `stride`th vertex. */
function samples(m: Model, height: number, stride: number): number[] {
  const s = height / Math.max(m.max[1] - m.min[1], 1e-4);
  const off = [(m.min[0] + m.max[0]) / 2, m.min[1], (m.min[2] + m.max[2]) / 2];
  const out: number[] = [];
  for (const p of m.prims)
    for (let i = 0; i < p.length; i += 5 * stride) out.push((p[i] - off[0]) * s, (p[i + 1] - off[1]) * s, (p[i + 2] - off[2]) * s, p[i + 3], p[i + 4]);
  return out;
}

const entries = Object.values(ASSETS).filter((e) => e.lods?.length);

describe('shipped LOD files', () => {
  let io: NodeIO;
  beforeAll(async () => {
    await MeshoptDecoder.ready;
    io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  });

  it('exist, pass the renderer UV check and are worth drawing', { timeout: 30_000 }, async () => {
    const bad: string[] = [];
    for (const e of entries) {
      const missing = [e.file, ...e.lods!].filter((f) => !existsSync(path(f)));
      if (missing.length) {
        bad.push(...missing.map((f) => `${f}: missing`));
        continue;
      }
      const lod0 = await load(io, e.file);
      let prev = lod0.tris;
      for (const file of e.lods!) {
        const lod = await load(io, file);
        if (lod.noUv) bad.push(`${file}: mesh without UVs`);
        // PropBatcher normalizes to 1 m, makeStatic to the recorded height.
        for (const h of new Set([1, e.heightMeters ?? 1])) {
          const err = meanUvError(samples(lod0, h, 1), samples(lod, h, LOD_UV_STRIDE));
          if (err > LOD_UV_MAX) bad.push(`${file}: uv error ${err.toFixed(3)} at ${h} m`);
        }
        if (lod.tris > prev * 0.85) bad.push(`${file}: ${lod.tris} tris saves under 15 % on ${prev}`);
        prev = lod.tris;
      }
    }
    expect(bad).toEqual([]);
  });
});
