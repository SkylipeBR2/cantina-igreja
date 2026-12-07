import { NextRequest, NextResponse } from "next/server";
import { requireStaff } from "@/lib/server/request-auth";
import { supabaseAdmin } from "@/lib/server/supabase-admin";
import { rejectRateLimitedRequest } from "@/lib/server/request-security";

export async function GET(request: NextRequest) {
  const rateError = rejectRateLimitedRequest(request, "kitchen-display", 120, 60_000);
  if (rateError) return rateError;
  const staff = await requireStaff(request);
  if (!staff || !["admin", "manager", "kitchen", "cantina"].includes(staff.role)) {
    return NextResponse.json({ erro: "Entre com uma conta da cozinha para abrir o painel." }, { status: 401 });
  }
  const { data, error } = await supabaseAdmin.from("orders")
    .select("id, order_number, customer_name, status")
    .is("deleted_at", null).eq("payment_status", "approved")
    .in("status", ["paid", "preparando", "pronto"])
    .order("created_at", { ascending: true });
  if (error) return NextResponse.json({ erro: "Não foi possível atualizar o painel." }, { status: 500 });
  return NextResponse.json(data ?? [], { headers: { "Cache-Control": "no-store" } });
}
