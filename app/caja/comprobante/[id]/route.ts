import { NextRequest } from "next/server";
import { buscarVentaCaja } from "@/lib/caja";
import { armarFacturaA4, armarTicket } from "@/lib/comprobante-caja";
import { puedeCobrar } from "@/lib/roles";
import { getSesion } from "@/lib/sesion";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const sesion = await getSesion();
  if (!sesion || !puedeCobrar(sesion.rol)) {
    return new Response("No autorizado", { status: 401 });
  }
  const { id } = await context.params;
  const venta = await buscarVentaCaja(id);
  if (!venta) return new Response("No encontramos esa venta.", { status: 404 });

  const formato = request.nextUrl.searchParams.get("formato");
  const notaId = request.nextUrl.searchParams.get("nota");
  const nota = notaId ? venta.devoluciones?.find((d) => d.id === notaId) : undefined;
  if (notaId && !nota) return new Response("No encontramos esa nota de crédito.", { status: 404 });
  const documento = nota
    ? {
        ...venta,
        creadoEn: nota.creadoEn,
        formaPago: "nota-credito",
        total: nota.total,
        fiscal: nota.fiscal ?? venta.fiscal,
        lineas: nota.lineas.map((l) => ({
          productoId: l.productoId,
          codigo: l.codigo,
          nombre: l.nombre,
          precio: l.precio,
          cantidad: l.cantidad,
          descontoStock: false,
        })),
      }
    : venta;
  const archivo = formato === "ticket" ? await armarTicket(documento) : await armarFacturaA4(documento);
  const estilo = formato === "ticket" ? "ticket" : "a4";
  const nombre = `${nota ? "nota-credito" : "factura"}-${venta.numero}-${estilo}.pdf`;
  return new Response(new Uint8Array(archivo), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${nombre}"`,
      "Cache-Control": "no-store",
    },
  });
}
