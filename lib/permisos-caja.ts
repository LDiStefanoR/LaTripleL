export const PERMISOS_CAJA = [
  "venta",
  "listados",
  "stock",
  "clientes",
  "productos",
  "mantenimiento",
  "empleados",
  "deudas",
  "pedidos",
  "incidencias",
  "historialCaja",
  "generarDeuda",
  "cobrar",
] as const;

export type PermisoCaja = (typeof PERMISOS_CAJA)[number];

export const ETIQUETA_PERMISO_CAJA: Record<PermisoCaja, string> = {
  venta: "Caja / Ventas",
  listados: "Listados",
  stock: "Stock e inventario",
  clientes: "Clientes",
  productos: "Productos",
  mantenimiento: "Mantenimiento",
  empleados: "Gestión de empleados",
  deudas: "Panel de deudas",
  pedidos: "Pedidos de mercadería",
  incidencias: "Historial de incidencias",
  historialCaja: "Historial de aperturas y cierres",
  generarDeuda: "Generar ventas en deuda",
  cobrar: "Cobrar e imputar pagos",
};

/** Menú completo del local (dueña / responsable). */
const MENU_LOCAL: PermisoCaja[] = [...PERMISOS_CAJA];

/** Default para empleados nuevos de caja si no se marca nada especial. */
const BASE_CAJA: PermisoCaja[] = [
  "venta",
  "listados",
  "stock",
  "clientes",
  "productos",
  "mantenimiento",
  "deudas",
  "pedidos",
  "generarDeuda",
  "cobrar",
];

export function esPermisoCaja(valor: unknown): valor is PermisoCaja {
  return PERMISOS_CAJA.includes(valor as PermisoCaja);
}

export function permisosCajaDe(
  rol: string,
  guardados?: readonly string[] | null,
  _franquiciaId?: string,
): PermisoCaja[] {
  if (rol === "admin" || rol === "superadmin") return [...PERMISOS_CAJA];
  if (rol === "operador") return ["listados", "stock", "productos", "mantenimiento", "pedidos"];
  // Responsable del local: acceso completo a paneles del local.
  if (rol === "franquiciada" || rol === "franquiciado") {
    return [...MENU_LOCAL];
  }
  if (rol !== "caja") return [];
  // Empleado: solo lo que Leila le marcó. Sin lista = base completa (sin empleados/incidencias/historial).
  if (!guardados || guardados.length === 0) return [...BASE_CAJA];
  return PERMISOS_CAJA.filter((permiso) => guardados.includes(permiso));
}

export function leerPermisosForm(form: FormData): PermisoCaja[] {
  return PERMISOS_CAJA.filter((permiso) => form.get(`permiso_${permiso}`) === "1");
}
