import PDFDocument from "pdfkit";
import { etiquetaIvaReceptor } from "@/lib/arca";
import { leerArcaConfig } from "@/lib/arca-config";
import type { VentaCaja } from "@/lib/caja";
import {
  fechaCaeTxt,
  letraAfip,
  nombreComprobanteAfip,
  pngQrAfip,
} from "@/lib/comprobante-fiscal";
import {
  ADDRESS_FULL,
  BRAND_NAME,
  PHONE_DISPLAY,
  cuitGuiones,
  fuentePdf,
  leerLocalPdf,
  pesosPdf,
} from "@/lib/pdf-local";
import { buscarUsuarioPorId } from "@/lib/usuarios";
import { etiquetaFormaPago, fechaHoraVenta, nombreVisible } from "@/lib/venta-texto";

const NARANJA = "#E85D04";
const NEGRO = "#111111";
const GRIS = "#444444";

function armar(opciones: PDFKit.PDFDocumentOptions, dibujar: (doc: PDFKit.PDFDocument) => void | Promise<void>) {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument(opciones);
    const fuente = fuentePdf();
    if (fuente) doc.font(fuente);
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    Promise.resolve(dibujar(doc))
      .then(() => doc.end())
      .catch(reject);
  });
}

async function datosReceptor(venta: VentaCaja) {
  if (!venta.clienteId) return { nombre: venta.cliente, documento: "" };
  const persona = await buscarUsuarioPorId(venta.clienteId);
  const nombre = persona
    ? nombreVisible({ nombre: persona.nombre, apellido: persona.perfil?.apellido }) || venta.cliente
    : venta.cliente;
  return { nombre, documento: persona?.perfil?.documento?.trim() || "" };
}

function condicionIva(condicion: string) {
  return condicion === "responsable_inscripto" ? "IVA Responsable Inscripto" : "IVA Responsable Monotributo";
}

export async function armarFacturaA4(venta: VentaCaja) {
  const { dia, hora } = fechaHoraVenta(venta.creadoEn);
  const [{ local, logo }, arca, receptor] = await Promise.all([
    leerLocalPdf(),
    leerArcaConfig(),
    datosReceptor(venta),
  ]);
  const fiscal = venta.fiscal;
  const letra = letraAfip(fiscal?.tipoAfip) || "C";
  const titulo =
    venta.formaPago === "nota-credito"
      ? fiscal?.cae
        ? nombreComprobanteAfip(fiscal.tipoAfip)
        : "NOTA DE CREDITO"
      : fiscal?.cae
        ? nombreComprobanteAfip(fiscal.tipoAfip)
        : "TICKET INTERNO";
  const qr =
    fiscal?.cae && fiscal.puntoVenta && fiscal.numeroAfip && fiscal.tipoAfip
      ? await pngQrAfip({
          venta,
          fiscal,
          cuit: arca.cuit,
          documentoCliente: receptor.documento,
        })
      : null;
  const clienteAsignado = Boolean(venta.clienteId) && receptor.nombre.trim() && receptor.nombre !== "Cliente genérico";

  return armar(
    {
      size: "A4",
      margin: 40,
      info: { Title: `${titulo} ${venta.numero}`, Author: local.nombre || BRAND_NAME },
    },
    (doc) => {
      const x = 40;
      const ancho = doc.page.width - 80;
      let y = 36;

      if (logo) {
        try {
          doc.image(logo, x, y, { fit: [78, 78] });
        } catch {
          /* sin logo */
        }
      }
      const tx = logo ? x + 92 : x;
      doc.fontSize(20).fillColor(NEGRO).text(local.nombre || BRAND_NAME, tx, y, { width: ancho - 170 });
      doc.fontSize(10).fillColor(GRIS);
      doc.text(local.direccion || ADDRESS_FULL, tx, y + 26, { width: ancho - 170 });
      doc.text(`Tel. ${local.telefono || PHONE_DISPLAY}`, tx, y + 40);
      if (local.mail) doc.text(local.mail, tx, y + 54);
      if (arca.cuit) doc.fillColor(NEGRO).text(`CUIT ${cuitGuiones(arca.cuit)}`, tx, y + 68);
      doc.fontSize(9).fillColor(GRIS).text(condicionIva(arca.condicion), tx, y + 82);

      const cajaX = x + ancho - 72;
      doc.roundedRect(cajaX, y, 68, 68, 6).lineWidth(1.6).strokeColor(NARANJA).stroke();
      doc.fontSize(28).fillColor(NARANJA).text(letra, cajaX, y + 8, { width: 68, align: "center" });
      doc.fontSize(8).fillColor(NEGRO).text("COD. " + String(fiscal?.tipoAfip ?? "—"), cajaX, y + 46, {
        width: 68,
        align: "center",
      });

      y = 128;
      doc.moveTo(x, y).lineTo(x + ancho, y).lineWidth(1).strokeColor(NARANJA).stroke();
      y += 12;
      doc.fontSize(16).fillColor(NEGRO).text(titulo, x, y, { width: ancho - 200 });
      doc.fontSize(11).text(`Caja Nº ${venta.numero}`, x + ancho - 200, y, { width: 200, align: "right" });
      y += 22;
      if (fiscal?.numeroTxt) {
        doc.fontSize(12).fillColor(NARANJA).text(`Nº ${fiscal.numeroTxt}`, x, y);
        y += 18;
      }
      if (venta.anulada) {
        doc.fontSize(12).fillColor("#9b1c1c").text("ANULADA", x, y);
        y += 18;
      }

      doc.fontSize(10).fillColor(NEGRO);
      const col = (ancho - 12) / 2;
      const bloqueIzq = [
        `Fecha: ${dia}  ${hora}`,
        `Punto de venta: ${String(fiscal?.puntoVenta ?? arca.puntoVenta).padStart(5, "0")}`,
        `Empleado: ${venta.empleado}`,
        `Forma de pago: ${etiquetaFormaPago(venta.formaPago)}`,
      ];
      const bloqueDer = [
        clienteAsignado ? `Cliente: ${receptor.nombre}` : "Cliente: Consumidor final",
        receptor.documento ? `Documento: ${receptor.documento}` : clienteAsignado ? "Documento: —" : "Documento: Consumidor final",
        `IVA receptor: ${etiquetaIvaReceptor(fiscal?.condicionIvaReceptor ?? 5)}`,
        local.horarios ? `Horario: ${local.horarios}` : "",
      ].filter(Boolean);
      const y0 = y;
      for (const linea of bloqueIzq) {
        doc.text(linea, x, y, { width: col });
        y += 14;
      }
      let y2 = y0;
      for (const linea of bloqueDer) {
        doc.text(linea, x + col + 12, y2, { width: col });
        y2 += 14;
      }
      y = Math.max(y, y2) + 10;

      doc.moveTo(x, y).lineTo(x + ancho, y).strokeColor("#dddddd").stroke();
      y += 8;
      doc.fontSize(9).fillColor(GRIS);
      doc.text("Cant.", x, y, { width: 40 });
      doc.text("Código", x + 44, y, { width: 70 });
      doc.text("Producto", x + 118, y, { width: ancho - 230 });
      doc.text("P. unit.", x + ancho - 110, y, { width: 50, align: "right" });
      doc.text("Importe", x + ancho - 56, y, { width: 56, align: "right" });
      y += 14;
      doc.moveTo(x, y).lineTo(x + ancho, y).strokeColor(NARANJA).stroke();
      y += 8;
      doc.fontSize(10).fillColor(NEGRO);
      for (const linea of venta.lineas) {
        if (y > doc.page.height - 170) {
          doc.addPage();
          y = 48;
        }
        const importe = linea.precio * linea.cantidad;
        doc.text(String(linea.cantidad), x, y, { width: 40 });
        doc.text(linea.codigo, x + 44, y, { width: 70 });
        doc.text(linea.nombre, x + 118, y, { width: ancho - 230 });
        doc.text(pesosPdf(linea.precio), x + ancho - 110, y, { width: 50, align: "right" });
        doc.text(pesosPdf(importe), x + ancho - 56, y, { width: 56, align: "right" });
        y += 16;
      }
      y += 4;
      doc.moveTo(x, y).lineTo(x + ancho, y).strokeColor("#dddddd").stroke();
      y += 12;
      doc.fontSize(16).fillColor(NEGRO).text("TOTAL", x, y, { width: ancho - 140 });
      doc.fillColor(NARANJA).text(pesosPdf(venta.total), x + ancho - 140, y, { width: 140, align: "right" });
      y += 28;

      const pieY = Math.max(y, doc.page.height - 150);
      if (fiscal?.cae) {
        if (qr) {
          try {
            doc.image(qr, x, pieY, { fit: [92, 92] });
          } catch {
            /* sin qr */
          }
        }
        const fx = qr ? x + 108 : x;
        doc.fontSize(9).fillColor(GRIS).text("Comprobante autorizado por ARCA", fx, pieY);
        doc.fontSize(11).fillColor(NEGRO).text(`CAE ${fiscal.cae}`, fx, pieY + 16);
        doc.fontSize(10).text(`Vencimiento CAE: ${fechaCaeTxt(fiscal.caeVto)}`, fx, pieY + 34);
        if (fiscal.numeroTxt) doc.text(`Comprobante ${fiscal.numeroTxt}`, fx, pieY + 50);
        doc.fontSize(8).fillColor(GRIS).text("Escaneá el QR para verificar en ARCA / AFIP.", fx, pieY + 68, {
          width: ancho - (qr ? 120 : 0),
        });
      } else {
        doc.fontSize(9).fillColor(GRIS).text("Ticket interno. Este comprobante no tiene CAE de ARCA.", x, pieY);
        if (fiscal?.error) doc.text(fiscal.error, x, pieY + 14, { width: ancho });
      }
    },
  );
}

export async function armarTicket(venta: VentaCaja) {
  const { dia, hora } = fechaHoraVenta(venta.creadoEn);
  const [{ local, logo }, arca, receptor] = await Promise.all([
    leerLocalPdf(),
    leerArcaConfig(),
    datosReceptor(venta),
  ]);
  const fiscal = venta.fiscal;
  const qr =
    fiscal?.cae && fiscal.puntoVenta && fiscal.numeroAfip && fiscal.tipoAfip
      ? await pngQrAfip({
          venta,
          fiscal,
          cuit: arca.cuit,
          documentoCliente: receptor.documento,
        })
      : null;
  const clienteAsignado = Boolean(venta.clienteId) && receptor.nombre !== "Cliente genérico";
  const ancho = 226;
  const extra = (logo ? 70 : 0) + (fiscal?.cae ? 150 : 36) + 24;
  const alto = 240 + venta.lineas.length * 32 + extra;

  return armar(
    {
      size: [ancho, alto],
      margin: 10,
      info: { Title: `Ticket ${venta.numero}`, Author: local.nombre || BRAND_NAME },
    },
    (doc) => {
      const x = 12;
      const w = ancho - 24;
      const centro = { width: w, align: "center" as const };
      let y = 10;
      if (logo) {
        try {
          doc.image(logo, x + (w - 56) / 2, y, { fit: [56, 56] });
          y += 60;
        } catch {
          /* sin logo */
        }
      }
      doc.fontSize(13).fillColor(NEGRO).text(local.nombre || BRAND_NAME, x, y, centro);
      y += 16;
      doc.fontSize(8).fillColor(GRIS).text(local.direccion || ADDRESS_FULL, x, y, centro);
      y += 11;
      doc.text(`Tel. ${local.telefono || PHONE_DISPLAY}`, x, y, centro);
      y += 11;
      if (arca.cuit) {
        doc.fillColor(NEGRO).text(`CUIT ${cuitGuiones(arca.cuit)}`, x, y, centro);
        y += 11;
      }
      doc.fontSize(8).fillColor(GRIS).text(condicionIva(arca.condicion), x, y, centro);
      y += 12;
      doc.fillColor(NARANJA).text("--------------------------------", x, y, centro);
      y += 12;
      const letra = letraAfip(fiscal?.tipoAfip);
      doc.fontSize(11).fillColor(NEGRO).text(
        fiscal?.cae ? `${nombreComprobanteAfip(fiscal.tipoAfip)}${letra ? `  (${letra})` : ""}` : `Ticket ${venta.numero}`,
        x,
        y,
        centro,
      );
      y += 16;
      if (fiscal?.numeroTxt) {
        doc.fontSize(9).text(`Nº ${fiscal.numeroTxt}`, x, y, centro);
        y += 12;
      }
      if (venta.anulada) {
        doc.fontSize(10).fillColor("#9b1c1c").text("ANULADA", x, y, centro);
        y += 12;
      }
      doc.fontSize(8).fillColor(NEGRO);
      const filas = [
        `${dia}  ${hora}`,
        `Empleado: ${venta.empleado}`,
        clienteAsignado ? `Cliente: ${receptor.nombre}` : "Cliente: Consumidor final",
        receptor.documento ? `Doc: ${receptor.documento}` : "",
        `IVA receptor: ${etiquetaIvaReceptor(fiscal?.condicionIvaReceptor ?? 5)}`,
        `Pago: ${etiquetaFormaPago(venta.formaPago)}`,
      ].filter(Boolean);
      for (const fila of filas) {
        doc.text(fila, x, y, { width: w });
        y += 11;
      }
      y += 4;
      doc.fillColor(NARANJA).text("--------------------------------", x, y, centro);
      y += 14;
      doc.fillColor(NEGRO);
      for (const linea of venta.lineas) {
        doc.fontSize(8).text(`${linea.cantidad} x ${linea.nombre}`, x, y, { width: w });
        y += 11;
        doc.text(pesosPdf(linea.precio * linea.cantidad), x, y, { width: w, align: "right" });
        y += 13;
      }
      doc.fillColor(NARANJA).text("--------------------------------", x, y, centro);
      y += 14;
      doc.fontSize(12).fillColor(NEGRO).text(`TOTAL  ${pesosPdf(venta.total)}`, x, y, centro);
      y += 20;
      if (fiscal?.cae) {
        if (qr) {
          try {
            doc.image(qr, x + (w - 88) / 2, y, { fit: [88, 88] });
            y += 94;
          } catch {
            /* sin qr */
          }
        }
        doc.fontSize(8).fillColor(NEGRO).text(`CAE ${fiscal.cae}`, x, y, centro);
        y += 11;
        doc.text(`Vto. CAE ${fechaCaeTxt(fiscal.caeVto)}`, x, y, centro);
        y += 12;
      } else {
        doc.fontSize(7).fillColor(GRIS).text("Ticket interno · sin CAE", x, y, centro);
        y += 12;
      }
      doc.fontSize(8).fillColor(GRIS).text("Gracias por su compra", x, y, centro);
    },
  );
}

export async function armarFacturaDeuda(datos: {
  numero: string;
  fecha: string;
  cliente: string;
  descripcion: string;
  total: number;
  pagado: number;
  debe: number;
  interes: number;
  vencimiento: string;
  lineas: { nombre: string; codigo?: string; monto?: number }[];
}) {
  const { local, logo } = await leerLocalPdf();
  return armar(
    {
      size: "A4",
      margin: 48,
      info: { Title: `Factura ${datos.numero}`, Author: local.nombre || BRAND_NAME },
    },
    (doc) => {
      const x = 48;
      const ancho = doc.page.width - 96;
      let y = 48;
      if (logo) {
        try {
          doc.image(logo, x, y, { fit: [72, 72] });
        } catch {
          /* sin logo */
        }
      }
      const tx = logo ? x + 88 : x;
      doc.fontSize(20).fillColor(NEGRO).text(local.nombre || BRAND_NAME, tx, y);
      doc.fontSize(11).fillColor(GRIS).text(local.direccion || ADDRESS_FULL, tx, y + 28);
      doc.text(`Tel. ${local.telefono || PHONE_DISPLAY}`, tx, y + 44);
      y = 130;
      doc.fontSize(18).fillColor(NARANJA).text(`Comprobante de deuda ${datos.numero}`, x, y);
      y = 164;
      const filas = [
        `Fecha: ${datos.fecha}`,
        `Cliente: ${datos.cliente}`,
        `Concepto: ${datos.descripcion}`,
        datos.vencimiento ? `Vencimiento: ${datos.vencimiento}` : "",
      ].filter(Boolean);
      doc.fontSize(11).fillColor(NEGRO);
      for (const fila of filas) {
        doc.text(fila, x, y);
        y += 16;
      }
      y += 8;
      doc.moveTo(x, y).lineTo(x + ancho, y).strokeColor(NARANJA).stroke();
      y += 10;
      if (datos.lineas.length === 0) {
        doc.text(datos.descripcion || "Deuda", x, y, { width: ancho - 80 });
        doc.text(pesosPdf(datos.total), x + ancho - 80, y, { width: 80, align: "right" });
        y += 20;
      } else {
        for (const linea of datos.lineas) {
          doc.text(linea.codigo || "", x, y, { width: 70 });
          doc.text(linea.nombre, x + 76, y, { width: ancho - 170 });
          doc.text(pesosPdf(linea.monto ?? 0), x + ancho - 80, y, { width: 80, align: "right" });
          y += 18;
        }
      }
      y += 6;
      doc.moveTo(x, y).lineTo(x + ancho, y).stroke();
      y += 14;
      const totales = [
        ["Importe", datos.total],
        ["Pagado", datos.pagado],
        ["Queda", datos.debe],
        ["Mora", datos.interes],
        ["A cobrar", datos.debe + datos.interes],
      ] as const;
      for (const [etiqueta, valor] of totales) {
        doc.fontSize(etiqueta === "A cobrar" ? 14 : 11).text(etiqueta, x, y, { width: ancho - 120 });
        doc.text(pesosPdf(valor), x + ancho - 120, y, { width: 120, align: "right" });
        y += etiqueta === "A cobrar" ? 22 : 16;
      }
    },
  );
}
