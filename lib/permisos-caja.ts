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
  stock: "Stock",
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
  // Franquiciada: caja, stock (pedidos), deudas, listados y mantenimiento (clientes/productos/empleados).
  if (rol === "franquiciada" || rol === "franquiciado") {
    return ["venta", "listados", "stock", "clientes", "productos", "mantenimiento", "deudas"];
  }
  const lista = !guardados
    ? [...BASE_CAJA]
    : PERMISOS_CAJA.filter((permiso) => guardados.includes(permiso));
  // Empleados de una franquicia operan el local: caja, clientes y deudas.
  // El cobro real de deudas se puede cortar con la regla "impedirCobrarDeudas".
  if (franquiciaId) {
    const minimos: PermisoCaja[] = [
      "venta",
      "listados",
      "stock",
      "clientes",
      "productos",
      "mantenimiento",
      "deudas",
    ];
    return PERMISOS_CAJA.filter((permiso) => minimos.includes(permiso) || lista.includes(permiso));
  }
  return lista;
}

export function leerPermisosForm(form: FormData): PermisoCaja[] {
  return PERMISOS_CAJA.filter((permiso) => form.get(`permiso_${permiso}`) === "1");
}
