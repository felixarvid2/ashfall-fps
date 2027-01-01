import fs from 'node:fs';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { REFINERY } from '../src/content/level';
import { lightVolumeKey } from '../src/content/lightVolumeKey';
import { decodeCells, type LightVolumeFile } from '../src/render/lightVolume';

const file = JSON.parse(fs.readFileSync('public/assets/textures/light_volume.json', 'utf8')) as LightVolumeFile;
const [w, h, d] = file.dim;
const cells = decodeCells(zlib.inflateRawSync(Buffer.from(file.data, 'base64')), w * h * d);
const at = (x: number, y: number, z: number) => {
  const i = [x, y, z].map((v, a) => Math.floor(((v - file.min[a]) / file.size[a]) * file.dim[a]));
  const j = (i[0] + w * (i[1] + h * i[2])) * 4;
  return { r: cells[j], g: cells[j + 1], b: cells[j + 2], open: cells[j + 3] / 255 };
};

describe('baked light volume', () => {
  it('was baked from the current level (else run node scripts/assets/light-volume.mjs)', () => {
    expect(file.key).toBe(lightVolumeKey(REFINERY));
  });
  it('covers every arena and marks open ground as open and halls as closed', () => {
    expect(at(-150, 1.5, -46).open).toBeGreaterThan(0.85);
    expect(at(0, 1.5, 100).open).toBeGreaterThan(at(60, 1.5, 79).open + 0.2);
  });
  it('bounces orange next to slag and green in the Vaults', () => {
    const slag = at(-22, 1.5, -20);
    expect(slag.r).toBeGreaterThan(slag.b * 1.5);
    const hall = at(126, 1.5, -12);
    expect(hall.g).toBeGreaterThan(hall.r);
  });
});
