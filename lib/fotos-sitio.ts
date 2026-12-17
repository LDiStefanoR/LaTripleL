import { promises as fs } from "fs";
import path from "path";
import {
  blobActivo,
  borrarFotoBlob,
  esUrlBlob,
  subirFotoBlob,
} from "@/lib/blob-datos";
import { comprimirImagenSitio } from "@/lib/comprimir-imagen";
import {
  borrarFotoDrive,
  type CarpetaFotos,
  driveFotosActivo,
  subirFotoDrive,
} from "@/lib/drive-fotos";

export function parsearRutaFoto(ruta: string) {
  const limpia = ruta.replace(/\\/g, "/");
  const m = limpia.match(
    /^\/recursos\/(imagenes-productos|imagenes-rubros|web)\/([^/]+)$/,
  );
  if (!m) return null;
  return { carpeta: m[1] as CarpetaFotos, nombre: m[2] };
}

function rutaLocal(
  lugar: "recursos" | "public",
  carpeta: CarpetaFotos,
  nombre: string,
) {
  const raiz = /* turbopackIgnore: true */ process.cwd();
  if (lugar === "public") {
    return path.join(raiz, "public", "recursos", carpeta, nombre);
  }
  return path.join(raiz, "recursos", carpeta, nombre);
}

export async function guardarFotoSitio(opts: {
  carpeta: CarpetaFotos;
  nombre: string;
  buffer: Buffer;
  mime: string;
}) {
  const comprimida = await comprimirImagenSitio(opts.buffer, opts.mime);
  const nombreBase = opts.nombre.replace(/\.[^.]+$/, "") || opts.nombre;
  const nombre = `${nombreBase}${comprimida.ext}`;
  const buffer = comprimida.buffer;
  const mime = comprimida.mime;

  if (blobActivo() || process.env.VERCEL) {
    try {
      const url = await subirFotoBlob(opts.carpeta, nombre, buffer, mime);
      if (url) return url;
    } catch (error) {
      console.error("[foto] blob", error);
      if (process.env.VERCEL) {
        throw error instanceof Error
          ? error
          : new Error("No se pudo guardar la foto en Vercel Blob.");
      }
    }
  }

  const destRecursos = rutaLocal("recursos", opts.carpeta, nombre);
  const destPublic = rutaLocal("public", opts.carpeta, nombre);
  await fs.mkdir(path.dirname(destRecursos), { recursive: true });
  await fs.mkdir(path.dirname(destPublic), { recursive: true });
  await fs.writeFile(destRecursos, buffer);
  await fs.writeFile(destPublic, buffer);

  if (driveFotosActivo()) {
    try {
      await subirFotoDrive({
        carpeta: opts.carpeta,
        nombre,
        buffer,
        mime,
      });
    } catch (error) {
      console.error("[drive] No se pudo subir la foto", error);
    }
  }

  return `/recursos/${opts.carpeta}/${nombre}`;
}

export async function borrarFotoSitioSiLibre(
  ruta: string | undefined,
  usadas: Iterable<string>,
) {
  if (!ruta) return;
  const set = new Set(usadas);
  if (set.has(ruta)) return;

  if (esUrlBlob(ruta)) {
    await borrarFotoBlob(ruta);
    return;
  }

  const parsed = parsearRutaFoto(ruta);
  if (!parsed) return;

  await fs
    .unlink(rutaLocal("recursos", parsed.carpeta, parsed.nombre))
    .catch(() => undefined);
  await fs
    .unlink(rutaLocal("public", parsed.carpeta, parsed.nombre))
    .catch(() => undefined);
  if (driveFotosActivo()) {
    await borrarFotoDrive(parsed.carpeta, parsed.nombre).catch((error) => {
      console.error("[drive] No se pudo borrar la foto", error);
    });
  }
}
