import { mutateOrder } from "@/lib/server/order-mutation";
import { NextRequest, NextResponse } from "next/server";
import { requireStaff } from "@/lib/server/request-auth";
import { supabaseAdmin } from "@/lib/server/supabase-admin";
import { rejectRateLimitedRequest } from "@/lib/server/request-security";

export async function GET(request: NextRequest) {
  const rateLimitError = rejectRateLimitedRequest(request, "kitchen-queue", 120, 60_000);
  if (rateLimitError) return rateLimitError;
  const staff = await requireStaff(request);
  if (!staff) {
    return NextResponse.json({ erro: "Acesso não autorizado" }, { status: 401 });
  }
  if (!["admin", "manager", "kitchen", "cantina"].includes(staff.role)) {
    return NextResponse.json({ erro: "Conta sem permissão para a cozinha" }, { status: 403 });
  }

  const baseFields = "id, order_number, customer_name, created_at, notes, payment_status, status, admin_revision, payment_method, mercado_pago_order_id, payments(id), order_items(id, item_id, price_at_time, quantity, items(name))";
  const loadOrders = (fields: string) => supabaseAdmin
    .from("orders")
    .select(fields)
    .is("deleted_at", null)
    .in("status", ["paid", "preparando", "pronto"])
    .eq("payment_status", "approved")
    .order("created_at", { ascending: true });

  let { data, error } = await loadOrders(`${baseFields}, status_entrega`);
  if (error?.code === "42703" && error.message.includes("status_entrega")) {
    ({ data, error } = await loadOrders(baseFields));
  }
  if (error) {
    console.error("Falha ao consultar pedidos da cozinha", { code: error.code, message: error.message });
    return NextResponse.json({ erro: "Não foi possível carregar os pedidos", codigo: error.code }, { status: 500 });
  }
  const orders = (data ?? []) as unknown as Array<Record<string, unknown> & { payments: { id: string }[]; mercado_pago_order_id: string | null; status_entrega?: Record<string, number> }>;
  return NextResponse.json(orders.map(({ payments, mercado_pago_order_id, ...order }) => ({
    ...order,
    has_online_payment: Boolean(mercado_pago_order_id) || payments.length > 0,
    can_edit_items: !mercado_pago_order_id && payments.length === 0
      && !Object.values(order.status_entrega ?? {}).some((quantity) => Number(quantity) > 0),
  })), { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request: NextRequest) { return mutateOrder(request, "edit", true); }
