#!/usr/bin/env python3
"""Manus'tan gelen TEK ses dosyasını cümlelere böler ve ses arşivine (ses_arsiv/) ekler.

Manus'a cümleler sırayla, aralarında ~2 sn sessizlikle okutulur (tek MP3). Bu araç en uzun N-1 sessizlikten
keser, her parçayı ilgili cümlenin anahtarıyla ses_arsiv/<anahtar>.mp3 olarak kaydeder (ses_manus.anahtar).
Parça sayısı tutmazsa hiçbir şey yazmaz.

Kullanım: python ses_bol.py eksik_sesler.json manus.mp3 [--esik -35] [--min 0.6]
"""
import argparse, json, os, re, subprocess, sys

V = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, V)
from ses_manus import anahtar, ARSIV  # noqa: E402


def sessizlikler(yol, esik, minimum):
    r = subprocess.run(["ffmpeg", "-i", yol, "-af", f"silencedetect=noise={esik}dB:d={minimum}", "-f", "null", "-"],
                       capture_output=True, text=True).stderr
    bas = [float(x) for x in re.findall(r"silence_start: ([\d.]+)", r)]
    son = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", r)]
    return list(zip(bas, son))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("liste"); ap.add_argument("ses")
    ap.add_argument("--esik", type=float, default=-35); ap.add_argument("--min", type=float, default=0.6)
    a = ap.parse_args()
    cumleler = json.load(open(a.liste))
    toplam = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", a.ses]).decode())
    ic = [(s, e) for s, e in sessizlikler(a.ses, a.esik, a.min) if s > 0.3 and e < toplam - 0.3]
    n = len(cumleler)
    if len(ic) < n - 1:
        raise SystemExit(f"{n} cümle için {n - 1} ara gerekli, {len(ic)} sessizlik bulundu (--min küçültmeyi deneyin)")
    araliklar = sorted(sorted(ic, key=lambda x: x[1] - x[0], reverse=True)[:n - 1])
    kes = [0.0] + [(s + e) / 2 for s, e in araliklar] + [toplam]
    os.makedirs(ARSIV, exist_ok=True)
    for i, c in enumerate(cumleler):
        hedef = os.path.join(ARSIV, anahtar(c) + ".mp3")
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", a.ses, "-ss", f"{kes[i]:.3f}", "-to", f"{kes[i + 1]:.3f}",
                        "-af", "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse",
                        "-c:a", "libmp3lame", "-q:a", "2", hedef], check=True)
        print(f"{i + 1:2d}. {kes[i + 1] - kes[i]:5.1f} sn  {c[:70]}")
    print(f"{n} cümle ses arşivine eklendi.")


if __name__ == "__main__":
    main()
