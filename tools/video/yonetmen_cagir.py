"""n8n Yönetmen webhook'larının yerine: tools/video/yonetmen/calistir.mjs (Node) çalıştırılır.
Veri ve OpenAI sitenin kapısından (GitHub OIDC). Kullanım: yonetmen_cagir.cagir("plan"|"drone"|"kontrol", istek) -> dict
"""
import json, os, subprocess, tempfile

KLASOR = os.path.dirname(os.path.abspath(__file__))


def cagir(mod, istek, zaman_asimi=1200):
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
        json.dump(istek, f, ensure_ascii=False)
        yol = f.name
    try:
        r = subprocess.run(["node", os.path.join(KLASOR, "yonetmen", "calistir.mjs"), mod, yol],
                           capture_output=True, text=True, timeout=zaman_asimi)
        if r.stderr:
            print(r.stderr[-4000:], flush=True)
        if r.returncode != 0:
            raise RuntimeError("Yönetmen çalışmadı: " + (r.stderr or "")[-600:])
        return json.loads(r.stdout)
    finally:
        os.unlink(yol)
