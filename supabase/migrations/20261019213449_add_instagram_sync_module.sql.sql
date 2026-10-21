/*
# Instagram Otomatik Senkronizasyon Modülü

1. Yeni Tablolar
- `ig_sync_log`: Senkronizasyon çalışma geçmişi. Her çalışmada kaç gönderi
  tarandığını, kaç ilanın oluşturulduğunu, hataları ve zaman damgasını kaydeder.
  - id (uuid, PK)
  - started_at (timestamptz)
  - finished_at (timestamptz, null olabilir)
  - status ('running' | 'success' | 'error')
  - scanned (integer) — taranan gönderi sayısı
  - imported (integer) — oluşturulan ilan sayısı
  - published (integer) — yayına alınan ilan sayısı
  - new_post_urls (text[]) — bu çalışmada yeni bulunan gönderi bağlantıları
  - errors (text[]) — hata mesajları
  - summary (text) — insan tarafından okunabilir özet

2. Değiştirilen Tablolar
- `site_settings`: 4 yeni sütun ekler (idempotent DO block):
  - `ig_sync_profile_url` (text, null): Hedef Instagram profil bağlantısı
    (örn. https://www.instagram.com/yavuzyigittgayrimenkul/).
  - `ig_sync_autopublish` (boolean, default false): Yeni çekilen ilanlar
    otomatik olarak yayına alınsın mı, yoksa taslak mı kalsın?
  - `ig_sync_interval_min` (integer, default 60): Senkronizasyon aralığı (dakika).
    Arka plan tetikleyicisi bu süreye göre otomatik çalışır.
  - `ig_sync_last_run` (timestamptz, null): En son başarılı senkronizasyon zamanı.

3. Güvenlik
- `ig_sync_log` için RLS etkin. Yalnızca authenticated kullanıcılar
  okuyup yazabilir (admin paneli). anon erişimi yoktur.
- `site_settings` mevcut politikalarını korur.

4. Önemli Notlar
- Bu modül Instagram profilini sunucuda scrape eder: profil HTML'ini çekip
  gönderi/Reels bağlantılarını çıkarır, her yeni bağlantıyı ayrıştırıp ilana
  dönüştürür. Meta Graph API/onay gerektirmez.
- Tekrarlanan çalışmalarda aynı gönderi iki kez ilan olmasın diye
  `listings.import_raw_post_id` sütunu üzerinden tekrar kontrolü yapılır.
- Hata toleranslı: tek gönderi başarısız olursa diğerleri taranmaya devam eder.
*/

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'site_settings' AND column_name = 'ig_sync_profile_url'
  ) THEN
    ALTER TABLE site_settings ADD COLUMN ig_sync_profile_url text;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'site_settings' AND column_name = 'ig_sync_autopublish'
  ) THEN
    ALTER TABLE site_settings ADD COLUMN ig_sync_autopublish boolean NOT NULL DEFAULT false;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'site_settings' AND column_name = 'ig_sync_interval_min'
  ) THEN
    ALTER TABLE site_settings ADD COLUMN ig_sync_interval_min integer NOT NULL DEFAULT 60;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'site_settings' AND column_name = 'ig_sync_last_run'
  ) THEN
    ALTER TABLE site_settings ADD COLUMN ig_sync_last_run timestamptz;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS ig_sync_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running','success','error')),
  scanned integer NOT NULL DEFAULT 0,
  imported integer NOT NULL DEFAULT 0,
  published integer NOT NULL DEFAULT 0,
  new_post_urls text[] NOT NULL DEFAULT '{}',
  errors text[] NOT NULL DEFAULT '{}',
  summary text
);

ALTER TABLE ig_sync_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_ig_sync_log_authenticated" ON ig_sync_log;
CREATE POLICY "select_ig_sync_log_authenticated"
ON ig_sync_log FOR SELECT
TO authenticated USING (true);

DROP POLICY IF EXISTS "insert_ig_sync_log_authenticated" ON ig_sync_log;
CREATE POLICY "insert_ig_sync_log_authenticated"
ON ig_sync_log FOR INSERT
TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "update_ig_sync_log_authenticated" ON ig_sync_log;
CREATE POLICY "update_ig_sync_log_authenticated"
ON ig_sync_log FOR UPDATE
TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "delete_ig_sync_log_authenticated" ON ig_sync_log;
CREATE POLICY "delete_ig_sync_log_authenticated"
ON ig_sync_log FOR DELETE
TO authenticated USING (true);

CREATE INDEX IF NOT EXISTS ig_sync_log_started_at_idx ON ig_sync_log (started_at DESC);
