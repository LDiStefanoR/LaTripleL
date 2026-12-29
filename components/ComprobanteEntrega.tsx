import { formatoPesos, nombreVitrina } from "@/lib/format";
import {
  enviadoLineaFranquicia,
  numeroComprobanteFranquicia,
  totalPedidoFranquicia,
  type PedidoFranquicia,
} from "@/lib/pedidos-franquicia-modelo";
import { fechaHoraVenta } from "@/lib/venta-texto";

/** Comprobante de entrega del operador al local. Solo usa datos visibles para el local. */
export function ComprobanteEntrega({ pedido }: { pedido: PedidoFranquicia }) {
  const cuando = fechaHoraVenta(pedido.enviadoEn || pedido.recibidoEn || pedido.creadoEn);
  const enviadas = pedido.lineas.filter((l) => enviadoLineaFranquicia(l, pedido.estado) > 0);
  const faltantes = pedido.lineas.filter((l) => enviadoLineaFranquicia(l, pedido.estado) < 1 && l.cantidad > 0);
  const unidades = enviadas.reduce((s, l) => s + enviadoLineaFranquicia(l, pedido.estado), 0);

  return (
    <article className="rounded-2xl border border-neutral-200 bg-white p-4 text-neutral-900 shadow-lg">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-dashed border-neutral-300 pb-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-neutral-500">Comprobante de entrega</p>
          <h3 className="font-display text-2xl font-bold">{numeroComprobanteFranquicia(pedido)}</h3>
          <p className="text-sm text-neutral-600">
            Pedido {pedido.numero} · {pedido.franquiciadoNombre} · {cuando.dia} {cuando.hora}
          </p>
          {pedido.despachadoPor && <p className="text-xs text-neutral-500">Procesado por {pedido.despachadoPor}</p>}
        </div>
        <a
          href={`/caja/comprobante-entrega/${pedido.id}`}
          target="_blank"
          rel="noreferrer"
          className="rounded-xl bg-neutral-900 px-3 py-2 text-sm font-bold text-white hover:bg-neutral-700"
        >
          🧾 Ver / imprimir PDF
        </a>
      </header>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="text-left text-[11px] font-black uppercase text-neutral-500">
            <tr>
              <th className="py-1 pr-2">Producto</th>
              <th className="px-2 py-1 text-right">Cant.</th>
              <th className="px-2 py-1 text-right">Costo c/u</th>
              <th className="px-2 py-1 text-right">Subtotal</th>
              <th className="py-1 pl-2 text-right">Stock local</th>
            </tr>
          </thead>
          <tbody>
            {enviadas.map((l) => {
              const cantidad = enviadoLineaFranquicia(l, pedido.estado);
              const precio = l.precioFranquicia ?? 0;
              return (
                <tr key={l.productoId} className="border-t border-neutral-100">
                  <td className="py-1.5 pr-2">
                    <span className="text-neutral-500">{l.codigo}</span> · <span className="font-bold">{nombreVitrina(l.nombre)}</span>
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{cantidad}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{formatoPesos(precio)}</td>
                  <td className="px-2 py-1.5 text-right font-bold tabular-nums">{formatoPesos(precio * cantidad)}</td>
                  <td className="py-1.5 pl-2 text-right text-xs font-bold text-emerald-700 tabular-nums">
                    {typeof l.stockAnterior === "number" && typeof l.stockNuevo === "number"
                      ? `${l.stockAnterior} → ${l.stockNuevo}`
                      : `+${cantidad}`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 flex justify-between border-t border-dashed border-neutral-300 pt-3 text-lg font-black">
        <span>Total · {unidades} u.</span>
        <span>{formatoPesos(totalPedidoFranquicia(pedido))}</span>
      </p>
      {faltantes.length > 0 && (
        <p className="mt-2 text-xs text-neutral-500">
          No enviados: {faltantes.map((l) => nombreVitrina(l.nombre)).join(" · ")}
        </p>
      )}
    </article>
  );
}
