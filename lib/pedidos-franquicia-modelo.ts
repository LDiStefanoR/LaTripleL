/** Tipos y helpers puros de pedidos de franquicia (seguros para componentes cliente). */

export type LineaPedidoFranquicia = {
  productoId: string;
  codigo: string;
  nombre: string;
  grupo: string;
  cantidad: number;
  /** Precio de costo que el operador cobra a la franquicia. */
  precioFranquicia?: number;
  /** Unidades ya ingresadas al stock del local. */
  recibido?: number;
};

export type PedidoFranquicia = {
  id: string;
  numero: number;
  franquiciaId: string;
  franquiciadoNombre: string;
  creadoEn: string;
  /** armado/cotizado = pendiente de recepción; parcial/recibido = avance de entrada; entregado = legado ya sumado al stock. */
  estado: "armado" | "cotizado" | "parcial" | "recibido" | "entregado";
  lineas: LineaPedidoFranquicia[];
  recibidoEn?: string;
};

export function recibidoLineaFranquicia(
  linea: LineaPedidoFranquicia,
  estado: PedidoFranquicia["estado"],
) {
  if (typeof linea.recibido === "number") return Math.max(0, Math.round(linea.recibido));
  // Legado: "entregado" ya sumaba el pedido completo al stock.
  if (estado === "entregado" || estado === "recibido") return Math.max(0, Math.round(linea.cantidad));
  return 0;
}

export function etiquetaEstadoPedidoFranquicia(estado: PedidoFranquicia["estado"]) {
  if (estado === "recibido" || estado === "entregado") return "Recibido";
  if (estado === "parcial") return "Parcial";
  return "Pendiente";
}
