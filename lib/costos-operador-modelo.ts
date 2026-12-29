/** Datos de reventa del operador central. Nunca se mandan al local. */
export type CostoOperador = {
  costo?: number;
  recargo?: number;
};

export type CostosOperador = {
  recargoGeneral: number;
  productos: Record<string, CostoOperador>;
};

export const COSTOS_OPERADOR_VACIO: CostosOperador = { recargoGeneral: 0, productos: {} };

export function precioConRecargo(costo: number, recargo: number) {
  return Math.round(costo * (1 + recargo / 100));
}

export function recargoDe(costos: CostosOperador, productoId: string) {
  const propio = costos.productos[productoId]?.recargo;
  return typeof propio === "number" ? propio : costos.recargoGeneral;
}
