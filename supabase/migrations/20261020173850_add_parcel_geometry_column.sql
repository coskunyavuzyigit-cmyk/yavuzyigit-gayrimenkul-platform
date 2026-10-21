/*
# Add parcel_geometry column to listings

## Purpose
Stores an optional verified parcel boundary as GeoJSON (Polygon or MultiPolygon
in WGS84/EPSG:4326). When present, the 3D cinematic flight renders the real
parcel outline on the terrain. When absent, the viewer falls back to an
approximate footprint that is clearly labeled as unverified.

## Changes
1. New column on `listings`:
   - `parcel_geometry` (jsonb, nullable) — GeoJSON Geometry object
     (Polygon or MultiPolygon), coordinates in [lon, lat] order, WGS84.
   - `parcel_geometry_source` (text, nullable) — provenance label, e.g.
     'kml', 'geojson', 'takbis'. NULL means no verified geometry.
   - `parcel_geometry_verified` (boolean, not null, default false) —
     whether the geometry was confirmed against an official source.

2. No RLS policy changes. Existing policies already cover SELECT for
   anon (published + verified listings) and full CRUD for authenticated
   admins. The new columns inherit those policies automatically.

3. No data is lost — the column is nullable and defaults to NULL/empty.
*/

ALTER TABLE listings
  ADD COLUMN IF NOT EXISTS parcel_geometry jsonb,
  ADD COLUMN IF NOT EXISTS parcel_geometry_source text,
  ADD COLUMN IF NOT EXISTS parcel_geometry_verified boolean NOT NULL DEFAULT false;
