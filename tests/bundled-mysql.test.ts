import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BUNDLED_MYSQL_FILES, ensureBundledMysqlClient } from '../server/bundled-mysql.ts';
import { loadOrCreateAppConfig } from '../server/config.ts';

test('embedded MySQL client is extracted next to the app and refreshed when changed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'retail-bundled-mysql-'));
  try {
    const assets = new Map(BUNDLED_MYSQL_FILES.map((name) => [`mysql/${name}`, Buffer.from(`v1-${name}`)]));
    const read = (key: string) => assets.get(key) ?? null;
    const cli = ensureBundledMysqlClient(dir, read);
    assert.equal(cli, join(dir, 'mysql', 'mysql.exe'));
    for (const name of BUNDLED_MYSQL_FILES) {
      assert.equal(readFileSync(join(dir, 'mysql', name), 'utf8'), `v1-${name}`);
    }
    writeFileSync(
      join(dir, 'config.json'),
      JSON.stringify({ adminPin: '123456', warehousePin: '123456', database: 'retail_db', user: 'root' }),
      'utf8',
    );
    const { config } = loadOrCreateAppConfig(dir);
    assert.equal(config.retailMysql.cliPath, cli);

    assets.set('mysql/mysql.exe', Buffer.from('v2-mysql.exe'));
    ensureBundledMysqlClient(dir, read);
    assert.equal(readFileSync(join(dir, 'mysql', 'mysql.exe'), 'utf8'), 'v2-mysql.exe');
    assert.equal(readFileSync(join(dir, 'mysql', 'libssl-3-x64.dll'), 'utf8'), 'v1-libssl-3-x64.dll');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('dev mode without embedded assets leaves bundle detection untouched', () => {
  const dir = mkdtempSync(join(tmpdir(), 'retail-bundled-mysql-'));
  try {
    assert.equal(ensureBundledMysqlClient(dir, () => null), null);
    assert.equal(existsSync(join(dir, 'mysql')), false);
    const partial = new Map([['mysql/mysql.exe', Buffer.from('x')]]);
    assert.throws(() => ensureBundledMysqlClient(dir, (key) => partial.get(key) ?? null), /tidak lengkap/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
