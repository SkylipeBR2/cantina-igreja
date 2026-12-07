-- Transactional regression checks: no orders or stock changes are persisted.
begin;
do $$
declare
  v_item uuid;
  v_other uuid;
  v_order uuid;
  v_line uuid;
  v_result json;
  v_pending uuid;
  v_actor uuid := gen_random_uuid();
begin
  select id into strict v_item from public.items order by id limit 1 for update;
  update public.items set stock_quantity = 100 where id = v_item;
  v_result := public.create_cashier_order(jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', 3)), 'Teste admin', 'dinheiro', null);
  v_order := (v_result->>'order_id')::uuid;
  perform public.admin_edit_order(v_order, 0, v_actor, 'Cliente corrigido', 'Sem cebola', 'pix', jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', 5)));
  assert (select stock_quantity = 95 from public.items where id = v_item), 'Editing must debit only the difference';
  assert (select customer_name = 'Cliente corrigido' and notes = 'Sem cebola' and payment_method = 'pix' and admin_revision = 1 from public.orders where id = v_order), 'Metadata must be saved';
  assert (select o.total_amount = oi.quantity * oi.price_at_time from public.orders o join public.order_items oi on oi.order_id = o.id where o.id = v_order), 'Total must match historical unit prices';
  begin
    perform public.admin_edit_order(v_order, 0, v_actor, 'Stale update', '', null, null);
    raise exception 'stale update accepted';
  exception when raise_exception then
    if sqlerrm = 'stale update accepted' then raise; end if;
  end;
  update public.items set stock_quantity = 0 where id = v_item;
  begin
    perform public.admin_edit_order(v_order, 1, v_actor, 'Bad stock', '', 'pix', jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', 6)));
    raise exception 'overselling accepted';
  exception when raise_exception then
    if sqlerrm = 'overselling accepted' then raise; end if;
  end;
  assert (select admin_revision = 1 and customer_name = 'Cliente corrigido' from public.orders where id = v_order), 'Failed edit must roll back';
  update public.items set stock_quantity = 95 where id = v_item;
  select id into v_line from public.order_items where order_id = v_order;
  perform public.register_order_item_delivery(v_order, v_line, null);
  begin
    perform public.admin_edit_order(v_order, 1, v_actor, 'Cannot change delivered items', '', 'pix', jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', 2)));
    raise exception 'delivery edit accepted';
  exception when raise_exception then
    if sqlerrm = 'delivery edit accepted' then raise; end if;
  end;
  perform public.admin_edit_order(v_order, 1, v_actor, 'Nome atualizado', 'Observacao atualizada', null, null);
  perform public.admin_delete_order(v_order, 2, v_actor);
  assert (select stock_quantity = 99 from public.items where id = v_item), 'Delete must return only four undelivered units';
  perform public.admin_delete_order(v_order, 2, v_actor);
  assert (select stock_quantity = 99 from public.items where id = v_item), 'Repeated deletion must not return stock twice';
  assert (select deleted_at is not null and status = 'cancelado' from public.orders where id = v_order), 'Deleted order must leave kitchen';
  update public.orders set status = 'paid', status_preparo = 'na_fila' where id = v_order;
  assert (select status = 'cancelado' from public.orders where id = v_order), 'Late payment cannot revive deleted orders';
  assert (select count(*) = 3 from public.order_admin_events where order_id = v_order), 'Audit must contain successful edits/deletion only';

  select id into v_pending from public.create_pending_order(jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', 1)), 'Totem teste', 'pix', null);
  perform public.admin_edit_order(v_pending, 0, v_actor, 'Totem corrigido', 'Sem molho', null, null);
  begin
    perform public.admin_delete_order(v_pending, 1, v_actor);
    raise exception 'pending payment deletion accepted';
  exception when raise_exception then
    if sqlerrm = 'pending payment deletion accepted' then raise; end if;
  end;
  perform public.cancel_unpaid_order(v_pending, null);
  perform public.admin_delete_order(v_pending, 1, v_actor);
  assert (select stock_quantity = 99 from public.items where id = v_item), 'Cancelled order must not return stock twice';

  v_result := public.create_cashier_order(jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', 1)), 'Entregue', 'dinheiro', null);
  v_other := (v_result->>'order_id')::uuid;
  perform public.complete_order_delivery(v_other, null);
  perform public.admin_delete_order(v_other, 0, v_actor);
  assert (select stock_quantity = 98 from public.items where id = v_item), 'Delivered stock must stay consumed';
  v_result := public.create_cashier_order(jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', 1)), 'Pagamento online', 'pix', null);
  v_other := (v_result->>'order_id')::uuid;
  update public.orders set mercado_pago_order_id = 'test-online-' || v_other::text where id = v_other;
  begin
    perform public.admin_delete_order(v_other, 0, v_actor);
    raise exception 'online deletion accepted';
  exception when raise_exception then
    if sqlerrm = 'online deletion accepted' then raise; end if;
  end;
  assert (select deleted_at is null and admin_revision = 0 from public.orders where id = v_other), 'Online order must remain intact';
  assert (select stock_quantity = 97 from public.items where id = v_item), 'Rejected deletion must roll back stock restoration';
  assert not exists (select 1 from public.order_admin_events where order_id = v_other), 'Rejected deletion must roll back audit event';
  assert not has_function_privilege('anon', 'public.admin_delete_order(uuid,integer,uuid)', 'execute'), 'Public deletion forbidden';
  assert not has_function_privilege('authenticated', 'public.admin_edit_order(uuid,integer,uuid,text,text,text,jsonb)', 'execute'), 'Direct browser editing forbidden';
end;
$$;
rollback;
