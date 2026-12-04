"use server";

import { revalidatePath } from "next/cache";
import { cotizarPedidoFranquicia, crearPedidoFranquicia, leerPedidosFranquicia } from "@/lib/pedidos-franquicia";
import { getSesion } from "@/lib/sesion";
import { listarUsuarios } from "@/lib/usuarios";
import { leerRubros } from "@/lib/rubros";
import { leerProductos } from "@/lib/productos";

export type EstadoFranquicia = { error?: string; ok?: string } | null;

async function franquiciaDeSesion() {
  const sesion = await getSesion();
  if (!sesion) return null;
  if (sesion.rol === "admin") return { sesion, franquiciaId: "" };
  const usuario = (await listarUsuarios()).find((u) => u.email === sesion.email);
  if (!usuario) return null;
  const franquiciaId = usuario.rol === "franquiciado" ? usuario.franquiciaId || usuario.id : usuario.franquiciaId || "";
  if (!franquiciaId) return null;
  return { sesion, franquiciaId };
}

export async function pedirMercaderiaFranquicia(form: FormData): Promise<EstadoFranquicia> {
  const quien = await franquiciaDeSesion();
  if (!quien?.franquiciaId) return { error: "Solo una franquicia puede armar este pedido." };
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
  return { ok: `Pedido ${resultado.numero} enviado a administración. No incluye proveedores.` };
}

export async function cotizarFranquicia(form: FormData): Promise<EstadoFranquicia> {
  const sesion = await getSesion();
  if (sesion?.rol !== "admin") return { error: "Solo administración pone el precio a la franquicia." };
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

export async function listarParaCaja() {
  const sesion = await getSesion();
  if (!sesion) return [];
  const pedidos = await leerPedidosFranquicia();
  if (sesion.rol === "admin") return pedidos;
  const quien = await franquiciaDeSesion();
  if (!quien?.franquiciaId) return [];
  return pedidos.filter((p) => p.franquiciaId === quien.franquiciaId);
}
