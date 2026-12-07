"use client";

import { useState, type FormEvent } from "react";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Product = { id: string; name: string; price: number; stock_quantity: number };

export function AdminProductEdit({ product, onSaved }: { product: Product; onSaved: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [stock, setStock] = useState("");
  const [original, setOriginal] = useState(product);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/admin/itens", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: product.id, name: name.trim(), price: Number(price), stockQuantity: Number(stock),
          previous: { name: original.name, price: original.price, stockQuantity: original.stock_quantity } }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.erro ?? "Não foi possível salvar o produto.");
      await onSaved(); setOpen(false);
    } catch (err) { setError(err instanceof Error ? err.message : "Falha de conexão. Tente novamente."); }
    finally { setBusy(false); }
  }

  return <>
    <Button variant="ghost" size="icon" aria-label={`Editar produto ${product.name}`} title="Editar produto" onClick={() => {
      setOriginal(product); setName(product.name); setPrice(String(product.price)); setStock(String(product.stock_quantity)); setError(""); setOpen(true);
    }}><Pencil size={18} /></Button>
    <Dialog open={open} onOpenChange={(value) => { if (!busy) setOpen(value); }}>
      <DialogContent showCloseButton={!busy}>
        <DialogHeader><DialogTitle>Editar produto</DialogTitle><DialogDescription>Atualize o preço e a quantidade disponível. Vendas anteriores mantêm o preço registrado.</DialogDescription></DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <label className="block space-y-1 text-sm font-semibold">Nome<Input required maxLength={120} value={name} disabled={busy} onChange={(e) => setName(e.target.value)} /></label>
          <label className="block space-y-1 text-sm font-semibold">Preço (R$)<Input type="number" required min="0.01" max="100000" step="0.01" value={price} disabled={busy} onChange={(e) => setPrice(e.target.value)} /></label>
          <label className="block space-y-1 text-sm font-semibold">Estoque atual<Input type="number" required min="0" max="100000" step="1" value={stock} disabled={busy} onChange={(e) => setStock(e.target.value)} /></label>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>Cancelar</Button><Button type="submit" disabled={busy}>{busy ? "Salvando…" : "Salvar alterações"}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  </>;
}
