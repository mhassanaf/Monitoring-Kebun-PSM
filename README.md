# Monitoring Kebun PSM

Aplikasi pencatatan kebun Petani Sedjati Mandiri. Tim kebun dapat mencatat kondisi dan panen per pohon, sementara tim gudang dan penjualan dapat mengikuti stok hingga distribusi dan pembayaran.

Versi portofolio ini menggunakan akun simulasi dan data contoh.

![Halaman pohon di demo PSM, dengan pencarian ID, pemindaian QR, dan ringkasan per blok](docs/psm-demo.jpg)

## Jalankan demo lokal

Siapkan **Node.js 24** dan **pnpm 12**. Jalankan perintah berikut dari folder repo.

```bash
pnpm install --frozen-lockfile
```

Salin `.env.example` ke `.env.local`. Gunakan `Copy-Item .env.example .env.local` di PowerShell atau `cp .env.example .env.local` di macOS dan Linux.

```bash
pnpm dev
```

Buka [localhost:3000](http://localhost:3000), klik **Pilih akun simulasi**, lalu pilih akun **Supervisor**. Buka menu **Pohon** dan pilih salah satu blok untuk melihat daftar pohon, atau buka **Kebun dan label** untuk mencoba pengelolaan label QR.

Demo memakai penyimpanan JSON lokal dan mengisi data contoh saat pertama dibuka.

## Alur kerja

| Bagian | Yang dapat dicoba |
| --- | --- |
| Kebun | Kelola blok dan pohon, catat pertumbuhan dan hasil panen, serta buka riwayat pohon melalui label QR. |
| Stok dan distribusi | Terima kiriman, pisahkan stok berdasarkan grade, buat surat jalan, dan catat penerimaan toko. |
| Penjualan dan rekap | Catat pembayaran, pantau susut dan hasil verifikasi, serta unduh laporan Excel. |
| Administrasi | Kelola penugasan dan telusuri perubahan lewat audit log. |

## Teknologi dan struktur

Antarmuka dibuat dengan TypeScript, React, TanStack Start, dan Tailwind CSS. PostgreSQL dan Drizzle menangani data, sedangkan Keycloak menyediakan SSO untuk lingkungan organisasi.

- [`src/routes`](src/routes) memuat halaman dan rute aplikasi.
- [`src/server`](src/server) memuat logika operasional dan fungsi server.
- [`src/db`](src/db) dan [`drizzle`](drizzle) memuat skema, seed demo, dan migrasi.
- [`tests`](tests) memuat pengujian aturan bisnis dan integrasi.

## Opsi PostgreSQL dan SSO

Jalankan `docker compose up -d db`. Di `.env.local`, atur `PSM_ENABLE_LOCAL_STORE=false` dan isi `DATABASE_URL` untuk database demo `psm_kebun` di port 5432 dengan kredensial lokal dari [`docker-compose.yml`](docker-compose.yml). Lalu jalankan `pnpm db:migrate` dan `pnpm db:seed` pada database demo yang baru.

Konfigurasi Keycloak tersedia di [`.env.example`](.env.example) untuk lingkungan yang memiliki penyedia SSO.

## Pemeriksaan

```bash
pnpm exec tsc --noEmit
pnpm test
pnpm build
```

Tes integrasi PostgreSQL memerlukan `PSM_TEST_DATABASE_URL` yang menunjuk ke database pengujian yang sudah dimigrasi dan diberi data contoh.

[Baca studi kasus dan kontribusi proyek](https://github.com/mhassanaf/client-web-case-studies/blob/main/orchard-operations.md)
