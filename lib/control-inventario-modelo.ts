export type ControlInventario = {
  id: string;
  iniciadoEn: string;
  empleado: string;
  unidadesAnteriores: number;
  contados: Record<string, number>;
};
