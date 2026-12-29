"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { despacharPedidoOperador, guardarCostosOperadorCaja } from "@/app/acciones/franquicia";
import type { ProductoCaja } from "@/components/CajaPanel";
import { ComprobanteEntrega } from "@/components/ComprobanteEntrega";
import { precioConRecargo, recargoDe, type CostosOperador } from "@/lib/costos-operador-modelo";
import type { Proveedor } from "@/lib/deposito";
import { digitosMonto, formatoPesos, nombreVitrina, textoMonto } from "@/lib/format";
import {
  enviadoLineaFranquicia,
  etiquetaEstadoPedidoFranquicia,
  pedidoProcesado,
  type LineaPedidoFranquicia,
  type PedidoFranquicia,
} from "@/lib/pedidos-franquicia-modelo";
import { fechaHoraVenta } from "@/lib/venta-texto";

const est = {
  fondo: "bg-[#0b1026] text-slate-100",
  panel: "rounded-2xl border border-indigo-400/20 bg-[#151f45]",
  kicker: "text-xs font-bold uppercase tracking-[0.18em] text-cyan-300",
  campo:
    "w-full rounded-lg border border-indigo-300/25 bg-[#0b1026] px-2 py-1.5 text-sm font-semibold text-white outline-none focus:border-cyan-300 disabled:opacity-60",
  boton:
    "rounded-xl border border-indigo-300/30 bg-white/5 px-3 py-2 text-sm font-bold text-slate-100 transition hover:border-cyan-300 hover:text-cyan-200 disabled:opacity-40",
  primario:
    "rounded-xl bg-cyan-400 px-4 py-3 text-sm font-black text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:bg-cyan-300 disabled:opacity-40",
  chip: "shrink-0 rounded-xl border px-3 py-2 text-sm font-bold transition",
  chipActivo: "border-cyan-300 bg-cyan-400 text-slate-950",
  chipIdle: "border-indigo-300/25 bg-[#151f45] text-slate-200 hover:border-cyan-300",
};

function norm(texto: string) {
  return texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function porcentaje(valor: string) {
  return valor.replace(",", ".").replace(/[^\d.-]/g, "");
}

function pct(ganancia: number, costo: number) {
  return costo > 0 ? `${Math.round((ganancia / costo) * 1000) / 10}%` : "—";
}

type LineaTrabajo = {
  productoId: string;
  codigo: string;
  nombre: string;
  grupo: string;
  pedida: number;
  enviar: boolean;
  enviado: string;
  costo: string;
  recargo: string;
  precio: string;
};

function armarLinea(
  base: Pick<LineaPedidoFranquicia, "productoId" | "codigo" | "nombre" | "grupo" | "cantidad"> &
    Partial<LineaPedidoFranquicia>,
  costos: CostosOperador,
  pedido: PedidoFranquicia,
  nueva = false,
): LineaTrabajo {
  const guardado = costos.productos[base.productoId];
  const costo = base.costoOperador ?? guardado?.costo;
  const recargo = base.recargoOperador ?? recargoDe(costos, base.productoId);
  const precio = base.precioFranquicia ?? (costo ? precioConRecargo(costo, recargo) : 0);
  const enviado = nueva
    ? 1
    : typeof base.enviado === "number"
      ? base.enviado
      : pedido.estado === "armado"
        ? 0
        : enviadoLineaFranquicia(base as LineaPedidoFranquicia, pedido.estado);
  return {
    productoId: base.productoId,
    codigo: base.codigo,
    nombre: base.nombre,
    grupo: base.grupo,
    pedida: base.cantidad,
    enviar: enviado > 0,
    enviado: String(enviado > 0 ? enviado : Math.max(1, base.cantidad)),
    costo: costo ? String(costo) : "",
    recargo: String(recargo),
    precio: precio ? String(precio) : "",
  };
}

function numeros(l: LineaTrabajo) {
  const cantidad = l.enviar ? Number(l.enviado) || 0 : 0;
  const costo = Number(l.costo) || 0;
  const precio = Number(l.precio) || 0;
  return { cantidad, costo, precio, venta: cantidad * precio, inversion: cantidad * costo };
}

export function DespachoOperador({
  pedidos,
  productos,
  proveedores,
  costos,
  onVolver,
  onCostos,
}: {
  pedidos: PedidoFranquicia[];
  productos: ProductoCaja[];
  proveedores: Proveedor[];
  costos: CostosOperador;
  onVolver: () => void;
  onCostos?: () => void;
}) {
  const ordenados = useMemo(
    () =>
      [...pedidos].sort((a, b) => {
        const pa = a.estado === "armado" ? 0 : a.estado === "cotizado" ? 1 : 2;
        const pb = b.estado === "armado" ? 0 : b.estado === "cotizado" ? 1 : 2;
        return pa - pb || b.numero - a.numero;
      }),
    [pedidos],
  );
  const [pedidoId, setPedidoId] = useState(ordenados[0]?.id ?? "");
  const [confirmado, setConfirmado] = useState("");
  const pedido = ordenados.find((p) => p.id === pedidoId) ?? null;
  function elegir(id: string) {
    setConfirmado("");
    setPedidoId(id);
  }

  return (
    <div className={`${est.fondo} flex h-full min-h-[36rem] flex-col`}>
      {pedido && (
        <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-indigo-400/20 bg-[#090d1f] px-4 py-3 lg:hidden">
          <SelectorPedidos pedidos={ordenados} activo={pedidoId} onElegir={elegir} />
        </div>
      )}
      {confirmado && (
        <p className="shrink-0 bg-emerald-500/20 px-4 py-2 text-sm font-bold text-emerald-200">{confirmado}</p>
      )}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(22rem,28rem)]">
        {pedido ? (
          <MesaDespacho
            key={`${pedido.id}:${pedido.estado}:${pedido.enviadoEn ?? ""}`}
            pedido={pedido}
            pedidos={ordenados}
            onElegir={elegir}
            onConfirmado={setConfirmado}
            productos={productos}
            proveedores={proveedores}
            costos={costos}
            onVolver={onVolver}
            onCostos={onCostos}
          />
        ) : (
          <div className="col-span-full m-auto max-w-md p-8 text-center">
            <p className={est.kicker}>Despacho del operador</p>
            <h2 className="mt-2 font-display text-3xl font-bold">Sin pedidos del local</h2>
            <p className="mt-2 text-sm text-slate-400">
              Cuando el local arme un pedido desde Stock, lo vas a procesar acá.
            </p>
            <div className="mt-6 flex justify-center gap-2">
              {onCostos && (
                <button type="button" className={est.primario} onClick={onCostos}>
                  Costos y recargos
                </button>
              )}
              <button type="button" className={est.boton} onClick={onVolver}>
                Volver
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function SelectorPedidos({
  pedidos,
  activo,
  onElegir,
}: {
  pedidos: PedidoFranquicia[];
  activo: string;
  onElegir: (id: string) => void;
}) {
  return (
    <>
      {pedidos.map((p) => (
        <button
          key={p.id}
          type="button"
          onClick={() => onElegir(p.id)}
          className={`${est.chip} text-left ${p.id === activo ? est.chipActivo : est.chipIdle}`}
        >
          <span className="block">Pedido {p.numero}</span>
          <span className="block text-[11px] font-semibold opacity-80">
            {p.estado === "armado" ? "Nuevo" : etiquetaEstadoPedidoFranquicia(p.estado)}
          </span>
        </button>
      ))}
    </>
  );
}

function MesaDespacho({
  pedido,
  pedidos,
  onElegir,
  onConfirmado,
  productos,
  proveedores,
  costos,
  onVolver,
  onCostos,
}: {
  pedido: PedidoFranquicia;
  pedidos: PedidoFranquicia[];
  onElegir: (id: string) => void;
  onConfirmado: (texto: string) => void;
  productos: ProductoCaja[];
  proveedores: Proveedor[];
  costos: CostosOperador;
  onVolver: () => void;
  onCostos?: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [aviso, setAviso] = useState<{ ok?: string; error?: string } | null>(null);
  const [lineas, setLineas] = useState<LineaTrabajo[]>(() => pedido.lineas.map((l) => armarLinea(l, costos, pedido)));
  const [grupo, setGrupo] = useState("");
  const [recargoLote, setRecargoLote] = useState(String(costos.recargoGeneral));
  const [buscar, setBuscar] = useState("");
  const editable = pedido.estado === "armado" || pedido.estado === "cotizado";
  const porId = useMemo(() => new Map(productos.map((p) => [p.id, p])), [productos]);
  const grupos = useMemo(() => [...new Set(lineas.map((l) => l.grupo))].sort(), [lineas]);

  const proveedorDe = (id: string) =>
    proveedores.find((p) => p.id === porId.get(id)?.proveedorId)?.nombre || "Sin proveedor";

  function cambiar(id: string, fn: (l: LineaTrabajo) => LineaTrabajo) {
    setLineas((prev) => prev.map((l) => (l.productoId === id ? fn(l) : l)));
  }

  function recalcular(l: LineaTrabajo): LineaTrabajo {
    const costo = Number(l.costo) || 0;
    if (costo <= 0) return l;
    return { ...l, precio: String(precioConRecargo(costo, Number(l.recargo) || 0)) };
  }

  function aplicarLote() {
    setLineas((prev) => prev.map((l) => recalcular({ ...l, recargo: porcentaje(recargoLote) || "0" })));
  }

  function sumarProducto(p: ProductoCaja) {
    setBuscar("");
    setGrupo("");
    setLineas((prev) => {
      if (prev.some((l) => l.productoId === p.id)) {
        return prev.map((l) => (l.productoId === p.id ? { ...l, enviar: true } : l));
      }
      return [
        ...prev,
        armarLinea({ productoId: p.id, codigo: p.codigo, nombre: p.nombre, grupo: p.seccion, cantidad: 0 }, costos, pedido, true),
      ];
    });
  }

  const sugerencias = useMemo(() => {
    const t = norm(buscar.trim());
    if (!t) return [];
    return productos
      .filter((p) => norm(p.nombre).includes(t) || norm(p.codigo).includes(t) || (p.codigosBarra ?? []).some((c) => norm(c).includes(t)))
      .slice(0, 6);
  }, [buscar, productos]);

  const activas = lineas.filter((l) => l.enviar);
  const totales = activas.reduce(
    (acc, l) => {
      const n = numeros(l);
      return { unidades: acc.unidades + n.cantidad, venta: acc.venta + n.venta, inversion: acc.inversion + n.inversion };
    },
    { unidades: 0, venta: 0, inversion: 0 },
  );
  const ganancia = totales.venta - totales.inversion;
  const sinCosto = activas.filter((l) => !(Number(l.costo) > 0)).length;

  function guardar(despachar: boolean) {
    const data = new FormData();
    data.set("id", pedido.id);
    data.set("despachar", despachar ? "1" : "0");
    data.set(
      "lineas",
      JSON.stringify(
        lineas.map((l) => {
          const n = numeros(l);
          return {
            productoId: l.productoId,
            enviado: n.cantidad,
            precio: n.precio,
            costo: n.costo || null,
            recargo: l.recargo === "" ? null : Number(l.recargo),
          };
        }),
      ),
    );
    setAviso(null);
    onConfirmado("");
    start(async () => {
      const r = await despacharPedidoOperador(data);
      if (r?.ok) {
        onConfirmado(r.ok);
        router.refresh();
      } else setAviso(r ?? null);
    });
  }

  const cuando = fechaHoraVenta(pedido.creadoEn);

  return (
    <>
      <section className="flex min-h-0 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <div className="hidden lg:block">
            <p className={est.kicker}>Pedidos del local</p>
            <div className="mt-2 flex gap-2 overflow-x-auto pb-2">
              <SelectorPedidos pedidos={pedidos} activo={pedido.id} onElegir={onElegir} />
            </div>
          </div>

          <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-display text-3xl font-bold">Despacho del pedido {pedido.numero}</h2>
              <p className="mt-1 text-sm text-slate-400">
                {pedido.franquiciadoNombre} · {cuando.dia} {cuando.hora} ·{" "}
                {pedido.estado === "armado" ? "Nuevo" : etiquetaEstadoPedidoFranquicia(pedido.estado)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {onCostos && (
                <button type="button" className={est.boton} onClick={onCostos}>
                  Costos y recargos
                </button>
              )}
              <button type="button" className={est.boton} onClick={onVolver}>
                Volver
              </button>
            </div>
          </div>

          {aviso?.error && (
            <p className="mt-3 rounded-xl border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-sm font-bold text-rose-200">
              {aviso.error}
            </p>
          )}
          {aviso?.ok && (
            <p className="mt-3 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3 py-2 text-sm font-bold text-emerald-200">
              {aviso.ok}
            </p>
          )}

          {pedido.estado === "cotizado" && (
            <p className="mt-3 rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 py-2 text-sm font-bold text-amber-200">
              Este pedido todavía no sumó stock ni emitió comprobante. Revisalo y tocá Procesar pedido.
            </p>
          )}
          {pedidoProcesado(pedido) && (
            <div className="mt-3">
              <ComprobanteEntrega pedido={pedido} />
            </div>
          )}

          {editable && (
            <div className={`${est.panel} mt-3 flex flex-wrap items-end gap-2 p-3`}>
              <label className="text-xs font-bold text-slate-300">
                Recargo para todo el pedido %
                <input
                  value={recargoLote}
                  inputMode="decimal"
                  onChange={(e) => setRecargoLote(porcentaje(e.target.value))}
                  className={`${est.campo} mt-1 w-28`}
                />
              </label>
              <button type="button" className={est.boton} onClick={aplicarLote}>
                Aplicar recargo
              </button>
              <button
                type="button"
                className={`${est.boton} ml-auto`}
                onClick={() => setLineas((prev) => prev.map((l) => ({ ...l, enviar: true })))}
              >
                Enviar todo
              </button>
              <button
                type="button"
                className={est.boton}
                onClick={() => setLineas((prev) => prev.map((l) => ({ ...l, enviar: false })))}
              >
                Desmarcar todo
              </button>
            </div>
          )}

          {grupos.length > 1 && (
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
              {["", ...grupos].map((g) => (
                <button
                  key={g || "todas"}
                  type="button"
                  onClick={() => setGrupo(g)}
                  className={`${est.chip} ${grupo === g ? est.chipActivo : est.chipIdle}`}
                >
                  {g || "Todas"}
                </button>
              ))}
            </div>
          )}

          <div className="mt-3 grid gap-3 xl:grid-cols-2">
            {lineas
              .filter((l) => !grupo || l.grupo === grupo)
              .map((l) => {
                const n = numeros(l);
                const unitaria = n.precio - n.costo;
                return (
                  <article
                    key={l.productoId}
                    className={`rounded-2xl border p-3 transition ${
                      l.enviar ? "border-cyan-300/70 bg-[#122a45]" : "border-indigo-400/20 bg-[#151f45]"
                    }`}
                  >
                    <label className="flex cursor-pointer items-start gap-3">
                      <input
                        type="checkbox"
                        checked={l.enviar}
                        disabled={!editable}
                        onChange={(e) => cambiar(l.productoId, (x) => ({ ...x, enviar: e.target.checked }))}
                        className="mt-1 h-5 w-5 shrink-0 accent-cyan-400"
                        aria-label={`Enviar ${l.nombre}`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block font-bold leading-tight">{nombreVitrina(l.nombre)}</span>
                        <span className="mt-1 block text-xs text-slate-400">
                          {l.codigo} · {proveedorDe(l.productoId)} ·{" "}
                          {l.pedida > 0 ? `Pidió ${l.pedida}` : "Agregado por vos"}
                        </span>
                      </span>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-black ${l.enviar ? "bg-cyan-400 text-slate-950" : "bg-white/10 text-slate-300"}`}>
                        {l.enviar ? "ENVÍA" : "NO ENVÍA"}
                      </span>
                    </label>
                    <div className="mt-3 grid grid-cols-4 gap-2">
                      <label className="text-[10px] font-bold uppercase text-slate-400">
                        Envía
                        <input
                          disabled={!editable}
                          inputMode="numeric"
                          value={l.enviado}
                          onChange={(e) => {
                            const v = e.target.value.replace(/\D/g, "");
                            cambiar(l.productoId, (x) => ({ ...x, enviado: v, enviar: Number(v) > 0 }));
                          }}
                          className={`${est.campo} mt-1`}
                        />
                      </label>
                      <label className="text-[10px] font-bold uppercase text-slate-400">
                        Mi costo
                        <input
                          disabled={!editable}
                          inputMode="numeric"
                          value={textoMonto(l.costo)}
                          onChange={(e) => {
                            const v = digitosMonto(e.target.value);
                            cambiar(l.productoId, (x) => recalcular({ ...x, costo: v }));
                          }}
                          className={`${est.campo} mt-1`}
                        />
                      </label>
                      <label className="text-[10px] font-bold uppercase text-slate-400">
                        Recargo %
                        <input
                          disabled={!editable}
                          inputMode="decimal"
                          value={l.recargo}
                          onChange={(e) => {
                            const v = porcentaje(e.target.value);
                            cambiar(l.productoId, (x) => recalcular({ ...x, recargo: v }));
                          }}
                          className={`${est.campo} mt-1`}
                        />
                      </label>
                      <label className="text-[10px] font-bold uppercase text-cyan-300">
                        Al local
                        <input
                          disabled={!editable}
                          inputMode="numeric"
                          value={textoMonto(l.precio)}
                          onChange={(e) => {
                            const v = digitosMonto(e.target.value);
                            cambiar(l.productoId, (x) => {
                              const c = Number(x.costo) || 0;
                              const recargo = c > 0 && Number(v) > 0 ? String(Math.round(((Number(v) - c) / c) * 1000) / 10) : x.recargo;
                              return { ...x, precio: v, recargo };
                            });
                          }}
                          className={`${est.campo} mt-1 border-cyan-300/50`}
                        />
                      </label>
                    </div>
                    <p className="mt-2 text-right text-xs font-semibold text-slate-400">
                      {n.costo > 0 && n.precio > 0 ? (
                        <>
                          Ganás <span className={unitaria >= 0 ? "text-emerald-300" : "text-rose-300"}>{formatoPesos(unitaria)}</span> por unidad
                        </>
                      ) : (
                        <span className="text-amber-300">Cargá tu costo o el precio al local</span>
                      )}
                    </p>
                  </article>
                );
              })}
          </div>
        </div>

        {editable && (
          <form
            className="relative flex shrink-0 items-end gap-2 border-t border-indigo-400/20 bg-[#090d1f] p-3"
            onSubmit={(e) => {
              e.preventDefault();
              const t = buscar.trim().toLowerCase();
              const exacto = productos.find(
                (p) => p.codigo.toLowerCase() === t || (p.codigosBarra ?? []).some((c) => c.toLowerCase() === t),
              );
              const elegido = exacto ?? (sugerencias.length === 1 ? sugerencias[0] : null);
              if (elegido) sumarProducto(elegido);
            }}
          >
            {sugerencias.length > 0 && (
              <ul className={`${est.panel} absolute bottom-full left-3 right-3 mb-2 overflow-hidden shadow-2xl`}>
                {sugerencias.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => sumarProducto(p)}
                      className="w-full px-3 py-2 text-left text-sm hover:bg-cyan-400/10"
                    >
                      {p.codigo} · {nombreVitrina(p.nombre)}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <label className="min-w-0 flex-1 text-sm font-bold">
              Escanear o sumar al envío
              <input
                value={buscar}
                onChange={(e) => setBuscar(e.target.value)}
                placeholder="Código de barras, código o nombre"
                className={`${est.campo} mt-1 py-2.5`}
              />
            </label>
            <button type="submit" className={est.primario}>
              Agregar
            </button>
          </form>
        )}
      </section>

      <aside className="flex min-h-0 flex-col border-l border-indigo-400/20 bg-[#0e1533]">
        <div className="shrink-0 bg-gradient-to-br from-indigo-600 to-cyan-600 px-4 py-4 text-right">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-100">Total a cobrar al local</p>
          <p className="font-display text-5xl font-bold leading-none">{formatoPesos(totales.venta)}</p>
          <p className="mt-1 text-sm text-white/80">
            {activas.length} de {lineas.length} productos · {totales.unidades} unidades
          </p>
        </div>
        <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_3.5rem_5rem_5rem] gap-1 border-b border-indigo-400/20 px-3 py-2 text-[11px] font-bold uppercase text-slate-400">
          <span>Envío</span>
          <span className="text-right">Cant.</span>
          <span className="text-right">Total</span>
          <span className="text-right">Ganancia</span>
        </div>
        <ul className="min-h-[8rem] flex-1 overflow-y-auto">
          {activas.length === 0 && (
            <li className="px-3 py-6 text-center text-sm text-slate-400">Marcá los productos que efectivamente enviás.</li>
          )}
          {activas.map((l) => {
            const n = numeros(l);
            return (
              <li
                key={l.productoId}
                className="grid grid-cols-[minmax(0,1fr)_3.5rem_5rem_5rem] gap-1 border-b border-indigo-400/10 px-3 py-2 text-xs"
              >
                <span className="truncate font-bold">{nombreVitrina(l.nombre)}</span>
                <span className="text-right">{n.cantidad}</span>
                <span className="text-right font-bold">{formatoPesos(n.venta)}</span>
                <span className="text-right text-emerald-300">{formatoPesos(n.venta - n.inversion)}</span>
              </li>
            );
          })}
        </ul>
        <div className="shrink-0 space-y-1 border-t border-indigo-400/20 p-4 text-sm">
          <p className="flex justify-between text-slate-300">
            <span>Mi costo</span>
            <span className="font-bold">{formatoPesos(totales.inversion)}</span>
          </p>
          <p className="flex justify-between text-emerald-300">
            <span>Mi ganancia</span>
            <span className="text-lg font-black">{formatoPesos(ganancia)}</span>
          </p>
          <p className="flex justify-between text-slate-300">
            <span>Margen sobre costo</span>
            <span className="font-bold">{pct(ganancia, totales.inversion)}</span>
          </p>
          {sinCosto > 0 && (
            <p className="text-xs font-semibold text-amber-300">{sinCosto} producto(s) sin tu costo cargado.</p>
          )}
          {editable ? (
            <div className="grid gap-2 pt-3">
              <button type="button" disabled={pending || activas.length === 0} className={`${est.primario} min-h-14 text-base`} onClick={() => guardar(true)}>
                {pending ? "Guardando…" : "Procesar pedido"}
              </button>
              <p className="text-center text-xs text-slate-400">
                Suma las unidades al stock del local y emite el comprobante de entrega.
              </p>
              {pedido.estado === "armado" && (
                <button type="button" disabled={pending} className={est.boton} onClick={() => guardar(false)}>
                  Guardar borrador
                </button>
              )}
            </div>
          ) : (
            <div className="grid gap-2 pt-3">
              <p className="text-center font-bold text-emerald-300">✓ Pedido procesado</p>
              {pedidoProcesado(pedido) && (
                <a href={`/caja/comprobante-entrega/${pedido.id}`} target="_blank" rel="noreferrer" className={`${est.primario} text-center`}>
                  🧾 Ver comprobante
                </a>
              )}
            </div>
          )}
        </div>
      </aside>
    </>
  );
}

type FilaCosto = { costo: string; recargo: string };

export function CostosOperadorPanel({
  productos,
  proveedores,
  costos,
  etiqueta,
  onVolver,
}: {
  productos: ProductoCaja[];
  proveedores: Proveedor[];
  costos: CostosOperador;
  etiqueta: Record<string, string>;
  onVolver: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [aviso, setAviso] = useState<{ ok?: string; error?: string } | null>(null);
  const [general, setGeneral] = useState(String(costos.recargoGeneral));
  const [cambios, setCambios] = useState<Record<string, FilaCosto>>({});
  const [q, setQ] = useState("");
  const [seccion, setSeccion] = useState("");
  const [limite, setLimite] = useState(60);
  const secciones = useMemo(
    () => [...new Set(productos.map((p) => p.seccion))].sort((a, b) => (etiqueta[a] ?? a).localeCompare(etiqueta[b] ?? b, "es")),
    [productos, etiqueta],
  );
  const lista = useMemo(() => {
    const t = norm(q.trim());
    return productos.filter(
      (p) =>
        (!seccion || p.seccion === seccion) &&
        (!t || norm(p.nombre).includes(t) || norm(p.codigo).includes(t) || (p.codigosBarra ?? []).some((c) => norm(c).includes(t))),
    );
  }, [productos, q, seccion]);

  function filaDe(id: string): FilaCosto {
    if (cambios[id]) return cambios[id];
    const c = costos.productos[id];
    return { costo: c?.costo ? String(c.costo) : "", recargo: c?.recargo != null ? String(c.recargo) : "" };
  }

  function editar(id: string, parcial: Partial<FilaCosto>) {
    const actual = filaDe(id);
    setCambios((prev) => ({ ...prev, [id]: { ...(prev[id] ?? actual), ...parcial } }));
  }

  function guardar() {
    const data = new FormData();
    data.set("recargoGeneral", general || "0");
    data.set(
      "productos",
      JSON.stringify(Object.entries(cambios).map(([id, f]) => ({ id, costo: f.costo || null, recargo: f.recargo === "" ? null : f.recargo }))),
    );
    start(async () => {
      const r = await guardarCostosOperadorCaja(data);
      setAviso(r ?? null);
      if (r?.ok) {
        setCambios({});
        router.refresh();
      }
    });
  }

  const generalNum = Number(general) || 0;
  const proveedorNombre = new Map(proveedores.map((p) => [p.id, p.nombre]));

  return (
    <section className={`${est.fondo} min-h-full px-4 py-6`}>
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className={est.kicker}>Operador central</p>
            <h2 className="font-display text-3xl font-bold">Costos y recargos</h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-400">
              Configurá lo que te cuesta cada producto y tu recargo. El local solo ve el precio final como su costo.
            </p>
          </div>
          <button type="button" className={est.boton} onClick={onVolver}>
            Volver
          </button>
        </div>

        <div className={`${est.panel} sticky top-2 z-10 mt-4 flex flex-wrap items-end gap-3 p-3 shadow-xl`}>
          <label className="text-xs font-bold text-slate-300">
            Recargo general %
            <input value={general} inputMode="decimal" onChange={(e) => setGeneral(porcentaje(e.target.value))} className={`${est.campo} mt-1 w-28`} />
          </label>
          <label className="min-w-[12rem] flex-1 text-xs font-bold text-slate-300">
            Buscar
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre, código o barra" className={`${est.campo} mt-1`} />
          </label>
          <label className="text-xs font-bold text-slate-300">
            Sección
            <select value={seccion} onChange={(e) => setSeccion(e.target.value)} className={`${est.campo} mt-1`}>
              <option value="">Todas</option>
              {secciones.map((s) => (
                <option key={s} value={s}>
                  {etiqueta[s] ?? s}
                </option>
              ))}
            </select>
          </label>
          <button type="button" disabled={pending} className={est.primario} onClick={guardar}>
            {pending ? "Guardando…" : `Guardar${Object.keys(cambios).length ? ` (${Object.keys(cambios).length})` : ""}`}
          </button>
          {aviso && (
            <p className={`w-full text-sm font-bold ${aviso.error ? "text-rose-300" : "text-emerald-300"}`}>
              {aviso.error || aviso.ok}
            </p>
          )}
        </div>

        <div className={`${est.panel} mt-4 overflow-x-auto`}>
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-[#1e2a55] text-xs uppercase text-slate-300">
              <tr>
                <th className="px-3 py-2">Producto</th>
                <th className="w-32 px-2 py-2">Mi costo</th>
                <th className="w-28 px-2 py-2">Recargo %</th>
                <th className="px-2 py-2 text-right">Precio al local</th>
                <th className="px-3 py-2 text-right">Ganancia</th>
              </tr>
            </thead>
            <tbody>
              {lista.slice(0, limite).map((p) => {
                const f = filaDe(p.id);
                const costo = Number(f.costo) || 0;
                const recargo = f.recargo === "" ? generalNum : Number(f.recargo) || 0;
                const reventa = costo ? precioConRecargo(costo, recargo) : 0;
                return (
                  <tr key={p.id} className="border-t border-indigo-400/10">
                    <td className="px-3 py-2">
                      <span className="font-bold">{nombreVitrina(p.nombre)}</span>
                      <span className="block text-xs text-slate-400">
                        {p.codigo} · {proveedorNombre.get(p.proveedorId) ?? "Sin proveedor"}
                      </span>
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        aria-label={`Mi costo de ${p.nombre}`}
                        inputMode="numeric"
                        value={textoMonto(f.costo)}
                        onChange={(e) => editar(p.id, { costo: digitosMonto(e.target.value) })}
                        className={est.campo}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        aria-label={`Recargo de ${p.nombre}`}
                        inputMode="decimal"
                        value={f.recargo}
                        placeholder={String(generalNum)}
                        onChange={(e) => editar(p.id, { recargo: porcentaje(e.target.value) })}
                        className={est.campo}
                      />
                    </td>
                    <td className="px-2 py-2 text-right font-black text-cyan-200">{costo ? formatoPesos(reventa) : "—"}</td>
                    <td className="px-3 py-2 text-right font-bold text-emerald-300">{costo ? formatoPesos(reventa - costo) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {lista.length > limite && (
          <button type="button" className={`${est.boton} mt-3`} onClick={() => setLimite((n) => n + 60)}>
            Ver más ({lista.length - limite})
          </button>
        )}
      </div>
    </section>
  );
}
