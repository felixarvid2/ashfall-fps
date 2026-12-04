#!/usr/bin/env node
/**
 * Artifact build: the claude.ai artifact host does not serve .glb files, so after
 * `VITE_MODEL_FORMAT=json vite build --outDir dist-artifact` every GLB in the output is replaced by
 * `<name>.glb.json` = {"glb": "<base64>"} (decoded by src/render/assets.ts), and dev-only
 * licence text files stay as .txt. Usage: node scripts/artifact/pack.mjs dist-artifact
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] ?? 'dist-artifact');
let n = 0, bytes = 0;
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.glb')) {
      const json = JSON.stringify({ glb: fs.readFileSync(p).toString('base64') });
      fs.writeFileSync(p + '.json', json);
      fs.rmSync(p);
      n++;
      bytes += json.length;
    }
  }
};
walk(root);
console.log(`packed ${n} GLB files into .glb.json (${(bytes / 1e6).toFixed(1)} MB)`);
