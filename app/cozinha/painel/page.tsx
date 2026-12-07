"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, ChefHat, Maximize } from "lucide-react";

type Order = { id: string; order_number: number; customer_name: string | null; status: string };
const PAGE_SIZE = 6;

export default function QueueDisplay() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [calls, setCalls] = useState<Order[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [fullscreenError, setFullscreenError] = useState("");

  useEffect(() => {
    let stopped = false;
    let previous: Map<string, string> | null = null;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    async function refresh() {
      try {
        const response = await fetch("/api/cozinha/painel", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error(response.status === 401
          ? "Sessão expirada. Entre novamente pela cozinha."
          : "Sem conexão. Aguardando atualização dos pedidos.");
        const data: Order[] = await response.json();
        if (!Array.isArray(data)) throw new Error("Não foi possível carregar os pedidos.");
        if (stopped) return;
        const ready = data.filter((order) => order.status === "pronto");
        // The initial snapshot is a baseline: reopening the screen does not recall everyone.
        if (previous) {
          const newlyReady = ready.filter((order) => previous!.get(order.id) !== "pronto");
          setCalls((queue) => [...queue.filter((order) => ready.some((entry) => entry.id === order.id)), ...newlyReady.filter((order) => !queue.some((entry) => entry.id === order.id))]);
        }
        previous = new Map(data.map((order) => [order.id, order.status]));
        setOrders(data);
        setError("");
      } catch (err) {
        if (!stopped) setError(err instanceof Error ? err.message : "Falha ao atualizar o painel.");
      } finally {
        if (!stopped) { setLoading(false); timer = setTimeout(refresh, 3_000); }
      }
    }
    void refresh();
    return () => { stopped = true; controller.abort(); clearTimeout(timer); };
  }, []);

  const activeCall = error ? undefined : calls[0];
  useEffect(() => {
    if (!activeCall) return;
    const timer = setTimeout(() => setCalls((queue) => queue.slice(1)), 8_000);
    return () => clearTimeout(timer);
  }, [activeCall]);

  useEffect(() => {
    const timer = setInterval(() => setPage((value) => value + 1), 10_000);
    return () => clearInterval(timer);
  }, []);

  const preparing = orders.filter((order) => order.status !== "pronto");
  const ready = orders.filter((order) => order.status === "pronto");

  return <main className="min-h-dvh bg-[#f5f3ef] text-[#241c16]">
    <header className="flex items-center justify-between gap-4 bg-white px-5 py-4 lg:px-10">
      <div><p className="text-sm font-bold text-stone-500">Cantina PIB</p><h1 className="text-xl font-black sm:text-3xl">Acompanhe seu pedido</h1></div>
      <div className="flex items-center gap-4 text-sm font-semibold">
        <Link href="/cozinha" className="underline underline-offset-4">Cozinha</Link>
        <button type="button" aria-label="Abrir painel em tela cheia" className="rounded-lg border border-stone-300 p-3 hover:bg-stone-100" onClick={async () => {
          try {
            if (document.fullscreenElement) await document.exitFullscreen();
            else await document.documentElement.requestFullscreen();
            setFullscreenError("");
          } catch { setFullscreenError("Este navegador não permite tela cheia. Use a opção de tela cheia do navegador."); }
        }}><Maximize size={20} /></button>
      </div>
    </header>
    {(error || fullscreenError) && <p role="alert" className="bg-red-100 px-5 py-3 font-bold text-red-900">{error || fullscreenError}</p>}
    <div className="grid min-h-[calc(100dvh-100px)] grid-cols-2">
      {[{ title: "Preparando", list: preparing, color: "bg-[#b94a16]", Icon: ChefHat }, { title: "Prontos", list: ready, color: "bg-[#217344]", Icon: CheckCircle2 }].map(({ title, list, color, Icon }) => {
        const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
        const currentPage = page % pages;
        return <section key={title} aria-label={title} className="min-w-0 border-r border-stone-300 last:border-r-0">
          <h2 className={`flex items-center justify-center gap-3 px-2 py-6 text-xl font-black text-white sm:text-4xl lg:text-5xl ${color}`}><Icon className="hidden h-10 w-10 sm:block" />{title}<span className="text-base font-semibold opacity-80 sm:text-2xl">{list.length}</span></h2>
          <div className="p-3 sm:px-7 lg:px-10">
            {loading ? <p className="py-10 text-center text-lg">Carregando pedidos…</p> : list.length === 0 ? <p className="py-16 text-center text-base text-stone-500 sm:text-2xl">{title === "Prontos" ? "Aguarde a chamada do seu nome." : "Nenhum pedido em preparo."}</p> :
              <ul className="divide-y divide-stone-300">{list.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE).map((order) => <li key={order.id} className="py-4 lg:py-5">
                <p className={`break-words text-xl font-black leading-tight sm:text-3xl lg:text-4xl ${title === "Prontos" ? "text-[#217344]" : ""}`}>{order.customer_name || "Cliente balcão"}</p>
                <p className="mt-1 text-sm font-semibold text-stone-500 lg:text-lg">Pedido #{order.order_number}</p>
              </li>)}</ul>}
            {pages > 1 && <p className="mt-4 text-center text-sm text-stone-500">Página {currentPage + 1} de {pages} · troca automática</p>}
          </div>
        </section>;
      })}
    </div>
    {activeCall && <div role="status" aria-live="polite" className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#217344] px-6 text-center text-white">
      <CheckCircle2 className="mb-6 h-16 w-16 sm:h-24 sm:w-24" />
      <p className="text-2xl font-bold sm:text-4xl">Seu pedido está pronto!</p>
      <p className="my-8 max-w-6xl break-words text-5xl font-black leading-tight sm:text-7xl lg:text-9xl">{activeCall.customer_name || "Cliente balcão"}</p>
      <p className="text-xl sm:text-3xl">Pedido #{activeCall.order_number} · Retire no balcão</p>
    </div>}
  </main>;
}
