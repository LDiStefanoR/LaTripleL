import { actualizarCostoCompraOperador, leerCostosOperador } from "@/lib/costos-operador";
import { leerPedidosFranquicia } from "@/lib/pedidos-franquicia";
import { guardarProductos, leerProductos } from "@/lib/productos";

/**
 * Una compra del operador a su proveedor carga el costo del operador.
 * Si el local ya tiene un costo de reventa para ese artículo, se respeta.
 */
export async function conCostoDeCompra<T extends object>(
  lineas: { productoId: string; costo?: number }[],
  tarea: () => Promise<T>,
): Promise<T> {
  await leerCostosOperador();
  const [antes, pedidos] = await Promise.all([leerProductos(), leerPedidosFranquicia()]);
  const revendidos = new Set<string>();
  for (const pedido of pedidos) {
    if (pedido.estado === "armado") continue;
    for (const l of pedido.lineas) if ((l.recibido ?? 0) > 0) revendidos.add(l.productoId);
  }
  const previo = new Map(antes.map((p) => [p.id, { costo: p.costo, margen: p.margen }]));
  const resultado = await tarea();
  if ("error" in resultado) return resultado;

  const compras: Record<string, number> = {};
  for (const l of lineas) {
    const costo = Number(l.costo);
    if (l.productoId && Number.isFinite(costo) && costo > 0) compras[l.productoId] = costo;
  }
  await actualizarCostoCompraOperador(compras);

  const restaurar = Object.keys(compras).filter((id) => revendidos.has(id) && previo.get(id)?.costo != null);
  if (restaurar.length > 0) {
    const productos = await leerProductos();
    for (const id of restaurar) {
      const p = productos.find((x) => x.id === id);
      const anterior = previo.get(id);
      if (!p || !anterior) continue;
      p.costo = anterior.costo;
      if (anterior.margen === undefined) delete p.margen;
      else p.margen = anterior.margen;
    }
    await guardarProductos(productos);
  }
  return resultado;
}
