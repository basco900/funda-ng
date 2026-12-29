-- TwinsData sells data, airtime and electricity. It stays on standby until its API key is set and its plans are loaded.
INSERT INTO public.provider_registry
  (name, slug, status, capabilities, priority, environment, api_base_url, catalogue_endpoint, purchase_endpoint, requery_endpoint, balance_endpoint, api_secret_reference, documentation_url, website_url)
VALUES
  ('TwinsData', 'twinsdata', 'standby', '{data,airtime,electricity}', 30, 'live', 'https://twinsdata.com.ng/api/v1', '/data/plans.php', '/data/buy.php', '/transactions/index.php', '/wallet/balance', 'TWINSDATA_API_KEY', 'https://twinsdata.com.ng/pages/api-docs.php', 'https://twinsdata.com.ng')
ON CONFLICT (slug) DO NOTHING;
