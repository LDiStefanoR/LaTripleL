import { escribirJsonData, leerJsonData } from "@/lib/data-fs";

export type CondicionIvaArca = "monotributo" | "responsable_inscripto";

export type ArcaConfig = {
  emisionActiva: boolean;
  ambiente: "homo" | "prod";
  cuit: string;
  puntoVenta: number;
  condicion: CondicionIvaArca;
  ivaAlicuota: number;
  preciosConIva: boolean;
  cert: string;
  key: string;
  /** 0 = sin tope. Si hay tope, al alcanzarlo se deja de pedir CAE. */
  topeMensual: number;
  /** todos: factura todo hasta el tope. solo_electronicos: contado sin CAE. tope_sigue_electronicos: pasado el tope, solo transferencia, electrónicos y mixtos. */
  modoCae: "todos" | "solo_electronicos" | "tope_sigue_electronicos";
  /** Muestra en caja el botón para no pedir CAE en esa venta. */
  permitirSaltearCae: boolean;
};

const VACIO: ArcaConfig = {
  emisionActiva: false,
  ambiente: "homo",
  cuit: "",
  puntoVenta: 1,
  condicion: "monotributo",
  ivaAlicuota: 21,
  preciosConIva: true,
  cert: "",
  key: "",
  topeMensual: 0,
  modoCae: "todos",
  permitirSaltearCae: false,
};

function numero(valor: unknown, base: number, min: number, max: number) {
  const n = Number(valor);
  if (!Number.isFinite(n)) return base;
  return Math.min(max, Math.max(min, n));
}

export function normalizarArca(raw: Partial<ArcaConfig> | null | undefined): ArcaConfig {
  const ambiente = raw?.ambiente === "prod" ? "prod" : "homo";
  const condicion = raw?.condicion === "responsable_inscripto" ? "responsable_inscripto" : "monotributo";
  return {
    emisionActiva: raw?.emisionActiva === true,
    ambiente,
    cuit: String(raw?.cuit ?? "").replace(/\D/g, "").slice(0, 11),
    puntoVenta: Math.round(numero(raw?.puntoVenta, 1, 1, 99999)),
    condicion,
    ivaAlicuota: numero(raw?.ivaAlicuota, 21, 0, 27),
    preciosConIva: raw?.preciosConIva !== false,
    cert: String(raw?.cert ?? "").trim(),
    key: String(raw?.key ?? "").trim(),
    topeMensual: Math.round(numero(raw?.topeMensual, 0, 0, 99_999_999_999)),
    modoCae:
      raw?.modoCae === "solo_electronicos" || raw?.modoCae === "tope_sigue_electronicos"
        ? raw.modoCae
        : "todos",
    permitirSaltearCae: raw?.permitirSaltearCae === true,
  };
}

export async function leerArcaConfig(): Promise<ArcaConfig> {
  const parsed = await leerJsonData<Partial<ArcaConfig>>("arca.json", VACIO);
  return normalizarArca(parsed);
}

export async function guardarArcaConfig(datos: Partial<ArcaConfig>): Promise<ArcaConfig> {
  const actual = await leerArcaConfig();
  const siguiente = normalizarArca({ ...actual, ...datos });
  await escribirJsonData("arca.json", siguiente);
  return siguiente;
}

export function arcaListo(cfg: ArcaConfig) {
  return (
    cfg.cuit.length === 11 &&
    cfg.cert.includes("BEGIN CERTIFICATE") &&
    cfg.key.includes("PRIVATE KEY")
  );
}
