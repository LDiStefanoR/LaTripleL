import type { RolUsuario } from "@/types/auth";

export function esFranquiciada(rol?: string | null) {
  return rol === "franquiciada" || rol === "franquiciado";
}

/** Operador central: precios, compras, franquiciadas y mantenimiento. */
export function esOperadorCentral(rol?: string | null) {
  return rol === "operador" || rol === "admin";
}

export function rutaPorRol(rol: RolUsuario) {
  if (rol === "admin" || rol === "operador" || rol === "superadmin" || rol === "caja" || esFranquiciada(rol)) return "/caja";
  return "/cuenta";
}

export function esSuperAdmin(rol?: string | null) {
  return rol === "admin" || rol === "superadmin";
}

/** Quién puede cargar y administrar franquiciadas (no sus empleados). */
export function puedeAdministrarFranquicias(rol?: string | null) {
  return rol === "operador" || rol === "admin" || rol === "superadmin";
}

export function puedeCobrar(rol?: string | null) {
  return rol === "admin" || rol === "operador" || rol === "superadmin" || rol === "caja" || esFranquiciada(rol);
}

export function esOperativo(rol?: string | null) {
  return rol === "admin" || rol === "operador" || rol === "superadmin" || rol === "caja" || esFranquiciada(rol);
}
