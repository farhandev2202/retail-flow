# Rumus Analisis dan Rekomendasi Min/Max Stok

Dokumen ini menjelaskan rumus yang dipakai fitur **Analisis Stok** untuk menghitung penjualan, parameter supplier, saran **Min**, saran **Max**, dan saran top-up order.

Sumber implementasi:
- `src/utils/minMaxAnalysis.ts` — perhitungan rekomendasi dan coverage.
- `server/retail-read.ts` — query MySQL dan agregasi data riset.
- `src/components/MinMaxAnalysisView.tsx` — simulasi parameter dan status saran.
- `server/minmax-write.ts` — penulisan Min/Max ke MySQL.

---

## 1. Sumber Data

### Penjualan

Diambil dari tabel `penjualan` (`p`) digabung `itempenjualan` (`i`) dengan kondisi:

```sql
p.jenis IN ('PENJUALAN TOKO', 'PENJUALAN CABANG', 'PENJUALAN PARTAI')
AND p.status = 'SUDAH DIKIRIM'
AND p.tahan = 'False'
```

Baris item penjualan dianggap valid jika:

```sql
i.qty > 0 AND i.isi > 0
```

Rumus qty penjualan dalam satuan dasar barang:

```text
qtyTerjual = i.qty × i.isi
```

Catatan:
- Penjualan dihitung **gross** (tidak dikurangi retur penjualan).
- Retur, mutasi, dan koreksi hanya ditampilkan sebagai indikator 90 hari dan **tidak dikurangkan** dari penjualan.
- Baris dengan `qty` null/negatif atau `isi` null/≤ 0 dihitung sebagai transaksi tidak valid (`invalidSales`).
- Baris dengan `qty × isi` bukan bilangan bulat dihitung sebagai `fractional`.
- Jumlah hari dengan penjualan (`salesDays`) adalah `COUNT(DISTINCT p.tanggal)` pada periode tersebut.

### Pembelian

Diambil dari `pembelian` (`p`) digabung `itempembelian` (`i`) dengan kondisi:

```sql
p.po = 'False' AND p.receive = 'True'
```

Baris item pembelian dianggap valid jika:

```sql
i.qty_terima >= 0 AND i.isi > 0
```

Qty pembelian diterima dalam satuan dasar:

```text
qtyBeli = i.qty_terima × i.isi
```

- `purchaseDays` = jumlah hari berbeda (`COUNT(DISTINCT p.tanggal)`) yang memiliki `i.qty_terima > 0`.
- `purchaseInterval` = jarak rata-rata antar tanggal pembelian:

```text
purchaseInterval = (tanggalBeliTerakhir − tanggalBeliPertama) / (purchaseDays − 1)
```

- `purchaseInterval` hanya dihitung jika `purchaseDays > 1` dan tanggal pertama/terakhir valid.
- Interval pembelian historis **bukan lead time**. Di UI nilainya hanya dapat dipakai sebagai usulan interval order setelah direview.

### Retur, mutasi, dan koreksi (90 hari)

Baris pada `return_penjualan`, `return_pembelian`, `itemmutasi` + `mutasibarang`, dan `itemkoreksi` + `koreksi` dihitung per barang selama 90 hari. Nilainya bersifat indikator kualitas data, bukan bagian dari rumus Min/Max.

---

## 2. Tanggal Acuan dan Periode

### Tanggal acuan (`asOf`)

1. Ambil transaksi penjualan valid terakhir:

```text
latestSale = MAX(p.tanggal)
```

2. Tanggal acuan dibatasi:

```text
asOf = MIN(latestSale − 1 hari, kemarin WIB)
```

Artinya:
- Hari transaksi terakhir tidak dipakai karena bisa saja belum lengkap.
- Tanggal hari ini (WIB) tidak pernah dipakai.
- Jika penjualan terakhir lebih lama dari kemarin, `asOf` mengikuti sehari sebelum penjualan terakhir.

### Jendela periode

Periode yang didukung: **7, 30, 90, dan 365 hari**.

Untuk periode `P` hari:

```text
windowStart = asOf − (P − 1) hari
windowEnd   = asOf
```

Batas tanggal bersifat inklusif (`BETWEEN windowStart AND asOf`).

### Coverage (kecukupan cakupan data)

`earliestSale` = tanggal penjualan valid paling awal (`MIN(p.tanggal)`).

```text
dataStart = MAX(windowStart, earliestSale)
coverage  = MIN(P, (asOf − dataStart) + 1 hari)
```

Jika `earliestSale` tidak valid atau `earliestSale > asOf`, maka `coverage = 0`.

Suatu periode dianggap lengkap bila:

```text
complete = (coverage === P)
```

Jika `coverage < P`, saran Min/Max untuk periode tersebut diblokir dengan alasan **“Periode data belum lengkap”**. Hari tanpa transaksi tetap dihitung sebagai bagian dari kalender selama berada dalam rentang `[dataStart, asOf]`.

---

## 3. Penjualan per Barang

Untuk setiap barang dan setiap periode `P`:

```text
sales[P] = Σ (i.qty × i.isi)
```

untuk semua baris penjualan valid barang tersebut di dalam jendela `P`.

Rata-rata penjualan harian:

```text
avg = sales[P] / P
```

Pembagi selalu jumlah hari kalender `P`, **bukan** jumlah hari yang ada penjualannya (`salesDays`).

---

## 4. Parameter Supplier

Parameter disimpan per `supplierCode` pada metadata workspace SQLite (ikut backup/restore), bukan di MySQL.

| Parameter | Simbol | Default | Rentang valid |
|---|---:|---:|---|
| Lead time | `L` | 3 hari | bilangan bulat 0–90 |
| Interval order | `C` | 7 hari | bilangan bulat 1–90 |
| Cadangan | `S` | 2 hari | bilangan bulat 0–30 |

Nilai default dipakai bila supplier belum memiliki parameter tersimpan.

---

## 5. Rumus Rekomendasi Min/Max

Jika data lolos semua syarat (lihat bagian 6), maka:

```text
Min = ceil(avg × (L + S))
Max = ceil(avg × (L + S + C))
```

Keterangan:
- `ceil` = pembulatan ke atas ke bilangan bulat.
- `L + S` = lead time + cadangan.
- `L + S + C` = lead time + cadangan + interval order.
- Semua hasil dalam **satuan dasar barang**.

### Saran top-up order

```text
order = MAX(0, Max − stock − openPO)
```

Keterangan:
- `stock` = stok toko + stok gudang barang dari master MySQL saat riset dibaca.
- `openPO` = total sisa qty PO aktif untuk barang dan satuan dasar yang sama:
  - status `draft`: seluruh qty order;
  - status `sent` / `partial`: sisa qty setelah dikurangi barang baik dan rusak yang sudah diterima.
- Jika `Max − stock − openPO` negatif, saran order menjadi 0.

### Estimasi modal

```text
capital = order × price
```

- `price` = HPP/price barang dari master MySQL (`b.hpp`).
- Jika harga tidak tersedia, tidak valid, atau ≤ 0, maka `capital = null`.
- Estimasi modal **belum** memperhitungkan pembulatan kemasan, diskon, pajak, atau retur.

---

## 6. Syarat Data dan Alasan Review Manual

Rekomendasi tidak dihitung (hasil `min`, `max`, `order`, `capital` = `null`) jika salah satu kondisi berikut terpenuhi. Urutan pengecekan mengikuti kode:

| Urutan | Kondisi | Alasan |
|---:|---|---|
| 1 | `complete = false` (`coverage < P`) | Periode data belum lengkap |
| 2 | `invalidSales > 0` atau `invalidPurchase > 0` | Periksa kualitas transaksi |
| 3 | `fractional > 0` atau satuan termasuk `KG`, `ONS`, `GRAM`, `GR`, `LITER`, `LTR`, `ML`, `METER`, `M` | Satuan pecahan - review manual |
| 4 | `supplierCode`/`supplier`/`unit` kosong; `units[unit] !== 1`; `stock`/`min`/`max` null atau bukan bilangan bulat aman ≥ 0; `openPO` bukan bilangan bulat aman ≥ 0; `max < min` | Periksa master barang |
| 5 | `avg` tidak finite atau `avg <= 0`; atau `salesDays[P] < 3` | Histori penjualan belum memadai |
| 6 | Hasil `min`, `max`, atau `order` bukan bilangan bulat aman (overflow) | Jumlah melebihi batas |

Catatan:
- Minimal **3 hari berbeda** dengan penjualan dalam periode `P` agar barang bisa disarankan otomatis.
- `min` dan `max` pada master boleh 0; aturan invalid seragam dengan Dashboard/Analisis Retail.
- Barang dengan stok pecahan/negatif atau Min/Max tidak valid tetap tampil, tetapi tidak mendapat saran order otomatis.

---

## 7. Status Perbandingan Saran

Di UI, saran dibandingkan dengan Min/Max saat ini:

| Status | Kondisi |
|---|---|
| `manual` | Saran Min/Max tidak tersedia (terblokir) |
| `unset` | Min saat ini = 0 dan Max saat ini = 0 |
| `same` | Saran Min = Min saat ini dan saran Max = Max saat ini |
| `raise` | Saran Min ≥ Min saat ini dan saran Max ≥ Max saat ini |
| `lower` | Saran Min ≤ Min saat ini dan saran Max ≤ Max saat ini |
| `mixed` | Kombinasi lainnya (misalnya Min naik, Max turun) |

Filter khusus:
- **Dead stock** hanya aktif jika `coverage[90] === 90`, tidak ada transaksi tidak valid, stok > 0, dan `sales[90] === 0`.
- **Perlu diatur** = Min 0, Max 0, dan `sales[90] > 0`.
- **Stok kosong** = stok 0 dan `sales[90] > 0`.
- **Fast moving** = `avg >= 10` per hari.
- **Slow moving** = `0 < avg <= 1` per hari.

---

## 8. Contoh Perhitungan

Diketahui:
- Periode `P = 30` hari.
- `sales[30] = 300` satuan dasar.
- `L = 3`, `C = 7`, `S = 2`.
- `stock = 45`, `openPO = 10`, `price = Rp5.000`.

Langkah:

```text
avg = 300 / 30 = 10 per hari

Min = ceil(10 × (3 + 2)) = ceil(50) = 50
Max = ceil(10 × (3 + 2 + 7)) = ceil(120) = 120
order = max(0, 120 − 45 − 10) = 65
capital = 65 × 5.000 = Rp325.000
```

Jika `stock = 45`, `openPO = 10`, maka saran top-up = **65 satuan dasar**, dengan Min **50** dan Max **120**.

---

## 9. Alur Penyimpanan

1. **Baca data riset** dari MySQL → simpan cache laporan di SQLite (`research_cache_v1`).
2. **Simulasi parameter** dilakukan di UI tanpa mengubah MySQL.
3. **Edit Min/Max** hanya mengubah `stokmin` dan `stokmax` pada tabel `barang` MySQL untuk satu SKU, dengan compare-and-set nilai lama.
4. Setiap percobaan edit dicatat di tabel `minmax_audit` SQLite (`pending`, `applied`, `conflict`, `uncertain`).
5. Saran rekomendasi tidak otomatis menulis ke MySQL sampai Admin menekan **Edit** dan menyimpan.

---

## 10. Batasan

- Histori stok kosong tidak direkonstruksi.
- Penjualan dihitung gross; retur tidak dikurangkan dari penjualan.
- Tidak ada perhitungan kemasan, diskon, pajak, atau retur dalam estimasi modal.
- Tidak ada rekomendasi order berdasarkan barang yang sudah diterima tetapi belum masuk stok resmi MySQL.
- Saran memakai snapshot stok master saat riset dijalankan.
- Parameter supplier hasil simulasi harus direview sebelum dipakai; interval historis bukan lead time.
