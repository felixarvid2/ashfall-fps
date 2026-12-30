import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ASSETS } from '../content/assets';
import { assetUrl } from '../content/assetTypes';
import type { AssetSets } from './assetSets';

/** Parallel downloads at boot / for background (branch) loading during play. */
const BOOT_CONCURRENCY = 6;
const BACKGROUND_CONCURRENCY = 3;

/** A static prop requested before its asset arrived: an empty group filled in on load. */
interface Deferred {
  group: THREE.Group;
  /** Invisible stand-in mesh: keeps the shadow flags the caller sets, to copy onto the real meshes. */
  probe: THREE.Mesh;
  height: number;
  opts: { lod?: boolean; cloneMaterials?: boolean };
}

const MODELS_AS_JSON = import.meta.env.VITE_MODEL_FORMAT === 'json';
import { makeCrackEmissive, makeHueEmissive } from './textures';

/**
 * LOD files whose simplified triangles stretch across UV islands (verified
 * visually: texture looks smeared/muddy vs LOD0) even though vertex UVs match.
 */
const LOD_BLOCKLIST = new Set(['props/fuel_tank_lod1.glb', 'props/fuel_tank_lod2.glb']);

/** One drawable piece of a static prop normalized to 1 m height (see PropBatcher). */
export interface InstancePart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  matrix: THREE.Matrix4;
}
/** The pieces of one LOD level. */
export type InstanceLevel = InstancePart[];

/** Hue-keyed emissive hints from the Meshy manifests (hue deg range, min saturation/value). */
export interface EmissiveHint {
  hue: [number, number];
  sat: number;
  val: number;
  color: number;
  intensity: number;
}
const GREEN: EmissiveHint = { hue: [75, 165], sat: 0.3, val: 0.35, color: 0x60ff90, intensity: 1.3 };
const ORANGE: EmissiveHint = { hue: [6, 46], sat: 0.55, val: 0.7, color: 0xff7020, intensity: 1.5 };
export const EMISSIVE_HINTS: Record<string, EmissiveHint> = {
  'meshy.props.lumen_growth': GREEN,
  'meshy.props.relay_uplink': GREEN,
  'meshy.props.transformer': GREEN,
  'meshy.enemies.scorched_miner': GREEN,
  'meshy.enemies.lumen_crawler': GREEN,
  'meshy.props.smelter_furnace': ORANGE,
  'meshy.props.vent_grate': ORANGE,
  'meshy.props.slag_heap': ORANGE,
  'meshy.props.slag_boulder': { ...ORANGE, intensity: 0.8 },
  'meshy.enemies.fire_bloater': { ...ORANGE, intensity: 1.2 },
  'meshy.enemies.slagborn': { ...ORANGE, intensity: 1.2 },
  'meshy.props.landing_beacon': { hue: [28, 58], sat: 0.6, val: 0.7, color: 0xffb020, intensity: 2 },
  'meshy.props.equipment_crates': { hue: [150, 200], sat: 0.35, val: 0.55, color: 0x40e0c0, intensity: 1 },
};

/** Everything the renderer knows how to load, shared across runs. */
export class AssetLibrary {
  private loader = new GLTFLoader();
  private texLoader = new THREE.TextureLoader();
  private gltfs = new Map<string, GLTF | null>();
  private texs = new Map<string, THREE.Texture>();
  private normCache = new Map<string, { size: THREE.Vector3; min: THREE.Vector3; center: THREE.Vector3 }>();
  /** Ids that failed to load (placeholders used). */
  readonly failed = new Set<string>();
  /** LODs that were skipped because their materials/UVs could not be matched. */
  readonly skippedLods: string[] = [];
  /** Mean UV error per LOD file vs LOD0 (diagnostic). */
  readonly uvErr = new Map<string, number>();
  crackEmissive: THREE.Texture | null = null;

  constructor() {
    this.loader.setMeshoptDecoder(MeshoptDecoder);
  }

  private async loadFile(file: string): Promise<GLTF | null> {
    if (this.gltfs.has(file)) return this.gltfs.get(file) ?? null;
    try {
      const g = MODELS_AS_JSON ? await this.loadPacked(file) : await this.loader.loadAsync(assetUrl(file));
      this.gltfs.set(file, g);
      return g;
    } catch (e) {
      console.warn('[render] failed to load', file, e);
      this.gltfs.set(file, null);
      return null;
    }
  }

  /**
   * Artifact builds (VITE_MODEL_FORMAT=json) ship each GLB as `<file>.json` = {"glb": base64}
   * because the artifact host does not serve .glb. LOD files ride inside their LOD0 pack as
   * `lods["<name>_lod1.glb"]` (the host caps file counts). Decode and parse the same bytes.
   */
  private packs = new Map<string, Promise<{ glb?: string; lods?: Record<string, string | undefined> }>>();
  private async loadPacked(file: string): Promise<GLTF> {
    const lod = /^(.*)_lod\d+\.glb$/.exec(file);
    let b64: string | undefined;
    if (lod) {
      const base = lod[1] + '.glb';
      const pack = await this.pack(base).catch(() => null);
      const name = file.slice(file.lastIndexOf('/') + 1);
      b64 = pack?.lods?.[name];
      if (pack?.lods) pack.lods[name] = undefined;
      this.releasePack(base);
    }
    if (b64 === undefined) {
      const pack = await this.pack(file);
      b64 = pack.glb;
      pack.glb = undefined;
      this.releasePack(file);
    }
    if (b64 === undefined) throw new Error(`no data for ${file}`);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = assetUrl(file);
    return this.loader.parseAsync(bytes.buffer, url.slice(0, url.lastIndexOf('/') + 1));
  }

  /** Fetch (once) the packed JSON for a LOD0 file; shared by its LOD requests. */
  private pack(file: string) {
    let p = this.packs.get(file);
    if (!p) {
      p = fetch(assetUrl(file + '.json')).then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} for ${file}.json`);
        return res.json() as Promise<{ glb?: string; lods?: Record<string, string | undefined> }>;
      });
      this.packs.set(file, p);
    }
    return p;
  }

  /** Drop a pack once nothing in it is left to read, so its base64 strings can be collected. */
  private releasePack(file: string) {
    const p = this.packs.get(file);
    void p?.then((o) => {
      if (o.glb === undefined && !Object.values(o.lods ?? {}).some((v) => v !== undefined) && this.packs.get(file) === p) this.packs.delete(file);
    }, () => this.packs.delete(file));
  }

  private async loadTexture(id: string): Promise<void> {
    const e = ASSETS[id];
    if (!e) return;
    try {
      const t = await this.texLoader.loadAsync(assetUrl(e.file));
      // normal and ORM maps are data, not colour
      t.colorSpace = e.file.startsWith('textures/surface/') ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      this.texs.set(id, t);
      if (id === 'tex.cooling_slag') {
        try {
          this.crackEmissive = makeCrackEmissive(t.image as HTMLImageElement);
        } catch {
          /* no emissive mask */
        }
      }
    } catch (err) {
      console.warn('[render] failed texture', id, err);
      this.failed.add(id);
    }
  }

  tex(id: string): THREE.Texture | null {
    return this.texs.get(id) ?? null;
  }

  // ------------------------------------------------------------- loading
  private jobs = new Map<string, Promise<void>>();
  private ready = new Set<string>();
  private queue: string[] = [];
  private active = 0;
  private sets: AssetSets | null = null;
  private deferred = new Map<string, Deferred[]>();
  /** Assets that may be missing when the level is built (branch-only, not enemies). */
  private deferrable = new Set<string>();

  /** Fetch an entry now (a weapon granted before its branch set arrived). Idempotent. */
  request(id: string): void {
    if (ASSETS[id]) void this.loadAsset(id);
  }

  /** Fetch one registry entry with its LODs; idempotent. Never rejects. */
  private loadAsset(id: string): Promise<void> {
    let job = this.jobs.get(id);
    if (!job) {
      job = this.fetchAsset(id);
      this.jobs.set(id, job);
    }
    return job;
  }

  private async fetchAsset(id: string): Promise<void> {
    const e = ASSETS[id];
    if (!e || e.kind === 'audio') return;
    if (e.kind === 'texture') await this.loadTexture(id);
    else {
      const [g] = await Promise.all([this.loadFile(e.file), ...(e.lods ?? []).map((l) => this.loadFile(l))]);
      if (!g) this.failed.add(id);
      this.applyEmissiveHint(id);
    }
    this.ready.add(id);
    this.hydrate(id);
  }

  private async loadNow(ids: readonly string[], onProgress: (f: number, label: string) => void): Promise<void> {
    // Textures first (needed by every level material).
    const queue = [...ids].sort((a, b) => Number(ASSETS[b]?.kind === 'texture') - Number(ASSETS[a]?.kind === 'texture'));
    const total = queue.length;
    let done = 0;
    const workers = Array.from({ length: BOOT_CONCURRENCY }, async () => {
      for (;;) {
        const id = queue.shift();
        if (!id) return;
        await this.loadAsset(id);
        onProgress(++done / total, id);
      }
    });
    await Promise.all(workers);
  }

  /** Load everything in the registry that the renderer uses (dev tools / viewers). */
  loadAll(onProgress: (f: number, label: string) => void): Promise<void> {
    return this.loadNow(
      Object.keys(ASSETS).filter((id) => ASSETS[id].kind !== 'audio'),
      onProgress,
    );
  }

  /** Boot: the core set plus the branches in `startArenas`; other branch assets wait for `preloadBranches`. */
  loadCore(sets: AssetSets, startArenas: readonly string[], onProgress: (f: number, label: string) => void): Promise<void> {
    this.sets = sets;
    this.deferrable = new Set([...sets.branch.values()].flat().filter((id) => !sets.enemies.has(id)));
    return this.loadNow([...new Set([...sets.core, ...startArenas.flatMap((a) => sets.branch.get(a) ?? [])])], onProgress);
  }

  /** Fetch every branch's assets in the background: enemies first, then the `first` branch's props. */
  preloadBranches(first: string | null = null): void {
    if (!this.sets) return;
    const all = [...this.sets.branch.values()].flat();
    const preferred = (first && this.sets.branch.get(first)) || [];
    const ordered = [...all.filter((id) => this.sets!.enemies.has(id)), ...preferred, ...all];
    this.queue = [...new Set(ordered)].filter((id) => !this.jobs.has(id));
    this.pump();
  }

  /**
   * The run committed to `arena`: fetch what it still misses right away, stop fetching the sibling
   * branches' props and free their GPU memory (three.js re-uploads from the cached data if a later run,
   * or a distant view, draws them again). Non-branch arenas are ignored.
   */
  commitBranch(arena: string): void {
    const chosen = this.sets?.branch.get(arena);
    if (!this.sets || !chosen) return;
    for (const id of chosen) void this.loadAsset(id);
    const keep = new Set([...chosen, ...this.sets.enemies]);
    const dropped = new Set([...this.sets.branch.values()].flat().filter((id) => !keep.has(id)));
    this.queue = this.queue.filter((id) => !dropped.has(id));
    for (const id of dropped) if (this.ready.has(id)) this.releaseGpu(id);
  }

  /** Branch assets still to arrive (diagnostics). */
  pendingAssets(): number {
    return this.sets ? [...new Set([...this.sets.branch.values()].flat())].filter((id) => !this.ready.has(id)).length : 0;
  }

  private pump(): void {
    while (this.active < BACKGROUND_CONCURRENCY && this.queue.length) {
      const id = this.queue.shift()!;
      if (this.jobs.has(id)) continue;
      this.active++;
      void this.loadAsset(id).finally(() => {
        this.active--;
        this.pump();
      });
    }
  }

  private releaseGpu(id: string): void {
    const e = ASSETS[id];
    if (!e) return;
    for (const file of [e.file, ...(e.lods ?? [])]) {
      this.gltfs.get(file)?.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
          for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
        }
      });
    }
  }

  private defer(id: string, height: number, opts: Deferred['opts']): THREE.Object3D {
    const group = new THREE.Group();
    group.name = `pending:${id}`;
    const probe = new THREE.Mesh(new THREE.BufferGeometry(), phMat);
    probe.visible = false;
    group.add(probe);
    let list = this.deferred.get(id);
    if (!list) this.deferred.set(id, (list = []));
    list.push({ group, probe, height, opts });
    return group;
  }

  private hydrate(id: string): void {
    const list = this.deferred.get(id);
    if (!list) return;
    this.deferred.delete(id);
    for (const d of list) {
      const real = this.makeStatic(id, d.height, d.opts);
      real.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.castShadow = d.probe.castShadow;
        m.receiveShadow = d.probe.receiveShadow;
      });
      d.group.remove(d.probe);
      d.group.add(real);
    }
  }

  has(assetId: string): boolean {
    const e = ASSETS[assetId];
    return !!e && !!this.gltfs.get(e.file);
  }

  scene(assetId: string): THREE.Object3D | null {
    const e = ASSETS[assetId];
    return e ? (this.gltfs.get(e.file)?.scene ?? null) : null;
  }

  private inPlaceCache = new Map<string, THREE.AnimationClip[]>();

  /**
   * Clips with root translation stripped (Meshy clips such as Hit_Reaction slide the
   * hips ~1 m sideways; the sim owns movement). Death clips keep their fall.
   */
  animations(assetId: string): THREE.AnimationClip[] {
    const cached = this.inPlaceCache.get(assetId);
    if (cached) return cached;
    const e = ASSETS[assetId];
    const src = e ? (this.gltfs.get(e.file)?.animations ?? []) : [];
    const out = src.map((c) => {
      if (/dead|death|turnoff/i.test(c.name)) return c;
      const clip = c.clone();
      for (const t of clip.tracks) {
        if (!/^(hips|root)\.position$/i.test(t.name) || !(t instanceof THREE.VectorKeyframeTrack)) continue;
        const v = t.values;
        let maxY = 0;
        for (let i = 1; i < v.length; i += 3) maxY = Math.max(maxY, Math.abs(v[i]));
        const thr = maxY > 10 ? 12 : 0.12; // cm-scale rigs vs metre-scale rigs
        let drift = 0;
        for (let i = 0; i < v.length; i += 3) drift = Math.max(drift, Math.abs(v[i] - v[0]), Math.abs(v[i + 2] - v[2]));
        if (drift <= thr) continue;
        for (let i = 0; i < v.length; i += 3) {
          v[i] = v[0];
          v[i + 2] = v[2];
        }
      }
      return clip;
    });
    this.inPlaceCache.set(assetId, out);
    return out;
  }

  /** Bake hue-keyed emissive masks for glowing parts (crystals, furnace mouths, sacs) into the shared source materials. */
  private applyEmissiveHint(id: string): void {
    const h = EMISSIVE_HINTS[id];
    const scene = h && this.scene(id);
    if (!scene) return;
    const done = new Set<THREE.Material>();
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        const sm = mat as THREE.MeshStandardMaterial;
        if (done.has(mat) || !sm.isMeshStandardMaterial || !sm.map) continue;
        done.add(mat);
        try {
          const mask = makeHueEmissive(sm.map.image as CanvasImageSource & { width: number; height: number }, h);
          mask.channel = sm.map.channel;
          sm.emissiveMap = mask;
          sm.emissive = new THREE.Color(h.color);
          sm.emissiveIntensity = h.intensity;
        } catch (err) {
          console.warn('[render] emissive hint failed', id, err);
        }
      }
    });
  }

  private bbox(assetId: string, obj: THREE.Object3D) {
    let n = this.normCache.get(assetId);
    if (!n) {
      obj.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(obj, true);
      const size = b.getSize(new THREE.Vector3());
      n = { size, min: b.min.clone(), center: b.getCenter(new THREE.Vector3()) };
      this.normCache.set(assetId, n);
    }
    return n;
  }

  /** Wrap `obj` so its base-center is at the origin and its height is `height` m. */
  private normalize(obj: THREE.Object3D, height: number, ref?: { size: THREE.Vector3; min: THREE.Vector3; center: THREE.Vector3 }) {
    obj.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(obj, true);
    const size = b.getSize(new THREE.Vector3());
    const center = b.getCenter(new THREE.Vector3());
    const s = height / Math.max(size.y, 1e-4);
    const wrap = new THREE.Group();
    wrap.add(obj);
    obj.position.set(-center.x, -b.min.y, -center.z);
    const outer = new THREE.Group();
    outer.add(wrap);
    wrap.scale.setScalar(s);
    wrap.position.set(0, 0, 0);
    // obj offset is in obj's parent space (pre-scale) -> scaled by wrap automatically.
    void ref;
    return outer;
  }

  /** Mean UV error of a LOD vs LOD0 at matching positions (both already normalized to the same height/base). */
  private uvError(a: THREE.Object3D, b: THREE.Object3D): number {
    const collect = (root: THREE.Object3D, stride: number) => {
      root.updateMatrixWorld(true);
      const out: number[] = [];
      const v = new THREE.Vector3();
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const pos = m.geometry.getAttribute('position');
        const uv = m.geometry.getAttribute('uv');
        if (!uv) return;
        for (let i = 0; i < pos.count; i += stride) {
          v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
          out.push(v.x, v.y, v.z, uv.getX(i), uv.getY(i));
        }
      });
      return out;
    };
    const A = collect(a, 1);
    const B = collect(b, 5);
    if (!A.length || !B.length) return 1;
    let sum = 0;
    let cnt = 0;
    for (let j = 0; j < B.length; j += 5) {
      let best = Infinity;
      for (let i = 0; i < A.length; i += 5) {
        const dx = A[i] - B[j], dy = A[i + 1] - B[j + 1], dz = A[i + 2] - B[j + 2];
        const d = dx * dx + dy * dy + dz * dz;
        if (d < best) best = d;
      }
      const tol = best + 1e-6;
      let e = Infinity;
      for (let i = 0; i < A.length; i += 5) {
        const dx = A[i] - B[j], dy = A[i + 1] - B[j + 1], dz = A[i + 2] - B[j + 2];
        if (dx * dx + dy * dy + dz * dz <= tol) {
          const du = A[i + 3] - B[j + 3], dv = A[i + 4] - B[j + 4];
          e = Math.min(e, Math.hypot(du, dv));
        }
      }
      sum += Math.min(e, 1);
      cnt++;
    }
    return sum / Math.max(1, cnt);
  }

  /** Match LOD materials to LOD0 materials (LOD files carry no images). Returns false if unusable. */
  private shareMaterials(lod0: THREE.Object3D, lod: THREE.Object3D, label: string): boolean {
    const l0: THREE.Material[] = [];
    lod0.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!m) return;
      for (const mm of Array.isArray(m) ? m : [m]) if (!l0.includes(mm)) l0.push(mm);
    });
    if (!l0.length) return false;
    const seen: THREE.Material[] = [];
    let ok = true;
    lod.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const out = mats.map((m) => {
        let idx = seen.indexOf(m);
        if (idx < 0) {
          seen.push(m);
          idx = seen.length - 1;
        }
        const byName = m.name ? l0.find((x) => x.name === m.name) : undefined;
        const pick = byName ?? l0[Math.min(idx, l0.length - 1)];
        if ((pick as THREE.MeshStandardMaterial).map && !mesh.geometry.getAttribute('uv')) ok = false;
        return pick;
      });
      mesh.material = Array.isArray(mesh.material) ? out : out[0];
    });
    if (!ok) {
      this.skippedLods.push(label);
      console.warn('[render] LOD skipped (no UVs for textured material):', label);
    }
    return ok;
  }

  /**
   * Static prop (optionally LOD'd), uniformly scaled to `height` (default
   * manifest heightMeters), base center at origin. Never throws: falls back
   * to a placeholder box when the asset failed.
   */
  makeStatic(assetId: string, height?: number, opts: { lod?: boolean; cloneMaterials?: boolean } = {}): THREE.Object3D {
    const e = ASSETS[assetId];
    const h = height ?? e?.heightMeters ?? 1;
    const src = this.scene(assetId);
    if (e && this.deferrable.has(assetId) && !this.ready.has(assetId)) return this.defer(assetId, h, opts);
    if (!e || !src) return placeholder(h, assetId);
    const useLod = opts.lod !== false && !!e.lods?.length;
    const mk = (s: THREE.Object3D) => {
      const c = s.clone(true);
      return this.normalize(c, h);
    };
    let out: THREE.Object3D;
    const lod0 = mk(src);
    if (!useLod) out = lod0;
    else {
      const lod = new THREE.LOD();
      lod.addLevel(lod0, 0);
      const big = h >= 25;
      const d1 = big ? h * 4 : Math.min(80, Math.max(18, h * 5));
      const d2 = big ? h * 9 : Math.min(160, Math.max(45, h * 12));
      const dist = [d1, d2];
      (e.lods ?? []).forEach((file, i) => {
        const g = this.gltfs.get(file);
        if (!g) return;
        const copy = g.scene.clone(true);
        if (!this.shareMaterials(src, copy, file)) return;
        const norm = this.normalize(copy, h);
        // verify the LOD's UVs line up with LOD0's texture atlas; otherwise skip the LOD
        let err = this.uvErr.get(file);
        if (err === undefined) {
          err = LOD_BLOCKLIST.has(file) ? 1 : this.uvError(lod0, norm);
          this.uvErr.set(file, err);
          if (err > 0.03) {
            this.skippedLods.push(file);
            console.warn(`[render] LOD skipped (uv error ${err.toFixed(3)}):`, file);
          }
        }
        if (err > 0.03) return;
        lod.addLevel(norm, dist[i] ?? d2);
      });
      out = lod;
    }
    if (opts.cloneMaterials) cloneMaterials(out);
    out.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.frustumCulled = true;
    });
    return out;
  }

  /**
   * makeStatic() taken apart for instancing: per LOD level the meshes with their transform inside a
   * 1 m tall, base-centred prop. Null while a lazily loaded branch asset is still on its way.
   */
  instanceSource(assetId: string): InstanceLevel[] | null {
    if (ASSETS[assetId] && this.deferrable.has(assetId) && !this.ready.has(assetId)) return null;
    const obj = this.makeStatic(assetId, 1);
    obj.updateMatrixWorld(true);
    const levels = obj instanceof THREE.LOD ? obj.levels.map((l) => l.object) : [obj];
    return levels.map((root) => {
      const parts: InstanceLevel = [];
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) parts.push({ geometry: m.geometry, material: m.material, matrix: m.matrixWorld.clone() });
      });
      return parts;
    });
  }

  /** Static model (no scaling, no LOD) e.g. weapon GLBs: a plain clone. */
  rawClone(assetId: string): THREE.Object3D | null {
    const s = this.scene(assetId);
    return s ? s.clone(true) : null;
  }

  /** Clone a skinned model scaled to `height`. */
  makeSkinned(assetId: string, height?: number): { root: THREE.Object3D; clips: THREE.AnimationClip[]; placeholder: boolean } {
    const e = ASSETS[assetId];
    const h = height ?? e?.heightMeters ?? 1.7;
    const src = this.scene(assetId);
    if (!e || !src) return { root: placeholder(h, assetId), clips: [], placeholder: true };
    const n = this.bbox(assetId, src);
    const c = cloneSkinned(src);
    const wrap = new THREE.Group();
    wrap.add(c);
    c.position.set(-n.center.x, -n.min.y, -n.center.z);
    const s = h / Math.max(n.size.y, 1e-4);
    const outer = new THREE.Group();
    outer.add(wrap);
    wrap.scale.setScalar(s);
    cloneMaterials(outer);
    outer.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) o.frustumCulled = false;
    });
    return { root: outer, clips: this.animations(assetId), placeholder: false };
  }
}

export function cloneMaterials(root: THREE.Object3D): void {
  const map = new Map<THREE.Material, THREE.Material>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const cl = (x: THREE.Material) => {
      let c = map.get(x);
      if (!c) {
        c = x.clone();
        map.set(x, c);
      }
      return c;
    };
    m.material = Array.isArray(m.material) ? m.material.map(cl) : cl(m.material);
  });
}

const phMat = new THREE.MeshStandardMaterial({ color: 0x6a5a4c, roughness: 0.9, metalness: 0.2 });
const phGeo = new THREE.BoxGeometry(1, 1, 1);
export function placeholder(h: number, label: string): THREE.Object3D {
  const g = new THREE.Group();
  const m = new THREE.Mesh(phGeo, phMat);
  const w = Math.max(0.3, h * 0.45);
  m.scale.set(w, h, w);
  m.position.y = h / 2;
  m.name = `placeholder:${label}`;
  g.add(m);
  return g;
}
