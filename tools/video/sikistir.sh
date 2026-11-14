#!/usr/bin/env bash
# Videoyu yerinde küçültür (depo + izleyici veri trafiği yarıya iner, görüntü telefonda aynı kalır).
# Güvenli: sıkıştırma hata verirse, süre/ses tutmazsa ya da en az %15 küçülmezse ORİJİNAL olduğu gibi kalır.
# Kullanım: bash tools/video/sikistir.sh video.mp4
set -u
F="${1:-}"
[ -n "$F" ] && [ -s "$F" ] || { echo "sıkıştırma: dosya yok, atlandı"; exit 0; }
command -v ffmpeg >/dev/null && command -v ffprobe >/dev/null || { echo "sıkıştırma: ffmpeg yok, atlandı"; exit 0; }
T="${F%.*}.sikistirilmis.mp4"
if ! ffmpeg -v error -y -i "$F" -map 0:v:0 -map 0:a? -c:v libx264 -preset medium -crf 24 \
     -maxrate 4M -bufsize 8M -pix_fmt yuv420p -c:a copy -movflags +faststart "$T"; then
  rm -f "$T"; echo "sıkıştırma başarısız, orijinal kullanılıyor"; exit 0
fi
sure() { ffprobe -v error -show_entries format=duration -of csv=p=0 "$1" 2>/dev/null || echo 0; }
ses() { ffprobe -v error -select_streams a -show_entries stream=index -of csv=p=0 "$1" 2>/dev/null | wc -l; }
B0=$(stat -c %s "$F"); B1=$(stat -c %s "$T")
if python3 -c "import sys; b0,b1,d0,d1,a0,a1=map(float,sys.argv[1:]); sys.exit(0 if (b1<0.85*b0 and abs(d0-d1)<0.3 and a0==a1) else 1)" \
     "$B0" "$B1" "$(sure "$F")" "$(sure "$T")" "$(ses "$F")" "$(ses "$T")"; then
  mv -f "$T" "$F"; echo "sıkıştırıldı: $((B0/1000000)) MB -> $((B1/1000000)) MB"
else
  rm -f "$T"; echo "sıkıştırma kazanç sağlamadı ya da kontrol tutmadı ($((B0/1000000)) MB -> $((B1/1000000)) MB), orijinal kullanılıyor"
fi
exit 0
