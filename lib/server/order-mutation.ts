import { NextRequest, NextResponse } from "next/server";
import { requireStaff } from "@/lib/server/request-auth";
import { supabaseAdmin } from "@/lib/server/supabase-admin";
import { isUuid, readJsonBody, rejectCrossSiteRequest, rejectRateLimitedRequest } from "@/lib/server/request-security";

export async function mutateOrder(request: NextRequest, action: "edit" | "delete", kitchen = false) {
  const originError = rejectCrossSiteRequest(request);
  if (originError) return originError;
  const rateError = rejectRateLimitedRequest(request, "admin-order-mutation", 40, 60_000);
  if (rateError) return rateError;
  const staff = await requireStaff(request);
  if (!staff || !(kitchen && action === "edit" ? ["admin", "manager", "kitchen", "cantina"] : ["admin", "manager"]).includes(staff.role)) return NextResponse.json({ erro: "Acesso não autorizado" }, { status: 401 });
  try {
    const body = await readJsonBody<Record<string, unknown>>(request);
    if (!isUuid(body.orderId) || !Number.isInteger(body.revision) || Number(body.revision) < 0) {
      return NextResponse.json({ erro: "Pedido inválido" }, { status: 400 });
    }
    if (action === "edit") {
      if (typeof body.customerName !== "string" || !body.customerName.trim() || body.customerName.length > 120
        || typeof body.notes !== "string" || body.notes.length > 500
        || (body.paymentMethod !== undefined && !["dinheiro", "pix", "cartao"].includes(String(body.paymentMethod)))
        || (body.items !== undefined && (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 25
          || body.items.some((item) => !item || !isUuid(item.item_id) || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 50)))) {
        return NextResponse.json({ erro: "Confira o nome, a observação e as quantidades do pedido" }, { status: 400 });
      }
    }
    const args = { p_order_id: body.orderId, p_revision: body.revision, p_actor_id: staff.id };
    if (action === "delete") {
      const { data: order, error: lookupError } = await supabaseAdmin.from("orders")
        .select("mercado_pago_order_id, payments(id)").eq("id", body.orderId).single();
      if (lookupError || !order) return NextResponse.json({ erro: "Não foi possível consultar o pedido" }, { status: 409 });
      if (order.mercado_pago_order_id || order.payments.length > 0) {
        return NextResponse.json({ erro: "Pedidos com pagamento no totem exigem estorno pelo Mercado Pago e não podem ser excluídos manualmente." }, { status: 409 });
      }
    }
    const { error } = action === "delete"
      ? await supabaseAdmin.rpc("admin_delete_order", args)
      : await supabaseAdmin.rpc("admin_edit_order", { ...args, p_customer_name: body.customerName, p_notes: body.notes, p_payment_method: body.paymentMethod ?? null, p_items: body.items ?? null });
    if (error) return NextResponse.json({ erro: error.message }, { status: 409 });
    return NextResponse.json({ sucesso: true });
  } catch {
    return NextResponse.json({ erro: "Não foi possível alterar o pedido" }, { status: 400 });
  }
}

