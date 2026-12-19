# 0.0.5 düzeltme ve doğrulama

Tarih: 19 Aralık 2026. Ortam: Windows 11, kullanıcının Chrome profili.

## Sorun

- Gemini sekmesi açılıyor ama altyazı istemi yapıştırılmıyordu. Gemini
  arayüzü `rich-textarea`/Quill editöründen React + Lexical tabanlı
  `div[data-test-id="prompt-input"]` editörüne geçmiş; eski seçicilerin hiçbiri
  eşleşmiyordu.
- ChatGPT ve Claude uzun yapıştırmaları satır içi metin yerine "Pasted text"
  ekine çeviriyor. Eski doğrulama editörde tam metni aradığı için bu durumu
  hata sayıyordu.
- Gönderme adımı sabit beklemeyle tek bir tıklama deniyor, sonucunu
  doğrulamıyordu; gönder düğmesi geç etkinleşince istem gönderilmeden kalıyordu.
- Minimax gönder düğmesinin seçicileri eskimişti.

## Düzeltilen akış

- Yapıştırma/gönderme kodu `src/background/aiPaste.ts` içine taşındı ve
  testlerle kapsandı.
- Her sağlayıcı için güncel editör ve gönder düğmesi seçicileri eklendi;
  site arayüzünü değiştirirse görünür sohbet kutusu ve yakındaki gönder
  düğmesi için genel seçicilerle devam edilir. Gizli editörler atlanır.
- Yapıştırma gerçek kullanıcı yapıştırması gibi yapılır; satır içi metin veya
  istemin ilk satırını gösteren "Pasted text" eki başarı sayılır. Editör
  yapıştırmayı geç işlerse metin iki kez eklenmez; hiç işlemezse
  `insertText` yedeği kullanılır. Geri yüklenen eski taslak önce temizlenir.
- Gönderme: gönder düğmesi etkinleşene kadar (ek yüklemesi dahil) beklenir,
  tıklanır; gönderim doğrulanamazsa Enter, sonra form gönderimi denenir.
  Gönderim; editörün boşalması, ekin kalkması, adres değişmesi veya yanıt
  üretiminin başlamasıyla doğrulanır. Yapıştırılıp gönderilemezse kullanıcıya
  "Press Enter in the AI tab" hatası gösterilir.
- Otomatik gönderme artık varsayılan olarak açık; açılır pencereden
  kapatılabilir. Daha önce kapatan kullanıcının tercihi korunur.
- Aktarım isteğinin zaman aşımı 120 saniyeye çıkarıldı; servis çalışanı uzun
  aktarım sırasında canlı tutulur.

## Otomatik doğrulama

- `npx jest --runInBand`: 12 grup, 82 test başarılı.
- `npx tsc --noEmit`: başarılı.
- `npm run build`: başarılı.

## Canlı kanıt (derlenmiş yapıştırma fonksiyonu, kullanıcının Chrome'u)

Eklentinin kendisi yeniden yüklenmeden, paketlenen fonksiyonun aynısı sağlayıcı
sayfalarında çalıştırıldı. Test istemi 405 satır, 29.659 karakterdi.

| Sağlayıcı | Oturum | Yapıştırma | Gönderme |
| --- | --- | --- | --- |
| Gemini | açık | satır içi, 0,3 sn | gönderildi, yanıt geldi |
| ChatGPT | açık | "Pasted text" eki | ek yüklenince gönderildi |
| Claude | açık | "Pasted text" eki | gönderildi |
| AI Studio | açık | satır içi | Run ile çalıştı, yanıt geldi |
| Grok | kapalı (misafir) | satır içi | gönderildi |
| Minimax | kapalı | kısa istem satır içi | düğme bulundu, gönderilmedi |
| Kimi | kapalı | kısa istem satır içi | düğme bulundu, gönderilmedi |
| DeepSeek | kapalı | giriş sayfasına yönlendiriyor | test edilemedi |

Kimi oturum kapalıyken uzun yapıştırmada giriş penceresi açıyor. DeepSeek,
Kimi ve Minimax için gönderim, oturum açık bir hesapla ayrıca denenmelidir.
Sesli okuma (read aloud) bu sürümde yeniden doğrulanmadı.

Chrome'daki kurulum mağaza sürümüdür (`bnmelfbenpookpgolmnaiipmicmfbbpb`);
0.0.5 kullanıcıya ancak mağazaya yüklendikten ya da `dist` klasörü
"Paketlenmemiş öğe yükle" ile açıldıktan sonra ulaşır.

## Yayın paketi

`../build/youtube-glance-0.0.5-20261219-191356.zip` (11 dosya, manifest 0.0.5)

SHA-256: `120DD13102796CEFA44A2BC636E6D6D9D2EE3DDFD23B5587EBBE2C7E7912E524`

19 Aralık 2026'da bu paket mevcut mağaza öğesine yüklendi ve incelemeye
gönderildi (panelde "İncelemeyi bekliyor"). Onay henüz doğrulanmadı.
