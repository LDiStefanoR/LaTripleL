export const PERMISOS_CAJA = [
  "venta",
  "listados",
  "stock",
  "clientes",
  "productos",
  "mantenimiento",
  "deudas",
] as const;

export type PermisoCaja = (typeof PERMISOS_CAJA)[number];

export const ETIQUETA_PERMISO_CAJA: Record<PermisoCaja, string> = {
  venta: "Caja / Ventas",
  listados: "Listados",
  stock: "Stock / Pedidos de mercadería",
  clientes: "Clientes",
  productos: "Productos",
  mantenimiento: "Mantenimiento",
  deudas: "Deudas",
};

const BASE_CAJA: PermisoCaja[] = [
  "venta",
  "listados",
  "stock",
  "clientes",
  "productos",
  "mantenimiento",
  "deudas",
];

/** Menú local (franquiciada / empleados del local): incluye deudas para cobrar e imputar. */
const MENU_LOCAL: PermisoCaja[] = [
  "venta",
  "listados",
  "stock",
  "clientes",
  "productos",
  "mantenimiento",
  "deudas",
];

export function esPermisoCaja(valor: unknown): valor is PermisoCaja {
  return PERMISOS_CAJA.includes(valor as PermisoCaja);
}

export function permisosCajaDe(
  rol: string,
  guardados?: readonly string[] | null,
  franquiciaId?: string,
): PermisoCaja[] {
  if (rol === "admin" || rol === "superadmin") return [...PERMISOS_CAJA];
  if (rol === "operador") return ["listados", "stock", "productos", "mantenimiento"];
  // Franquiciada: siempre ve Deudas (cobrar/imputar). Sin operaciones de operador/admin.
  if (rol === "franquiciada" || rol === "franquiciado") {
    return [...MENU_LOCAL];
  }
  const lista = !guardados
    ? [...BASE_CAJA]
    : PERMISOS_CAJA.filter((permiso) => guardados.includes(permiso));
  // Empleados de una franquicia: menú local con deudas.
  // El cobro real se puede cortar con la regla "impedirCobrarDeudas".
  if (franquiciaId) {
    return PERMISOS_CAJA.filter((permiso) => MENU_LOCAL.includes(permiso) || lista.includes(permiso));
  }
  // Caja del local central: si no tiene lista guardada, incluye deudas.
  if (rol === "caja" && !guardados?.length) return [...BASE_CAJA];
  // Si tiene lista guardada sin deudas, igual se puede sumar deudas al menú de caja local.
  if (rol === "caja" && !lista.includes("deudas")) {
    return [...lista, "deudas"];
  }
  return lista;
}

export function leerPermisosForm(form: FormData): PermisoCaja[] {
  return PERMISOS_CAJA.filter((permiso) => form.get(`permiso_${permiso}`) === "1");
}
