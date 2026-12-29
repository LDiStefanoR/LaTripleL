import { randomUUID } from "crypto";
import type { ControlInventario } from "@/lib/control-inventario-modelo";
import { escribirJsonData, leerJsonData } from "@/lib/data-fs";
import { ID_FRANQUICIA_CASA } from "@/lib/franquicias";
import { guardarProductos, leerProductos } from "@/lib/productos";
import { guardarStockFranquicia, ponerStockFranquiciaEnCero } from "@/lib/stock-franquicia";

type Registro = {
  activos: Record<string, ControlInventario>;
  historial: {
    id: string;
    local: string;
    empleado: string;
    iniciadoEn: string;
    cerradoEn: string;
    unidadesAnteriores: number;
    productosContados: number;
    unidadesContadas: number;
  }[];
};

const ARCHIVO = "control-inventario.json";

function clave(local: string) {
  return local || ID_FRANQUICIA_CASA;
}

async function leer(): Promise<Registro> {
  const raw = await leerJsonData<Partial<Registro>>(ARCHIVO, {});
  return {
    activos: raw?.activos && typeof raw.activos === "object" ? raw.activos : {},
    historial: Array.isArray(raw?.historial) ? raw.historial : [],
  };
}

export async function controlInventarioActivo(local: string) {
  return (await leer()).activos[clave(local)] ?? null;
}

export async function iniciarControlInventario(local: string, empleado: string) {
  const registro = await leer();
  const id = clave(local);
  if (registro.activos[id]) return { error: "Ya hay un control de inventario en curso." as const };
  const productos = await leerProductos();
  let anteriores = 0;
  if (id === ID_FRANQUICIA_CASA) {
    for (const p of productos) {
      if (typeof p.stock === "number" && p.stock > 0) anteriores += p.stock;
      p.stock = 0;
    }
    await guardarProductos(productos);
  } else {
    anteriores = await ponerStockFranquiciaEnCero(id, productos.map((p) => p.id));
  }
  const control: ControlInventario = {
    id: randomUUID(),
    iniciadoEn: new Date().toISOString(),
    empleado,
    unidadesAnteriores: anteriores,
    contados: {},
  };
  registro.activos[id] = control;
  await escribirJsonData(ARCHIVO, registro);
  return { control, productos: productos.length };
}

export async function contarControlInventario(local: string, productoId: string, cantidad: number) {
  const registro = await leer();
  const id = clave(local);
  const control = registro.activos[id];
  if (!control) return { error: "No hay un control de inventario en curso." as const };
  const unidades = Math.round(cantidad);
  if (!Number.isFinite(unidades) || unidades < 0 || unidades > 100000) {
    return { error: "Ingresá una cantidad válida." as const };
  }
  const productos = await leerProductos();
  const producto = productos.find((p) => p.id === productoId);
  if (!producto) return { error: "No encontramos ese producto." as const };
  if (id === ID_FRANQUICIA_CASA) {
    producto.stock = unidades;
    await guardarProductos(productos);
  } else {
    await guardarStockFranquicia(id, productoId, unidades);
  }
  control.contados[productoId] = unidades;
  await escribirJsonData(ARCHIVO, registro);
  return { ok: true as const, producto, unidades };
}

export async function cerrarControlInventario(local: string) {
  const registro = await leer();
  const id = clave(local);
  const control = registro.activos[id];
  if (!control) return { error: "No hay un control de inventario en curso." as const };
  const valores = Object.values(control.contados);
  const cierre = {
    id: control.id,
    local: id,
    empleado: control.empleado,
    iniciadoEn: control.iniciadoEn,
    cerradoEn: new Date().toISOString(),
    unidadesAnteriores: control.unidadesAnteriores,
    productosContados: valores.length,
    unidadesContadas: valores.reduce((s, v) => s + v, 0),
  };
  delete registro.activos[id];
  registro.historial = [cierre, ...registro.historial].slice(0, 30);
  await escribirJsonData(ARCHIVO, registro);
  return { cierre };
}
