/*
  Security hardening: Instagram sync configuration is operational/admin-only.
  Public visitors need branding/contact/social settings, not sync profile,
  autopublish, interval, or execution timestamps.
*/

REVOKE SELECT (
  ig_sync_profile_url,
  ig_sync_autopublish,
  ig_sync_interval_min,
  ig_sync_last_run
) ON public.site_settings FROM anon;
