"use server";

import { revalidatePath } from "next/cache";
import { guardarCostosOperador, leerCostosOperador } from "@/lib/costos-operador";
import type { CostoOperador } from "@/lib/costos-operador-modelo";
import {
  actualizarFranquicia,
  guardarFranquicia,
  guardarRecepcionFranquicia,
  ID_FRANQUICIA_CASA,
  leerFranquicias,
} from "@/lib/franquicias";
import {
  crearPedidoFranquicia,
  despacharPedidoFranquicia,
  leerPedidosFranquicia,
  recepcionarPedidoFranquicia,
} from "@/lib/pedidos-franquicia";
import { numeroComprobanteFranquicia, pedidoParaLocal } from "@/lib/pedidos-franquicia-modelo";
import { permisosCajaDe, type PermisoCaja } from "@/lib/permisos-caja";
import { esFranquiciada, esUsuarioLocal, puedeAdministrarFranquicias } from "@/lib/roles";
import { getSesion } from "@/lib/sesion";
import { buscarUsuarioPorEmail, crearUsuarioAdmin, guardarAumentoStockResponsable } from "@/lib/usuarios";
import { leerRubros } from "@/lib/rubros";
import { leerProductos } from "@/lib/productos";

export type EstadoFranquicia = { error?: string; ok?: string } | null;

async function franquiciaDeSesion(permisos: PermisoCaja[] = []) {
  const sesion = await getSesion();
  if (!sesion || !esUsuarioLocal(sesion.rol)) return null;
  const usuario = await buscarUsuarioPorEmail(sesion.email);
  if (!usuario) return null;
  const tiene = permisosCajaDe(usuario.rol, usuario.permisosCaja, usuario.franquiciaId);
  if (permisos.length > 0 && !permisos.some((p) => tiene.includes(p))) return null;
  const franquiciaId = esFranquiciada(usuario.rol)
    ? usuario.franquiciaId || usuario.id
    : usuario.franquiciaId || ID_FRANQUICIA_CASA;
  return { sesion, franquiciaId };
}

async function exigirOperador() {
  const sesion = await getSesion();
  return sesion && puedeAdministrarFranquicias(sesion.rol) ? sesion : null;
}

export async function pedirMercaderiaFranquicia(form: FormData): Promise<EstadoFranquicia> {
  const quien = await franquiciaDeSesion(["pedidos", "stock"]);
  if (!quien) return { error: "No tenés permiso para pedir mercadería." };
  const locales = await leerFranquicias();
  const local = locales.find((f) => f.id === quien.franquiciaId);
  if (local && local.recibePedidos === false) {
    return { error: "El superadministrador no está recibiendo pedidos de esta franquicia." };
  }
  let crudo: { productoId?: string; cantidad?: number }[] = [];
  try {
    crudo = JSON.parse(String(form.get("lineas") ?? "[]"));
  } catch {
    return { error: "El pedido no se pudo leer." };
  }
  if (!Array.isArray(crudo)) return { error: "El pedido no se pudo leer." };
  const productos = await leerProductos();
  const rubros = await leerRubros(productos.map((p) => p.seccion));
  const etiqueta = Object.fromEntries(rubros.map((r) => [r.clave, r.etiqueta]));
  const resultado = await crearPedidoFranquicia({
    franquiciaId: quien.franquiciaId,
    franquiciadoNombre: quien.sesion.nombre,
    etiquetaGrupo: etiqueta,
    lineas: crudo.map((l) => ({ productoId: String(l.productoId ?? ""), cantidad: Number(l.cantidad) || 0 })),
  });
  if ("error" in resultado) return { error: resultado.error };
  revalidatePath("/caja");
  return { ok: `Pedido ${resultado.numero} enviado al operador central.` };
}

function opcional(valor: unknown) {
  if (valor == null || valor === "") return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

export async function despacharPedidoOperador(form: FormData): Promise<EstadoFranquicia> {
  const operador = await exigirOperador();
  if (!operador) return { error: "Solo el operador central procesa estos pedidos." };
  let crudo: Record<string, unknown>[] = [];
  try {
    crudo = JSON.parse(String(form.get("lineas") ?? "[]"));
  } catch {
    return { error: "El pedido no se pudo leer." };
  }
  if (!Array.isArray(crudo)) return { error: "El pedido no se pudo leer." };
  const despachar = form.get("despachar") === "1";
  const resultado = await despacharPedidoFranquicia({
    id: String(form.get("id") ?? ""),
    despachar,
    operador: operador.nombre,
    lineas: crudo.map((l) => ({
      productoId: String(l.productoId ?? ""),
      enviado: Number(l.enviado) || 0,
      precio: Number(l.precio) || 0,
      costo: opcional(l.costo),
      recargo: opcional(l.recargo),
    })),
  });
  if ("error" in resultado) return { error: resultado.error };
  revalidatePath("/caja");
  return {
    ok: despachar
      ? `Pedido ${resultado.numero} procesado. Se sumaron ${resultado.unidades} unidades al stock del local y se emitió el comprobante ${numeroComprobanteFranquicia({ numero: resultado.numero })}.`
      : `Borrador del pedido ${resultado.numero} guardado.`,
  };
}

export async function guardarCostosOperadorCaja(form: FormData): Promise<EstadoFranquicia> {
  if (!(await exigirOperador())) return { error: "Solo el operador central configura costos y recargos." };
  const recargoGeneral = Number(String(form.get("recargoGeneral") ?? "").replace(",", "."));
  if (!Number.isFinite(recargoGeneral) || recargoGeneral < 0 || recargoGeneral > 1000) {
    return { error: "El recargo general tiene que estar entre 0 y 1000." };
  }
  let crudo: Record<string, unknown>[] = [];
  try {
    crudo = JSON.parse(String(form.get("productos") ?? "[]"));
  } catch {
    return { error: "Los costos no se pudieron leer." };
  }
  if (!Array.isArray(crudo)) return { error: "Los costos no se pudieron leer." };
  const costos = await leerCostosOperador();
  costos.recargoGeneral = Math.round(recargoGeneral * 10) / 10;
  for (const item of crudo) {
    const id = String(item.id ?? "");
    if (!id) continue;
    const costo = opcional(item.costo);
    const recargo = opcional(item.recargo);
    const fila: CostoOperador = {};
    if (costo != null && costo > 0) fila.costo = Math.round(costo);
    if (recargo != null) {
      if (recargo < 0 || recargo > 1000) return { error: "Los recargos tienen que estar entre 0 y 1000." };
      fila.recargo = Math.round(recargo * 10) / 10;
    }
    if (fila.costo === undefined && fila.recargo === undefined) delete costos.productos[id];
    else costos.productos[id] = fila;
  }
  await guardarCostosOperador(costos);
  revalidatePath("/caja");
  return { ok: "Guardamos tus costos y recargos." };
}

export async function recepcionarPedidoFranquiciaCaja(form: FormData): Promise<EstadoFranquicia> {
  const quien = await franquiciaDeSesion(["stock"]);
  if (!quien) return { error: "Solo el local puede confirmar la recepción." };
  let lineas: { productoId?: string; recibido?: number; precioVenta?: number }[] = [];
  try {
    lineas = JSON.parse(String(form.get("lineas") ?? "[]"));
  } catch {
    return { error: "No se pudo leer la recepción." };
  }
  if (!Array.isArray(lineas)) return { error: "No se pudo leer la recepción." };
  const resultado = await recepcionarPedidoFranquicia({
    id: String(form.get("id") ?? ""),
    franquiciaId: quien.franquiciaId,
    lineas: lineas.map((l) => ({
      productoId: String(l.productoId ?? ""),
      recibido: Number(l.recibido) || 0,
      precioVenta: Number(l.precioVenta) || 0,
    })),
  });
  if ("error" in resultado) return { error: resultado.error };
  revalidatePath("/caja");
  const etiqueta =
    resultado.estado === "recibido" ? "recibido completo" : resultado.estado === "parcial" ? "parcial" : "actualizado";
  return {
    ok: `Pedido ${resultado.numero} ${etiqueta}. Entraron ${resultado.unidades} u. al stock.`,
  };
}

export async function crearFranquiciaCaja(form: FormData): Promise<EstadoFranquicia> {
  const sesion = await getSesion();
  if (!puedeAdministrarFranquicias(sesion?.rol)) return { error: "Solo el operador central carga otros locales." };
  const nombre = String(form.get("nombre") ?? "").trim();
  const titular = String(form.get("titular") ?? "").trim();
  const direccion = String(form.get("direccion") ?? "").trim();
  const telefono = String(form.get("telefono") ?? "").trim();
  const pin = String(form.get("pin") ?? "").trim();
  const mail = String(form.get("email") ?? "").trim();
  const digitos = telefono.replace(/\D/g, "");
  if (nombre.length < 2) return { error: "Ingresá el nombre del local." };
  if (titular.length < 2) return { error: "Ingresá el nombre del responsable." };
  const email = mail.includes("@") ? mail : digitos.length >= 8 ? `${digitos}@caja.latriplel` : "";
  if (!email.includes("@")) return { error: "Ingresá un mail o un teléfono del responsable." };
  const creado = await crearUsuarioAdmin({
    email,
    nombre: titular,
    password: pin,
    rol: "franquiciada",
  });
  if ("error" in creado) return { error: creado.error };
  await guardarFranquicia({
    id: creado.usuario.id,
    nombre,
    direccion,
    telefono,
    titular,
    recibePedidos: true,
    creadoEn: new Date().toISOString(),
  });
  revalidatePath("/caja");
  return { ok: `${nombre} quedó cargada. ${titular} entra con su clave. Sus empleados los carga ella; los pedidos llegan al operador central.` };
}

export async function actualizarFranquiciaCaja(form: FormData): Promise<EstadoFranquicia> {
  const sesion = await getSesion();
  if (!puedeAdministrarFranquicias(sesion?.rol)) return { error: "Solo el operador central modifica otros locales." };
  const resultado = await actualizarFranquicia(String(form.get("id") ?? ""), {
    nombre: String(form.get("nombre") ?? ""),
    direccion: String(form.get("direccion") ?? ""),
    telefono: String(form.get("telefono") ?? ""),
    titular: String(form.get("titular") ?? ""),
  });
  if ("error" in resultado) return { error: resultado.error };
  revalidatePath("/caja");
  return { ok: `${resultado.local.nombre} quedó actualizada.` };
}

export async function guardarRecepcionFranquiciaCaja(form: FormData): Promise<EstadoFranquicia> {
  const sesion = await getSesion();
  if (!puedeAdministrarFranquicias(sesion?.rol)) return { error: "Solo el operador central activa o pausa un local." };
  const resultado = await guardarRecepcionFranquicia(String(form.get("id") ?? ""), form.get("recibe") === "1");
  if ("error" in resultado) return { error: resultado.error };
  revalidatePath("/caja");
  return {
    ok: resultado.local.recibePedidos
      ? `${resultado.local.nombre} vuelve a recibir pedidos.`
      : `${resultado.local.nombre} quedó en pausa: no le llegan pedidos.`,
  };
}

export async function guardarAumentoStockLocalCaja(form: FormData): Promise<EstadoFranquicia> {
  const sesion = await getSesion();
  if (!puedeAdministrarFranquicias(sesion?.rol)) {
    return { error: "Solo el operador central cambia este permiso." };
  }
  const id = String(form.get("id") ?? "").trim();
  const permitir = form.get("permitir") === "1";
  if (!id) return { error: "No encontramos a la responsable de ese local." };
  const resultado = await guardarAumentoStockResponsable(id, permitir);
  if ("error" in resultado) return { error: resultado.error };
  revalidatePath("/caja");
  return {
    ok: permitir
      ? `${resultado.usuario.nombre} puede aumentar stock y cargar costos y precios.`
      : `${resultado.usuario.nombre} ya no puede aumentar stock ni cargar costos.`,
  };
}

export async function listarParaCaja() {
  const sesion = await getSesion();
  if (!sesion) return [];
  const pedidos = await leerPedidosFranquicia();
  if (puedeAdministrarFranquicias(sesion.rol)) return pedidos;
  const quien = await franquiciaDeSesion(["pedidos", "stock"]);
  if (!quien) return [];
  return pedidos.filter((p) => p.franquiciaId === quien.franquiciaId).map(pedidoParaLocal);
}
