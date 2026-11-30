import sharp from 'sharp';
import fs from 'fs';
const [name]=process.argv.slice(2);
const d=fs.readdirSync('/home/user/ashfall-fps/assets-src/meshy/staging/'+name).find(x=>x.startsWith('text-to-image'));
await sharp(`/home/user/ashfall-fps/assets-src/meshy/staging/${name}/${d}/image_urls_0.png`).resize(512).webp({quality:80}).toFile(`/home/user/ashfall-fps/assets-src/meshy/concepts/${name}.webp`);
