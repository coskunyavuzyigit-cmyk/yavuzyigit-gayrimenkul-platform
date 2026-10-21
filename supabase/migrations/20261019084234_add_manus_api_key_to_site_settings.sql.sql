-- Add Manus AI API key to site_settings.
-- Stores the Manus API key used by the manus-ai edge function for
-- script generation (voiceover) and listing description enrichment.

ALTER TABLE site_settings
  ADD COLUMN IF NOT EXISTS manus_api_key text;