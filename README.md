# Coret Bareng - Game Menggambar Kolaboratif (Node.js + Socket.IO)

## Menjalankan
```bash
npm install
npm start                 # http://localhost:3000
MAX_PLAYERS=4 npm start   # ubah batas pemain per ruang (default 2)
```
Windows PowerShell: `$env:MAX_PLAYERS=4; npm start`

Uji dengan dua tab, atau ponsel di WiFi yang sama lewat `http://IP-LAPTOP:3000`.
Untuk akses online, deploy ke layanan yang menjalankan proses Node.js terus-menerus
(VPS, Render, Railway, dsb.). Hosting statis (GitHub Pages, dll.) tidak bisa.

## Struktur
- `server.js` : ruang (room), daftar pemain, riwayat goresan, siaran event.
- `public/index.html`, `style.css`, `app.js` : antarmuka, kanvas, alat gambar, pengujian.

## Event Socket.IO
| Event | Arah | Isi |
|---|---|---|
| create_room / join_room | klien -> server | nama, kode; dijawab status + riwayat gambar |
| draw_start, draw_move, draw_end | dua arah | id goresan, alat, warna, tebal, titik koordinat |
| fill | dua arah | titik isi + warna |
| change_tool | klien -> server | alat aktif (tampil di daftar pemain) |
| undo, clear_canvas | klien -> server -> semua | undo hanya goresan terakhir milik sendiri |
| players, player_left | server -> klien | daftar (ID, nama, warna kursor) |
| cursor | dua arah | posisi kursor |
| probe, probe_reply, canvas_hash | alat uji | latensi dan konsistensi |

Yang dikirim hanya koordinat, warna, tebal, dan jenis alat, bukan gambar utuh.

## Pengujian (bab 3.4 proposal)
- Black box: coba tiap fitur (alat, warna, tebal, isi, undo, hapus semua, simpan, keluar/masuk).
- Latensi: tombol "Uji latensi (30x)" mengukur RTT/2 ke pemain lain (min, rata-rata, maks).
  Ulangi pada WiFi yang sama dan jaringan berbeda; data mentah ada di console.
- Konsistensi: tombol "Cek konsistensi kanvas" membandingkan checksum piksel antar pemain.

## Catatan
- Riwayat gambar hanya disimpan di memori server; hilang saat ruang kosong atau server restart.
- Urutan goresan yang digambar bersamaan di titik yang sama bisa sedikit berbeda antar klien
  (dan memengaruhi isi warna). Cek konsistensi akan menampakkannya; ini bisa jadi bahan pembahasan.
