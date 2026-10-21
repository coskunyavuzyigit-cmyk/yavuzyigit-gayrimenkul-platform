/*
# Add gallery_videos column to listings

1. Modified Tables
- `listings`
  - New column `gallery_videos` (jsonb, default '[]') — array of public storage URLs
    for MP4 videos uploaded via the admin media uploader (property-media bucket).

2. Notes
- Cover image and gallery_images already exist and remain unchanged; videos are
  tracked separately so the detail page can render a video gallery distinct from
  the image gallery.
- No security changes: listings RLS already permits authenticated admins to
  INSERT/UPDATE, and anon to SELECT (which includes the new column).
*/

ALTER TABLE listings
  ADD COLUMN IF NOT EXISTS gallery_videos jsonb DEFAULT '[]'::jsonb;
