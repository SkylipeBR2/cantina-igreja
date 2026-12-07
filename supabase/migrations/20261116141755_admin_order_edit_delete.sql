alter table public.orders add column if not exists deleted_at timestamptz;
alter table public.orders add column if not exists admin_revision integer not null default 0;

create table public.order_admin_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id),
  actor_id uuid not null,
  action text not null check (action in ('edit', 'delete')),
  before_data jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.order_admin_events enable row level security;
revoke all on public.order_admin_events from public, anon, authenticated;
grant select, insert on public.order_admin_events to service_role;
grant usage, select on sequence public.order_admin_events_id_seq to service_role;

-- A late payment notification may update financial records, but must never
-- put an administratively deleted order back into the fulfillment queue.
create function public.keep_deleted_order_cancelled() returns trigger
language plpgsql set search_path = pg_catalog, public as $$
begin
  if new.deleted_at is not null then
    new.status := 'cancelado';
    new.status_preparo := 'cancelado';
    new.payment_expires_at := null;
  end if;
  return new;
end;
$$;
revoke all on function public.keep_deleted_order_cancelled() from public, anon, authenticated;
create trigger keep_deleted_order_cancelled before update on public.orders
for each row execute function public.keep_deleted_order_cancelled();

create function public.admin_edit_order(
  p_order_id uuid, p_revision integer, p_actor_id uuid,
  p_customer_name text, p_notes text, p_payment_method text default null,
  p_items jsonb default null
) returns void language plpgsql set search_path = pg_catalog, public as $$
declare
  v_order public.orders%rowtype;
  v_line record;
  v_old integer;
  v_new integer;
  v_price numeric;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.deleted_at is not null then raise exception 'Pedido nao encontrado'; end if;
  if p_actor_id is null or p_revision is distinct from v_order.admin_revision then
    raise exception 'O pedido foi alterado. Atualize a lista antes de editar';
  end if;
  if p_customer_name is null or btrim(p_customer_name) = '' or length(p_customer_name) > 120 or length(p_notes) > 500 then
    raise exception 'Nome ou observacao invalidos';
  end if;
  if p_items is not null or p_payment_method is not null then
    if v_order.status not in ('paid', 'pendente', 'preparando', 'pronto')
      or v_order.mercado_pago_order_id is not null
      or exists (select 1 from public.payments where order_id = v_order.id)
      or exists (select 1 from jsonb_each_text(coalesce(v_order.status_entrega, '{}'::jsonb)) where value::integer > 0) then
      raise exception 'Neste pedido, apenas cliente e observacao podem ser editados';
    end if;
  end if;
  if p_payment_method is not null and p_payment_method not in ('dinheiro', 'pix', 'cartao') then
    raise exception 'Forma de pagamento invalida';
  end if;
  insert into public.order_admin_events(order_id, actor_id, action, before_data)
  values (v_order.id, p_actor_id, 'edit', to_jsonb(v_order) || jsonb_build_object('items',
    (select jsonb_agg(to_jsonb(oi)) from public.order_items oi where order_id = v_order.id)));

  if p_items is not null then
    if jsonb_typeof(p_items) <> 'array' then raise exception 'Itens invalidos'; end if;
    if jsonb_array_length(p_items) not between 1 and 25
      or exists (select 1 from jsonb_to_recordset(p_items) x(item_id uuid, quantity integer) where item_id is null or quantity is null or quantity not between 1 and 50)
      or (select count(distinct x->>'item_id') from jsonb_array_elements(p_items) x) <> jsonb_array_length(p_items)
      or (select count(*) from public.items where id in (select (x->>'item_id')::uuid from jsonb_array_elements(p_items) x)) <> jsonb_array_length(p_items) then
      raise exception 'Itens ou quantidades invalidos';
    end if;
    for v_line in select i.* from public.items i where i.id in (
      select item_id from public.order_items where order_id = v_order.id
      union select (x->>'item_id')::uuid from jsonb_array_elements(p_items) x
    ) order by i.id for update loop
      select coalesce(sum(quantity), 0), min(price_at_time) into v_old, v_price
      from public.order_items where order_id = v_order.id and item_id = v_line.id;
      select coalesce(sum(quantity), 0) into v_new from jsonb_to_recordset(p_items) x(item_id uuid, quantity integer) where x.item_id = v_line.id;
      if v_line.stock_quantity + v_old < v_new then raise exception 'Estoque insuficiente para %', v_line.name; end if;
      update public.items set stock_quantity = stock_quantity + v_old - v_new where id = v_line.id;
      if v_new = 0 then
        delete from public.order_items where order_id = v_order.id and item_id = v_line.id;
        delete from public.inventory_reservations where order_id = v_order.id and item_id = v_line.id;
      else
        if v_old = 0 then
          insert into public.order_items(order_id, item_id, quantity, price_at_time) values (v_order.id, v_line.id, v_new, v_line.price);
        else
          update public.order_items set quantity = v_new where order_id = v_order.id and item_id = v_line.id;
        end if;
        insert into public.inventory_reservations(order_id, item_id, quantity, committed_at)
        values (v_order.id, v_line.id, v_new, now())
        on conflict (order_id, item_id) do update set quantity = excluded.quantity;
      end if;
    end loop;
    update public.orders set total_amount = (select sum(quantity * price_at_time) from public.order_items where order_id = v_order.id), status_entrega = '{}'::jsonb where id = v_order.id;
  end if;
  update public.orders set customer_name = btrim(p_customer_name), notes = nullif(btrim(p_notes), ''),
    payment_method = coalesce(p_payment_method, payment_method), admin_revision = admin_revision + 1
  where id = v_order.id;
end;
$$;

create function public.admin_delete_order(p_order_id uuid, p_revision integer, p_actor_id uuid)
returns void language plpgsql set search_path = pg_catalog, public as $$
declare
  v_order public.orders%rowtype;
  v_line record;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Pedido nao encontrado'; end if;
  if v_order.deleted_at is not null then return; end if;
  if p_actor_id is null or p_revision is distinct from v_order.admin_revision then
    raise exception 'O pedido foi alterado. Atualize a lista antes de excluir';
  end if;
  if v_order.status = 'pending_payment' then
    raise exception 'Aguarde a confirmacao ou expiracao do pagamento antes de excluir';
  end if;
  insert into public.order_admin_events(order_id, actor_id, action, before_data)
  values (v_order.id, p_actor_id, 'delete', to_jsonb(v_order) || jsonb_build_object('items',
    (select jsonb_agg(to_jsonb(oi)) from public.order_items oi where order_id = v_order.id)));
  if v_order.status not in ('cancelado', 'entregue') and v_order.stock_released_at is null then
    for v_line in select i.id, sum(greatest(oi.quantity - coalesce((v_order.status_entrega->>oi.id::text)::integer, 0), 0)) as remaining
      from public.order_items oi join public.items i on i.id = oi.item_id
      where oi.order_id = v_order.id group by i.id order by i.id loop
      update public.items set stock_quantity = stock_quantity + v_line.remaining where id = v_line.id;
    end loop;
  end if;
  update public.inventory_reservations set released_at = coalesce(released_at, now()) where order_id = v_order.id;
  update public.orders set deleted_at = now(), stock_released_at = coalesce(stock_released_at, now()), admin_revision = admin_revision + 1 where id = v_order.id;
end;
$$;
revoke all on function public.admin_edit_order(uuid, integer, uuid, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.admin_delete_order(uuid, integer, uuid) from public, anon, authenticated;
grant execute on function public.admin_edit_order(uuid, integer, uuid, text, text, text, jsonb) to service_role;
grant execute on function public.admin_delete_order(uuid, integer, uuid) to service_role;
