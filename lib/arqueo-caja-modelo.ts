/** Tipos y helpers puros de arqueo (seguros para componentes cliente). */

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

export function totalConteo(conteo: ConteoBillete[]) {
  return conteo.reduce((suma, item) => suma + item.valor * item.cantidad, 0);
}

/** Efectivo esperado al cierre: apertura del turno + ventas de contado desde esa apertura. */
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
