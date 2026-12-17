import { randomUUID } from "crypto";
import { escribirJsonData, leerJsonData } from "@/lib/data-fs";
import { ID_FRANQUICIA_CASA } from "@/lib/franquicias";
import { leerAjustes } from "@/lib/ajustes";
import { guardarProductos, leerProductos } from "@/lib/productos";
import { guardarStockFranquicia, stockFranquicia } from "@/lib/stock-franquicia";
import {
  recibidoLineaFranquicia,
  type LineaPedidoFranquicia,
  type PedidoFranquicia,
} from "@/lib/pedidos-franquicia-modelo";

export type { LineaPedidoFranquicia, PedidoFranquicia } from "@/lib/pedidos-franquicia-modelo";
export {
  etiquetaEstadoPedidoFranquicia,
  recibidoLineaFranquicia,
} from "@/lib/pedidos-franquicia-modelo";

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
  if (pedido.estado === "recibido" || pedido.estado === "entregado") {
    return { error: "Ese pedido ya se recibió en el local." as const };
  }
  for (const linea of pedido.lineas) {
    const precio = datos.precios.find((p) => p.productoId === linea.productoId);
    if (!precio || !Number.isFinite(precio.precio) || precio.precio < 0) {
      return { error: `Falta el precio de franquicia de ${linea.nombre}.` as const };
    }
    linea.precioFranquicia = Math.round(precio.precio);
  }
  // El operador solo cotiza. La franquicia confirma la entrada real en "Entrada de stock".
  if (pedido.estado === "armado" || pedido.estado === "cotizado") {
    pedido.estado = "cotizado";
  }
  void datos.entregar;
  await escribirJsonData("pedidos-franquicia.json", pedidos);
  return { ok: true as const, numero: pedido.numero, estado: pedido.estado };
}

function precioBase(visible: number, seccion: string, extra: Record<string, number>) {
  const factor = 1 + (extra[seccion] ?? 0) / 100;
  return factor === 0 ? Math.round(visible) : Math.round(visible / factor);
}

/** Confirma recepción en el local: stock real + precio de venta al público. */
export async function recepcionarPedidoFranquicia(datos: {
  id: string;
  franquiciaId: string;
  lineas: { productoId: string; recibido: number; precioVenta: number }[];
}) {
  const pedidos = await leerPedidosFranquicia();
  const pedido = pedidos.find((p) => p.id === datos.id);
  if (!pedido) return { error: "No encontramos ese pedido." as const };
  if (pedido.franquiciaId !== datos.franquiciaId) {
    return { error: "Ese pedido no es de este local." as const };
  }
  if (pedido.estado === "armado") {
    return { error: "El operador central todavía no cargó el precio de costo." as const };
  }
  if (pedido.estado === "recibido" || pedido.estado === "entregado") {
    return { error: "Ese pedido ya está recibido por completo." as const };
  }
  const sinCosto = pedido.lineas.find(
    (l) => typeof l.precioFranquicia !== "number" || l.precioFranquicia < 0,
  );
  if (sinCosto) {
    return { error: `Falta el precio de costo de ${sinCosto.nombre}.` as const };
  }

  const productos = await leerProductos();
  const ajustes = await leerAjustes();
  const esCasa = datos.franquiciaId === ID_FRANQUICIA_CASA;
  let unidades = 0;

  for (const linea of pedido.lineas) {
    const marcada = datos.lineas.find((l) => l.productoId === linea.productoId);
    if (!marcada) continue;
    const anterior = recibidoLineaFranquicia(linea, pedido.estado);
    const pedidoNuevo = Math.round(Number(marcada.recibido));
    if (!Number.isFinite(pedidoNuevo) || pedidoNuevo < anterior) {
      return { error: `La cantidad recibida de ${linea.nombre} no puede bajar de ${anterior}.` as const };
    }
    const nuevo = Math.max(anterior, pedidoNuevo);
    const delta = nuevo - anterior;
    const precioVenta = Math.round(Number(marcada.precioVenta));
    if (!Number.isFinite(precioVenta) || precioVenta < 1) {
      return { error: `Ingresá el precio de venta de ${linea.nombre}.` as const };
    }

    const producto = productos.find((p) => p.id === linea.productoId);
    if (!producto) return { error: `${linea.nombre} ya no está en el catálogo.` as const };

    if (delta > 0) {
      if (esCasa) {
        const actual = typeof producto.stock === "number" ? producto.stock : 0;
        producto.stock = actual + delta;
      } else {
        const actual = await stockFranquicia(datos.franquiciaId, linea.productoId);
        await guardarStockFranquicia(datos.franquiciaId, linea.productoId, actual + delta);
      }
      unidades += delta;
    }

    producto.precio = precioBase(precioVenta, producto.seccion, ajustes.ajustePorSeccion);
    producto.precioMayorista = Math.round(producto.precio * 0.9);
    const costo = typeof linea.precioFranquicia === "number" ? linea.precioFranquicia : null;
    if (costo != null && costo > 0) {
      producto.costo = costo;
      producto.margen = Math.round(((precioVenta - costo) / costo) * 1000) / 10;
    }
    linea.recibido = nuevo;
  }

  const completo = pedido.lineas.every(
    (l) => recibidoLineaFranquicia(l, pedido.estado) >= l.cantidad,
  );
  const alguno = pedido.lineas.some((l) => recibidoLineaFranquicia(l, pedido.estado) > 0);
  pedido.estado = completo ? "recibido" : alguno ? "parcial" : "cotizado";
  if (completo) pedido.recibidoEn = new Date().toISOString();
  else delete pedido.recibidoEn;

  await guardarProductos(productos);
  await escribirJsonData("pedidos-franquicia.json", pedidos);
  return {
    ok: true as const,
    numero: pedido.numero,
    estado: pedido.estado,
    unidades,
  };
}
