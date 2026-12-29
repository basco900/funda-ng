-- Permanently deletes a data bundle. Past transactions stay, keep a snapshot of what was bought, and are unlinked.
create or replace function public.delete_data_bundle(p_product_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  bundle public.service_products%rowtype;
  unlinked integer;
begin
  select * into bundle from public.service_products where id=p_product_id and service_type='data' for update;
  if not found then raise exception 'Bundle was not found.'; end if;
  if exists(select 1 from public.service_transactions where product_id=bundle.id and status in ('initiated','processing','pending')) then
    raise exception 'A purchase of this bundle is still processing. Try again once it completes.';
  end if;
  update public.service_transactions
    set metadata=jsonb_strip_nulls(jsonb_build_object('productName',bundle.name,'network',bundle.network,'productCode',bundle.provider_product_code)) || metadata,
        product_id=null
    where product_id=bundle.id;
  get diagnostics unlinked = row_count;
  delete from public.service_products where id=bundle.id;
  return jsonb_build_object('bundle',to_jsonb(bundle),'unlinkedTransactions',unlinked);
end; $$;
revoke all on function public.delete_data_bundle(uuid) from public,anon,authenticated;
grant execute on function public.delete_data_bundle(uuid) to service_role;
