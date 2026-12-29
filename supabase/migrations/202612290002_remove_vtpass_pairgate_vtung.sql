-- VTPass, Pairgate and VTU.ng are no longer used. Move everything routed to them onto connected suppliers.
BEGIN;

UPDATE public.airtime_provider_routes
SET primary_provider = 'maskawasub',
    fallback_provider = CASE WHEN mode = 'epin' THEN NULL ELSE 'smeplug' END
WHERE primary_provider IN ('vtpass', 'pairgate', 'vtung');

UPDATE public.airtime_provider_routes
SET fallback_provider = CASE WHEN mode = 'epin' OR primary_provider = 'smeplug' THEN NULL ELSE 'smeplug' END
WHERE fallback_provider IN ('vtpass', 'pairgate', 'vtung');

ALTER TABLE public.electricity_disco_configs
  ALTER COLUMN primary_provider SET DEFAULT 'maskawasub',
  ALTER COLUMN fallback_provider SET DEFAULT 'absvendor';

-- Maskawasub does not list Aba Electric, so ABS Vendor serves it alone.
UPDATE public.electricity_disco_configs
SET primary_provider = CASE WHEN disco_code = 'aple' THEN 'absvendor' ELSE 'maskawasub' END,
    fallback_provider = CASE WHEN disco_code = 'aple' THEN NULL ELSE 'absvendor' END
WHERE primary_provider IN ('vtpass', 'pairgate', 'vtung') OR fallback_provider IN ('vtpass', 'pairgate', 'vtung');

-- No connected supplier sells TV or exam PINs yet, so these may have none.
ALTER TABLE public.cable_tv_configs
  ALTER COLUMN primary_provider DROP NOT NULL,
  ALTER COLUMN primary_provider DROP DEFAULT,
  ALTER COLUMN fallback_provider DROP DEFAULT;
ALTER TABLE public.education_configs
  ALTER COLUMN primary_provider DROP NOT NULL,
  ALTER COLUMN primary_provider DROP DEFAULT,
  ALTER COLUMN fallback_provider DROP DEFAULT;

UPDATE public.cable_tv_configs SET primary_provider = NULL, fallback_provider = NULL
WHERE primary_provider IN ('vtpass', 'pairgate', 'vtung');
UPDATE public.education_configs SET primary_provider = NULL, fallback_provider = NULL
WHERE primary_provider IN ('vtpass', 'pairgate', 'vtung');

-- A supplier with past orders stays only as a retired record, because order history is immutable.
UPDATE public.provider_registry SET status = 'down', capabilities = '{}'
WHERE slug IN ('vtpass', 'pairgate', 'vtung');

DELETE FROM public.provider_registry p
WHERE p.slug IN ('vtpass', 'pairgate', 'vtung')
  AND NOT EXISTS (SELECT 1 FROM public.service_transactions t WHERE t.provider_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.provider_attempts a WHERE a.provider_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.service_products s WHERE s.provider_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.product_provider_offers o WHERE o.provider_id = p.id);

COMMIT;
