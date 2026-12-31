"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  actualizarFranquiciaCaja,
  crearFranquiciaCaja,
  guardarRecepcionFranquiciaCaja,
  guardarAumentoStockLocalCaja,
  pedirMercaderiaFranquicia,
  recepcionarPedidoFranquiciaCaja,
} from "@/app/acciones/franquicia";
import type { FranquiciaLocal } from "@/lib/franquicias";
import { caja } from "@/components/caja-estilo";
import type { ProductoCaja } from "@/components/CajaPanel";
import { digitosMonto, formatoPesos, nombreVitrina, textoMonto } from "@/lib/format";
import {
  enviadoLineaFranquicia,
  etiquetaEstadoPedidoFranquicia,
  numeroComprobanteFranquicia,
  pedidoProcesado,
  recibidoLineaFranquicia,
  totalPedidoFranquicia,
  type PedidoFranquicia,
} from "@/lib/pedidos-franquicia-modelo";
import { ComprobanteEntrega } from "@/components/ComprobanteEntrega";

type ProductoPedido = {
  id: string;
  codigo: string;
  nombre: string;
  seccion: string;
  stock: number | null;
  stockMinimo?: number | null;
  proveedorId?: string;
  /** Costo de compra del catálogo (si el rol lo ve). */
  costo?: number | null;
  /** Precio que el operador central asignó a la franquicia (costo para el local). */
  precioOperador?: number | null;
  codigosBarra?: string[];
  /** Foto del producto si está cargada. */
  imagen?: string;
};

function precioCostoPedido(p: ProductoPedido) {
  if (typeof p.precioOperador === "number" && p.precioOperador > 0) return p.precioOperador;
  if (typeof p.costo === "number" && p.costo > 0) return p.costo;
  return null;
}

function norm(texto: string) {
  return texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
}

function stockDe(p: ProductoPedido) {
  return typeof p.stock === "number" ? p.stock : 0;
}

/** Amarillo: por debajo del mínimo, pero con stock > 0. */
function bajoMinimo(p: ProductoPedido) {
  const stock = stockDe(p);
  const min = typeof p.stockMinimo === "number" ? p.stockMinimo : null;
  if (min == null) return false;
  return stock > 0 && stock < min;
}

function sinStock(p: ProductoPedido) {
  return stockDe(p) <= 0;
}

/** Verde: stock igual o superior al mínimo. */
function okMinimo(p: ProductoPedido) {
  const stock = stockDe(p);
  const min = typeof p.stockMinimo === "number" ? p.stockMinimo : null;
  if (stock <= 0) return false;
  if (min == null) return true;
  return stock >= min;
}

function fondoStockPedido(p: ProductoPedido) {
  if (sinStock(p)) return "bg-red-50";
  if (bajoMinimo(p)) return "bg-[#FFF6C8]";
  if (okMinimo(p)) return "bg-emerald-50";
  return "bg-white";
}

export function PedidoFranquiciaPanel({
  productos,
  etiqueta,
  pedidos,
  onVolver,
}: {
  productos: ProductoPedido[];
  etiqueta: Record<string, string>;
  pedidos: PedidoFranquicia[];
  onVolver: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [aviso, setAviso] = useState("");
  const [cantidades, setCantidades] = useState<Record<string, string>>({});
  const [grupo, setGrupo] = useState("");
  const [buscar, setBuscar] = useState("");
  const [soloBajos, setSoloBajos] = useState(false);

  const grupos = useMemo(() => {
    const claves = new Set(productos.map((p) => p.seccion));
    return [...claves]
      .map((clave) => ({ clave, etiqueta: etiqueta[clave] ?? clave }))
      .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, "es"));
  }, [productos, etiqueta]);

  const lista = useMemo(() => {
    const q = norm(buscar.trim());
    return productos
      .filter((p) => !grupo || p.seccion === grupo)
      .filter((p) => !soloBajos || sinStock(p) || bajoMinimo(p))
      .filter((p) => {
        if (!q) return true;
        const barras = (p.codigosBarra || []).join(" ");
        return (
          norm(p.nombre).includes(q) ||
          norm(p.codigo).includes(q) ||
          norm(barras).includes(q)
        );
      })
      .sort((a, b) => {
        const sa = (etiqueta[a.seccion] ?? a.seccion).localeCompare(etiqueta[b.seccion] ?? b.seccion, "es");
        if (sa !== 0) return sa;
        const prioridad = (p: ProductoPedido) => (sinStock(p) ? 0 : bajoMinimo(p) ? 1 : 2);
        const pa = prioridad(a);
        const pb = prioridad(b);
        if (pa !== pb) return pa - pb;
        return nombreVitrina(a.nombre).localeCompare(nombreVitrina(b.nombre), "es");
      });
  }, [productos, grupo, soloBajos, buscar, etiqueta]);

  const ticket = useMemo(() => {
    return Object.entries(cantidades)
      .map(([productoId, cantidad]) => {
        const producto = productos.find((p) => p.id === productoId);
        const cant = Number(cantidad) || 0;
        if (!producto || cant <= 0) return null;
        const precio = precioCostoPedido(producto) ?? 0;
        return {
          producto,
          cantidad: cant,
          precio,
          subtotal: precio > 0 ? precio * cant : 0,
        };
      })
      .filter(Boolean) as {
      producto: ProductoPedido;
      cantidad: number;
      precio: number;
      subtotal: number;
    }[];
  }, [cantidades, productos]);

  const totalTicket = ticket.reduce((s, l) => s + l.subtotal, 0);
  const unidadesTicket = ticket.reduce((s, l) => s + l.cantidad, 0);
  const bajosCount = productos.filter((p) => sinStock(p) || bajoMinimo(p)).length;

  function setCantidad(id: string, valor: string) {
    setCantidades((prev) => ({ ...prev, [id]: valor.replace(/\D/g, "") }));
  }

  function pedirFaltantes() {
    const next: Record<string, string> = { ...cantidades };
    let cargados = 0;
    for (const p of productos) {
      if (!sinStock(p) && !bajoMinimo(p)) continue;
      const stock = stockDe(p);
      const min = typeof p.stockMinimo === "number" ? p.stockMinimo : 0;
      const falta = Math.max(0, min - stock);
      if (falta > 0) {
        next[p.id] = String(falta);
        cargados += 1;
      }
    }
    setCantidades(next);
    setSoloBajos(true);
    setAviso(`Se cargaron las faltas hasta el mínimo (${cargados} de ${bajosCount} en rojo/amarillo).`);
  }

  function enviar() {
    const lineas = ticket.map((l) => ({
      productoId: l.producto.id,
      cantidad: l.cantidad,
    }));
    if (lineas.length === 0) {
      setAviso("Cargá al menos una cantidad para armar el ticket.");
      return;
    }
    const data = new FormData();
    data.set("lineas", JSON.stringify(lineas));
    setAviso("");
    start(async () => {
      const r = await pedirMercaderiaFranquicia(data);
      setAviso(r?.ok || r?.error || "");
      if (r?.ok) {
        setCantidades({});
        router.refresh();
      }
    });
  }

  return (
    <section className="mx-auto max-w-7xl px-4 py-6">
      <p className={caja.kicker}>📦 Pedidos de mercadería</p>
      <h2 className="font-display text-3xl font-bold">Pedido al proveedor</h2>
      <p className="mt-2 max-w-2xl text-sm text-neutral-600">
        Productos con stock actual y mínimo, agrupados por categoría. Elegí cuánto pedir y envialo al operador central.
        Cuando lo procese, la mercadería se suma sola a tu stock y queda el comprobante de entrega.
      </p>
      {aviso && <p className="mt-3 text-sm font-bold">{aviso}</p>}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <input
          value={buscar}
          onChange={(e) => setBuscar(e.target.value)}
          placeholder="Buscar código, nombre o barra…"
          className={`${caja.campo} min-w-[14rem] flex-1`}
        />
        <label className="flex items-center gap-2 rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm font-bold">
          <input
            type="checkbox"
            checked={soloBajos}
            onChange={(e) => setSoloBajos(e.target.checked)}
            className="h-4 w-4 accent-neutral-800"
          />
          Solo bajo mínimo ({bajosCount})
        </label>
        <button type="button" className={caja.boton} onClick={pedirFaltantes}>
          Pedir faltantes
        </button>
      </div>

      <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          className={`${caja.chip} ${grupo === "" ? caja.chipActivo : caja.chipIdle}`}
          onClick={() => setGrupo("")}
        >
          Todas
        </button>
        {grupos.map((g) => (
          <button
            key={g.clave}
            type="button"
            className={`${caja.chip} ${grupo === g.clave ? caja.chipActivo : caja.chipIdle}`}
            onClick={() => setGrupo(g.clave)}
          >
            {g.etiqueta}
          </button>
        ))}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <ul className="max-h-[32rem] overflow-auto rounded-2xl border border-neutral-200 bg-white">
          {/* Fila fina: código | nombre | foto | stock | mínimo | costo | pedir */}
          {lista.length === 0 && (
            <li className="px-3 py-8 text-center text-sm font-semibold text-neutral-500">
              No hay productos con ese filtro.
            </li>
          )}
          <li className="sticky top-0 z-[1] min-w-[40rem] grid grid-cols-[5.5rem_minmax(8rem,1.4fr)_1.75rem_3.25rem_3.25rem_5rem_3.75rem] items-center gap-1.5 border-b border-neutral-200 bg-neutral-100 px-2 py-1.5 text-[10px] font-black uppercase tracking-wide text-neutral-600">
            <span>Código</span>
            <span>Artículo</span>
            <span className="text-center">Foto</span>
            <span className="text-right">Stock</span>
            <span className="text-right">Mín.</span>
            <span className="text-right">Costo</span>
            <span className="text-right">Pedir</span>
          </li>
          {lista.map((p, i) => {
            const stock = stockDe(p);
            const min = typeof p.stockMinimo === "number" ? p.stockMinimo : null;
            const costo = precioCostoPedido(p);
            const foto = p.imagen?.trim() || "";
            const seccionAnt = i > 0 ? lista[i - 1].seccion : "";
            const mostrarGrupo = !grupo && p.seccion !== seccionAnt;
            return (
              <li key={p.id} className="min-w-[40rem] border-b border-neutral-100 last:border-0">
                {mostrarGrupo && (
                  <p className="sticky top-7 z-[1] border-b border-movipack/15 bg-movipack/10 px-2 py-1 text-[10px] font-black uppercase tracking-wide text-movipack">
                    {etiqueta[p.seccion] ?? p.seccion}
                  </p>
                )}
                <div
                  className={`grid grid-cols-[5.5rem_minmax(8rem,1.4fr)_1.75rem_3.25rem_3.25rem_5rem_3.75rem] items-center gap-1.5 px-2 py-0.5 text-xs leading-none ${fondoStockPedido(p)}`}
                >
                  <p className="truncate font-semibold text-neutral-700" title={p.codigo}>
                    {p.codigo}
                  </p>
                  <p className="min-w-0 truncate font-bold text-neutral-900" title={nombreVitrina(p.nombre)}>
                    {nombreVitrina(p.nombre)}
                  </p>
                  <div className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-md border border-neutral-200/80 bg-white/70 shadow-sm">
                    {foto ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={foto} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <span className="text-[9px] font-bold text-neutral-300">·</span>
                    )}
                  </div>
                  <p className="text-right font-bold text-neutral-900 tabular-nums">{stock}</p>
                  <p className="text-right font-bold text-neutral-900 tabular-nums">{min == null ? "—" : min}</p>
                  <p className="text-right font-bold text-neutral-900 tabular-nums">
                    {costo != null ? formatoPesos(costo) : "—"}
                  </p>
                  <input
                    inputMode="numeric"
                    value={cantidades[p.id] ?? ""}
                    onChange={(e) => setCantidad(p.id, e.target.value)}
                    placeholder="0"
                    aria-label={`Cantidad a pedir ${p.nombre}`}
                    className={`${caja.campo} h-7 w-full rounded-lg px-1 py-0 text-center text-xs font-bold`}
                  />
                </div>
              </li>
            );
          })}
        </ul>

        <aside className="h-fit rounded-2xl border-2 border-movipack/30 bg-white p-4 shadow-md shadow-movipack/10">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-movipack">
            Desglose del pedido
          </p>
          <p className="mt-1 font-display text-2xl font-bold text-neutral-900">
            {unidadesTicket} u. · {formatoPesos(totalTicket)}
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            Subtotal estimado con precios del operador. Si falta precio, esa línea suma $0 hasta que él cotice.
          </p>
          <ul className="mt-3 max-h-64 space-y-2 overflow-auto text-sm">
            {ticket.length === 0 && (
              <li className="text-neutral-500">Todavía no cargaste cantidades.</li>
            )}
            {ticket.map((l) => (
              <li key={l.producto.id} className="flex justify-between gap-2 border-b border-neutral-100 pb-2">
                <span>
                  <span className="font-bold">
                    {l.cantidad} × {nombreVitrina(l.producto.nombre)}
                  </span>
                  <span className="block text-xs text-neutral-500">
                    {l.producto.codigo}
                    {l.precio > 0 ? ` · ${formatoPesos(l.precio)} c/u` : ""}
                  </span>
                </span>
                <span className="shrink-0 font-semibold text-movipack">
                  {l.precio > 0 ? formatoPesos(l.subtotal) : "—"}
                </span>
              </li>
            ))}
          </ul>
          {ticket.length > 0 && (
            <p className="mt-3 flex justify-between border-t border-neutral-200 pt-2 text-sm font-black">
              <span>Total</span>
              <span className="text-movipack">{formatoPesos(totalTicket)}</span>
            </p>
          )}
          <div className="mt-4 flex flex-col gap-2">
            <button type="button" disabled={pending || ticket.length === 0} className={caja.primarioAlto} onClick={enviar}>
              {pending ? "Enviando…" : "📦 Enviar pedido al operador"}
            </button>
            <button type="button" className={caja.boton} onClick={onVolver}>
              Volver
            </button>
          </div>
        </aside>
      </div>

      {pedidos.length > 0 && (
        <>
          <h3 className="mt-8 font-display text-xl font-bold">Pedidos enviados</h3>
          <ul className="mt-2 space-y-2 text-sm">
            {pedidos.slice(0, 8).map((p) => (
              <li key={p.id} className="rounded-2xl border border-neutral-200 bg-white px-3 py-2">
                <p className="font-bold">
                  Pedido {p.numero} ·{" "}
                  {etiquetaEstadoPedidoFranquicia(p.estado)}
                  {p.estado === "armado" ? " · esperando al operador" : ` · ${formatoPesos(totalPedidoFranquicia(p))}`}
                </p>
                <p className="text-neutral-600">
                  {p.estado === "armado"
                    ? p.lineas.map((l) => `${l.cantidad} ${l.nombre}`).join(" · ")
                    : p.lineas
                        .map((l) => {
                          const enviado = enviadoLineaFranquicia(l, p.estado);
                          return enviado > 0
                            ? `${enviado} ${l.nombre} · ${formatoPesos(l.precioFranquicia ?? 0)}`
                            : `${l.nombre} (no enviado)`;
                        })
                        .join(" · ")}
                </p>
                {pedidoProcesado(p) && (
                  <a
                    href={`/caja/comprobante-entrega/${p.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-block text-xs font-bold text-movipack underline"
                  >
                    🧾 Comprobante {numeroComprobanteFranquicia(p)}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function AdminFranquicias({
  pedidos,
  locales = [],
  aumentoPorLocal = {},
  onVolver,
  onPedidos,
}: {
  pedidos: PedidoFranquicia[];
  locales?: FranquiciaLocal[];
  aumentoPorLocal?: Record<string, { usuarioId: string; nombre: string; permitido: boolean }>;
  onVolver: () => void;
  onPedidos?: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [aviso, setAviso] = useState("");
  const [editando, setEditando] = useState<string | null>(null);

  return (
    <section className="mx-auto max-w-5xl px-4 py-6">
      <p className={caja.kicker}>Operador central</p>
      <h2 className="font-display text-3xl font-bold">Otros locales</h2>
      <p className="mt-2 text-sm text-neutral-600">
        Acá cargás locales nuevos, editás datos y los activás o pausás.
      </p>
      <form
        className="mt-4 grid gap-2 rounded-2xl border border-neutral-200 bg-white p-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const data = new FormData(form);
          setAviso("");
          start(async () => {
            const r = await crearFranquiciaCaja(data);
            setAviso(r?.ok || r?.error || "");
            if (r?.ok) {
              form.reset();
              router.refresh();
            }
          });
        }}
      >
        <label className="text-sm font-bold">Nombre de la franquicia<input name="nombre" required className={`${caja.campo} mt-1`} /></label>
        <label className="text-sm font-bold">Titular<input name="titular" required className={`${caja.campo} mt-1`} /></label>
        <label className="text-sm font-bold">Dirección<input name="direccion" className={`${caja.campo} mt-1`} /></label>
        <label className="text-sm font-bold">Teléfono<input name="telefono" className={`${caja.campo} mt-1`} /></label>
        <label className="text-sm font-bold">Mail<input name="email" className={`${caja.campo} mt-1`} /></label>
        <label className="text-sm font-bold">Clave de ingreso<input name="pin" required className={`${caja.campo} mt-1`} /></label>
        <button type="submit" disabled={pending} className={`${caja.primario} sm:col-span-2`}>
          Cargar franquicia
        </button>
      </form>
      <ul className="mt-4 space-y-2">
        {locales.length === 0 && <li className="text-sm">Todavía no hay franquicias cargadas.</li>}
        {locales.map((local) => (
          <li key={local.id} className="rounded-2xl border border-neutral-200 bg-white px-3 py-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <span className="font-black">{local.nombre}</span>
                {local.casa && <span className="ml-2 text-xs font-bold uppercase text-neutral-500">Actual</span>}
                <span className="block text-neutral-600">{local.titular} · {local.direccion || "Sin dirección"}</span>
              </span>
              <span className="flex flex-wrap gap-2">
                <button type="button" className={caja.boton} onClick={() => setEditando(editando === local.id ? null : local.id)}>
                  Modificar
                </button>
                {!local.casa && (
                  <button
                    type="button"
                    className={caja.boton}
                    onClick={() => {
                      const data = new FormData();
                      data.set("id", local.id);
                      data.set("recibe", local.recibePedidos ? "0" : "1");
                      start(async () => {
                        const r = await guardarRecepcionFranquiciaCaja(data);
                        setAviso(r?.ok || r?.error || "");
                        if (r?.ok) router.refresh();
                      });
                    }}
                  >
                    {local.recibePedidos ? "Recibe pedidos" : "Pedidos en pausa"}
                  </button>
                )}
              </span>
            </div>
            {aumentoPorLocal[local.id] && (
              <label className="mt-2 flex items-center gap-2 text-xs font-bold">
                <input
                  type="checkbox"
                  checked={aumentoPorLocal[local.id].permitido}
                  disabled={pending}
                  onChange={(e) => {
                    const data = new FormData();
                    data.set("id", aumentoPorLocal[local.id].usuarioId);
                    data.set("permitir", e.target.checked ? "1" : "0");
                    start(async () => {
                      const r = await guardarAumentoStockLocalCaja(data);
                      setAviso(r?.ok || r?.error || "");
                      if (r?.ok) router.refresh();
                    });
                  }}
                />
                {aumentoPorLocal[local.id].nombre} puede aumentar stock, costos y precios de venta
              </label>
            )}
            {editando === local.id && (
              <form
                className="mt-3 grid gap-2 sm:grid-cols-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  data.set("id", local.id);
                  start(async () => {
                    const r = await actualizarFranquiciaCaja(data);
                    setAviso(r?.ok || r?.error || "");
                    if (r?.ok) {
                      setEditando(null);
                      router.refresh();
                    }
                  });
                }}
              >
                <label className="text-xs font-bold">Nombre<input name="nombre" defaultValue={local.nombre} required className={`${caja.campo} mt-1`} /></label>
                <label className="text-xs font-bold">Titular<input name="titular" defaultValue={local.titular} className={`${caja.campo} mt-1`} /></label>
                <label className="text-xs font-bold">Dirección<input name="direccion" defaultValue={local.direccion} className={`${caja.campo} mt-1`} /></label>
                <label className="text-xs font-bold">Teléfono<input name="telefono" defaultValue={local.telefono} className={`${caja.campo} mt-1`} /></label>
                <button type="submit" disabled={pending} className={`${caja.primario} sm:col-span-2`}>
                  Guardar cambios
                </button>
              </form>
            )}
          </li>
        ))}
      </ul>
      {aviso && <p className="mt-3 text-sm font-bold">{aviso}</p>}
      {onPedidos && (
        <button type="button" className={`${caja.primario} mt-8 mr-2`} onClick={onPedidos}>
          Ver pedidos de los locales ({pedidos.length})
        </button>
      )}
      <button type="button" className={`${caja.boton} mt-6`} onClick={onVolver}>
        Volver
      </button>
    </section>
  );
}

function fechaPedidoFranquicia(iso: string) {
  return new Intl.DateTimeFormat("es-AR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(iso));
}

/** Entrada de stock de franquicia: solo contra pedidos al operador (sin comprobante nuevo). */
export function EntradaRecepcionFranquicia({
  pedidos,
  productos,
  onVolver,
}: {
  pedidos: PedidoFranquicia[];
  productos: ProductoCaja[];
  onVolver: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [aviso, setAviso] = useState("");
  const [pedidoId, setPedidoId] = useState("");
  const [recibidos, setRecibidos] = useState<Record<string, string>>({});
  const [preciosVenta, setPreciosVenta] = useState<Record<string, string>>({});

  const pedidosLocal = useMemo(
    () => [...pedidos].sort((a, b) => b.numero - a.numero),
    [pedidos],
  );
  const pedido = pedidosLocal.find((p) => p.id === pedidoId) ?? null;
  const cerrado =
    pedido != null && (pedido.estado === "recibido" || pedido.estado === "entregado");

  function abrir(p: PedidoFranquicia) {
    setAviso("");
    setPedidoId(p.id);
    const nextRec: Record<string, string> = {};
    const nextPre: Record<string, string> = {};
    for (const l of p.lineas) {
      const ya = recibidoLineaFranquicia(l, p.estado);
      nextRec[l.productoId] = String(ya > 0 ? ya : enviadoLineaFranquicia(l, p.estado));
      const prod = productos.find((x) => x.id === l.productoId);
      nextPre[l.productoId] = String(prod?.precio ?? "");
    }
    setRecibidos(nextRec);
    setPreciosVenta(nextPre);
  }

  function confirmar() {
    if (!pedido || cerrado) return;
    const data = new FormData();
    data.set("id", pedido.id);
    data.set(
      "lineas",
      JSON.stringify(
        pedido.lineas.filter((l) => enviadoLineaFranquicia(l, pedido.estado) > 0).map((l) => ({
          productoId: l.productoId,
          recibido: Number(recibidos[l.productoId] ?? 0) || 0,
          precioVenta: Number(digitosMonto(preciosVenta[l.productoId] ?? "0")) || 0,
        })),
      ),
    );
    setAviso("");
    start(async () => {
      const r = await recepcionarPedidoFranquiciaCaja(data);
      setAviso(r?.ok || r?.error || "");
      if (r?.ok) {
        setPedidoId("");
        router.refresh();
      }
    });
  }

  if (pedido) {
    return (
      <section className="mx-auto max-w-5xl px-4 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className={caja.kicker}>Entrada de stock</p>
            <h2 className="font-display text-3xl font-bold">
              Pedido {pedido.numero} · {etiquetaEstadoPedidoFranquicia(pedido.estado)}
            </h2>
            <p className="mt-2 max-w-3xl text-sm text-neutral-600">
              {cerrado
                ? "Esta mercadería ya se sumó a tu stock. Si querés ajustar el precio de venta, hacelo desde Productos."
                : "Revisá el pedido y sus costos."}
            </p>
          </div>
          <button type="button" className={caja.boton} onClick={() => setPedidoId("")}>
            Volver a pedidos
          </button>
        </div>
        {aviso && <p className="mt-3 text-sm font-bold">{aviso}</p>}
        {pedido.estado === "armado" && (
          <p className={`${caja.nota} mt-3`}>
            El operador central todavía no procesó este pedido. Cuando lo haga, el stock se suma solo.
          </p>
        )}
        {cerrado && (
          <div className="mt-4">
            <ComprobanteEntrega pedido={pedido} />
          </div>
        )}
        <ul className="mt-4 max-h-[36rem] space-y-2 overflow-auto">
          {pedido.lineas.map((l) => {
            const pedida = pedido.estado === "armado" ? l.cantidad : enviadoLineaFranquicia(l, pedido.estado);
            if (pedida < 1) {
              return (
                <li key={l.productoId} className="rounded-2xl border border-dashed border-neutral-300 bg-neutral-50 px-3 py-2 text-sm text-neutral-500">
                  <span className="font-bold">{l.codigo} · {nombreVitrina(l.nombre)}</span> · Pediste {l.cantidad} y no se envió.
                </li>
              );
            }
            const ya = recibidoLineaFranquicia(l, pedido.estado);
            const recibida = Number(recibidos[l.productoId] ?? ya) || 0;
            const costo = typeof l.precioFranquicia === "number" ? l.precioFranquicia : null;
            const venta = Number(digitosMonto(preciosVenta[l.productoId] ?? "0")) || 0;
            const ganancia = costo != null && venta > 0 ? venta - costo : null;
            const pct =
              costo != null && costo > 0 && ganancia != null
                ? Math.round((ganancia / costo) * 1000) / 10
                : null;
            const dif = recibida - pedida;
            const fondo =
              dif === 0
                ? "bg-emerald-50/80"
                : dif < 0
                  ? "bg-[#FFF6C8]"
                  : "bg-sky-50";
            return (
              <li
                key={l.productoId}
                className={`rounded-2xl border border-neutral-200 px-3 py-2 ${fondo}`}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="min-w-0 font-bold text-neutral-900">
                    <span className="text-neutral-500">{l.codigo}</span> · {nombreVitrina(l.nombre)}
                  </p>
                  <p className="text-xs font-bold text-neutral-600">
                    {pedido.estado === "armado" ? `Pedido ${pedida}` : `Enviado ${pedida} (pediste ${l.cantidad})`}
                    {ya > 0 ? ` · ya entraron ${ya}` : ""}
                    {dif !== 0 ? (
                      <span className={dif < 0 ? " text-amber-800" : " text-sky-800"}>
                        {" "}
                        · {dif < 0 ? `faltan ${-dif}` : `sobran ${dif}`}
                      </span>
                    ) : (
                      <span className=" text-emerald-800"> · completo</span>
                    )}
                  </p>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
                  <label className="text-[11px] font-black uppercase tracking-wide text-neutral-500">
                    Recibido
                    <input
                      inputMode="numeric"
                      disabled={cerrado || pedido.estado === "armado"}
                      value={recibidos[l.productoId] ?? ""}
                      onChange={(e) => {
                        const valor = e.target.value.replace(/\D/g, "");
                        setRecibidos((prev) => ({
                          ...prev,
                          [l.productoId]: Number(valor) > pedida ? String(pedida) : valor,
                        }));
                      }}
                      className={`${caja.campo} mt-1 h-9 py-1 text-center font-bold`}
                    />
                  </label>
                  <label className="text-[11px] font-black uppercase tracking-wide text-neutral-500">
                    Costo
                    <p className={`${caja.campo} mt-1 flex h-9 items-center justify-end bg-neutral-50 py-1 font-bold text-neutral-800`}>
                      {costo != null ? formatoPesos(costo) : "—"}
                    </p>
                  </label>
                  <label className="text-[11px] font-black uppercase tracking-wide text-neutral-500">
                    Precio venta
                    <input
                      inputMode="numeric"
                      disabled={cerrado || pedido.estado === "armado"}
                      value={textoMonto(preciosVenta[l.productoId] ?? "")}
                      onChange={(e) =>
                        setPreciosVenta((prev) => ({
                          ...prev,
                          [l.productoId]: digitosMonto(e.target.value),
                        }))
                      }
                      className={`${caja.campo} mt-1 h-9 py-1 text-right font-bold`}
                    />
                  </label>
                  <label className="text-[11px] font-black uppercase tracking-wide text-neutral-500">
                    Ganancia
                    <p
                      className={`${caja.campo} mt-1 flex h-9 items-center justify-end bg-white/70 py-1 font-bold ${
                        ganancia == null ? "text-neutral-400" : ganancia >= 0 ? "text-emerald-800" : "text-cape"
                      }`}
                    >
                      {ganancia == null ? "—" : formatoPesos(ganancia)}
                    </p>
                  </label>
                  <label className="text-[11px] font-black uppercase tracking-wide text-neutral-500">
                    Margen %
                    <p
                      className={`${caja.campo} mt-1 flex h-9 items-center justify-end bg-white/70 py-1 font-bold ${
                        pct == null ? "text-neutral-400" : pct >= 0 ? "text-emerald-800" : "text-cape"
                      }`}
                    >
                      {pct == null ? "—" : `${pct}%`}
                    </p>
                  </label>
                </div>
              </li>
            );
          })}
        </ul>
        {(pedido.estado === "cotizado" || pedido.estado === "parcial") && (
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={pending}
            className={`${caja.primarioAlto} px-4`}
            onClick={confirmar}
          >
            {pending ? "Guardando…" : "Confirmar entrada al stock"}
          </button>
          <button type="button" className={caja.boton} onClick={() => setPedidoId("")}>
            Cancelar
          </button>
        </div>
        )}
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-5xl px-4 py-6">
      <p className={caja.kicker}>Mercadería</p>
      <h2 className="font-display text-3xl font-bold">Entrada de stock</h2>
      <p className="mt-2 max-w-2xl text-sm text-neutral-600">
        Cuando el operador central procesa tu pedido, las unidades entran solas a tu stock y acá queda el comprobante de
        entrega.
      </p>
      {aviso && <p className="mt-3 text-sm font-bold">{aviso}</p>}
      <ul className="mt-4 space-y-2">
        {pedidosLocal.length === 0 && (
          <li className="rounded-2xl border border-dashed border-neutral-300 bg-white px-4 py-8 text-center text-sm font-semibold text-neutral-500">
            Todavía no enviaste pedidos al operador.
          </li>
        )}
        {pedidosLocal.map((p) => {
          const estado = etiquetaEstadoPedidoFranquicia(p.estado);
          const unidades = p.lineas.reduce(
            (s, l) => s + (p.estado === "armado" ? l.cantidad : enviadoLineaFranquicia(l, p.estado)),
            0,
          );
          const badge =
            estado === "Entregado"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : estado === "Falta entregar"
                ? "border-sky-200 bg-sky-50 text-sky-900"
              : estado === "Parcial"
                ? "border-amber-200 bg-amber-50 text-amber-900"
                : "border-neutral-200 bg-neutral-50 text-neutral-800";
          return (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => abrir(p)}
                className="flex w-full flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-left shadow-sm transition hover:border-movipack/40"
              >
                <span>
                  <span className="block font-display text-xl font-bold">Pedido {p.numero}</span>
                  <span className="mt-0.5 block text-xs font-semibold text-neutral-500">
                    {fechaPedidoFranquicia(p.creadoEn)} · {unidades} u. · {p.lineas.length} artículos
                    {pedidoProcesado(p) ? ` · ${numeroComprobanteFranquicia(p)} · ${formatoPesos(totalPedidoFranquicia(p))}` : ""}
                  </span>
                </span>
                <span className={`rounded-full border px-3 py-1 text-xs font-black uppercase tracking-wide ${badge}`}>
                  {estado}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <button type="button" className={`${caja.boton} mt-8`} onClick={onVolver}>
        Volver
      </button>
    </section>
  );
}
