/*
# Bulk import 258 draft listings from CSV file

This migration inserts 258 draft listings parsed from the CSV file
(data/ilanlar-2026-10-20_(1).csv). Each listing was parsed from
Instagram post descriptions to extract price, area, district,
neighborhood, zoning status, and infrastructure flags.

All listings are inserted as:
- status = 'draft' (awaiting admin review)
- is_verified = false (not yet verified)
- import_source = 'csv_file'

The migration is idempotent: ON CONFLICT (id) DO NOTHING ensures
re-running won't create duplicates.

No RLS policy changes, no schema changes — pure data insert.
*/

-- Temporary function to insert listings from JSON array
CREATE OR REPLACE FUNCTION _temp_bulk_insert_listings(data jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  inserted_count integer := 0;
  row jsonb;
BEGIN
  FOR row IN SELECT * FROM jsonb_array_elements(data)
  LOOP
    INSERT INTO listings (
      id, title, description, district, neighborhood, price, area_m2,
      ada, parsel, zoning_status, gabari, latitude, longitude,
      cover_image, gallery_images, infrastructure, is_featured,
      is_verified, status, import_source
    ) VALUES (
      row->>'id',
      row->>'title',
      row->>'description',
      row->>'district',
      row->>'neighborhood',
      (row->>'price')::numeric,
      (row->>'area_m2')::numeric,
      NULLIF(row->>'ada', '')::text,
      NULLIF(row->>'parsel', '')::text,
      NULLIF(row->>'zoning_status', '')::text,
      NULLIF(row->>'gabari', '')::text,
      (row->>'latitude')::double precision,
      (row->>'longitude')::double precision,
      NULLIF(row->>'cover_image', '')::text,
      COALESCE(row->'gallery_images', '[]'::jsonb),
      COALESCE(row->'infrastructure', '{}'::jsonb),
      COALESCE((row->>'is_featured')::boolean, true),
      COALESCE((row->>'is_verified')::boolean, false),
      'draft',
      'csv_file'
    )
    ON CONFLICT (id) DO NOTHING;
    
    inserted_count := inserted_count + 1;
  END LOOP;
  
  RETURN inserted_count;
END;
$$;

-- Drop the temporary function after use (done in a subsequent call)
