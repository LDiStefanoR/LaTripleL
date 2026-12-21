"use client";

import { useState, useTransition } from "react";
import { continuarTrasCambioUsuario, guardarArqueoCaja } from "@/app/acciones/turno";
import { caja } from "@/components/caja-estilo";
import { digitosMonto, formatoPesos, textoMonto } from "@/lib/format";
import {
  desglosarVentasPorMedio,
  resumenTurnoDeCierre,
  type ArqueoCaja,
  type DesgloseMedioArqueo,
  type MedioPagoArqueo,
  type VentaResumenArqueo,
} from "@/lib/arqueo-caja-modelo";

function etiquetaMedio(m: DesgloseMedioArqueo) {
  const tipo = m.efectivo ? " · efectivo" : m.electronico && !m.clave.includes("electronico") ? " · electrónico" : "";
  const cant = m.cantidad > 0 ? ` (${m.cantidad})` : "";
  return `${m.nombre}${tipo}${cant}`;
}

export function CajaArqueo({
  tipo,
  billetes,
  ventasContado,
  ventasTotales = 0,
  cantidadVentas = 0,
  ventasPorMedio = [],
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
  /** Efectivo del turno (suma a lo esperado en caja). */
  ventasContado: number;
  /** Todas las ventas cobradas + deuda del turno. */
  ventasTotales?: number;
  cantidadVentas?: number;
  ventasPorMedio?: DesgloseMedioArqueo[];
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
  const [declaradoManual, setDeclaradoManual] = useState("");
  const [haraExtraccion, setHaraExtraccion] = useState(false);
  const [extraccionPost, setExtraccionPost] = useState("");
  const [conceptoExtraccion, setConceptoExtraccion] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const conteo = billetes.map((valor) => ({ valor, cantidad: Number(cantidades[valor] ?? "") || 0 }));
  const sumaBilletes = conteo.reduce((suma, item) => suma + item.valor * item.cantidad, 0);
  const total = sumaBilletes > 0 ? sumaBilletes : Number(declaradoManual) || 0;
  const esperado = tipo === "cierre" && !modoCambioUsuario ? apertura + ventasContado : 0;
  const extraccionNumero = haraExtraccion ? Number(extraccionPost) || 0 : 0;
  const quedaEnCaja = Math.max(0, total - extraccionNumero);

  function guardar() {
    if (tipo === "cierre" && !modoCambioUsuario) {
      if (haraExtraccion && extraccionNumero <= 0) {
        setError("Ingresá cuánto efectivo vas a extraer o elegí «No, dejo todo en caja».");
        return;
      }
      if (haraExtraccion && extraccionNumero > total) {
        setError("La extracción no puede superar el efectivo declarado al cierre.");
        return;
      }
    }
    const data = new FormData();
    data.set("conteo", JSON.stringify(conteo));
    data.set("totalDeclarado", String(total));
    data.set("ventasContado", String(ventasContado));
    data.set("ventasEmpleado", String(ventasEmpleado));
    data.set("ventasTotales", String(ventasTotales));
    data.set("cantidadVentas", String(cantidadVentas || ventas.length));
    if (ventasPorMedio.length > 0) {
      data.set("ventasPorMedio", JSON.stringify(ventasPorMedio));
    }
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
        data.set("haraExtraccion", haraExtraccion ? "1" : "0");
        data.set("extraccionPosterior", String(extraccionNumero));
        data.set("dejaEnCaja", String(quedaEnCaja));
        if (haraExtraccion && conceptoExtraccion.trim()) {
          data.set("conceptoExtraccion", conceptoExtraccion.trim());
        }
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
              : "Cierre · arqueo de caja"}
        </h2>
        <p className="mt-1 text-sm text-neutral-600">
          {modoCambioUsuario
            ? `La caja quedó abierta por ${empleadoAnterior || "otro usuario"}. Si continuás, se registra un cierre automático de ese turno y abrís vos con el efectivo que encontrás ahora.`
            : tipo === "apertura"
              ? "Primera vez del turno: cargá cuántos billetes hay de cada valor. El total se calcula solo."
              : "Contá los billetes en caja y comparalos con el efectivo esperado según la apertura y lo cobrado en efectivo."}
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
        <div className="mt-4 rounded-2xl border border-neutral-200 bg-white px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">
                {tipo === "apertura" ? "Efectivo inicial declarado" : "Efectivo declarado al cierre"}
              </p>
              <p className="mt-0.5 font-display text-3xl font-bold">{formatoPesos(total)}</p>
              <p className="text-xs text-neutral-500">
                {sumaBilletes > 0
                  ? "Calculado automáticamente según los billetes cargados arriba."
                  : "Cargá los billetes arriba o escribí directamente cuánto efectivo declarás haber."}
              </p>
            </div>
            {sumaBilletes === 0 && !modoCambioUsuario && (
              <label className="w-full text-xs font-bold text-neutral-700 sm:w-48">
                Declarar monto directo
                <input
                  inputMode="numeric"
                  value={textoMonto(declaradoManual)}
                  onChange={(e) => setDeclaradoManual(digitosMonto(e.target.value))}
                  placeholder="0"
                  className={`${caja.campo} mt-1`}
                />
              </label>
            )}
          </div>
        </div>

        {tipo === "cierre" && !modoCambioUsuario && (
          <>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm">
                <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">
                  Caja física (efectivo)
                </p>
                <ul className="mt-2 space-y-1">
                  <li className="flex justify-between gap-3">
                    <span>Apertura</span>
                    <span className="font-bold">{formatoPesos(apertura)}</span>
                  </li>
                  <li className="flex justify-between gap-3">
                    <span>+ Cobrado en efectivo</span>
                    <span className="font-bold">{formatoPesos(ventasContado)}</span>
                  </li>
                  <li className="mt-1 flex justify-between gap-3 border-t border-neutral-200 pt-1 font-black text-movipack">
                    <span>Efectivo esperado</span>
                    <span>{formatoPesos(esperado)}</span>
                  </li>
                  <li className="flex justify-between gap-3">
                    <span>Declarado al cierre</span>
                    <span className="font-bold">{formatoPesos(total)}</span>
                  </li>
                  <li className="flex justify-between gap-3">
                    <span>Diferencia</span>
                    <span className={`font-bold ${total - esperado === 0 ? "text-emerald-700" : "text-cape"}`}>
                      {formatoPesos(total - esperado)}
                    </span>
                  </li>
                </ul>
              </div>

              <div className="rounded-2xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">
                    Ventas del turno
                  </p>
                  <span className="text-xs font-semibold text-neutral-500">
                    {cantidadVentas || ventas.length} {(cantidadVentas || ventas.length) === 1 ? "venta" : "ventas"}
                  </span>
                </div>
                <p className="mt-1 font-display text-lg font-bold text-neutral-900">
                  {formatoPesos(ventasTotales)}
                </p>
                <ul className="mt-2 space-y-1 border-t border-neutral-200 pt-2">
                  {ventasPorMedio.map((m) => (
                    <li
                      key={m.clave}
                      className={`flex justify-between gap-3 ${m.monto === 0 ? "text-neutral-400" : ""}`}
                    >
                      <span>{etiquetaMedio(m)}</span>
                      <span className={m.monto > 0 ? "font-bold text-neutral-900" : ""}>
                        {formatoPesos(m.monto)}
                      </span>
                    </li>
                  ))}
                  {ventasEmpleado !== ventasTotales && (
                    <li className="mt-1 flex justify-between gap-3 border-t border-neutral-200 pt-1 text-xs text-neutral-600">
                      <span>Vendido por este usuario</span>
                      <span className="font-bold">{formatoPesos(ventasEmpleado)}</span>
                    </li>
                  )}
                </ul>
              </div>
            </div>
            <p className="mt-2 text-xs text-neutral-500">
              Efectivo esperado = apertura + cobrado en efectivo. Las transferencias y demás medios no suman billetes a la caja.
            </p>

            <div className="mt-4 rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-sm">
              <p className="font-bold text-neutral-900">¿Vas a hacer una extracción al cerrar la caja?</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setHaraExtraccion(false)}
                  className={
                    !haraExtraccion
                      ? "rounded-xl bg-neutral-900 px-3.5 py-2 text-xs font-bold text-white"
                      : "rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-xs font-bold text-neutral-700"
                  }
                >
                  No, dejo todo en caja
                </button>
                <button
                  type="button"
                  onClick={() => setHaraExtraccion(true)}
                  className={
                    haraExtraccion
                      ? "rounded-xl bg-neutral-900 px-3.5 py-2 text-xs font-bold text-white"
                      : "rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-xs font-bold text-neutral-700"
                  }
                >
                  Sí, haré una extracción
                </button>
              </div>

              {haraExtraccion && (
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <label className="text-xs font-bold text-neutral-700">
                    Monto a extraer
                    <input
                      inputMode="numeric"
                      value={textoMonto(extraccionPost)}
                      onChange={(e) => setExtraccionPost(digitosMonto(e.target.value))}
                      placeholder="0"
                      className={`${caja.campo} mt-1`}
                    />
                  </label>
                  <label className="text-xs font-bold text-neutral-700">
                    Motivo / detalle (opcional)
                    <input
                      value={conceptoExtraccion}
                      onChange={(e) => setConceptoExtraccion(e.target.value)}
                      placeholder="Ej. Retiro recaudación, proveedor…"
                      className={`${caja.campo} mt-1`}
                    />
                  </label>
                </div>
              )}

              <div className="mt-3 rounded-xl bg-neutral-50 px-3 py-2 text-sm">
                <div className="flex justify-between gap-2 text-neutral-600">
                  <span>Declarado al cierre</span>
                  <span className="font-semibold text-neutral-900">{formatoPesos(total)}</span>
                </div>
                {haraExtraccion && (
                  <div className="mt-0.5 flex justify-between gap-2 text-neutral-600">
                    <span>− Extracción al cierre</span>
                    <span className="font-semibold text-cape">-{formatoPesos(extraccionNumero)}</span>
                  </div>
                )}
                <div className="mt-1 flex justify-between gap-2 border-t border-neutral-200 pt-1 font-black text-emerald-800">
                  <span>Se deja en caja (próximo turno)</span>
                  <span>{formatoPesos(quedaEnCaja)}</span>
                </div>
                {haraExtraccion && extraccionNumero > total && (
                  <p className="mt-1 text-xs font-bold text-cape">
                    La extracción supera el efectivo declarado al cierre.
                  </p>
                )}
              </div>
            </div>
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
  ventas = [],
  mediosPago = [],
  onVolver,
  onAbrirCierre,
}: {
  movimientos: ArqueoCaja[];
  ventas?: VentaResumenArqueo[];
  mediosPago?: MedioPagoArqueo[];
  onVolver: () => void;
  onAbrirCierre?: () => void;
}) {
  const ordenados = [...movimientos].sort((a, b) => b.creadoEn.localeCompare(a.creadoEn));
  const diaAr = (iso: string) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(iso));
  const etiquetaDia = (ymd: string) => {
    const [y, mo, d] = ymd.split("-");
    return y && mo && d ? `${d}/${mo}/${y}` : ymd;
  };
  const gruposPorDia: { dia: string; items: ArqueoCaja[] }[] = [];
  for (const mov of ordenados) {
    const d = diaAr(mov.creadoEn);
    const ultimo = gruposPorDia[gruposPorDia.length - 1];
    if (ultimo && ultimo.dia === d) ultimo.items.push(mov);
    else gruposPorDia.push({ dia: d, items: [mov] });
  }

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
        Acá ves qué pasó en cada turno: efectivo declarado, extracciones, lo que quedó en caja y las ventas por cada medio de pago.
      </p>
      {onAbrirCierre && (
        <button type="button" className={`${caja.primario} mt-4`} onClick={onAbrirCierre}>
          Hacer cierre ahora
        </button>
      )}

      {gruposPorDia.length === 0 && (
        <div className="mt-4 rounded-2xl border border-neutral-200 bg-white px-4 py-6 text-sm text-neutral-500">
          Todavía no hay movimientos de caja.
        </div>
      )}

      <div className="mt-4 space-y-6">
        {gruposPorDia.map((grupo) => {
          const ventasDia = ventas.filter((v) => !v.anulada && diaAr(v.creadoEn) === grupo.dia);
          const resumenDia = desglosarVentasPorMedio(ventasDia, mediosPago);
          return (
            <div key={grupo.dia} className="space-y-3">
              <div className="rounded-2xl border border-neutral-300 bg-white px-4 py-3 text-sm shadow-xs">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-xs font-black uppercase tracking-wide text-neutral-700">
                    {etiquetaDia(grupo.dia)} · Ventas del día ({resumenDia.cantidadVentas}{" "}
                    {resumenDia.cantidadVentas === 1 ? "venta" : "ventas"})
                  </p>
                  <p className="font-display text-xl font-bold text-neutral-900">
                    {formatoPesos(resumenDia.ventasTotales)}
                  </p>
                </div>
                <ul className="mt-2 grid gap-1.5 border-t border-neutral-100 pt-2 sm:grid-cols-3">
                  {resumenDia.porMedio.map((med) => (
                    <li
                      key={med.clave}
                      className={`flex justify-between gap-2 rounded-lg bg-neutral-50 px-2.5 py-1.5 ${
                        med.monto === 0 ? "text-neutral-400" : ""
                      }`}
                    >
                      <span>{etiquetaMedio(med)}</span>
                      <span className={med.monto > 0 ? "font-bold text-neutral-900" : ""}>
                        {formatoPesos(med.monto)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <ul className="space-y-3">
                {grupo.items.map((m) => {
                  const resumen =
                    m.tipo === "cierre" ? resumenTurnoDeCierre(m, movimientos, ventas, mediosPago) : null;
                  return (
                    <li key={m.id} className="rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-sm">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-black">
                            {m.tipo === "apertura" ? "Apertura" : "Cierre"} · {m.empleado}
                          </p>
                          <p className="text-xs font-semibold text-neutral-500">{motivoTexto(m)}</p>
                        </div>
                        <p className="text-xs text-neutral-400">
                          {new Date(m.creadoEn).toLocaleString("es-AR", {
                            timeZone: "America/Argentina/Buenos_Aires",
                          })}
                        </p>
                      </div>

                      {m.tipo === "apertura" ? (
                        <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                          <li>
                            Efectivo inicial declarado: <span className="font-bold">{formatoPesos(m.total)}</span>
                          </li>
                          {m.empleadoAnterior && (
                            <li>
                              Turno anterior: <span className="font-bold">{m.empleadoAnterior}</span>
                            </li>
                          )}
                          {m.nota && <li className="sm:col-span-2 text-neutral-600">{m.nota}</li>}
                        </ul>
                      ) : (
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          <div className="rounded-xl border border-neutral-100 bg-neutral-50 px-3 py-2.5">
                            <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">
                              Caja física (efectivo)
                            </p>
                            <ul className="mt-1.5 space-y-1">
                              <li className="flex justify-between gap-2">
                                <span>Apertura</span>
                                <span className="font-bold">{formatoPesos(m.apertura)}</span>
                              </li>
                              <li className="flex justify-between gap-2">
                                <span>+ Cobrado en efectivo</span>
                                <span className="font-bold">{formatoPesos(m.ventasContado)}</span>
                              </li>
                              <li className="flex justify-between gap-2 border-t border-neutral-200 pt-1">
                                <span>Efectivo esperado</span>
                                <span className="font-bold">{formatoPesos(m.esperado)}</span>
                              </li>
                              <li className="flex justify-between gap-2">
                                <span>Declarado al cierre</span>
                                <span className="font-bold">{formatoPesos(m.total)}</span>
                              </li>
                              <li className="flex justify-between gap-2">
                                <span>Diferencia</span>
                                <span className={`font-bold ${m.diferencia === 0 ? "text-emerald-700" : "text-cape"}`}>
                                  {formatoPesos(m.diferencia)}
                                </span>
                              </li>
                              <li className="mt-1 flex justify-between gap-2 border-t border-neutral-200 pt-1">
                                <span>
                                  Extracción al cierre
                                  {m.conceptoExtraccion ? ` (${m.conceptoExtraccion})` : ""}
                                </span>
                                <span className="font-bold">
                                  {(m.extraccionPosterior ?? 0) > 0
                                    ? `-${formatoPesos(m.extraccionPosterior ?? 0)}`
                                    : formatoPesos(0)}
                                </span>
                              </li>
                              <li className="flex justify-between gap-2 font-black text-emerald-800">
                                <span>Dejó en caja</span>
                                <span>
                                  {formatoPesos(
                                    typeof m.dejaEnCaja === "number"
                                      ? m.dejaEnCaja
                                      : Math.max(0, m.total - (m.extraccionPosterior ?? 0)),
                                  )}
                                </span>
                              </li>
                            </ul>
                          </div>

                          {resumen && (
                            <div className="rounded-xl border border-neutral-100 bg-neutral-50 px-3 py-2.5">
                              <div className="flex items-baseline justify-between gap-2">
                                <p className="text-xs font-bold uppercase tracking-wide text-neutral-500">
                                  Ventas del turno ({resumen.cantidadVentas}{" "}
                                  {resumen.cantidadVentas === 1 ? "venta" : "ventas"})
                                </p>
                                <span className="font-bold text-neutral-900">
                                  {formatoPesos(resumen.ventasTotales)}
                                </span>
                              </div>
                              <ul className="mt-1.5 space-y-1 border-t border-neutral-200 pt-1.5">
                                {resumen.porMedio.map((med) => (
                                  <li
                                    key={med.clave}
                                    className={`flex justify-between gap-2 ${med.monto === 0 ? "text-neutral-400" : ""}`}
                                  >
                                    <span>{etiquetaMedio(med)}</span>
                                    <span className={med.monto > 0 ? "font-bold text-neutral-900" : ""}>
                                      {formatoPesos(med.monto)}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {(m.empleadoAnterior || m.nota) && (
                            <div className="sm:col-span-2 space-y-0.5 text-xs text-neutral-600">
                              {m.empleadoAnterior && (
                                <p>
                                  Turno anterior: <span className="font-bold">{m.empleadoAnterior}</span>
                                </p>
                              )}
                              {m.nota && <p>{m.nota}</p>}
                            </div>
                          )}
                        </div>
                      )}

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
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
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
