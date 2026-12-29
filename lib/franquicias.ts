import { escribirJsonData, leerJsonData } from "@/lib/data-fs";

import { ID_LOCAL_CASA } from "@/lib/roles";

export const ID_FRANQUICIA_CASA = ID_LOCAL_CASA;

export type FranquiciaLocal = {
  id: string;
  nombre: string;
  direccion: string;
  telefono: string;
  titular: string;
  /** La de Garay 1005. No tiene usuario propio: la maneja el superadministrador. */
  casa?: boolean;
  /** Si está apagado, esa franquicia no puede enviar pedidos al superadministrador. */
  recibePedidos: boolean;
  creadoEn: string;
};

function casaCentral(): FranquiciaLocal {
  return {
    id: ID_FRANQUICIA_CASA,
    nombre: "La Triple L",
    direccion: "Calle Garay 1005",
    telefono: "",
    titular: "Casa central",
    casa: true,
    recibePedidos: true,
    creadoEn: "2026-12-06T00:00:00.000Z",
  };
}

async function leerLista() {
  const lista = await leerJsonData<FranquiciaLocal[]>("franquicias.json", []);
  return Array.isArray(lista) ? lista : [];
}

export async function leerFranquicias() {
  const lista = await leerLista();
  if (lista.some((f) => f.id === ID_FRANQUICIA_CASA)) return lista;
  const siguiente = [casaCentral(), ...lista];
  await escribirJsonData("franquicias.json", siguiente);
  return siguiente;
}

export async function guardarFranquicia(local: FranquiciaLocal) {
  const lista = await leerFranquicias();
  const index = lista.findIndex((f) => f.id === local.id);
  if (index >= 0) lista[index] = local;
  else lista.unshift(local);
  await escribirJsonData("franquicias.json", lista);
  return local;
}

export async function actualizarFranquicia(
  id: string,
  datos: { nombre: string; direccion: string; telefono: string; titular: string },
) {
  const lista = await leerFranquicias();
  const local = lista.find((f) => f.id === id);
  if (!local) return { error: "No encontramos esa franquicia." as const };
  if (datos.nombre.trim().length < 2) return { error: "Ingresá el nombre de la franquicia." as const };
  local.nombre = datos.nombre.trim();
  local.direccion = datos.direccion.trim();
  local.telefono = datos.telefono.trim();
  local.titular = datos.titular.trim() || local.titular;
  await escribirJsonData("franquicias.json", lista);
  return { ok: true as const, local };
}

export async function guardarRecepcionFranquicia(id: string, recibePedidos: boolean) {
  const lista = await leerFranquicias();
  const local = lista.find((f) => f.id === id);
  if (!local) return { error: "No encontramos esa franquicia." as const };
  local.recibePedidos = recibePedidos;
  await escribirJsonData("franquicias.json", lista);
  return { ok: true as const, local };
}
