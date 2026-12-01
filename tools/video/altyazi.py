#!/usr/bin/env python3
"""Kelime kelime altyazı (o an söylenen kelime sarı, diğerleri beyaz) — sablon_v6 ile aynı görünüm, öteki şablonlar için.

  kelime_zamanlari(mp3, söz) -> [(kelime, sn)]   Whisper (faster-whisper) varsa gerçek okuma zamanı, yoksa harf sayısına göre
  gruplar([(mp3, başlangıç, süre, söz)])         en çok 4 kelimelik ekranlar: [(baş, bit, [(kelime, mutlak sn)])]
  ass_yaz(gruplar, yol, W, H, y_oran)            ffmpeg "ass" filtresi için altyazı dosyası (yatay_video)
Kapatmak için: ALTYAZI=0.
"""
import os, subprocess

V = os.path.dirname(os.path.abspath(__file__))
FONTS = os.path.join(V, "fonts")
ACIK = os.environ.get("ALTYAZI", "1") != "0"


def _sure(dosya):
    try:
        return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", dosya],
                                    capture_output=True, text=True, timeout=60).stdout.strip() or 0)
    except Exception:
        return 0.0


def kelime_zamanlari(dosya, soz):
    ks = (soz or "").split()
    if not ks: return []
    try:
        import ses_kontrol
        z = ses_kontrol.sahne_denetle(dosya, soz)["kelimeler"]
        if len(z) == len(ks): return [(k["w"], float(k["b"])) for k in z]
    except Exception as e:
        print("altyazı: Whisper yok, kelime zamanı harf sayısından:", str(e)[:80], flush=True)
    sure = max(0.5, _sure(dosya) - 0.15); top = sum(len(k) + 1 for k in ks); t, out = 0.05, []
    for k in ks: out.append((k, t)); t += sure * (len(k) + 1) / top
    return out


def gruplar(sesler, en_cok=4):
    if not ACIK: return []
    out = []
    for dosya, bas, sure, soz in sesler:
        kz = [(k, bas + t) for k, t in kelime_zamanlari(dosya, soz)]
        for i in range(0, len(kz), en_cok):
            g = kz[i:i + en_cok]
            bit = kz[i + en_cok][1] if i + en_cok < len(kz) else bas + sure + 0.15
            out.append((g[0][1], bit, g))
    return out


def _ts(t):
    t = max(0.0, t); h = int(t // 3600); m = int(t % 3600 // 60); s = t % 60
    return f"{h}:{m:02d}:{s:05.2f}"


def ass_yaz(grp, yol, W, H, y_oran=0.80, boy=None):
    """Her kelime anı ayrı bir satır olayı: grup ekranda, o anki kelime sarı (&H00D6FF& = RGB 255,214,0)."""
    boy = boy or int(H * 0.058)
    with open(yol, "w", encoding="utf-8") as f:
        f.write(f"[Script Info]\nScriptType: v4.00+\nPlayResX: {W}\nPlayResY: {H}\nWrapStyle: 2\n\n"
                "[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, "
                "Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n"
                f"Style: K,Montserrat Black,{boy},&HFF000000,&HFF000000,&H6A000000,&H6A000000,0,0,0,0,100,100,0,0,3,{int(boy * 0.28)},0,2,70,70,"
                f"{int(H * (1 - y_oran))},1\n"
                f"Style: A,Montserrat Black,{boy},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,2,70,70,"
                f"{int(H * (1 - y_oran))},1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n")
        for bas, bit, g in grp:
            # katman 0: yarı saydam kutu (yazı görünmez); katman 1: kelimeler (kutu tek parça kalsın)
            f.write(f"Dialogue: 0,{_ts(bas)},{_ts(bit)},K,,0,0,0,,{' '.join(k for k, _ in g)}\n")
            for i, (_, tb) in enumerate(g):
                te = g[i + 1][1] if i + 1 < len(g) else bit
                metin = " ".join(("{\\c&H00D6FF&}" + k + "{\\c&HFFFFFF&}") if j == i else k for j, (k, _) in enumerate(g))
                f.write(f"Dialogue: 1,{_ts(tb)},{_ts(te)},A,,0,0,0,,{metin}\n")
    return yol


def ass_filtre(yol):
    return f"ass=filename={yol}:fontsdir={FONTS}"
