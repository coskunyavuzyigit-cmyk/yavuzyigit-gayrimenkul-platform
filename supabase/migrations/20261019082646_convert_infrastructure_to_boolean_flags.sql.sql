-- Convert existing infrastructure jsonb (free-text values) to boolean flags
-- matching the new fixed set of admin checkbox options.
-- Non-empty / "var" style values become true; "yok" / empty become omitted.

UPDATE listings
SET infrastructure = (
  SELECT jsonb_object_agg(key, value)
  FROM (
    SELECT
      key,
      CASE
        WHEN lower(coalesce(value #>> '{}', '')) IN ('yok', 'yoktur', 'hayır', 'hayir', '', 'false', '0') THEN 'false'::jsonb
        ELSE 'true'::jsonb
      END AS value
    FROM jsonb_each(coalesce(listings.infrastructure, '{}'::jsonb))
  ) s
)
WHERE infrastructure IS NOT NULL
  AND jsonb_typeof(infrastructure) = 'object';
