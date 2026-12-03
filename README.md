# yavuzyigit-gayrimenkul-platform

[![Open in Bolt](https://bolt.new/static/open-in-bolt.svg)](https://bolt.new/~/sb1-ylrwd4un)

## Ana site ve arama motoru

Ana site **yavuzyigitgayrimenkul.com**'dur. Bu sitedeki ilan (`/ilan/<slug>`), bölge ve ana sayfa,
arama motoruna ana sitedeki karşılığını asıl adres (canonical) olarak bildirir; eşleme
`src/lib/anaSite.ts`'tedir. Kampanya sayfaları kendi adresinde kalır ve `sitemap.xml` yalnız onları listeler.
Paylaşım önizlemesi (`og:url`) her sayfada bu sitenin kendi adresidir.
