"use server";

import { revalidatePath } from "next/cache";
import { actualizarFranquicia, guardarFranquicia, guardarRecepcionFranquicia, leerFranquicias } from "@/lib/franquicias";
import { cotizarPedidoFranquicia, crearPedidoFranquicia, leerPedidosFranquicia } from "@/lib/pedidos-franquicia";
import { esFranquiciada, esSuperAdmin, puedeAdministrarFranquicias } from "@/lib/roles";
import { getSesion } from "@/lib/sesion";
import { crearUsuarioAdmin, listarUsuarios } from "@/lib/usuarios";
import { leerRubros } from "@/lib/rubros";
import { leerProductos } from "@/lib/productos";

export type EstadoFranquicia = { error?: string; ok?: string } | null;

async function franquiciaDeSesion() {
  const sesion = await getSesion();
  if (!sesion) return null;
  if (esSuperAdmin(sesion.rol)) return { sesion, franquiciaId: "" };
  const usuario = (await listarUsuarios()).find((u) => u.email === sesion.email);
  if (!usuario) return null;
  const franquiciaId = esFranquiciada(usuario.rol) ? usuario.franquiciaId || usuario.id : usuario.franquiciaId || "";
  if (!franquiciaId) return null;
  return { sesion, franquiciaId };
}

export async function pedirMercaderiaFranquicia(form: FormData): Promise<EstadoFranquicia> {
  const quien = await franquiciaDeSesion();
  if (!quien?.franquiciaId) return { error: "Solo una franquicia puede armar este pedido." };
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
  return { ok: `Pedido ${resultado.numero} enviado al operador central. No incluye proveedores.` };
}

export async function cotizarFranquicia(form: FormData): Promise<EstadoFranquicia> {
  const sesion = await getSesion();
  if (!puedeAdministrarFranquicias(sesion?.rol)) {
    return { error: "Solo el operador central pone el precio de costo a la franquicia." };
  }
  let precios: { productoId?: string; precio?: number }[] = [];
  try {
    precios = JSON.parse(String(form.get("precios") ?? "[]"));
  } catch {
    return { error: "Los precios no se pudieron leer." };
  }
  const resultado = await cotizarPedidoFranquicia({
    id: String(form.get("id") ?? ""),
    entregar: form.get("entregar") === "1",
    precios: precios.map((p) => ({ productoId: String(p.productoId ?? ""), precio: Number(p.precio) || 0 })),
  });
  if ("error" in resultado) return { error: resultado.error };
  revalidatePath("/caja");
  return {
    ok:
      resultado.estado === "entregado"
        ? `Pedido ${resultado.numero} cotizado y sumado al stock de la franquicia.`
        : `Pedido ${resultado.numero} cotizado.`,
  };
}

export async function crearFranquiciaCaja(form: FormData): Promise<EstadoFranquicia> {
  const sesion = await getSesion();
  if (!puedeAdministrarFranquicias(sesion?.rol)) return { error: "Solo el operador central carga franquiciadas." };
  const nombre = String(form.get("nombre") ?? "").trim();
  const titular = String(form.get("titular") ?? "").trim();
  const direccion = String(form.get("direccion") ?? "").trim();
  const telefono = String(form.get("telefono") ?? "").trim();
  const pin = String(form.get("pin") ?? "").trim();
  const mail = String(form.get("email") ?? "").trim();
  const digitos = telefono.replace(/\D/g, "");
  if (nombre.length < 2) return { error: "Ingresá el nombre de la franquicia." };
  if (titular.length < 2) return { error: "Ingresá quién es el franquiciado." };
  const email = mail.includes("@") ? mail : digitos.length >= 8 ? `${digitos}@caja.latriplel` : "";
  if (!email.includes("@")) return { error: "Ingresá un mail o un teléfono del franquiciado." };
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
  if (!puedeAdministrarFranquicias(sesion?.rol)) return { error: "Solo el operador central modifica franquiciadas." };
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
  if (!puedeAdministrarFranquicias(sesion?.rol)) return { error: "Solo el operador central activa o pausa una franquiciada." };
  const resultado = await guardarRecepcionFranquicia(String(form.get("id") ?? ""), form.get("recibe") === "1");
  if ("error" in resultado) return { error: resultado.error };
  revalidatePath("/caja");
  return {
    ok: resultado.local.recibePedidos
      ? `${resultado.local.nombre} vuelve a recibir pedidos.`
      : `${resultado.local.nombre} quedó en pausa: no le llegan pedidos.`,
  };
}

export async function listarParaCaja() {
  const sesion = await getSesion();
  if (!sesion) return [];
  const pedidos = await leerPedidosFranquicia();
  if (puedeAdministrarFranquicias(sesion.rol) || esSuperAdmin(sesion.rol)) return pedidos;
  const quien = await franquiciaDeSesion();
  if (!quien?.franquiciaId) return [];
  return pedidos.filter((p) => p.franquiciaId === quien.franquiciaId);
}
