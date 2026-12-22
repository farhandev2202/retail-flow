import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = process.cwd();
const releaseDir = resolve(root, 'release');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const version = String(pkg.version);
const exe = join(releaseDir, 'RetailServer.exe');
const updater = join(releaseDir, 'RetailUpdater.exe');
if (!existsSync(exe) || !existsSync(updater)) throw new Error('Jalankan npm run build:exe terlebih dahulu.');
const assetName = `RetailServer-${version}.exe`;
const assetPath = join(releaseDir, assetName);
copyFileSync(exe, assetPath);
const hash = createHash('sha256');
for await (const chunk of createReadStream(assetPath)) hash.update(chunk);
const sha256 = hash.digest('hex');
const manifest = {
  version,
  minVersion: process.env.MIN_VERSION || '1.0.0',
  url: `https://github.com/farhandev2202/retail-flow/releases/download/v${version}/${assetName}`,
  sha256,
  size: statSync(assetPath).size,
  publishedAt: new Date().toISOString(),
  notes: process.env.RELEASE_NOTES || '',
};
writeFileSync(join(releaseDir, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log('Manifest dibuat: ' + join(releaseDir, 'latest.json'));
console.log(JSON.stringify(manifest, null, 2));
console.log('\nUpload ke GitHub Release tag v' + version + ':');
console.log('  - ' + assetPath);
console.log('  - ' + join(releaseDir, 'latest.json'));
console.log('  - ' + updater + ' (untuk instalasi baru)');
