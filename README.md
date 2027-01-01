# SewaSkill

Platform pemesanan jasa digital untuk Tugas Besar Perancangan dan Pemrograman Web, Kelompok 1.

SewaSkill mempertemukan pencari jasa dengan penyedia layanan desain, pemrograman, video, penulisan konten, dan foto. Aplikasi memiliki katalog, paket layanan, pemesanan, ulasan, serta halaman pengelolaan untuk penyedia dan admin. Saldo dan pembayaran masih berupa simulasi.

## Proyek dalam repository

| Folder      | Fungsi                                        | Teknologi                                   | Panduan                               |
| ----------- | --------------------------------------------- | ------------------------------------------- | ------------------------------------- |
| `frontend/` | Tampilan aplikasi dan akses API               | React 19, Vite 8, Bootstrap 5, React Icons  | [README frontend](frontend/README.md) |
| `backend/`  | REST API, aturan bisnis, dan penyimpanan data | NestJS 11, TypeScript, Prisma 6, PostgreSQL | [README backend](backend/README.md)   |

Kedua proyek menggunakan npm workspaces dan satu `package-lock.json` di root. Database dijalankan langsung tanpa Docker. `.git/` tetap berada di root repository.

## Fitur utama

- Register, login, logout, profil, dan tiga peran: pencari, penyedia, serta admin.
- Katalog dengan pencarian, filter, pengurutan, favorit, dan riwayat jasa terakhir dilihat.
- Pengelolaan jasa dengan satu atau beberapa paket bernama dan berharga masing-masing.
- Ulasan milik pengguna yang dapat ditambah, diperbarui, dan dihapus.
- Pesanan dengan brief, deadline opsional, kontak, dan metadata lampiran.
- Penyusunan draf brief dengan Gemini. Pembeli meninjau hasilnya sebelum mengisi brief pesanan.
- Simulasi pembayaran berhasil/gagal, pengiriman hasil, penerimaan, komplain, dan refund.
- Dashboard penyedia, moderasi jasa, manajemen akun, dan audit aktivitas admin.

## Aplikasi online

| Layanan        | Alamat                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------ |
| Frontend       | [sewaskill-kelompok-1.vercel.app](https://sewaskill-kelompok-1.vercel.app)                             |
| Swagger UI     | [sewaskill-kelompok-1.vercel.app/api/docs](https://sewaskill-kelompok-1.vercel.app/api/docs)           |
| OpenAPI (JSON) | [sewaskill-kelompok-1.vercel.app/api/docs-json](https://sewaskill-kelompok-1.vercel.app/api/docs-json) |
| Health check   | [sewaskill-kelompok-1.vercel.app/api/v1/health](https://sewaskill-kelompok-1.vercel.app/api/v1/health) |
| API (Render)   | [sewaskill-kelompok-1-api.onrender.com](https://sewaskill-kelompok-1-api.onrender.com/api/v1/health)   |

Frontend berjalan di Vercel, API di Render, dan database di Neon. API memakai paket gratis Render, sehingga request pertama setelah lama tidak dipakai bisa memakan waktu sekitar satu menit. Database production tidak berisi [akun development](#akun-development); daftar akun baru lewat halaman register.

### Mencoba API lewat Swagger

Buka Swagger dari domain Vercel. Request `POST`, `PATCH`, `PUT`, dan `DELETE` dari domain Render ditolak dengan `ORIGIN_REJECTED`.

1. Jalankan `GET /api/v1/auth/csrf` (**Try it out**, lalu **Execute**) dan salin `data.token`.
2. Klik **Authorize**, tempel token pada kolom `csrf` (`X-CSRF-Token`), lalu klik **Authorize**.
3. Jalankan `POST /api/v1/auth/register` untuk akun baru, atau `POST /api/v1/auth/login`. Browser menyimpan cookie login secara otomatis.
4. Login mengganti token CSRF. Ulangi langkah 1 dan 2 (klik **Logout** pada kolom `csrf` dulu) sebelum menjalankan request yang mengubah data.

Contoh body register:

```json
{
  "name": "Nama Kamu",
  "email": "kamu@example.com",
  "password": "minimal-6-karakter",
  "location": "Denpasar"
}
```

Klien non-browser dapat memakai token Bearer. Langkahnya ada di [README backend](backend/README.md#klien-lain-misalnya-mobile-bearer).

## Endpoint API

Semua path diawali `/api/v1`. Balasan sukses dibungkus dalam `data`. Balasan gagal berisi `error.code`, `error.message`, `error.fields`, dan `requestId`.

Kolom **Akses**: _publik_ tanpa login, _login_ untuk semua peran, selain itu hanya peran yang disebut.

### Autentikasi dan akun

| Method   | Path                       | Akses            | Fungsi                  |
| -------- | -------------------------- | ---------------- | ----------------------- |
| `GET`    | `/auth/csrf`               | publik           | Ambil token CSRF        |
| `POST`   | `/auth/register`           | publik           | Daftar sebagai pencari  |
| `POST`   | `/auth/login`              | publik           | Login                   |
| `POST`   | `/auth/logout`             | login            | Logout dan cabut token  |
| `GET`    | `/auth/me`                 | login            | Data akun aktif         |
| `PATCH`  | `/users/me`                | login            | Ubah profil             |
| `DELETE` | `/users/me`                | pencari/penyedia | Hapus akun sendiri      |
| `POST`   | `/users/me/provider`       | pencari          | Daftar menjadi penyedia |
| `GET`    | `/users/me/favorites`      | pencari/penyedia | Daftar favorit          |
| `PUT`    | `/users/me/favorites/{id}` | pencari/penyedia | Tambah favorit          |
| `DELETE` | `/users/me/favorites/{id}` | pencari/penyedia | Hapus favorit           |
| `GET`    | `/users/me/recent`         | pencari/penyedia | Jasa terakhir dilihat   |
| `POST`   | `/users/me/recent/{id}`    | pencari/penyedia | Catat jasa dilihat      |

### Katalog, jasa, dan ulasan

| Method   | Path                      | Akses    | Fungsi                         |
| -------- | ------------------------- | -------- | ------------------------------ |
| `GET`    | `/catalog/meta`           | publik   | Data pilihan filter katalog    |
| `GET`    | `/services`               | publik   | Cari, filter, dan urutkan jasa |
| `GET`    | `/services/{id}`          | publik   | Detail jasa                    |
| `POST`   | `/services`               | penyedia | Tambah jasa                    |
| `PATCH`  | `/services/{id}`          | penyedia | Ubah jasa sendiri              |
| `DELETE` | `/services/{id}`          | penyedia | Hapus jasa sendiri             |
| `GET`    | `/users/me/services`      | penyedia | Daftar jasa sendiri            |
| `GET`    | `/users/me/services/{id}` | penyedia | Detail jasa sendiri            |
| `GET`    | `/services/{id}/reviews`  | publik   | Daftar ulasan jasa             |
| `POST`   | `/services/{id}/reviews`  | pencari  | Tambah ulasan                  |
| `PATCH`  | `/reviews/{id}`           | pencari  | Ubah ulasan sendiri            |
| `DELETE` | `/reviews/{id}`           | pencari  | Hapus ulasan sendiri           |
| `POST`   | `/media/images`           | login    | Unggah gambar                  |

### Pesanan dan pembayaran

| Method   | Path                              | Akses            | Fungsi                                |
| -------- | --------------------------------- | ---------------- | ------------------------------------- |
| `GET`    | `/orders`                         | pencari/penyedia | Daftar pesanan sendiri                |
| `POST`   | `/orders`                         | pencari          | Buat pesanan                          |
| `GET`    | `/orders/{id}`                    | pencari/penyedia | Detail pesanan milik pembeli/penyedia |
| `POST`   | `/orders/{id}/payment`            | pembeli pesanan  | Simulasi pembayaran                   |
| `POST`   | `/orders/{id}/cancel`             | pembeli pesanan  | Batalkan sebelum dibayar              |
| `POST`   | `/orders/{id}/delivery`           | penyedia pesanan | Kirim hasil pekerjaan                 |
| `POST`   | `/orders/{id}/decision`           | pembeli pesanan  | Terima hasil atau ajukan komplain     |
| `DELETE` | `/orders/{id}/history`            | pembeli pesanan  | Sembunyikan dari riwayat              |
| `GET`    | `/payments/config`                | publik           | Metode pembayaran yang aktif          |
| `POST`   | `/payments/orders/{id}/checkout`  | pencari          | Mulai checkout Midtrans Sandbox       |
| `POST`   | `/payments/orders/{id}/sync`      | pencari          | Sinkronkan status pembayaran          |
| `POST`   | `/payments/midtrans/notification` | Midtrans         | Webhook status pembayaran             |

### AI, dashboard, dan kesehatan

| Method | Path                  | Akses            | Fungsi                         |
| ------ | --------------------- | ---------------- | ------------------------------ |
| `POST` | `/ai/brief-draft`     | pencari/penyedia | Draf brief pesanan dari Gemini |
| `GET`  | `/dashboard/provider` | penyedia         | Statistik penyedia             |
| `GET`  | `/health`             | publik           | Status API dan database        |

### Admin

| Method   | Path                              | Fungsi           |
| -------- | --------------------------------- | ---------------- |
| `GET`    | `/admin/summary`                  | Ringkasan        |
| `GET`    | `/admin/orders`                   | Daftar pesanan   |
| `GET`    | `/admin/orders/{id}`              | Detail pesanan   |
| `POST`   | `/admin/orders/{id}/review`       | Putuskan pesanan |
| `GET`    | `/admin/users`                    | Daftar akun      |
| `POST`   | `/admin/users`                    | Tambah akun      |
| `PATCH`  | `/admin/users/{id}`               | Ubah akun        |
| `DELETE` | `/admin/users/{id}`               | Hapus akun       |
| `GET`    | `/admin/services`                 | Daftar jasa      |
| `GET`    | `/admin/services/{id}`            | Detail jasa      |
| `PATCH`  | `/admin/services/{id}/moderation` | Moderasi jasa    |
| `DELETE` | `/admin/services/{id}`            | Hapus jasa       |
| `GET`    | `/admin/logs`                     | Log aktivitas    |

Body dan parameter setiap endpoint tercantum di Swagger.

## Menjalankan aplikasi

### 1. Prasyarat

- Node.js 22.12+ dan npm.
- PostgreSQL lokal; pengembangan proyek ini memakai PostgreSQL 17.
- Git.

Jalankan seluruh perintah berikut dari root repository.

Jalankan `npm ci`. Buat `backend/.env` dari [contoh environment](backend/.env.example) jika belum ada. Isi `DATABASE_URL`, `TEST_DATABASE_URL`, `SESSION_SECRET`, dan `JWT_SECRET` sesuai [panduan database backend](backend/README.md#database-lokal).

### 2. Siapkan database

Setelah database `sewaskill` dan `sewaskill_test` tersedia serta environment telah diisi:

```bash
npm run db:generate
npm run db:migrate
npm run db:seed
```

Hentikan backend sebelum generate Prisma pada Windows agar file engine tidak terkunci. Seed development mengisi database kosong dan tidak menimpa data akun yang sudah ada.

### 3. Jalankan server

```bash
npm run dev
```

Perintah tersebut menjalankan frontend dan backend bersama. Gunakan `npm run dev:frontend` atau `npm run dev:backend` jika ingin menjalankan keduanya pada terminal terpisah.

| Layanan             | Alamat default                                                             |
| ------------------- | -------------------------------------------------------------------------- |
| Frontend            | [http://127.0.0.1:5173](http://127.0.0.1:5173)                             |
| API readiness       | [http://127.0.0.1:3001/api/v1/health](http://127.0.0.1:3001/api/v1/health) |
| Swagger development | [http://127.0.0.1:3001/api/docs](http://127.0.0.1:3001/api/docs)           |

## Akun development

| Peran         | Email               | Password  |
| ------------- | ------------------- | --------- |
| Pencari jasa  | `deva@example.com`  | `demo123` |
| Penyedia jasa | `rizky@example.com` | `demo123` |
| Admin         | `admin@example.com` | `demo123` |

Akun baru selalu menjadi pencari dengan saldo simulasi 500.000. Pendaftaran penyedia tersedia pada halaman profil. Seed menyimpan password sebagai hash; kredensial di atas hanya untuk akun contoh development.

## Alur transaksi

```text
menunggu_pembayaran -> dibayar -> dikirim -> menunggu_admin -> selesai
                                                         -> direfund
menunggu_pembayaran -> dibatalkan
```

Backend menghitung biaya layanan sebesar 5%. Pembayaran berhasil mengurangi total dari saldo pembeli. Setelah pembeli meninjau hasil, admin meneruskan harga jasa ke penyedia atau mengembalikan total pembayaran ke pembeli. Perubahan status, saldo, ledger, dan audit disimpan dalam satu transaksi database.

## Perintah pengembangan

| Perintah dari root             | Fungsi                                         |
| ------------------------------ | ---------------------------------------------- |
| `npm run dev`                  | Jalankan kedua proyek                          |
| `npm run lint`                 | Periksa frontend dan TypeScript backend        |
| `npm run build`                | Build kedua proyek                             |
| `npm run format`               | Rapikan source dan dokumentasi dengan Prettier |
| `npm run format:check`         | Periksa format tanpa mengubah file             |
| `npm run test:backend`         | Jalankan pengujian API dan transaksi           |
| `npm run test:unit -w backend` | Uji respons Gemini dengan mock                 |
| `npm test -w frontend`         | Uji fungsi filter dan urutan katalog           |
| `npm audit`                    | Periksa advisory dependency pada lockfile      |

Vitest memakai database lokal `sewaskill_test` untuk pengujian API dan membersihkan fixture di database tersebut. Lihat [panduan pengujian backend](backend/README.md#pengujian-dengan-vitest).

## Batas aplikasi

Pembayaran, saldo, dan refund merupakan simulasi. Lampiran hanya menyimpan nama serta ukuran file; tidak ada unggahan berkas. Hasil pekerjaan berupa catatan atau tautan. Ulasan belum memerlukan pembelian terverifikasi. Data localStorage dari versi lama tidak diimpor otomatis.

Environment lokal, database, `node_modules`, build output, dan artefak pengujian diabaikan Git. Gunakan contoh environment pada masing-masing proyek tanpa memasukkan rahasia ke source.

## Dokumen

- [Frontend](frontend/README.md): halaman, komponen, ikon, konfigurasi API, dan pengujian UI.
- [Backend](backend/README.md): database, environment, endpoint, autentikasi, dan aturan transaksi.
- [Deployment](backend/README.md#deployment-sewaskill): konfigurasi Neon, Render, Vercel, dan verifikasi produksi.
- [Tugas 12 bagian Katalog](docs/tugas12-ejenia.md): unit test fungsi katalog, audit Lighthouse, dan optimisasi performa.

## Tim pengembang

| Nama                      | GitHub           |
| ------------------------- | ---------------- |
| Fadhil R.                 | `@fadhilr2`      |
| I Putu Gede Deva Gundhala | `@theepar`       |
| Adita R.                  | `@aditarhm`      |
| Jeni                      | `@ejeniamutiara` |
| Abdurrahman Saleh         | `@JustAHermit`   |
