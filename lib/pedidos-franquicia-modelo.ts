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
  /** armado = en el operador; cotizado = enviado al local; parcial/recibido = avance de entrada; entregado = legado. */
  estado: "armado" | "cotizado" | "parcial" | "recibido" | "entregado";
  lineas: LineaPedidoFranquicia[];
  enviadoEn?: string;
  recibidoEn?: string;
};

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
  if (estado === "recibido" || estado === "entregado") return "Recibido";
  if (estado === "parcial") return "Parcial";
  if (estado === "cotizado") return "En camino";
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
    despachado: !armado,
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
