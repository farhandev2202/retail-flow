import { createServer, type Server, type ServerResponse } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { applyConfigToEnv, detectLanIp, loadOrCreateAppConfig, loadRetailEnv, resolveAppBaseDir } from './config.ts';
import { ensureBundledMysqlClient } from './bundled-mysql.ts';
import { createWorkspaceHandler } from './vite-workspace.ts';
import { createWarehouseServer } from './warehouse-server.ts';
import { hasEmbeddedDist, readEmbeddedAsset, readEmbeddedRawAsset } from './static-assets.ts';
import { isPathInside, isPrivatePath } from './private-paths.ts';
import { createUpdateManager } from './updater.ts';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

function listenOn(server: Server, port: number, host: string, label: string, configKey: string): Promise<void> {
  return new Promise((resolveListen, rejectListen) => {
    const onError = (error: NodeJS.ErrnoException) => {
      rejectListen(
        error.code === 'EADDRINUSE'
          ? new Error(`Port ${port} untuk ${label} sudah dipakai aplikasi lain. Ubah ${configKey} di config.json.`)
          : error,
      );
    };
    server.once('error', onError);
    server.listen(port, host, () => {
      server.off('error', onError);
      resolveListen();
    });
  });
}

function setStaticSecurityHeaders(res: ServerResponse): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
}

function openInBrowser(url: string): void {
  try {
    if (process.platform === 'win32') {
      spawn('cmd.exe', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {
    // Non-fatal if browser cannot be opened automatically.
  }
}

function showMessageBox(text: string, title = 'Retail Workbench'): void {
  if (process.platform !== 'win32') return;
  const quote = (value: string) => "'" + value.replace(/'/g, "''") + "'";
  const command = `Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show(${quote(text)},${quote(title)}) | Out-Null`;
  try {
    spawnSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')],
      { windowsHide: true, timeout: 60_000 },
    );
  } catch {
    // Never let a dialog failure crash the server.
  }
}

async function start(): Promise<void> {
  const baseDir = resolveAppBaseDir();
  loadRetailEnv(baseDir);
  ensureBundledMysqlClient(baseDir, readEmbeddedRawAsset);
  const { config, created, pinsChanged, mysqlAutoDetected } = loadOrCreateAppConfig(baseDir);
  const guiMode = process.platform === 'win32' && !process.stdout.isTTY;
  const { dataDir } = applyConfigToEnv(config, baseDir);
  const distDir = resolve(baseDir, 'dist');
  const embeddedMode = hasEmbeddedDist();

  if (!embeddedMode && !existsSync(join(distDir, 'index.html'))) {
    throw new Error(`Folder dist/ belum ditemukan di: ${distDir}\nPastikan folder "dist" berada satu folder dengan aplikasi ini.`);
  }

  mkdirSync(dataDir, { recursive: true });

  const adminPort = config.admin.port;
  const adminHost = config.admin.host;
  if (!Number.isInteger(adminPort) || adminPort < 1024 || adminPort > 65535) {
    throw new Error(`Port admin di config.json tidak valid: ${adminPort}`);
  }

  const updater = createUpdateManager({ dataDir, baseDir, feedUrl: config.updateFeedUrl, enabled: embeddedMode });
  let requestShutdown: (() => void) | undefined;
  let stopAutoUpdate = () => {};
  const workspace = createWorkspaceHandler(dataDir, { pin: config.admin.pin, updater, onApplyUpdate: () => requestShutdown?.() });
  const stopScheduler = workspace.startScheduler();

  const adminServer = createServer((req, res) => {
    let pathname = '/';
    try {
      pathname = decodeURIComponent((req.url ?? '/').split('?')[0]);
    } catch {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'URL tidak valid.' }));
      return;
    }

    if (isPrivatePath(pathname)) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'File privat tidak dapat diakses melalui HTTP.' }));
      return;
    }

    if (pathname.startsWith('/api/')) {
      workspace.middleware(req, res, () => {
        if (!res.headersSent) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: 'Endpoint API tidak ditemukan.' }));
        }
      });
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Metode tidak didukung.' }));
      return;
    }

    void (async () => {
      try {
        const cleanRel = normalize(pathname).replace(/^[/\\]+/, '');
        if (embeddedMode) {
          const direct = cleanRel ? readEmbeddedAsset(cleanRel) : readEmbeddedAsset('index.html');
          if (direct) {
            const ext = extname(cleanRel || 'index.html').toLowerCase();
            res.statusCode = 200;
            setStaticSecurityHeaders(res);
            res.setHeader('Content-Type', MIME_TYPES[ext] ?? 'application/octet-stream');
            res.setHeader('Cache-Control', ext === '.html' ? 'no-store' : 'public, max-age=3600');
            res.end(req.method === 'HEAD' ? undefined : direct);
            return;
          }
          if (extname(cleanRel)) {
            res.statusCode = 404;
            res.end('Not found');
            return;
          }
          const fallbackHtml = readEmbeddedAsset('index.html');
          if (fallbackHtml) {
            res.statusCode = 200;
            setStaticSecurityHeaders(res);
            res.setHeader('Content-Type', MIME_TYPES['.html']);
            res.setHeader('Cache-Control', 'no-store');
            res.end(req.method === 'HEAD' ? undefined : fallbackHtml);
            return;
          }
        }
        const candidate = resolve(distDir, cleanRel || 'index.html');
        const insideDist = isPathInside(distDir, candidate);
        let filePath = join(distDir, 'index.html');

        if (insideDist && cleanRel) {
          try {
            const info = await stat(candidate);
            if (info.isFile()) filePath = candidate;
          } catch {
            // Fall back to SPA index.html for client-side routes without extension.
            if (extname(cleanRel)) {
              res.statusCode = 404;
              res.end('Not found');
              return;
            }
          }
        }

        const ext = extname(filePath).toLowerCase();
        const content = await readFile(filePath);
        res.statusCode = 200;
        setStaticSecurityHeaders(res);
        res.setHeader('Content-Type', MIME_TYPES[ext] ?? 'application/octet-stream');
        res.setHeader('Cache-Control', ext === '.html' ? 'no-store' : 'public, max-age=3600');
        res.end(req.method === 'HEAD' ? undefined : content);
      } catch {
        if (!res.headersSent) {
          res.statusCode = 500;
          res.end('Internal server error');
        }
      }
    })();
  });

  await listenOn(adminServer, adminPort, adminHost, 'admin', 'adminPort');

  let warehouseServer: Server | undefined;
  let warehouseUrl = '(nonaktif)';
  if (config.warehouse.enabled) {
    const wPort = config.warehouse.port;
    const wHost = config.warehouse.host;
    if (!Number.isInteger(wPort) || wPort < 1024 || wPort > 65535) {
      throw new Error(`Port gudang di config.json tidak valid: ${wPort}`);
    }
    const keyFile = join(dataDir, 'warehouse.key');
    if (!existsSync(keyFile)) {
      writeFileSync(keyFile, randomBytes(24).toString('base64url'), { flag: 'wx', mode: 0o600 });
    }
    const key = readFileSync(keyFile, 'utf8').trim();
    warehouseServer = createWarehouseServer({
      host: wHost,
      port: wPort,
      key,
      pin: config.warehouse.pin,
      dbFile: join(dataDir, 'tester.sqlite'),
      distDir,
    });
    await listenOn(warehouseServer, wPort, wHost, 'gudang', 'warehousePort');
    const wDisplayHost = wHost === '0.0.0.0' || wHost === '::' ? detectLanIp() : wHost === '127.0.0.1' ? 'localhost' : wHost;
    warehouseUrl = `http://${wDisplayHost}:${wPort}/warehouse`;
  }

  const lanIp = detectLanIp();
  const adminDisplayHost = adminHost === '0.0.0.0' || adminHost === '::' ? lanIp : adminHost === '127.0.0.1' ? 'localhost' : adminHost;
  const adminUrl = `http://${adminDisplayHost}:${adminPort}`;
  const adminLocalUrl = `http://localhost:${adminPort}`;
  const mysqlReady = !!(config.retailMysql.cliPath && config.retailMysql.database && config.retailMysql.user);

  if (process.stdout.isTTY) {
    process.title = 'Retail Workbench Server — FarhanDev';
    console.clear();
  }

  const cReset = '\x1b[0m';
  const cBold = '\x1b[1m';
  const cDim = '\x1b[2m';
  const cGreen = '\x1b[38;2;46;160;112m';
  const cBgGreen = '\x1b[48;2;19;89;65m\x1b[97m';
  const cWhite = '\x1b[97m';
  const cAmber = '\x1b[33m';
  const useColor = (process.stdout.isTTY || process.env.FORCE_COLOR === '1') && !process.env.NO_COLOR;
  const paint = (code: string, text: string) => (useColor ? `${code}${text}${cReset}` : text);

  const mysqlStatus = mysqlReady
    ? `${paint(cWhite, '●')} Terkonfigurasi ${config.retailMysql.database} ${paint(cDim, `(${config.retailMysql.host}:${config.retailMysql.port}${mysqlAutoDetected ? ' · auto' : ''})`)}`
    : `${paint(cAmber, '○')} Belum dikonfigurasi`;
  const whStatus = config.warehouse.enabled
    ? `${paint(cGreen, '●')} ${warehouseUrl}`
    : `${paint(cDim, '○')} Nonaktif`;

  console.log('');
  console.log(`  ${paint(`${cBgGreen}${cBold}`, '  RETAIL WORKBENCH SERVER  ')}  ${paint(cGreen + cBold, 'ONLINE')}`);
  console.log(`  ${paint(cDim, '──────────────────────────────────────────────────────')}`);
  console.log(`  ${paint(cDim, 'Admin (PC) ')}  ${paint(cWhite + cBold, adminUrl)}`);
  console.log(`  ${paint(cDim, 'Gudang LAN ')}  ${whStatus}`);
  console.log(`  ${paint(cDim, 'PIN Admin  ')}  ${paint(cWhite + cBold, config.admin.pin)}`);
  if (config.warehouse.enabled) console.log(`  ${paint(cDim, 'PIN Gudang ')}  ${paint(cWhite + cBold, config.warehouse.pin)}`);
  console.log(`  ${paint(cDim, 'Database   ')}  ${mysqlStatus}`);
  console.log(`  ${paint(cDim, 'Data Lokal ')}  ${config.dataDir.replace(/\\/g, '/')}/tester.sqlite`);
  console.log(`  ${paint(cDim, 'Config     ')}  config.json${created ? ' (dibuat otomatis)' : ''}`);
  console.log(`  ${paint(cDim, '──────────────────────────────────────────────────────')}`);
  console.log(`  ${paint(cDim, 'Tekan')} ${paint(cWhite, 'Ctrl+C')} ${paint(cDim, 'untuk menghentikan server dengan aman.')}`);
  console.log(`  ${paint(cDim, '© 2026 FarhanDev · All rights reserved')}`);
  console.log('');

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\nMenerima ${signal}, menutup server dan database dengan aman...`);
    stopAutoUpdate();
    stopScheduler();
    const tasks: Promise<void>[] = [
      new Promise<void>((done) => adminServer.close(() => done())),
    ];
    if (warehouseServer) {
      tasks.push(new Promise<void>((done) => warehouseServer!.close(() => done())));
    }
    void Promise.allSettled(tasks).then(() => {
      workspace.close();
      console.log('Server berhenti.');
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };
  requestShutdown = () => shutdown('UPDATE');
  stopAutoUpdate = config.autoCheckUpdates ? updater.startAutoCheck() : () => {};

  if (config.admin.openBrowser) {
    openInBrowser(adminHost === '0.0.0.0' || adminHost === '::' || adminHost === '127.0.0.1' ? adminLocalUrl : adminUrl);
  }
  if (guiMode && (created || pinsChanged)) {
    showMessageBox(
      [
        'Retail Workbench Server berjalan.',
        `Admin: ${adminLocalUrl}`,
        `PIN Admin: ${config.admin.pin}`,
        ...(config.warehouse.enabled ? [`Gudang: ${warehouseUrl}`, `PIN Gudang: ${config.warehouse.pin}`] : []),
        `Config: ${join(baseDir, 'config.json')}`,
      ].join('\n'),
      'Retail Workbench - Informasi Akses',
    );
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

function relaunchInClassicConsole(): boolean {
  if (process.platform !== 'win32' || process.env.RETAIL_CONHOST === '1' || !process.env.WT_SESSION) return false;
  try {
    const child = spawn('cmd.exe', ['/c', 'start', '""', 'conhost.exe', '--', process.execPath], {
      cwd: dirname(process.execPath),
      env: { ...process.env, RETAIL_CONHOST: '1' },
      stdio: 'ignore',
      windowsHide: true,
    });
    child.on('error', () => process.exit(1));
    child.on('exit', () => process.exit(0));
    return true;
  } catch {
    return false;
  }
}

if (relaunchInClassicConsole()) {
  // Wait for cmd.exe start to hand off before exiting this Windows Terminal process.
} else start().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error('\n[GAGAL MENJALANKAN SERVER]');
  console.error(message);
  if (process.platform === 'win32' && !process.stdout.isTTY) {
    showMessageBox(`Gagal menjalankan Retail Workbench Server:\n${message}`, 'Retail Workbench - Gagal');
    process.exit(1);
  }
  if (process.stdin.isTTY) {
    console.error('\nTekan Enter untuk menutup jendela ini...');
    process.stdin.resume();
    process.stdin.once('data', () => process.exit(1));
  } else {
    process.exit(1);
  }
});
