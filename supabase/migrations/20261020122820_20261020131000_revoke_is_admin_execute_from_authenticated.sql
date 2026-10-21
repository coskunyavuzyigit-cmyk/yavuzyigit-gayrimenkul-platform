/*
# Revoke EXECUTE on is_admin() from authenticated

## Summary
The security advisor flagged that `is_admin()` is a SECURITY DEFINER function callable by
authenticated users via /rest/v1/rpc/is_admin. RLS policies reference it internally — they
do not need a direct EXECUTE grant on the function. Revoking EXECUTE from both anon and
authenticated prevents direct client invocation while keeping policy usage working.

## Security
- is_admin() is still used by RLS policies (policies run with definer privileges).
- No client code calls is_admin() directly via RPC.
*/

REVOKE EXECUTE ON FUNCTION public.is_admin() FROM authenticated;
