HANX HUB — PATCHED PROJECT
==========================

Deploy ke Vercel
----------------
1. Extract ZIP ini.
2. Import folder `deploy-main` ke Vercel sebagai project baru, atau upload isinya ke repository project yang sudah terhubung.
3. Buka Vercel → Project → Settings → Environment Variables.
4. Tambahkan `GEMINI_API_KEY` dengan API key dari Google AI Studio.
5. Pastikan Environment Variable dipasang untuk Production (dan Preview jika diperlukan).
6. Redeploy project setelah menambahkan/mengubah Environment Variables.

Yang diperbaiki
---------------
- Memperbaiki nama file video background: HTML sekarang memakai `assets/background.mp4`.
- Memperbaiki nama thumbnail Violence District: HTML memakai `assets/violence-district.jpg`.
- Mengaktifkan pemutar musik opsional melalui tombol MUSIC: OFF/ON. Browser membutuhkan klik pengguna untuk mulai memutar audio.
- Memperbaiki parsing respons chatbot agar respons non-JSON tidak langsung dianggap sebagai kegagalan koneksi.
- Backend chat memiliki endpoint GET diagnostik di `/api/chat`.
- Memvalidasi body request dan riwayat chat.
- Menggunakan model Gemini yang tercantum pada dokumentasi resmi: `gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3.5-flash-lite`.
- Fallback berpindah model saat model sedang sibuk/tidak tersedia, dengan timeout per model.
- Menyamakan format module endpoint thumbnail dengan CommonJS.

Catatan penting
---------------
- File asli `assets/music.mp3`, `assets/background.mp4`, logo, dan gambar tetap disertakan.
- Jangan memasukkan API key ke file JavaScript, HTML, atau repository GitHub.
- Jika API masih gagal, buka `https://DOMAIN-KAMU/api/chat` setelah deploy. Respons diagnostik akan menunjukkan apakah function aktif dan apakah GEMINI_API_KEY terdeteksi (hanya true/false, bukan nilainya).
- Jika `configured: false`, periksa nama Environment Variable di Vercel dan lakukan redeploy.
- Jika chatbot memberi error 401/403, periksa validitas dan izin API key. Jika 429/5xx, layanan Gemini sedang membatasi atau mengalami gangguan.
