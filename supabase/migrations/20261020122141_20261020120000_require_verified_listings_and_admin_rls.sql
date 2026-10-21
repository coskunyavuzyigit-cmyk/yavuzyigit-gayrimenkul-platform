/*
# Require verified listings and restrict administrative writes

1. New columns
- `listings.is_verified` (boolean, default false): explicit operator confirmation that the listing data is suitable for public display.

2. Modified access rules
- Anonymous visitors can read only listings that are both published and verified.
- Authenticated access to listings and site settings is restricted to users whose immutable app metadata contains `role = admin`.
- The Instagram sync log is readable and writable only by admins.

3. Site settings privacy
- Anonymous visitors retain access only to public contact, branding, social, and map configuration columns.
- API credentials and synchronization configuration remain unavailable to anonymous clients.
- Admins retain access to the complete settings row.

4. Important notes
- No rows are deleted or overwritten.
- Existing published listings remain in the database but are not public until an authorized administrator explicitly verifies them.
- The frontend must set `is_verified` only from the authenticated admin workflow.
*/

ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS is_verified boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false);
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

DROP POLICY IF EXISTS "public_select_listings" ON public.listings;
CREATE POLICY "public_select_listings"
  ON public.listings FOR SELECT
  TO anon
  USING (status = 'published' AND is_verified = true);

DROP POLICY IF EXISTS "auth_select_listings" ON public.listings;
CREATE POLICY "auth_select_listings"
  ON public.listings FOR SELECT
  TO authenticated
  USING ((select public.is_admin()));

DROP POLICY IF EXISTS "auth_insert_listings" ON public.listings;
CREATE POLICY "auth_insert_listings"
  ON public.listings FOR INSERT
  TO authenticated
  WITH CHECK ((select public.is_admin()));

DROP POLICY IF EXISTS "auth_update_listings" ON public.listings;
CREATE POLICY "auth_update_listings"
  ON public.listings FOR UPDATE
  TO authenticated
  USING ((select public.is_admin()))
  WITH CHECK ((select public.is_admin()));

DROP POLICY IF EXISTS "auth_delete_listings" ON public.listings;
CREATE POLICY "auth_delete_listings"
  ON public.listings FOR DELETE
  TO authenticated
  USING ((select public.is_admin()));

DROP POLICY IF EXISTS "public_select_site_settings" ON public.site_settings;
CREATE POLICY "public_select_site_settings"
  ON public.site_settings FOR SELECT
  TO anon
  USING (true);

DROP POLICY IF EXISTS "auth_select_site_settings" ON public.site_settings;
CREATE POLICY "auth_select_site_settings"
  ON public.site_settings FOR SELECT
  TO authenticated
  USING ((select public.is_admin()));

DROP POLICY IF EXISTS "auth_insert_site_settings" ON public.site_settings;
CREATE POLICY "auth_insert_site_settings"
  ON public.site_settings FOR INSERT
  TO authenticated
  WITH CHECK ((select public.is_admin()));

DROP POLICY IF EXISTS "auth_update_site_settings" ON public.site_settings;
CREATE POLICY "auth_update_site_settings"
  ON public.site_settings FOR UPDATE
  TO authenticated
  USING ((select public.is_admin()))
  WITH CHECK ((select public.is_admin()));

DROP POLICY IF EXISTS "auth_delete_site_settings" ON public.site_settings;
CREATE POLICY "auth_delete_site_settings"
  ON public.site_settings FOR DELETE
  TO authenticated
  USING ((select public.is_admin()));

DROP POLICY IF EXISTS "select_ig_sync_log_authenticated" ON public.ig_sync_log;
CREATE POLICY "select_ig_sync_log_authenticated"
  ON public.ig_sync_log FOR SELECT
  TO authenticated
  USING ((select public.is_admin()));
DROP POLICY IF EXISTS "insert_ig_sync_log_authenticated" ON public.ig_sync_log;
CREATE POLICY "insert_ig_sync_log_authenticated"
  ON public.ig_sync_log FOR INSERT
  TO authenticated
  WITH CHECK ((select public.is_admin()));
DROP POLICY IF EXISTS "update_ig_sync_log_authenticated" ON public.ig_sync_log;
CREATE POLICY "update_ig_sync_log_authenticated"
  ON public.ig_sync_log FOR UPDATE
  TO authenticated
  USING ((select public.is_admin()))
  WITH CHECK ((select public.is_admin()));
DROP POLICY IF EXISTS "delete_ig_sync_log_authenticated" ON public.ig_sync_log;
CREATE POLICY "delete_ig_sync_log_authenticated"
  ON public.ig_sync_log FOR DELETE
  TO authenticated
  USING ((select public.is_admin()));

REVOKE SELECT ON public.site_settings FROM anon;
GRANT SELECT (
  id,
  company_name,
  phone_display,
  phone_tel,
  whatsapp_phone,
  whatsapp_default_message,
  google_maps_api_key,
  company_logo_url,
  instagram_url,
  facebook_url,
  youtube_url,
  linkedin_url,
  updated_at
) ON public.site_settings TO anon;
