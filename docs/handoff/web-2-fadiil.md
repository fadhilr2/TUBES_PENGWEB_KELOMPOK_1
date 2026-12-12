# [WEB] Serah terima SewaSkill: Fadiil Rizky Akbar

Dokumen ini ditulis agar bisa dibaca manusia dan asisten AI. Fakta di bawah dicocokkan dengan kode pada 25 November 2026. Bagian 8 menandai apa yang sudah diuji dan apa yang belum. Jangan menganggap pasti hal yang ditandai belum diuji.

## 0. Pastikan ini repo WEB

Dokumen dan zip ini hanya untuk repo web `TUBES_PENGWEB_KELOMPOK_1` (React + NestJS). Sebelum mengekstrak, cek bahwa root repo punya folder `frontend/` dan `backend/` serta `package.json` dengan `"name": "sewaskill"`. Bila root repo berisi `pubspec.yaml` dan `lib/`, itu repo MOBILE: berhenti dan jangan ekstrak zip ini di sana.

## 1. Ringkasan proyek

SewaSkill adalah platform pemesanan jasa digital (tugas besar Perancangan dan Pemrograman Web, Kelompok 1). Monorepo npm workspaces dengan dua aplikasi:

| Folder | Isi | Teknologi |
| --- | --- | --- |
| `frontend/` | Antarmuka | React 19, Vite 8, React Router 7, Bootstrap 5, react-icons |
| `backend/` | REST API | NestJS 11, Prisma 6, PostgreSQL (dikembangkan dengan versi 17), Argon2, JWT (`@nestjs/jwt`), helmet, csrf-sync, express-rate-limit, sharp |

Node.js yang dibutuhkan: 22.12 atau lebih baru. Port bawaan: frontend 5173, API 3001. Swagger ada di `/api/docs` selama bukan production. Peran: `pencari`, `penyedia`, `admin`. Register selalu membuat `pencari`.

## 2. Bagianmu: Pesanan, pembayaran (Midtrans), riwayat

Hanya file ini yang boleh kamu ubah (10 file di zip ini, termasuk dokumen ini):

- `backend/src/orders/orders.controller.ts`
- `backend/src/orders/orders.service.ts`
- `backend/src/payments/payments.controller.ts`
- `backend/src/payments/payments.service.ts`
- `backend/test/midtrans.test.ts`
- `frontend/src/pages/HistoryPage.jsx`
- `frontend/src/pages/OrderPage.jsx`
- `frontend/src/pages/PaymentPage.jsx`
- `frontend/src/styles/orders.css`
- `docs/handoff/web-2-fadiil.md`

Catatan khusus bagianmu:

- Pembayaran memakai Midtrans Sandbox. Tombol **Bayar dengan Midtrans** ada di `frontend/src/pages/PaymentPage.jsx`, logikanya di `backend/src/payments/`.
- Alur yang sudah dibuktikan di sandbox: buat pesanan, klik tombol Midtrans, pilih Virtual Account BCA di halaman Snap, bayar nomornya di https://simulator.sandbox.midtrans.com/bca/va/index (Inquire lalu Pay), kembali ke `/pembayaran/:id`, status menjadi `dibayar`.
- Saat Midtrans mengembalikan pembeli ke halaman pembayaran (URL berisi `order_id`), halaman otomatis memanggil sinkronisasi. Tombol **Cek status pembayaran** melakukan hal yang sama secara manual.
- Midtrans membalas HTTP 200 dengan `status_code: "404"` untuk transaksi yang belum dipilih metodenya. Kode memperlakukannya sebagai `pending`. Jangan diubah menjadi error.
- Notifikasi (webhook) dari Midtrans tidak bisa masuk ke `localhost`. Tanpa tunnel, andalkan tombol cek status.
- Tes tanpa database: `npm run test:unit -w backend` (19 tes Midtrans). Isi `MIDTRANS_SERVER_KEY` di `backend/.env` dengan kunci sandbox dari Deva. Jangan pernah mengisi `MIDTRANS_IS_PRODUCTION=true` dengan kunci sandbox.

## 3. Pembagian semua anggota

Tabel ini memuat semua anggota. Barismu sama dengan bagian 2. Semua baris lain adalah milik orang lain dan tidak boleh kamu ubah.

| Anggota | Frontend | Backend |
| --- | --- | --- |
| Deva (fondasi) | `App.jsx`, `main.jsx`, `index.css`, `state/*`, `components/Header, Footer, UI, Button, ScrollToTop, MemberHome, WorkGallery`, `pages/HomePage, AuthPage, ProfilePage`, CSS base, header, components, footer, home, account, semua gambar | `auth/`, `users/`, `common/`, `database/`, `health/`, `main.ts`, `app.module.ts`, `prisma/`, `test/api.test.ts`, `test/jwt.test.ts` |
| Fadiil | `pages/OrderPage, PaymentPage, HistoryPage`, `styles/orders.css` | `orders/`, `payments/`, `test/midtrans.test.ts` |
| Ejenia | `pages/KatalogPage`, `components/ServiceCard`, `pages/admin/ServicesTab`, `styles/catalog.css` | `services/` |
| Aditya | `pages/DetailJasaPage, ProviderDashboardPage, AdminPage`, `pages/admin/SummaryTab, OrdersTab, LogTab, adminHelpers.js`, CSS detail, dashboard, admin | `reviews/`, `dashboard/`, `admin/` |
| Abdurrahman | `pages/TambahJasaPage, MyServicesPage`, `pages/admin/AccountsTab`, `styles/services.css` | `media/` |

## 4. Cara menjalankan

1. Tarik repo terbaru, lalu ekstrak zip ini di root repo (menimpa file bagianmu).
2. `npm install`
3. `npm run setup:env` membuat `backend/.env` dengan `SESSION_SECRET` dan `JWT_SECRET` acak. Isi `DATABASE_URL` dan `TEST_DATABASE_URL` dengan PostgreSQL lokalmu. Nama database: `sewaskill` dan `sewaskill_test`. Langkah membuat role dan database ada di `backend/README.md` bagian "Database lokal".
4. `npm run db:generate`, `npm run db:migrate`, `npm run db:seed`. Di Windows, hentikan backend sebelum `db:generate`.
5. `npm run dev`, lalu buka http://localhost:5173

Akun seed (password `demo123`): `deva@example.com` (pencari), `rizky@example.com` (penyedia), `admin@example.com` (admin).

## 5. Perintah pemeriksaan

| Perintah | Fungsi | Butuh database |
| --- | --- | --- |
| `npm run lint` | ESLint frontend dan TypeScript backend | tidak |
| `npm run build` | Build frontend dan backend | tidak |
| `npm run test:unit -w backend` | 31 tes unit (Midtrans dan JWT guard) | tidak |
| `npm run test:backend` | Tes integrasi API | ya, `sewaskill_test` |
| `npm run test:browser` | Alur browser lewat `scripts/browser-check.mjs` | ya, dan browser di port 9222 |
| `npm run format:check` | Prettier | tidak |

Catatan: `scripts/browser-check.mjs` membaca `backend/.env` dan nilai di file itu mengalahkan variabel lingkungan. Database test wajib bernama `sewaskill_test` dan berbeda dari `DATABASE_URL`.

## 6. Kontrak yang harus dijaga

Halaman frontend: `/`, `/katalog`, `/favorit`, `/detail-jasa/:serviceId`, `/tambah-jasa`, `/edit-jasa/:serviceId`, `/jasa-saya`, `/order`, `/pembayaran/:orderId`, `/riwayat`, `/dashboard-penyedia`, `/login`, `/register`, `/profil`, `/admin/*`.

| Prefix | Endpoint (semua di bawah `/api/v1`) | Akses |
| --- | --- | --- |
| `auth` | `GET csrf`, `POST register`, `POST login`, `POST logout`, `GET me` | csrf, register, login publik |
| `users/me` | `PATCH`, `POST provider`, `DELETE`, `GET services`, `GET services/:id`, `GET favorites`, `PUT favorites/:id`, `DELETE favorites/:id`, `GET recent`, `POST recent/:id` | login, sebagian per peran |
| (tanpa prefix) | `GET catalog/meta`, `GET services`, `GET services/:id`, `POST services`, `PATCH services/:id`, `DELETE services/:id` | baca publik, tulis penyedia |
| (tanpa prefix) | `GET services/:id/reviews`, `POST services/:id/reviews`, `PATCH reviews/:id`, `DELETE reviews/:id` | baca publik, tulis pencari |
| `orders` | `GET`, `GET :id`, `POST`, `POST :id/payment`, `POST :id/cancel`, `POST :id/delivery`, `POST :id/decision`, `DELETE :id/history` | login |
| `payments` | `GET config`, `POST orders/:id/checkout`, `POST orders/:id/sync`, `POST midtrans/notification` | config dan notification publik, lainnya pencari |
| `dashboard` | `GET provider` | penyedia |
| `media` | `POST images` | login |
| `admin` | `GET summary`, `GET orders`, `GET orders/:id`, `POST orders/:id/review`, `GET/POST users`, `PATCH/DELETE users/:id`, `GET services`, `GET services/:id`, `PATCH services/:id/moderation`, `DELETE services/:id`, `GET logs` | admin |
| `health` | `GET` | publik |

Format respons: sukses `{"data": ...}`, daftar menambah `"meta": {"page", "pageSize", "total"}`. Error `{"error": {"code", "message", "fields"}, "requestId": "..."}`; `fields` berisi daftar pesan validasi atau objek kosong.

Autentikasi: `POST /auth/login` menaruh cookie `sewaskill.token` (JWT HS256, HttpOnly, SameSite=Lax). Setiap request selain GET, HEAD, dan OPTIONS harus membawa header `X-CSRF-Token` dari `GET /auth/csrf`. Bila header `Origin` dikirim, nilainya harus termasuk `FRONTEND_ORIGIN`. Frontend melakukannya otomatis di `state/api.js`. Klien non-browser: login tetap memakai token CSRF, dengan tambahan header `X-Auth-Mode: bearer` supaya balasan memuat `data.token`; request sesudahnya memakai `Authorization: Bearer <token>` tanpa cookie dan tanpa CSRF. Logout mencabut token di server.

Status pesanan: `menunggu_pembayaran`, `dibayar`, `dikirim`, `menunggu_admin`, `selesai`, `direfund`, `dibatalkan`. Alur: `menunggu_pembayaran` ke `dibayar` ke `dikirim` ke `menunggu_admin` ke `selesai` atau `direfund`; `menunggu_pembayaran` ke `dibatalkan`. Biaya layanan 5% dihitung server. Status akun: `aktif`, `diblokir`.

## 7. Aturan kerja

- Ubah hanya file di bagian 2. Perubahan di file orang lain dikabarkan ke pemiliknya.
- Jangan pernah membuat, menyalin, atau menampilkan rahasia (password database, `JWT_SECRET`, `SESSION_SECRET`, kunci Midtrans, `env.json`). File rahasia tidak ada di zip ini dan tidak boleh di-commit.
- Jangan `git push --force`. Commit dan push hanya bila pengguna memintanya.
- Jangan menambah dependency baru tanpa izin pengguna. Jangan menjalankan `npm audit fix --force`.
- Aturan tim dari serah terima sebelumnya: kode sederhana tanpa komentar, warna hanya hitam, putih, dan biru, dan tombol hanya berubah warna saat hover (tidak bergerak).
- Jangan mengarang endpoint, nama file, atau perintah. Bila ragu, baca kodenya. Daftar di dokumen ini sudah dicocokkan dengan kode pada 25 November 2026.

## 8. Fakta terverifikasi dan batasan

| Hal | Status |
| --- | --- |
| 24 tes integrasi backend | Lulus pada 25 November 2026, di PostgreSQL sementara (bukan database lokal Deva) |
| 31 tes unit tanpa database | Lulus pada 25 November 2026 |
| Runner browser | Lulus pada 25 November 2026: alur settlement dan refund, 32 pemeriksaan responsif, 10 pemeriksaan layout login, 0 runtime error |
| Midtrans sandbox | Dibuktikan end to end pada 25 November 2026 dengan Virtual Account BCA dan simulator resmi |
| `npm run lint`, `build`, `format:check` | Lulus pada 25 November 2026 |
| Tes dipakai `node:test` dengan `tsx` | Bukan Jest atau Supertest |
| Tes frontend | Belum ada |
| Integrasi AI, deployment (Neon, Render, Vercel) | Belum ada |
| Password minimal | 6 karakter (mengikuti modul), lemah untuk produksi |
| `npm audit` | 3 temuan tingkat tinggi di dalam CLI `prisma` (paket `effect`), alat pengembangan. Jangan perbaiki dengan `--force` karena menurunkan versi Prisma. |
| Git | Semua pekerjaan 25 November 2026 belum di-commit |

## 9. Instruksi untuk asisten AI

1. Baca dokumen ini sampai habis sebelum mengubah apa pun.
2. Ubah hanya file di bagian 2. Bila tugas membutuhkan file milik anggota lain di bagian 3, berhenti dan beri tahu pengguna siapa pemiliknya (lihat bagian 3).
3. Jangan menulis atau menampilkan rahasia. Jangan membuat file `.env` berisi nilai nyata.
4. Setelah mengubah kode, jalankan `npm run lint` dan tes yang relevan dari bagian 5, lalu laporkan hasilnya apa adanya, termasuk yang gagal.
5. Jangan mengklaim sesuatu sudah berjalan bila tidak dijalankan. Katakan "belum diuji" untuk hal yang belum diuji.
6. Jawab dalam bahasa Indonesia.
