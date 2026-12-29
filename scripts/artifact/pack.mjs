#!/usr/bin/env node
/**
 * Artifact build: the claude.ai artifact host does not serve .glb files, so after
 * `VITE_MODEL_FORMAT=json vite build --outDir dist-artifact` every GLB in the output is replaced by
 * `<name>.glb.json` = {"glb": "<base64>", "lods"?: {"<name>_lod1.glb": "<base64>"}} (decoded by
 * src/render/assets.ts), and dev-only
 * licence text files stay as .txt. Usage: node scripts/artifact/pack.mjs dist-artifact
 *
 * Prints the file count and size against the publish limits (MCP publish_files: 256 files and
 * 64 MiB per call, 32 MiB per file; later calls append).
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] ?? 'dist-artifact');
let n = 0, bytes = 0;
const LOD = /^(.*)_lod\d+\.glb$/;
const walk = (dir) => {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const names = new Set(entries.map((e) => e.name));
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.glb') && !(LOD.test(e.name) && names.has(e.name.replace(LOD, '$1.glb')))) {
      // LOD files ride inside their LOD0 pack ({"lods": {"x_lod1.glb": base64}}) to stay under the
      // artifact host's 512-file limit; src/render/assets.ts reads them from there.
      const stem = e.name.slice(0, -'.glb'.length);
      const lods = {};
      for (const l of [...names].filter((x) => x.startsWith(stem + '_lod') && LOD.test(x) && x.replace(LOD, '$1') === stem).sort()) {
        lods[l] = fs.readFileSync(path.join(dir, l)).toString('base64');
        fs.rmSync(path.join(dir, l));
      }
      const json = JSON.stringify(Object.keys(lods).length ? { glb: fs.readFileSync(p).toString('base64'), lods } : { glb: fs.readFileSync(p).toString('base64') });
      fs.writeFileSync(p + '.json', json);
      fs.rmSync(p);
      n++;
      bytes += json.length;
    }
  }
};
walk(root);
console.log(`packed ${n} GLB files into .glb.json (${(bytes / 1e6).toFixed(1)} MB)`);

// Publish limits report.
const PER_CALL_FILES = 256, PER_CALL_BYTES = 64 * 1024 * 1024, PER_FILE_BYTES = 32 * 1024 * 1024;
const files = [];
const list = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) list(p);
    else files.push({ file: path.relative(root, p), size: fs.statSync(p).size });
  }
};
list(root);
const total = files.reduce((a, f) => a + f.size, 0);
const largest = files.reduce((a, f) => (f.size > a.size ? f : a), { file: '-', size: 0 });
const calls = Math.max(Math.ceil(files.length / PER_CALL_FILES), Math.ceil(total / PER_CALL_BYTES));
const mib = (b) => (b / 1024 / 1024).toFixed(1);
console.log(`artifact: ${files.length} files, ${mib(total)} MiB, largest ${largest.file} ${mib(largest.size)} MiB, at least ${calls} publish call(s)`);
if (largest.size > PER_FILE_BYTES) {
  console.error(`artifact: ${largest.file} exceeds the 32 MiB per-file limit`);
  process.exitCode = 1;
}
if (files.length > 480) console.warn('artifact: more than ~480 files; consider bundling LOD files into their LOD0 .glb.json');
