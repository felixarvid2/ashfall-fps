/**
 * Dev-only asset viewer (render-test.html?asset=<path under public/assets>). Not used by the game.
 *
 *   ?asset=meshy/props/weapon_rack_t25.glb            prop mode: eye-height camera (1.7 m), grid floor
 *   &mode=weapon[&flip=1][&len=0.6]                    held-weapon mode: first-person camera, game viewmodel lighting/placement
 *   &mode=crowd&n=12[&height=1.75][&clip=walk]         skinned crowd: SkeletonUtils clones, AnimationMixer per clone
 *   &lod=1|2                                           load <name>_lodN.glb and share LOD0 textures by material name
 *   &yaw=30&dist=3&cy=1.0&pitch=0&fov=60               camera controls (degrees / metres)
 *
 * Exposes window.assetInfo (tris, bounds, clips, mixer results) and window.viewer.renderAt(seconds, clipIndex?).
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MUZZLE_OFFSET } from './types';

export async function runAssetViewer(canvas: HTMLCanvasElement, hud: HTMLElement, params: URLSearchParams): Promise<void> {
  const file = params.get('asset')!;
  const mode = params.get('mode') ?? 'prop';
  const lodN = Number(params.get('lod') ?? 0);
  const base = import.meta.env.BASE_URL + 'assets/';
  const num = (k: string, d: number) => (params.has(k) ? Number(params.get(k)) : d);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(1);
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(mode === 'weapon' ? 0x2a2420 : 0x1c1a18);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.32;
  scene.add(new THREE.AmbientLight(0x8a7060, 0.4));
  const key = new THREE.DirectionalLight(0xffc896, 1.05);
  key.position.set(-1.5, 2, 1);
  scene.add(key);
  const rim = new THREE.PointLight(0xff6a20, mode === 'weapon' ? 4 : 2, 6, 1.5);
  rim.position.set(0.6, mode === 'weapon' ? -0.4 : 1.2, 0.8);
  scene.add(rim);
  if (mode !== 'weapon') {
    const grid = new THREE.GridHelper(20, 40, 0x886644, 0x443322);
    scene.add(grid);
  }

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(base + file);
  const info: Record<string, unknown> = { file, mode, errors: [] as string[] };
  const countTris = (o: THREE.Object3D) => {
    let t = 0;
    o.traverse((m) => {
      const mesh = m as THREE.Mesh;
      if (!mesh.isMesh) return;
      const g = mesh.geometry;
      t += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    });
    return t;
  };

  // LOD texture sharing: copy LOD0 maps by material name onto the (image-less) LOD material.
  if (lodN > 0) {
    const lod = await loader.loadAsync(base + file.replace(/\.glb$/, `_lod${lodN}.glb`));
    const byName = new Map<string, THREE.MeshStandardMaterial>();
    gltf.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m && (o as THREE.Mesh).isMesh) byName.set(m.name, m);
    });
    let shared = 0;
    lod.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const m = mesh.material as THREE.MeshStandardMaterial;
      const src = byName.get(m.name);
      if (src) {
        m.map = src.map; m.normalMap = src.normalMap; m.metalnessMap = src.metalnessMap; m.roughnessMap = src.roughnessMap; m.emissiveMap = src.emissiveMap;
        m.metalness = src.metalness; m.roughness = src.roughness; m.emissive.copy(src.emissive); m.emissiveIntensity = src.emissiveIntensity;
        m.needsUpdate = true;
        shared++;
      }
    });
    info.lodShared = shared;
    info.lodTris = countTris(lod.scene);
    gltf.scene = lod.scene;
  }
  info.tris = countTris(gltf.scene);
  info.clips = gltf.animations.map((a) => `${a.name}:${a.duration.toFixed(2)}s`);

  const camera = new THREE.PerspectiveCamera(num('fov', mode === 'weapon' ? 60 : 70), innerWidth / innerHeight, 0.01, 100);
  const mixers: THREE.AnimationMixer[] = [];
  const actions: THREE.AnimationAction[] = [];

  if (mode === 'weapon') {
    const L = num('len', 0.6);
    const holder = new THREE.Group();
    const obj = gltf.scene;
    const bb = new THREE.Box3().setFromObject(obj);
    const size = bb.getSize(new THREE.Vector3());
    const s = L / size.x;
    obj.scale.setScalar(s);
    obj.updateMatrixWorld(true);
    holder.add(obj);
    // viewmodel convention: muzzle at -X, rotate so -X -> -Z. flip=1 swaps ends.
    holder.rotation.y = -Math.PI / 2 + (params.get('flip') ? Math.PI : 0);
    holder.updateMatrixWorld(true);
    const b2 = new THREE.Box3().setFromObject(holder);
    const m = MUZZLE_OFFSET.arc_scattergun;
    // muzzle = front-most point (min z), centred on x/y of bbox at that end
    holder.position.set(m.x - (b2.min.x + b2.max.x) / 2 + num('dx', 0), m.y - (b2.min.y + b2.max.y) / 2 + num('dy', 0.06), m.z - b2.min.z);
    scene.add(holder);
    camera.position.set(0, 0, 0);
    camera.rotation.set(THREE.MathUtils.degToRad(num('pitch', 0)), THREE.MathUtils.degToRad(num('yaw', 0)), 0);
    // viewmodel-ish extra lights relative to camera
    info.heldSize = size.toArray().map((v) => +(v * s).toFixed(3));
  } else if (mode === 'crowd') {
    const n = num('n', 9);
    const height = num('height', 1.75);
    const cols = Math.ceil(Math.sqrt(n));
    const clipName = params.get('clip');
    // measure one clone to normalise: Meshy rigs are already metre-scaled, but verify.
    const probe = cloneSkinned(gltf.scene);
    probe.updateMatrixWorld(true);
    const pb = new THREE.Box3().setFromObject(probe, true);
    info.rigBounds = { size: pb.getSize(new THREE.Vector3()).toArray().map((v) => +v.toFixed(3)), min: pb.min.toArray().map((v) => +v.toFixed(3)) };
    const rootScale = params.has('fit') ? height / (pb.max.y - pb.min.y) : 1;
    let cloneOk = true;
    for (let i = 0; i < n; i++) {
      const inst = cloneSkinned(gltf.scene);
      const wrap = new THREE.Group();
      wrap.add(inst);
      wrap.scale.setScalar(rootScale);
      wrap.position.set((i % cols - (cols - 1) / 2) * num('gap', 2.2), 0, -Math.floor(i / cols) * num('gap', 2.2));
      wrap.rotation.y = num('face', 0) * (Math.PI / 180);
      scene.add(wrap);
      const mx = new THREE.AnimationMixer(inst);
      mixers.push(mx);
      if (gltf.animations.length) {
        const clip = clipName ? (gltf.animations.find((a) => a.name === clipName) ?? gltf.animations[0]) : gltf.animations[i % gltf.animations.length];
        const act = mx.clipAction(clip);
        act.play();
        actions.push(act);
      }
      // sanity: skinned meshes in clone must reference their own skeleton, not the source's
      inst.traverse((o) => {
        const sm = o as THREE.SkinnedMesh;
        if (sm.isSkinnedMesh) {
          sm.frustumCulled = false;
          let src: THREE.SkinnedMesh | null = null;
          gltf.scene.traverse((q) => { if ((q as THREE.SkinnedMesh).isSkinnedMesh && q.name === sm.name) src = q as THREE.SkinnedMesh; });
          if (src && (src as THREE.SkinnedMesh).skeleton === sm.skeleton) cloneOk = false;
        }
      });
    }
    info.cloneOk = cloneOk;
    info.mixerClips = gltf.animations.map((a) => `${a.name}:${a.tracks.length}tracks`);
    camera.position.set(0, num('cy', 1.4), num('dist', 8));
    camera.lookAt(0, num('cy', 1.0) - 0.2, -Math.floor(n / cols / 2) * 2.2);
  } else {
    const obj = gltf.scene;
    obj.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(obj);
    scene.add(obj);
    const yaw = THREE.MathUtils.degToRad(num('yaw', 30));
    const dist = num('dist', 3.2);
    const target = new THREE.Vector3(0, num('cy', (bb.min.y + bb.max.y) / 2), 0);
    camera.position.set(Math.sin(yaw) * dist, params.has('eye') ? num('eye', 1.7) : 1.7, Math.cos(yaw) * dist);
    camera.lookAt(target);
    info.bounds = { min: bb.min.toArray().map((v) => +v.toFixed(3)), max: bb.max.toArray().map((v) => +v.toFixed(3)) };
  }

  const viewer = {
    renderAt(t = 0, clipIndex?: number) {
      mixers.forEach((m, i) => {
        if (clipIndex !== undefined && gltf.animations[clipIndex]) {
          m.stopAllAction();
          const a = m.clipAction(gltf.animations[clipIndex]);
          a.play();
        }
        m.setTime(t + i * 0.13);
      });
      renderer.render(scene, camera);
    },
    setCamera(x: number, y: number, z: number, tx: number, ty: number, tz: number) {
      camera.position.set(x, y, z);
      camera.lookAt(tx, ty, tz);
    },
    renderer,
  };
  (window as unknown as { viewer: typeof viewer; assetInfo: typeof info }).viewer = viewer;
  (window as unknown as { assetInfo: typeof info }).assetInfo = info;
  window.addEventListener('error', (e) => (info.errors as string[]).push(String(e.message)));
  viewer.renderAt(num('t', 0));
  hud.textContent = `${file} ${mode} tris ${info.tris}`;
  (window as unknown as { devReady: boolean }).devReady = true;
}
