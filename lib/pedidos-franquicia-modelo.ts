/** Tipos y helpers puros de pedidos de franquicia (seguros para componentes cliente). */

export type LineaPedidoFranquicia = {
  productoId: string;
  codigo: string;
  nombre: string;
  grupo: string;
  cantidad: number;
  /** Precio de costo que el operador cobra a la franquicia. */
  precioFranquicia?: number;
  /** Unidades que el operador envía. 0 = no se envía. */
  enviado?: number;
  /** Unidades ya ingresadas al stock del local. */
  recibido?: number;
  /** Stock del local antes y después de procesar el pedido. */
  stockAnterior?: number;
  stockNuevo?: number;
  /** Costo de compra del operador. Solo lo ve el operador central. */
  costoOperador?: number;
  /** Recargo del operador sobre su costo. Solo lo ve el operador central. */
  recargoOperador?: number;
};

export type PedidoFranquicia = {
  id: string;
  numero: number;
  franquiciaId: string;
  franquiciadoNombre: string;
  creadoEn: string;
  /** armado = en el operador; recibido = procesado por el operador y sumado al stock; cotizado/parcial/entregado = legados. */
  estado: "armado" | "cotizado" | "parcial" | "recibido" | "entregado";
  lineas: LineaPedidoFranquicia[];
  enviadoEn?: string;
  recibidoEn?: string;
  /** Número del comprobante de entrega al local. */
  comprobante?: number;
  despachadoPor?: string;
};

export function pedidoProcesado(pedido: Pick<PedidoFranquicia, "estado">) {
  return pedido.estado === "recibido" || pedido.estado === "entregado";
}

export function numeroComprobanteFranquicia(pedido: Pick<PedidoFranquicia, "comprobante" | "numero">) {
  return `ENT-${String(pedido.comprobante ?? pedido.numero).padStart(6, "0")}`;
}

export function enviadoLineaFranquicia(linea: LineaPedidoFranquicia, estado: PedidoFranquicia["estado"]) {
  if (estado === "armado") return 0;
  if (typeof linea.enviado === "number") return Math.max(0, Math.round(linea.enviado));
  return Math.max(0, Math.round(linea.cantidad));
}

export function recibidoLineaFranquicia(
  linea: LineaPedidoFranquicia,
  estado: PedidoFranquicia["estado"],
) {
  if (typeof linea.recibido === "number") return Math.max(0, Math.round(linea.recibido));
  // Legado: "entregado" ya sumaba el pedido completo al stock.
  if (estado === "entregado" || estado === "recibido") return enviadoLineaFranquicia(linea, estado);
  return 0;
}

export function etiquetaEstadoPedidoFranquicia(estado: PedidoFranquicia["estado"]) {
  if (estado === "recibido" || estado === "entregado") return "Entregado";
  if (estado === "parcial") return "Parcial";
  if (estado === "cotizado") return "Falta entregar";
  return "Pendiente";
}

export function totalPedidoFranquicia(pedido: PedidoFranquicia) {
  return pedido.lineas.reduce(
    (suma, l) => suma + (l.precioFranquicia ?? 0) * enviadoLineaFranquicia(l, pedido.estado),
    0,
  );
}

/** Quita todo dato interno del operador antes de mostrarle el pedido al local. */
export function pedidoParaLocal(pedido: PedidoFranquicia): PedidoFranquicia {
  return {
    id: pedido.id,
    numero: pedido.numero,
    franquiciaId: pedido.franquiciaId,
    franquiciadoNombre: pedido.franquiciadoNombre,
    creadoEn: pedido.creadoEn,
    estado: pedido.estado,
    ...(pedido.enviadoEn ? { enviadoEn: pedido.enviadoEn } : {}),
    ...(pedido.recibidoEn ? { recibidoEn: pedido.recibidoEn } : {}),
    ...(typeof pedido.comprobante === "number" ? { comprobante: pedido.comprobante } : {}),
    ...(pedido.despachadoPor ? { despachadoPor: pedido.despachadoPor } : {}),
    lineas: pedido.lineas.map((l) => ({
      productoId: l.productoId,
      codigo: l.codigo,
      nombre: l.nombre,
      grupo: l.grupo,
      cantidad: l.cantidad,
      ...(pedido.estado !== "armado" && typeof l.precioFranquicia === "number"
        ? { precioFranquicia: l.precioFranquicia }
        : {}),
      ...(pedido.estado !== "armado" && typeof l.enviado === "number" ? { enviado: l.enviado } : {}),
      ...(typeof l.recibido === "number" ? { recibido: l.recibido } : {}),
      ...(typeof l.stockAnterior === "number" ? { stockAnterior: l.stockAnterior } : {}),
      ...(typeof l.stockNuevo === "number" ? { stockNuevo: l.stockNuevo } : {}),
    })),
  };
}

export function filaListadoPedido(pedido: PedidoFranquicia) {
  const armado = pedido.estado === "armado";
  return {
    creadoEn: pedido.enviadoEn || pedido.creadoEn,
    numero: pedido.numero,
    franquicia: pedido.franquiciadoNombre || pedido.franquiciaId,
    estado: etiquetaEstadoPedidoFranquicia(pedido.estado),
    despachado: !armado && pedido.estado !== "cotizado",
    articulos: pedido.lineas.reduce(
      (s, l) => s + (armado ? l.cantidad : enviadoLineaFranquicia(l, pedido.estado)),
      0,
    ),
    total: totalPedidoFranquicia(pedido),
    lineas: pedido.lineas.map((l) => ({
      productoId: l.productoId,
      codigo: l.codigo,
      nombre: l.nombre,
      cantidad: enviadoLineaFranquicia(l, pedido.estado),
      precio: l.precioFranquicia ?? 0,
      ...(typeof l.costoOperador === "number" ? { costo: l.costoOperador } : {}),
    })),
  };
}
