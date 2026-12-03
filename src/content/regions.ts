// Bölge rehberi: Karasu, Kocaali ve Kaynarca tanıtım yazıları (SEO).
// Tek kaynak: hem React sayfası (src/pages/RegionPage.tsx) hem de arama motorları için
// sunucuda hazırlanan HTML (api/bolge.ts) bu dosyayı okur. Bu yüzden burada React,
// tarayıcı ya da '@/...' kısayolu kullanılmaz; düz veri olarak kalmalı.
//
// Yazım kuralları: rakam uydurulmaz, yatırım vaadi verilmez, imar konusunda kesin hüküm
// kurulmaz (belediyeden teyit önerilir). Bölge bilgisini değiştirirken bu kurallara uyun.

export type RegionSlug = 'karasu' | 'kocaali' | 'kaynarca';

export interface RegionFaq {
  q: string;
  a: string;
}

export interface Region {
  slug: RegionSlug;
  /** İlanlardaki ilçe adı (Listing.district ile birebir). */
  district: string;
  /** Bulunma eki ile: Karasu'da, Kocaali'de. */
  locative: string;
  /** Sayfa adresi, ör. /karasu-satilik-arsa */
  path: string;
  /** Tarayıcı sekmesi ve arama sonucu başlığı (marka sonra eklenir). */
  seoTitle: string;
  /** Arama sonucu açıklaması (en fazla ~160 karakter). */
  seoDescription: string;
  eyebrow: string;
  h1: string;
  /** Ana sayfadaki bölge kartı için kısa özet. */
  summary: string;
  paragraphs: string[];
  highlights: string[];
  suitableFor: string;
  neighborhoods: string[];
  faq: RegionFaq[];
}

export const REGIONS: Region[] = [
  {
    slug: 'karasu',
    district: 'Karasu',
    locative: "Karasu'da",
    path: '/karasu-satilik-arsa',
    seoTitle: 'Karasu Satılık Arsa: Denize Yakın İmarlı Parseller',
    seoDescription:
      "Karasu'da satılık arsa ilanları ve bölge rehberi: denize yakın villa imarlı parseller, konut arsaları, ada/parsel ve imar bilgisiyle.",
    eyebrow: 'Karasu · Sakarya',
    h1: "Karasu'da satılık arsa: denize yakın, İstanbul'a kısa yol",
    summary:
      'Uzun kumsalı, yazlık yerleşimleri ve canlı çarşısıyla Sakarya kıyısının en bilinen ilçesi. Denize yakın villa imarlı parseller ve iç kesimlerde daha uygun konut arsaları.',
    paragraphs: [
      "Karasu, Sakarya'nın Karadeniz kıyısındaki en bilinen ilçesi. Uzun kumsalı, sahil boyunca uzanan yazlık yerleşimleri ve canlı çarşısıyla hem tatil hem de yıl boyu yaşam için tercih ediliyor. İstanbul'dan otoyolla birkaç saatte ulaşılabilmesi, hafta sonu evi ya da emeklilik için sahil arsası arayanların ilçeye ilgisini artırıyor.",
      'Bölgenin potansiyelini besleyen başlıca etkenler; liman ve demiryolu bağlantısı gibi ulaşım yatırımları, sahile paralel gelişen konut alanları ve her yaz yenilenen yazlık talebi. Yalı, İncilli ve Limandere gibi denize yakın mahallelerde villa imarlı parseller öne çıkarken, Kurudere ve Aziziye gibi iç kesimlerde daha uygun fiyatlı konut imarlı arsalar ve tarlalar bulunuyor.',
      "Karasu'da arsa seçerken denize uzaklık kadar imar durumu, yola cephe ve elektrik-su bağlantısı da fiyatı belirliyor. Bu yüzden her ilanımızda ada/parsel, emsal ve TAKS değerlerini, altyapı bilgisini ve parselin haritadaki sınırını birlikte gösteriyoruz.",
    ],
    highlights: [
      'Uzun kumsal ve sahil şeridi',
      'Acarlar Longozu ve doğal alanlar',
      'Liman ve demiryolu bağlantısı',
      'Gelişmiş çarşı, okul ve sağlık hizmetleri',
    ],
    suitableFor: 'Yazlık ev yapmak isteyenler, sahile yakın villa arsası arayanlar, uzun vadeli arsa alıcıları.',
    neighborhoods: ['Yalı', 'İncilli', 'Limandere', 'Kurudere', 'Aziziye', 'Kuzuluk'],
    faq: [
      {
        q: "Karasu'da arsa alırken nelere dikkat etmeliyim?",
        a: 'İmar durumunu belediyeden imar durum belgesiyle teyit edin, tapunun müstakil mi hisseli mi olduğuna bakın, yola cephe ve elektrik-su bağlantısını kontrol edin. Eğimli parsellerde kot ve zemin etüdü bilgisi de önemlidir.',
      },
      {
        q: "Karasu'da denize yakın arsa hangi mahallelerde bulunur?",
        a: 'Sahile yakın arsalar çoğunlukla Yalı, İncilli ve Limandere gibi kıyı mahallelerindedir. İç kesimlerdeki Kurudere ve Aziziye gibi mahallelerde ise daha geniş ve daha uygun fiyatlı parseller bulunur. Güncel seçenekler için bu sayfadaki ilanlara bakabilirsiniz.',
      },
    ],
  },
  {
    slug: 'kocaali',
    district: 'Kocaali',
    locative: "Kocaali'de",
    path: '/kocaali-satilik-arsa',
    seoTitle: 'Kocaali Satılık Arsa: Sakin Sahil, Geniş Parseller',
    seoDescription:
      "Kocaali'de satılık arsa ilanları ve bölge rehberi: denize yakın villa parselleri, ana yol üzerinde imarlı arsalar ve anahtar teslim ev imkânı.",
    eyebrow: 'Kocaali · Sakarya',
    h1: "Kocaali'de satılık arsa: sakin sahil, geniş parseller",
    summary:
      'Karasu’nun doğusunda, doğasını korumuş sakin bir sahil ilçesi. Geniş parseller, temiz plajlar ve anahtar teslim ev projelerine uygun arsalar.',
    paragraphs: [
      "Kocaali, Karasu'nun doğusunda yer alan, daha sakin ve doğasını korumuş bir sahil ilçesi. Temiz plajları, yeşil tepeleri ve fındık bahçeleri arasında kalabalıktan uzak bir yaşam arayanlar için öne çıkıyor.",
      "Karasu'ya göre daha yeni gelişen bir pazar olduğundan, benzer konumdaki arsalarda ilan fiyatları çoğu zaman daha erişilebilir seviyede. Yalpankaya ve Kozluk gibi denize yakın mahallelerde villa parselleri, Kirazlı gibi ana yol üzerindeki bölgelerde ise ticari ve konut imarlı parseller bulunuyor.",
      "Geniş parseller ve sakin çevre, Kocaali'yi anahtar teslim ev projeleri için de uygun kılıyor. Arsanızı seçip ev modelinizi belirlediğinizde, inşaat sürecini de birlikte planlayabiliyoruz.",
    ],
    highlights: [
      'Sakin ve temiz plajlar',
      'Doğa, orman ve fındık bahçeleri',
      "Karasu'ya kısa mesafe",
      'Anahtar teslim ev imkânı',
    ],
    suitableFor: 'Huzurlu bir sahil evi isteyenler, geniş bahçeli parsel arayanlar, anahtar teslim ev planlayanlar.',
    neighborhoods: ['Yalpankaya', 'Kozluk', 'Kirazlı', 'Aydoğan', 'Gümüşoluk'],
    faq: [
      {
        q: "Kocaali'de arsa alıp ev yaptırabilir miyim?",
        a: 'İmarlı bir parselde, belediyenin verdiği yapılaşma şartlarına (emsal, TAKS, kat sayısı) uygun proje ile ev yapılabilir. Arsa seçiminden anahtar teslime kadar süreci birlikte planlayabiliriz; parselin şartlarını belediyeden teyit etmenizi öneririz.',
      },
      {
        q: "Kocaali mi Karasu mu?",
        a: "Sakinlik ve geniş parsel önceliğinizse Kocaali, gelişmiş çarşı ve hizmetlere yakınlık önceliğinizse Karasu öne çıkar. İki ilçe birbirine yakın olduğu için ikisindeki ilanlara birlikte bakmak da iyi bir yöntemdir.",
      },
    ],
  },
  {
    slug: 'kaynarca',
    district: 'Kaynarca',
    locative: "Kaynarca'da",
    path: '/kaynarca-satilik-arsa',
    seoTitle: 'Kaynarca Satılık Arsa: Uygun Fiyatlı Köy ve Bahçe Arsaları',
    seoDescription:
      "Kaynarca'da satılık arsa ilanları ve bölge rehberi: köy yerleşik alanında imarlı parseller, tarla ve bahçe arsaları, ada/parsel bilgisiyle.",
    eyebrow: 'Kaynarca · Sakarya',
    h1: "Kaynarca'da satılık arsa: uygun fiyatlı köy ve bahçe arsaları",
    summary:
      'Karasu’nun güneyinde, tarımın ve köy yaşamının öne çıktığı ilçe. Sahil ilçelerine göre daha uygun fiyatlı köy arsaları, tarla ve hobi bahçeleri.',
    paragraphs: [
      "Kaynarca, Karasu'nun güneyinde, tarımın ve köy yaşamının öne çıktığı bir ilçe. Verimli toprakları, dereleri ve yeşil vadileriyle şehirden uzaklaşmak isteyenlere doğayla iç içe bir yaşam sunuyor; sahile ise kısa bir sürüşle ulaşılabiliyor.",
      "Bölgede arsa ilan fiyatları sahil ilçelerine göre belirgin biçimde daha düşük. Bu da hobi bahçesi, köy evi ya da tarımsal kullanım düşünenler için Kaynarca'yı cazip bir başlangıç noktası yapıyor. Köy yerleşik alanlarındaki imarlı parseller ve geniş tarlalar en çok aranan arsa türleri.",
      'İmarsız tarla alırken üzerine ne yapılabileceğini belediyeden ve ilgili kurumlardan önceden öğrenmenizi öneriyoruz. İlanlarımızda imar durumunu ve tapu türünü açıkça belirtiyoruz.',
    ],
    highlights: [
      'Uygun giriş fiyatları',
      'Verimli tarım arazileri',
      'Sakin köy yaşamı',
      'Karasu ve sahile yakınlık',
    ],
    suitableFor: 'Hobi bahçesi ya da köy evi arayanlar, tarım arazisi alacaklar, bütçesini korumak isteyenler.',
    neighborhoods: [],
    faq: [
      {
        q: 'İmarsız tarlaya ev yapılabilir mi?',
        a: 'İmarsız tarlada konut yapımı çoğu durumda mümkün değildir. Ne tür yapı yapılabileceği parselin durumuna bağlıdır; satın almadan önce belediyeden ve ilgili kurumlardan bilgi alın.',
      },
      {
        q: "Kaynarca'da hobi bahçesi için arsa nasıl seçilir?",
        a: 'Yola cephe, suya erişim, tapunun müstakil olması ve parselin eğimi en önemli ölçütlerdir. Hisseli tapularda kullanım ve satış daha zor olabilir; ilan detayında tapu türünü kontrol edin.',
      },
    ],
  },
];

/** Her bölge sayfasının sonunda gösterilen ortak sorular. */
export const COMMON_FAQ: RegionFaq[] = [
  {
    q: 'Karasu, Kocaali ve Kaynarca arasında nasıl seçim yapmalıyım?',
    a: 'Denize yakınlık ve gelişmiş hizmetler öncelikliyse Karasu, sakin sahil ve geniş parsel arıyorsanız Kocaali, bütçe ve tarım ya da hobi bahçesi öncelikliyse Kaynarca öne çıkar. Bu bilgiler genel bir rehberdir, yatırım tavsiyesi değildir.',
  },
  {
    q: 'İlanlardaki imar ve parsel bilgileri ne kadar güvenilir?',
    a: 'İmar ve parsel bilgileri ilan detayında tek kaynaktan gösterilir; doğrulanmamış bilgiler açıkça belirtilir. Kesin bilgi için resmi belgelerle (imar durum belgesi, tapu kaydı) teyit etmenizi öneririz.',
  },
];

export const REGION_SLUGS = REGIONS.map((r) => r.slug);

export function regionBySlug(slug: string): Region | undefined {
  return REGIONS.find((r) => r.slug === slug);
}

/** '/karasu-satilik-arsa' (sondaki / olsa da) → bölge. */
export function regionByPath(path: string): Region | undefined {
  const p = path.replace(/\/+$/, '').toLocaleLowerCase('tr');
  return REGIONS.find((r) => r.path === p);
}

export function regionFaq(r: Region): RegionFaq[] {
  return [...r.faq, ...COMMON_FAQ];
}
