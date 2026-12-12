"use client";

import { useState, useTransition } from "react";
import { guardarArqueoCaja } from "@/app/acciones/turno";
import { caja } from "@/components/caja-estilo";
import { digitosMonto, formatoPesos, textoMonto } from "@/lib/format";

export function CajaArqueo({
  tipo,
  billetes,
  ventasContado,
  ventasEmpleado,
  ventas = [],
  apertura,
  onCerrar,
  onListo,
}: {
  tipo: "apertura" | "cierre";
  billetes: number[];
  ventasContado: number;
  ventasEmpleado: number;
  ventas?: { id: string; numero: number; cliente: string; total: number; formaPago: string }[];
  apertura: number;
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
  const esperado = tipo === "cierre" ? apertura + ventasContado : 0;
  const dejaNumero = Number(dejas) || 0;
  const extraccionNumero = Number(extraccionPost) || 0;

  function guardar() {
    const data = new FormData();
    data.set("tipo", tipo);
    data.set("conteo", JSON.stringify(conteo));
    data.set("ventasContado", String(ventasContado));
    data.set("ventasEmpleado", String(ventasEmpleado));
    if (tipo === "cierre") {
      data.set("dejaEnCaja", String(dejaNumero));
      data.set("extraccionPosterior", String(extraccionNumero));
    }
    setError("");
    start(async () => {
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
        <p className={caja.kicker}>{tipo === "apertura" ? "Apertura" : "Cierre"}</p>
        <h2 className="font-display text-2xl font-bold">
          {tipo === "apertura" ? "¿Con cuánto abrís la caja?" : "Cierre de caja"}
        </h2>
        <p className="mt-1 text-sm text-neutral-600">
          {tipo === "apertura"
            ? "Contá los billetes que dejó el empleado anterior. Ese total es la apertura del turno."
            : "Contá el efectivo, mirá cuánto se vendió en contado y cuánto debería haber. Anotá cuánto dejás y si después va a haber una extracción."}
        </p>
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
              />
              <span className="w-24 text-right">{formatoPesos(valor * (Number(cantidades[valor] ?? "") || 0))}</span>
            </label>
          ))}
        </div>
        <p className="mt-4 font-display text-3xl font-bold">{formatoPesos(total)}</p>
        {tipo === "cierre" && (
          <>
            <ul className="mt-3 space-y-1 text-sm">
              <li>Apertura (lo que había): {formatoPesos(apertura)}</li>
              <li>Ventas en efectivo del día: {formatoPesos(ventasContado)}</li>
              <li>Ventas de este empleado: {formatoPesos(ventasEmpleado)}</li>
              <li className="font-bold">Efectivo esperado: {formatoPesos(esperado)}</li>
              <li>Contado ahora: {formatoPesos(total)}</li>
              <li>Diferencia: {formatoPesos(total - esperado)}</li>
            </ul>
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
              La extracción posterior también podés cargarla después en Extracciones, con rubro (proveedores, uber, sueldos…).
            </p>
          </>
        )}
        {tipo === "cierre" && ventas.length > 0 && (
          <ul className="mt-3 max-h-40 overflow-auto rounded-xl border border-neutral-200 text-sm">
            {ventas.map((venta) => (
              <li key={venta.id} className="border-b border-neutral-100 px-3 py-2 last:border-0">
                Factura {venta.numero} · {venta.cliente} · {venta.formaPago} · {formatoPesos(venta.total)}
              </li>
            ))}
          </ul>
        )}
        {error && <p className="mt-3 text-sm font-bold text-cape">{error}</p>}
        <div className="mt-4 flex gap-2">
          <button type="button" disabled={pending} className={caja.primario} onClick={guardar}>
            {pending ? "Guardando…" : tipo === "apertura" ? "Abrir caja" : "Cerrar caja"}
          </button>
          <button type="button" className={caja.boton} onClick={onCerrar}>
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
}

export function PanelIncidencias({
  incidencias,
  onVolver,
}: {
  incidencias: { id: string; creadoEn: string; empleado: string; tipo: string; detalle: string }[];
  onVolver: () => void;
}) {
  const etiqueta = {
    borro_linea: "Sacó un producto de la venta",
    regularizacion: "Regularizó stock",
    aumento_stock: "Aumentó stock",
  };
  return (
    <section className="mx-auto max-w-4xl px-4 py-6">
      <p className={caja.kicker}>Control</p>
      <h2 className="font-display text-3xl font-bold">Incidencias</h2>
      <p className="mt-2 text-sm text-neutral-600">
        Regularizaciones de stock (con el producto) y borrados de línea al escanear. Sirve para controlar si alguien mira el precio y saca el ítem sin terminar la venta.
      </p>
      <ul className="mt-4 space-y-2">
        {incidencias.length === 0 && <li className="text-sm">No hay incidencias.</li>}
        {incidencias.map((item) => (
          <li key={item.id} className="rounded-2xl border border-neutral-200 bg-white px-3 py-2 text-sm">
            <p className="font-bold">{etiqueta[item.tipo as keyof typeof etiqueta] ?? item.tipo} · {item.empleado}</p>
            <p className="text-neutral-600">{item.detalle}</p>
            <p className="text-xs text-neutral-400">{new Date(item.creadoEn).toLocaleString("es-AR")}</p>
          </li>
        ))}
      </ul>
      <button type="button" className={`${caja.boton} mt-4`} onClick={onVolver}>Volver</button>
    </section>
  );
}
