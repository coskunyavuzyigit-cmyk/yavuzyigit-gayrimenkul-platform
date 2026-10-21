/*
# Restrict storage upload/delete to admin users

## Summary
The storage buckets `property-media` and `property-audio` had RLS policies that
allowed ANY authenticated user to upload, update, and delete files. This meant
any signed-in user (not just admins) could modify or delete media files belonging
to other users. This migration tightens the INSERT, UPDATE, and DELETE policies
to require `is_admin()` — matching the access control already enforced on the
`listings` and `site_settings` tables.

## Changes
1. `storage.objects` — INSERT policies `auth_upload_property_media` and
   `auth_upload_property_audio`: add `is_admin()` check via WITH CHECK.
2. `storage.objects` — UPDATE policy `auth_manage_property_media`: add `is_admin()`
   check via USING and WITH CHECK.
3. `storage.objects` — DELETE policies `auth_delete_property_media` and
   `auth_delete_property_audio`: add `is_admin()` check via USING.
4. Public read (SELECT) policies remain unchanged — anon and authenticated can
   still read media files (needed for public listing pages).

## Security
- Only admin users can now upload, update, or delete files in property-media
  and property-audio buckets.
- Non-admin authenticated users can read but not write storage objects.
- Public/anon read access is preserved for listing pages to display images/videos.
*/
-- property-media: INSERT (upload) — admin only
DROP POLICY IF EXISTS "auth_upload_property_media" ON storage.objects;
CREATE POLICY "auth_upload_property_media"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (bucket_id = 'property-media' AND (SELECT public.is_admin()));

-- property-media: UPDATE — admin only
DROP POLICY IF EXISTS "auth_manage_property_media" ON storage.objects;
CREATE POLICY "auth_manage_property_media"
ON storage.objects FOR UPDATE
TO authenticated
USING (bucket_id = 'property-media' AND (SELECT public.is_admin()))
WITH CHECK (bucket_id = 'property-media' AND (SELECT public.is_admin()));

-- property-media: DELETE — admin only
DROP POLICY IF EXISTS "auth_delete_property_media" ON storage.objects;
CREATE POLICY "auth_delete_property_media"
ON storage.objects FOR DELETE
TO authenticated
USING (bucket_id = 'property-media' AND (SELECT public.is_admin()));

-- property-audio: INSERT (upload) — admin only
DROP POLICY IF EXISTS "auth_upload_property_audio" ON storage.objects;
CREATE POLICY "auth_upload_property_audio"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (bucket_id = 'property-audio' AND (SELECT public.is_admin()));

-- property-audio: DELETE — admin only
DROP POLICY IF EXISTS "auth_delete_property_audio" ON storage.objects;
CREATE POLICY "auth_delete_property_audio"
ON storage.objects FOR DELETE
TO authenticated
USING (bucket_id = 'property-audio' AND (SELECT public.is_admin()));
