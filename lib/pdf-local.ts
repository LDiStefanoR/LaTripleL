import { existsSync, promises as fs, statSync } from "fs";
import path from "path";
import { ADDRESS_FULL, BRAND_NAME, PHONE_DISPLAY } from "@/lib/brand";
import { leerAjustesCuenta } from "@/lib/cuentas";
import { datosLocalDesde, type DatosLocal } from "@/lib/datos-local";

export function fuentePdf() {
  const candidatos = [
    path.join(process.env.WINDIR || "C:\\Windows", "Fonts", "arial.ttf"),
    path.join(process.env.WINDIR || "C:\\Windows", "Fonts", "ARIAL.TTF"),
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
  ];
  return candidatos.find((archivo) => existsSync(archivo)) ?? null;
}

export async function bufferLogo(ruta = ""): Promise<Buffer | null> {
  const limpia = ruta.trim();
  const candidatos = [
    limpia ? limpia.replace(/^\//, "") : "",
    limpia ? path.join(/* turbopackIgnore: true */ process.cwd(), "public", limpia.replace(/^\//, "")) : "",
    path.join(/* turbopackIgnore: true */ process.cwd(), "public", "recursos", "logo.jpg"),
    path.join(/* turbopackIgnore: true */ process.cwd(), "recursos", "logo.jpg"),
  ].filter(Boolean);
  try {
    if (/^https?:\/\//i.test(limpia) || limpia.startsWith("/api/media/")) {
      const base = process.env.NEXT_PUBLIC_SITE_URL?.trim() || "http://127.0.0.1:3005";
      const url = limpia.startsWith("http") ? limpia : `${base.replace(/\/$/, "")}${limpia}`;
      const res = await fetch(url);
      if (res.ok) return Buffer.from(await res.arrayBuffer());
    }
    for (const archivo of candidatos) {
      const abs = path.isAbsolute(archivo)
        ? archivo
        : path.join(/* turbopackIgnore: true */ process.cwd(), archivo);
      if (!existsSync(abs) || !statSync(abs).isFile()) continue;
      return await fs.readFile(abs);
    }
  } catch (error) {
    console.error("[pdf] logo", error);
  }
  return null;
}

export async function leerLocalPdf(): Promise<{ local: DatosLocal; logo: Buffer | null }> {
  const ajustes = await leerAjustesCuenta();
  const local = datosLocalDesde({
    nombre: ajustes.nombreLocal,
    mail: ajustes.mailLocal,
    telefono: ajustes.telefonoLocal,
    direccion: ajustes.direccionLocal,
    horarios: ajustes.horariosLocal,
    alias: ajustes.alias,
    cbu: ajustes.cbu,
    titular: ajustes.titular,
    banco: ajustes.banco,
    demoraEntrega: ajustes.demoraEntrega,
    logo: ajustes.logoLocal,
  });
  const logo = (await bufferLogo(local.logo)) || (await bufferLogo("/recursos/logo.jpg"));
  return { local, logo };
}

export function cuitGuiones(cuit: string) {
  const d = cuit.replace(/\D/g, "");
  if (d.length !== 11) return d || "—";
  return `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}`;
}

export function pesosPdf(valor: number) {
  return `$${Math.round(valor).toLocaleString("es-AR")}`;
}

export { BRAND_NAME, ADDRESS_FULL, PHONE_DISPLAY };
