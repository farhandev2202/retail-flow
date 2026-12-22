import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function buildUpdater(root = process.cwd()) {
  const releaseDir = resolve(root, 'release');
  mkdirSync(releaseDir, { recursive: true });
  const source = join(root, 'updater', 'RetailUpdater.cs');
  const output = join(releaseDir, 'RetailUpdater.exe');
  const icon = join(root, 'public', 'icon.ico');
  if (!existsSync(source)) throw new Error('Sumber updater tidak ditemukan: ' + source);
  const candidates = [
    process.env.CSC_PATH,
    'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
    'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe',
  ].filter(Boolean);
  const csc = candidates.find(candidate => existsSync(candidate));
  if (!csc) throw new Error('csc.exe .NET Framework tidak ditemukan. Set CSC_PATH untuk membangun RetailUpdater.exe.');
  const args = ['/nologo', '/optimize+', '/target:winexe', '/r:System.Windows.Forms.dll', '/out:' + output, source];
  if (existsSync(icon)) args.push('/win32icon:' + icon);
  execFileSync(csc, args, { cwd: root, stdio: 'inherit' });
  return output;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(buildUpdater());
}
