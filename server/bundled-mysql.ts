import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const BUNDLED_MYSQL_FILES = [
  'mysql.exe',
  'libcrypto-3-x64.dll',
  'libssl-3-x64.dll',
  'msvcp140.dll',
  'vcruntime140.dll',
  'vcruntime140_1.dll',
] as const;

/**
 * Extract the MySQL client embedded inside the SEA executable into <baseDir>/mysql.
 * Returns null in dev mode when no embedded assets are present.
 */
export function ensureBundledMysqlClient(baseDir: string, readAsset: (key: string) => Buffer | null): string | null {
  const files: { name: string; data: Buffer }[] = [];
  const missing: string[] = [];
  for (const name of BUNDLED_MYSQL_FILES) {
    const data = readAsset(`mysql/${name}`);
    if (data && data.length > 0) files.push({ name, data });
    else missing.push(name);
  }
  if (files.length === 0) return null;
  if (missing.length > 0) throw new Error(`Aset client MySQL bawaan tidak lengkap: ${missing.join(', ')}`);
  const dir = join(baseDir, 'mysql');
  mkdirSync(dir, { recursive: true });
  for (const { name, data } of files) {
    const dest = join(dir, name);
    let same = false;
    try {
      same = existsSync(dest) && readFileSync(dest).equals(data);
    } catch {
      same = false;
    }
    if (!same) writeFileSync(dest, data);
  }
  return join(dir, 'mysql.exe');
}
