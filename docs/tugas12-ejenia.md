# Tugas 12: Testing dan Optimisasi Performa

Bagian: Katalog jasa (`/katalog`), dikerjakan oleh Ejenia Mutiara Karimuse (103022400124, SE-48-02).

Proyek: **SewaSkill**, platform pemesanan jasa digital. Tugas ini melanjutkan halaman Katalog yang dibuat sejak Pekan 11.

## 1. Fungsi yang diuji dan kontraknya

Tiga fungsi murni dipindahkan dari `KatalogPage.jsx` ke `frontend/src/state/catalog.js` supaya bisa diuji tanpa merender komponen.

### `validatePriceRange(minimum, maximum)`

Memeriksa isi kolom harga minimum dan maksimum pada filter katalog.

- Harus: mengembalikan string kosong bila kedua kolom kosong atau rentangnya benar.
- Harus: mengembalikan pesan "Harga minimum tidak boleh melebihi harga maksimum." bila minimum lebih besar dari maksimum.
- Harus: mengembalikan pesan "Harga harus berupa angka 0 atau lebih." bila ada harga negatif atau bukan angka.
- Tidak boleh: melempar error untuk input apa pun.

### `filterServices(services, users, filters)`

Menyaring daftar jasa berdasarkan kata kunci, kategori, lokasi, rentang harga, dan mode favorit.

- Harus: mencocokkan kata kunci ke judul, deskripsi, nama talent, dan lokasi tanpa membedakan huruf besar kecil, serta mengabaikan spasi di awal dan akhir.
- Harus: menggabungkan semua filter yang diisi (semuanya harus cocok).
- Harus: hanya mengembalikan jasa favorit bila mode favorit aktif.
- Harus: mengabaikan harga yang tidak valid, bukan menyembunyikan semua jasa.
- Tidak boleh: mengubah array asli. Bila tidak ada yang cocok, hasilnya array kosong.

### `sortServices(services, sort)`

Mengurutkan jasa berdasarkan pilihan "Urutkan".

- Harus: `harga-asc` dari paket termurah, `harga-desc` dari termahal, selain itu dari rating tertinggi.
- Harus: memakai harga paket termurah bila satu jasa punya beberapa paket.
- Tidak boleh: mengubah array asli. Jasa tanpa rating dianggap rating 0.

## 2. Unit test (Vitest)

File test: `frontend/src/state/catalog.test.js`, berisi 11 test dengan pola Arrange-Act-Assert.

| Fungsi               | Jumlah test | Kasus normal                                   | Kasus tepi / salah                                     |
| -------------------- | ----------- | ---------------------------------------------- | ------------------------------------------------------ |
| `validatePriceRange` | 4           | Rentang valid, kolom kosong                    | Minimum > maksimum, harga negatif, bukan angka         |
| `filterServices`     | 4           | Cari kata kunci, gabungan filter, mode favorit | Harga tidak valid, tidak ada hasil, daftar kosong      |
| `sortServices`       | 3           | Harga naik, harga turun, rating                | Rating kosong, daftar kosong, array asli tidak berubah |

Cara menjalankan dari root repository:

```
npm test -w frontend
```

![Hasil unit test](screenshots/tugas12/01-unit-test.png)

## 3. Audit performa sebelum optimisasi

Audit dijalankan dengan Lighthouse di Chrome DevTools (mode Navigation, perangkat Mobile, hanya kategori Performance) pada build produksi (`npm run build -w frontend` lalu `npm run preview -w frontend`) di `http://127.0.0.1:4173/katalog`.

![Skor sebelum](screenshots/tugas12/02-lighthouse-sebelum-skor.png)

![Metrik sebelum](screenshots/tugas12/03-lighthouse-sebelum-metrik.png)

Rekomendasi teratas dari Lighthouse:

1. **Improve image delivery**, perkiraan hemat 815 KiB. Gambar kartu jasa berukuran 1280×853 sampai 1536×1024 piksel, padahal hanya tampil sekitar 465×310.
2. **Render-blocking requests**, perkiraan hemat 800 ms. Penyebabnya CSS Google Fonts dan `index.css`.
3. **Reduce unused CSS dan JavaScript**, sekitar 36 KiB CSS dan 43 KiB JS belum terpakai di halaman ini.

![Image delivery sebelum](screenshots/tugas12/05-sebelum-image-delivery.png)

![Render-blocking sebelum](screenshots/tugas12/04-sebelum-render-blocking.png)

![Unused CSS dan JS sebelum](screenshots/tugas12/06-sebelum-unused-css-js.png)

## 4. Optimisasi yang diterapkan

### a. Optimisasi gambar

- Setiap gambar kartu dibuatkan versi lebar 768 piksel (`*-768.webp`) dengan kompresi WebP kualitas 78. Ukurannya turun dari 89–198 KB menjadi 26–42 KB per gambar.
- `ServiceCard.jsx` memakai `srcset` dan `sizes`, sehingga browser di HP mengunduh versi 768 piksel, sedangkan layar besar yang butuh resolusi lebih tinggi tetap bisa memakai versi asli.
- Atribut `loading="lazy"`, `width`, dan `height` tetap dipakai supaya gambar di bawah layar tidak diunduh lebih dulu dan tata letak tidak bergeser.

### b. Debouncing pencarian dan menghindari hitung ulang

- Hook baru `useDebouncedValue` (`frontend/src/hooks/useDebouncedValue.js`) menunda kata kunci pencarian 300 ms. Filter baru dijalankan setelah pengguna berhenti mengetik, bukan pada setiap huruf.
- Hasil filter, urutan, daftar lokasi, dan daftar favorit dibungkus `useMemo`, jadi hanya dihitung ulang saat datanya berubah. Sebelumnya semua dihitung ulang setiap kali halaman render, termasuk saat hanya mengganti tampilan kartu atau tabel.

## 5. Audit performa sesudah optimisasi

![Skor sesudah](screenshots/tugas12/07-lighthouse-sesudah.png)

![Image delivery sesudah](screenshots/tugas12/08-sesudah-image-delivery.png)

| Metrik                                   | Sebelum   | Sesudah   |
| ---------------------------------------- | --------- | --------- |
| **Skor Performance**                     | **88**    | **94**    |
| First Contentful Paint                   | 1,4 s     | 1,4 s     |
| Largest Contentful Paint                 | 3,8 s     | 3,1 s     |
| Total Blocking Time                      | 10 ms     | 0 ms      |
| Cumulative Layout Shift                  | 0         | 0         |
| Speed Index                              | 1,6 s     | 1,5 s     |
| Total gambar di "Improve image delivery" | 920,7 KiB | 245,7 KiB |

### Kenapa perubahan ini berdampak

Lighthouse menguji dengan emulasi HP dan jaringan Slow 4G, jadi setiap kilobyte yang diunduh terasa. Sebelumnya enam gambar kartu menghabiskan sekitar 920 KiB dan berebut bandwidth dengan font serta file CSS dan JS yang dibutuhkan untuk menampilkan judul halaman. Setelah gambar diganti versi 768 piksel, totalnya tinggal sekitar 246 KiB. Karena itu elemen terbesar di layar (judul "Skill yang tepat.") bisa tampil lebih cepat, dan LCP turun dari 3,8 s menjadi 3,1 s.

Debounce dan `useMemo` tidak banyak mengubah skor saat halaman pertama dimuat, karena Lighthouse tidak mengetik di kolom pencarian. Dampaknya terasa saat halaman dipakai: mengetik "desain" tidak lagi memicu enam kali penyaringan, dan mengganti tampilan kartu/tabel tidak menghitung ulang filter. Total Blocking Time juga turun dari 10 ms ke 0 ms, walaupun selisih sekecil ini bisa juga dipengaruhi variasi antar-audit.

Rekomendasi render-blocking (Google Fonts) belum diubah karena `index.html` dipakai bersama seluruh halaman milik anggota kelompok lain.

## 6. Tampilan mobile dan desktop

![Tampilan mobile](screenshots/tugas12/09-tampilan-mobile.jpg)

![Tampilan desktop](screenshots/tugas12/10-tampilan-desktop.jpg)
