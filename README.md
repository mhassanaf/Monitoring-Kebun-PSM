# Monitoring Kebun PSM

Aplikasi pencatatan kebun yang menghubungkan riwayat tiap pohon dengan kegiatan
gudang dan distribusi. Versi portofolio ini memakai akun dan data contoh untuk
memperlihatkan alur kerja beberapa peran.

## Alur yang bisa dicoba

- **Kebun** — kelola blok dan pohon, catat fase pertumbuhan dan panen, lalu cetak label QR untuk membuka riwayat pohon.
- **Gudang dan distribusi** — terima kiriman, pisahkan stok berdasarkan grade, buat surat jalan, dan catat penerimaan toko.
- **Pembayaran dan rekap** — catat pembayaran, pantau susut, lihat hasil verifikasi, dan unduh laporan Excel.
- **Administrasi** — kelola penugasan dan telusuri aktivitas di Audit Log.

Aplikasi memakai TypeScript, React, TanStack Start, Tailwind CSS, Drizzle,
PostgreSQL, dan integrasi SSO Keycloak.

## Jalankan demo lokal

Gunakan **Node.js 24** dan **pnpm 12**. Jalankan dari folder repo.

```bash
pnpm install --frozen-lockfile
```

Salin `.env.example` menjadi `.env.local`. Pada PowerShell gunakan
`Copy-Item .env.example .env.local`. Untuk macOS atau Linux gunakan
`cp .env.example .env.local`.

```bash
pnpm dev
```

Buka [localhost:3000](http://localhost:3000), klik **Pilih akun simulasi**,
lalu pilih peran yang ingin dicoba. Coba buka **Kebun dan label** sebagai
supervisor untuk mencari pohon per blok dan melihat detailnya. Demo memakai
penyimpanan JSON lokal dan membuat data contoh saat pertama dibuka.

## Opsi PostgreSQL dan pemeriksaan

Untuk demo dengan database, jalankan `docker compose up -d db`. Atur
`PSM_ENABLE_LOCAL_STORE=false` dan isi `DATABASE_URL` di `.env.local` dengan
`postgresql://psm:psm_lokal@localhost:5432/psm_kebun`. Setelah itu jalankan
`pnpm db:migrate` dan `pnpm db:seed` pada database demo yang baru.
Variabel Keycloak tersedia di `.env.example` untuk lingkungan dengan SSO.

```bash
pnpm exec tsc --noEmit
pnpm test
pnpm build
```

Tes integrasi PostgreSQL memerlukan `PSM_TEST_DATABASE_URL` yang menunjuk
ke database khusus pengujian yang sudah dimigrasi dan diberi data contoh.
