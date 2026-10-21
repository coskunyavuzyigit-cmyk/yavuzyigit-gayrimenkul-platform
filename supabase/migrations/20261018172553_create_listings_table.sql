/*
# Create listings table for Yavuzyiğit Gayrimenkul land platform

1. New Tables
- `listings` — land/plot listings for the luxury real-estate platform.
  - `id` (uuid, primary key, default gen_random_uuid())
  - `title` (text) — short listing headline
  - `district` (text) — Sakarya district (Karasu, Kocaali, Serdivan, etc.)
  - `neighborhood` (text) — mahalle
  - `price` (numeric) — asking price in TRY
  - `area_m2` (numeric) — plot area in square meters
  - `ada` (text) — parcel block number (tapu)
  - `parsel` (text) — parcel number (tapu)
  - `zoning_status` (text) — imar durumu
  - `kaks_emsal` (numeric) — floor area ratio / emsal
  - `taks` (numeric) — building coverage ratio
  - `gabari` (text) — height limit (e.g. "6.50m / 2 kat")
  - `latitude` (float8) — GPS latitude
  - `longitude` (float8) — GPS longitude
  - `cover_image` (text) — cover image URL
  - `gallery_images` (jsonb) — array of image URLs
  - `is_featured` (boolean, default true) — shown on homepage featured grid
  - `description` (text) — long-form description
  - `estimated_roi_percentage` (numeric) — estimated annual ROI %
  - `infrastructure` (jsonb) — road/electricity/water/gas/fiber status flags
  - `created_at` (timestamptz, default now())

2. Security
- Enable RLS on `listings`.
- Single-tenant / public catalog app (no sign-in for visitors): anon + authenticated
  can read all listings. Writes are restricted to authenticated users (the admin
  dashboard uses Supabase Auth). Because the admin signs in, INSERT/UPDATE/DELETE
  policies scope to `authenticated`.
- The public site reads as `anon`, so SELECT MUST include `anon` or the homepage
  would appear empty.

3. Seed Data
- 4 realistic Sakarya land listings with real GPS coordinates:
  Karasu (İncilli mahalle), Kocaali (Haci şahin), Serdivan (Arabacıalanı),
  Karasu (Yeni mahalle).
*/

CREATE TABLE IF NOT EXISTS listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  district text NOT NULL,
  neighborhood text NOT NULL,
  price numeric NOT NULL DEFAULT 0,
  area_m2 numeric NOT NULL DEFAULT 0,
  ada text,
  parsel text,
  zoning_status text,
  kaks_emsal numeric,
  taks numeric,
  gabari text,
  latitude float8 NOT NULL,
  longitude float8 NOT NULL,
  cover_image text,
  gallery_images jsonb DEFAULT '[]'::jsonb,
  is_featured boolean NOT NULL DEFAULT true,
  description text,
  estimated_roi_percentage numeric DEFAULT 0,
  infrastructure jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE listings ENABLE ROW LEVEL SECURITY;

-- SELECT: public read (anon + authenticated) — this is a public catalog
DROP POLICY IF EXISTS "public_select_listings" ON listings;
CREATE POLICY "public_select_listings"
  ON listings FOR SELECT
  TO anon, authenticated
  USING (true);

-- INSERT/UPDATE/DELETE: only authenticated admin users
DROP POLICY IF EXISTS "auth_insert_listings" ON listings;
CREATE POLICY "auth_insert_listings"
  ON listings FOR INSERT
  TO authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "auth_update_listings" ON listings;
CREATE POLICY "auth_update_listings"
  ON listings FOR UPDATE
  TO authenticated
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "auth_delete_listings" ON listings;
CREATE POLICY "auth_delete_listings"
  ON listings FOR DELETE
  TO authenticated
  USING (true);

CREATE INDEX IF NOT EXISTS listings_district_idx ON listings(district);
CREATE INDEX IF NOT EXISTS listings_is_featured_idx ON listings(is_featured);

-- Seed data (idempotent: only insert if table is empty)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM listings LIMIT 1) THEN
    INSERT INTO listings (
      title, district, neighborhood, price, area_m2, ada, parsel,
      zoning_status, kaks_emsal, taks, gabari, latitude, longitude,
      cover_image, gallery_images, is_featured, description,
      estimated_roi_percentage, infrastructure
    ) VALUES
    (
      'Karasu İncilli Denize Sıfır Yatırım Arsası',
      'Karasu', 'İncilli Mahallesi',
      18500000, 5320, '1245', '7',
      'Turizm Konaklama Alanı', 0.40, 0.20, '6.50m / 2 kat',
      41.0931, 30.6917,
      'https://images.pexels.com/photos/4488647/pexels-photo-4488647.jpeg?auto=compress&cs=tinysrgb&w=1200',
      '["https://images.pexels.com/photos/4488647/pexels-photo-4488647.jpeg?auto=compress&cs=tinysrgb&w=1600","https://images.pexels.com/photos/209251/pexels-photo-209251.jpeg?auto=compress&cs=tinysrgb&w=1600","https://images.pexels.com/photos/259751/pexels-photo-259751.jpeg?auto=compress&cs=tinysrgb&w=1600"]'::jsonb,
      true,
      'Karasu İncilli mahallesinde denize yürüyüş mesafesinde, turizm konaklama imarlı nadir yatırım arsası. Kuzey Marmara Otoyolu bağlantısına 12 km, Karasu merkez plaja 800m mesafede. Altyapısı tamamen hazırdır.',
      24.5,
      '{"road":"Asfalt","electricity":"Mevcut","water":"Mevcut","gas":"Mevcut","fiber":"Mevcut"}'::jsonb
    ),
    (
      'Kocaali Hacışahin Konut İmarlıparsel',
      'Kocaali', 'Hacışahin Mahallesi',
      6750000, 2780, '882', '19',
      'Konut Alanı (O.P.23)', 0.60, 0.30, '6.50m / 2 kat',
      41.0833, 30.3033,
      'https://images.pexels.com/photos/280222/pexels-photo-280222.jpeg?auto=compress&cs=tinysrgb&w=1200',
      '["https://images.pexels.com/photos/280222/pexels-photo-280222.jpeg?auto=compress&cs=tinysrgb&w=1600","https://images.pexels.com/photos/1029599/pexels-photo-1029599.jpeg?auto=compress&cs=tinysrgb&w=1600"]'::jsonb,
      true,
      'Kocaali Hacışahin mahallesinde konut imarlı, müstakil parsel. Sahil bandına 1.5 km, Karasu-Kocaali sahil yoluna 200m. Yatırım ve konut geliştirme için uygun.',
      18.2,
      '{"road":"Stabil","electricity":"Mevcut","water":"Mevcut","gas":"Yok","fiber":"Mevcut"}'::jsonb
    ),
    (
      'Serdivan Arabacıalanı Ticari Arsa',
      'Serdivan', 'Arabacıalanı Mahallesi',
      42000000, 1820, '2104', '3',
      'Ticari Alan (Merkez İş Alanı)', 1.50, 0.40, '15.00m / 4 kat',
      40.7372, 30.3253,
      'https://images.pexels.com/photos/323780/pexels-photo-323780.jpeg?auto=compress&cs=tinysrgb&w=1200',
      '["https://images.pexels.com/photos/323780/pexels-photo-323780.jpeg?auto=compress&cs=tinysrgb&w=1600","https://images.pexels.com/photos/3225531/pexels-photo-3225531.jpeg?auto=compress&cs=tinysrgb&w=1600"]'::jsonb,
      true,
      'Serdivan Arabacıalanı merkez iş alanında, SGK Kavşağına 600m, Serdivan AVM''ye 900m mesafede ticari imarlı müstakil arsa. Yüksek KAKS ile verimli geliştirme imkanı.',
      15.7,
      '{"road":"Asfalt","electricity":"Mevcut","water":"Mevcut","gas":"Mevcut","fiber":"Mevcut"}'::jsonb
    ),
    (
      'Karasu Yenimahalle Yatırım Arsası',
      'Karasu', 'Yenimahalle',
      9800000, 4150, '671', '12',
      'Konut Alanı', 0.50, 0.25, '6.50m / 2 kat',
      41.0717, 30.6933,
      'https://images.pexels.com/photos/2102416/pexels-photo-2102416.jpeg?auto=compress&cs=tinysrgb&w=1200',
      '["https://images.pexels.com/photos/2102416/pexels-photo-2102416.jpeg?auto=compress&cs=tinysrgb&w=1600","https://images.pexels.com/photos/106399/pexels-photo-106399.jpeg?auto=compress&cs=tinysrgb&w=1600"]'::jsonb,
      true,
      'Karasu Yenimahalle''de denize 1.2 km, Karasu devlet yoluna 150m cepheli konut imarlı arsa. Bölgede hızlı değer artışı bekleniyor.',
      21.0,
      '{"road":"Asfalt","electricity":"Mevcut","water":"Mevcut","gas":"Mevcut","fiber":"Mevcut"}'::jsonb
    );
  END IF;
END $$;
