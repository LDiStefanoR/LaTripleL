"use server";

import { revalidatePath } from "next/cache";
import { probarArca } from "@/lib/arca";
import { resumenArcaOperativo } from "@/lib/arca-caja";
import { guardarArcaConfig, type ArcaConfig } from "@/lib/arca-config";
import { exigirPermisoCaja } from "@/lib/exigir-permiso";

export type EstadoArca = { error?: string; ok?: string } | null;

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
  if (!sesion || sesion.rol !== "admin") {
    return { error: "Solo administración puede cambiar ARCA." };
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
    const r = await probarArca();
    const base = `Conectó con AFIP/ARCA (${r.ambiente}). App ${r.appserver} · DB ${r.dbserver} · Auth ${r.authserver}.`;
    if (r.aviso) return { ok: `${base} ${r.aviso}` };
    if (r.autenticado) {
      return {
        ok: `${base} Certificado autenticado. Último comprobante tipo ${r.tipo} en punto de venta ${r.puntoVenta}: ${r.ultimo}.`,
      };
    }
    return { ok: base };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo comprobar la conexión a AFIP." };
  }
}
