import sharp from "sharp";

/** Límite de lado largo para fotos de catálogo (calidad buena, peso bajo). */
const MAX_LADO = 1600;
const CALIDAD_WEBP = 82;

export type ImagenComprimida = {
  buffer: Buffer;
  mime: string;
  ext: string;
};

/**
 * Reduce peso de fotos (resize + WebP) conservando calidad visual.
 * Si sharp falla, devuelve el original.
 */
export async function comprimirImagenSitio(
  buffer: Buffer,
  mimeEntrada?: string,
): Promise<ImagenComprimida> {
  try {
    const imagen = sharp(buffer, { failOn: "none" }).rotate();
    const meta = await imagen.metadata();
    const ancho = meta.width || 0;
    const alto = meta.height || 0;
    const necesitaResize = Math.max(ancho, alto) > MAX_LADO;

    let pipeline = imagen;
    if (necesitaResize) {
      pipeline = pipeline.resize({
        width: ancho >= alto ? MAX_LADO : undefined,
        height: alto > ancho ? MAX_LADO : undefined,
        fit: "inside",
        withoutEnlargement: true,
      });
    }

    const out = await pipeline
      .webp({ quality: CALIDAD_WEBP, effort: 4 })
      .toBuffer();

    return { buffer: out, mime: "image/webp", ext: ".webp" };
  } catch (error) {
    console.error("[comprimir-imagen]", error);
    const mime = mimeEntrada || "image/jpeg";
    const ext =
      mime === "image/png" ? ".png" : mime === "image/webp" ? ".webp" : ".jpg";
    return { buffer, mime, ext };
  }
}
