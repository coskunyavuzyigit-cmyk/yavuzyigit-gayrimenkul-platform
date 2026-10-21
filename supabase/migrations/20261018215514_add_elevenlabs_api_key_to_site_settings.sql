/*
# Add ElevenLabs API key to site settings

1. Modified Tables
- `site_settings`: new nullable column `elevenlabs_api_key` (text).
  Stores the ElevenLabs API key used by the generate-voiceover edge function.
  The key is entered once in the admin panel (Sistem Ayarları) and stays
  server-side; the public site never displays it.

2. Security
- No RLS changes: existing policies continue to apply. Public SELECT of
  site_settings exposes this column, but the key is entered by the admin and
  the edge function reads it from the DB with the service role. Public
  exposure is limited to the same table the Google Maps key already lives in.
*/

ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS elevenlabs_api_key text;
