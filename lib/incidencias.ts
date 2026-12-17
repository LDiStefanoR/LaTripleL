import { randomUUID } from "crypto";
import { escribirJsonData, leerJsonData } from "@/lib/data-fs";

export type IncidenciaCaja = {
  id: string;
  creadoEn: string;
  empleadoId: string;
  empleado: string;
  tipo: "borro_linea" | "regularizacion" | "aumento_stock";
  detalle: string;
  /** Datos estructurados de regularización de stock. */
  productoCodigo?: string;
  productoNombre?: string;
  stockAnterior?: number | null;
  stockNuevo?: number;
  motivo?: string;
  /** Baja de stock: se destaca en el panel de incidencias. */
  destacada?: boolean;
};

export async function leerIncidencias() {
  const lista = await leerJsonData<IncidenciaCaja[]>("incidencias.json", []);
  return Array.isArray(lista) ? lista : [];
}

export async function registrarIncidencia(
  datos: Omit<IncidenciaCaja, "id" | "creadoEn">,
) {
  const lista = await leerIncidencias();
  const item: IncidenciaCaja = {
    id: randomUUID(),
    creadoEn: new Date().toISOString(),
    empleadoId: datos.empleadoId,
    empleado: datos.empleado,
    tipo: datos.tipo,
    detalle: datos.detalle.trim(),
    productoCodigo: datos.productoCodigo,
    productoNombre: datos.productoNombre,
    stockAnterior: datos.stockAnterior,
    stockNuevo: datos.stockNuevo,
    motivo: datos.motivo?.trim() || undefined,
    destacada: datos.destacada === true,
  };
  lista.unshift(item);
  await escribirJsonData("incidencias.json", lista.slice(0, 400));
  return item;
}
