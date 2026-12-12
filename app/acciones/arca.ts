"use server";

import { revalidatePath } from "next/cache";
import { probarArca, type InformeArca } from "@/lib/arca";
import { resumenArcaOperativo } from "@/lib/arca-caja";
import { guardarArcaConfig, type ArcaConfig } from "@/lib/arca-config";
import { exigirPermisoCaja } from "@/lib/exigir-permiso";

export type EstadoArca = { error?: string; ok?: string; informe?: InformeArca } | null;

function revalidar() {
  revalidatePath("/caja");
}

export async function leerResumenArcaCaja() {
  const sesion = await exigirPermisoCaja("mantenimiento");
  if (!sesion) return null;
  return resumenArcaOperativo();
}

export async function guardarArcaCaja(form: FormData): Promise<EstadoArca> {
  const sesion = await exigirPermisoCaja("mantenimiento");
  if (!sesion || (sesion.rol !== "admin" && sesion.rol !== "operador")) {
    return { error: "Solo el operador central puede cambiar ARCA." };
  }
  const datos: Partial<ArcaConfig> = {
    emisionActiva: String(form.get("emisionActiva") ?? "") === "1",
    ambiente: String(form.get("ambiente") ?? "") === "prod" ? "prod" : "homo",
    cuit: String(form.get("cuit") ?? ""),
    puntoVenta: Number(form.get("puntoVenta") ?? 1),
    condicion:
      String(form.get("condicion") ?? "") === "responsable_inscripto"
        ? "responsable_inscripto"
        : "monotributo",
    ivaAlicuota: Number(String(form.get("ivaAlicuota") ?? "21").replace(",", ".")),
    preciosConIva: String(form.get("preciosConIva") ?? "1") === "1",
    topeMensual: Number(String(form.get("topeMensual") ?? "0").replace(/\D/g, "")),
    permitirSaltearCae: String(form.get("permitirSaltearCae") ?? "") === "1",
    modoCae:
      String(form.get("modoCae") ?? "") === "solo_electronicos"
        ? "solo_electronicos"
        : String(form.get("modoCae") ?? "") === "tope_sigue_electronicos"
          ? "tope_sigue_electronicos"
          : "todos",
  };
  const cert = String(form.get("cert") ?? "").trim();
  const key = String(form.get("key") ?? "").trim();
  if (cert) datos.cert = cert;
  if (key) datos.key = key;
  await guardarArcaConfig(datos);
  revalidar();
  return { ok: "Guardamos ARCA. Los próximos tickets de caja usan esta configuración." };
}

export async function probarArcaCaja(): Promise<EstadoArca> {
  const sesion = await exigirPermisoCaja("mantenimiento");
  if (!sesion) return { error: "No tenés permiso." };
  try {
    const informe = await probarArca();
    const red = informe.chequeos.find((c) => c.id === "dummy");
    if (informe.ok) {
      return { ok: `Conexión ARCA lista (${informe.ambiente}). CUIT ${informe.cuit || "—"} · punto ${informe.puntoVenta}.`, informe };
    }
    if (red && !red.ok) {
      return { error: red.detalle, informe };
    }
    const primero = informe.chequeos.find((c) => !c.ok && c.id !== "emision");
    return {
      error: primero?.detalle ?? "Hay puntos de ARCA que hay que completar.",
      informe,
    };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo comprobar la conexión a AFIP." };
  }
}
