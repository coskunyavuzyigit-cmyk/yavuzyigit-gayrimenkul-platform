/*
# Add health_score column and site_settings table

1. Modified Tables
- `listings`: add `health_score` (numeric, nullable) — a 0–100 quality/completeness
  score computed by the admin dashboard (missing GPS, missing images, missing
  TAKS/KAKS, etc.). The score is computed client-side by the admin panel and
  written back to this column. Stored as numeric for future flexibility.

2. New Tables
- `site_settings` — single-row configuration store for company-wide settings:
  - `id` (int, primary key, default 1 — only one row ever exists)
  - `company_name` (text) — display name for header/footer
  - `phone_display` (text) — human-readable phone number for UI
  - `phone_tel` (text) — tel: URI form
  - `whatsapp_phone` (text) — wa.me phone in international form (no +)
  - `whatsapp_default_message` (text) — base message template
  - `google_maps_api_key` (text, nullable) — Google Maps Tiles API key for 3D
  - `company_logo_url` (text, nullable) — optional brand logo URL
  - `instagram_url`, `facebook_url`, `youtube_url`, `linkedin_url` (text, nullable)
  - `updated_at` (timestamptz, default now())

3. Security
- `site_settings`:
  - SELECT: public (anon + authenticated) — the public site needs to read
    company phone/WhatsApp/logo and the frontend uses the Google Maps API key
    to load 3D tiles.
  - INSERT/UPDATE/DELETE: authenticated only (admin dashboard).
  - Note: google_maps_api_key is exposed to the frontend by design (Google Maps
    Tiles API keys are browser keys restricted by HTTP referrer). It is NOT a
    server secret.
- `listings` health_score column: covered by the existing listings policies
  (anon read, authenticated write).

4. Important Notes
- A single settings row with id=1 is seeded with sensible defaults so the
  public site works out of the box.
- Existing listings' health_score is left NULL; the admin dashboard computes it.
*/

ALTER TABLE listings
  ADD COLUMN IF NOT EXISTS health_score numeric;

-- ---- site_settings ----
CREATE TABLE IF NOT EXISTS site_settings (
  id int PRIMARY KEY DEFAULT 1,
  company_name text NOT NULL DEFAULT 'Yavuzyiğit Gayrimenkul',
  phone_display text NOT NULL DEFAULT '+90 555 555 55 55',
  phone_tel text NOT NULL DEFAULT '+905555555555',
  whatsapp_phone text NOT NULL DEFAULT '905555555555',
  whatsapp_default_message text NOT NULL DEFAULT 'Merhaba, ilanınız hakkında detaylı bilgi almak istiyorum.',
  google_maps_api_key text,
  company_logo_url text,
  instagram_url text,
  facebook_url text,
  youtube_url text,
  linkedin_url text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT site_settings_single_row CHECK (id = 1)
);

ALTER TABLE site_settings ENABLE ROW LEVEL SECURITY;

-- Public read of site settings (anon + authenticated)
DROP POLICY IF EXISTS "public_select_site_settings" ON site_settings;
CREATE POLICY "public_select_site_settings"
  ON site_settings FOR SELECT
  TO anon, authenticated
  USING (true);

-- Only authenticated admins can modify settings
DROP POLICY IF EXISTS "auth_insert_site_settings" ON site_settings;
CREATE POLICY "auth_insert_site_settings"
  ON site_settings FOR INSERT
  TO authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "auth_update_site_settings" ON site_settings;
CREATE POLICY "auth_update_site_settings"
  ON site_settings FOR UPDATE
  TO authenticated
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "auth_delete_site_settings" ON site_settings;
CREATE POLICY "auth_delete_site_settings"
  ON site_settings FOR DELETE
  TO authenticated
  USING (true);

-- Seed a single default row if none exists
INSERT INTO site_settings (id, company_name)
SELECT 1, 'Yavuzyiğit Gayrimenkul'
WHERE NOT EXISTS (SELECT 1 FROM site_settings LIMIT 1);
