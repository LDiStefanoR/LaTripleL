import QRCode from "qrcode";
import type { FiscalCaja, VentaCaja } from "@/lib/caja";
import { diaArgentina, fechaCaeTxt } from "@/lib/venta-texto";

export { fechaCaeTxt };

export function letraAfip(tipo?: number) {
  if (tipo === 1 || tipo === 3) return "A";
  if (tipo === 6 || tipo === 8) return "B";
  if (tipo === 11 || tipo === 13) return "C";
  return "";
}

export function nombreComprobanteAfip(tipo?: number) {
  if (tipo === 1) return "FACTURA A";
  if (tipo === 6) return "FACTURA B";
  if (tipo === 11) return "FACTURA C";
  if (tipo === 3) return "NOTA DE CRÉDITO A";
  if (tipo === 8) return "NOTA DE CRÉDITO B";
  if (tipo === 13) return "NOTA DE CRÉDITO C";
  return "COMPROBANTE";
}

function docReceptor(documento: string) {
  const d = documento.replace(/\D/g, "");
  if (d.length === 11) return { tipo: 80, nro: Number(d) };
  if (d.length === 8 || d.length === 7) return { tipo: 96, nro: Number(d) };
  return { tipo: 99, nro: 0 };
}

export async function pngQrAfip(opts: {
  venta: VentaCaja;
  fiscal: FiscalCaja;
  cuit: string;
  documentoCliente?: string;
}): Promise<Buffer | null> {
  const { venta, fiscal, cuit } = opts;
  const cuitN = Number(cuit.replace(/\D/g, ""));
  const caeN = Number(String(fiscal.cae ?? "").replace(/\D/g, ""));
  if (!cuitN || !caeN || !fiscal.puntoVenta || !fiscal.numeroAfip || !fiscal.tipoAfip) {
    return null;
  }
  const receptor = docReceptor(opts.documentoCliente ?? "");
  const payload = {
    ver: 1,
    fecha: diaArgentina(new Date(venta.creadoEn)),
    cuit: cuitN,
    ptoVta: fiscal.puntoVenta,
    tipoCmp: fiscal.tipoAfip,
    nroCmp: fiscal.numeroAfip,
    importe: Math.round(venta.total * 100) / 100,
    moneda: "PES",
    ctz: 1,
    tipoDocRec: receptor.tipo,
    nroDocRec: receptor.nro,
    tipoCodAut: "E",
    codAut: caeN,
  };
  const url = `https://www.afip.gob.ar/fe/qr/?p=${Buffer.from(JSON.stringify(payload)).toString("base64")}`;
  try {
    return await QRCode.toBuffer(url, { type: "png", margin: 0, width: 220, errorCorrectionLevel: "M" });
  } catch (error) {
    console.error("[factura] qr", error);
    return null;
  }
}
