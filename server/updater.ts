import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream, existsSync, readFileSync, statSync } from 'node:fs';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { APP_VERSION } from './app-version.ts';

const MAX_UPDATE_BYTES = 512 * 1024 * 1024;
const MANIFEST_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;

export type UpdateStatusValue = 'disabled' | 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'up-to-date' | 'error' | 'applying';

export interface UpdateStatus {
  enabled: boolean;
  currentVersion: string;
  status: UpdateStatusValue;
  feedUrl: string;
  latestVersion?: string;
  notes?: string;
  publishedAt?: string;
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
  error?: string;
  lastCheckedAt?: string;
}

export interface UpdateManifest {
  version: string;
  url: string;
  sha256: string;
  size?: number;
  notes?: string;
  publishedAt?: string;
  minVersion?: string;
}

export interface UpdaterOptions {
  dataDir: string;
  baseDir?: string;
  feedUrl?: string;
  enabled?: boolean;
  currentVersion?: string;
  targetFile?: string;
  updaterFile?: string;
  fetchImpl?: typeof fetch;
  spawnProcess?: (file: string, args: string[]) => void;
}

export function compareVersions(a: string, b: string): number {
  const clean = (value: string) => value.trim().replace(/^v/i, '').split(/[+-]/)[0].split('.').map(part => Number(part) || 0);
  const left = clean(a), right = clean(b), length = Math.max(left.length, right.length, 3);
  for (let index = 0; index < length; index++) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

const versionPattern = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
function validUpdateUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:') return true;
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname);
  } catch {
    return false;
  }
}

export function parseUpdateManifest(value: unknown): UpdateManifest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Format manifest update tidak valid.');
  const raw = value as Record<string, unknown>;
  const version = typeof raw.version === 'string' ? raw.version.trim().replace(/^v/i, '') : '';
  if (!versionPattern.test(version)) throw Error('Versi manifest update tidak valid.');
  if (typeof raw.url !== 'string' || !validUpdateUrl(raw.url)) throw Error('URL update harus HTTPS.');
  if (typeof raw.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(raw.sha256)) throw Error('Checksum update tidak valid.');
  if (raw.size !== undefined && (typeof raw.size !== 'number' || !Number.isSafeInteger(raw.size) || raw.size <= 0 || raw.size > MAX_UPDATE_BYTES)) throw Error('Ukuran update tidak valid.');
  if (raw.notes !== undefined && (typeof raw.notes !== 'string' || raw.notes.length > 4000)) throw Error('Catatan update tidak valid.');
  if (raw.publishedAt !== undefined && (typeof raw.publishedAt !== 'string' || raw.publishedAt.length > 100)) throw Error('Tanggal update tidak valid.');
  if (raw.minVersion !== undefined && (typeof raw.minVersion !== 'string' || !versionPattern.test(raw.minVersion.replace(/^v/i, '')))) throw Error('Versi minimum update tidak valid.');
  return {
    version,
    url: raw.url,
    sha256: raw.sha256.toLowerCase(),
    ...(raw.size !== undefined ? { size: raw.size as number } : {}),
    ...(raw.notes !== undefined ? { notes: raw.notes as string } : {}),
    ...(raw.publishedAt !== undefined ? { publishedAt: raw.publishedAt as string } : {}),
    ...(raw.minVersion !== undefined ? { minVersion: String(raw.minVersion).replace(/^v/i, '') } : {}),
  };
}

async function hashFile(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

export function createUpdateManager(options: UpdaterOptions) {
  const targetFile = options.targetFile ?? process.execPath;
  const baseDir = options.baseDir ?? dirname(targetFile);
  const updatesDir = join(options.dataDir, 'updates');
  const stateFile = join(updatesDir, 'state.json');
  const updaterFile = options.updaterFile ?? join(baseDir, 'RetailUpdater.exe');
  const feedUrl = options.feedUrl ?? '';
  const fetchImpl = options.fetchImpl ?? fetch;
  const enabled = options.enabled ?? false;
  const currentVersion = options.currentVersion ?? APP_VERSION;
  let manifest: UpdateManifest | null = null;
  let pending: { file: string; manifest: UpdateManifest } | null = null;
  let downloading = false;
  let status: UpdateStatus = { enabled, currentVersion, status: enabled ? 'idle' : 'disabled', feedUrl, progress: 0, downloadedBytes: 0, totalBytes: 0 };

  const updateFile = (version: string) => join(updatesDir, `RetailServer-${version}.exe`);
  const snapshot = (): UpdateStatus => ({ ...status });

  try {
    if (enabled && existsSync(stateFile)) {
      const saved = JSON.parse(readFileSync(stateFile, 'utf8')) as UpdateManifest;
      const parsed = parseUpdateManifest(saved);
      const file = updateFile(parsed.version);
      if (existsSync(file) && (!parsed.size || statSync(file).size === parsed.size) && compareVersions(parsed.version, currentVersion) > 0) {
        manifest = parsed;
        pending = { file, manifest: parsed };
        status = { ...status, status: 'ready', latestVersion: parsed.version, notes: parsed.notes, publishedAt: parsed.publishedAt, progress: 100, downloadedBytes: statSync(file).size, totalBytes: statSync(file).size };
      }
    }
  } catch {
    // State file rusak diabaikan; update akan diunduh ulang.
  }

  async function persistReady(parsed: UpdateManifest) {
    await mkdir(updatesDir, { recursive: true });
    await writeFile(stateFile, JSON.stringify(parsed, null, 2), 'utf8');
  }

  async function check(auto = false): Promise<UpdateStatus> {
    if (!enabled) return snapshot();
    if (!validUpdateUrl(feedUrl)) {
      status = { ...status, status: 'error', error: 'URL feed update tidak valid atau bukan HTTPS.' };
      return snapshot();
    }
    if (status.status === 'checking' || status.status === 'downloading' || status.status === 'applying') return snapshot();
    status = { ...status, status: 'checking', error: undefined };
    try {
      const separator = feedUrl.includes('?') ? '&' : '?';
      const response = await fetchImpl(feedUrl + separator + '_=' + Date.now(), { cache: 'no-store', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(MANIFEST_TIMEOUT_MS) });
      if (!response.ok) throw Error(response.status === 404 ? 'Belum ada rilis update yang tersedia di feed GitHub Releases (latest.json tidak ditemukan).' : 'Server update merespons HTTP ' + response.status + '.');
      const parsed = parseUpdateManifest(await response.json());
      const lastCheckedAt = new Date().toISOString();
      if (parsed.minVersion && compareVersions(currentVersion, parsed.minVersion) < 0) {
        manifest = null;
        pending = null;
        status = { ...status, status: 'error', latestVersion: parsed.version, notes: parsed.notes, publishedAt: parsed.publishedAt, lastCheckedAt, progress: 0, downloadedBytes: 0, totalBytes: parsed.size ?? 0, error: `Pembaruan ini membutuhkan minimal versi ${parsed.minVersion}. Versi terpasang ${currentVersion}.` };
        return snapshot();
      }
      manifest = parsed;
      if (compareVersions(parsed.version, currentVersion) <= 0) {
        pending = null;
        status = { ...status, status: 'up-to-date', latestVersion: parsed.version, notes: parsed.notes, publishedAt: parsed.publishedAt, lastCheckedAt, progress: 0, downloadedBytes: 0, totalBytes: parsed.size ?? 0, error: undefined };
        return snapshot();
      }
      const file = updateFile(parsed.version);
      if (existsSync(file) && (!parsed.size || statSync(file).size === parsed.size) && (await hashFile(file)) === parsed.sha256) {
        pending = { file, manifest: parsed };
        status = { ...status, status: 'ready', latestVersion: parsed.version, notes: parsed.notes, publishedAt: parsed.publishedAt, lastCheckedAt, progress: 100, downloadedBytes: statSync(file).size, totalBytes: statSync(file).size, error: undefined };
        await persistReady(parsed);
        return snapshot();
      }
      status = { ...status, status: 'available', latestVersion: parsed.version, notes: parsed.notes, publishedAt: parsed.publishedAt, lastCheckedAt, progress: 0, downloadedBytes: 0, totalBytes: parsed.size ?? 0, error: undefined };
    } catch (error) {
      status = { ...status, status: 'error', error: error instanceof Error ? error.message : 'Gagal memeriksa update.', lastCheckedAt: new Date().toISOString() };
    }
    if (auto && status.status === 'available') startDownload();
    return snapshot();
  }

  async function downloadTask(parsed: UpdateManifest) {
    await mkdir(updatesDir, { recursive: true });
    const file = updateFile(parsed.version), part = file + '.part';
    await rm(part, { force: true });
    try {
      const response = await fetchImpl(parsed.url, { cache: 'no-store', redirect: 'follow', signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
      if (!response.ok || !response.body) throw Error('Download update gagal: HTTP ' + response.status + '.');
      let bytes = 0;
      const counter = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          bytes += chunk.length;
          if (bytes > MAX_UPDATE_BYTES) { callback(Error('Ukuran update melebihi batas.')); return; }
          status = { ...status, downloadedBytes: bytes, totalBytes: parsed.size ?? bytes, progress: parsed.size ? Math.min(99, Math.floor(bytes / parsed.size * 100)) : 0 };
          callback(null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(response.body as never), counter, createWriteStream(part));
      const info = await stat(part);
      if (parsed.size && info.size !== parsed.size) throw Error('Ukuran file update tidak sesuai manifest.');
      if ((await hashFile(part)) !== parsed.sha256) throw Error('Checksum file update tidak cocok.');
      await rename(part, file);
      await persistReady(parsed);
      pending = { file, manifest: parsed };
      status = { ...status, status: 'ready', latestVersion: parsed.version, notes: parsed.notes, publishedAt: parsed.publishedAt, progress: 100, downloadedBytes: info.size, totalBytes: parsed.size ?? info.size, error: undefined };
    } catch (error) {
      await rm(part, { force: true }).catch(() => {});
      status = { ...status, status: 'error', error: error instanceof Error ? error.message : 'Download update gagal.' };
    } finally {
      downloading = false;
    }
  }

  function startDownload(): UpdateStatus {
    if (!enabled || downloading || status.status === 'ready' || status.status === 'downloading' || status.status === 'applying') return snapshot();
    if (!manifest || compareVersions(manifest.version, currentVersion) <= 0) return snapshot();
    downloading = true;
    const parsed = manifest;
    status = { ...status, status: 'downloading', progress: 0, downloadedBytes: 0, totalBytes: parsed.size ?? 0, error: undefined };
    void downloadTask(parsed);
    return snapshot();
  }

  async function apply(): Promise<UpdateStatus> {
    if (!enabled) throw Error('Pembaruan otomatis hanya tersedia pada versi EXE.');
    if (status.status === 'applying') return snapshot();
    if (!pending || status.status !== 'ready') throw Error('Belum ada update yang siap dipasang.');
    if (process.platform !== 'win32') throw Error('Pembaruan otomatis hanya tersedia untuk Windows.');
    if (!existsSync(updaterFile)) throw Error('RetailUpdater.exe tidak ditemukan di folder aplikasi.');
    if (!existsSync(pending.file)) throw Error('File update tidak ditemukan.');
    if ((await hashFile(pending.file)) !== pending.manifest.sha256) throw Error('File update tidak valid. Unduh ulang.');
    const args = ['--pid', String(process.pid), '--target', targetFile, '--source', pending.file, '--sha256', pending.manifest.sha256, '--restart', targetFile, '--log', join(updatesDir, 'updater.log')];
    if (options.spawnProcess) options.spawnProcess(updaterFile, args);
    else {
      const child = spawn(updaterFile, args, { detached: true, stdio: 'ignore', windowsHide: true });
      child.unref();
    }
    status = { ...status, status: 'applying', progress: 100 };
    return snapshot();
  }

  function startAutoCheck(): () => void {
    if (!enabled || !options.dataDir) return () => {};
    const run = () => { void check(true); };
    const initial = setTimeout(run, 10_000);
    const interval = setInterval(run, 24 * 60 * 60 * 1000);
    return () => { clearTimeout(initial); clearInterval(interval); };
  }

  return { status: snapshot, check, startDownload, apply, startAutoCheck };
}

export type UpdateManager = ReturnType<typeof createUpdateManager>;
