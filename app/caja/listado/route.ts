import { NextRequest } from "next/server";
import { leerAjustes } from "@/lib/ajustes";
import { leerVentasCaja } from "@/lib/caja";
import { leerComprobantesCompra } from "@/lib/deposito";
import { leerRetirosCaja } from "@/lib/retiros-caja";
import { leerCuentas } from "@/lib/cuentas";
import { interesDeTicket } from "@/lib/deuda";
import { politicaDeCliente } from "@/lib/politica-cliente";
import { armarListado, esTipoListado, LISTADOS_CENTRALES } from "@/lib/listados";
import { leerCostosOperador } from "@/lib/costos-operador";
import { ID_FRANQUICIA_CASA } from "@/lib/franquicias";
import { leerPedidosFranquicia } from "@/lib/pedidos-franquicia";
import { filaListadoPedido, pedidoParaLocal } from "@/lib/pedidos-franquicia-modelo";
import { leerStockFranquicias } from "@/lib/stock-franquicia";
import { buscarUsuarioPorEmail } from "@/lib/usuarios";
import { precioLista } from "@/lib/precios";
import { leerProductos } from "@/lib/productos";
import { exigirPermisoCaja } from "@/lib/exigir-permiso";
import { esFranquiciada, puedeAdministrarFranquicias, puedeCobrar } from "@/lib/roles";
import { leerRubros } from "@/lib/rubros";
import { getSesion } from "@/lib/sesion";
import { armarTablaExcel } from "@/lib/tabla-excel";
import { armarTablaPdf } from "@/lib/tabla-pdf";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const sesion = await getSesion();
  if (!sesion || !puedeCobrar(sesion.rol) || !(await exigirPermisoCaja("listados"))) {
    return new Response("No autorizado", { status: 401 });
  }
  const tipo = request.nextUrl.searchParams.get("tipo") ?? "";
  if (!esTipoListado(tipo)) return new Response("Elegí un listado.", { status: 400 });
  const central = puedeAdministrarFranquicias(sesion.rol);
  if (!central && LISTADOS_CENTRALES.includes(tipo)) return new Response("No autorizado", { status: 401 });
  const usuario = central ? null : await buscarUsuarioPorEmail(sesion.email);
  const localId = central
    ? ""
    : esFranquiciada(sesion.rol)
      ? usuario?.franquiciaId || usuario?.id || ID_FRANQUICIA_CASA
      : usuario?.franquiciaId || ID_FRANQUICIA_CASA;
  const aislada = !central && localId !== ID_FRANQUICIA_CASA;
  const [pedidos, costosOperador, stocks] = await Promise.all([
    leerPedidosFranquicia(),
    central ? leerCostosOperador() : Promise.resolve(undefined),
    aislada ? leerStockFranquicias() : Promise.resolve(null),
  ]);
  const pedidosFranquicia = central
    ? pedidos.map(filaListadoPedido)
    : pedidos.filter((p) => p.franquiciaId === localId).map((p) => filaListadoPedido(pedidoParaLocal(p)));

  const [ajustes, productos, ventas, cuentas, comprobantes, retiros] = await Promise.all([
    leerAjustes(),
    leerProductos(),
    leerVentasCaja(),
    leerCuentas(),
    leerComprobantesCompra(),
    leerRetirosCaja(),
  ]);
  const rubros = await leerRubros(productos.map((p) => p.seccion));
  const etiqueta = Object.fromEntries(rubros.map((r) => [r.clave, r.etiqueta]));
  const tabla = armarListado(
    tipo,
    {
      productos: productos.map((p) => ({
        id: p.id,
        codigo: p.codigo,
        nombre: p.nombre,
        seccion: p.seccion,
        precio: precioLista(p, ajustes),
        stock: stocks ? stocks[localId]?.[p.id] ?? 0 : typeof p.stock === "number" ? p.stock : null,
        stockMinimo: typeof p.stockMinimo === "number" ? p.stockMinimo : null,
        costo: typeof p.costo === "number" ? p.costo : null,
      })),
      ventas: central
        ? ventas
        : ventas.filter((v) =>
            aislada
              ? v.franquiciaId === localId || !v.franquiciaId
              : !v.franquiciaId || v.franquiciaId === ID_FRANQUICIA_CASA,
          ),
      pedidosFranquicia,
      costosOperador,
      deudas: cuentas.clientes
        .map((cliente) => {
          const tickets = cuentas.tickets.filter(
            (t) => t.clienteId === cliente.id && t.estado === "vigente" && t.debe > 0,
          );
          const politica = politicaDeCliente(cliente, ajustes);
          const interes = tickets.reduce(
            (suma, ticket) => suma + interesDeTicket(ticket, undefined, politica).interes,
            0,
          );
          const semanas = tickets.reduce(
            (max, ticket) => Math.max(max, interesDeTicket(ticket, undefined, politica).semanas),
            0,
          );
          return {
            nombre: cliente.nombre,
            telefono: cliente.telefono,
            debe: tickets.reduce((suma, t) => suma + t.debe, 0),
            interes,
            semanas,
          };
        })
        .filter((d) => d.debe > 0),
      etiqueta,
      comprobantes: (central ? comprobantes : []).map((c) => ({
        numero: c.numero,
        fecha: c.fecha,
        proveedorNombre: c.proveedorNombre,
        origen: c.origen,
        articulos: c.lineas.length,
        total: c.total,
      })),
      retiros,
      pagos: cuentas.pagos
        .filter((p) => p.estado === "confirmado")
        .map((p) => {
          const cliente = cuentas.clientes.find((c) => c.id === p.clienteId);
          const ticket = cuentas.tickets.find((t) => t.id === p.ticketId);
          const factura = ticket?.numero || (p.nota.match(/factura\s+(\d+)/i)?.[1] ?? "");
          return {
            creadoEn: p.creadoEn,
            cliente: cliente?.nombre ?? "",
            factura,
            medio: p.medio,
            monto: p.monto,
            nota: p.nota,
          };
        }),
    },
    {
      desde: request.nextUrl.searchParams.get("desde") ?? "",
      hasta: request.nextUrl.searchParams.get("hasta") ?? "",
      q: request.nextUrl.searchParams.get("q") ?? "",
    },
  );
  const formato = request.nextUrl.searchParams.get("formato");
  if (formato === "xlsx") {
    const archivo = await armarTablaExcel({
      titulo: tabla.titulo,
      columnas: tabla.columnas,
      filas: tabla.filas,
    });
    return new Response(new Uint8Array(archivo), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${tipo}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  }
  const archivo = await armarTablaPdf({
    titulo: tabla.titulo,
    detalle: "Listado de caja",
    columnas: tabla.columnas,
    filas: tabla.filas,
  });
  return new Response(new Uint8Array(archivo), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${tipo}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
