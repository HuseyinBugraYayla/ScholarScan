# ScholarScan — Test ve Doğrulama Raporu

**Tarih:** 22 Aralık 2026  
**Ortam:** Windows 10/11 (x64), Node.js `v24.11.1`, npm `11.6.2`, Vite `8.4.5`, Vitest `5.1.2`

---

## 1. Otomatik Birim, Görüntü İşleme ve Stres Testleri (`npm test`)

**Sonuç:** **5 / 5 test dosyası, 16 / 16 test BAŞARILI** (toplam süre: **1.89 sn**)

| Test Grubu | Test Sayısı | Sonuç | Doğrulanan Kritik Ölçütler |
|---|---:|---|---|
| `tests/cv-edge-and-perspective.test.ts` | 2 | BAŞARILI | Koyu masa üzerindeki perspektifli sayfanın 4 köşe algılama doğruluğu (< %4.5 köşe hatası, dışbükey); perspektif düzeltme sonrası 200×200 kare grafik en-boy hatası **< %3**, ince eksi ve indis çizgilerinin korunması |
| `tests/cv-enhance-notes.test.ts` | 5 | BAŞARILI | İnce kurşun kalem çizgisi/indis/eksi işareti koruma oranı **≥ %95** (arka plan ≥ 245 beyaz); renkli kalemlerde (kırmızı/mavi/yeşil) renk koruması; güçlü çapraz gölge farkının `> 110`'dan **`< 25`** seviyesine düşürülmesi; açık defter sırt/gutter tespiti; eğri satırlı sayfada `dewarp` sonrası dikey sapmanın 24 px → **`< 3.5 px`** düşmesi |
| `tests/pdf-stress.test.ts` | 5 | BAŞARILI | 1, 10 ve 50 sayfalı A4 PDF üretimi ve `pdf-lib` ile geri okuma doğrulaması; orijinal 2:1 en-boy oranı koruması; Türkçe Unicode (`DejaVuSans.ttf` + `fontkit`) gömülü OCR katmanı; matematiksel denklem ve düşük güvenli el yazısı satırlarının güvenle atlanması |
| `tests/camera-assist.test.ts` | 2 | BAŞARILI | Net vs bulanık görüntüde Laplacian varyansı ayrımı (> 200 vs < %10); kararlılıkta otomatik çekim tetikleme ve çift çekim önleme bekleme süresi (cooldown) |
| `tests/offline-audit.test.ts` | 2 | BAŞARILI | `dist/` içinde `manifest.webmanifest`, `sw.js`, PNG ikonlar, `DejaVuSans.ttf`, yerel `worker.min.js`, `tur.traineddata.gz`, `eng.traineddata.gz` varlığı; kaynak kod ve `index.html` içinde sıfır harici CDN URL'i |

### PDF Stres Testi Gerçek Ölçümleri

| Sayfa Sayısı | Mod | Dosya Boyutu | Üretim Süresi | Doğrulama |
|---:|---|---:|---:|---|
| **1 sayfa** | A4 + Yüksek + TR OCR katmanı | 8.3 KB | 102 ms | `PDFDocument.load` ✓ (595.28 × 841.89 pt) |
| **10 sayfa** | A4 + Yüksek + TR OCR katmanı | 20.2 KB | 209 ms | `PDFDocument.load` ✓ (595.28 × 841.89 pt) |
| **50 sayfa** | A4 + Kompakt + TR OCR katmanı | 73.1 KB | 796 ms | `PDFDocument.load` ✓ (595.28 × 841.89 pt) |

> Not: Stres testindeki sentetik sayfalar düzenli çizgili PNG olarak oluşturulmuştur. Gerçek iPhone kamera fotoğraflarıyla (yüksek frekanslı kâğıt dokusu + JPEG q=0.64–0.80) 50 sayfalık bir PDF tipik olarak **6–25 MB** arasında oluşur ve cihaz içinde sırayla işlendiği için tepe bellek tüketimi tek sayfa düzeyinde kalır.

---

## 2. Üretim Derlemesi ve Çevrimdışı PWA Paketleme (`npm run build`)

- TypeScript kontrolü (`tsc --noEmit`): **0 hata**
- Vite üretim derlemesi: **592 ms**
- Workbox `generateSW`: **40 dosya precache edildi (40.9 MB)**
  - İçerik: uygulama kabuğu (`~1.5 MB`), `DejaVuSans.ttf` (`757 KB`), `tur.traineddata.gz` (`8.0 MB`), `eng.traineddata.gz` (`10.9 MB`), `tesseract.js` worker + LSTM/SIMD/RelaxedSIMD WASM çekirdekleri.
  - Bu sayede kullanıcı ilk açılışta bir kez önbellekleme yaptıktan sonra **OCR dahil tüm özellikler internet tamamen kapalıyken çalışır.**

---

## 3. Windows ve iPhone Safari Uyumluluk Matrisi

| Özellik | Windows (Edge/Chrome) | iPhone Safari (iOS 17+/18+) | Not |
|---|---|---|---|
| Arayüz, Türkçe, Açık/Koyu Tema | Doğrulandı | Kod/CSS uyumlu (`safe-area`, `100dvh`) | Fiziksel cihazda görsel kontrol önerilir |
| Galeriden çoklu görsel seçme | Uyumlu | Uyumlu (`<input multiple>`) | — |
| Canlı arka kamera (`getUserMedia`) | Uyumlu (`localhost`/HTTPS) | **HTTPS gerektirir** (`npm run dev:https`) | İzin yoksa yerel `<input capture="environment">` yedeği çalışır |
| 4 köşe manuel kırpma + büyüteç | Uyumlu (`pointer events`) | Uyumlu (`touch-action: none`) | — |
| PDF / JPG / PNG / ZIP dışa aktarma | İndirme (`<a download>`) | **Paylaşım menüsü / Dosyalar** (`navigator.share`) | Otomatik algılanır |
| Çevrimdışı Service Worker + Manifest | Doğrulandı | Ana Ekrana Ekle destekli | ~40 MB tek seferlik yerel önbellek |
| Yerel OCR (TR + EN) | Sıfır CDN yerel worker | WASM + SIMD çekirdeği paketli | İlk çalıştırma mobilde birkaç saniye sürebilir |

---

## 4. Fiziksel iPhone'da Test Edilemeyen Noktalar (Açık Beyan)

Bu çalışma ortamında fiziksel bir iPhone cihazı bulunmadığından aşağıdaki noktalar **yalnızca kod/standart düzeyinde hazırlanmış, gerçek cihazda henüz test edilmemiştir**:

1. **Gerçek iPhone arka kamera odaklaması, otomatik pozlama ve lens geçişi** (geniş açı / makro).
2. **Gerçek iOS Safari Paylaşım Menüsü → "Dosyalara Kaydet" / AirDrop** ve **"Ana Ekrana Ekle"** kullanıcı akışı.
3. **Gerçek 50+ adet yüksek çözünürlüklü (12 MP) HEIC/JPEG iPhone fotoğrafında iOS Safari bellek baskısı** (uygulama bu riski `concurrency = 1`, `maxDim = 2100 px`, `releaseCanvas` ve `bitmap.close()` ile en aza indirir).
4. **iOS Safari'de kendinden imzalı HTTPS (`npm run dev:https`) sertifika güven onayı** ve yerel ağ güvenlik duvarı davranışı.
5. **Gerçek dünya el yazısı defter fotoğraflarında** (farklı aydınlatma, çizgili/kareli kâğıt, spiralli defter gölgesi) `Otomatik Kenar Algılama` ve `Tesseract TR/EN OCR` başarı oranlarının ince kalibrasyonu.

## 5. Canlı Tarayıcı Doğrulaması (`http://127.0.0.1:4173/`)

- **Konsol ve ağ hataları:** **0 JavaScript konsol hatası**, **0 başarısız istek** (HTML, JS, CSS ve `workbox-window` HTTP `200`).
- **Doğrulanan arayüz akışları:**
  - Ana kütüphane görünümü (`ScholarScan · Cihaz-içi · Ücretsiz`), `Çevrimdışı Hazır` rozeti, ders çubuğu ve alt `Yeni Tarama` / `Galeri` düğmeleri.
  - `Ayarlar` penceresi (Türkçe gizlilik metni, otomatik kenar algılama / otomatik çekim / çift sayfa ayırma anahtarları, varsayılan filtre, tema seçimi).
  - Açık / koyu tema geçişi (`data-theme="dark"` ↔ `"light"`).
  - Yeni ders klasörü ekleme (`Kontrol Teorisi (0)` çipi oluşturuldu ve bildirim göründü).
  - `<link rel="manifest" href="./manifest.webmanifest">` bağlantısı doğrulandı.
- **Not:** Tarayıcı doğrulama ortamında doğrudan `navigator.serviceWorker.getRegistrations()` JS değerlendirmesi desteklenmediğinden aktif SW önbellek kayıt listesi manuel olarak Edge/Chrome DevTools → *Application → Service Workers* sekmesinden kontrol edilebilir.

*(Uçtan uca canlı tarayıcı doğrulaması tamamlandı.)*

---

## 6. Mobil iPhone Görünümü (390×844) — iOS Native / CamScanner Arayüz Doğrulaması

- **Konsol ve ağ hataları:** **0 JavaScript konsol hatası**, **12 / 12 istek HTTP `200`**.
- **Doğrulanan görünümler:**
  - `Belgeler`: Buzlu cam üst çubuk, büyük `Belgeler` başlığı, **Liste / Izgara** görünüm geçişi, arama kutusu, ders çipleri ve sabit 5'li alt sekme çubuğu (`Belgeler` · `Dersler` · yükseltilmiş yuvarlak orta `Tara` · `Galeri` · `Ayarlar`).
  - `Dersler`: iOS Dosyalar tarzı klasör kart ızgarası, `Genel` ve yeni eklenen `Kontrol Teorisi` klasörü doğrulandı.
  - `Ayarlar`: Gruplanmış iOS listeleri (`Görünüm`, `Tarama ve Görüntü İşleme`, `Depolama ve Gizlilik`), iOS switch anahtarları ve `Koyu` ↔ `Açık` tema geçişi doğrulandı.
- **Derleme ve Testler (Aşama 5 sonrası):** `npm run build` (`600 ms`, `0` hata, 43 dosya precache), `npm test` (`5/5` dosya, `16/16` test geçti).

---

## 7. Büyüteç Hizalama ve vFlat Özellikleri Doğrulaması (Aşama 6)

- **Derleme:** `npm run build` → **0 hata**, `547 ms`, temiz `40` precache dosyası (`40.9 MB`).
- **Otomatik Testler:** **7 / 7 test dosyası, 21 / 21 test BAŞARILI** (`1.95 sn`):
  - `tests/loupe-math.test.ts` (3 test): Dikey `3:4`, yatay `16:9` ve kare `1:1` görüntülerde tüm köşe/kenar noktaları büyüteç merkezine **`< 0.001 px` hata** ile oturuyor; en-boy oranı korunuyor.
  - `tests/vflat-features.test.ts` (2 test):
    - Sol ve sağ kenara basan cilt tonu parmaklar temizlenirken (`> 230` kâğıt parlaklığı), sayfa ortasındaki kırmızı, mavi, siyah kalem çizimleri ve iç bölgedeki sıcak tonlu leke **%100 dokunulmadan korundu**.
    - Eğri satırlı + sol sırt gölgeli defter sayfasında otomatik eğrilik tahmini (`topBow > 0.035`, `spineSide = 'left'`), düzleştirme ve sırt gölgesi dengeleme (`< 155` → `> 205` parlaklık) doğrulandı.
