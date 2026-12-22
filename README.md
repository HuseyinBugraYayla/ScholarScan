# ScholarScan — Akademik Belge Tarayıcı (PWA)

> **Canlı iPhone & Masaüstü Uygulama (Ücretsiz, Çevrimdışı):** [https://huseyinbugrayayla.github.io/ScholarScan/](https://huseyinbugrayayla.github.io/ScholarScan/)  
> iPhone Safari'den açıp **Paylaş → Ana Ekrana Ekle** dediğinizde tam ekran, internetsiz çalışan gerçek bir uygulama olarak kurulur.

Tamamen **ücretsiz**, **açık kaynak**, **reklamsız**, **filigransız**, **hesapsız**, **sıfır CDN** ve **%100 cihaz-içi çevrimdışı** çalışan kişisel doküman tarama uygulaması.

Yüksek lisans ders defterlerini, el yazısıyla yazılmış matematiksel denklemleri, ince kurşun kalem çizimlerini, grafikleri ve belgeleri hızlıca tarayıp **Claude, ChatGPT ve NotebookLM** ile kullanıma uygun okunaklı PDF dosyalarına dönüştürmek için tasarlanmıştır.

---

## Temel ve İleri Seviye Özellikler

- **Çoklu Çekim ve İçe Aktarma:** Arka kameradan tekli/seri çekim (`facingMode: environment`), galeriden aynı anda birden fazla görsel içe aktarma.
- **Otomatik Kenar Algılama & Perspektif Düzeltme:** Saf TypeScript hibrit Otsu + Sobel dışbükey zarf algoritması, 4 köşeyi elle düzenleme ve **parmak altı büyüteç (loupe)**, en-boy oranını koruyan projektif homografi.
- **Kurşun Kalem Korumalı İyileştirme:**
  - 4 mod: **Siyah-Beyaz (Akademik)**, **Gri Tonlamalı**, **Renkli**, **Orijinal**.
  - Aydınlatma normalizasyonu (gölge azaltma).
  - İnce kurşun kalem çizgilerini, indisleri (`x_i`), eksi işaretlerini (`-`) ve grafik eksenlerini koruyan **Kurşun Kalem & İndis Koruma** modu.
- **Orijinali Koruma ve Geri Alma:** Her sayfanın `originalBlob` verisi asla değiştirilmez; **Geri Al**, **Yinele** ve **Orijinale Sıfırla** her an çalışır.
- **Sayfa ve Ders Yönetimi:** Ders adına göre klasörleme, belge adı ve tarih belirleme, otomatik taslak kaydı (`IndexedDB`), yeniden çekme, döndürme, sıralama, silme ve tüm sayfalara tek tıkla filtre uygulama.
- **Sınırsız Dışa Aktarma:** `pdf-lib` ile sınırsız çok sayfalı PDF (`A4` veya `Orijinal En-Boy Oranı`; `Yüksek / Dengeli / Kompakt` kalite), tekli/ZIP **JPG ve PNG** dışa aktarma, iPhone paylaşım menüsü ve Dosyalar uygulaması (`navigator.share`).
- **Bellek Güvenliği (50+ Sayfa):** Görseller ve PDF sayfaları sırayla (`concurrency = 1`) işlenir; her işlem sonrası `canvas` ve `ImageBitmap` belleği temizlenir.
- **İleri Özellikler:**
  - Açık defterin iki sayfasını otomatik ayırma (sırt/gutter tespiti + manuel bölme).
  - Gerçek sayfa eğriliği düzeltme (**Coons Patch eğri ağ dewarping** + sırt esnetme).
  - **Bulanıklık kontrolü** (Laplacian varyansı) ve görüntü net/sabitken otomatik çekim.
  - İsteğe bağlı **yerel çevrimdışı TR/EN OCR** (`tesseract.js` + `tur+eng` yerel veri). Matematiksel denklemler veya düşük güvenli el yazısı satırları bozuk metin olarak üretilmez; atlanır ve **orijinal sayfa görüntüsü korunur**.

---

## Teknoloji ve Lisanslar (%100 Ücretsiz & Açık Kaynak)

| Paket | Lisans | Görevi |
|---|---|---|
| React 19 + TypeScript + Vite 8 | MIT / Apache-2.0 | Modern mobil-öncelikli PWA arayüzü |
| Saf TypeScript CV Motoru (`src/cv/`) | MIT (proje içi) | Kenar algılama, homografi, dewarp, gölge azaltma, çift sayfa bölme, bulanıklık |
| `pdf-lib` + `@pdf-lib/fontkit` | MIT | Cihaz-içi sınırsız PDF oluşturma ve Unicode OCR metin katmanı |
| `dejavu-fonts-ttf` (`DejaVuSans.ttf`) | Bitstream/DejaVu (Ücretsiz) | Türkçe (`ğüşiöçĞÜŞİÖÇ`) PDF metin katmanı desteği |
| `tesseract.js` + `@tesseract.js-data/{tur,eng}` | Apache-2.0 / MIT | Yerel, çevrimdışı TR+EN OCR |
| `idb` | ISC | Yerel IndexedDB kalıcılığı |
| `fflate` | MIT | Çoklu JPG/PNG için yerel ZIP paketleme |
| `lucide-react` | ISC | Yerel SVG ikonlar (CDN yok) |
| `vite-plugin-pwa` + `@vitejs/plugin-basic-ssl` | MIT | Çevrimdışı Service Worker, Manifest ve yerel HTTPS |

> Çalışma sırasında **hiçbir CDN, bulut API, reklam veya ücretli servis kullanılmaz.** İlk açılışta çevrimdışı kullanım için uygulama + yerel OCR dil paketleri (~40 MB) tarayıcı önbelleğine alınır; sonrasında internet tamamen kapalıyken çalışır.

---

## Kurulum ve Çalıştırma (Windows)

```powershell
cd ScholarScan
npm install
npm run build
npm run preview
```

Tarayıcınızda açın:
- **Yerel Önizleme (Windows):** `http://127.0.0.1:4173/`

### Geliştirme Modu
```powershell
npm run dev
```

### Birim, Görüntü İşleme ve PDF Stres Testleri
```powershell
npm test
```

---

## iPhone Safari'de Kullanma ve Ana Ekrana Ekleme (Yerel Ağ / HTTPS)

iOS Safari'de canlı arka kamera (`getUserMedia`) ve Service Worker tam çalışması için **HTTPS** bağlantısı gerektirir. Herhangi bir ücretli servis veya herkese açık yayınlama gerekmeden aynı Wi-Fi ağında çalıştırabilirsiniz:

1. Windows bilgisayarınızda HTTPS geliştirme sunucusunu başlatın:
   ```powershell
   npm run dev:https
   ```
2. Bilgisayarınızın yerel IP adresini öğrenin (`ipconfig` → örnek: `<BILGISAYAR-IP>`).
3. iPhone'unuz **aynı Wi-Fi** ağındayken Safari'de şu adresi açın:
   ```text
   https://<BILGISAYAR-IP>:5173
   ```
4. Kendinden imzalı (self-signed) sertifika uyarısı çıkarsa **"Ayrıntıları Göster" → "Bu Web Sitesini Ziyaret Et"** seçeneğine dokunun.
   - *(Canlı kamera izni HTTPS olmadan veya izin reddedilirse bile ScholarScan otomatik olarak yerel "Cihaz Kamerasını Aç" / "Galeriden Çoklu Fotoğraf Seç" yedeğini sunar.)*
5. Safari alt çubuğundaki **Paylaş** simgesine dokunun → **"Ana Ekrana Ekle"** → **Ekle**.
6. Bir kez açılıp önbellekleme tamamlandığında (`Çevrimdışı Hazır`), uçak modunda / internet kapalıyken bile çalışır.

> **Not (Windows Güvenlik Duvarı):** iPhone erişemezse Windows Güvenlik Duvarı'nda Node.js / port `5173` için yalnızca **Özel Ağ (Private Network)** gelen iznine onay verin.

---

## Veri Güvenliği ve Yedekleme Uyarısı

Tüm taramalar tarayıcının yerel **IndexedDB** alanında saklanır. iOS Safari veya Windows tarayıcısı uzun süre kullanılmadığında ya da önbellek temizlendiğinde depolama silinebilir.
- ScholarScan `navigator.storage.persist()` ile kalıcı depolama talep eder.
- Yine de **her önemli ders taramasından sonra PDF dışa aktarıp iCloud Drive / Dosyalar / bilgisayarınıza kaydetmeniz** önerilir. Dışa aktarılmamış taslaklar arayüzde uyarı rozeti ile gösterilir.
