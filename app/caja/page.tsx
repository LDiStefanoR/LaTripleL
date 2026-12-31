import { redirect } from "next/navigation";
import { CajaPanel } from "@/components/CajaPanel";
import { leerAjustes } from "@/lib/ajustes";
import { leerCuentas, listarCreditosPendientes, listarFichasAdmin } from "@/lib/cuentas";
import { listarPedidos } from "@/lib/pedidos";
import { contarAlertasAdmin } from "@/app/acciones/cuentas";
import { leerVentasCaja, ultimoNumeroConCae, ultimoNumeroSinCae, ventasDelDia } from "@/lib/caja";
import { resumenArcaOperativo } from "@/lib/arca-caja";
import { leerRetirosCaja } from "@/lib/retiros-caja";
import {
  leerComprobantesCompra,
  leerEntradas,
  leerPedidosProveedor,
  leerProveedores,
  leerRegularizaciones,
} from "@/lib/deposito";
import { interesDeTicket } from "@/lib/deuda";
import { politicaDeCliente } from "@/lib/politica-cliente";
import { precioLista } from "@/lib/precios";
import { leerMediosPago } from "@/lib/medios-pago";
import { leerArqueo } from "@/lib/arqueo-caja";
import { leerIncidencias } from "@/lib/incidencias";
import { ID_FRANQUICIA_CASA, leerFranquicias } from "@/lib/franquicias";
import { leerPedidosFranquicia } from "@/lib/pedidos-franquicia";
import { pedidoParaLocal } from "@/lib/pedidos-franquicia-modelo";
import { leerCostosOperador } from "@/lib/costos-operador";
import { COSTOS_OPERADOR_VACIO } from "@/lib/costos-operador-modelo";
import { controlInventarioActivo } from "@/lib/control-inventario";
import { leerStockFranquicias } from "@/lib/stock-franquicia";
import { leerProductos } from "@/lib/productos";
import { permisosCajaDe, SIN_AUMENTO_STOCK } from "@/lib/permisos-caja";
import { esFranquiciada, puedeCobrar } from "@/lib/roles";
import { leerRubros } from "@/lib/rubros";
import { getSesion } from "@/lib/sesion";
import { listarUsuarios, normalizarEmail, sinPassword } from "@/lib/usuarios";

export const dynamic = "force-dynamic";
export const preferredRegion = "gru1";
export const maxDuration = 60;

export default async function CajaPage({
  searchParams,
}: {
  searchParams: Promise<{ vista?: string | string[] }>;
}) {
  const sesion = await getSesion();
  if (!sesion || !puedeCobrar(sesion.rol)) redirect("/ingresar?siguiente=/caja");
  const params = await searchParams;
  const vistaPedidos = (Array.isArray(params.vista) ? params.vista[0] : params.vista) === "pedidos";

  const [ajustes, productos, ventas, historial, proveedores, pedidosProveedor, regularizaciones, entradas, usuarios, cuentas, mediosPago, alertasIniciales, retiros, comprobantes, pedidosWeb, creditos, arca, pedidosFranquicia, stockFranquicias, incidencias, arqueo] =
    await Promise.all([
      leerAjustes(),
      leerProductos(),
      ventasDelDia(),
      leerVentasCaja(),
      leerProveedores(),
      leerPedidosProveedor(),
      leerRegularizaciones(),
      leerEntradas(),
      listarUsuarios(),
      leerCuentas(),
      leerMediosPago(),
      contarAlertasAdmin(),
      leerRetirosCaja(),
      leerComprobantesCompra(),
      listarPedidos(),
      listarCreditosPendientes(),
      resumenArcaOperativo(),
      leerPedidosFranquicia(),
      leerStockFranquicias(),
      leerIncidencias(),
      leerArqueo(),
    ]);
  const [rubros, fichas] = await Promise.all([
    leerRubros(productos.map((p) => p.seccion)),
    listarFichasAdmin(),
  ]);

  const operador = usuarios.find((u) => normalizarEmail(u.email) === normalizarEmail(sesion.email));
  const central = sesion.rol === "admin" || sesion.rol === "operador" || sesion.rol === "superadmin";
  const franquiciaId = central
    ? ""
    : esFranquiciada(sesion.rol)
      ? operador?.franquiciaId || operador?.id || ""
      : operador?.franquiciaId || "";
  const aislada = Boolean(franquiciaId) && franquiciaId !== ID_FRANQUICIA_CASA;
  const stockLocal = aislada ? stockFranquicias[franquiciaId] ?? {} : null;
  const deCasa = (v: { franquiciaId?: string }) => !v.franquiciaId || v.franquiciaId === ID_FRANQUICIA_CASA;
  const ventasVisibles = aislada
    ? ventas.filter((v) => v.franquiciaId === franquiciaId)
    : central
      ? ventas
      : ventas.filter(deCasa);
  // Casa (garay-1005) y local sin id: ventas viejas a veces no tienen franquiciaId.
  // No las filtremos de más o el panel de deudas pierde comprobantes.
  const historialVisible = aislada
    ? historial.filter((v) => v.franquiciaId === franquiciaId || !v.franquiciaId)
    : central
      ? historial
      : historial.filter(deCasa);

  const localId = franquiciaId || ID_FRANQUICIA_CASA;
  const puedeControl = central || esFranquiciada(sesion.rol);
  const [locales, costosOperador, control] = await Promise.all([
    central ? leerFranquicias() : Promise.resolve([]),
    central ? leerCostosOperador() : Promise.resolve(COSTOS_OPERADOR_VACIO),
    puedeControl ? controlInventarioActivo(localId) : Promise.resolve(null),
  ]);
  const aumentoPorLocal: Record<string, { usuarioId: string; nombre: string; permitido: boolean }> = {};
  if (central) {
    for (const u of usuarios) {
      if (!esFranquiciada(u.rol)) continue;
      const idLocal = u.franquiciaId || u.id;
      aumentoPorLocal[idLocal] = {
        usuarioId: u.id,
        nombre: u.nombre,
        permitido: !(u.permisosCaja ?? []).includes(SIN_AUMENTO_STOCK),
      };
    }
  }
  const pedidosDeLocal = central
    ? pedidosFranquicia
    : pedidosFranquicia.filter((p) => p.franquiciaId === localId).map(pedidoParaLocal);
  const precioOperadorPorProducto = new Map<string, number>();
  for (const pedido of [...pedidosDeLocal].sort((a, b) => a.creadoEn.localeCompare(b.creadoEn))) {
    for (const linea of pedido.lineas) {
      if (typeof linea.precioFranquicia === "number" && linea.precioFranquicia > 0) {
        precioOperadorPorProducto.set(linea.productoId, linea.precioFranquicia);
      }
    }
  }

  return (
    <CajaPanel
      empleado={sesion.nombre}
      cajaUsuarioId={usuarios.find((u) => normalizarEmail(u.email) === normalizarEmail(sesion.email))?.id ?? ""}
      esAdmin={sesion.rol === "admin"}
      esSuper={sesion.rol === "admin" || sesion.rol === "superadmin"}
      rol={sesion.rol}
      margenGanancia={central ? ajustes.margenGanancia : 0}
      costosOperador={costosOperador}
      controlInventario={control}
      ultimaFactura={ultimoNumeroSinCae(historial)}
      ultimaFacturaCae={ultimoNumeroConCae(historial)}
      ventas={ventasVisibles}
      historial={historialVisible}
      rubros={rubros.map((r) => ({ clave: r.clave, etiqueta: r.etiqueta }))}
      productos={productos.map((p) => ({
        id: p.id,
        codigo: p.codigo,
        nombre: p.nombre,
        seccion: p.seccion,
        precio: precioLista(p, ajustes),
        stock: stockLocal ? (stockLocal[p.id] ?? 0) : typeof p.stock === "number" ? p.stock : null,
        stockMinimo: typeof p.stockMinimo === "number" ? p.stockMinimo : null,
        costo:
          central ||
          permisosCajaDe(
            sesion.rol,
            usuarios.find((u) => normalizarEmail(u.email) === normalizarEmail(sesion.email))?.permisosCaja,
            franquiciaId || undefined,
          ).includes("aumentoStock")
            ? typeof p.costo === "number"
              ? p.costo
              : null
            : null,
        margen: typeof p.margen === "number" ? p.margen : null,
        proveedorId: central ? p.proveedorId ?? "" : "",
        precioOperador: central ? null : precioOperadorPorProducto.get(p.id) ?? null,
        mostrarEnCaja: p.mostrarEnCaja !== false,
        codigosBarra: p.codigosBarra ?? [],
        imagen: p.imagen?.trim() || "",
      }))}
      proveedores={central ? proveedores : []}
      pedidosProveedor={central ? pedidosProveedor : []}
      regularizaciones={regularizaciones}
      entradas={
        central
          ? entradas
          : entradas.map((e) => ({ ...e, costoAnterior: null, costoNuevo: 0, margen: 0 }))
      }
      personas={usuarios.map((u) => {
        const publico = sinPassword(u);
        const fiado = cuentas.clientes.find(
          (c) => normalizarEmail(c.email) === normalizarEmail(publico.email),
        );
        return {
          id: publico.id,
          nombre: publico.nombre,
          apellido: publico.perfil?.apellido ?? "",
          codigo: publico.perfil?.codigo ?? "",
          email: publico.email,
          rol: publico.rol,
          franquiciaId: publico.franquiciaId,
          reglasEmpleado: publico.reglasEmpleado,
          telefono: publico.perfil?.telefono ?? "",
          direccion: publico.perfil?.direccion ?? "",
          cumpleanos: publico.perfil?.cumpleanos ?? "",
          documento: publico.perfil?.documento ?? "",
          nota: publico.notaInterna ?? "",
          descuento: Math.min(100, Math.max(0, Math.round(publico.perfil?.descuento ?? 0))),
          cuentaWeb: !publico.email.endsWith("@mostrador.latriplel"),
          limiteAlmacen: fiado?.limiteAlmacen ?? 0,
          limiteEfectivo: fiado?.limiteEfectivo ?? 0,
          cuotasMaximas: fiado?.cuotasMaximas ?? 6,
          cuotasHabilitadas: fiado?.cuotasHabilitadas,
          interesModo: fiado?.interesModo,
          interes1: fiado?.interes1,
          interes2: fiado?.interes2,
          interes3: fiado?.interes3,
          interes6: fiado?.interes6,
          moraModo: fiado?.moraModo ?? "escala",
          moraPorcentaje: fiado?.moraPorcentaje ?? 0,
          moraCreditoModo: fiado?.moraCreditoModo,
          moraCreditoPorcentaje: fiado?.moraCreditoPorcentaje,
          moraCuentaModo: fiado?.moraCuentaModo,
          moraCuentaPorcentaje: fiado?.moraCuentaPorcentaje,
          plazoCuenta: fiado?.plazoCuenta,
          permisosCaja: publico.permisosCaja,
        };
      }).concat(
        cuentas.clientes
          .filter(
            (c) =>
              c.activo !== false &&
              !usuarios.some(
                (u) =>
                  u.id === c.id ||
                  (c.email.includes("@") && normalizarEmail(u.email) === normalizarEmail(c.email)),
              ),
          )
          .map((c) => ({
            id: c.id,
            nombre: c.nombre,
            apellido: "",
            codigo: "",
            email: c.email,
            rol: "cliente" as const,
            franquiciaId: undefined,
            reglasEmpleado: undefined,
            telefono: c.telefono,
            direccion: "",
            cumpleanos: "",
            documento: "",
            nota: "",
            descuento: 0,
            cuentaWeb: false,
            limiteAlmacen: c.limiteAlmacen,
            limiteEfectivo: c.limiteEfectivo,
            cuotasMaximas: c.cuotasMaximas ?? 6,
            cuotasHabilitadas: c.cuotasHabilitadas,
            interesModo: c.interesModo,
            interes1: c.interes1,
            interes2: c.interes2,
            interes3: c.interes3,
            interes6: c.interes6,
            moraModo: c.moraModo ?? "escala",
            moraPorcentaje: c.moraPorcentaje ?? 0,
            moraCreditoModo: c.moraCreditoModo,
            moraCreditoPorcentaje: c.moraCreditoPorcentaje,
            moraCuentaModo: c.moraCuentaModo,
            moraCuentaPorcentaje: c.moraCuentaPorcentaje,
            plazoCuenta: c.plazoCuenta,
            permisosCaja: undefined,
          })),
      )}
      compras={historial.map((v) => ({
        id: v.id,
        numero: v.numero,
        creadoEn: v.creadoEn,
        cliente: v.cliente,
        clienteId: v.clienteId,
        formaPago: v.formaPago,
        total: v.total,
        anulada: v.anulada,
      }))}
      deudas={cuentas.clientes
        .map((cliente) => {
          const tickets = cuentas.tickets.filter(
            (t) => t.clienteId === cliente.id && t.estado === "vigente" && t.debe > 0,
          );
          const politica = politicaDeCliente(cliente, ajustes);
          return {
            clienteId: cliente.id,
            nombre: cliente.nombre,
            email: cliente.email,
            telefono: cliente.telefono,
            debe: tickets.reduce((suma, t) => suma + t.debe, 0),
            interes: tickets.reduce((suma, t) => suma + interesDeTicket(t, undefined, politica).interes, 0),
            semanas: tickets.reduce((max, t) => Math.max(max, interesDeTicket(t, undefined, politica).semanas), 0),
            tickets: tickets.map((t) => ({
              id: t.id,
              numero: t.numero ?? "",
              fecha: t.fecha,
              descripcion: t.descripcion,
              debe: t.debe,
            })),
          };
        })
        .filter((d) => d.debe > 0)}
      fichaProductos={
        central
          ? productos
          : productos.map((p) => {
              const copia = { ...p };
              delete copia.proveedorId;
              return copia;
            })
      }
      fichaRubros={rubros}
      descuentoClienteGenerico={ajustes.descuentoClienteGenerico}
      recargoWeb={ajustes.recargoWeb}
      tasasCuota={ajustes.tasasCuota}
      moraCredito={ajustes.moraCredito}
      moraCuenta={ajustes.moraCuenta}
      plazoCuenta={ajustes.plazoCuenta}
      permisos={permisosCajaDe(
        sesion.rol,
        usuarios.find((u) => normalizarEmail(u.email) === normalizarEmail(sesion.email))?.permisosCaja,
        franquiciaId || undefined,
      )}
      ajustePorSeccion={ajustes.ajustePorSeccion}
      mediosPago={mediosPago}
      fichas={fichas.resumenes}
      novedades={fichas.data.novedades}
      solicitudes={fichas.data.solicitudes}
      alertasIniciales={alertasIniciales}
      retiros={retiros}
      pagosListado={cuentas.pagos
        .filter((p) => p.estado === "confirmado")
        .map((p) => {
          const cliente = cuentas.clientes.find((c) => c.id === p.clienteId);
          const ticket = cuentas.tickets.find((t) => t.id === p.ticketId);
          const factura = ticket?.numero || (p.nota.match(/factura\s+(\d+)/i)?.[1] ?? "");
          return {
            creadoEn: p.creadoEn,
            cliente: cliente?.nombre || p.clienteNombre || "",
            factura,
            medio: p.medio,
            monto: p.monto,
            nota: p.nota,
          };
        })}
      comprobantes={
        central
          ? comprobantes
          : comprobantes.map((c) => ({
              ...c,
              numero: "",
              proveedorId: "",
              proveedorNombre: "",
              total: 0,
              lineas: c.lineas.map((l) => ({ ...l, costo: 0 })),
            }))
      }
      envio={ajustes.envio}
      permitirVentaSinStock={ajustes.permitirVentaSinStock}
      mostrarStockEnCaja={ajustes.mostrarStockEnCaja}
      franquiciaId={franquiciaId}
      pedidosFranquicia={pedidosDeLocal}
      franquicias={locales}
      aumentoPorLocal={aumentoPorLocal}
      incidencias={incidencias}
      arqueo={arqueo}
      pedidosWeb={pedidosWeb}
      creditos={creditos}
      arca={arca}
      vistaInicial={vistaPedidos && sesion.rol === "admin" ? "pedidos" : "inicio"}
    />
  );
}
