# Uzak Atış

İki kişilik, masaüstü tarayıcıda oynanan birinci şahıs keskin nişancı düellosu.

**Oyna:** https://uzak-atis-duello-2026-12-20.atamuratkalkandsi.chatgpt.site/

Bu depo oyunun kaynak kodunu içerir. Canlı oyun, oda oluşturma API'si ve Cloudflare D1 veritabanı kullandığı için ChatGPT Sites üzerinde çalışır; GitHub Pages bu sunucu bileşenlerini tek başına çalıştırmaz.

## Oynanış

- Oda sahibi bağlantı oluşturur; arkadaşı bağlantıyla katılır.
- Üç harita: Kanyon, Dağ Geçidi, Sanayi Bölgesi.
- Üç tüfek: Ağır, Dengeli, Seri. Her birinin atış aralığı, mermi hızı, hava direnci ve isabet bölgesi hasarı farklıdır.
- 100 can, 3 dakikalık turlar, 3 tur galibiyetine ulaşan oyuncu maçı kazanır.
- Mermi uçuşu yerçekimi, karesel hava direnci ve rüzgârla güncellenir. Mermi yolunun her adımında nesnelerle kesişme kontrol edilir.
- Dürbün mesafe ve rüzgârı gösterir; 300 m sıfırlama ve açısal nişangâh çizgileri vardır.

## Kontroller

WASD hareket, fareyle bakış, sağ tıkla dürbün aç/kapat, sol tıkla ateş, Shift ile nefes tut.

## Teknik yapı

Vinext/React ve Three.js istemcisi Cloudflare Sites üzerinde çalışır. D1 yalnızca özel oda ve WebRTC bağlantı kurma bilgilerini saklar. Oyun verisi iki oyuncu arasında WebRTC veri kanalıyla aktarılır. Oda sahibinin tarayıcısı mermi ve isabet hesabını yönetir.

WebRTC bağlantısı STUN kullanır. Bazı kısıtlayıcı ağlarda TURN sunucusu olmadan doğrudan bağlantı kurulamayabilir. Bağlantı koptuğunda yeni oda oluşturulabilir.
