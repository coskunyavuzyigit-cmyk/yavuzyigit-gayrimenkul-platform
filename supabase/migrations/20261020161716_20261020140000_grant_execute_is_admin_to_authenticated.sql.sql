/*
# Restore EXECUTE on is_admin() for authenticated role

## Root cause
The migration that revoked EXECUTE on is_admin() from authenticated broke every RLS
policy on listings, site_settings, and ig_sync_log. Those policies call is_admin()
to decide whether the authenticated user is an admin. With no EXECUTE grant, every
SELECT/INSERT/UPDATE/DELETE on those tables fails with a permission error — which is
why the admin panel shows "İlanlar yüklenemedi. Yönetici yetkinizi kontrol edin."

## Fix
Grant EXECUTE on is_admin() to authenticated only. anon stays revoked. is_admin()
is SECURITY DEFINER, so it runs with definer privileges and safely reads the JWT's
app_metadata.role. Direct RPC calls from authenticated clients are harmless — the
function only returns a boolean and the JWT is supplied automatically.
*/

GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
