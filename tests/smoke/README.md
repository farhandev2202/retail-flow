# Pengujian smoke

Jalankan dari root repository. Skrip di folder ini adalah pengujian manual, bukan bagian dari `npm test`. Jangan menjalankan seluruhnya sekaligus terhadap database operasional.

## Fixture otomatis, tanpa database operasional

```sh
npm run build
npm run test:ui:realization
node tests/smoke/ui-minmax-edit-smoke.mjs
```

Keduanya membuat server, database, dan profil Chrome sementara. Chrome lokal diperlukan; `CHROME_PATH` dapat diatur. Tes realisasi memakai module mock Node.js dan memerlukan flag experimental yang sudah disediakan perintah npm.

## Server/salinan database yang disiapkan operator

- `local-security-smoke.mjs`: pemeriksaan proteksi API. `TESTER_UI_URL` menentukan server; flag `TESTER_ISOLATED_BACKUP_TEST=1` mengaktifkan backup/restore dan hanya boleh memakai DB salinan port 5174.
- `local-workflow-smoke.mjs`: mutasi PO, penerimaan, retur, faktur, pembayaran; wajib DB salinan port 5174 dan `TESTER_ISOLATED_BACKUP_TEST=1`.
- `ui-*.mjs` lainnya: kebutuhan fixture/port/kunci berbeda; baca skrip dan bagian terkait di README utama sebelum menjalankan. Tes gudang dapat melakukan penerimaan atau koreksi.

Kunci gudang diberikan melalui `STATION_TEST_KEY_FILE`, bukan URL. Jangan mengarahkan server tes ke `.local-data` operasional. Fixture khusus instalasi `tests/ui-minmax-analysis-smoke.mjs` tetap di luar folder ini dan diabaikan Git.
