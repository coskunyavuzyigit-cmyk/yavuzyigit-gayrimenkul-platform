#!/usr/bin/env python3
"""Uydu görüntüsünü FLUX.2 [klein] 4B ile gerçekçi hava fotoğrafına çevirir (CPU, deneme).

Bellek için iki aşama: önce metin kodlayıcı yüklenip komut kodlanır ve bellekten
atılır, sonra görüntü modeli yüklenip resim üretilir.

Kullanım: gercekci.py girdi.png cikis.png "komut" [adim=4] [en=480] [boy=768]
"""
import gc, sys, time
import torch
from PIL import Image
from diffusers import Flux2KleinPipeline

MODEL = "black-forest-labs/FLUX.2-klein-4B"
girdi, cikis, komut = sys.argv[1], sys.argv[2], sys.argv[3]
adim = int(sys.argv[4]) if len(sys.argv) > 4 else 4
en = int(sys.argv[5]) if len(sys.argv) > 5 else 480
boy = int(sys.argv[6]) if len(sys.argv) > 6 else 768
dt = torch.bfloat16
torch.set_num_threads(max(1, torch.get_num_threads()))
bas = time.time()

# 1) komut kodlama
p1 = Flux2KleinPipeline.from_pretrained(MODEL, transformer=None, vae=None, torch_dtype=dt)
with torch.no_grad():
    emb, _ = p1.encode_prompt(prompt=komut, device=torch.device("cpu"))
emb = emb.clone()
del p1; gc.collect()
print("komut kodlandı", round(time.time() - bas), "sn", flush=True)

# 2) görüntü üretimi
p2 = Flux2KleinPipeline.from_pretrained(MODEL, text_encoder=None, tokenizer=None, torch_dtype=dt)
im = Image.open(girdi).convert("RGB").resize((en, boy), Image.LANCZOS)
with torch.no_grad():
    out = p2(image=im, prompt_embeds=emb, height=boy, width=en, num_inference_steps=adim,
             guidance_scale=1.0, generator=torch.Generator("cpu").manual_seed(7)).images[0]
out.save(cikis)
print("bitti", round(time.time() - bas), "sn ->", cikis, flush=True)
