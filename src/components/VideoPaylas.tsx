import { useEffect, useRef, useState } from "react";
import { Copy, Download, Link2, Loader2, Share2, X } from "lucide-react";

/**
 * Video paylaşım paneli (Reels akışı). Videonun KENDİSİ telefonun paylaşım menüsüne verilir;
 * oradan WhatsApp Durum, Instagram Hikâye/Reels, Facebook Hikâye vb. seçilir.
 * İki adım: önce video indirilir (ilerleme gösterilir), sonra "Şimdi paylaş" — tarayıcılar paylaşımı
 * yalnızca doğrudan dokunuşla açtığı için indirme bitince ikinci dokunuş gerekir.
 * Uygulamaların çoğu video ile gelen yazıyı almaz; açıklama panoya kopyalanır, uygulamada yapıştırılır.
 */
export function VideoPaylas({
  videoUrl,
  dosyaAdi,
  metin,
  kisaMetin,
  baglanti,
  baslik,
  onKapat,
}: {
  videoUrl: string;
  dosyaAdi: string;
  metin: string;
  /** Bağlantı paylaşımında giden kısa yazı (başlık · fiyat); kart gerisini gösterir. */
  kisaMetin?: string;
  baglanti: string;
  baslik: string;
  onKapat: () => void;
}) {
  const [dosya, setDosya] = useState<File | null>(null);
  const [yuzde, setYuzde] = useState<number | null>(null);
  const [mesaj, setMesaj] = useState<string | null>(null);
  const iptal = useRef<AbortController | null>(null);
  useEffect(() => () => iptal.current?.abort(), []);

  const dosyaPaylasilir = (f: File) => {
    try {
      return typeof navigator !== "undefined" && !!navigator.canShare && navigator.canShare({ files: [f] });
    } catch {
      return false;
    }
  };

  async function kopyala(t: string, bildir: string) {
    try {
      await navigator.clipboard.writeText(t);
      setMesaj(bildir);
    } catch {
      setMesaj("Kopyalanamadı; açıklamayı basılı tutup kopyalayın.");
    }
  }

  async function indir(): Promise<File | null> {
    if (dosya) return dosya;
    iptal.current = new AbortController();
    setYuzde(0);
    setMesaj(null);
    try {
      const r = await fetch(videoUrl, { signal: iptal.current.signal });
      if (!r.ok || !r.body) throw new Error(String(r.status));
      const toplam = Number(r.headers.get("content-length") || 0);
      const okuyucu = r.body.getReader();
      const parcalar: Uint8Array[] = [];
      let alinan = 0;
      for (;;) {
        const { done, value } = await okuyucu.read();
        if (done) break;
        parcalar.push(value);
        alinan += value.length;
        if (toplam) setYuzde(Math.round((alinan / toplam) * 100));
      }
      const f = new File(parcalar as BlobPart[], dosyaAdi, { type: "video/mp4" });
      setDosya(f);
      setYuzde(null);
      return f;
    } catch {
      setYuzde(null);
      setMesaj("Video indirilemedi. İnternet bağlantınızı kontrol edip tekrar deneyin.");
      return null;
    }
  }

  async function videoPaylas() {
    const f = dosya ?? (await indir());
    if (!f) return;
    if (!dosya) {
      // indirme yeni bitti: paylaşım menüsü yeni bir dokunuş ister
      setMesaj("Video hazır. Şimdi \"Videoyu paylaş\" düğmesine bir kez daha dokunun.");
      return;
    }
    if (!dosyaPaylasilir(f)) {
      setMesaj("Bu tarayıcı videoyu doğrudan paylaşamıyor. \"Telefona indir\" ile kaydedip galeriden paylaşın.");
      return;
    }
    try {
      await navigator.clipboard.writeText(metin).catch(() => undefined);
      await navigator.share({ files: [f], title: baslik, text: metin });
      setMesaj("Paylaşıldı. Açıklama panoda; gerekirse uygulamada yapıştırın.");
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") setMesaj("Paylaşım açılamadı; \"Telefona indir\" ile kaydedip galeriden paylaşın.");
    }
  }

  async function telefonaIndir() {
    const f = dosya ?? (await indir());
    if (!f) return;
    const url = URL.createObjectURL(f);
    const a = document.createElement("a");
    a.href = url;
    a.download = dosyaAdi;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    setMesaj("Video telefonunuza kaydedildi (İndirilenler / Galeri).");
  }

  async function baglantiPaylas() {
    try {
      // Yalnız link gider: WhatsApp dik kapaklı büyük önizlemeyi kendisi kurar (yazı eklenirse küçülür).
      if (navigator.share) await navigator.share({ title: kisaMetin || baslik, url: baglanti });
      else await kopyala(baglanti, "Bağlantı kopyalandı.");
    } catch {
      /* vazgeçildi */
    }
  }

  const hazir = !!dosya;
  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/60" onClick={onKapat}>
      <div className="w-full rounded-t-2xl bg-neutral-900 p-4 pb-8 text-white" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <p className="text-base font-bold">Paylaş</p>
          <button type="button" onClick={onKapat} aria-label="Kapat" className="rounded-full p-2 text-white/70">
            <X className="h-5 w-5" />
          </button>
        </div>
        <button
          type="button"
          onClick={videoPaylas}
          disabled={yuzde !== null}
          className="mt-3 flex w-full items-center gap-3 rounded-xl bg-emerald-500 px-4 py-3.5 text-left font-bold disabled:opacity-80"
        >
          {yuzde !== null ? <Loader2 className="h-5 w-5 animate-spin" /> : <Share2 className="h-5 w-5" />}
          <span className="flex-1">
            {yuzde !== null ? `Video hazırlanıyor… %${yuzde}` : hazir ? "Videoyu paylaş" : "Video olarak paylaş"}
            <span className="block text-xs font-medium text-white/85">WhatsApp Durum · Instagram Hikâye/Reels · Facebook Hikâye</span>
          </span>
        </button>
        <div className="mt-2 grid grid-cols-3 gap-2 text-xs font-semibold">
          <button type="button" onClick={telefonaIndir} disabled={yuzde !== null} className="flex flex-col items-center gap-1 rounded-xl bg-white/10 py-3">
            <Download className="h-5 w-5" /> Telefona indir
          </button>
          <button type="button" onClick={() => kopyala(metin, "Açıklama ve hashtag'ler kopyalandı.")} className="flex flex-col items-center gap-1 rounded-xl bg-white/10 py-3">
            <Copy className="h-5 w-5" /> Açıklamayı kopyala
          </button>
          <button type="button" onClick={baglantiPaylas} className="flex flex-col items-center gap-1 rounded-xl bg-white/10 py-3">
            <Link2 className="h-5 w-5" /> Bağlantı paylaş
          </button>
        </div>
        {mesaj && <p className="mt-3 text-sm text-emerald-300">{mesaj}</p>}
        <p className="mt-3 text-xs text-white/55">
          WhatsApp'ta "Durumum", Instagram'da "Hikâye" ya da "Reels", Facebook'ta "Hikâye" seçin. Açıklama otomatik kopyalanır; uygulamada yazı alanına basılı tutup yapıştırın.
        </p>
      </div>
    </div>
  );
}
