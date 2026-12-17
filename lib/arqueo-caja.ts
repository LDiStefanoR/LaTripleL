import { randomUUID } from "crypto";
import { escribirJsonData, leerJsonData } from "@/lib/data-fs";
import { hoyArgentina } from "@/lib/caja";

export const BILLETES_BASE = [100, 200, 500, 1000, 2000, 10000, 20000];

export type ConteoBillete = { valor: number; cantidad: number };

export type MotivoArqueo = "normal" | "cambio-usuario" | "efectivo-encontrado";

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
  motivo?: MotivoArqueo;
  cierreAutomatico?: boolean;
  empleadoAnteriorId?: string;
  empleadoAnterior?: string;
  nota?: string;
};

export type EstadoCaja = {
  abierta: boolean;
  apertura: ArqueoCaja | null;
  ultimo: ArqueoCaja | null;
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

/** Caja abierta si el último movimiento es una apertura (sin cierre posterior). */
export function estadoCajaActual(movimientos: ArqueoCaja[]): EstadoCaja {
  const ordenados = [...movimientos].sort((a, b) => b.creadoEn.localeCompare(a.creadoEn));
  const ultimo = ordenados[0] ?? null;
  if (!ultimo) return { abierta: false, apertura: null, ultimo: null };
  if (ultimo.tipo === "apertura") {
    return { abierta: true, apertura: ultimo, ultimo };
  }
  return { abierta: false, apertura: null, ultimo };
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
  motivo?: MotivoArqueo;
  cierreAutomatico?: boolean;
  empleadoAnteriorId?: string;
  empleadoAnterior?: string;
  nota?: string;
  /** Si se indica, usa esta apertura en vez de buscar la del empleado/día. */
  aperturaForzada?: number;
}) {
  const actual = await leerArqueo();
  const hoy = hoyArgentina();
  const total = totalConteo(datos.conteo);
  const estado = estadoCajaActual(actual.movimientos);
  const apertura =
    typeof datos.aperturaForzada === "number"
      ? datos.aperturaForzada
      : datos.tipo === "cierre" && estado.abierta && estado.apertura
        ? estado.apertura.total
        : actual.movimientos.find(
            (m) =>
              m.tipo === "apertura" &&
              m.empleadoId === datos.empleadoId &&
              hoyArgentina(new Date(m.creadoEn)) === hoy,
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
    motivo: datos.motivo ?? "normal",
    cierreAutomatico: datos.cierreAutomatico === true,
    empleadoAnteriorId: datos.empleadoAnteriorId,
    empleadoAnterior: datos.empleadoAnterior,
    nota: datos.nota?.trim() || undefined,
  };
  actual.movimientos.unshift(movimiento);
  await escribirJsonData("arqueo-caja.json", { ...actual, movimientos: actual.movimientos.slice(0, 400) });
  return movimiento;
}

/**
 * Cierra el turno del empleado anterior (automático) y abre el del actual
 * con el efectivo que encontró.
 */
export async function registrarCambioUsuario(datos: {
  anterior: { id: string; nombre: string };
  actual: { id: string; nombre: string };
  conteo: ConteoBillete[];
  ventasContado: number;
  ventasEmpleadoAnterior: number;
}) {
  const total = totalConteo(datos.conteo);
  const estado = estadoCajaActual((await leerArqueo()).movimientos);
  const aperturaAnterior = estado.apertura?.total ?? 0;
  const cierre = await registrarArqueo({
    tipo: "cierre",
    empleadoId: datos.anterior.id,
    empleado: datos.anterior.nombre,
    conteo: datos.conteo,
    ventasContado: datos.ventasContado,
    ventasEmpleado: datos.ventasEmpleadoAnterior,
    dejaEnCaja: total,
    aperturaForzada: aperturaAnterior,
    motivo: "cambio-usuario",
    cierreAutomatico: true,
    nota: `Cierre automático por ingreso de ${datos.actual.nombre}. Efectivo encontrado: ${total}.`,
  });
  const apertura = await registrarArqueo({
    tipo: "apertura",
    empleadoId: datos.actual.id,
    empleado: datos.actual.nombre,
    conteo: datos.conteo,
    ventasContado: 0,
    ventasEmpleado: 0,
    motivo: "efectivo-encontrado",
    empleadoAnteriorId: datos.anterior.id,
    empleadoAnterior: datos.anterior.nombre,
    nota: `Apertura con el efectivo encontrado tras el turno de ${datos.anterior.nombre}.`,
  });
  return { cierre, apertura };
}
