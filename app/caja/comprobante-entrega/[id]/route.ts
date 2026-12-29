import { NextRequest } from "next/server";
import { formatoPesos, nombreVitrina } from "@/lib/format";
import { ID_FRANQUICIA_CASA } from "@/lib/franquicias";
import { leerPedidosFranquicia } from "@/lib/pedidos-franquicia";
import {
  enviadoLineaFranquicia,
  numeroComprobanteFranquicia,
  pedidoParaLocal,
  pedidoProcesado,
  totalPedidoFranquicia,
} from "@/lib/pedidos-franquicia-modelo";
import { permisosCajaDe } from "@/lib/permisos-caja";
import { esFranquiciada, puedeAdministrarFranquicias, puedeCobrar } from "@/lib/roles";
import { getSesion } from "@/lib/sesion";
import { armarTablaPdf } from "@/lib/tabla-pdf";
import { buscarUsuarioPorEmail } from "@/lib/usuarios";
import { fechaHoraVenta } from "@/lib/venta-texto";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const sesion = await getSesion();
  if (!sesion || !puedeCobrar(sesion.rol)) return new Response("No autorizado", { status: 401 });
  const { id } = await context.params;
  const original = (await leerPedidosFranquicia()).find((p) => p.id === id);
  if (!original) return new Response("No encontramos ese comprobante.", { status: 404 });
  if (!puedeAdministrarFranquicias(sesion.rol)) {
    const usuario = await buscarUsuarioPorEmail(sesion.email);
    const permisos = permisosCajaDe(sesion.rol, usuario?.permisosCaja);
    if (!permisos.includes("stock") && !permisos.includes("pedidos") && !permisos.includes("listados")) {
      return new Response("No autorizado", { status: 401 });
    }
    const localId = esFranquiciada(sesion.rol)
      ? usuario?.franquiciaId || usuario?.id || ID_FRANQUICIA_CASA
      : usuario?.franquiciaId || ID_FRANQUICIA_CASA;
    if (original.franquiciaId !== localId) return new Response("No autorizado", { status: 401 });
  }
  if (!pedidoProcesado(original)) return new Response("Ese pedido todavía no fue procesado.", { status: 409 });

  // El comprobante de entrega nunca incluye costos ni márgenes del operador.
  const pedido = pedidoParaLocal(original);
  const numero = numeroComprobanteFranquicia(pedido);
  const cuando = fechaHoraVenta(pedido.enviadoEn || pedido.recibidoEn || pedido.creadoEn);
  let unidades = 0;
  const filas = pedido.lineas
    .map((l) => ({ l, cantidad: enviadoLineaFranquicia(l, pedido.estado) }))
    .filter(({ cantidad }) => cantidad > 0)
    .map(({ l, cantidad }) => {
      unidades += cantidad;
      const precio = l.precioFranquicia ?? 0;
      return [l.codigo, nombreVitrina(l.nombre), String(cantidad), formatoPesos(precio), formatoPesos(precio * cantidad)];
    });
  filas.push(["", "TOTAL", String(unidades), "", formatoPesos(totalPedidoFranquicia(pedido))]);
  const archivo = await armarTablaPdf({
    titulo: `Comprobante de entrega ${numero}`,
    detalle: `Pedido ${pedido.numero} · ${pedido.franquiciadoNombre} · ${cuando.dia} ${cuando.hora}`,
    columnas: ["Código", "Producto", "Cantidad", "Costo unitario", "Subtotal"],
    filas,
  });
  return new Response(new Uint8Array(archivo), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${numero}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
