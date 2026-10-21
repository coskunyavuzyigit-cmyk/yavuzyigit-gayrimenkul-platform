/*
# Update default contact information in site_settings

1. Modified Tables
- `site_settings`
  - `phone_display` default → '+90 532 627 61 94' (Coşkun Yavuzyiğit direct line)
  - `phone_tel` default → '+905326276194'
  - `whatsapp_phone` default → '905326276194'

2. Data Update
- Updates the existing site_settings row (id=1) to the new contact details for Coşkun Yavuzyiğit so the live site reflects the correct information immediately.

3. Security
- No policy changes. Existing policies already allow authenticated reads/writes.
*/

ALTER TABLE site_settings ALTER COLUMN phone_display SET DEFAULT '+90 532 627 61 94';
ALTER TABLE site_settings ALTER COLUMN phone_tel SET DEFAULT '+905326276194';
ALTER TABLE site_settings ALTER COLUMN whatsapp_phone SET DEFAULT '905326276194';

UPDATE site_settings
SET
  phone_display = '+90 532 627 61 94',
  phone_tel = '+905326276194',
  whatsapp_phone = '905326276194'
WHERE id = 1;
