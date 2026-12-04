import { escribirJsonData, leerJsonData } from "@/lib/data-fs";

type MapaStock = Record<string, Record<string, number>>;

const ARCHIVO = "stock-franquicias.json";

export async function leerStockFranquicias(): Promise<MapaStock> {
  const raw = await leerJsonData<MapaStock>(ARCHIVO, {});
  return raw && typeof raw === "object" ? raw : {};
}

export async function stockFranquicia(franquiciaId: string, productoId: string) {
  const mapa = await leerStockFranquicias();
  const valor = mapa[franquiciaId]?.[productoId];
  return typeof valor === "number" ? valor : 0;
}

export async function guardarStockFranquicia(franquiciaId: string, productoId: string, stock: number) {
  const mapa = await leerStockFranquicias();
  const local = { ...(mapa[franquiciaId] ?? {}) };
  local[productoId] = Math.round(stock);
  mapa[franquiciaId] = local;
  await escribirJsonData(ARCHIVO, mapa);
  return local[productoId];
}

export async function aplicarStockFranquicia(
  franquiciaId: string,
  movimientos: { productoId: string; cantidad: number }[],
  permitirNegativo: boolean,
) {
  const mapa = await leerStockFranquicias();
  const local = { ...(mapa[franquiciaId] ?? {}) };
  if (!permitirNegativo) {
    for (const mov of movimientos) {
      const actual = typeof local[mov.productoId] === "number" ? local[mov.productoId] : 0;
      if (actual < mov.cantidad) return { error: mov.productoId, quedan: actual };
    }
  }
  for (const mov of movimientos) {
    const actual = typeof local[mov.productoId] === "number" ? local[mov.productoId] : 0;
    local[mov.productoId] = permitirNegativo ? actual - mov.cantidad : actual - mov.cantidad;
  }
  mapa[franquiciaId] = local;
  await escribirJsonData(ARCHIVO, mapa);
  return { ok: true as const };
}
