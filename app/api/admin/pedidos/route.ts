import { mutateOrder } from "@/lib/server/order-mutation";
import { NextRequest, NextResponse } from "next/server";
import { businessDate, businessDayStart, shiftDate } from "@/lib/business-date";
import { requireStaff } from "@/lib/server/request-auth";
import { supabaseAdmin } from "@/lib/server/supabase-admin";
import { rejectRateLimitedRequest } from "@/lib/server/request-security";

export async function GET(request: NextRequest) {
  const rateLimitError = rejectRateLimitedRequest(request, "admin-orders", 120, 60_000);
  if (rateLimitError) return rateLimitError;
  const staff = await requireStaff(request);
  if (!staff || !["admin", "manager"].includes(staff.role)) return NextResponse.json({ erro: "Acesso não autorizado" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const dateFrom = searchParams.get("from");
  const dateTo = searchParams.get("to");
  const paymentMethod = searchParams.get("paymentMethod");
  const validDate = (value: string | null) => value === null || (/^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value);
  if (!validDate(dateFrom) || !validDate(dateTo) || (dateFrom && dateTo && dateFrom > dateTo) || (paymentMethod !== null && !["dinheiro", "pix", "cartao"].includes(paymentMethod))) {
    return NextResponse.json({ erro: "Filtros de vendas inválidos" }, { status: 400 });
  }
  let query = supabaseAdmin
    .from("orders")
    .select("id, order_number, customer_name, notes, admin_revision, status_entrega, mercado_pago_order_id, created_at, payment_method, status, status_pagamento, total_amount, payments(id), order_items(id, item_id, quantity, price_at_time, items(name))")
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
  if (dateFrom) query = query.gte("created_at", businessDayStart(dateFrom));
  else if (!dateTo && searchParams.get("all") !== "true") query = query.gte("created_at", businessDayStart(businessDate()));
  if (dateTo) query = query.lt("created_at", businessDayStart(shiftDate(dateTo, 1)));
  if (["dinheiro", "pix", "cartao"].includes(paymentMethod ?? "")) query = query.eq("payment_method", paymentMethod);
  const { data, error } = await query;
  if (error) return NextResponse.json({ erro: "Não foi possível carregar as vendas" }, { status: 500 });
  return NextResponse.json((data ?? []).map(({ payments, mercado_pago_order_id, ...order }) => ({
    ...order,
    can_edit_items: ["paid", "pendente", "preparando", "pronto"].includes(order.status)
      && !mercado_pago_order_id && payments.length === 0
      && !Object.values(order.status_entrega ?? {}).some((quantity) => Number(quantity) > 0),
    has_online_payment: payments.length > 0 || Boolean(mercado_pago_order_id),
  })), { headers: { "Cache-Control": "no-store" } });
}


export async function PATCH(request: NextRequest) { return mutateOrder(request, "edit"); }
export async function DELETE(request: NextRequest) { return mutateOrder(request, "delete"); }
