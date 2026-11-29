"use client";

import { useMemo, useState } from "react";
import { caja } from "@/components/caja-estilo";
import { formatoPesos } from "@/lib/format";
import { diaArgentina } from "@/lib/venta-texto";
import {
  armarEstadisticas,
  type GranularidadEstadistica,
  type MovimientoStock,
  type PuntoEstadistica,
} from "@/lib/estadisticas";
import type { ProductoListado } from "@/lib/listados";
import type { VentaCaja } from "@/lib/caja";

type FormaGrafico = "barras" | "linea";
type SerieGrafico = { clave: string; color: string; valores: number[] };

function ejePesos(valor: number) {
  if (valor >= 1_000_000) return `$${(valor / 1_000_000).toFixed(1).replace(".0", "")} M`;
  if (valor >= 1000) return `$${Math.round(valor / 1000)} mil`;
  return formatoPesos(valor);
}

function Grafico({
  etiquetas,
  series,
  forma,
  destacado,
}: {
  etiquetas: string[];
  series: SerieGrafico[];
  forma: FormaGrafico;
  destacado?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const ancho = 720;
  const alto = 260;
  const izq = 58;
  const der = 16;
  const arriba = 18;
  const abajo = 36;
  const max = Math.max(1, ...series.flatMap((s) => s.valores));
  const n = Math.max(1, etiquetas.length);
  const anchoUtil = ancho - izq - der;
  const altoUtil = alto - arriba - abajo;
  const yDe = (v: number) => arriba + altoUtil - (v / max) * altoUtil;
  const xDe = (i: number) => {
    if (forma === "linea") return izq + (n <= 1 ? anchoUtil / 2 : (i * anchoUtil) / (n - 1));
    return izq + (i + 0.5) * (anchoUtil / n);
  };
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(max * t));
  const activo = hover ?? destacado ?? null;
  const grupo = Math.max(1, series.length);
  const anchoBarra = Math.min(28, (anchoUtil / n) * 0.7) / grupo;

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${ancho} ${alto}`} className="h-auto w-full" role="img">
        {ticks.map((tick, i) => (
          <g key={`tick-${i}-${tick}`}>
            <line x1={izq} x2={ancho - der} y1={yDe(tick)} y2={yDe(tick)} stroke="#e5e5e5" strokeWidth="1" />
            <text x={izq - 8} y={yDe(tick) + 4} textAnchor="end" className="fill-neutral-500" fontSize="10">
              {ejePesos(tick)}
            </text>
          </g>
        ))}
        {forma === "barras" &&
          series.map((serie, si) =>
            serie.valores.map((valor, i) => {
              const x = xDe(i) - (anchoBarra * grupo) / 2 + si * anchoBarra;
              const y = yDe(valor);
              const h = Math.max(0, yDe(0) - y);
              return (
                <rect
                  key={`${serie.clave}-${i}`}
                  x={x}
                  y={y}
                  width={Math.max(2, anchoBarra - 1)}
                  height={h}
                  rx="3"
                  fill={serie.color}
                  opacity={activo == null || activo === i ? 1 : 0.35}
                />
              );
            }),
          )}
        {forma === "linea" &&
          series.map((serie) => {
            const d = serie.valores
              .map((valor, i) => `${i === 0 ? "M" : "L"} ${xDe(i)} ${yDe(valor)}`)
              .join(" ");
            return (
              <g key={serie.clave}>
                <path d={d} fill="none" stroke={serie.color} strokeWidth="2.5" strokeLinejoin="round" />
                {serie.valores.map((valor, i) => (
                  <circle
                    key={`${serie.clave}-${i}`}
                    cx={xDe(i)}
                    cy={yDe(valor)}
                    r={activo === i ? 5 : 3}
                    fill={serie.color}
                  />
                ))}
              </g>
            );
          })}
        {etiquetas.map((etiqueta, i) => {
          const salto = n > 16 ? Math.ceil(n / 8) : 1;
          if (i % salto !== 0 && i !== n - 1) return null;
          return (
            <text
              key={etiqueta + i}
              x={xDe(i)}
              y={alto - 10}
              textAnchor="middle"
              className="fill-neutral-600"
              fontSize="10"
            >
              {etiqueta}
            </text>
          );
        })}
        {etiquetas.map((_, i) => (
          <rect
            key={`hit-${i}`}
            x={izq + (i * anchoUtil) / n}
            y={arriba}
            width={anchoUtil / n}
            height={altoUtil}
            fill="transparent"
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          />
        ))}
      </svg>
      {activo != null && etiquetas[activo] && (
        <p className="pointer-events-none absolute right-3 top-2 rounded-lg bg-neutral-900 px-2 py-1 text-xs font-semibold text-white">
          {etiquetas[activo]}
          {series.map((s) => ` · ${s.clave} ${formatoPesos(s.valores[activo] ?? 0)}`).join("")}
        </p>
      )}
    </div>
  );
}

export function CajaEstadisticas({
  productos,
  ventas,
  entradas,
  desde,
  hasta,
  onRango,
}: {
  productos: ProductoListado[];
  ventas: VentaCaja[];
  entradas: MovimientoStock[];
  desde: string;
  hasta: string;
  onRango: (desde: string, hasta: string) => void;
}) {
  const [grano, setGrano] = useState<GranularidadEstadistica>("dia");
  const [forma, setForma] = useState<FormaGrafico>("barras");
  const serie = useMemo(
    () => armarEstadisticas({ productos, ventas, entradas, desde, hasta, grano }),
    [productos, ventas, entradas, desde, hasta, grano],
  );
  const etiquetas = serie.puntos.map((p) => p.etiqueta);
  const idxMax = serie.maxStockCosto
    ? serie.puntos.findIndex((p) => p.clave === serie.maxStockCosto?.clave)
    : undefined;
  const plano =
    serie.maxStockCosto &&
    serie.minStockCosto &&
    serie.maxStockCosto.stockCosto === serie.minStockCosto.stockCosto;

  function atajo(dias: number) {
    const fin = hasta || diaArgentina();
    const d = new Date(`${fin}T12:00:00-03:00`);
    d.setDate(d.getDate() - (dias - 1));
    onRango(diaArgentina(d), fin);
  }

  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm font-bold">
          Desde
          <input
            type="date"
            value={desde}
            onChange={(e) => onRango(e.target.value, hasta)}
            className={`${caja.campo} mt-1`}
          />
        </label>
        <label className="text-sm font-bold">
          Hasta
          <input
            type="date"
            value={hasta}
            onChange={(e) => onRango(desde, e.target.value)}
            className={`${caja.campo} mt-1`}
          />
        </label>
        <div>
          <p className={caja.kicker}>Temporalidad</p>
          <div className="mt-1 flex gap-2">
            <button type="button" className={`${caja.chip} ${grano === "dia" ? caja.chipActivo : caja.chipIdle}`} onClick={() => setGrano("dia")}>
              Por día
            </button>
            <button type="button" className={`${caja.chip} ${grano === "mes" ? caja.chipActivo : caja.chipIdle}`} onClick={() => setGrano("mes")}>
              Por mes
            </button>
          </div>
        </div>
        <div>
          <p className={caja.kicker}>Gráfico</p>
          <div className="mt-1 flex gap-2">
            <button type="button" className={`${caja.chip} ${forma === "barras" ? caja.chipActivo : caja.chipIdle}`} onClick={() => setForma("barras")}>
              Barras
            </button>
            <button type="button" className={`${caja.chip} ${forma === "linea" ? caja.chipActivo : caja.chipIdle}`} onClick={() => setForma("linea")}>
              Línea
            </button>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={caja.boton} onClick={() => atajo(7)}>
            7 días
          </button>
          <button type="button" className={caja.boton} onClick={() => atajo(30)}>
            30 días
          </button>
          <button
            type="button"
            className={caja.boton}
            onClick={() => {
              setGrano("mes");
              onRango("", "");
            }}
          >
            Todo el historial
          </button>
        </div>
      </div>

      <div className={caja.panel + " p-4"}>
        <h3 className="font-display text-2xl font-bold">Ventas</h3>
        <p className="mt-1 text-sm text-neutral-600">
          Total del período: <span className="font-bold">{formatoPesos(serie.totalVentas)}</span>
        </p>
        {serie.puntos.length === 0 ? (
          <p className="py-8 text-sm font-semibold text-neutral-500">No hay ventas en ese rango.</p>
        ) : (
          <Grafico
            etiquetas={etiquetas}
            forma={forma}
            series={[{ clave: "Ventas", color: "#5b21b6", valores: serie.puntos.map((p) => p.ventas) }]}
          />
        )}
      </div>

      <div className={caja.panel + " p-4"}>
        <h3 className="font-display text-2xl font-bold">Valoración de stock</h3>
        <p className="mt-1 text-sm text-neutral-600">
          Capital actual: <span className="font-bold">{formatoPesos(serie.stockHoyCosto)}</span> a costo ·{" "}
          <span className="font-bold">{formatoPesos(serie.stockHoyVenta)}</span> a precio de venta. El máximo a
          costo en el rango fue{" "}
          <span className="font-bold">
            {serie.maxStockCosto
              ? `${formatoPesos(serie.maxStockCosto.stockCosto)} el ${serie.maxStockCosto.etiqueta}`
              : "—"}
          </span>
          . A precio de venta, el pico fue{" "}
          <span className="font-bold">
            {serie.maxStockVenta
              ? `${formatoPesos(serie.maxStockVenta.stockVenta)} el ${serie.maxStockVenta.etiqueta}`
              : "—"}
          </span>
          .
        </p>
        {plano ? (
          <p className="mt-2 text-sm font-semibold text-amber-800">
            En este período el capital no cambia: las ventas importadas del TPV no descontaron inventario. La curva
            se mueve con ventas de caja, devoluciones, recepciones y ajustes.
          </p>
        ) : null}
        <p className="mt-2 flex flex-wrap gap-3 text-xs font-bold">
          <span className="text-[#0f766e]">■ A costo</span>
          <span className="text-[#c2410c]">■ A precio de venta</span>
        </p>
        {serie.puntos.length === 0 ? (
          <p className="py-8 text-sm font-semibold text-neutral-500">No hay períodos para graficar.</p>
        ) : (
          <Grafico
            etiquetas={etiquetas}
            forma={forma}
            destacado={idxMax}
            series={[
              { clave: "Costo", color: "#0f766e", valores: serie.puntos.map((p: PuntoEstadistica) => p.stockCosto) },
              { clave: "Venta", color: "#c2410c", valores: serie.puntos.map((p: PuntoEstadistica) => p.stockVenta) },
            ]}
          />
        )}
      </div>
    </div>
  );
}
