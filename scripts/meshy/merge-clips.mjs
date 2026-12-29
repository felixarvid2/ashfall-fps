#!/usr/bin/env node
/**
 * Add the animation clips of a Meshy animation GLB to a shipped skinned model, matching nodes by name.
 * Mesh, skin and textures of the shipped file are left as they are.
 *
 *   node scripts/meshy/merge-clips.mjs <animation.glb> <public/assets/meshy/enemies/name.glb>
 *        [--drop Clip,Clip]      leave these clips out (and remove them if already there)
 *        [--in-place Clip,Clip]  hold the hips over their first spot (x and z), so a lunging clip does not slide
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { PropertyType } from '@gltf-transform/core';
import { prune, resample } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { Matrix4, Vector3 } from 'three';

const argv = process.argv.slice(2);
const list = (flag) => new Set(argv.includes(flag) ? argv[argv.indexOf(flag) + 1].split(',') : []);
const drop = list('--drop');
const inPlace = list('--in-place');
const [from, into] = argv;
if (!from || !into) throw new Error('usage: merge-clips.mjs <animation.glb> <shipped.glb>');
await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const src = await io.read(from);
const dst = await io.read(into);
const nodes = new Map(dst.getRoot().listNodes().map((n) => [n.getName(), n]));
const have = new Set(dst.getRoot().listAnimations().map((a) => a.getName()));
const buffer = dst.getRoot().listBuffers()[0];
const copy = (acc) => dst.createAccessor().setType(acc.getType()).setArray(acc.getArray().slice()).setNormalized(acc.getNormalized()).setBuffer(buffer);

const added = [];
for (const anim of src.getRoot().listAnimations()) {
  if (have.has(anim.getName()) || drop.has(anim.getName())) continue;
  const out = dst.createAnimation(anim.getName());
  for (const ch of anim.listChannels()) {
    const node = nodes.get(ch.getTargetNode().getName());
    if (!node) throw new Error(`no node "${ch.getTargetNode().getName()}" in ${into}`);
    const s = ch.getSampler();
    const sampler = dst.createAnimationSampler().setInput(copy(s.getInput())).setOutput(copy(s.getOutput())).setInterpolation(s.getInterpolation());
    out.addSampler(sampler).addChannel(dst.createAnimationChannel().setTargetNode(node).setTargetPath(ch.getTargetPath()).setSampler(sampler));
  }
  added.push(anim.getName());
}
for (const anim of dst.getRoot().listAnimations()) {
  if (drop.has(anim.getName())) {
    for (const c of anim.listChannels()) c.dispose();
    for (const sm of anim.listSamplers()) sm.dispose();
    anim.dispose();
  } else if (inPlace.has(anim.getName())) {
    for (const ch of anim.listChannels()) {
      const node = ch.getTargetNode();
      if (node.getName() !== 'Hips' || ch.getTargetPath() !== 'translation') continue;
      const out = ch.getSampler().getOutput();
      // The hips' parents only scale and rotate, so work in the parent's world axes.
      const parent = dst.getRoot().listNodes().find((n) => n.listChildren().includes(node));
      const m = new Matrix4().extractRotation(new Matrix4().fromArray(parent.getWorldMatrix()));
      const inv = m.clone().invert();
      const first = new Vector3(...out.getElement(0, [])).applyMatrix4(m);
      const array = new Float32Array(out.getCount() * 3);
      for (let i = 0; i < out.getCount(); i++) {
        const v = new Vector3(...out.getElement(i, [])).applyMatrix4(m);
        v.x = first.x;
        v.z = first.z;
        array.set(v.applyMatrix4(inv).toArray(), i * 3);
      }
      out.setNormalized(false).setArray(array);
    }
  }
}
await dst.transform(resample(), prune({ propertyTypes: [PropertyType.ACCESSOR] }));
await io.write(into, dst);
console.log(into, '+', added.join(', ') || '(nothing)');
