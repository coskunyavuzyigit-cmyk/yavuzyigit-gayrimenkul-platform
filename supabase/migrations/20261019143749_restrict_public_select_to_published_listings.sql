-- Tighten the public SELECT policy on listings so anon website visitors can
-- only see published listings. Drafts (imported from Instagram archive, pending
-- review) remain fully accessible to authenticated admins. Authenticated users
-- keep full access via the existing auth_* policies.

DROP POLICY IF EXISTS "public_select_listings" ON listings;
CREATE POLICY "public_select_listings"
ON listings FOR SELECT
TO anon
USING (status = 'published');

-- Authenticated admins can read all listings (incl. drafts).
DROP POLICY IF EXISTS "auth_select_listings" ON listings;
CREATE POLICY "auth_select_listings"
ON listings FOR SELECT
TO authenticated
USING (true);
