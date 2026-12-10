import type { RolUsuario } from "@/types/auth";

export function rutaPorRol(rol: RolUsuario) {
  if (rol === "admin" || rol === "superadmin" || rol === "caja" || rol === "franquiciado") return "/caja";
  return "/cuenta";
}

export function esSuperAdmin(rol?: string | null) {
  return rol === "admin" || rol === "superadmin";
}

export function puedeCobrar(rol?: string | null) {
  return rol === "admin" || rol === "superadmin" || rol === "caja" || rol === "franquiciado";
}

export function esOperativo(rol?: string | null) {
  return rol === "admin" || rol === "superadmin" || rol === "caja" || rol === "franquiciado";
}
