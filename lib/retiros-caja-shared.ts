/** Tipos y constantes seguros para el cliente (sin fs). */

export const RUBROS_EXTRACCION = [
  "Proveedores",
  "Uber / envíos",
  "Sueldos",
  "Impuestos",
  "Luz",
  "Alquiler",
  "Varios",
] as const;

export type RubroExtraccion = (typeof RUBROS_EXTRACCION)[number] | string;

export type RetiroCaja = {
  id: string;
  creadoEn: string;
  empleado: string;
  empleadoEmail: string;
  concepto: string;
  rubro?: RubroExtraccion;
  monto: number;
};
