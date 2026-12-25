import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, dirname } from 'node:path';
import { rolldown } from 'rolldown';
import { setConsoleSubsystem } from './pe-subsystem.mjs';
import { buildUpdater } from './build-updater.mjs';
import { detectMysqlCli } from '../server/config.ts';

const root = process.cwd();
const buildDir = resolve(root, '.build-exe');
const releaseDir = resolve(root, 'release');
const exePath = join(releaseDir, 'RetailServer.exe');
const blobPath = join(buildDir, 'sea-prep.blob');
const bundlePath = join(buildDir, 'server.cjs');
const seaConfigPath = join(buildDir, 'sea-config.json');
const distDir = join(root, 'dist');
const appVersion = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;

function collectAssets(dir, base = dir, out = {}) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      collectAssets(full, base, out);
    } else if (entry.isFile()) {
      const rel = relative(base, full).replace(/\\/g, '/');
      out[`dist/${rel}`] = full;
    }
  }
  return out;
}

function resolveMysqlClientFiles() {
  const override = process.env.MYSQL_CLIENT_DIR?.trim();
  const cli = override ? join(override, 'mysql.exe') : detectMysqlCli(root);
  if (!cli || !existsSync(cli)) {
    throw new Error('Client MySQL tidak ditemukan untuk dibundel. Set MYSQL_CLIENT_DIR ke folder berisi mysql.exe.');
  }
  const sourceDir = dirname(cli);
  const system32 = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');
  const names = ['mysql.exe', 'libcrypto-3-x64.dll', 'libssl-3-x64.dll', 'msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'];
  const files = {};
  for (const file of names) {
    const from = [join(sourceDir, file), join(system32, file)].find((candidate) => existsSync(candidate));
    if (!from) throw new Error(`File client MySQL tidak ditemukan: ${file} (dicari di ${sourceDir} dan ${system32})`);
    files[file] = from;
  }
  return { sourceDir, files };
}

function copyMysqlClient(targetDir, client) {
  rmSync(targetDir, { recursive: true, force: true });
  mkdirSync(targetDir, { recursive: true });
  for (const [file, from] of Object.entries(client.files)) copyFileSync(from, join(targetDir, file));
  console.log(`      Client MySQL dari ${client.sourceDir} disalin ke ${relative(root, targetDir)} (${Object.keys(client.files).length} file)`);
}

console.log('[1/7] Membersihkan folder sementara .build-exe ...');
rmSync(buildDir, { recursive: true, force: true });
mkdirSync(buildDir, { recursive: true });
mkdirSync(releaseDir, { recursive: true });

console.log('[2/7] Menjalankan build frontend (npm run build) ...');
execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], {
  cwd: root,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

console.log('[3/7] Membundle server/prod-server.ts menjadi CommonJS ...');
const bundle = await rolldown({
  input: join(root, 'server', 'prod-server.ts'),
  platform: 'node',
  transform: { define: { __APP_VERSION__: JSON.stringify(appVersion) } },
});
await bundle.write({
  file: bundlePath,
  format: 'cjs',
  codeSplitting: false,
});
await bundle.close();

console.log('[4/7] Membuat Node.js SEA blob (beserta aset dist/ & client MySQL di dalam .exe) ...');
const frontendAssets = collectAssets(distDir);
const mysqlClient = resolveMysqlClientFiles();
const mysqlAssets = Object.fromEntries(Object.entries(mysqlClient.files).map(([name, from]) => [`mysql/${name}`, from]));
const assets = { ...frontendAssets, ...mysqlAssets };
console.log(`      Aset frontend disematkan: ${Object.keys(frontendAssets).length} file`);
console.log(`      Client MySQL disematkan: ${Object.keys(mysqlAssets).length} file`);
writeFileSync(
  seaConfigPath,
  JSON.stringify(
    {
      main: bundlePath,
      output: blobPath,
      disableExperimentalSEAWarning: true,
      useSnapshot: false,
      useCodeCache: false,
      assets,
    },
    null,
    2,
  ),
  'utf8',
);
execFileSync(process.execPath, ['--experimental-sea-config', seaConfigPath], {
  cwd: root,
  stdio: 'inherit',
});

console.log('[5/7] Membuat release/RetailServer.exe & merapikan folder release ...');
if (existsSync(exePath)) rmSync(exePath, { force: true });
copyFileSync(process.execPath, exePath);

execFileSync(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  [
    '--yes',
    'postject',
    exePath,
    'NODE_SEA_BLOB',
    blobPath,
    '--sentinel-fuse',
    'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
  ],
  { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' },
);

const iconPath = join(root, 'public', 'icon.ico');
if (existsSync(iconPath)) {
  console.log('      Memasang ikon logo ke RetailServer.exe ...');
  try {
    execFileSync(
      process.platform === 'win32' ? 'npx.cmd' : 'npx',
      [
        '--yes',
        'resedit-cli',
        '--in', exePath,
        '--out', exePath,
        '--icon', `1,${iconPath}`,
        '--ignore-signed',
      ],
      { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' },
    );
  } catch {
    console.warn('      [Peringatan] Gagal memasang ikon .exe (lanjut tanpa ikon custom).');
  }
}

console.log('      Mengatur EXE menjadi console subsystem + handoff ke Windows Console Host berikon aplikasi ...');
const previousSubsystem = setConsoleSubsystem(exePath);
if (previousSubsystem !== 2 && previousSubsystem !== 3) {
  throw new Error(`Subsystem PE tidak dikenal: ${previousSubsystem}`);
}

// Hapus folder release/dist agar folder release cukup berisi .exe, config.json, dan data/
rmSync(join(releaseDir, 'dist'), { recursive: true, force: true });

const releaseConfig = join(releaseDir, 'config.json');
if (!existsSync(releaseConfig)) {
  copyFileSync(join(root, 'config.example.json'), releaseConfig);
}

console.log('[6/7] Menyalin client MySQL ke release/mysql ...');
copyMysqlClient(join(releaseDir, 'mysql'), mysqlClient);

console.log('[7/7] Membangun RetailUpdater.exe ...');
const updaterPath = buildUpdater(root);

console.log(`\nSELESAI! Hasil build mandiri (tanpa folder dist/) versi ${appVersion} ada di:`);
console.log(`  - ${exePath}`);
console.log(`  - ${updaterPath}`);
console.log(`  - ${join(releaseDir, 'mysql')} (client MySQL bawaan, tanpa instalasi di PC lain)`);
console.log(`  - ${releaseConfig}`);
console.log(`  - ${join(releaseDir, 'data')} (otomatis dibuat/dipakai saat server berjalan)`);
