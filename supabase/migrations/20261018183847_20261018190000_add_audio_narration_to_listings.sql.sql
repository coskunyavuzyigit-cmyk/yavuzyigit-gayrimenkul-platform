/*
# Add audio narration columns to listings

1. Modified Tables
- `listings`
  - `audio_narration_url` (text, nullable) — URL to an externally-hosted MP3/OGG narration track for the 3D fly-to presentation. When empty, the system uses Web Speech API TTS with `tts_narration_text` instead.
  - `tts_narration_text` (text, nullable) — The narration script spoken by the browser's Web Speech API (SpeechSynthesis) when no pre-recorded audio URL is provided. Admin can auto-generate a preview from listing highlights.

2. Security
- No new tables. No RLS policy changes. Existing listing policies already cover SELECT for anon/authenticated and writes for authenticated. The new columns inherit those policies automatically.

3. Notes
- Both columns are nullable so existing listings work without modification.
- The frontend reads `audio_narration_url` first; if empty, it falls back to `tts_narration_text` via the Web Speech API.
- No data is lost — this is an additive ALTER TABLE only.
*/

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'listings' AND column_name = 'audio_narration_url') THEN
    ALTER TABLE listings ADD COLUMN audio_narration_url text;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'listings' AND column_name = 'tts_narration_text') THEN
    ALTER TABLE listings ADD COLUMN tts_narration_text text;
  END IF;
END $$;
