import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { generatePin, validPin } from './pin-auth.ts';

export interface AppConfig {
  dataDir: string;
  admin: {
    host: string;
    port: number;
    openBrowser: boolean;
    pin: string;
  };
  warehouse: {
    enabled: boolean;
    host: string;
    port: number;
    pin: string;
  };
  retailMysql: {
    cliPath: string;
    host: string;
    port: number;
    database: string;
    user: string;
    password: string;
  };
  updateFeedUrl: string;
  autoCheckUpdates: boolean;
}

export const DEFAULT_UPDATE_FEED = 'https://github.com/farhandev2202/retail-flow/releases/latest/download/latest.json';

interface RawConfig {
  // Simple flat keys
  serverIp?: string;
  adminHost?: string;
  adminPort?: number;
  adminPin?: string;
  openBrowser?: boolean;
  warehouseEnabled?: boolean;
  warehousePort?: number;
  warehousePin?: string;
  dataDir?: string;
  mysqlCli?: string;
  dbHost?: string;
  dbPort?: number;
  database?: string;
  user?: string;
  password?: string;
  updateFeedUrl?: string;
  autoCheckUpdates?: boolean;
  // Backward-compatible nested keys
  admin?: Partial<AppConfig['admin']>;
  warehouse?: Partial<AppConfig['warehouse']>;
  retailMysql?: Partial<AppConfig['retailMysql']>;
}

const defaultSimpleConfig = {
  serverIp: '0.0.0.0',
  adminPort: 5173,
  warehousePort: 5175,
  dbHost: '127.0.0.1',
  dbPort: 3306,
  database: '',
  user: 'root',
  password: '',
};

export function detectLanIp(): string {
  const candidates: string[] = [];
  for (const entries of Object.values(networkInterfaces())) {
    for (const info of entries ?? []) {
      if (info.family === 'IPv4' && !info.internal) candidates.push(info.address);
    }
  }
  return (
    candidates.find((ip) => ip.startsWith('192.168.')) ??
    candidates.find((ip) => ip.startsWith('10.')) ??
    candidates.find((ip) => /^172\.(1[6-9]|2\d|3[01])\./.test(ip)) ??
    candidates[0] ??
    '127.0.0.1'
  );
}

export function detectMysqlCli(bundledBaseDir = process.cwd()): string {
  // 0. Bundled MySQL client shipped next to the exe (release/mysql/mysql.exe)
  for (const candidate of [join(bundledBaseDir, 'mysql', 'mysql.exe'), join(bundledBaseDir, 'mysql', 'bin', 'mysql.exe')]) {
    if (existsSync(candidate)) return candidate;
  }

  // 1. Check Laragon mysql installations (prefer newest MySQL 8+ client)
  const laragonBases = ['D:\\laragon\\bin\\mysql', 'C:\\laragon\\bin\\mysql'];
  for (const base of laragonBases) {
    if (!existsSync(base)) continue;
    try {
      const entries = readdirSync(base, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort()
        .reverse();
      for (const dir of entries) {
        const candidate = join(base, dir, 'bin', 'mysql.exe');
        if (existsSync(candidate)) return candidate;
      }
    } catch {
      // Ignore unreadable directory.
    }
  }

  // 2. Check XAMPP common paths
  for (const candidate of ['C:\\xampp\\mysql\\bin\\mysql.exe', 'D:\\xampp\\mysql\\bin\\mysql.exe']) {
    if (existsSync(candidate)) return candidate;
  }

  // 3. Check system PATH
  try {
    const out = execFileSync(process.platform === 'win32' ? 'where.exe' : 'which', ['mysql'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    });
    const first = out.split(/\r?\n/).map((s) => s.trim()).find((s) => s && existsSync(s));
    if (first) return first;
  } catch {
    // Ignore if mysql is not in PATH.
  }

  // 4. Fallback AppServ (note: older MySQL 5.x clients may lack --no-login-paths)
  for (const candidate of ['C:\\Appserv\\mysql\\bin\\mysql.exe', 'D:\\Appserv\\mysql\\bin\\mysql.exe']) {
    if (existsSync(candidate)) return candidate;
  }

  return '';
}

export function resolveAppBaseDir(): string {
  try {
    const sea = process.getBuiltinModule?.('node:sea') as { isSea?: () => boolean } | undefined;
    if (sea?.isSea?.()) return dirname(process.execPath);
  } catch {
    // Fallback to cwd when running directly with node.
  }
  return process.cwd();
}

export function loadOrCreateAppConfig(baseDir: string): {
  config: AppConfig;
  configPath: string;
  created: boolean;
  pinsChanged: boolean;
  mysqlAutoDetected: boolean;
} {
  const configPath = join(baseDir, 'config.json');
  let created = false;
  if (!existsSync(configPath)) {
    writeFileSync(configPath, JSON.stringify(defaultSimpleConfig, null, 2) + '\n', 'utf8');
    created = true;
  }

  let parsed: RawConfig;
  try {
    const raw = readFileSync(configPath, 'utf8').replace(/^\uFEFF/, '');
    parsed = JSON.parse(raw) as RawConfig;
  } catch (err) {
    throw new Error(`File config.json tidak valid: ${err instanceof Error ? err.message : String(err)}`);
  }

  const explicitCli = (parsed.mysqlCli ?? parsed.retailMysql?.cliPath ?? '').trim();
  const detectedCli = explicitCli ? '' : detectMysqlCli(baseDir);
  const cliPath = explicitCli || detectedCli;

  let pinsChanged = false;
  const ensurePin = (flat: 'adminPin' | 'warehousePin', nested: 'admin' | 'warehouse', label: string) => {
    const existing = String(parsed[flat] ?? parsed[nested]?.pin ?? '').trim();
    if (existing) {
      if (!validPin(existing)) throw new Error(`${label} di config.json harus 4-12 angka.`);
      return existing;
    }
    const pin = generatePin();
    parsed[flat] = pin;
    pinsChanged = true;
    return pin;
  };
  const adminPin = ensurePin('adminPin', 'admin', 'adminPin');
  const warehousePin = ensurePin('warehousePin', 'warehouse', 'warehousePin');
  if (pinsChanged) writeFileSync(configPath, JSON.stringify(parsed, null, 2) + '\n', 'utf8');

  const config: AppConfig = {
    dataDir: typeof parsed.dataDir === 'string' && parsed.dataDir.trim() ? parsed.dataDir.trim() : './data',
    admin: {
      host: (parsed.adminHost ?? parsed.admin?.host ?? '').trim() || '0.0.0.0',
      port: Number(parsed.adminPort ?? parsed.admin?.port ?? 5173),
      openBrowser: parsed.openBrowser ?? parsed.admin?.openBrowser ?? true,
      pin: adminPin,
    },
    warehouse: {
      enabled: parsed.warehouseEnabled ?? parsed.warehouse?.enabled ?? true,
      host: (parsed.serverIp ?? parsed.warehouse?.host ?? '').trim() || '0.0.0.0',
      port: Number(parsed.warehousePort ?? parsed.warehouse?.port ?? 5175),
      pin: warehousePin,
    },
    retailMysql: {
      cliPath,
      host: parsed.dbHost ?? parsed.retailMysql?.host ?? '127.0.0.1',
      port: Number(parsed.dbPort ?? parsed.retailMysql?.port ?? 3306),
      database: parsed.database ?? parsed.retailMysql?.database ?? '',
      user: parsed.user ?? parsed.retailMysql?.user ?? '',
      password: parsed.password ?? parsed.retailMysql?.password ?? '',
    },
    updateFeedUrl: typeof parsed.updateFeedUrl === 'string' && parsed.updateFeedUrl.trim() ? parsed.updateFeedUrl.trim() : DEFAULT_UPDATE_FEED,
    autoCheckUpdates: parsed.autoCheckUpdates !== false,
  };

  return { config, configPath, created, pinsChanged, mysqlAutoDetected: !explicitCli && !!detectedCli };
}

export function loadRetailEnv(baseDir = process.cwd()): void {
  const envPath = join(baseDir, '.env.retail.local');
  if (existsSync(envPath)) process.loadEnvFile(envPath);
}

export function applyConfigToEnv(config: AppConfig, baseDir: string): { dataDir: string } {
  const dataDir = resolve(baseDir, config.dataDir);
  // Explicit .env.retail.local / process values win; config.json only fills missing values.
  const fill = (key: string, value: string | number) => {
    const text = String(value);
    if (text && !process.env[key]) process.env[key] = text;
  };
  fill('TESTER_RETAIL_CLI', config.retailMysql.cliPath);
  fill('TESTER_RETAIL_HOST', config.retailMysql.host);
  fill('TESTER_RETAIL_PORT', config.retailMysql.port);
  fill('TESTER_RETAIL_DATABASE', config.retailMysql.database);
  fill('TESTER_RETAIL_USER', config.retailMysql.user);
  fill('TESTER_RETAIL_PASSWORD', config.retailMysql.password);

  process.env.WAREHOUSE_HOST = config.warehouse.host;
  process.env.WAREHOUSE_PORT = String(config.warehouse.port);
  return { dataDir };
}
