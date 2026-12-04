import { randomUUID } from "crypto";
import { escribirJsonData, leerJsonData } from "@/lib/data-fs";
import { leerProductos } from "@/lib/productos";
import { guardarStockFranquicia } from "@/lib/stock-franquicia";

export type LineaPedidoFranquicia = {
  productoId: string;
  codigo: string;
  nombre: string;
  grupo: string;
  cantidad: number;
  precioFranquicia?: number;
};

export type PedidoFranquicia = {
  id: string;
  numero: number;
  franquiciaId: string;
  franquiciadoNombre: string;
  creadoEn: string;
  estado: "armado" | "cotizado" | "entregado";
  lineas: LineaPedidoFranquicia[];
};

export async function leerPedidosFranquicia() {
  const lista = await leerJsonData<PedidoFranquicia[]>("pedidos-franquicia.json", []);
  return Array.isArray(lista) ? lista : [];
}

export async function crearPedidoFranquicia(datos: {
  franquiciaId: string;
  franquiciadoNombre: string;
  lineas: { productoId: string; cantidad: number }[];
  etiquetaGrupo: Record<string, string>;
}) {
  const productos = await leerProductos();
  const lineas: LineaPedidoFranquicia[] = [];
  for (const linea of datos.lineas) {
    const cantidad = Math.round(Number(linea.cantidad));
    if (!Number.isFinite(cantidad) || cantidad < 1) continue;
    const producto = productos.find((p) => p.id === linea.productoId);
    if (!producto) return { error: "Hay un producto que ya no está en el catálogo." as const };
    const previa = lineas.find((l) => l.productoId === producto.id);
    if (previa) previa.cantidad += cantidad;
    else {
      lineas.push({
        productoId: producto.id,
        codigo: producto.codigo,
        nombre: producto.nombre,
        grupo: datos.etiquetaGrupo[producto.seccion] ?? producto.seccion,
        cantidad,
      });
    }
  }
  if (lineas.length === 0) return { error: "Agregá al menos un producto." as const };
  const pedidos = await leerPedidosFranquicia();
  const numero = pedidos.reduce((max, p) => Math.max(max, p.numero || 0), 0) + 1;
  const pedido: PedidoFranquicia = {
    id: randomUUID(),
    numero,
    franquiciaId: datos.franquiciaId,
    franquiciadoNombre: datos.franquiciadoNombre,
    creadoEn: new Date().toISOString(),
    estado: "armado",
    lineas,
  };
  pedidos.unshift(pedido);
  await escribirJsonData("pedidos-franquicia.json", pedidos);
  return { ok: true as const, numero };
}

export async function cotizarPedidoFranquicia(datos: {
  id: string;
  precios: { productoId: string; precio: number }[];
  entregar: boolean;
}) {
  const pedidos = await leerPedidosFranquicia();
  const pedido = pedidos.find((p) => p.id === datos.id);
  if (!pedido) return { error: "No encontramos ese pedido." as const };
  if (pedido.estado === "entregado") return { error: "Ese pedido ya se entregó." as const };
  for (const linea of pedido.lineas) {
    const precio = datos.precios.find((p) => p.productoId === linea.productoId);
    if (!precio || !Number.isFinite(precio.precio) || precio.precio < 0) {
      return { error: `Falta el precio de franquicia de ${linea.nombre}.` as const };
    }
    linea.precioFranquicia = Math.round(precio.precio);
  }
  pedido.estado = datos.entregar ? "entregado" : "cotizado";
  if (datos.entregar) {
    for (const linea of pedido.lineas) {
      const { stockFranquicia } = await import("@/lib/stock-franquicia");
      const actual = await stockFranquicia(pedido.franquiciaId, linea.productoId);
      await guardarStockFranquicia(pedido.franquiciaId, linea.productoId, actual + linea.cantidad);
    }
  }
  await escribirJsonData("pedidos-franquicia.json", pedidos);
  return { ok: true as const, numero: pedido.numero, estado: pedido.estado };
}
