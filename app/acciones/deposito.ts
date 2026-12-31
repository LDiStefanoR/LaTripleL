"use server";

import { randomBytes } from "crypto";
import { revalidatePath } from "next/cache";
import {
  actualizarInventario,
  actualizarPedidoProveedor,
  crearPedidoProveedor,
  entrarStock,
  guardarProveedor,
  quitarPedidoProveedor,
  quitarProveedor,
  recibirPedidoProveedor,
  registrarComprobanteDirecto,
  registrarRecepcionPedido,
  regularizarStock,
} from "@/lib/deposito";
import { guardarAjustes, leerAjustes } from "@/lib/ajustes";
import { guardarProductos, leerProductos } from "@/lib/productos";
import { registrarIncidencia } from "@/lib/incidencias";
import { guardarStockFranquicia } from "@/lib/stock-franquicia";
import { guardarMedioPago, quitarMedioPago } from "@/lib/medios-pago";
import { exigirPermisoCaja } from "@/lib/exigir-permiso";
import { PLAZOS_CREDITO, type PlazoCredito } from "@/lib/credito-cuotas";
import { diasPlazoValido } from "@/lib/plazo-cuenta";
import { leerPermisosForm } from "@/lib/permisos-caja";
import { esFranquiciada, puedeAdministrarFranquicias, puedeCobrar } from "@/lib/roles";
import { conCostoDeCompra } from "@/lib/compra-operador";
import { leerEnteroOpcional } from "@/lib/margen";
import { stockFranquicia } from "@/lib/stock-franquicia";
import {
  cerrarControlInventario,
  contarControlInventario,
  iniciarControlInventario,
} from "@/lib/control-inventario";
import { ID_FRANQUICIA_CASA } from "@/lib/franquicias";
import { getSesion } from "@/lib/sesion";
import {
  asegurarClienteCredito,
  guardarCondicionesCredito,
  guardarLimitesCliente,
  guardarPoliticaMora,
  reasignarEmailFiado,
} from "@/lib/cuentas";
import {
  actualizarPerfilUsuario,
  actualizarTipoCuenta,
  buscarUsuarioPorId,
  cambiarEmailUsuario,
  cambiarPasswordUsuario,
  cambiarRolUsuario,
  crearUsuarioAdmin,
  descuentoFicha,
  eliminarUsuario,
  guardarPermisosCaja,
  guardarReglasEmpleado,
  listarUsuarios,
  pinOPasswordValido,
  reglasEmpleadoDe,
} from "@/lib/usuarios";
import type { PerfilCliente, TipoCuentaCliente } from "@/types/auth";

export type EstadoDeposito = {
  error?: string;
  ok?: string;
  cliente?: {
    id: string;
    nombre: string;
    apellido: string;
    codigo: string;
    email: string;
    rol: string;
    telefono: string;
    direccion: string;
    cumpleanos: string;
    documento: string;
    nota: string;
    descuento: number;
    cuentaWeb: boolean;
    limiteAlmacen: number;
    limiteEfectivo: number;
    moraModo?: "escala" | "fijo" | "sin";
    moraPorcentaje?: number;
    moraCreditoModo?: "escala" | "fijo" | "sin";
    moraCreditoPorcentaje?: number;
    moraCuentaModo?: "escala" | "fijo" | "sin";
    moraCuentaPorcentaje?: number;
    cuotasHabilitadas?: PlazoCredito[];
    interesModo?: "general" | "propio";
    interes1?: number;
    interes2?: number;
    interes3?: number;
    interes6?: number;
    cuotasMaximas?: 1 | 2 | 3 | 6;
    plazoCuenta?: number;
  };
} | null;

function revalidar() {
  revalidatePath("/caja");
  revalidatePath("/cuenta");
  revalidatePath("/catalogo");
  revalidatePath("/promos");
  revalidatePath("/admin");
  revalidatePath("/admin/clientes");
  revalidatePath("/");
}

async function sesionCaja(permiso?: Parameters<typeof exigirPermisoCaja>[0]) {
  if (permiso) return exigirPermisoCaja(permiso);
  const sesion = await getSesion();
  return sesion && puedeCobrar(sesion.rol) ? sesion : null;
}

const SOLO_CENTRAL = "Esto lo maneja el operador central.";
const SIN_AUMENTO =
  "Solo podés descontar stock. La mercadería se suma cuando el operador procesa tu pedido.";

async function sesionCentral(permiso: Parameters<typeof exigirPermisoCaja>[0]) {
  const sesion = await exigirPermisoCaja(permiso);
  return sesion && puedeAdministrarFranquicias(sesion.rol) ? sesion : null;
}

function texto(form: FormData, clave: string) {
  return String(form.get(clave) ?? "").trim();
}

function tasaCampo(form: FormData, clave: string) {
  const raw = texto(form, clave);
  if (!raw) return undefined;
  const n = Number(raw.replace(",", "."));
  if (!Number.isFinite(n) || n < 0 || n > 500) return undefined;
  return Math.round(n * 10) / 10;
}

function modoMora(form: FormData, clave: string) {
  const valor = texto(form, clave);
  return valor === "fijo" || valor === "sin" ? valor : "escala";
}

function condicionesCredito(form: FormData): { error: string } | {
  cuotasMaximas: 1 | 2 | 3 | 6;
  cuotasHabilitadas: PlazoCredito[];
  interesModo: "general" | "propio";
  interes1?: number;
  interes2?: number;
  interes3?: number;
  interes6?: number;
} {
  const cuotas = PLAZOS_CREDITO.filter((plazo) => form.get(`cuota${plazo}`) === "1");
  if (cuotas.length === 0) return { error: "Elegí al menos una cuota: 1, 2, 3 o 6." };
  const interesModo = texto(form, "interesModo") === "propio" ? "propio" : "general";
  const tasas = {
    interes1: tasaCampo(form, "interes1"),
    interes2: tasaCampo(form, "interes2"),
    interes3: tasaCampo(form, "interes3"),
    interes6: tasaCampo(form, "interes6"),
  };
  if (interesModo === "propio") {
    for (const plazo of cuotas) {
      const valor = tasas[`interes${plazo}` as keyof typeof tasas];
      if (valor === undefined) return { error: `Ingresá el interés de ${plazo} ${plazo === 1 ? "cuota" : "cuotas"}.` };
    }
  }
  return {
    cuotasMaximas: cuotas[cuotas.length - 1],
    cuotasHabilitadas: cuotas,
    interesModo,
    ...tasas,
  };
}

function politicaForm(form: FormData, credito: boolean, corriente: boolean): { error: string } | {
  moraCreditoModo?: "escala" | "fijo" | "sin";
  moraCreditoPorcentaje?: number;
  moraCuentaModo?: "escala" | "fijo" | "sin";
  moraCuentaPorcentaje?: number;
  plazoCuenta?: number | null;
} {
  const salida: {
    moraCreditoModo?: "escala" | "fijo" | "sin";
    moraCreditoPorcentaje?: number;
    moraCuentaModo?: "escala" | "fijo" | "sin";
    moraCuentaPorcentaje?: number;
    plazoCuenta?: number | null;
  } = {};
  if (credito) {
    const modo = modoMora(form, "moraCreditoModo");
    const porcentaje = monto(form, "moraCreditoPorcentaje");
    if (modo === "fijo" && (porcentaje < 1 || porcentaje > 100)) {
      return { error: "El interés semanal del crédito tiene que estar entre 1 y 100." };
    }
    salida.moraCreditoModo = modo;
    salida.moraCreditoPorcentaje = porcentaje;
  }
  if (corriente) {
    const modo = modoMora(form, "moraCuentaModo");
    const porcentaje = monto(form, "moraCuentaPorcentaje");
    if (modo === "fijo" && (porcentaje < 1 || porcentaje > 100)) {
      return { error: "El interés semanal de la cuenta corriente tiene que estar entre 1 y 100." };
    }
    salida.moraCuentaModo = modo;
    salida.moraCuentaPorcentaje = porcentaje;
    if (texto(form, "plazoOrigen") === "propio") {
      const dias = diasPlazoValido(texto(form, "plazoCuenta"));
      if (!dias) return { error: "Ingresá los días para pagar la mercadería, entre 1 y 365." };
      salida.plazoCuenta = dias;
    } else salida.plazoCuenta = null;
  }
  return salida;
}

export async function guardarProveedorCaja(form: FormData): Promise<EstadoDeposito> {
  if (!(await sesionCentral("mantenimiento"))) return { error: SOLO_CENTRAL };
  const resultado = await guardarProveedor({
    nombre: texto(form, "nombre"),
    telefono: texto(form, "telefono"),
    nota: texto(form, "nota"),
  });
  if ("error" in resultado) return { error: resultado.error };
  revalidar();
  return { ok: `Guardamos el proveedor ${resultado.proveedor.nombre}.` };
}

export async function quitarProveedorCaja(form: FormData): Promise<EstadoDeposito> {
  if (!(await sesionCentral("mantenimiento"))) return { error: SOLO_CENTRAL };
  const resultado = await quitarProveedor(texto(form, "id"));
  if ("error" in resultado) return { error: resultado.error };
  revalidar();
  return { ok: `Eliminamos el proveedor ${resultado.nombre}.` };
}

export async function generarPedidoProveedor(form: FormData): Promise<EstadoDeposito> {
  if (!(await sesionCentral("stock"))) return { error: SOLO_CENTRAL };
  let crudo: { productoId?: string; cantidad?: number }[] = [];
  try {
    crudo = JSON.parse(String(form.get("lineas") ?? "[]"));
  } catch {
    return { error: "El pedido no se pudo leer." };
  }
  if (!Array.isArray(crudo)) return { error: "El pedido no se pudo leer." };
  const resultado = await crearPedidoProveedor({
    proveedorId: texto(form, "proveedorId"),
    lineas: crudo.map((l) => ({
      productoId: String(l.productoId ?? ""),
      cantidad: Number(l.cantidad) || 0,
    })),
  });
  if ("error" in resultado) return { error: resultado.error };
  revalidar();
  return {
    ok: `Pedido ${resultado.pedido.numero} a ${resultado.pedido.proveedorNombre}. El stock no cambia hasta que lo recepciones.`,
  };
}

export async function actualizarPedidoCaja(form: FormData): Promise<EstadoDeposito> {
  if (!(await sesionCentral("stock"))) return { error: SOLO_CENTRAL };
  let crudo: { productoId?: string; cantidad?: number }[] = [];
  try {
    crudo = JSON.parse(String(form.get("lineas") ?? "[]"));
  } catch {
    return { error: "El pedido no se pudo leer." };
  }
  if (!Array.isArray(crudo)) return { error: "El pedido no se pudo leer." };
  const resultado = await actualizarPedidoProveedor({
    id: texto(form, "id"),
    proveedorId: texto(form, "proveedorId"),
    lineas: crudo.map((l) => ({
      productoId: String(l.productoId ?? ""),
      cantidad: Number(l.cantidad) || 0,
    })),
  });
  if ("error" in resultado) return { error: resultado.error };
  revalidar();
  return { ok: `Actualizamos el pedido ${resultado.numero}.` };
}

export async function recibirPedidoCaja(form: FormData): Promise<EstadoDeposito> {
  if (!(await sesionCentral("stock"))) return { error: SOLO_CENTRAL };
  const resultado = await recibirPedidoProveedor(texto(form, "id"));
  if ("error" in resultado) return { error: resultado.error };
  revalidar();
  return { ok: `Recibimos el pedido ${resultado.numero} y sumamos el stock.` };
}

export async function recepcionarPedidoCaja(form: FormData): Promise<EstadoDeposito> {
  const sesion = await sesionCentral("stock");
  if (!sesion) return { error: SOLO_CENTRAL };
  let crudo: { productoId?: string; cantidad?: number; recibido?: number; costo?: number; margen?: number; precio?: number }[] = [];
  try {
    crudo = JSON.parse(String(form.get("lineas") ?? "[]"));
  } catch {
    return { error: "La recepción no se pudo leer." };
  }
  if (!Array.isArray(crudo)) return { error: "La recepción no se pudo leer." };
  const resultado = await conCostoDeCompra(
    crudo.filter((l) => Number(l.recibido) > 0).map((l) => ({ productoId: String(l.productoId ?? ""), costo: Number(l.costo) })),
    () => registrarRecepcionPedido({
    id: texto(form, "id"),
    empleado: sesion.nombre,
    comprobante: texto(form, "comprobante"),
    fechaComprobante: texto(form, "fecha"),
    lineas: crudo.map((l) => ({
      productoId: String(l.productoId ?? ""),
      cantidad: Number(l.cantidad) || 0,
      recibido: Number(l.recibido) || 0,
      costo: Number(l.costo),
      margen: Number(l.margen),
      precioVisible: Number(l.precio),
    })),
  }));
  if ("error" in resultado) return { error: resultado.error };
  revalidar();
  const detalle =
    resultado.estado === "recibido"
      ? "Quedó recibido completo."
      : resultado.estado === "parcial"
        ? "Quedó con recepción parcial."
        : "No marcaste unidades recibidas.";
  return { ok: `Actualizamos la recepción del pedido ${resultado.numero}. ${detalle}` };
}

export async function quitarPedidoCaja(form: FormData): Promise<EstadoDeposito> {
  if (!(await sesionCentral("stock"))) return { error: SOLO_CENTRAL };
  const resultado = await quitarPedidoProveedor(texto(form, "id"));
  if ("error" in resultado) return { error: resultado.error };
  revalidar();
  return { ok: `Borramos el pedido ${resultado.numero}.` };
}

async function franquiciaOperativa() {
  const sesion = await getSesion();
  if (!sesion || puedeAdministrarFranquicias(sesion.rol)) return "";
  const usuario = (await listarUsuarios()).find((u) => u.email === sesion.email);
  if (!usuario) return "";
  if (esFranquiciada(usuario.rol)) return usuario.franquiciaId || usuario.id;
  return usuario.franquiciaId || "";
}

export async function regularizarStockCaja(form: FormData): Promise<EstadoDeposito> {
  const sesion = await sesionCaja("stock");
  if (!sesion) return { error: "No tenés permiso." };
  const motivo = texto(form, "motivo");
  const productoId = texto(form, "productoId");
  const contado = Math.round(Number(String(form.get("contado") ?? "").replace(",", ".")));
  if (!Number.isFinite(contado) || contado < 0) return { error: "El stock contado no puede ser negativo." };

  const franquiciaId = await franquiciaOperativa();
  if (franquiciaId && franquiciaId !== ID_FRANQUICIA_CASA) {
    const { stockFranquicia } = await import("@/lib/stock-franquicia");
    const { leerProductos } = await import("@/lib/productos");
    const anterior = await stockFranquicia(franquiciaId, productoId);
    const baja = contado < anterior;
    const aumento = contado > anterior;
    if (aumento && !(await exigirPermisoCaja("aumentoStock"))) return { error: SIN_AUMENTO };
    if ((baja || aumento) && motivo.length < 3) {
      return {
        error: baja
          ? "Si descontás mercadería, el motivo de la incidencia es obligatorio."
          : "Indicá el motivo del aumento de stock.",
      };
    }
    const producto = (await leerProductos()).find((p) => p.id === productoId);
    const stock = await guardarStockFranquicia(franquiciaId, productoId, contado);
    const aviso = await incidenciaStockDetalle({
      email: sesion.email,
      tipo: baja ? "regularizacion" : "aumento_stock",
      productoCodigo: producto?.codigo ?? productoId,
      productoNombre: producto?.nombre ?? "Producto",
      stockAnterior: anterior,
      stockNuevo: stock,
      motivo: motivo || (baja ? "Descuento de stock" : "Aumento de stock"),
      destacada: baja,
    });
    revalidar();
    return { ok: `Stock de la franquicia: ${anterior} → ${stock}.${aviso}` };
  }

  const { leerProductos } = await import("@/lib/productos");
  const productoPrevio = (await leerProductos()).find((p) => p.id === productoId);
  if (!productoPrevio) return { error: "No encontramos ese producto." };
  const antesNum = typeof productoPrevio.stock === "number" ? productoPrevio.stock : null;
  const baja = antesNum != null && contado < antesNum;
  const aumento = antesNum == null || contado > (antesNum ?? 0);
  if (
    !puedeAdministrarFranquicias(sesion.rol) &&
    (antesNum == null || contado > antesNum) &&
    !(await exigirPermisoCaja("aumentoStock"))
  ) {
    return { error: SIN_AUMENTO };
  }
  if ((baja || aumento) && motivo.length < 3) {
    return {
      error: baja
        ? "Si descontás mercadería, el motivo de la incidencia es obligatorio."
        : "Indicá el motivo del aumento de stock.",
    };
  }
  const resultado = await regularizarStock({
    productoId,
    contado,
    empleado: sesion.nombre,
  });
  if ("error" in resultado) return { error: resultado.error };
  const { movimiento } = resultado;
  const antes = movimiento.anterior == null ? "sin control" : String(movimiento.anterior);
  const aviso = await incidenciaStockDetalle({
    email: sesion.email,
    tipo: baja ? "regularizacion" : "aumento_stock",
    productoCodigo: movimiento.codigo,
    productoNombre: movimiento.nombre,
    stockAnterior: movimiento.anterior,
    stockNuevo: movimiento.nuevo,
    motivo: motivo || (baja ? "Descuento de stock" : "Aumento de stock"),
    destacada: baja,
  });
  revalidar();
  return {
    ok: `${movimiento.codigo}: el stock pasó de ${antes} a ${movimiento.nuevo}.${aviso}`,
  };
}

async function sesionControlInventario() {
  const sesion = await getSesion();
  if (!sesion) return null;
  return puedeAdministrarFranquicias(sesion.rol) || esFranquiciada(sesion.rol) ? sesion : null;
}

export async function iniciarControlInventarioCaja(form: FormData): Promise<EstadoDeposito> {
  const sesion = await sesionControlInventario();
  if (!sesion) return { error: "Solo la responsable del local puede hacer un control de inventario." };
  if (texto(form, "confirmar").toUpperCase() !== "INVENTARIO") {
    return { error: "Escribí INVENTARIO para confirmar." };
  }
  const resultado = await iniciarControlInventario(await franquiciaOperativa(), sesion.nombre);
  if ("error" in resultado) return { error: resultado.error };
  const { control, productos } = resultado;
  await incidenciaStockDetalle({
    email: sesion.email,
    tipo: "regularizacion",
    productoCodigo: "TODOS",
    productoNombre: `Todos los productos (${productos})`,
    stockAnterior: control.unidadesAnteriores,
    stockNuevo: 0,
    motivo: "Inicio de control de inventario: todo el stock en 0",
    destacada: true,
  });
  revalidar();
  return { ok: `Pusimos en 0 el stock de ${productos} productos. Empezá a cargar lo que hay en el local.` };
}

export async function contarControlInventarioCaja(form: FormData): Promise<EstadoDeposito> {
  const sesion = await sesionControlInventario();
  if (!sesion) return { error: "Solo la responsable del local puede hacer un control de inventario." };
  const crudo = texto(form, "cantidad");
  if (!/^\d+$/.test(crudo)) return { error: "Ingresá una cantidad válida." };
  const resultado = await contarControlInventario(await franquiciaOperativa(), texto(form, "productoId"), Number(crudo));
  if ("error" in resultado) return { error: resultado.error };
  // Sin revalidar: el conteo se refleja al instante y la caja se refresca al salir.
  return { ok: `${resultado.producto.codigo}: quedaron ${resultado.unidades} en stock.` };
}

export async function cerrarControlInventarioCaja(): Promise<EstadoDeposito> {
  const sesion = await sesionControlInventario();
  if (!sesion) return { error: "Solo la responsable del local puede hacer un control de inventario." };
  const resultado = await cerrarControlInventario(await franquiciaOperativa());
  if ("error" in resultado) return { error: resultado.error };
  const { cierre } = resultado;
  await incidenciaStockDetalle({
    email: sesion.email,
    tipo: "aumento_stock",
    productoCodigo: "TODOS",
    productoNombre: `${cierre.productosContados} productos contados`,
    stockAnterior: cierre.unidadesAnteriores,
    stockNuevo: cierre.unidadesContadas,
    motivo: "Cierre del control de inventario",
    destacada: true,
  });
  revalidar();
  return { ok: `Control terminado: ${cierre.productosContados} productos y ${cierre.unidadesContadas} unidades.` };
}

/** Leila (o quien tenga el permiso) suma lo que llegó: costo, precio de venta y cantidad. */
export async function aumentarStockLocalCaja(form: FormData): Promise<EstadoDeposito> {
  const sesion = await exigirPermisoCaja("aumentoStock");
  if (!sesion) return { error: "No tenés permiso para aumentar stock." };
  const productoId = texto(form, "productoId");
  const cantidad = Math.round(Number(String(form.get("cantidad") ?? "").replace(",", ".")));
  const costo = Math.round(Number(String(form.get("costo") ?? "").replace(/[^\d]/g, "")));
  const precioVisible = Math.round(Number(String(form.get("precio") ?? "").replace(/[^\d]/g, "")));
  if (!Number.isFinite(cantidad) || cantidad < 1) {
    return { error: "La cantidad que entra tiene que ser al menos 1." };
  }
  if (!Number.isFinite(costo) || costo < 0) return { error: "El costo no puede ser negativo." };
  if (!Number.isFinite(precioVisible) || precioVisible < 1) {
    return { error: "El precio de venta tiene que ser mayor a 0." };
  }

  const productos = await leerProductos();
  const producto = productos.find((p) => p.id === productoId);
  if (!producto) return { error: "No encontramos ese producto." };

  const ajustes = await leerAjustes();
  const franquiciaId = await franquiciaOperativa();
  const ajena = Boolean(franquiciaId) && franquiciaId !== ID_FRANQUICIA_CASA;
  const anterior = ajena
    ? await stockFranquicia(franquiciaId, productoId)
    : typeof producto.stock === "number"
      ? producto.stock
      : null;
  const nuevoStock = (anterior ?? 0) + cantidad;
  const costoAnterior = typeof producto.costo === "number" ? producto.costo : null;
  producto.costo = costo;
  if (costo > 0) {
    producto.margen = Math.round(((precioVisible - costo) / costo) * 1000) / 10;
  }
  const factor = 1 + (ajustes.ajustePorSeccion[producto.seccion] ?? 0) / 100;
  producto.precio = factor === 0 ? precioVisible : Math.round(precioVisible / factor);
  producto.precioMayorista = Math.round(producto.precio * 0.9);
  if (!ajena) producto.stock = nuevoStock;
  await guardarProductos(productos);
  if (ajena) await guardarStockFranquicia(franquiciaId, productoId, nuevoStock);

  const aviso = await incidenciaStockDetalle({
    email: sesion.email,
    tipo: "aumento_stock",
    productoCodigo: producto.codigo,
    productoNombre: producto.nombre,
    stockAnterior: anterior,
    stockNuevo: nuevoStock,
    motivo: `Aumento de stock. Entraron ${cantidad}. Costo ${costo}. Venta ${precioVisible}.`,
  });
  revalidar();
  const antes = anterior == null ? "sin control" : String(anterior);
  return {
    ok: `${producto.codigo}: entraron ${cantidad}. Stock ${antes} → ${nuevoStock}. Costo ${costo}. Venta ${precioVisible}.${aviso}`,
  };
}

export async function entrarStockCaja(form: FormData): Promise<EstadoDeposito> {
  const sesion = await sesionCentral("stock");
  if (!sesion) return { error: SOLO_CENTRAL };
  const entradaDatos = {
    productoId: texto(form, "productoId"),
    cantidad: Number(String(form.get("cantidad") ?? "").replace(",", ".")),
    costo: Number(String(form.get("costo") ?? "").replace(/[^\d]/g, "")),
    margen: Number(String(form.get("margen") ?? "").replace(",", ".")),
    precioVisible: Number(String(form.get("precio") ?? "").replace(/[^\d]/g, "")),
    empleado: sesion.nombre,
  };
  const resultado = await conCostoDeCompra([entradaDatos], () => entrarStock(entradaDatos));
  if ("error" in resultado) return { error: resultado.error };
  const { entrada } = resultado;
  const aviso = await incidenciaStock(
    sesion.email,
    "aumento_stock",
    `${entrada.codigo}: entraron ${entrada.cantidad}. Stock ${entrada.stockNuevo}.`,
  );
  revalidar();
  return {
    ok: `${entrada.codigo}: entraron ${entrada.cantidad}. Stock ${entrada.stockNuevo}. Precio de venta ${entrada.precio}.${aviso}`,
  };
}

export async function entrarComprobanteCaja(form: FormData): Promise<EstadoDeposito> {
  const sesion = await sesionCentral("stock");
  if (!sesion) return { error: SOLO_CENTRAL };
  let crudo: { productoId?: string; cantidad?: number; costo?: number; margen?: number; precio?: number }[] = [];
  try {
    crudo = JSON.parse(String(form.get("lineas") ?? "[]"));
  } catch {
    return { error: "El comprobante no se pudo leer." };
  }
  if (!Array.isArray(crudo)) return { error: "El comprobante no se pudo leer." };
  const resultado = await conCostoDeCompra(
    crudo.map((l) => ({ productoId: String(l.productoId ?? ""), costo: Number(String(l.costo ?? "").replace(/[^\d]/g, "")) })),
    () => registrarComprobanteDirecto({
    numero: texto(form, "comprobante"),
    fecha: texto(form, "fecha"),
    proveedorId: texto(form, "proveedorId"),
    empleado: sesion.nombre,
    lineas: crudo.map((l) => ({
      productoId: String(l.productoId ?? ""),
      cantidad: Number(l.cantidad) || 0,
      costo: Number(String(l.costo ?? "").replace(/[^\d]/g, "")),
      margen: Number(String(l.margen ?? "").replace(",", ".")),
      precioVisible: Number(String(l.precio ?? "").replace(/[^\d]/g, "")),
    })),
  }));
  if ("error" in resultado) return { error: resultado.error };
  revalidar();
  return {
    ok: `Factura ${resultado.numero}: entraron ${resultado.articulos} artículos por ${resultado.total}.`,
  };
}

export async function actualizarInventarioCaja(form: FormData): Promise<EstadoDeposito> {
  const quien = await sesionCaja("stock");
  if (!quien) return { error: "No tenés permiso." };
  if (!puedeAdministrarFranquicias(quien.rol)) {
    const productos = await leerProductos();
    const producto = productos.find((p) => p.id === texto(form, "productoId"));
    if (!producto) return { error: "No encontramos ese producto." };
    const minimo = leerEnteroOpcional(texto(form, "stockMinimo"), "El stock mínimo");
    if ("error" in minimo) return { error: minimo.error };
    if (minimo.valor === undefined) delete producto.stockMinimo;
    else producto.stockMinimo = minimo.valor;
    await guardarProductos(productos);
    revalidar();
    return { ok: `Actualizamos el stock mínimo de ${producto.codigo}.` };
  }
  const resultado = await actualizarInventario({
    productoId: texto(form, "productoId"),
    stock: texto(form, "stock"),
    stockMinimo: texto(form, "stockMinimo"),
    costo: texto(form, "costo"),
    margen: texto(form, "margen"),
    precioVisible: texto(form, "precio"),
    proveedorId: texto(form, "proveedorId"),
  });
  if ("error" in resultado) return { error: resultado.error };
  let aviso = "";
  if (resultado.stockNuevo != null && resultado.stockNuevo !== resultado.stockAnterior) {
    const sesion = await getSesion();
    if (sesion) {
      const sube = resultado.stockAnterior != null && resultado.stockNuevo > resultado.stockAnterior;
      aviso = await incidenciaStock(
        sesion.email,
        sube || resultado.stockAnterior == null ? "aumento_stock" : "regularizacion",
        `${resultado.codigo}: stock ${resultado.stockAnterior ?? "sin cargar"} → ${resultado.stockNuevo}.`,
      );
    }
  }
  revalidar();
  return { ok: `Actualizamos el inventario de ${resultado.codigo}.${aviso}` };
}

function perfilMostrador(datos: {
  telefono: string;
  direccion: string;
  codigo: string;
  apellido: string;
  cumpleanos: string;
  documento: string;
  descuento?: number;
}): PerfilCliente {
  return {
    tipoPersona: "persona",
    tipoLocal: "Cliente de mostrador",
    productosInteres: "Compra en el local",
    direccion: datos.direccion.trim() || "Garay 1005",
    telefono: datos.telefono.trim(),
    horarioAtencion: "",
    deseaAsesor: false,
    codigo: datos.codigo,
    apellido: datos.apellido,
    cumpleanos: datos.cumpleanos,
    documento: datos.documento,
    descuento: datos.descuento,
  };
}

function monto(form: FormData, clave: string) {
  const n = Math.round(Number(String(form.get(clave) ?? "").replace(/[^\d]/g, "")) || 0);
  return Math.max(0, n);
}

export async function cargarClienteCaja(form: FormData): Promise<EstadoDeposito> {
  if (!(await sesionCaja("clientes"))) return { error: "No tenés permiso." };
  const nombre = texto(form, "nombre");
  const apellido = texto(form, "apellidos");
  const codigo = texto(form, "codigo");
  const telefono = texto(form, "telefono");
  const direccion = texto(form, "direccion");
  const cumpleanos = texto(form, "cumpleanos");
  const documento = texto(form, "documento");
  const nota = texto(form, "nota");
  const descuento = descuentoFicha(texto(form, "descuento")) ?? 0;
  const cuentaWeb = String(form.get("cuentaWeb") ?? "") === "1";
  const mail = texto(form, "email");
  const passwordWeb = texto(form, "password");
  const darCredito = String(form.get("credito") ?? "") === "1";
  const cuentaCorriente = String(form.get("cuentaCorriente") ?? "") === "1";
  const limiteCredito = monto(form, "limiteCredito");
  const limiteMercaderia = monto(form, "limiteMercaderia");
  const digitos = telefono.replace(/\D/g, "");
  if (nombre.length < 2) return { error: "Ingresá el nombre." };
  if (digitos.length < 8) return { error: "Ingresá un teléfono válido." };
  if (cuentaWeb && !mail.includes("@")) return { error: "Para la cuenta web ingresá un mail." };
  if (cuentaWeb) {
    const errorClave = pinOPasswordValido(passwordWeb);
    if (errorClave) return { error: errorClave };
  }
  if (darCredito && limiteCredito < 1) return { error: "Ingresá el límite de crédito." };
  if (cuentaCorriente && limiteMercaderia < 1) {
    return { error: "Ingresá el límite de la cuenta corriente." };
  }
  const politicaAlta = politicaForm(form, darCredito, cuentaCorriente);
  if ("error" in politicaAlta) return politicaAlta;
  const condicionesAlta = darCredito ? condicionesCredito(form) : null;
  if (condicionesAlta && "error" in condicionesAlta) return condicionesAlta;
  const existentes = await listarUsuarios();
  if (
    codigo &&
    existentes.some((u) => (u.perfil?.codigo ?? "").toLowerCase() === codigo.toLowerCase())
  ) {
    return { error: "Ya hay un cliente con ese código." };
  }
  const doc = documento.replace(/\D/g, "");
  if (
    doc &&
    existentes.some((u) => (u.perfil?.documento ?? "").replace(/\D/g, "") === doc)
  ) {
    return { error: "Ya hay un cliente con ese CUIT o DNI." };
  }
  const email = cuentaWeb ? mail : `${digitos}@mostrador.latriplel`;
  const password = cuentaWeb ? passwordWeb : randomBytes(9).toString("base64url");
  const tipoCuenta =
    darCredito ? "linea_credito" : cuentaCorriente ? "credito_super" : descuento > 0 ? "descuentos" : "generico";
  const creado = await crearUsuarioAdmin({
    email,
    nombre,
    password,
    rol: "cliente",
    tipoCuenta,
  });
  if ("error" in creado) return { error: creado.error };
  const visible = [nombre, apellido].filter(Boolean).join(" ");
  const perfil = await actualizarPerfilUsuario(creado.usuario.id, {
    nombre,
    notaInterna: nota,
    perfil: perfilMostrador({
      telefono,
      direccion,
      codigo,
      apellido,
      cumpleanos,
      documento,
      descuento: descuento || undefined,
    }),
  });
  if ("error" in perfil && perfil.error) return { error: perfil.error };
  if (darCredito || cuentaCorriente) {
    await asegurarClienteCredito({
      email: creado.usuario.email,
      nombre: visible,
      telefono,
      limiteAlmacen: cuentaCorriente ? limiteMercaderia : 0,
      limiteEfectivo: darCredito ? limiteCredito : 0,
      credito: true,
    });
  }
  if (darCredito || cuentaCorriente) {
    await guardarPoliticaMora({
      email: creado.usuario.email,
      nombre: visible,
      telefono,
      ...politicaAlta,
    });
  }
  if (condicionesAlta) {
    await guardarCondicionesCredito({
      email: creado.usuario.email,
      ...condicionesAlta,
    });
  }
  revalidar();
  return {
    ok: cuentaWeb
      ? `Cargamos a ${visible}. Entra a la web con el mail y la contraseña.`
      : `Cargamos a ${visible}. Quedó en la caja, sin cuenta web.`,
    cliente: {
      id: creado.usuario.id,
      nombre,
      apellido,
      codigo,
      email: creado.usuario.email,
      rol: "cliente",
      telefono,
      direccion,
      cumpleanos,
      documento,
      nota,
      descuento,
      cuentaWeb,
      limiteAlmacen: cuentaCorriente ? limiteMercaderia : 0,
      limiteEfectivo: darCredito ? limiteCredito : 0,
    },
  };
}

export async function actualizarClienteCaja(form: FormData): Promise<EstadoDeposito> {
  if (!(await sesionCaja("clientes"))) return { error: "No tenés permiso." };
  const id = texto(form, "id");
  const usuario = await buscarUsuarioPorId(id);
  if (!usuario || usuario.rol !== "cliente") return { error: "No encontramos ese cliente." };

  const nombre = texto(form, "nombre");
  const apellido = texto(form, "apellidos");
  const codigo = texto(form, "codigo");
  const telefono = texto(form, "telefono");
  const direccion = texto(form, "direccion");
  const cumpleanos = texto(form, "cumpleanos");
  const documento = texto(form, "documento");
  const nota = texto(form, "nota");
  const descuento = descuentoFicha(texto(form, "descuento")) ?? 0;
  const mail = texto(form, "email");
  const passwordWeb = texto(form, "password");
  const darCredito = String(form.get("credito") ?? "") === "1";
  const cuentaCorriente = String(form.get("cuentaCorriente") ?? "") === "1";
  const limiteCredito = monto(form, "limiteCredito");
  const limiteMercaderia = monto(form, "limiteMercaderia");
  const digitos = telefono.replace(/\D/g, "");
  const yaWeb = !usuario.email.endsWith("@mostrador.latriplel");
  const quiereWeb = !yaWeb && String(form.get("cuentaWeb") ?? "") === "1";

  if (nombre.length < 2) return { error: "Ingresá el nombre." };
  if (digitos.length < 8) return { error: "Ingresá un teléfono válido." };
  if (quiereWeb && !mail.includes("@")) return { error: "Para la cuenta web ingresá un mail." };
  if (quiereWeb || (yaWeb && passwordWeb)) {
    const errorClave = pinOPasswordValido(passwordWeb);
    if (errorClave) return { error: errorClave };
  }
  if (darCredito && limiteCredito < 1) return { error: "Ingresá el límite de crédito." };
  if (cuentaCorriente && limiteMercaderia < 1) {
    return { error: "Ingresá el límite de la cuenta corriente." };
  }
  const politica = politicaForm(form, darCredito, cuentaCorriente);
  if ("error" in politica) return politica;
  const condiciones = darCredito ? condicionesCredito(form) : null;
  if (condiciones && "error" in condiciones) return condiciones;

  const existentes = await listarUsuarios();
  if (
    codigo &&
    existentes.some(
      (u) => u.id !== id && (u.perfil?.codigo ?? "").toLowerCase() === codigo.toLowerCase(),
    )
  ) {
    return { error: "Ya hay un cliente con ese código." };
  }
  const doc = documento.replace(/\D/g, "");
  if (
    doc &&
    existentes.some(
      (u) => u.id !== id && (u.perfil?.documento ?? "").replace(/\D/g, "") === doc,
    )
  ) {
    return { error: "Ya hay un cliente con ese CUIT o DNI." };
  }

  const perfil = await actualizarPerfilUsuario(id, {
    nombre,
    notaInterna: nota,
    perfil: perfilMostrador({
      telefono,
      direccion,
      codigo,
      apellido,
      cumpleanos,
      documento,
      descuento,
    }),
  });
  if ("error" in perfil && perfil.error) return { error: perfil.error };

  let email = usuario.email;
  let cuentaWeb = yaWeb;
  if (quiereWeb) {
    const cambio = await cambiarEmailUsuario(id, mail);
    if ("error" in cambio) return { error: cambio.error };
    const clave = await cambiarPasswordUsuario(id, passwordWeb);
    if ("error" in clave) return { error: clave.error };
    await reasignarEmailFiado(email, cambio.email);
    email = cambio.email;
    cuentaWeb = true;
  } else if (yaWeb && passwordWeb) {
    const clave = await cambiarPasswordUsuario(id, passwordWeb);
    if ("error" in clave) return { error: clave.error };
  }

  const visible = [nombre, apellido].filter(Boolean).join(" ");
  await guardarLimitesCliente({
    email,
    nombre: visible,
    telefono,
    limiteAlmacen: cuentaCorriente ? limiteMercaderia : 0,
    limiteEfectivo: darCredito ? limiteCredito : 0,
  });
  await guardarPoliticaMora({
    email,
    nombre: visible,
    telefono,
    ...politica,
  });
  if (condiciones) {
    await guardarCondicionesCredito({ email, ...condiciones });
  }

  const tipo: TipoCuentaCliente = darCredito
    ? "linea_credito"
    : cuentaCorriente
      ? "credito_super"
      : descuento > 0
        ? "descuentos"
        : usuario.tipoCuenta === "descuentos"
          ? "descuentos"
          : "generico";
  await actualizarTipoCuenta(id, tipo);
  revalidar();

  const avisoWeb = quiereWeb
    ? " Ya puede entrar al catálogo con el mail y la contraseña."
    : cuentaWeb
      ? " Sigue entrando a la web con su mail."
      : " Sigue como cliente de caja, sin usuario web.";
  return {
    ok: `Actualizamos a ${visible}.${avisoWeb}`,
    cliente: {
      id,
      nombre,
      apellido,
      codigo,
      email,
      rol: "cliente",
      telefono,
      direccion,
      cumpleanos,
      documento,
      nota,
      descuento,
      cuentaWeb,
      limiteAlmacen: cuentaCorriente ? limiteMercaderia : 0,
      limiteEfectivo: darCredito ? limiteCredito : 0,
      moraCreditoModo: politica.moraCreditoModo,
      moraCreditoPorcentaje: politica.moraCreditoModo === "fijo" ? politica.moraCreditoPorcentaje : 0,
      moraCuentaModo: politica.moraCuentaModo,
      moraCuentaPorcentaje: politica.moraCuentaModo === "fijo" ? politica.moraCuentaPorcentaje : 0,
      moraModo: politica.moraCuentaModo,
      moraPorcentaje: politica.moraCuentaModo === "fijo" ? politica.moraCuentaPorcentaje : 0,
      plazoCuenta: politica.plazoCuenta ?? undefined,
      ...(condiciones
        ? {
            cuotasMaximas: condiciones.cuotasMaximas,
            cuotasHabilitadas: condiciones.cuotasHabilitadas,
            interesModo: condiciones.interesModo,
            interes1: condiciones.interes1,
            interes2: condiciones.interes2,
            interes3: condiciones.interes3,
            interes6: condiciones.interes6,
          }
        : {}),
    },
  };
}

export async function guardarOpcionesProductosCaja(form: FormData): Promise<EstadoDeposito> {
  if (!(await sesionCentral("mantenimiento"))) return { error: "No podés cambiar las opciones de productos." };
  const ajustes = await leerAjustes();
  await guardarAjustes({
    ...ajustes,
    permitirVentaSinStock: form.get("permitirVentaSinStock") === "1",
    mostrarStockEnCaja: form.get("mostrarStockEnCaja") === "1",
  });
  revalidar();
  return { ok: "Guardamos las opciones de productos." };
}

export async function guardarMedioPagoCaja(form: FormData): Promise<EstadoDeposito> {
  if (!(await sesionCaja("mantenimiento"))) return { error: "No podés cargar medios de pago." };
  const resultado = await guardarMedioPago({
    nombre: texto(form, "nombre"),
    efectivo: form.get("efectivo") === "1",
    mixto: form.get("mixto") === "1",
    electronico: form.get("electronico") === "1",
  });
  if ("error" in resultado) return { error: resultado.error };
  revalidar();
  return { ok: `Cargamos el medio de pago ${resultado.nombre}.` };
}

export async function quitarMedioPagoCaja(form: FormData): Promise<EstadoDeposito> {
  if (!(await sesionCaja("mantenimiento"))) return { error: "No podés quitar medios de pago." };
  const resultado = await quitarMedioPago(texto(form, "id"));
  if ("error" in resultado) return { error: resultado.error };
  revalidar();
  return { ok: `Quitamos ${resultado.nombre}.` };
}

export async function cargarEmpleadoCaja(form: FormData): Promise<EstadoDeposito> {
  const sesion = await getSesion();
  if (sesion?.rol !== "admin" && sesion?.rol !== "operador" && sesion?.rol !== "superadmin" && !esFranquiciada(sesion?.rol)) {
    return { error: "No tenés permiso para cargar empleados." };
  }
  const nombre = texto(form, "nombre");
  const usuario = texto(form, "usuario") || texto(form, "email");
  const telefono = texto(form, "telefono");
  const pin = texto(form, "pin");
  const nota = texto(form, "nota");
  if (nombre.length < 2) return { error: "Ingresá el nombre del empleado." };
  if (!usuario) return { error: "Ingresá el usuario (mail o nombre de usuario)." };
  const errorPin = pinOPasswordValido(pin);
  if (errorPin) return { error: errorPin };
  const digitos = usuario.replace(/\D/g, "");
  const email = usuario.includes("@")
    ? usuario
    : digitos.length >= 8 && usuario === digitos
      ? `${digitos}@caja.latriplel`
      : `${usuario.toLowerCase().replace(/\s+/g, ".")}@caja.latriplel`;
  const permisos = leerPermisosForm(form);
  if (permisos.length < 1) return { error: "Elegí al menos un permiso del menú." };
  const pedido = String(form.get("rol") ?? "caja");
  if (pedido === "franquiciada" || pedido === "franquiciado" || pedido === "superadmin") {
    return { error: "Ese tipo de usuario no se carga desde acá." };
  }
  const rol = "caja" as const;
  const dueno = (await listarUsuarios()).find((u) => u.email === sesion.email);
  const franquiciaId = esFranquiciada(sesion.rol) ? dueno?.franquiciaId || dueno?.id : undefined;
  const creado = await crearUsuarioAdmin({
    email,
    nombre,
    password: pin,
    rol,
    permisosCaja: permisos,
    franquiciaId,
  });
  if ("error" in creado) return { error: creado.error };
  const perfil = await actualizarPerfilUsuario(creado.usuario.id, {
    nombre,
    notaInterna: nota,
    perfil: {
      ...perfilMostrador({
        telefono: telefono || (digitos.length >= 8 ? usuario : ""),
        direccion: "Garay 1005",
        codigo: "",
        apellido: "",
        cumpleanos: "",
        documento: "",
      }),
      tipoLocal: "Empleado de caja",
      productosInteres: "Caja",
    },
  });
  if ("error" in perfil) return { error: perfil.error };
  const bloqueados = permisos.includes("cobrar")
    ? form.getAll("clienteBloqueado").map((valor) => String(valor)).filter(Boolean)
    : [];
  const reglas = await guardarReglasEmpleado(
    creado.usuario.id,
    reglasEmpleadoDe({
      impedirCobrarDeudas: !permisos.includes("cobrar"),
      impedirGenerarDeuda: !permisos.includes("generarDeuda"),
      mostrarIncidencias: false,
      puedeBorrarLinea: true,
      puedeDescontarse: false,
      clientePropioId: "",
      clientesBloqueados: bloqueados,
    }),
  );
  if ("error" in reglas) return { error: reglas.error };
  revalidar();
  return {
    ok: `Cargamos a ${nombre}. Entra con el usuario y la contraseña.`,
  };
}

export async function borrarEmpleadoCaja(form: FormData): Promise<EstadoDeposito> {
  const sesion = await getSesion();
  const id = texto(form, "id");
  const usuarios = await listarUsuarios();
  const usuario = usuarios.find((u) => u.id === id);
  const propia = esFranquiciada(sesion?.rol) && usuario?.rol === "caja";
  const delOperador =
    (sesion?.rol === "admin" || sesion?.rol === "operador" || sesion?.rol === "superadmin") &&
    usuario?.rol === "caja";
  if (!propia && !delOperador) return { error: "No podés borrar ese empleado." };
  if (!usuario || usuario.rol !== "caja") {
    return { error: "Solo se puede borrar un empleado de caja." };
  }
  const resultado = await eliminarUsuario(id, sesion.email);
  if ("error" in resultado) return { error: resultado.error };
  revalidar();
  return { ok: `Borramos a ${usuario.nombre}. Las ventas que ya hizo siguen en el historial.` };
}

async function incidenciaStock(email: string, tipo: "regularizacion" | "aumento_stock", detalle: string) {
  const usuarios = await listarUsuarios();
  const usuario = usuarios.find((u) => u.email === email);
  if (!usuario || usuario.rol === "admin") return "";
  await registrarIncidencia({
    empleadoId: usuario.id,
    empleado: usuario.nombre,
    tipo,
    detalle,
  });
  return reglasEmpleadoDe(usuario.reglasEmpleado).mostrarIncidencias
    ? " Incidencia registrada."
    : "";
}

async function incidenciaStockDetalle(datos: {
  email: string;
  tipo: "regularizacion" | "aumento_stock";
  productoCodigo: string;
  productoNombre: string;
  stockAnterior: number | null;
  stockNuevo: number;
  motivo: string;
  destacada?: boolean;
}) {
  const usuarios = await listarUsuarios();
  const usuario = usuarios.find((u) => u.email === datos.email);
  if (!usuario || usuario.rol === "admin") return "";
  const antes = datos.stockAnterior == null ? "sin control" : String(datos.stockAnterior);
  const detalle = [
    `${datos.productoCodigo} ${datos.productoNombre}`,
    `stock ${antes} → ${datos.stockNuevo}`,
    `motivo: ${datos.motivo}`,
  ].join(" · ");
  await registrarIncidencia({
    empleadoId: usuario.id,
    empleado: usuario.nombre,
    tipo: datos.tipo,
    detalle,
    productoCodigo: datos.productoCodigo,
    productoNombre: datos.productoNombre,
    stockAnterior: datos.stockAnterior,
    stockNuevo: datos.stockNuevo,
    motivo: datos.motivo,
    destacada: datos.destacada === true,
  });
  return reglasEmpleadoDe(usuario.reglasEmpleado).mostrarIncidencias
    ? " Incidencia registrada."
    : "";
}

export async function guardarPermisosEmpleadoCaja(form: FormData): Promise<EstadoDeposito> {
  const sesion = await getSesion();
  const id = texto(form, "id");
  const usuarios = await listarUsuarios();
  const actual = usuarios.find((u) => u.id === id);
  const propia = esFranquiciada(sesion?.rol) && actual?.rol === "caja";
  const delOperador =
    (sesion?.rol === "admin" || sesion?.rol === "operador" || sesion?.rol === "superadmin") &&
    actual?.rol === "caja";
  if (!propia && !delOperador) {
    return { error: "No podés editar ese empleado." };
  }
  if (!actual || actual.rol !== "caja") {
    return { error: "Solo se editan empleados de caja." };
  }
  const permisos = leerPermisosForm(form);
  if (permisos.length < 1) return { error: "Elegí al menos un permiso." };
  const resultado = await guardarPermisosCaja(id, permisos);
  if ("error" in resultado) return { error: resultado.error };
  const nombre = texto(form, "nombre");
  const telefono = texto(form, "telefono");
  const usuario = texto(form, "usuario") || texto(form, "email");
  const pin = texto(form, "pin");
  const nota = texto(form, "nota");
  if (nombre.length >= 2 || telefono || nota) {
    const base = actual.perfil ?? perfilMostrador({
      telefono,
      direccion: "Garay 1005",
      codigo: "",
      apellido: "",
      cumpleanos: "",
      documento: "",
    });
    const perfil = await actualizarPerfilUsuario(id, {
      nombre: nombre.length >= 2 ? nombre : actual.nombre,
      ...(nota !== undefined ? { notaInterna: nota } : {}),
      perfil: { ...base, telefono: telefono || base.telefono },
    });
    if ("error" in perfil) return { error: perfil.error };
  }
  if (usuario) {
    const digitos = usuario.replace(/\D/g, "");
    const email = usuario.includes("@")
      ? usuario
      : digitos.length >= 8 && usuario === digitos
        ? `${digitos}@caja.latriplel`
        : `${usuario.toLowerCase().replace(/\s+/g, ".")}@caja.latriplel`;
    if (email !== actual.email) {
      const cambio = await cambiarEmailUsuario(id, email);
      if ("error" in cambio) return { error: cambio.error };
    }
  }
  if (pin.trim()) {
    const clave = await cambiarPasswordUsuario(id, pin.trim());
    if ("error" in clave) return { error: clave.error };
  }
  const previas = reglasEmpleadoDe(actual.reglasEmpleado);
  const bloqueados = permisos.includes("cobrar")
    ? form.getAll("clienteBloqueado").map((valor) => String(valor)).filter(Boolean)
    : [];
  const reglas = await guardarReglasEmpleado(
    id,
    reglasEmpleadoDe({
      ...previas,
      impedirCobrarDeudas: !permisos.includes("cobrar"),
      impedirGenerarDeuda: !permisos.includes("generarDeuda"),
      clientesBloqueados: bloqueados,
    }),
  );
  if ("error" in reglas) return { error: reglas.error };
  if (delOperador && form.get("responsableLocal") === "1") {
    const ascenso = await cambiarRolUsuario(id, "franquiciada");
    if ("error" in ascenso) return { error: ascenso.error };
    revalidar();
    return {
      ok: `${nombre || actual.nombre} ahora es responsable del local: ve Empleados, cobra y genera deudas.`,
    };
  }
  revalidar();
  return { ok: `Actualizamos a ${nombre || actual.nombre}: usuario, clave y permisos.` };
}

export async function guardarPrecioPublicoCaja(form: FormData): Promise<EstadoDeposito> {
  const sesion = await getSesion();
  if (!esFranquiciada(sesion?.rol) && sesion?.rol !== "admin" && sesion?.rol !== "operador") {
    return { error: "El precio de venta lo define el operador central o la franquicia." };
  }
  const productos = await leerProductos();
  const producto = productos.find((p) => p.id === String(form.get("id") ?? ""));
  if (!producto) return { error: "No encontramos ese producto." };
  const precio = Math.round(Number(String(form.get("precio") ?? "").replace(/\D/g, "")));
  if (!Number.isFinite(precio) || precio < 1) return { error: "El precio de venta tiene que ser mayor a 0." };
  const ajustes = await leerAjustes();
  const factor = 1 + (ajustes.ajustePorSeccion[producto.seccion] ?? 0) / 100;
  producto.precio = factor === 0 ? precio : Math.round(precio / factor);
  producto.precioMayorista = Math.round(producto.precio * 0.9);
  if (typeof producto.costo === "number" && producto.costo > 0) {
    producto.margen = Math.round(((precio - producto.costo) / producto.costo) * 1000) / 10;
  }
  await guardarProductos(productos);
  revalidar();
  return { ok: `${producto.codigo}: precio de venta ${precio}. Sale en la web.` };
}
