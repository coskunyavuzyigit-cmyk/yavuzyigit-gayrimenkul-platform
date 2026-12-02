"""Ortak ses işleme (bütün video şablonları): Manus kaydı temizliği + Instagram/TikTok ses seviyesi.

TEMIZ  her seslendirme parçasına: 80 Hz altı uğultu kesilir, hafif gürültü azaltma, "s/ş" sertliği yumuşatılır,
       hafif sıkıştırma (cümleler arası ses farkı azalır).
SON    karışımın sonuna: -14 LUFS (Instagram/TikTok/YouTube'un beklediği seviye), tepe -1.5 dB.
Kapatmak için: SES_TEMIZ=0.
"""
import os

ACIK = os.environ.get("SES_TEMIZ", "1") != "0"
TEMIZ = "highpass=f=80,afftdn=nf=-28,deesser=i=0.35,acompressor=threshold=-20dB:ratio=2.5:attack=5:release=120:makeup=1.5"
SON = "loudnorm=I=-14:TP=-1.5:LRA=11"


def temiz(onek=""):
    """filtre zincirine eklenecek parça: ",highpass=…" (kapalıysa boş)."""
    return ("," + TEMIZ) if ACIK else ""


def son():
    return ("," + SON) if ACIK else ""
