/*
# Lockdown anon grants and restrict site_settings column access

## Summary
The previous migration created RLS policies but left broad table grants on the `anon` role.
This migration revokes all write privileges (INSERT, UPDATE, DELETE) from `anon` on every
table, restricts `anon` SELECT on `site_settings` to only public/safe columns (revoking
access to API keys and secrets), and revokes EXECUTE on `is_admin()` from `anon`.

## Changes
1. `listings`: REVOKE INSERT, UPDATE, DELETE FROM anon. anon keeps SELECT (gated by the
   `public_select_listings` policy: status='published' AND is_verified=true).
2. `ig_sync_log`: REVOKE all privileges FROM anon. Admin-only table — anon has no access.
3. `site_settings`: REVOKE all privileges FROM anon, then GRANT SELECT on only the public
   columns (company_name, phone_display, phone_tel, whatsapp_phone, whatsapp_default_message,
   company_logo_url, instagram_url, facebook_url, youtube_url, linkedin_url,
   ig_sync_profile_url, ig_sync_autopublish, ig_sync_interval_min, ig_sync_last_run,
   updated_at). API keys (google_maps_api_key, elevenlabs_api_key, manus_api_key,
   google_oauth_client_id, google_drive_api_key) are excluded — anon cannot read them.
4. `is_admin()`: REVOKE EXECUTE FROM anon. Only authenticated users need to call it via
   policies.

## Security
- anon can no longer write to any table.
- anon can no longer read API keys from site_settings.
- anon can no longer call is_admin() directly.
- authenticated policies still use is_admin() for admin checks.
- public_select_listings policy still lets anon read published+verified listings.
- public_select_site_settings policy (USING true) still lets anon read, but column-level
  grants limit which columns are visible.
*/

-- listings: anon keeps SELECT only (gated by public_select_listings policy)
REVOKE INSERT ON public.listings FROM anon;
REVOKE UPDATE ON public.listings FROM anon;
REVOKE DELETE ON public.listings FROM anon;

-- ig_sync_log: admin-only, anon gets nothing
REVOKE SELECT ON public.ig_sync_log FROM anon;
REVOKE INSERT ON public.ig_sync_log FROM anon;
REVOKE UPDATE ON public.ig_sync_log FROM anon;
REVOKE DELETE ON public.ig_sync_log FROM anon;

-- site_settings: restrict anon to public columns only
REVOKE SELECT ON public.site_settings FROM anon;
REVOKE INSERT ON public.site_settings FROM anon;
REVOKE UPDATE ON public.site_settings FROM anon;
REVOKE DELETE ON public.site_settings FROM anon;

GRANT SELECT (
  id,
  company_name,
  phone_display,
  phone_tel,
  whatsapp_phone,
  whatsapp_default_message,
  company_logo_url,
  instagram_url,
  facebook_url,
  youtube_url,
  linkedin_url,
  ig_sync_profile_url,
  ig_sync_autopublish,
  ig_sync_interval_min,
  ig_sync_last_run,
  updated_at
) ON public.site_settings TO anon;

-- is_admin(): only authenticated needs it for policy checks
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM anon;
