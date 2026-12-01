HANX HUB — UPDATED PROJECT
==========================

Deploy ke Vercel
----------------
1. Extract ZIP ini.
2. Import folder `deploy-main` ke Vercel sebagai project baru, atau upload isinya ke repository project yang sudah terhubung.
3. Buka Vercel → Project → Settings → Environment Variables.
4. Tambahkan `GEMINI_API_KEY` dengan API key dari Google AI Studio.
5. Pastikan Environment Variable dipasang untuk Production (dan Preview jika diperlukan).
6. Redeploy project setelah menambahkan/mengubah Environment Variables.

Arah desain yang diterapkan
---------------------------
- Identitas hitam–ungu neon premium (glow lebih kuat, emblem, tombol, partikel).
- Opening khusus perkenalan HANX HUB (splash intro dengan animasi logo + progress bar).
- Script Collection sebagai fokus utama (label, judul, hero CTA, home divider).
- Hamburger menu: Projects, Updates, Social Media, About (+ Home & HANX AI Chat).
- Animasi modern, efek glow, partikel, dan transisi halus tetap dipertahankan & ditingkatkan.
- Gemini AI lebih pintar: respons lebih utuh (max tokens 2048), konteks percakapan lebih panjang (24 turns), system prompt ditingkatkan.
- Musik dan video asli tetap dipertahankan.
- Tidak menampilkan label FREE (diganti OPEN / Open Access / Open Community).

Yang diperbaiki sebelumnya
--------------------------
- Nama file video background: assets/background.mp4
- Thumbnail Violence District: assets/violence-district.jpg
- Pemutar musik opsional (MUSIC: OFF/ON)
- Parsing respons chatbot lebih tangguh
- Endpoint GET diagnostik di /api/chat
- Validasi body & riwayat chat
- Fallback model Gemini + timeout
- Format module thumbnail CommonJS

Catatan penting
---------------
- File asli assets/music.mp3, assets/background.mp4, logo, dan gambar tetap disertakan.
- Jangan memasukkan API key ke file JavaScript, HTML, atau repository GitHub.
- Jika API masih gagal, buka https://DOMAIN-KAMU/api/chat setelah deploy. Respons diagnostik menunjukkan apakah function aktif dan apakah GEMINI_API_KEY terdeteksi (true/false).
- Jika configured: false, periksa nama Environment Variable di Vercel dan redeploy.
- Jika chatbot error 401/403, periksa validitas API key. Jika 429/5xx, layanan Gemini sedang membatasi atau gangguan.
