-- Roll back fixtures, inventory, financial totals and audit events.
begin;
do $$
declare
  v_item uuid;
  v_order uuid;
  v_actor uuid := gen_random_uuid();
  v_result json;
begin
  select id into strict v_item from public.items order by id limit 1 for update;
  update public.items set stock_quantity = 100 where id = v_item;
  v_result := public.create_cashier_order(
    jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', 2)),
    'Teste painel cozinha', 'dinheiro', null);
  v_order := (v_result->>'order_id')::uuid;
  perform public.transition_order_status(v_order, 'preparando', v_actor);
  perform public.transition_order_status(v_order, 'pronto', v_actor);
  perform public.admin_edit_order(v_order, 0, v_actor, 'Nome corrigido', '', 'dinheiro',
    jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', 2)));
  assert (select status = 'pronto' from public.orders where id = v_order), 'Name-only edit must not recall a ready order';
  perform public.admin_edit_order(v_order, 1, v_actor, 'Nome corrigido', '', 'dinheiro',
    jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', 3)));
  assert (select status = 'preparando' and status_preparo = 'preparando' from public.orders where id = v_order), 'Adding items must reopen preparation';
  assert (select stock_quantity = 97 from public.items where id = v_item), 'Stock must debit only the additional unit';
  assert (select o.total_amount = oi.price_at_time * 3 from public.orders o join public.order_items oi on oi.order_id = o.id where o.id = v_order), 'Total must reflect the added unit';
  assert exists (select 1 from public.order_status_events where order_id = v_order and previous_status = 'pronto' and next_status = 'preparando' and actor_id = v_actor), 'Reopening must be audited';
  perform public.transition_order_status(v_order, 'pronto', v_actor);
  assert (select status = 'pronto' from public.orders where id = v_order), 'Edited order must be callable again';
  assert not has_function_privilege('anon', 'public.admin_edit_order(uuid,integer,uuid,text,text,text,jsonb)', 'execute'), 'Anonymous direct editing forbidden';
end;
$$;
rollback;
