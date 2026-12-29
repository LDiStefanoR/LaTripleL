import type { RolUsuario } from "@/types/auth";

/** Local de Garay 1005, que comparte el stock general. */
export const ID_LOCAL_CASA = "garay-1005";

export function esLocalAjeno(franquiciaId?: string | null) {
  return Boolean(franquiciaId) && franquiciaId !== ID_LOCAL_CASA;
}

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

/** Personal del local: responsable o empleado de caja. */
export function esUsuarioLocal(rol?: string | null) {
  return rol === "caja" || esFranquiciada(rol);
}

export function puedeCobrar(rol?: string | null) {
  return rol === "admin" || rol === "operador" || rol === "superadmin" || rol === "caja" || esFranquiciada(rol);
}

export function esOperativo(rol?: string | null) {
  return rol === "admin" || rol === "operador" || rol === "superadmin" || rol === "caja" || esFranquiciada(rol);
}
