/** A shipped skinned GLB as a bare THREE skeleton plus its clips, readable in node (no textures, no GPU). */
import * as THREE from 'three';
import { NodeIO, type Node } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { ASSETS } from '../src/content/assets';

export async function houndRig(asset: string): Promise<{ root: THREE.Object3D; clips: Map<string, THREE.AnimationClip> }> {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.read(`public/assets/${ASSETS[asset]!.file}`);
  const name = (n: Node) => THREE.PropertyBinding.sanitizeNodeName(n.getName());
  const build = (n: Node): THREE.Object3D => {
    const o = new THREE.Object3D();
    o.name = name(n);
    o.position.fromArray(n.getTranslation());
    o.quaternion.fromArray(n.getRotation());
    o.scale.fromArray(n.getScale());
    for (const c of n.listChildren()) o.add(build(c));
    made.set(n, o);
    return o;
  };
  const scene = doc.getRoot().listScenes()[0]!;
  const wrap = new THREE.Group();
  const made = new Map<Node, THREE.Object3D>();
  for (const n of scene.listChildren()) wrap.add(build(n));
  wrap.updateMatrixWorld(true);
  // sized and stood on the floor as makeSkinned does it, from the skinned vertices in the rest pose
  const box = new THREE.Box3();
  const v = new THREE.Vector3(), sum = new THREE.Vector3(), part = new THREE.Vector3();
  for (const node of doc.getRoot().listNodes()) {
    const skin = node.getSkin(), mesh = node.getMesh();
    if (!skin || !mesh) continue;
    const ibm = skin.getInverseBindMatrices()!;
    const el: number[] = [];
    const joints = skin.listJoints().map((j, i) => new THREE.Matrix4().multiplyMatrices(made.get(j)!.matrixWorld, new THREE.Matrix4().fromArray(ibm.getElement(i, el))));
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')!, ji = prim.getAttribute('JOINTS_0')!, jw = prim.getAttribute('WEIGHTS_0')!;
      const p: number[] = [], j: number[] = [], w: number[] = [];
      for (let i = 0; i < pos.getCount(); i++) {
        v.fromArray(pos.getElement(i, p));
        ji.getElement(i, j);
        jw.getElement(i, w);
        sum.set(0, 0, 0);
        for (let k = 0; k < 4; k++) if (w[k]) sum.addScaledVector(part.copy(v).applyMatrix4(joints[j[k]!]!), w[k]!);
        box.expandByPoint(sum);
      }
    }
  }
  const s = ASSETS[asset]!.heightMeters! / (box.max.y - box.min.y);
  wrap.scale.setScalar(s);
  wrap.position.set((-(box.max.x + box.min.x) / 2) * s, -box.min.y * s, (-(box.max.z + box.min.z) / 2) * s);
  const root = new THREE.Group();
  root.add(wrap);
  const clips = new Map<string, THREE.AnimationClip>();
  for (const a of doc.getRoot().listAnimations()) {
    const tracks = a.listChannels().map((ch) => {
      const s = ch.getSampler()!;
      const path = ch.getTargetPath()!;
      const input = s.getInput()!, output = s.getOutput()!;
      const times = Float32Array.from({ length: input.getCount() }, (_, i) => input.getScalar(i));
      const size = output.getElementSize();
      const values = new Float32Array(output.getCount() * size);
      const el: number[] = [];
      for (let i = 0; i < output.getCount(); i++) values.set(output.getElement(i, el), i * size);
      const id = `${name(ch.getTargetNode()!)}.${path === 'rotation' ? 'quaternion' : path === 'translation' ? 'position' : 'scale'}`;
      return path === 'rotation' ? new THREE.QuaternionKeyframeTrack(id, times, values) : new THREE.VectorKeyframeTrack(id, times, values);
    });
    clips.set(a.getName(), new THREE.AnimationClip(a.getName(), -1, tracks));
  }
  return { root, clips };
}
