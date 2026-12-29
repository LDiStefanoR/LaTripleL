import { leerAjustes } from "@/lib/ajustes";
import { COSTOS_OPERADOR_VACIO, type CostosOperador } from "@/lib/costos-operador-modelo";
import { escribirJsonData, leerJsonData } from "@/lib/data-fs";
import { leerProductos } from "@/lib/productos";

const ARCHIVO = "costos-operador.json";

type Guardado = CostosOperador & { inicializado?: boolean };

/**
 * La primera vez toma como costo del operador el costo de compra que ya estaba
 * cargado en el catálogo. Después queda separado del costo que ve el local.
 */
export async function leerCostosOperador(): Promise<CostosOperador> {
  const raw = await leerJsonData<Partial<Guardado> | null>(ARCHIVO, null);
  if (raw?.inicializado) {
    return {
      recargoGeneral: typeof raw.recargoGeneral === "number" ? raw.recargoGeneral : 0,
      productos: raw.productos && typeof raw.productos === "object" ? raw.productos : {},
    };
  }
  const [productos, ajustes] = await Promise.all([leerProductos(), leerAjustes()]);
  const inicial: CostosOperador = {
    ...COSTOS_OPERADOR_VACIO,
    recargoGeneral: ajustes.margenGanancia || 0,
    productos: {},
  };
  for (const p of productos) {
    if (typeof p.costo === "number" && p.costo > 0) inicial.productos[p.id] = { costo: Math.round(p.costo) };
  }
  await guardarCostosOperador(inicial);
  return inicial;
}

export async function guardarCostosOperador(costos: CostosOperador) {
  await escribirJsonData(ARCHIVO, { ...costos, inicializado: true });
}

export async function actualizarCostoCompraOperador(costosNuevos: Record<string, number>) {
  const entradas = Object.entries(costosNuevos).filter(([, c]) => Number.isFinite(c) && c > 0);
  if (entradas.length === 0) return;
  const costos = await leerCostosOperador();
  for (const [id, costo] of entradas) {
    costos.productos[id] = { ...(costos.productos[id] ?? {}), costo: Math.round(costo) };
  }
  await guardarCostosOperador(costos);
}
