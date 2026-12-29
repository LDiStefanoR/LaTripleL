"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import {
  anularVentaCaja,
  devolverVentaCaja,
  guardarStockProducto,
  registrarVentaCaja,
} from "@/lib/caja";
import { abrirCuentaDeuda, agregarTicket, condonarDeudaComprobante } from "@/lib/cuentas";
import { precioConDescuentoCliente, precioLista } from "@/lib/precios";
import { leerAjustes } from "@/lib/ajustes";
import { leerProductos } from "@/lib/productos";
import { leerMediosPago } from "@/lib/medios-pago";
import { costoEnvio } from "@/lib/envio";
import { formatoPesos } from "@/lib/format";
import { ID_LINEA_ENVIO } from "@/lib/carrito";
import { marcarPedidoEnviando } from "@/lib/pedidos";
import { registrarRetiro } from "@/lib/retiros-caja";
import { esFranquiciada, puedeAdministrarFranquicias, puedeCobrar } from "@/lib/roles";
import { getSesion } from "@/lib/sesion";
import { nombreVisible } from "@/lib/venta-texto";
import { descuentoFicha, listarUsuarios, normalizarEmail, reglasEmpleadoDe } from "@/lib/usuarios";

export type EstadoCaja = {
  error?: string;
  ok?: string;
  ventaId?: string;
  numero?: number;
  fiscal?: {
    estado?: string;
    cae?: string;
    caeVto?: string;
    numeroTxt?: string;
    error?: string;
  };
} | null;

function revalidar() {
  revalidatePath("/caja");
  revalidatePath("/catalogo");
  revalidatePath("/admin/cuentas");
  revalidatePath("/admin/pedidos");
  revalidatePath("/");
}

async function cerrarPedidoWeb(form: FormData) {
  const id = String(form.get("pedidoWebId") ?? "").trim();
  if (!id) return "";
  const resultado = await marcarPedidoEnviando(id);
  if ("error" in resultado) return ` ${resultado.error}`;
  return " El pedido web quedó en enviando y se da por entregado a los 30 minutos.";
}

async function exigirCaja() {
  const sesion = await getSesion();
  return sesion && puedeCobrar(sesion.rol) ? sesion : null;
}

async function empleadoDeTurno(form: FormData) {
  const sesion = await getSesion();
  if (!sesion || !puedeCobrar(sesion.rol)) {
    return { error: "Solo caja o administración pueden usar este puesto." as const };
  }
  const usuarios = await listarUsuarios();
  const id = String(form.get("empleadoId") ?? "").trim();
  const operativo = (rol: string) => rol === "caja" || rol === "admin" || rol === "operador" || rol === "superadmin" || rol === "franquiciado" || rol === "franquiciada";
  const porId = usuarios.find((u) => u.id === id && operativo(u.rol));
  const porSesion = usuarios.find(
    (u) => normalizarEmail(u.email) === normalizarEmail(sesion.email) && operativo(u.rol),
  );
  const elegido = porSesion ?? porId;
  if (!elegido) return { error: "Tu cuenta no está habilitada como empleado de caja." as const };
  return {
    empleado: nombreVisible({ nombre: elegido.nombre, apellido: elegido.perfil?.apellido }),
    empleadoEmail: elegido.email,
    empleadoId: elegido.id,
    franquiciaId: puedeAdministrarFranquicias(elegido.rol)
      ? ""
      : esFranquiciada(elegido.rol)
        ? elegido.franquiciaId || elegido.id
        : elegido.franquiciaId || "",
    reglas: reglasEmpleadoDe(elegido.reglasEmpleado),
  };
}

function bloqueoDeCobro(turno: { empleadoId: string; empleadoEmail: string; reglas: ReturnType<typeof reglasEmpleadoDe> }, form: FormData) {
  if (
    String(form.get("formaPago") ?? "") === "deuda" &&
    (turno.reglas.impedirGenerarDeuda || turno.reglas.impedirCobrarDeudas)
  ) {
    return "No podés generar ventas en deuda.";
  }
  const clienteId = String(form.get("clienteId") ?? "");
  const email = normalizarEmail(String(form.get("email") ?? ""));
  const esElMismo =
    (clienteId && clienteId === turno.empleadoId) ||
    (clienteId && turno.reglas.clientePropioId && clienteId === turno.reglas.clientePropioId) ||
    (email.includes("@") && email === normalizarEmail(turno.empleadoEmail));
  if (esElMismo && !turno.reglas.puedeDescontarse) {
    return "No podés cobrarte a vos mismo. Administración puede habilitar el descuento de tu ficha.";
  }
  if (esElMismo) return null;
  if (clienteId && turno.reglas.clientesBloqueados.includes(clienteId)) {
    return "Ese cliente está bloqueado para tu usuario.";
  }
  return null;
}

async function descuentoDeEmail(email: string) {
  const limpio = email.trim();
  if (!limpio.includes("@")) return 0;
  const usuarios = await listarUsuarios();
  const usuario = usuarios.find((u) => normalizarEmail(u.email) === normalizarEmail(limpio));
  return descuentoFicha(usuario?.perfil?.descuento) ?? 0;
}

function precioCargado(valor: unknown) {
  const n = Number(valor);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n);
}

async function lineasCobradas(form: FormData) {
  let crudo: { productoId?: string; cantidad?: number; precio?: number }[] = [];
  try {
    crudo = JSON.parse(String(form.get("lineas") ?? "[]"));
  } catch {
    return { error: "La venta no se pudo leer." as const };
  }
  if (!Array.isArray(crudo) || crudo.length === 0) {
    return { error: "Agregá productos antes de cobrar." as const };
  }
  const [ajustes, productos, descuento] = await Promise.all([
    leerAjustes(),
    leerProductos(),
    descuentoDeEmail(String(form.get("email") ?? "")),
  ]);
  const lineas = crudo
    .filter((l) => String(l.productoId ?? "") !== ID_LINEA_ENVIO)
    .map((l) => {
      const producto = productos.find((p) => p.id === l.productoId);
      const lista = producto ? precioLista(producto, ajustes) : 0;
      return {
        productoId: String(l.productoId ?? ""),
        cantidad: Number(l.cantidad) || 0,
        precio: precioCargado(l.precio) ?? precioConDescuentoCliente(lista, descuento),
      };
    });
  const envioCrudo = crudo.find((l) => String(l.productoId ?? "") === ID_LINEA_ENVIO);
  if (envioCrudo) {
    const subtotal = lineas.reduce((suma, l) => suma + l.precio * l.cantidad, 0);
    lineas.push({
      productoId: ID_LINEA_ENVIO,
      cantidad: 1,
      precio: precioCargado(envioCrudo.precio) ?? costoEnvio(subtotal, ajustes.envio),
    });
  }
  return { lineas, descuento };
}

export async function cobrarVenta(form: FormData): Promise<EstadoCaja> {
  const sesion = await exigirCaja();
  if (!sesion) return { error: "Solo caja o administración pueden cobrar." };
  const turno = await empleadoDeTurno(form);
  if ("error" in turno) return { error: turno.error };
  const bloqueo = bloqueoDeCobro(turno, form);
  if (bloqueo) return { error: bloqueo };
  const armado = await lineasCobradas(form);
  if ("error" in armado) return { error: armado.error };
  const { lineas } = armado;
  const pedido = String(form.get("formaPago") ?? "").trim();
  const total = lineas.reduce((suma, l) => suma + l.precio * l.cantidad, 0);
  const medios = await leerMediosPago();
  const medio = medios.find(
    (m) => m.id === pedido || m.nombre.toLowerCase() === pedido.toLowerCase(),
  );
  let formaPago = pedido;
  if (medio?.mixto || pedido === "mixto") {
    const efectivo = Math.round(Number(String(form.get("efectivoMixto") ?? "").replace(/\D/g, ""))) || 0;
    const electronico = Math.round(Number(String(form.get("transferenciaMixto") ?? "").replace(/\D/g, ""))) || 0;
    if (efectivo < 0 || electronico < 0) {
      return { error: "Los importes del pago mixto no pueden ser negativos." };
    }
    if (total > 0 && (efectivo < 1 || electronico < 1)) {
      return { error: "En el pago mixto cargá cuánto entra en efectivo y cuánto en electrónico." };
    }
    if (efectivo + electronico !== total) {
      return { error: "Efectivo más electrónico tiene que dar el total de la venta." };
    }
    const nombre = medio?.nombre ?? "Pago mixto";
    formaPago = `${nombre}: efectivo ${formatoPesos(efectivo)} + electrónico ${formatoPesos(electronico)}`;
  } else {
    if (!medio) return { error: "Esa forma de pago no está cargada en mantenimiento." };
    formaPago = medio.nombre;
  }
  const resultado = await registrarVentaCaja({
    empleado: turno.empleado,
    empleadoEmail: turno.empleadoEmail,
    cliente: String(form.get("cliente") ?? "Cliente genérico"),
    clienteId: String(form.get("clienteId") ?? ""),
    formaPago,
    lineas,
    omitirCae: String(form.get("omitirCae") ?? "") === "1",
    franquiciaId: turno.franquiciaId,
  });
  if ("error" in resultado) return { error: resultado.error };
  const ventaId = resultado.venta.id;
  const documento = String(form.get("documento") ?? "");
  after(() => facturarVentaCajaEnSegundoPlano(ventaId, documento));
  const avisoWeb = await cerrarPedidoWeb(form);
  revalidar();
  return {
    ok: `Factura ${resultado.venta.numero} lista. Total $${resultado.venta.total.toLocaleString("es-AR")}. El CAE se cierra en segundo plano.${avisoWeb}`,
    ventaId,
    numero: resultado.venta.numero,
  };
}

async function facturarVentaCajaEnSegundoPlano(ventaId: string, documento: string) {
  try {
    const { facturarVentaCaja } = await import("@/lib/arca-caja");
    await facturarVentaCaja(ventaId, documento);
  } catch (error) {
    console.error("[caja] No se pudo cerrar el CAE en segundo plano", error);
  }
}

export async function estadoFiscalVenta(ventaId: string): Promise<{
  estado?: string;
  cae?: string;
  caeVto?: string;
  numeroTxt?: string;
  error?: string;
} | undefined> {
  const sesion = await exigirCaja();
  if (!sesion || !ventaId) return undefined;
  const { buscarVentaCaja } = await import("@/lib/caja");
  const fiscal = (await buscarVentaCaja(ventaId))?.fiscal;
  if (!fiscal) return undefined;
  return {
    estado: fiscal.estado,
    cae: fiscal.cae,
    caeVto: fiscal.caeVto,
    numeroTxt: fiscal.numeroTxt,
    error: fiscal.error,
  };
}

export async function generarDeudaVenta(form: FormData): Promise<EstadoCaja> {
  const sesion = await exigirCaja();
  if (!sesion) return { error: "Solo caja o administración pueden cobrar." };
  const email = String(form.get("email") ?? "").trim();
  const nombre = String(form.get("cliente") ?? "").trim();
  const clienteIdForm = String(form.get("clienteId") ?? "").trim();
  const turno = await empleadoDeTurno(form);
  if ("error" in turno) return { error: turno.error };
  if (turno.reglas.impedirGenerarDeuda || turno.reglas.impedirCobrarDeudas) {
    return { error: "No podés generar ventas en deuda." };
  }
  const bloqueo = bloqueoDeCobro(turno, form);
  if (bloqueo) return { error: bloqueo };
  const armado = await lineasCobradas(form);
  if ("error" in armado) return { error: armado.error };
  const { lineas } = armado;
  const cuenta = await abrirCuentaDeuda({
    id: clienteIdForm,
    nombre,
    telefono: String(form.get("telefono") ?? ""),
    email,
  });
  if ("error" in cuenta || !cuenta.cliente) return { error: cuenta.error || "No se pudo abrir la cuenta del cliente." };
  const fiado = cuenta.cliente;
  const resultado = await registrarVentaCaja({
    empleado: turno.empleado,
    empleadoEmail: turno.empleadoEmail,
    cliente: fiado.nombre || nombre || email,
    clienteId: fiado.id,
    formaPago: "deuda",
    lineas,
    franquiciaId: turno.franquiciaId,
  });
  if ("error" in resultado) return { error: resultado.error };
  after(() =>
    facturarVentaCajaEnSegundoPlano(resultado.venta.id, String(form.get("documento") ?? "")),
  );
  const ticket = await agregarTicket({
    clienteId: fiado.id,
    numero: String(resultado.venta.numero),
    descripcion: `Factura ${resultado.venta.numero} en caja`,
    tipo: "almacen",
    medioPago: "cuenta",
    total: resultado.venta.total,
    debe: resultado.venta.total,
    lineas: resultado.venta.lineas.map((l) => ({
      nombre: l.nombre,
      codigo: l.codigo,
      monto: l.precio * l.cantidad,
    })),
  });
  if ("error" in ticket) {
    await anularVentaCaja(resultado.venta.id);
    return { error: ticket.error };
  }
  const avisoWeb = await cerrarPedidoWeb(form);
  revalidar();
  const { buscarVentaCaja } = await import("@/lib/caja");
  const fiscal = (await buscarVentaCaja(resultado.venta.id))?.fiscal;
  return {
    ok: `Factura ${resultado.venta.numero} quedó como deuda de ${nombre || email}.${avisoWeb}`,
    ventaId: resultado.venta.id,
    numero: resultado.venta.numero,
    fiscal: fiscal
      ? {
          estado: fiscal.estado,
          cae: fiscal.cae,
          caeVto: fiscal.caeVto,
          numeroTxt: fiscal.numeroTxt,
          error: fiscal.error,
        }
      : undefined,
  };
}

export async function anularVenta(form: FormData): Promise<EstadoCaja> {
  const sesion = await exigirCaja();
  if (!sesion) return { error: "No tenés permiso." };
  const resultado = await anularVentaCaja(String(form.get("id") ?? ""), {
    reponerStock: String(form.get("reponerStock") ?? "1") === "1",
    afectarListados: String(form.get("afectarListados") ?? "1") === "1",
    soloHoy: String(form.get("soloHoy") ?? "1") === "1",
  });
  if ("error" in resultado) return { error: resultado.error };
  revalidar();
  const stockTxt = resultado.reponerStock ? "y se devolvió el stock" : "sin devolver stock";
  const listaTxt = resultado.afectarListados
    ? "Los listados de ganancia ya no la cuentan."
    : "Los listados de ganancia conservan el movimiento original.";
  return { ok: `Anulamos la factura ${resultado.numero} ${stockTxt}. ${listaTxt}` };
}

export async function devolverVenta(form: FormData): Promise<EstadoCaja> {
  const sesion = await exigirCaja();
  if (!sesion) return { error: "No tenés permiso." };
  let items: { productoId: string; cantidad: number }[] = [];
  try {
    items = JSON.parse(String(form.get("items") ?? "[]")) as {
      productoId: string;
      cantidad: number;
    }[];
  } catch {
    return { error: "No se pudieron leer los productos a devolver." };
  }
  const resultado = await devolverVentaCaja({
    ventaId: String(form.get("ventaId") ?? ""),
    empleado: sesion.nombre,
    reponerStock: String(form.get("reponerStock") ?? "") === "1",
    afectarListados: String(form.get("afectarListados") ?? "1") === "1",
    items,
  });
  if ("error" in resultado) return { error: resultado.error };
  const { notaCreditoDevolucion } = await import("@/lib/arca-caja");
  const { buscarVentaCaja } = await import("@/lib/caja");
  const ventaDev = await buscarVentaCaja(String(form.get("ventaId") ?? ""));
  const ultima =
    ventaDev?.devoluciones?.find((d) => d.id === resultado.devolucionId) ??
    ventaDev?.devoluciones?.at(-1);
  if (ventaDev && ultima) {
    await notaCreditoDevolucion(ventaDev.id, ultima.id, String(form.get("documento") ?? ""));
  }
  let deudaTxt = "";
  if (form.get("cancelarDeuda") === "1") {
    const condonada = await condonarDeudaComprobante({
      numero: String(resultado.numero),
      monto: resultado.total,
      cliente: ventaDev?.cliente,
    });
    if (condonada.aplicado > 0) {
      deudaTxt = ` Se descontaron ${formatoPesos(condonada.aplicado)} de la deuda.`;
    }
  }
  revalidar();
  const stockTxt = resultado.reponerStock
    ? "y se repuso el stock"
    : "sin modificar el stock";
  return {
    ok: resultado.completa
      ? `Devolución total de la factura ${resultado.numero} ${stockTxt}.${deudaTxt}`
      : `Devolución parcial de la factura ${resultado.numero} por ${formatoPesos(resultado.total)} ${stockTxt}.${deudaTxt}`,
    numero: resultado.numero,
  };
}

export async function actualizarStockCaja(form: FormData): Promise<EstadoCaja> {
  const sesion = await exigirCaja();
  if (!sesion || !puedeAdministrarFranquicias(sesion.rol)) return { error: "No tenés permiso." };
  const stock = Number(String(form.get("stock") ?? "").replace(/[^\d]/g, ""));
  const resultado = await guardarStockProducto(
    String(form.get("productoId") ?? ""),
    stock,
    String(form.get("mostrarEnCaja") ?? "") === "1",
  );
  if ("error" in resultado) return { error: resultado.error };
  revalidar();
  return { ok: `${resultado.nombre}: stock ${resultado.stock}.` };
}

export async function registrarRetiroCaja(form: FormData): Promise<EstadoCaja> {
  const sesion = await exigirCaja();
  if (!sesion) return { error: "Solo caja o administración pueden registrar un retiro." };
  const turno = await empleadoDeTurno(form);
  if ("error" in turno) return { error: turno.error };
  const resultado = await registrarRetiro({
    empleado: turno.empleado,
    empleadoEmail: turno.empleadoEmail,
    concepto: String(form.get("concepto") ?? ""),
    rubro: String(form.get("rubro") ?? ""),
    monto: Number(String(form.get("monto") ?? "").replace(/\D/g, "")),
  });
  if ("error" in resultado) return { error: resultado.error };
  revalidar();
  return {
    ok: `Extracción de ${formatoPesos(resultado.retiro.monto)} · ${resultado.retiro.rubro || "Varios"} · ${resultado.retiro.concepto}.`,
  };
}
