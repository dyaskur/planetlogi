# Panduan Kurasi & QA Bilingual Bank Soal Statis PlanetLogi (G1–G6)

Folder ini berisi lembar review CSV (UTF-8 dengan BOM agar rapi di Excel & Google Sheets) untuk **1.560 soal original** (260 soal/kelas, mencakup seluruh **167 skill** di G1–G6 dengan 0 skill kosong dan 0 duplikasi soal).

## Daftar File

- `g1-curated-review.csv` — 260 soal Kelas 1
- `g2-curated-review.csv` — 260 soal Kelas 2
- `g3-curated-review.csv` — 260 soal Kelas 3
- `g4-curated-review.csv` — 260 soal Kelas 4
- `g5-curated-review.csv` — 260 soal Kelas 5
- `g6-curated-review.csv` — 260 soal Kelas 6
- `all-g1-g6-curated-review.csv` — gabungan seluruh 1.560 soal (diperbarui otomatis saat sync)

## Cara Membuka di Excel / Google Sheets

- **Excel**: langsung double-click file `.csv` (UTF-8 BOM sudah disertakan sehingga huruf beraksen dan simbol seperti `×`, `÷`, `°`, `²`, `³`, `π` terbaca dengan benar).
- **Google Sheets**: `File` → `Import` → `Upload` → pilih file CSV per kelas → `Separator type: Detect automatically`. Setelah selesai edit, `File` → `Download` → `Comma Separated Values (.csv)` lalu timpa file CSV kelas terkait di folder ini.

## Kolom yang Perlu Dicek & Diisi

Kolom yang direview (boleh diperbaiki langsung jika ada gaya bahasa/typo):
- `stem_en`, `stem_id` — teks soal dalam bahasa Inggris & Indonesia
- `options_en`, `options_id` — pilihan ganda (format: `A: ... | B: ... | C: ... | D: ...`, kosong jika bukan MCQ)
- `answer` — kunci jawaban (`single_numeric`, pecahan `a/b`, ID opsi `A..D`, atau `multi_numeric` `k=v; k2=v2`)
- `hint_en`, `hint_id` — petunjuk belajar
- `solution_en`, `solution_id` — langkah penyelesaian
- `diagram_note` — keterangan visual untuk soal yang membawa diagram (hanya informasi, tidak di-overwrite ke JSON). Gambarnya sendiri disimpan di field `diagram` pada `g1-g6-curated-pack.json` dan tetap utuh saat sync

Kolom status QA yang diisi oleh kurator:
- `qa_status` — pilih salah satu:
  - `PENDING_HUMAN_QA` — belum diperiksa manusia (status awal semua soal)
  - `APPROVED` — lolos QA bilingual & akurasi matematika (akan masuk status DB `PUBLISHED` saat seed)
  - `NEEDS_EDIT` — perlu revisi lanjutan (status DB `DRAFT`)
  - `REJECTED` — ditolak / tidak dipakai (status DB `ARCHIVED`)
- `qa_reviewer` — nama/ID reviewer manusia
- `qa_reviewed_at` — otomatis terisi UTC RFC3339 saat sync jika dikosongkan dan status bukan `PENDING_HUMAN_QA`
- `qa_notes` — catatan perbaikan/komentar opsional

## Perintah CLI Sinkronisasi & Status

Jalankan dari root repo:

- Cek progres kurasi:
  ```bash
  make curated-status
  ```
- Sinkronkan perubahan dari `g1-curated-review.csv`..`g6-curated-review.csv` kembali ke `content/questions/g1-g6-curated-pack.json` dan perbarui `all-g1-g6-curated-review.csv`:
  ```bash
  make curated-sync
  ```
- Sinkronkan satu file saja. Hanya lembar kelas yang soalnya ada di file itu (dan file gabungan) yang ditulis ulang, jadi suntingan di lembar kelas lain yang belum disinkronkan tetap aman:
  ```bash
  cd apps/api && go run ./cmd/curatedpack sync-csv --file ../../content/questions/review/g1-curated-review.csv
  ```
- Regenerasi awal (hanya bila diperlukan; akan mereset status ke `PENDING_HUMAN_QA`). **Jangan dijalankan lagi setelah revisi Kelas 1 dan Kelas 2**: perintah ini menimpa 246 soal Kelas 1 dan 253 soal Kelas 2 yang sudah ditulis ulang beserta gambarnya dengan soal dari generator:
  ```bash
  make curated-generate
  ```
- Setelah **100% soal (1.560/1.560)** berstatus `APPROVED` dengan `qa_reviewer` terisi, tandai sign-off bilingual:
  ```bash
  cd apps/api && go run ./cmd/curatedpack sync-csv --sign-off
  ```
