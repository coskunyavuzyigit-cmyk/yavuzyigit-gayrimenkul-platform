-- Listings can be draft (imported from Instagram archive, pending review) or published.
-- import_source records where the listing came from (manual, instagram_archive, ...).
ALTER TABLE listings
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published'));
ALTER TABLE listings
  ADD COLUMN IF NOT EXISTS import_source text;
ALTER TABLE listings
  ADD COLUMN IF NOT EXISTS import_raw_post_id text;

-- Existing rows become published.
UPDATE listings SET status = 'published' WHERE status IS NULL;

-- Index for filtering drafts in the admin panel.
CREATE INDEX IF NOT EXISTS listings_status_idx ON listings(status);

-- Allow admins (authenticated) to manage drafts. The existing CRUD policies
-- are scoped to authenticated, so no new policies are needed for status fields.
COMMENT ON COLUMN listings.status IS 'draft = imported but not yet published; published = visible on the site.';
COMMENT ON COLUMN listings.import_source IS 'Origin of the listing, e.g. instagram_archive or manual.';
COMMENT ON COLUMN listings.import_raw_post_id IS 'Original social post id when imported from an archive.';

-- Add Google Drive integration settings to site_settings.
ALTER TABLE site_settings
  ADD COLUMN IF NOT EXISTS google_oauth_client_id text;
ALTER TABLE site_settings
  ADD COLUMN IF NOT EXISTS google_drive_api_key text;
