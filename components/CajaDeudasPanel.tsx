"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { adminPagoParcial } from "@/app/acciones/cuenta-admin";
import { anularVenta, devolverVenta } from "@/app/acciones/caja";
import { caja } from "@/components/caja-estilo";
import type { DeudaCaja } from "@/components/CajaDeposito";
import type { VentaCaja } from "@/lib/caja";
import { digitosMonto, formatoPesos, nombreVitrina, textoMonto } from "@/lib/format";
import type { ResumenCliente, TicketDeuda } from "@/types/cuenta";

function totalDeuda(d: { debe: number; interes?: number }) {
  return d.debe + (d.interes || 0);
}

/** Cobro rápido: imputa el importe a las deudas (FIFO) o a un comprobante. */
export function PopupCobroRapidoDeuda({
  deuda,
  clienteId,
  onCerrar,
  onOk,
}: {
  deuda: DeudaCaja;
  clienteId: string;
  onCerrar: () => void;
  onOk: (mensaje: string) => void;
}) {
  const total = totalDeuda(deuda);
  const [monto, setMonto] = useState(String(deuda.debe));
  const [ticketId, setTicketId] = useState("");
  const [nota, setNota] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  function cobrar(auto = true) {
    const data = new FormData();
    data.set("clienteId", clienteId);
    if (!auto && ticketId) data.set("ticketId", ticketId);
    data.set("monto", monto);
    data.set("nota", nota || (auto ? "Imputación automática en caja" : "Cobro en caja"));
    data.set("medio", "caja");
    setError("");
    start(async () => {
      const r = await adminPagoParcial(data);
      if (r?.error) {
        setError(r.error);
        return;
      }
      onOk(r?.ok || "Cobro registrado.");
    });
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center bg-black/50 p-4 pt-14">
      <div className={`${caja.popup} max-w-md`}>
        <p className={caja.kicker}>Cobro rápido</p>
        <h3 className="font-display text-2xl font-bold">{deuda.nombre}</h3>
        <p className="mt-1 text-sm text-neutral-600">
          Debe {formatoPesos(total)}. El importe se imputa solo a las deudas más viejas, o a un comprobante si lo elegís.
        </p>

        {deuda.tickets.length > 0 && (
          <ul className="mt-3 max-h-28 space-y-1 overflow-auto rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs">
            {deuda.tickets.map((t) => (
              <li key={t.id || `${t.numero}-${t.fecha}`} className="flex justify-between gap-2">
                <span>
                  {t.numero ? `Fact. ${t.numero}` : "Ticket"} · {t.fecha}
                </span>
                <span className="font-bold">{formatoPesos(t.debe)}</span>
              </li>
            ))}
          </ul>
        )}

        <label className="mt-3 block text-sm font-bold">
          Importe entregado
          <input
            inputMode="numeric"
            value={textoMonto(monto)}
            onChange={(e) => setMonto(digitosMonto(e.target.value))}
            className={`${caja.campo} mt-1`}
            autoFocus
          />
        </label>

        <label className="mt-3 block text-sm font-bold">
          Comprobante (opcional)
          <select value={ticketId} onChange={(e) => setTicketId(e.target.value)} className={`${caja.campo} mt-1`}>
            <option value="">Automático · del más viejo al más nuevo</option>
            {deuda.tickets.map((t) => (
              <option key={t.id || t.numero} value={t.id || ""}>
                {t.numero || "Sin nro"} · {formatoPesos(t.debe)} · {t.fecha}
              </option>
            ))}
          </select>
        </label>

        <label className="mt-3 block text-sm font-bold">
          Nota
          <input
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            placeholder="Efectivo / transferencia…"
            className={`${caja.campo} mt-1`}
          />
        </label>

        {error && <p className={`${caja.avisoErrorPlano} mt-3`}>{error}</p>}

        <div className="mt-4 grid gap-2">
          <button type="button" disabled={pending} className={caja.primario} onClick={() => cobrar(!ticketId)}>
            {pending ? "Imputando…" : ticketId ? "Cobrar ese comprobante" : "Imputar todo el importe"}
          </button>
          <button type="button" className={caja.boton} onClick={onCerrar}>
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
}

function deudaDesdeResumen(r: ResumenCliente): DeudaCaja {
  return {
    clienteId: r.cliente.id,
    nombre: r.cliente.nombre,
    email: r.cliente.email,
    telefono: r.cliente.telefono,
    debe: r.saldoTotal,
    interes: 0,
    semanas: 0,
    tickets: r.ticketsVigentes.map((t) => ({
      id: t.id,
      numero: t.numero ?? "",
      fecha: t.fecha,
      descripcion: t.descripcion,
      debe: t.debe,
    })),
  };
}

function ventaDeTicket(ticket: TicketDeuda, ventas: VentaCaja[], cliente: ResumenCliente["cliente"]) {
  const nro = String(ticket.numero ?? "").trim();
  if (ticket.ventaId) {
    const porVentaId = ventas.find((v) => v.id === ticket.ventaId);
    if (porVentaId) return porVentaId;
  }
  const porId = ventas.find((v) => v.id === ticket.id);
  if (porId) return porId;
  if (nro) {
    const porNro = ventas.find(
      (v) =>
        String(v.numero) === nro &&
        (v.clienteId === cliente.id || !v.clienteId || v.clienteId === ticket.clienteId),
    );
    if (porNro) return porNro;
    const porNroNombre = ventas.find(
      (v) =>
        String(v.numero) === nro &&
        v.cliente.trim().toLowerCase() === cliente.nombre.trim().toLowerCase(),
    );
    if (porNroNombre) return porNroNombre;
    const soloNro = ventas.find((v) => String(v.numero) === nro);
    if (soloNro) return soloNro;
  }
  return null;
}

/** Si no hay venta de caja enlazada, igual mostramos el ticket de deuda en el listado. */
function ventaSinteticaDeTicket(ticket: TicketDeuda, cliente: ResumenCliente["cliente"]): VentaCaja {
  const numero = Number(String(ticket.numero ?? "").replace(/\D/g, "")) || 0;
  return {
    id: ticket.ventaId || `ticket:${ticket.id}`,
    numero,
    creadoEn: ticket.fecha.includes("T") ? ticket.fecha : `${ticket.fecha}T12:00:00.000Z`,
    empleado: "",
    empleadoEmail: "",
    cliente: ticket.clienteNombre || cliente.nombre,
    clienteId: ticket.clienteId,
    formaPago: "deuda",
    lineas: (ticket.lineas ?? []).map((l) => ({
      productoId: "",
      codigo: l.codigo,
      nombre: l.nombre,
      cantidad: 1,
      precio: typeof l.monto === "number" ? l.monto : 0,
      descontoStock: false,
    })),
    total: ticket.total,
  };
}

type PasoDetalle = "detalle" | "anular-historial" | "anular-stock" | "nc-historial" | "nc-stock";

function DetalleFacturaDeuda({
  venta,
  ticket,
  sinVentaReal = false,
  onCerrar,
  onHecho,
}: {
  venta: VentaCaja;
  ticket?: TicketDeuda | null;
  sinVentaReal?: boolean;
  onCerrar: () => void;
  onHecho: (mensaje: string) => void;
}) {
  const [menu, setMenu] = useState(false);
  const [paso, setPaso] = useState<PasoDetalle>("detalle");
  const [afectarListados, setAfectarListados] = useState(true);
  const [pending, start] = useTransition();
  const [error, setError] = useState("");

  useEffect(() => {
    function cerrar(e: MouseEvent) {
      const t = e.target as HTMLElement | null;
      if (!t?.closest("[data-menu-factura]")) setMenu(false);
    }
    document.addEventListener("click", cerrar);
    return () => document.removeEventListener("click", cerrar);
  }, []);

  const notas = venta.devoluciones ?? [];
  const conCae = Boolean(venta.fiscal?.cae);

  function ejecutarAnular(reponerStock: boolean, listados: boolean) {
    const data = new FormData();
    data.set("id", venta.id);
    data.set("reponerStock", reponerStock ? "1" : "0");
    data.set("afectarListados", listados ? "1" : "0");
    data.set("soloHoy", "0");
    setError("");
    start(async () => {
      const r = await anularVenta(data);
      if (r?.error) {
        setError(r.error);
        setPaso("detalle");
        return;
      }
      onHecho(r?.ok || `Factura ${venta.numero} anulada.`);
    });
  }

  function ejecutarNotaCredito(reponerStock: boolean, listados: boolean) {
    const items = venta.lineas.map((l) => {
      const ya = (venta.devoluciones ?? []).reduce((s, d) => {
        for (const x of d.lineas) if (x.productoId === l.productoId) s += x.cantidad;
        return s;
      }, 0);
      return { productoId: l.productoId, cantidad: Math.max(0, l.cantidad - ya) };
    }).filter((i) => i.cantidad > 0);
    if (items.length === 0) {
      setError("Ese comprobante ya está completamente devuelto.");
      setPaso("detalle");
      return;
    }
    const data = new FormData();
    data.set("ventaId", venta.id);
    data.set("reponerStock", reponerStock ? "1" : "0");
    data.set("afectarListados", listados ? "1" : "0");
    data.set("cancelarDeuda", "1");
    data.set("items", JSON.stringify(items));
    setError("");
    start(async () => {
      const r = await devolverVenta(data);
      if (r?.error) {
        setError(r.error);
        setPaso("detalle");
        return;
      }
      onHecho(r?.ok || `Nota de crédito emitida para la factura ${venta.numero}.`);
    });
  }

  if (paso === "anular-historial" || paso === "nc-historial") {
    const esNc = paso === "nc-historial";
    return (
      <section className="mx-auto max-w-3xl px-1 py-2">
        <p className={caja.kicker}>{esNc ? "Nota de crédito" : "Anular factura"}</p>
        <h2 className="font-display text-3xl font-bold">Factura {venta.numero}</h2>
        <p className="mt-3 text-sm font-semibold text-neutral-800">
          ¿Esta anulación debe modificar el historial de movimientos y las ganancias del local?
        </p>
        <p className="mt-1 text-sm text-neutral-600">
          Si decís que no, el comprobante queda anulado en amarillo pero los listados de ganancia conservan la venta
          original.
        </p>
        {esNc && conCae && (
          <p className="mt-2 text-sm text-neutral-600">
            Se emite la nota de crédito electrónica en ARCA vinculada al CAE {venta.fiscal?.cae}.
          </p>
        )}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            disabled={pending}
            className={caja.primario}
            onClick={() => {
              setAfectarListados(true);
              setPaso(esNc ? "nc-stock" : "anular-stock");
            }}
          >
            Sí, modificar historial y ganancias
          </button>
          <button
            type="button"
            disabled={pending}
            className={caja.boton}
            onClick={() => {
              setAfectarListados(false);
              setPaso(esNc ? "nc-stock" : "anular-stock");
            }}
          >
            No, conservar en listados
          </button>
        </div>
        <button type="button" className={`${caja.boton} mt-4`} onClick={() => setPaso("detalle")}>
          Volver
        </button>
      </section>
    );
  }

  if (paso === "anular-stock" || paso === "nc-stock") {
    const esNc = paso === "nc-stock";
    return (
      <section className="mx-auto max-w-3xl px-1 py-2">
        <p className={caja.kicker}>{esNc ? "Nota de crédito" : "Anular factura"}</p>
        <h2 className="font-display text-3xl font-bold">Factura {venta.numero}</h2>
        <p className="mt-3 text-sm font-semibold text-neutral-800">¿Devolvemos el stock a su lugar?</p>
        <p className="mt-1 text-sm text-neutral-600">
          Historial/ganancias: {afectarListados ? "se modifican" : "se conservan en listados"}.
        </p>
        {error && <p className={`${caja.avisoErrorPlano} mt-3`}>{error}</p>}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            disabled={pending}
            className="min-h-24 rounded-2xl border-2 border-emerald-500 bg-emerald-50 px-4 py-3 text-left"
            onClick={() => (esNc ? ejecutarNotaCredito(true, afectarListados) : ejecutarAnular(true, afectarListados))}
          >
            <span className="block font-display text-lg font-bold text-emerald-900">Sí, devolver stock</span>
            <span className="text-sm text-emerald-800">Las unidades vuelven al inventario.</span>
          </button>
          <button
            type="button"
            disabled={pending}
            className="min-h-24 rounded-2xl border-2 border-neutral-300 bg-white px-4 py-3 text-left"
            onClick={() => (esNc ? ejecutarNotaCredito(false, afectarListados) : ejecutarAnular(false, afectarListados))}
          >
            <span className="block font-display text-lg font-bold text-neutral-900">No tocar stock</span>
            <span className="text-sm text-neutral-600">Solo anula / emite el comprobante cancelatorio.</span>
          </button>
        </div>
        {pending && <p className="mt-3 text-sm font-bold text-neutral-600">Procesando…</p>}
        <button
          type="button"
          className={`${caja.boton} mt-4`}
          onClick={() => setPaso(esNc ? "nc-historial" : "anular-historial")}
        >
          Volver
        </button>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-3xl px-1 py-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className={caja.kicker}>Detalle del comprobante</p>
          <h2 className="font-display text-3xl font-bold">Factura {venta.numero}</h2>
          <p className="mt-1 text-sm text-neutral-600">
            {venta.cliente} · {venta.creadoEn.slice(0, 10)} · {venta.formaPago}
            {ticket?.debe ? ` · deuda ${formatoPesos(ticket.debe)}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!sinVentaReal && (
            <div className="relative" data-menu-factura>
              <button
                type="button"
                className={`${caja.boton} px-3`}
                aria-label="Más acciones"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenu((v) => !v);
                }}
              >
                ⋮
              </button>
              {menu && !venta.anulada && (
                <div className="absolute right-0 z-20 mt-1 min-w-[14rem] overflow-hidden rounded-xl border border-neutral-200 bg-white py-1 shadow-lg">
                  <button
                    type="button"
                    className="block w-full px-3 py-2 text-left text-sm font-bold text-red-800 hover:bg-red-50"
                    onClick={() => {
                      setMenu(false);
                      setPaso("anular-historial");
                    }}
                  >
                    Anular factura
                  </button>
                  <button
                    type="button"
                    className="block w-full px-3 py-2 text-left text-sm font-bold text-neutral-900 hover:bg-movipack/5"
                    onClick={() => {
                      setMenu(false);
                      setPaso("nc-historial");
                    }}
                  >
                    Nota de crédito
                    {conCae ? " · ARCA" : ""}
                  </button>
                </div>
              )}
            </div>
          )}
          <button type="button" className={caja.boton} onClick={onCerrar}>
            Volver
          </button>
        </div>
      </div>

      {venta.anulada && (
        <p className="mt-3 rounded-xl border border-amber-300 bg-[#FFF6C8] px-3 py-2 text-sm font-black uppercase tracking-wide text-amber-950">
          Anulado
          {venta.conservarEnListados ? " · conservada en listados de ganancia" : ""}
        </p>
      )}
      {sinVentaReal && (
        <p className="mt-3 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm text-neutral-700">
          Comprobante de deuda. El PDF de caja puede no estar enlazado; el saldo sí cuenta.
        </p>
      )}
      {error && <p className={`${caja.avisoErrorPlano} mt-3`}>{error}</p>}

      <ul className="mt-4 overflow-hidden rounded-2xl border border-neutral-200 bg-white">
        {venta.lineas.map((l, i) => (
          <li
            key={`${venta.id}-${l.codigo}-${i}`}
            className="flex justify-between gap-3 border-b border-neutral-100 px-4 py-3 text-sm last:border-0"
          >
            <span>
              <span className="font-bold">
                {l.cantidad} × {nombreVitrina(l.nombre)}
              </span>
              <span className="block text-xs text-neutral-500">Cód. {l.codigo}</span>
            </span>
            <span className="text-right font-bold">
              {formatoPesos(l.precio * l.cantidad)}
              <span className="block text-xs font-semibold text-neutral-500">{formatoPesos(l.precio)} c/u</span>
            </span>
          </li>
        ))}
        <li className="flex justify-between bg-neutral-50 px-4 py-3 text-sm font-black">
          <span>Total</span>
          <span className="text-movipack">{formatoPesos(venta.total)}</span>
        </li>
        {ticket && ticket.debe !== ticket.total && (
          <li className="flex justify-between bg-red-50 px-4 py-3 text-sm font-black text-red-950">
            <span>Saldo adeudado</span>
            <span>{formatoPesos(ticket.debe)}</span>
          </li>
        )}
      </ul>

      {venta.fiscal?.cae && (
        <p className="mt-3 text-xs font-semibold text-neutral-600">
          CAE {venta.fiscal.cae}
          {venta.fiscal.numeroTxt ? ` · ${venta.fiscal.numeroTxt}` : ""}
        </p>
      )}

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {!sinVentaReal && (
          <>
            <a
              href={`/caja/comprobante/${venta.id}?formato=a4`}
              target="_blank"
              rel="noopener noreferrer"
              className={`${caja.boton} flex h-12 items-center justify-center`}
            >
              Descargar comprobante original
            </a>
            <a
              href={`/caja/comprobante/${venta.id}?formato=ticket`}
              target="_blank"
              rel="noopener noreferrer"
              className={`${caja.boton} flex h-12 items-center justify-center`}
            >
              Reimprimir ticket
            </a>
          </>
        )}
        {!sinVentaReal &&
          notas.map((dev) => (
            <a
              key={dev.id}
              href={`/caja/comprobante/${venta.id}?formato=a4&nota=${dev.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className={`${caja.boton} flex h-12 items-center justify-center sm:col-span-2`}
            >
              Descargar nota de crédito / cancelatorio {formatoPesos(dev.total)}
              {dev.fiscal?.cae ? ` · CAE ${dev.fiscal.cae}` : ""}
            </a>
          ))}
      </div>
    </section>
  );
}

export function CajaDeudasPanel({
  resumenes,
  ventas = [],
  puedeCobrar = false,
  clienteInicialId = null,
  onVolver,
}: {
  resumenes: ResumenCliente[];
  ventas?: VentaCaja[];
  puedeCobrar?: boolean;
  clienteInicialId?: string | null;
  onVolver: () => void;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [abiertoId, setAbiertoId] = useState<string | null>(clienteInicialId);
  const [facturaId, setFacturaId] = useState<string | null>(null);
  const [cobro, setCobro] = useState<DeudaCaja | null>(null);
  const [aviso, setAviso] = useState("");

  const conDeuda = useMemo(() => {
    const t = q.trim().toLowerCase();
    const tel = t.replace(/\D/g, "");
    return resumenes
      .filter((r) => r.saldoTotal > 0)
      .filter((r) => {
        if (!t) return true;
        const telCli = r.cliente.telefono.replace(/\D/g, "");
        return (
          r.cliente.nombre.toLowerCase().includes(t) ||
          r.cliente.email.toLowerCase().includes(t) ||
          (tel.length > 0 && telCli.includes(tel))
        );
      })
      .sort((a, b) => b.saldoTotal - a.saldoTotal);
  }, [q, resumenes]);

  const abierto = abiertoId ? resumenes.find((r) => r.cliente.id === abiertoId) : null;
  const totalLista = conDeuda.reduce((s, r) => s + r.saldoTotal, 0);

  const comprobantes = useMemo(() => {
    if (!abierto) return [] as { key: string; ticket?: TicketDeuda; venta: VentaCaja; sinVentaReal?: boolean }[];
    const vistos = new Set<string>();
    const ticketsVistos = new Set<string>();
    const filas: { key: string; ticket?: TicketDeuda; venta: VentaCaja; sinVentaReal?: boolean }[] = [];
    for (const t of [...abierto.ticketsVigentes, ...(abierto.ticketsPagados ?? [])]) {
      if (ticketsVistos.has(t.id)) continue;
      ticketsVistos.add(t.id);
      const real = ventaDeTicket(t, ventas, abierto.cliente);
      const venta = real ?? ventaSinteticaDeTicket(t, abierto.cliente);
      vistos.add(venta.id);
      filas.push({ key: `t:${t.id}`, ticket: t, venta, sinVentaReal: !real });
    }
    const nombre = abierto.cliente.nombre.trim().toLowerCase();
    for (const v of ventas) {
      if (vistos.has(v.id)) continue;
      const mismo =
        (v.clienteId && v.clienteId === abierto.cliente.id) ||
        (nombre.length > 1 && v.cliente.trim().toLowerCase() === nombre);
      if (!mismo) continue;
      if (!v.anulada && !/deuda/i.test(v.formaPago)) continue;
      vistos.add(v.id);
      filas.push({ key: v.id, venta: v });
    }
    return filas.sort((a, b) => b.venta.creadoEn.localeCompare(a.venta.creadoEn));
  }, [abierto, ventas]);

  const factura = facturaId ? comprobantes.find((c) => c.venta.id === facturaId || c.key === facturaId) : null;

  if (factura) {
    return (
      <DetalleFacturaDeuda
        venta={factura.venta}
        ticket={factura.ticket}
        sinVentaReal={factura.sinVentaReal}
        onCerrar={() => setFacturaId(null)}
        onHecho={(mensaje) => {
          setAviso(mensaje);
          setFacturaId(null);
          router.refresh();
        }}
      />
    );
  }

  if (abierto) {
    const deuda = deudaDesdeResumen(abierto);
    return (
      <section className="mx-auto max-w-3xl px-1 py-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className={caja.kicker}>Deuda del cliente</p>
            <h2 className="font-display text-3xl font-bold">{abierto.cliente.nombre}</h2>
            <p className="mt-1 text-sm text-neutral-600">
              {[abierto.cliente.telefono, abierto.cliente.email].filter(Boolean).join(" · ")}
            </p>
          </div>
          <button type="button" className={caja.boton} onClick={() => setAbiertoId(null)}>
            Volver al listado
          </button>
        </div>

        {aviso && <p className={`${caja.avisoOkPlano} mt-3`}>{aviso}</p>}

        <div className="mt-4 rounded-3xl border border-red-200 bg-red-50 px-5 py-4">
          <p className="text-xs font-bold uppercase tracking-wide text-red-800">Total adeudado</p>
          <p className="font-display text-4xl font-bold text-red-950">{formatoPesos(abierto.saldoTotal)}</p>
          <p className="mt-1 text-sm text-red-900">
            {abierto.ticketsVigentes.length}{" "}
            {abierto.ticketsVigentes.length === 1 ? "comprobante" : "comprobantes"}
          </p>
          {puedeCobrar && (
            <button type="button" className={`${caja.primario} mt-3`} onClick={() => setCobro(deuda)}>
              Cobrar / imputar importe
            </button>
          )}
        </div>

        <h3 className="mt-6 font-display text-xl font-bold">Comprobantes</h3>
        <ul className="mt-2 overflow-hidden rounded-2xl border border-neutral-200 bg-white">
          {comprobantes.length === 0 && (
            <li className="px-4 py-4 text-sm text-neutral-600">Sin comprobantes vinculados.</li>
          )}
          {comprobantes.map((fila) => {
            const { key, ticket, venta, sinVentaReal } = fila;
            const anulada = Boolean(venta.anulada);
            const nro = String(ticket?.numero || venta.numero || "—");
            const fecha = (ticket?.fecha || venta.creadoEn || "").slice(0, 10);
            return (
              <li key={key} className="border-b border-neutral-100 last:border-0">
                <button
                  type="button"
                  onClick={() => setFacturaId(key)}
                  className={`flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left text-sm transition hover:brightness-95 ${
                    anulada ? "bg-[#FFF6C8]" : "bg-white hover:bg-movipack/5"
                  }`}
                >
                  <span>
                    <span className="font-bold">
                      Factura {nro}
                      {anulada ? " · ANULADO" : ""}
                      {ticket?.estado === "pagada" ? " · PAGADA" : ""}
                    </span>
                    <span className="text-neutral-500">
                      {" · "}
                      {fecha}
                      {ticket?.descripcion ? ` · ${ticket.descripcion}` : ""}
                      {venta.fiscal?.cae ? " · CAE" : ""}
                      {sinVentaReal ? " · deuda" : ""}
                    </span>
                  </span>
                  <span className="font-bold">
                    {ticket ? formatoPesos(ticket.debe) : formatoPesos(venta.total)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        {abierto.pagos.filter((p) => p.estado === "confirmado").length > 0 && (
          <>
            <h3 className="mt-6 font-display text-xl font-bold">Últimos cobros</h3>
            <ul className="mt-2 space-y-1 text-sm">
              {abierto.pagos
                .filter((p) => p.estado === "confirmado")
                .slice(0, 8)
                .map((p) => (
                  <li key={p.id} className="rounded-xl border border-neutral-200 bg-white px-3 py-2">
                    {formatoPesos(p.monto)} · {p.medio}
                    {p.nota ? ` · ${p.nota}` : ""}
                  </li>
                ))}
            </ul>
          </>
        )}

        {cobro && cobro.clienteId && (
          <PopupCobroRapidoDeuda
            deuda={cobro}
            clienteId={cobro.clienteId}
            onCerrar={() => setCobro(null)}
            onOk={(mensaje) => {
              setCobro(null);
              setAviso(mensaje);
              router.refresh();
            }}
          />
        )}
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-3xl px-1 py-2">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className={caja.kicker}>Cuentas</p>
          <h2 className="font-display text-3xl font-bold">Deudas</h2>
          <p className="mt-1 text-sm text-neutral-600">
            {conDeuda.length} clientes · {formatoPesos(totalLista)} en total
          </p>
        </div>
        <button type="button" className={caja.boton} onClick={onVolver}>
          Menú
        </button>
      </div>

      {aviso && <p className={`${caja.avisoOkPlano} mt-3`}>{aviso}</p>}

      <label className="mt-4 block text-sm font-bold">
        Buscar
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Nombre, teléfono o mail"
          className={`${caja.campo} mt-1`}
        />
      </label>

      <ul className="mt-4 overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm">
        {conDeuda.length === 0 && (
          <li className="px-4 py-6 text-center text-sm text-neutral-600">Nadie con deuda pendiente.</li>
        )}
        {conDeuda.map((r) => (
          <li key={r.cliente.id} className="border-b border-neutral-100 last:border-0">
            <button
              type="button"
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-movipack/5"
              onClick={() => setAbiertoId(r.cliente.id)}
            >
              <span className="min-w-0">
                <span className="block truncate font-bold">{r.cliente.nombre}</span>
                <span className="text-xs text-neutral-500">
                  {r.ticketsVigentes.length} comprobante{r.ticketsVigentes.length === 1 ? "" : "s"}
                  {r.cliente.telefono ? ` · ${r.cliente.telefono}` : ""}
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block font-display text-lg font-bold text-red-800">
                  {formatoPesos(r.saldoTotal)}
                </span>
                {puedeCobrar && (
                  <span
                    className="text-xs font-bold text-movipack underline"
                    onClick={(e) => {
                      e.stopPropagation();
                      setCobro(deudaDesdeResumen(r));
                    }}
                  >
                    Cobrar
                  </span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>

      {cobro && cobro.clienteId && (
        <PopupCobroRapidoDeuda
          deuda={cobro}
          clienteId={cobro.clienteId}
          onCerrar={() => setCobro(null)}
          onOk={(mensaje) => {
            setCobro(null);
            setAviso(mensaje);
            router.refresh();
          }}
        />
      )}
    </section>
  );
}
