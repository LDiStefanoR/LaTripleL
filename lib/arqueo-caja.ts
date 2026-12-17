import { randomUUID } from "crypto";
import { escribirJsonData, leerJsonData } from "@/lib/data-fs";
import { hoyArgentina } from "@/lib/caja";

export const BILLETES_BASE = [100, 200, 500, 1000, 2000, 10000, 20000];

export type ConteoBillete = { valor: number; cantidad: number };

export type ArqueoCaja = {
  id: string;
  tipo: "apertura" | "cierre";
  empleadoId: string;
  empleado: string;
  creadoEn: string;
  conteo: ConteoBillete[];
  total: number;
  ventasContado: number;
  ventasEmpleado: number;
  apertura: number;
  esperado: number;
  diferencia: number;
  dejaEnCaja?: number;
  extraccionPosterior?: number;
};

type ArchivoArqueo = {
  exigir: boolean;
  billetes: number[];
  movimientos: ArqueoCaja[];
};

const VACIO: ArchivoArqueo = { exigir: false, billetes: BILLETES_BASE, movimientos: [] };

function normalizar(raw: Partial<ArchivoArqueo> | null): ArchivoArqueo {
  const billetes = Array.isArray(raw?.billetes)
    ? raw.billetes.map((n) => Math.round(Number(n))).filter((n) => n > 0)
    : [];
  return {
    exigir: raw?.exigir === true,
    billetes: billetes.length > 0 ? [...new Set(billetes)].sort((a, b) => a - b) : [...BILLETES_BASE],
    movimientos: Array.isArray(raw?.movimientos) ? raw.movimientos : [],
  };
}

export async function leerArqueo() {
  return normalizar(await leerJsonData<Partial<ArchivoArqueo>>("arqueo-caja.json", VACIO));
}

export async function guardarConfigArqueo(exigir: boolean, billetes: number[]) {
  const actual = await leerArqueo();
  const siguiente = normalizar({ ...actual, exigir, billetes });
  await escribirJsonData("arqueo-caja.json", siguiente);
  return siguiente;
}

export function totalConteo(conteo: ConteoBillete[]) {
  return conteo.reduce((suma, item) => suma + item.valor * item.cantidad, 0);
}

/** Efectivo esperado al cierre: apertura del turno + ventas de contado del día. */
export function efectivoEsperado(apertura: number, ventasContado: number) {
  return Math.max(0, Math.round(apertura) + Math.round(ventasContado));
}

export async function registrarArqueo(datos: {
  tipo: "apertura" | "cierre";
  empleadoId: string;
  empleado: string;
  conteo: ConteoBillete[];
  ventasContado: number;
  ventasEmpleado: number;
  dejaEnCaja?: number;
  extraccionPosterior?: number;
}) {
  const actual = await leerArqueo();
  const hoy = hoyArgentina();
  const total = totalConteo(datos.conteo);
  const apertura =
    actual.movimientos.find(
      (m) => m.tipo === "apertura" && m.empleadoId === datos.empleadoId && hoyArgentina(new Date(m.creadoEn)) === hoy,
    )?.total ?? 0;
  const esperado = datos.tipo === "cierre" ? efectivoEsperado(apertura, datos.ventasContado) : total;
  const movimiento: ArqueoCaja = {
    id: randomUUID(),
    tipo: datos.tipo,
    empleadoId: datos.empleadoId,
    empleado: datos.empleado,
    creadoEn: new Date().toISOString(),
    conteo: datos.conteo,
    total,
    ventasContado: datos.ventasContado,
    ventasEmpleado: datos.ventasEmpleado,
    apertura,
    esperado,
    diferencia: datos.tipo === "cierre" ? total - esperado : 0,
    dejaEnCaja: typeof datos.dejaEnCaja === "number" ? Math.max(0, Math.round(datos.dejaEnCaja)) : undefined,
    extraccionPosterior:
      typeof datos.extraccionPosterior === "number" ? Math.max(0, Math.round(datos.extraccionPosterior)) : undefined,
  };
  actual.movimientos.unshift(movimiento);
  await escribirJsonData("arqueo-caja.json", { ...actual, movimientos: actual.movimientos.slice(0, 200) });
  return movimiento;
}
