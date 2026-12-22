# ScholarScan — Geliştirme Günlüğü (Aşama Bazlı)

Bu belge her aşamada ne yapıldığını, hangi dosyaların eklendiğini/değiştirildiğini ve teknik gerekçesini özetler.

---

## Aşama 1: Proje Kurulumu ve Çalışan MVP

### Yapılanlar ve Eklenen Dosyalar
- **Kurulum ve Yapılandırma:** `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html`.
  - **Neden:** Sıfır CDN, tamamen açık kaynak (`MIT` / `Apache-2.0` / `ISC`), Vite 8 + React 19 + TypeScript 5.9 + `vite-plugin-pwa` + `@vitejs/plugin-basic-ssl` altyapısı kuruldu.
- **Veri Modelleri ve Yerel Depolama:** `src/types/models.ts`, `src/db/storage.ts`.
  - **Neden:** Dersler (`courses`), belgeler (`documents`), sayfalar (`pages`) ve ayarlar (`settings`) IndexedDB'de saklanır. `originalBlob` alanı her düzenlemeden bağımsız ve değiştirilemez tutulur; geri alma geçmişi (`history`) her sayfada saklanır.
- **Bellek Güvenli Sıralı Kuyruk ve Biçimlendiriciler:** `src/lib/memoryQueue.ts`, `src/lib/format.ts`.
  - **Neden:** 50+ sayfalı defterlerde iPhone Safari bellek çökmesini önlemek için `runSequential` (`concurrency = 1`) ve `releaseCanvas` (`width = 0; height = 0`) kullanıldı.
- **Perspektif Düzeltme ve Görüntü G/Ç:** `src/cv/types.ts`, `src/cv/perspective.ts`, `src/cv/imageIO.ts`.
  - **Neden:** 10 MB WASM OpenCV.js yerine saf TypeScript `TypedArray` tabanlı CV motoru seçildi. Bu yaklaşım iOS Safari WASM bellek sızıntısını önler, soğuk başlatmayı hızlandırır ve Vitest ile doğrudan Node'da nicel test yapılmasına izin verir. DLT 3×3 homografi + Zhang en-boy oranı koruması formüllerin ve grafiklerin gerilmesini engeller.
- **PDF, Görsel ve Paylaşım Dışa Aktarma:** `src/export/pdfExporter.ts`, `src/export/imageExporter.ts`, `src/export/share.ts`.
  - **Neden:** `pdf-lib` ile sınırsız sayfa, sırayla 1'er sayfa gömme, `A4` / `Orijinal` oran, `Yüksek / Dengeli / Kompakt` profiller, Türkçe karakter desteği için `@pdf-lib/fontkit` + yerel `DejaVuSans.ttf`, çoklu JPG/PNG için `fflate` ZIP ve iPhone için `navigator.share` (`Dosyalar` uygulaması) desteği eklendi.
- **Sayfa İşleme Servisi:** `src/services/pageProcessor.ts`.
  - **Neden:** İçe aktarma, çekim, düzenleme uygulama, geri al/yinele, orijinale sıfırlama ve manuel bölme mantığını arayüzden ayırdı.
- **Akademik, Mobil Öncelikli Türkçe Arayüz:** `src/styles/app.css`, `src/components/BlobImage.tsx`, `src/components/LibraryView.tsx`, `src/components/CaptureView.tsx`, `src/components/DocumentView.tsx`, `src/components/PageEditorModal.tsx`, `src/components/ExportModal.tsx`, `src/components/SettingsModal.tsx`, `src/App.tsx`.
  - **Neden:** Açık/koyu tema, büyük çekim düğmesi, sayfa sayacı, küçük önizleme şeridi, ders klasörleme, otomatik taslak kaydı, parmak altı büyüteçli (loupe) 4 köşe kırpma ve kolay erişilen PDF dışa aktarma düğmesi eklendi.

---

## Aşama 2: Otomatik Belge Kenarı Algılama ve Kurşun Kalem Korumalı İyileştirme

### Yapılanlar ve Eklenen Dosyalar
- **Hibrit Kenar Algılama:** `src/cv/edgeDetect.ts`.
  - **Neden:** (A) Otsu parlak sayfa maskesi + en büyük bağlantılı bileşen dışbükey zarfı ve (B) Sobel gradyan kenar noktaları dışbükey zarfı birlikte skorlanır. Güven düşükse güvenli kenar boşluklu dörtgen döner ve kullanıcı elle düzeltebilir.
- **Gölge Azaltma ve Akademik Filtreler:** `src/cv/enhance.ts`.
  - **Neden:** Kaba ölçekli morfolojik kapanış + yumuşatılmış aydınlatma haritası `L(x,y)` ile döküm gölgeleri ve masa lambası gradyanları silinir. Akademik `Siyah-Beyaz` modda yıkıcı 1-bit eşikleme yerine **yerel integral ortalama tabanlı yumuşak diz (soft-knee) + `pencilProtection`** uygulanarak ince grafit çizgileri, indisler ve eksi işaretleri korunur.

---

## Aşama 3: İleri Seviye Özellikler

### Yapılanlar ve Eklenen Dosyalar
- **Açık Defter İki Sayfa Otomatik Ayırma:** `src/cv/doublePageSplit.ts`.
  - **Neden:** Yatay çift sayfalarda orta %35–%65 bölgesinde üst/orta/alt şerit parlaklık vadisi analiz edilerek defter sırtı bulunur ve güvenli küçük bindirme payıyla sol/sağ iki ayrı sayfaya bölünür.
- **Gerçek Sayfa Eğriliği Düzeltme (Dewarping):** `src/cv/dewarp.ts`.
  - **Neden:** Düzlemsel homografi tek başına bükülmüş defter satırlarını düzeltemez. Karesel Bézier üst/alt sınır eğrileri + yatay sırt yay-uzunluğu açılımı (`unfoldSpineU`) kullanan parametrik eğri ağı eklendi; ayrıca otomatik eğrilik tahmini (`estimatePageCurvature`) eklendi.
- **Bulanıklık Kontrolü ve Otomatik Çekim:** `src/cv/cameraAssist.ts`.
  - **Neden:** Merkez bölgede Laplacian varyansı ile netlik ölçülür; kareler arası ortalama mutlak fark ile sabitlik izlenip ~900 ms kararlılıkta otomatik çekim tetiklenir (1.6 sn bekleme süresiyle çift çekim engellenir).
- **İsteğe Bağlı Yerel Çevrimdışı OCR:** `src/ocr/mathFilter.ts`, `src/ocr/localOcr.ts`, `scripts/copy-ocr-assets.mjs`.
  - **Neden:** `tesseract.js` v7 worker/WASM ve `tur`/`eng` dil paketleri `public/ocr/` içine yerel kopyalanır (sıfır CDN). `filterMathSafeLines` matematiksel denklem yoğunluğu veya düşük güven (`< 65`) gördüğü satırları bozuk metin üretmemek için güvenle atlar ve orijinal görüntüyü korur.

---

## Aşama 4: Çevrimdışı PWA, İkonlar, Testler ve Belgeler

### Yapılanlar ve Eklenen Dosyalar
- **PWA İkonları ve Manifest:** `scripts/generate-icons.mjs` (`192`, `512`, `apple-touch-icon`, `favicon.svg`), `src/main.tsx` (`virtual:pwa-register`), `src/vite-env.d.ts`.
- **Otomatik Test Paketi:** `tests/cv-edge-and-perspective.test.ts`, `tests/cv-enhance-notes.test.ts`, `tests/pdf-stress.test.ts`, `tests/camera-assist.test.ts`, `tests/offline-audit.test.ts`.
- **Belgeler:** `README.md`, `DEVELOPMENT_LOG.md`, `TEST_REPORT.md`.

---

## Aşama 5: iOS Native / CamScanner Tarzı Uygulama Arayüzü Yükseltmesi

### Yapılanlar ve Eklenen/Güncellenen Dosyalar
- **iOS Stil Sistemi (`src/styles/app.css`):** Buzlu cam üst/alt çubuklar (`backdrop-filter: blur(22px)`), sabit alt sekme çubuğu (`.bottom-tabbar`), yükseltilmiş orta `Tara` düğmesi, CamScanner köşe L-braket vizör kılavuzları, iOS switch anahtarları (`.ios-switch`), liste/ızgara görünüm desteği, bottom-sheet modal geçişleri ve `overscroll-behavior-y: none`.
- **Yeni Sekme Bileşenleri:** `src/components/BottomTabBar.tsx` (`Belgeler` · `Dersler` · büyük orta `Tara` · `Galeri` · `Ayarlar`), `src/components/CoursesView.tsx` (iOS Dosyalar tarzı klasör kartları), `src/components/SettingsView.tsx` (gruplanmış iOS Ayarlar ekranı).
- **Kütüphane & Belge İyileştirmeleri (`src/components/LibraryView.tsx`, `src/components/DocumentView.tsx`, `src/App.tsx`):**
  - Varsayılan CamScanner liste görünümü + ızgara geçiş anahtarı (`localStorage` kalıcılığı).
  - Belge satırında ve belge içinde **tek tıkla Hızlı Paylaş** (Dengeli A4 PDF oluşturup doğrudan WhatsApp / iOS Dosyalar paylaşım menüsünü açar).
  - Dinamik `<meta name="theme-color">` ile iPhone üst durum çubuğu açık/koyu temaya otomatik uyum sağlar.
- **Kamera ve Editör (`src/components/CaptureView.tsx`, `src/components/PageEditorModal.tsx`):**
  - Kamerada hızlı filtre çubuğu (`S-B` / `Gri` / `Renkli` / `Orijinal`), köşe L-braket vizör, sağ altta canlı sayfa sayacı balonu + son çekilen sayfa önizlemeli `Bitti` düğmesi.
  - Filtre sekmesinde **"Basılı Tut: Orijinal"** (`onPointerDown` / `onPointerUp`) anlık karşılaştırma düğmesi.

---

## Aşama 6: Büyüteç Piksel Hizalama Düzeltmesi ve vFlat Scan Özellikleri

### Yapılanlar ve Eklenen/Güncellenen Dosyalar
- **Büyüteç (Loupe) Piksel-Birebir Hizalama (`src/lib/loupeMath.ts`, `src/components/PageEditorModal.tsx`, `src/styles/app.css`):**
  - Eski CSS yüzde konumlandırmasının (`backgroundPosition: nx*100%`) köşelerde oluşturduğu büyük kayma ve font taban çizgisi (`::after { content: '+' }`) sapması tamamen kaldırıldı.
  - `computeLoupeTransform`: görüntünün gerçek piksel boyutuyla (`imgWidth * zoom`, `imgHeight * zoom`) `half - nx * bgWidth` hesaplayarak `(nx, ny)` noktasını her köşede **< 0.001 px hata** ile tam büyüteç merkezine oturtur.
  - `<svg>` katmanı `imgRef` boyutlarıyla 1:1 eşleştirildi (`viewBox="0 0 imgW imgH"`); büyüteç içine tam merkezlenmiş SVG nişangâh ve o köşeye bağlanan iki mavi kenar çizgisinin yakınlaştırılmış önizlemesi eklendi.
- **vFlat Görünür Parmak Temizleme (`src/cv/fingerRemoval.ts`):**
  - Çift renk uzayı (YCbCr + HSV) cilt tonu tespiti + 3×3 morfolojik açma + yalnızca **dış kenarlara temas eden** margin bileşenlerini seçme kuralı.
  - Sayfa ortasındaki kırmızı/mavi/siyah kalem çizimleri ve formüller **hiç silinmez**; parmak bölgesi çevre kâğıdın üst persentil tonu ve yumuşak geçişle doldurulur.
- **vFlat Otomatik Eğri Sayfa Düzleştirme + Sırt Gölgesi Giderme (`src/cv/dewarp.ts`, `src/cv/pipeline.ts`, `src/services/pageProcessor.ts`):**
  - `estimatePageCurvature`: 14 dikey şeritte üst/alt zarf takibi + komşu şerit yatay projeksiyon **çapraz korelasyonu** ile otomatik eğrilik ve sırt yönü tahmini.
  - `compensateSpineShadow`: Açık defter sırtında oluşan 3B kararmayı yatay sütun persentil profiliyle kâğıt beyazına dengeler.
  - `pipeline.ts`: Parmak temizleme RGB aşamasında (gri/S-B öncesinde) uygulanır; `originalBlob` yine dokunulmaz kalır.
- **Arayüz Entegrasyonu (`src/components/CaptureView.tsx`, `src/components/SettingsView.tsx`, `src/components/DocumentView.tsx`, `src/types/models.ts`):**
  - `CaptureView`: Çift Sayfa (Kitap Modu) açıkken ortada dikey kesikli sırt çizgisi + `Sol Sayfa | Sağ Sayfa` rozeti.
  - `PageEditorModal`: `vFlat` sekmesinde tek tık **"vFlat Otomatik Düzleştir"** ve `Parmak Temizle` anahtarı.
  - `SettingsView`: **vFlat Akıllı Düzeltmeler** bölümü (`Eğri sayfaları otomatik düzleştir` ve `Görünür parmakları temizle` varsayılan açık).
  - `DocumentView`: İşlenen sayfalarda `Düz` ve `Parmak✓` bilgi rozetleri.
- **Yeni Testler:** `tests/loupe-math.test.ts` (3 test), `tests/vflat-features.test.ts` (2 test).
