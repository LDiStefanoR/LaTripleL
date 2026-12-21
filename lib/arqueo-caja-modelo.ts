/** Tipos y helpers puros de arqueo (seguros para componentes cliente). */

export const BILLETES_BASE = [100, 200, 500, 1000, 2000, 10000, 20000];

export type ConteoBillete = { valor: number; cantidad: number };

export type MotivoArqueo = "normal" | "cambio-usuario" | "efectivo-encontrado";

export type MedioPagoArqueo = {
  id: string;
  nombre: string;
  efectivo: boolean;
  mixto?: boolean;
  electronico?: boolean;
};

export type VentaResumenArqueo = {
  id: string;
  creadoEn: string;
  total: number;
  formaPago: string;
  anulada?: boolean;
  empleado?: string;
  empleadoEmail?: string;
};

export type DesgloseMedioArqueo = {
  clave: string;
  nombre: string;
  monto: number;
  cantidad: number;
  efectivo: boolean;
  electronico: boolean;
  esDeuda?: boolean;
};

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
  ventasTotales?: number;
  cantidadVentas?: number;
  ventasPorMedio?: DesgloseMedioArqueo[];
  apertura: number;
  esperado: number;
  diferencia: number;
  dejaEnCaja?: number;
  extraccionPosterior?: number;
  conceptoExtraccion?: string;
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

function capitalizarMedio(texto: string) {
  const limpio = texto.trim();
  if (!limpio) return "";
  return limpio.charAt(0).toUpperCase() + limpio.slice(1);
}

/**
 * Desglosa un conjunto de ventas por cada medio de pago cargado en Mantenimiento
 * (sea electrónico o no), separando también pagos mixtos y ventas en cuenta corriente (deuda).
 */
export function desglosarVentasPorMedio(
  ventas: VentaResumenArqueo[],
  mediosPago: MedioPagoArqueo[],
): {
  ventasEfectivo: number;
  ventasOtros: number;
  ventasDeuda: number;
  ventasTotales: number;
  cantidadVentas: number;
  porMedio: DesgloseMedioArqueo[];
} {
  const activas = ventas.filter((v) => !v.anulada);
  const buckets: DesgloseMedioArqueo[] = mediosPago
    .filter((m) => !m.mixto && m.nombre.trim().length > 0)
    .map((m) => ({
      clave: m.nombre.trim().toLowerCase(),
      nombre: capitalizarMedio(m.nombre),
      monto: 0,
      cantidad: 0,
      efectivo: Boolean(m.efectivo),
      electronico: Boolean(m.electronico),
    }));

  if (!buckets.some((b) => b.efectivo)) {
    buckets.unshift({
      clave: "contado",
      nombre: "Contado",
      monto: 0,
      cantidad: 0,
      efectivo: true,
      electronico: false,
    });
  }

  const bucketEfectivo = buckets.find((b) => b.efectivo)!;

  function asegurarBucket(
    clave: string,
    nombre: string,
    extra: { efectivo?: boolean; electronico?: boolean; esDeuda?: boolean } = {},
  ) {
    let existente = buckets.find((b) => b.clave === clave);
    if (!existente) {
      existente = {
        clave,
        nombre,
        monto: 0,
        cantidad: 0,
        efectivo: Boolean(extra.efectivo),
        electronico: Boolean(extra.electronico),
        esDeuda: extra.esDeuda,
      };
      buckets.push(existente);
    }
    return existente;
  }

  for (const venta of activas) {
    const forma = (venta.formaPago ?? "").trim();
    const mix = forma.match(/efectivo\s+([^+]+?)\s*\+\s*(?:electr[oó]nico|transferencia)\s+(.+)/i);
    if (mix) {
      const montoEf = Math.round(Number(mix[1].replace(/\D/g, "")) || 0);
      const montoEl = Math.round(Number(mix[2].replace(/\D/g, "")) || 0);
      if (montoEf > 0) {
        bucketEfectivo.monto += montoEf;
        bucketEfectivo.cantidad += 1;
      }
      if (montoEl > 0) {
        const mixBucket = asegurarBucket("pago-mixto-electronico", "Pago mixto (electrónico)", {
          electronico: true,
        });
        mixBucket.monto += montoEl;
        mixBucket.cantidad += 1;
      }
      continue;
    }

    const clave = forma.toLowerCase();
    if (clave === "deuda") {
      const deudaBucket = asegurarBucket("deuda", "Deuda (cuenta corriente)", { esDeuda: true });
      deudaBucket.monto += venta.total;
      deudaBucket.cantidad += 1;
      continue;
    }

    const porId = mediosPago.find((m) => !m.mixto && m.id.toLowerCase() === clave);
    const claveSinTypo = clave.replace(/^tranferencia$/, "transferencia");
    const destino =
      buckets.find((b) => b.clave === clave) ??
      buckets.find((b) => b.clave.replace(/^tranferencia$/, "transferencia") === claveSinTypo) ??
      (porId ? buckets.find((b) => b.clave === porId.nombre.trim().toLowerCase()) : undefined) ??
      (clave === "contado" || clave === "efectivo" ? bucketEfectivo : undefined);

    if (destino) {
      destino.monto += venta.total;
      destino.cantidad += 1;
    } else {
      const otro = asegurarBucket(clave || "otro", capitalizarMedio(forma || "Otro"), {
        electronico: /transfer|tranfer|tarjeta|d[eé]bito|qr|mercado|electr/i.test(forma),
      });
      otro.monto += venta.total;
      otro.cantidad += 1;
    }
  }

  const ventasEfectivo = buckets.filter((b) => b.efectivo).reduce((s, b) => s + b.monto, 0);
  const ventasDeuda = buckets.filter((b) => b.esDeuda).reduce((s, b) => s + b.monto, 0);
  const ventasOtros = buckets.filter((b) => !b.efectivo && !b.esDeuda).reduce((s, b) => s + b.monto, 0);
  const ventasTotales = activas.reduce((s, v) => s + v.total, 0);

  return {
    ventasEfectivo,
    ventasOtros,
    ventasDeuda,
    ventasTotales,
    cantidadVentas: activas.length,
    porMedio: buckets,
  };
}

/**
 * Reconstruye el desglose de ventas del turno correspondiente a un cierre del historial
 * (entre la apertura previa y ese cierre), o usa el desglose guardado si no hay historial de ventas.
 */
export function resumenTurnoDeCierre(
  cierre: ArqueoCaja,
  movimientos: ArqueoCaja[],
  ventas: VentaResumenArqueo[],
  mediosPago: MedioPagoArqueo[],
): {
  aperturaCreadoEn: string | null;
  ventasTotales: number;
  cantidadVentas: number;
  porMedio: DesgloseMedioArqueo[];
} {
  const asc = [...movimientos].sort((a, b) => a.creadoEn.localeCompare(b.creadoEn));
  const idx = asc.findIndex((m) => m.id === cierre.id);
  let prevCierreIdx = -1;
  for (let i = idx - 1; i >= 0; i--) {
    if (asc[i].tipo === "cierre") {
      prevCierreIdx = i;
      break;
    }
  }
  let aperturaTurno: ArqueoCaja | null = null;
  for (let i = idx - 1; i > prevCierreIdx; i--) {
    if (asc[i].tipo === "apertura") {
      aperturaTurno = asc[i];
      break;
    }
  }

  if (ventas.length > 0) {
    const desde = aperturaTurno
      ? aperturaTurno.creadoEn
      : prevCierreIdx >= 0
        ? asc[prevCierreIdx].creadoEn
        : "";
    const tramo = ventas.filter(
      (v) => !v.anulada && v.creadoEn >= desde && v.creadoEn <= cierre.creadoEn,
    );
    const desglose = desglosarVentasPorMedio(tramo, mediosPago);
    return {
      aperturaCreadoEn: aperturaTurno?.creadoEn ?? null,
      ventasTotales: desglose.ventasTotales,
      cantidadVentas: desglose.cantidadVentas,
      porMedio: desglose.porMedio,
    };
  }

  if (cierre.ventasPorMedio && cierre.ventasPorMedio.length > 0) {
    return {
      aperturaCreadoEn: aperturaTurno?.creadoEn ?? null,
      ventasTotales:
        typeof cierre.ventasTotales === "number"
          ? cierre.ventasTotales
          : cierre.ventasPorMedio.reduce((s, m) => s + m.monto, 0),
      cantidadVentas:
        typeof cierre.cantidadVentas === "number"
          ? cierre.cantidadVentas
          : cierre.ventasPorMedio.reduce((s, m) => s + m.cantidad, 0),
      porMedio: cierre.ventasPorMedio,
    };
  }

  const base = desglosarVentasPorMedio([], mediosPago);
  const ef = base.porMedio.find((b) => b.efectivo);
  if (ef) ef.monto = cierre.ventasContado;
  return {
    aperturaCreadoEn: aperturaTurno?.creadoEn ?? null,
    ventasTotales: cierre.ventasTotales ?? cierre.ventasContado,
    cantidadVentas: cierre.cantidadVentas ?? 0,
    porMedio: base.porMedio,
  };
}
