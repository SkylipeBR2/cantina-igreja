"use client";

import { useState, type FormEvent } from "react";
import { Pencil, Trash2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Product = { id: string; name: string; price: number; stock_quantity: number };
type Order = {
  id: string; order_number: number; customer_name: string | null; notes: string | null;
  admin_revision: number; payment_method: string; status: string; can_edit_items: boolean;
  has_online_payment: boolean;
  order_items: { item_id: string; quantity: number; price_at_time: number; items: { name: string } | null }[];
};
type Line = { item_id: string; quantity: number; name: string; price: number };
const money = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function AdminOrderActions({ order, products, onSaved, kitchen = false }: { order: Order; products: Product[]; onSaved: (message: string) => Promise<void>; kitchen?: boolean }) {
  const [mode, setMode] = useState<"edit" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [notes, setNotes] = useState("");
  const [method, setMethod] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [addId, setAddId] = useState("");
  const [revision, setRevision] = useState(order.admin_revision);

  function open(next: "edit" | "delete") {
    setRevision(order.admin_revision);
    setError(""); setMode(next); setCustomerName(order.customer_name ?? "");
    setNotes(order.notes ?? ""); setMethod(order.payment_method); setAddId("");
    setLines(order.order_items.map((line) => ({ item_id: line.item_id, quantity: line.quantity, name: line.items?.name ?? "Item", price: Number(line.price_at_time) })));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(kitchen ? "/api/cozinha/pedidos" : "/api/admin/pedidos", {
        method: mode === "delete" ? "DELETE" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id, revision,
          ...(mode === "edit" ? { customerName: customerName.trim(), notes: notes.trim(),
            ...(order.can_edit_items ? { paymentMethod: method, items: lines.map(({ item_id, quantity }) => ({ item_id, quantity })) } : {}),
          } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.erro ?? "Não foi possível salvar. Tente novamente.");
      setMode(null);
      await onSaved(`Pedido #${order.order_number} ${mode === "delete" ? "excluído" : "atualizado"}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha de conexão. Confira a lista antes de tentar novamente.");
    } finally { setBusy(false); }
  }

  const availableProducts = products.filter((product) => product.stock_quantity > 0 && !lines.some((line) => line.item_id === product.id));
  return <>
    <div className="flex flex-wrap justify-center gap-2">
      <Button variant="outline" size="sm" onClick={() => open("edit")} aria-label={`Editar pedido ${order.order_number}`}><Pencil size={15} /> Editar</Button>
      {!kitchen && (order.has_online_payment ? <span className="self-center text-xs text-amber-800" title="Para cancelar um pagamento do totem, faça o estorno no Mercado Pago.">Estorno pelo Mercado Pago</span> : <Button variant="outline" size="sm" onClick={() => open("delete")} className="text-red-700" aria-label={`Excluir pedido ${order.order_number}`}><Trash2 size={15} /> Excluir</Button>)}
    </div>
    <Dialog open={mode !== null} onOpenChange={(isOpen) => { if (!isOpen && !busy) setMode(null); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto text-left sm:max-w-xl" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{mode === "delete" ? "Excluir" : "Editar"} pedido #{order.order_number}</DialogTitle>
          <DialogDescription>{mode === "delete"
            ? "O pedido sairá da lista de vendas e da cozinha. Somente as unidades ainda não entregues serão devolvidas ao estoque."
            : "Corrija os dados do pedido. As alterações serão atualizadas na cozinha."}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-5">
          {mode === "edit" ? <>
            <label className="block space-y-1.5 font-semibold">Cliente<Input value={customerName} onChange={(event) => setCustomerName(event.target.value)} required maxLength={120} disabled={busy} /></label>
            <label className="block space-y-1.5 font-semibold">Observação <span className="font-normal text-slate-500">(opcional)</span><textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={500} rows={3} disabled={busy} className="block w-full rounded-lg border border-slate-300 p-3 font-normal focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100" /></label>
            {order.can_edit_items ? <>
              <label className="block space-y-1.5 font-semibold">Forma de pagamento<select value={method} onChange={(event) => setMethod(event.target.value)} disabled={busy} className="block h-11 w-full rounded-lg border border-slate-300 px-3 font-normal"><option value="dinheiro">Dinheiro</option><option value="pix">Pix</option><option value="cartao">Cartão</option></select></label>
              <fieldset disabled={busy} className="space-y-3">
                <legend className="mb-2 font-bold">Itens do pedido</legend>
                {lines.map((line) => <div key={line.item_id} className="flex items-center gap-3 border-b border-slate-100 pb-3">
                  <div className="min-w-0 flex-1"><p className="break-words font-semibold">{line.name}</p><p className="text-sm text-slate-500">{money(line.price)} por unidade</p></div>
                  <label className="w-20 text-xs font-semibold">Qtd.<Input type="number" min={1} max={50} step={1} required value={Number.isNaN(line.quantity) ? "" : line.quantity} aria-label={`Quantidade de ${line.name}`} onChange={(event) => setLines(lines.map((entry) => entry.item_id === line.item_id ? { ...entry, quantity: event.target.valueAsNumber } : entry))} /></label>
                  <Button type="button" variant="ghost" size="icon" aria-label={`Remover ${line.name}`} onClick={() => setLines(lines.filter((entry) => entry.item_id !== line.item_id))}><Trash2 size={17} /></Button>
                </div>)}
                {lines.length === 0 && <p className="text-sm text-red-700">Adicione pelo menos um item.</p>}
                <label className="block text-sm font-semibold">Adicionar produto<select value={addId} onChange={(event) => setAddId(event.target.value)} className="mt-1.5 block h-11 w-full rounded-lg border border-slate-300 px-3 font-normal"><option value="">Selecione um produto</option>{availableProducts.map((product) => <option key={product.id} value={product.id}>{product.name} — {money(Number(product.price))}</option>)}</select></label>
                <Button type="button" variant="outline" disabled={!addId || lines.length >= 25} onClick={() => {
                  const product = products.find((entry) => entry.id === addId);
                  if (product) setLines([...lines, { item_id: product.id, quantity: 1, name: product.name, price: Number(product.price) }]);
                  setAddId("");
                }}><Plus size={16} /> Adicionar item</Button>
              </fieldset>
              <p className="flex justify-between border-t border-slate-200 pt-4 font-bold"><span>Total</span><span>{money(lines.reduce((sum, line) => sum + line.price * (Number.isFinite(line.quantity) ? line.quantity : 0), 0))}</span></p>
            </> : <p className="rounded-lg bg-slate-100 p-3 text-sm text-slate-700">Itens e pagamento ficam preservados em pedidos do totem, cancelados ou com entrega já iniciada. Você pode corrigir o cliente e a observação.</p>}
          </> : <>
            <p className="font-semibold">{order.customer_name || "Cliente"} · {order.order_items.map((line) => `${line.quantity}× ${line.items?.name ?? "Item"}`).join(", ")}</p>
            {order.has_online_payment && <p className="rounded-lg bg-amber-50 p-3 text-amber-950">Este pedido exige estorno pelo Mercado Pago. A exclusão manual não está disponível.</p>}
            {order.status === "pending_payment" && <p className="text-amber-900">Aguarde a confirmação ou expiração do pagamento para excluir este pedido.</p>}
          </>}
          {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{error}</p>}
          <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200 pt-4">
            <Button type="button" variant="outline" disabled={busy} onClick={() => setMode(null)}>Voltar</Button>
            <Button type="submit" disabled={busy || (mode === "delete" && (order.has_online_payment || order.status === "pending_payment")) || (mode === "edit" && order.can_edit_items && lines.length === 0)} variant={mode === "delete" ? "destructive" : "default"}>{busy ? "Salvando..." : mode === "delete" ? "Excluir pedido" : "Salvar alterações"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  </>;
}
