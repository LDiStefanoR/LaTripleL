import { randomUUID } from "crypto";
import { escribirJsonData, leerJsonData } from "@/lib/data-fs";
import { ID_FRANQUICIA_CASA } from "@/lib/franquicias";
import { leerAjustes } from "@/lib/ajustes";
import { guardarProductos, leerProductos } from "@/lib/productos";
import { precioLista } from "@/lib/precios";
import { aplicarStockFranquicia, guardarStockFranquicia, leerStockFranquicias, stockFranquicia } from "@/lib/stock-franquicia";
import { guardarCostosOperador, leerCostosOperador } from "@/lib/costos-operador";
import {
  enviadoLineaFranquicia,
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

export type LineaDespacho = {
  productoId: string;
  enviado: number;
  precio: number;
  costo: number | null;
  recargo: number | null;
};

type DatosDespacho = {
  id: string;
  lineas: LineaDespacho[];
  despachar: boolean;
  operador?: string;
};

let colaDespacho: Promise<unknown> = Promise.resolve();

/** El operador guarda el borrador o procesa el pedido: suma stock al local y emite el comprobante. */
export function despacharPedidoFranquicia(datos: DatosDespacho) {
  const tarea = colaDespacho.then(
    () => procesarDespacho(datos),
    () => procesarDespacho(datos),
  );
  colaDespacho = tarea.catch(() => undefined);
  return tarea;
}

async function procesarDespacho(datos: DatosDespacho) {
  const pedidos = await leerPedidosFranquicia();
  const pedido = pedidos.find((p) => p.id === datos.id);
  if (!pedido) return { error: "No encontramos ese pedido." as const };
  if (pedido.estado !== "armado" && pedido.estado !== "cotizado") {
    return { error: "Ese pedido ya fue procesado." as const };
  }
  if (!datos.despachar && pedido.estado === "cotizado") {
    return { error: "Ese pedido está listo para procesar." as const };
  }
  const productos = await leerProductos();
  const costos = await leerCostosOperador();

  for (const nueva of datos.lineas) {
    if (pedido.lineas.some((l) => l.productoId === nueva.productoId)) continue;
    if (!(nueva.enviado > 0)) continue;
    const producto = productos.find((p) => p.id === nueva.productoId);
    if (!producto) return { error: "Hay un producto que ya no está en el catálogo." as const };
    pedido.lineas.push({
      productoId: producto.id,
      codigo: producto.codigo,
      nombre: producto.nombre,
      grupo: producto.seccion,
      cantidad: 0,
    });
  }

  let unidades = 0;
  for (const linea of pedido.lineas) {
    const dato = datos.lineas.find((d) => d.productoId === linea.productoId);
    const enviado = Math.max(0, Math.round(Number(dato?.enviado) || 0));
    const precio = Math.max(0, Math.round(Number(dato?.precio) || 0));
    if (datos.despachar && enviado > 0 && precio < 1) {
      return { error: `Falta el precio de ${linea.nombre}.` as const };
    }
    if (datos.despachar && enviado > 0 && !productos.some((p) => p.id === linea.productoId)) {
      return { error: `${linea.nombre} ya no está en el catálogo.` as const };
    }
    linea.enviado = enviado;
    if (precio > 0) linea.precioFranquicia = precio;
    else delete linea.precioFranquicia;

    const costo = dato?.costo != null && Number.isFinite(dato.costo) && dato.costo > 0 ? Math.round(dato.costo) : null;
    const recargo =
      dato?.recargo != null && Number.isFinite(dato.recargo) && dato.recargo >= -100 && dato.recargo <= 1000
        ? Math.round(dato.recargo * 10) / 10
        : null;
    if (costo != null) linea.costoOperador = costo;
    else delete linea.costoOperador;
    if (recargo != null) linea.recargoOperador = recargo;
    else delete linea.recargoOperador;

    if (dato) {
      const propio = { ...(costos.productos[linea.productoId] ?? {}) };
      if (costo != null) propio.costo = costo;
      if (recargo != null) {
        if (recargo === costos.recargoGeneral) delete propio.recargo;
        else propio.recargo = recargo;
      }
      costos.productos[linea.productoId] = propio;
    }
    unidades += enviado;
  }
  pedido.lineas = pedido.lineas.filter((l) => l.cantidad > 0 || (l.enviado ?? 0) > 0);
  if (datos.despachar && unidades < 1) {
    return { error: "Marcá al menos un producto para enviar." as const };
  }
  if (datos.despachar) {
    const [ajustes, stocks] = await Promise.all([leerAjustes(), leerStockFranquicias()]);
    const esCasa = !pedido.franquiciaId || pedido.franquiciaId === ID_FRANQUICIA_CASA;
    const local = stocks[pedido.franquiciaId] ?? {};
    const movimientos: { productoId: string; cantidad: number }[] = [];
    for (const linea of pedido.lineas) {
      const enviado = linea.enviado ?? 0;
      const anteriorRecibido = typeof linea.recibido === "number" ? linea.recibido : 0;
      linea.recibido = enviado;
      const delta = enviado - anteriorRecibido;
      const producto = productos.find((p) => p.id === linea.productoId);
      if (enviado < 1 || !producto) continue;
      const antes = esCasa
        ? typeof producto.stock === "number" ? producto.stock : 0
        : local[producto.id] ?? 0;
      linea.stockAnterior = antes;
      linea.stockNuevo = antes + Math.max(0, delta);
      if (delta > 0) {
        if (esCasa) producto.stock = linea.stockNuevo;
        else movimientos.push({ productoId: producto.id, cantidad: -delta });
      }
      producto.costo = linea.precioFranquicia as number;
      const venta = precioLista(producto, ajustes);
      producto.margen = Math.round(((venta - producto.costo) / producto.costo) * 1000) / 10;
    }
    const ahora = new Date().toISOString();
    pedido.estado = "recibido";
    pedido.enviadoEn = ahora;
    pedido.recibidoEn = ahora;
    pedido.comprobante = pedido.numero;
    if (datos.operador) pedido.despachadoPor = datos.operador;
    // Se registra primero el pedido para que un reintento no vuelva a sumar el stock.
    await escribirJsonData("pedidos-franquicia.json", pedidos);
    await guardarProductos(productos);
    if (movimientos.length > 0) await aplicarStockFranquicia(pedido.franquiciaId, movimientos, true);
    await guardarCostosOperador(costos);
    return { ok: true as const, numero: pedido.numero, estado: pedido.estado, unidades };
  }
  await guardarCostosOperador(costos);
  await escribirJsonData("pedidos-franquicia.json", pedidos);
  return { ok: true as const, numero: pedido.numero, estado: pedido.estado, unidades };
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
    return { error: "El operador central todavía no envió este pedido." as const };
  }
  if (pedido.estado === "recibido" || pedido.estado === "entregado") {
    return { error: "Ese pedido ya está recibido por completo." as const };
  }

  await leerCostosOperador();
  const productos = await leerProductos();
  const ajustes = await leerAjustes();
  const esCasa = datos.franquiciaId === ID_FRANQUICIA_CASA;
  let unidades = 0;
  const movimientos: { productoId: string; delta: number }[] = [];

  for (const linea of pedido.lineas) {
    const enviado = enviadoLineaFranquicia(linea, pedido.estado);
    const anterior = recibidoLineaFranquicia(linea, pedido.estado);
    if (enviado < 1) {
      linea.recibido = anterior;
      continue;
    }
    const marcada = datos.lineas.find((l) => l.productoId === linea.productoId);
    if (!marcada) continue;
    const nuevo = Math.round(Number(marcada.recibido));
    if (!Number.isFinite(nuevo) || nuevo < anterior) {
      return { error: `La cantidad recibida de ${linea.nombre} no puede bajar de ${anterior}.` as const };
    }
    if (nuevo > enviado) {
      return { error: `De ${linea.nombre} el operador envió ${enviado}. No podés ingresar más.` as const };
    }
    const costo = typeof linea.precioFranquicia === "number" ? linea.precioFranquicia : 0;
    if (costo < 1) return { error: `Falta el precio de costo de ${linea.nombre}.` as const };
    const precioVenta = Math.round(Number(marcada.precioVenta));
    if (!Number.isFinite(precioVenta) || precioVenta < 1) {
      return { error: `Ingresá el precio de venta de ${linea.nombre}.` as const };
    }

    const producto = productos.find((p) => p.id === linea.productoId);
    if (!producto) return { error: `${linea.nombre} ya no está en el catálogo.` as const };

    const delta = nuevo - anterior;
    if (delta > 0) {
      if (esCasa) {
        const actual = typeof producto.stock === "number" ? producto.stock : 0;
        producto.stock = actual + delta;
      } else {
        movimientos.push({ productoId: linea.productoId, delta });
      }
      unidades += delta;
      producto.costo = costo;
    }

    producto.precio = precioBase(precioVenta, producto.seccion, ajustes.ajustePorSeccion);
    producto.precioMayorista = Math.round(producto.precio * 0.9);
    if (typeof producto.costo === "number" && producto.costo > 0) {
      producto.margen = Math.round(((precioVenta - producto.costo) / producto.costo) * 1000) / 10;
    }
    linea.recibido = nuevo;
  }

  for (const m of movimientos) {
    const actual = await stockFranquicia(datos.franquiciaId, m.productoId);
    await guardarStockFranquicia(datos.franquiciaId, m.productoId, actual + m.delta);
  }

  const completo = pedido.lineas.every(
    (l) => recibidoLineaFranquicia(l, pedido.estado) >= enviadoLineaFranquicia(l, pedido.estado),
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

