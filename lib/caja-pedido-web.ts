export const CANAL_CAJA_PEDIDO = "latriplel-caja-pedido";
export const CLAVE_CAJA_PEDIDO = "latriplel-cargar-pedido";

export type CargaPedidoCaja = {
  pedidoId: string;
  numero: string;
  cliente: string;
  email: string;
  telefono: string;
  direccion?: string;
  entrega?: string;
  pago?: string;
  lineas: { codigo: string; cantidad: number; precio?: number }[];
};

export function clavePedidoCaja(alcance = "central") {
  return `${CLAVE_CAJA_PEDIDO}:${alcance || "central"}`;
}

function claveDe(alcance: string) {
  return clavePedidoCaja(alcance);
}

export function publicarPedidoEnCaja(carga: CargaPedidoCaja) {
  const texto = JSON.stringify({ ...carga, alcance: "central" });
  localStorage.setItem(claveDe("central"), texto);
  try {
    const canal = new BroadcastChannel(CANAL_CAJA_PEDIDO);
    canal.postMessage(carga);
    canal.close();
  } catch {
    /* el otro tab también escucha storage */
  }
}

export function leerPedidoEnCaja(alcance = "central"): CargaPedidoCaja | null {
  if (alcance !== "central") return null;
  try {
    const texto = localStorage.getItem(claveDe("central"));
    if (!texto) return null;
    const data = JSON.parse(texto) as CargaPedidoCaja;
    if (!data?.pedidoId || !Array.isArray(data.lineas)) return null;
    return data;
  } catch {
    return null;
  }
}

export function limpiarPedidoEnCaja(alcance = "central") {
  localStorage.removeItem(claveDe(alcance || "central"));
}
