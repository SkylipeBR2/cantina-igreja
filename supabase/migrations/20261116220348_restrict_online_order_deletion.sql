-- Guard the soft-delete transition in the same transaction as stock restoration
-- and audit events. A rejection rolls back all effects of admin_delete_order.
create function public.reject_online_order_deletion() returns trigger
language plpgsql set search_path = pg_catalog, public as $$
begin
  if old.deleted_at is null and new.deleted_at is not null and (
    old.mercado_pago_order_id is not null
    or new.mercado_pago_order_id is not null
    or exists (select 1 from public.payments where order_id = old.id)
  ) then
    raise exception 'Pedidos com pagamento no totem exigem estorno pelo Mercado Pago e nao podem ser excluidos manualmente';
  end if;
  return new;
end;
$$;

revoke all on function public.reject_online_order_deletion() from public, anon, authenticated;
create trigger reject_online_order_deletion before update of deleted_at on public.orders
for each row execute function public.reject_online_order_deletion();
