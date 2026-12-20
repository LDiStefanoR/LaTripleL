"use client";

import { useState, useTransition } from "react";
import { continuarTrasCambioUsuario, guardarArqueoCaja } from "@/app/acciones/turno";
import { caja } from "@/components/caja-estilo";
import { digitosMonto, formatoPesos, textoMonto } from "@/lib/format";
import type { ArqueoCaja } from "@/lib/arqueo-caja-modelo";

export function CajaArqueo({
  tipo,
  billetes,
  ventasContado,
  ventasTransferencia = 0,
  ventasTotales = 0,
  ventasEmpleado,
  ventas = [],
  apertura,
  modoCambioUsuario = false,
  empleadoAnterior = "",
  onCerrar,
  onListo,
}: {
  tipo: "apertura" | "cierre";
  billetes: number[];
  /** Efectivo / contado del turno (suma a lo esperado en caja). */
  ventasContado: number;
  /** Transferencias y medios electrónicos del turno. */
  ventasTransferencia?: number;
  /** Todas las ventas cobradas + deuda del turno. */
  ventasTotales?: number;
  ventasEmpleado: number;
  ventas?: { id: string; numero: number; cliente: string; total: number; formaPago: string }[];
  apertura: number;
  /** Cierra al empleado anterior y abre con el efectivo encontrado. */
  modoCambioUsuario?: boolean;
  empleadoAnterior?: string;
  onCerrar: () => void;
  onListo: (texto: string) => void;
}) {
  const [cantidades, setCantidades] = useState<Record<number, string>>({});
  const [dejas, setDejas] = useState("");
  const [extraccionPost, setExtraccionPost] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const conteo = billetes.map((valor) => ({ valor, cantidad: Number(cantidades[valor] ?? "") || 0 }));
  const total = conteo.reduce((suma, item) => suma + item.valor * item.cantidad, 0);
  const esperado = tipo === "cierre" && !modoCambioUsuario ? apertura + ventasContado : 0;
  const dejaNumero = Number(dejas) || 0;
  const extraccionNumero = Number(extraccionPost) || 0;

  function guardar() {
    const data = new FormData();
    data.set("conteo", JSON.stringify(conteo));
    data.set("ventasContado", String(ventasContado));
    data.set("ventasEmpleado", String(ventasEmpleado));
    setError("");
    start(async () => {
      if (modoCambioUsuario) {
        const r = await continuarTrasCambioUsuario(data);
        if (r?.error) {
          setError(r.error);
          return;
        }
        onListo(r?.ok || "Listo.");
        onCerrar();
        return;
      }
      data.set("tipo", tipo);
      if (tipo === "cierre") {
        data.set("dejaEnCaja", String(dejaNumero || total));
        data.set("extraccionPosterior", String(extraccionNumero));
      }
      const r = await guardarArqueoCaja(data);
      if (r?.error) {
        setError(r.error);
        return;
      }
      onListo(r?.ok || "Listo.");
      onCerrar();
    });
  }

  return (
    <div className="fixed inset-0 z-[75] flex items-start justify-center bg-black/50 p-4 pt-10">
      <div className={`${caja.popup} max-h-[88dvh] max-w-xl overflow-auto`}>
        <p className={caja.kicker}>Control de caja</p>
        <h2 className="font-display text-2xl font-bold">
          {modoCambioUsuario
            ? "Cambio de usuario · efectivo encontrado"
            : tipo === "apertura"
              ? "Apertura · contá los billetes"
              : "Cierre · arqueo del día"}
        </h2>
        <p className="mt-1 text-sm text-neutral-600">
          {modoCambioUsuario
            ? `La caja quedó abierta por ${empleadoAnterior || "otro usuario"}. Si continuás, se registra un cierre automático de ese turno y abrís vos con el efectivo que encontrás ahora.`
            : tipo === "apertura"
              ? "Primera vez del turno: cargá cuántos billetes hay de cada valor. El total se calcula solo."
              : "Contá el efectivo y comparalo con lo que debería haber según la apertura y las ventas de contado."}
        </p>
        {modoCambioUsuario && (
          <p className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-950">
            Advertencia: el sistema cierra la caja de {empleadoAnterior || "el usuario anterior"} y deja el registro
            del efectivo que cargues acá.
          </p>
        )}

        <div className="mt-4 grid gap-2">
          {billetes.map((valor) => (
            <label key={valor} className="grid grid-cols-[7rem_1fr_auto] items-center gap-2 text-sm font-bold">
              {formatoPesos(valor)}
              <input
                inputMode="numeric"
                value={cantidades[valor] ?? ""}
                onChange={(e) => setCantidades((prev) => ({ ...prev, [valor]: e.target.value.replace(/\D/g, "") }))}
                className={caja.campo}
                placeholder="0"
                autoFocus={valor === billetes[0]}
              />
              <span className="w-24 text-right">{formatoPesos(valor * (Number(cantidades[valor] ?? "") || 0))}</span>
            </label>
          ))}
        </div>
        <p className="mt-4 font-display text-3xl font-bold">{formatoPesos(total)}</p>
        <p className="text-xs font-semibold text-neutral-500">
          {tipo === "apertura" ? "Total con el que abrís la caja" : "Efectivo contado ahora"}
        </p>

        {tipo === "cierre" && !modoCambioUsuario && (
          <>
            <div className="mt-4 rounded-2xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm">
              <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">Reporte del turno (desde la apertura)</p>
              <ul className="mt-2 space-y-1">
                <li className="flex justify-between gap-3">
                  <span>Ventas totales del turno</span>
                  <span className="font-bold">{formatoPesos(ventasTotales)}</span>
                </li>
                <li className="flex justify-between gap-3">
                  <span>Ventas de contado (efectivo)</span>
                  <span className="font-bold">{formatoPesos(ventasContado)}</span>
                </li>
                <li className="flex justify-between gap-3">
                  <span>Ventas por transferencia / electrónico</span>
                  <span className="font-bold">{formatoPesos(ventasTransferencia)}</span>
                </li>
                <li className="flex justify-between gap-3">
                  <span>Ventas de este empleado</span>
                  <span className="font-bold">{formatoPesos(ventasEmpleado)}</span>
                </li>
                <li className="mt-2 flex justify-between gap-3 border-t border-neutral-200 pt-2">
                  <span>Apertura</span>
                  <span className="font-bold">{formatoPesos(apertura)}</span>
                </li>
                <li className="flex justify-between gap-3 font-black text-movipack">
                  <span>Efectivo que debería haber</span>
                  <span>{formatoPesos(esperado)}</span>
                </li>
                <li className="flex justify-between gap-3">
                  <span>Contado ahora</span>
                  <span className="font-bold">{formatoPesos(total)}</span>
                </li>
                <li className="flex justify-between gap-3">
                  <span>Diferencia</span>
                  <span className={`font-bold ${total - esperado === 0 ? "text-emerald-700" : "text-cape"}`}>
                    {formatoPesos(total - esperado)}
                  </span>
                </li>
              </ul>
              <p className="mt-2 text-xs text-neutral-500">
                Efectivo esperado = apertura + ventas de contado. Las transferencias no entran a la caja física.
              </p>
            </div>

            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              <label className="text-sm font-bold">
                ¿Cuánto dejás en la caja?
                <input
                  inputMode="numeric"
                  value={textoMonto(dejas)}
                  onChange={(e) => setDejas(digitosMonto(e.target.value))}
                  placeholder={String(total || 0)}
                  className={`${caja.campo} mt-1`}
                />
              </label>
              <label className="text-sm font-bold">
                Extracción posterior (si hay)
                <input
                  inputMode="numeric"
                  value={textoMonto(extraccionPost)}
                  onChange={(e) => setExtraccionPost(digitosMonto(e.target.value))}
                  placeholder="0"
                  className={`${caja.campo} mt-1`}
                />
              </label>
            </div>
            <p className="mt-2 text-xs text-neutral-500">
              La extracción posterior también podés cargarla en Extracciones (proveedores, uber, sueldos…).
            </p>
          </>
        )}

        {tipo === "cierre" && !modoCambioUsuario && ventas.length > 0 && (
          <ul className="mt-3 max-h-40 overflow-auto rounded-xl border border-neutral-200 text-sm">
            {ventas.map((venta) => (
              <li key={venta.id} className="border-b border-neutral-100 px-3 py-2 last:border-0">
                Factura {venta.numero} · {venta.cliente} · {venta.formaPago} · {formatoPesos(venta.total)}
              </li>
            ))}
          </ul>
        )}

        {error && <p className="mt-3 text-sm font-bold text-cape">{error}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" disabled={pending} className={caja.primario} onClick={guardar}>
            {pending
              ? "Guardando…"
              : modoCambioUsuario
                ? "Continuar con este efectivo"
                : tipo === "apertura"
                  ? "Abrir caja"
                  : "Cerrar caja"}
          </button>
          <button type="button" className={caja.boton} onClick={onCerrar}>
            {tipo === "apertura" ? "Volver al menú" : "Cancelar"}
          </button>
          {tipo === "apertura" && !modoCambioUsuario && (
            <p className="self-center text-xs text-neutral-500">Para vender sí hace falta abrir la caja.</p>
          )}
        </div>
      </div>
    </div>
  );
}

export function HistorialArqueoCaja({
  movimientos,
  onVolver,
  onAbrirCierre,
}: {
  movimientos: ArqueoCaja[];
  onVolver: () => void;
  onAbrirCierre?: () => void;
}) {
  const ordenados = [...movimientos].sort((a, b) => b.creadoEn.localeCompare(a.creadoEn));

  function motivoTexto(m: ArqueoCaja) {
    if (m.motivo === "cambio-usuario" || m.cierreAutomatico) return "Cierre por cambio de usuario";
    if (m.motivo === "efectivo-encontrado") return "Apertura con efectivo encontrado";
    return m.tipo === "apertura" ? "Apertura normal" : "Cierre normal";
  }

  return (
    <section className="mx-auto max-w-4xl px-4 py-6">
      <p className={caja.kicker}>Control de caja</p>
      <h2 className="font-display text-3xl font-bold">Historial de aperturas y cierres</h2>
      <p className="mt-2 text-sm text-neutral-600">
        Acá ves qué pasó en cada turno: quién abrió o cerró, cuánto había, diferencias y cambios de usuario.
      </p>
      {onAbrirCierre && (
        <button type="button" className={`${caja.primario} mt-4`} onClick={onAbrirCierre}>
          Hacer cierre ahora
        </button>
      )}
      <ul className="mt-4 space-y-3">
        {ordenados.length === 0 && (
          <li className="rounded-2xl border border-neutral-200 bg-white px-4 py-6 text-sm text-neutral-500">
            Todavía no hay movimientos de caja.
          </li>
        )}
        {ordenados.map((m) => (
          <li key={m.id} className="rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-black">
                  {m.tipo === "apertura" ? "Apertura" : "Cierre"} · {m.empleado}
                </p>
                <p className="text-xs font-semibold text-neutral-500">{motivoTexto(m)}</p>
              </div>
              <p className="text-xs text-neutral-400">{new Date(m.creadoEn).toLocaleString("es-AR")}</p>
            </div>
            <ul className="mt-2 grid gap-1 sm:grid-cols-2">
              <li>
                Contado: <span className="font-bold">{formatoPesos(m.total)}</span>
              </li>
              {m.tipo === "cierre" && (
                <>
                  <li>
                    Apertura: <span className="font-bold">{formatoPesos(m.apertura)}</span>
                  </li>
                  <li>
                    Ventas contado: <span className="font-bold">{formatoPesos(m.ventasContado)}</span>
                  </li>
                  <li>
                    Esperado: <span className="font-bold">{formatoPesos(m.esperado)}</span>
                  </li>
                  <li>
                    Diferencia:{" "}
                    <span className={`font-bold ${m.diferencia === 0 ? "text-emerald-700" : "text-cape"}`}>
                      {formatoPesos(m.diferencia)}
                    </span>
                  </li>
                  {typeof m.dejaEnCaja === "number" && (
                    <li>
                      Dejó en caja: <span className="font-bold">{formatoPesos(m.dejaEnCaja)}</span>
                    </li>
                  )}
                </>
              )}
              {m.empleadoAnterior && (
                <li className="sm:col-span-2">
                  Turno anterior: <span className="font-bold">{m.empleadoAnterior}</span>
                </li>
              )}
              {m.nota && <li className="sm:col-span-2 text-neutral-600">{m.nota}</li>}
            </ul>
            {m.conteo?.some((c) => c.cantidad > 0) && (
              <p className="mt-2 text-xs text-neutral-500">
                Billetes:{" "}
                {m.conteo
                  .filter((c) => c.cantidad > 0)
                  .map((c) => `${c.cantidad}×${formatoPesos(c.valor)}`)
                  .join(" · ")}
              </p>
            )}
          </li>
        ))}
      </ul>
      <button type="button" className={`${caja.boton} mt-6`} onClick={onVolver}>
        Volver
      </button>
    </section>
  );
}

export function PanelIncidencias({
  incidencias,
  onVolver,
}: {
  incidencias: {
    id: string;
    creadoEn: string;
    empleado: string;
    tipo: string;
    detalle: string;
    productoCodigo?: string;
    productoNombre?: string;
    stockAnterior?: number | null;
    stockNuevo?: number;
    motivo?: string;
    destacada?: boolean;
  }[];
  onVolver: () => void;
}) {
  const etiqueta = {
    borro_linea: "Sacó un producto de la venta",
    regularizacion: "Descontó / regularizó stock",
    aumento_stock: "Aumentó stock",
  };
  return (
    <section className="mx-auto max-w-4xl px-4 py-6">
      <p className={caja.kicker}>Control</p>
      <h2 className="font-display text-3xl font-bold">Incidencias</h2>
      <p className="mt-2 text-sm text-neutral-600">
        Regularizaciones de stock (con producto, cantidades y motivo) y borrados de línea al escanear. Los descuentos
        quedan destacados.
      </p>
      <ul className="mt-4 space-y-2">
        {incidencias.length === 0 && <li className="text-sm">No hay incidencias.</li>}
        {incidencias.map((item) => (
          <li
            key={item.id}
            className={`rounded-2xl border px-3 py-2 text-sm ${
              item.destacada || item.tipo === "regularizacion"
                ? "border-cape/35 bg-red-50"
                : "border-neutral-200 bg-white"
            }`}
          >
            <p className="font-bold">
              {etiqueta[item.tipo as keyof typeof etiqueta] ?? item.tipo} · {item.empleado}
            </p>
            {(item.productoCodigo || item.productoNombre) && (
              <p className="mt-1 font-semibold text-neutral-800">
                {item.productoCodigo} {item.productoNombre}
                {typeof item.stockNuevo === "number"
                  ? ` · ${item.stockAnterior == null ? "sin control" : item.stockAnterior} → ${item.stockNuevo}`
                  : ""}
              </p>
            )}
            {item.motivo && <p className="mt-1 text-neutral-700">Motivo: {item.motivo}</p>}
            <p className="text-neutral-600">{item.detalle}</p>
            <p className="text-xs text-neutral-400">{new Date(item.creadoEn).toLocaleString("es-AR")}</p>
          </li>
        ))}
      </ul>
      <button type="button" className={`${caja.boton} mt-4`} onClick={onVolver}>
        Volver
      </button>
    </section>
  );
}
