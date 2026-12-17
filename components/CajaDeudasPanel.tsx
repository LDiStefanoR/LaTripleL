"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { adminPagoParcial } from "@/app/acciones/cuenta-admin";
import { caja } from "@/components/caja-estilo";
import type { DeudaCaja } from "@/components/CajaDeposito";
import { digitosMonto, formatoPesos, textoMonto } from "@/lib/format";
import type { ResumenCliente } from "@/types/cuenta";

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

export function CajaDeudasPanel({
  resumenes,
  puedeCobrar = false,
  clienteInicialId = null,
  onVolver,
}: {
  resumenes: ResumenCliente[];
  puedeCobrar?: boolean;
  clienteInicialId?: string | null;
  onVolver: () => void;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [abiertoId, setAbiertoId] = useState<string | null>(clienteInicialId);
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
            <button
              type="button"
              className={`${caja.primario} mt-3`}
              onClick={() => setCobro(deuda)}
            >
              Cobrar / imputar importe
            </button>
          )}
        </div>

        <h3 className="mt-6 font-display text-xl font-bold">Comprobantes en cuenta</h3>
        <ul className="mt-2 overflow-hidden rounded-2xl border border-neutral-200 bg-white">
          {abierto.ticketsVigentes.length === 0 && (
            <li className="px-4 py-4 text-sm text-neutral-600">Sin comprobantes vigentes.</li>
          )}
          {abierto.ticketsVigentes.map((t) => (
            <li
              key={t.id}
              className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 px-4 py-3 text-sm last:border-0"
            >
              <span>
                <span className="font-bold">{t.numero ? `Factura ${t.numero}` : "Ticket"}</span>
                <span className="text-neutral-500">
                  {" · "}
                  {t.fecha}
                  {t.descripcion ? ` · ${t.descripcion}` : ""}
                </span>
              </span>
              <span className="font-bold">{formatoPesos(t.debe)}</span>
            </li>
          ))}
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
