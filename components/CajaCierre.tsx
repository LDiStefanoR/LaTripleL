"use client";

import { useEffect, useRef, useState } from "react";
import type { ResumenArcaVista } from "@/components/CajaArca";
import { caja } from "@/components/caja-estilo";
import { digitosMonto, formatoPesos, textoMonto } from "@/lib/format";
import type { CargaPedidoCaja } from "@/lib/caja-pedido-web";
import type { MedioPago } from "@/lib/medios-pago";
import { etiquetaFormaPago, nombreVisible } from "@/lib/venta-texto";
import type { DeudaCaja, PersonaCaja } from "@/components/CajaDeposito";

export type PagoCierre = string;

const TECLAS = ["7", "8", "9", "4", "5", "6", "1", "2", "3", "0", "00", "←"];

export type LineaCierre = {
  codigo: string;
  nombre: string;
  cantidad: number;
  precio: number;
};

export type ComprobanteCaja = {
  id: string;
  numero: number;
  forma: string;
  cliente: string;
  total: number;
  lineas: LineaCierre[];
  fiscal?: {
    estado?: string;
    cae?: string;
    caeVto?: string;
    numeroTxt?: string;
    error?: string;
  };
};

export type VentaRapida = {
  id: string;
  numero: number;
  creadoEn: string;
  cliente: string;
  formaPago: string;
  total: number;
  lineas: { nombre: string; cantidad: number; precio: number }[];
};

export function CajaCierre({
  total,
  articulos,
  lineas,
  personas,
  clienteInicial,
  clienteFicha = null,
  pedidoWeb = null,
  onCliente,
  pending,
  comprobante,
  medios,
  ventas,
  deudas = [],
  arca = null,
  impedirDeudas = false,
  onVolver,
  onCobrar,
  onDeuda,
  onNueva,
}: {
  total: number;
  articulos: number;
  lineas: LineaCierre[];
  personas: PersonaCaja[];
  clienteInicial: string;
  clienteFicha?: PersonaCaja | null;
  pedidoWeb?: CargaPedidoCaja | null;
  onCliente?: (persona: PersonaCaja | null) => void;
  pending: boolean;
  comprobante: ComprobanteCaja | null;
  medios: MedioPago[];
  ventas: VentaRapida[];
  deudas?: DeudaCaja[];
  arca?: ResumenArcaVista | null;
  impedirDeudas?: boolean;
  onVolver: () => void;
  onCobrar: (datos: {
    cliente: string;
    formaPago: PagoCierre;
    email: string;
    clienteId?: string;
    efectivoMixto?: number;
    transferenciaMixto?: number;
    omitirCae?: boolean;
  }) => void;
  onDeuda: (datos: { cliente: string; email: string; telefono: string; clienteId?: string }) => void;
  onNueva: () => void;
}) {
  const [elegido, setElegido] = useState<PersonaCaja | null>(clienteFicha);
  const [nombre, setNombre] = useState(
    clienteFicha ? nombreVisible(clienteFicha) : clienteInicial || "Cliente genérico",
  );
  const efectivoInicial = medios.find((m) => m.efectivo) ?? medios[0];
  const [pago, setPago] = useState(efectivoInicial?.id ?? "contado");
  const [entrega, setEntrega] = useState("");
  const [efectivoMixto, setEfectivoMixto] = useState("");
  const [transferenciaMixto, setTransferenciaMixto] = useState("");
  const [aviso, setAviso] = useState("");
  const campoEntrega = useRef<HTMLInputElement>(null);
  const medio = medios.find((m) => m.id === pago) ?? efectivoInicial;
  const esMixto = medio?.mixto === true || pago === "mixto";
  const esEfectivo = !esMixto && medio?.efectivo !== false;

  const entregaNum = Number(digitosMonto(entrega)) || 0;
  const efectivoNum = Number(digitosMonto(efectivoMixto)) || 0;
  const transferenciaNum = Number(digitosMonto(transferenciaMixto)) || 0;
  const pagoCubre = !esEfectivo || entregaNum === 0 || entregaNum >= total;
  const listoTerminar = esEfectivo && entregaNum >= total;
  const vuelto = listoTerminar ? entregaNum - total : 0;
  const electronico = esMixto || medio?.mixto === true || medio?.electronico === true || (!medio?.efectivo && /transfer|tarjeta|d[eé]bito|qr|mercado/i.test(medio?.nombre ?? ""));
  const pasaTope = Boolean(arca && arca.cfg.topeMensual > 0 && arca.facturado + total > arca.cfg.topeMensual);
  let caeDisponible = Boolean(arca?.cfg.emisionActiva && arca.cfg.listo);
  if (caeDisponible && arca?.cfg.modoCae === "solo_electronicos" && !electronico) caeDisponible = false;
  if (caeDisponible && pasaTope && arca?.cfg.modoCae !== "tope_sigue_electronicos") caeDisponible = false;
  if (caeDisponible && pasaTope && arca?.cfg.modoCae === "tope_sigue_electronicos" && !electronico) caeDisponible = false;
  const [pedirCae, setPedirCae] = useState(caeDisponible);
  useEffect(() => {
    setPedirCae(caeDisponible);
  }, [caeDisponible]);
  const faltaMixto = total - efectivoNum - transferenciaNum;

  useEffect(() => {
    if (esEfectivo) campoEntrega.current?.focus();
  }, [esEfectivo]);

  const deudaCliente = (() => {
    if (elegido) {
      const porId = deudas.find((d) => d.clienteId && d.clienteId === elegido.id);
      if (porId) return porId;
      if (elegido.email.includes("@")) {
        const porMail = deudas.find(
          (d) => d.email.trim().toLowerCase() === elegido.email.trim().toLowerCase(),
        );
        if (porMail) return porMail;
      }
    }
    const clave = nombre.trim().toLowerCase();
    if (clave.length > 2 && clave !== "cliente genérico") {
      const porNombre = deudas.filter((d) => d.nombre.trim().toLowerCase() === clave);
      if (porNombre.length === 1) return porNombre[0];
    }
    return undefined;
  })();

  function cobrar() {
    if (esMixto) {
      if (efectivoNum < 1 || transferenciaNum < 1) {
        setAviso("Cargá cuánto abona en efectivo y cuánto en electrónico.");
        return;
      }
      if (efectivoNum + transferenciaNum !== total) {
        setAviso("Efectivo más electrónico tiene que dar el total.");
        return;
      }
      setAviso("");
      const cliente = datosCliente();
      onCobrar({
        cliente: cliente.cliente,
        formaPago: medio?.id ?? "mixto",
        email: cliente.email,
        clienteId: cliente.clienteId,
        efectivoMixto: efectivoNum,
        transferenciaMixto: transferenciaNum,
        omitirCae: !pedirCae,
      });
      return;
    }
    if (esEfectivo && entregaNum > 0 && entregaNum < total) {
      setAviso("Lo que paga el cliente no alcanza para cubrir el total.");
      return;
    }
    setAviso("");
    const cliente = datosCliente();
    onCobrar({
      cliente: cliente.cliente,
      formaPago: medio?.nombre ?? "Contado",
      email: cliente.email,
      clienteId: cliente.clienteId,
      omitirCae: !pedirCae,
    });
  }

  function datosCliente() {
    if (pedidoWeb) {
      const ficha =
        elegido ??
        personas.find(
          (p) => pedidoWeb.email && p.email.toLowerCase() === pedidoWeb.email.toLowerCase(),
        ) ??
        null;
      return {
        cliente: pedidoWeb.cliente || "Cliente genérico",
        email: pedidoWeb.email || ficha?.email || "",
        telefono: pedidoWeb.telefono || ficha?.telefono || "",
        clienteId: deudaCliente?.clienteId || ficha?.id,
      };
    }
    return {
      cliente: nombre.trim() || "Cliente genérico",
      email: elegido?.email || deudaCliente?.email || "",
      telefono: elegido?.telefono || deudaCliente?.telefono || "",
      clienteId: deudaCliente?.clienteId || elegido?.id,
    };
  }

  function deuda() {
    const cliente = datosCliente();
    if (!cliente.clienteId && cliente.cliente.trim().toLowerCase() === "cliente genérico") {
      setAviso("Elegí el cliente en la caja con F6 para dejar la venta en deuda.");
      return;
    }
    setAviso("");
    onDeuda({
      cliente: cliente.cliente,
      email: cliente.email,
      telefono: cliente.telefono,
      clienteId: cliente.clienteId,
    });
  }

  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      if (e.key !== "F9" || pending || comprobante) return;
      e.preventDefault();
      cobrar();
    }
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  });

  if (comprobante) {
    return (
      <section className="mx-auto max-w-xl px-4 py-8">
        <h2 className="text-center font-display text-3xl font-bold">Factura {comprobante.numero}</h2>
        <p className="mt-2 text-center text-sm">
          {comprobante.cliente} · {etiquetaFormaPago(comprobante.forma)} · {formatoPesos(comprobante.total)}
        </p>
        <ul className={`${caja.panel} mt-4`}>
          {comprobante.lineas.map((linea) => (
            <li
              key={`${linea.codigo}-${linea.nombre}`}
              className="flex items-baseline justify-between gap-3 border-b border-neutral-200 px-3 py-2 text-sm last:border-0"
            >
              <span>
                <span className="font-black">{linea.cantidad}</span> {linea.nombre}
              </span>
              <span className="font-bold">{formatoPesos(linea.precio * linea.cantidad)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-6 grid gap-3">
          <a
            href={`/caja/comprobante/${comprobante.id}?formato=a4`}
            className={`${caja.boton} py-4 text-center text-lg`}
          >
            Descargar factura A4
          </a>
          <a
            href={`/caja/comprobante/${comprobante.id}?formato=ticket`}
            className={`${caja.boton} py-4 text-center text-lg`}
          >
            Descargar ticket
          </a>
          <button type="button" onClick={onNueva} className={`${caja.primario} py-4 text-lg`}>
            Nueva venta
          </button>
        </div>
      </section>
    );
  }

  const etiquetaCobrar = pending
    ? "Cobrando…"
    : pedidoWeb
      ? "Cobrar y marcar enviando"
      : esMixto
        ? "Cobrar efectivo y electrónico"
        : listoTerminar
          ? vuelto > 0
            ? `Terminar venta · vuelto ${formatoPesos(vuelto)}`
            : "Terminar venta"
          : `Cobrar ${etiquetaFormaPago(medio?.nombre ?? "Contado")}`;

  return (
    <section className="mx-auto grid max-w-6xl gap-4 p-4 lg:grid-cols-[1.05fr_0.95fr]">
      <div className="space-y-4">
        {pedidoWeb ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-amber-900">
              Pedido web {pedidoWeb.numero}
            </p>
            <p className="mt-1 text-lg font-black text-amber-950">{pedidoWeb.cliente}</p>
            <p className="text-sm text-amber-950">
              {[pedidoWeb.telefono, pedidoWeb.email].filter(Boolean).join(" · ")}
            </p>
            <p className="mt-3 text-xs font-bold uppercase tracking-wide text-amber-900">Dirección</p>
            <p className="text-sm font-semibold text-amber-950">
              {pedidoWeb.direccion?.trim() || "Sin dirección cargada"}
            </p>
            {pedidoWeb.entrega ? (
              <p className="mt-1 text-sm text-amber-950">{pedidoWeb.entrega}</p>
            ) : null}
            <div className="mt-3 rounded-xl bg-white p-3">
              <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">Para el cadete</p>
              <p className="mt-1 font-bold">{pedidoWeb.pago?.trim() || "El cliente no eligió un método"}</p>
              <p className="text-sm text-neutral-700">
                {pedidoWeb.cliente}
                {pedidoWeb.telefono ? ` · ${pedidoWeb.telefono}` : ""}
              </p>
              <p className="text-sm text-neutral-700">
                {pedidoWeb.direccion?.trim() || "Sin dirección"}
                {pedidoWeb.entrega ? ` · ${pedidoWeb.entrega}` : ""}
              </p>
            </div>
          </div>
        ) : (
          <div className={`${caja.panel} p-4`}>
            <p className={caja.kicker}>Cliente</p>
            <p className="mt-1 text-lg font-black">{nombre}</p>
            <p className="text-sm text-neutral-600">Se elige en la caja, con F6. Acá no se cambia.</p>
            {deudaCliente && deudaCliente.debe > 0 && (
              <div className="mt-3 rounded border border-red-400 bg-red-50 px-3 py-2 text-sm">
                <p className="font-black text-red-900">
                  Deuda pendiente {formatoPesos(deudaCliente.debe + (deudaCliente.interes || 0))}
                </p>
                <ul className="mt-1 space-y-1">
                  {deudaCliente.tickets.map((t) => (
                    <li key={`${t.id || t.numero}-${t.fecha}-${t.debe}`} className="flex justify-between gap-3">
                      <span>{t.numero ? `Factura ${t.numero}` : "Ticket"} · {t.fecha}</span>
                      <span className="font-bold">{formatoPesos(t.debe)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-red-800">
                  Para cobrar o imputar un importe, volvé a la venta (F6) y usá Cobrar / imputar sobre este cliente.
                </p>
              </div>
            )}
          </div>
        )}

        <div
          className={`rounded-3xl p-5 text-white shadow-lg ${
            listoTerminar ? "bg-emerald-700" : "bg-movipack-deep"
          }`}
        >
          <p className="text-center text-xs font-bold uppercase tracking-[0.18em] text-confetti">
            {listoTerminar ? "Listo para terminar" : "Terminal de venta"}
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <div>
              <p className="text-xs text-white/70">A cobrar</p>
              <p className="font-display text-4xl font-bold leading-none">{formatoPesos(total)}</p>
              <p className="mt-1 text-sm text-white/70">{articulos} artículos</p>
            </div>
            {esEfectivo && (
              <>
                <div>
                  <p className="text-xs text-white/70">Paga</p>
                  <p className="font-display text-4xl font-bold leading-none">
                    {entregaNum > 0 ? formatoPesos(entregaNum) : "—"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-white/70">Vuelto</p>
                  <p
                    className={`font-display text-4xl font-bold leading-none ${
                      listoTerminar ? "text-confetti" : "text-white/40"
                    }`}
                  >
                    {listoTerminar ? formatoPesos(vuelto) : formatoPesos(0)}
                  </p>
                </div>
              </>
            )}
            {esMixto && (
              <div className="sm:col-span-2 grid grid-cols-3 gap-3">
                <div>
                  <p className="text-xs text-white/70">Efectivo</p>
                  <p className="font-display text-2xl font-bold leading-none">
                    {efectivoNum > 0 ? formatoPesos(efectivoNum) : "—"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-white/70">Electrónico</p>
                  <p className="font-display text-2xl font-bold leading-none">
                    {transferenciaNum > 0 ? formatoPesos(transferenciaNum) : "—"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-white/70">Diferencia</p>
                  <p className="font-display text-2xl font-bold leading-none">
                    {formatoPesos(Math.abs(faltaMixto))}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        <ul className={`${caja.panel} max-h-48 overflow-auto`}>
          {lineas.map((linea) => (
            <li
              key={`${linea.codigo}-${linea.nombre}`}
              className="flex justify-between gap-3 border-b border-neutral-100 px-3 py-2 text-sm last:border-0"
            >
              <span>
                <span className="font-black">{linea.cantidad}</span> {linea.nombre}
              </span>
              <span className="font-bold">{formatoPesos(linea.precio * linea.cantidad)}</span>
            </li>
          ))}
        </ul>
        {aviso && (
          <p className="rounded-xl bg-red-100 px-3 py-2 text-sm font-bold text-red-800">{aviso}</p>
        )}
      </div>

      <div className={`${caja.panel} space-y-4 p-4`}>
        {esEfectivo && (
          <div>
            <label className="block text-sm font-bold">
              Con cuánto paga
              <input
                ref={campoEntrega}
                inputMode="numeric"
                value={textoMonto(entrega)}
                onChange={(e) => {
                  setAviso("");
                  setEntrega(digitosMonto(e.target.value));
                }}
                placeholder="$0"
                className={`${caja.campo} mt-1 text-3xl`}
              />
            </label>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {TECLAS.map((tecla) => (
                <button
                  key={tecla}
                  type="button"
                  className="min-h-14 rounded-2xl border border-neutral-200 bg-neutral-50 font-display text-2xl font-bold transition hover:border-movipack/40 hover:bg-white"
                  onClick={() => {
                    setAviso("");
                    setEntrega((actual) => {
                      if (tecla === "←") return digitosMonto(actual.slice(0, -1));
                      return digitosMonto(`${actual}${tecla}`);
                    });
                  }}
                >
                  {tecla}
                </button>
              ))}
            </div>
          </div>
        )}

        {esMixto && (
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-sm font-bold">
              Efectivo
              <input
                inputMode="numeric"
                value={textoMonto(efectivoMixto)}
                onChange={(e) => {
                  setAviso("");
                  const siguiente = digitosMonto(e.target.value);
                  setEfectivoMixto(siguiente);
                  const resto = total - (Number(siguiente) || 0);
                  setTransferenciaMixto(resto > 0 ? String(resto) : resto === 0 ? "0" : "");
                }}
                placeholder="$0"
                className={`${caja.campo} mt-1 text-xl`}
              />
            </label>
            <label className="text-sm font-bold">
              Electrónico
              <input
                inputMode="numeric"
                value={textoMonto(transferenciaMixto)}
                onChange={(e) => {
                  setAviso("");
                  const siguiente = digitosMonto(e.target.value);
                  setTransferenciaMixto(siguiente);
                  const resto = total - (Number(siguiente) || 0);
                  setEfectivoMixto(resto > 0 ? String(resto) : resto === 0 ? "0" : "");
                }}
                placeholder="$0"
                className={`${caja.campo} mt-1 text-xl`}
              />
            </label>
          </div>
        )}

        <label className={`flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm font-bold ${pedirCae ? "border-emerald-600 bg-emerald-50" : "border-neutral-200 bg-white"}`}>
          <input
            type="checkbox"
            className="mt-1 h-4 w-4"
            checked={pedirCae}
            disabled={!caeDisponible}
            onChange={(e) => setPedirCae(e.target.checked)}
          />
          <span>
            Pedir CAE
            <span className="mt-1 block text-xs font-semibold text-neutral-600">
              {caeDisponible
                ? "Está marcada porque esta venta se factura con CAE y no se llegó al tope. Si la sacás, el comprobante cierra sin CAE."
                : "Desmarcada: no se está facturando con CAE, este medio no lleva CAE, o ya se llegó al tope."}
            </span>
          </span>
        </label>
        <div>
          <p className="mb-2 text-sm font-black">Forma de pago</p>
          <div className="grid grid-cols-2 gap-2">
            {medios.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setAviso("");
                  setPago(item.id);
                  if (item.mixto) {
                    setEfectivoMixto("");
                    setTransferenciaMixto("");
                  }
                }}
                className={`min-h-14 rounded-2xl border text-sm font-bold transition ${
                  pago === item.id
                    ? "border-movipack bg-movipack text-white shadow-md shadow-movipack/25"
                    : "border-neutral-200 bg-white hover:border-movipack/40"
                }`}
              >
                {item.nombre}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <button type="button" disabled={pending} onClick={onVolver} className={caja.boton}>
            Volver a la venta
          </button>
          {!impedirDeudas && (
            <button
              type="button"
              disabled={pending}
              onClick={deuda}
              className="min-h-14 rounded-2xl bg-confetti text-sm font-bold text-neutral-900 disabled:opacity-50"
            >
              Generar deuda{pedidoWeb ? " y enviando" : ""}
            </button>
          )}
          <button
            type="button"
            disabled={pending || (esEfectivo && !pagoCubre && entregaNum > 0)}
            onClick={cobrar}
            className={`min-h-16 rounded-2xl text-base font-bold text-white shadow-md transition disabled:opacity-50 sm:col-span-2 ${
              listoTerminar
                ? "bg-emerald-600 shadow-emerald-700/30 hover:bg-emerald-700"
                : "bg-movipack-deep shadow-black/20 hover:bg-black"
            }`}
          >
            {etiquetaCobrar}
          </button>
        </div>
        {pending && (
          <p className="text-center text-xs font-semibold text-neutral-500">
            Guardando la venta. Enseguida volvés a la caja. El CAE sigue cerrándose solo.
          </p>
        )}
      </div>
    </section>
  );
}
