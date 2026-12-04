import type { RolUsuario } from "@/types/auth";

export function rutaPorRol(rol: RolUsuario) {
  if (rol === "admin" || rol === "caja" || rol === "franquiciado") return "/caja";
  return "/cuenta";
}

export function puedeCobrar(rol?: string | null) {
  return rol === "admin" || rol === "caja" || rol === "franquiciado";
}

export function esOperativo(rol?: string | null) {
  return rol === "admin" || rol === "caja" || rol === "franquiciado";
}
