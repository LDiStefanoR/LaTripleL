import { CBTE, emitirCae, tipoFactura, tipoNotaCredito, ArcaError } from "@/lib/arca";
import { arcaListo, leerArcaConfig } from "@/lib/arca-config";
import { hoyArgentina, leerVentasCaja, type FiscalCaja, type VentaCaja } from "@/lib/caja";
import { escribirJsonData } from "@/lib/data-fs";

function mesActual(iso: string) {
  return hoyArgentina(new Date(iso)).slice(0, 7);
}

export function facturadoMes(ventas: VentaCaja[], mes = hoyArgentina().slice(0, 7)) {
  return ventas.reduce((suma, v) => {
    if (!v.fiscal?.cae) return suma;
    if (mesActual(v.creadoEn) !== mes) return suma;
    const devuelto = (v.devoluciones ?? []).reduce((s, d) => s + (d.fiscal?.cae ? d.total : 0), 0);
    return suma + v.total - devuelto;
  }, 0);
}

export async function resumenArcaOperativo() {
  const [cfg, ventas] = await Promise.all([leerArcaConfig(), leerVentasCaja()]);
  const mes = hoyArgentina().slice(0, 7);
  const facturado = facturadoMes(ventas, mes);
  const conCae = ventas.filter((v) => v.fiscal?.cae).length;
  const sinCae = ventas.filter((v) => !v.anulada && !v.fiscal?.cae).length;
  const notas = ventas.reduce((n, v) => n + (v.devoluciones ?? []).filter((d) => d.fiscal?.cae).length, 0);
  const topeAlcanzado = cfg.topeMensual > 0 && facturado >= cfg.topeMensual;
  return {
    cfg: {
      emisionActiva: cfg.emisionActiva,
      ambiente: cfg.ambiente,
      cuit: cfg.cuit,
      puntoVenta: cfg.puntoVenta,
      condicion: cfg.condicion,
      ivaAlicuota: cfg.ivaAlicuota,
      preciosConIva: cfg.preciosConIva,
      certOk: cfg.cert.includes("BEGIN CERTIFICATE"),
      keyOk: cfg.key.includes("PRIVATE KEY"),
      topeMensual: cfg.topeMensual,
      listo: arcaListo(cfg),
    },
    mes,
    facturado,
    conCae,
    sinCae,
    notas,
    topeAlcanzado,
  };
}

function omitido(motivo: FiscalCaja["estado"], error?: string): FiscalCaja {
  return { estado: motivo, error };
}

async function guardar(ventas: VentaCaja[]) {
  await escribirJsonData("ventas-caja.json", ventas);
}

export async function facturarVentaCaja(ventaId: string, documento = "") {
  const ventas = await leerVentasCaja();
  const venta = ventas.find((v) => v.id === ventaId);
  if (!venta) return;
  if (venta.fiscal?.cae) return;
  const cfg = await leerArcaConfig();
  if (!cfg.emisionActiva) {
    venta.fiscal = omitido("omitido", "Emisión ARCA desactivada en mantenimiento.");
    await guardar(ventas);
    return;
  }
  if (!arcaListo(cfg)) {
    venta.fiscal = omitido("error", "Falta completar certificado, clave o CUIT.");
    await guardar(ventas);
    return;
  }
  const mes = hoyArgentina().slice(0, 7);
  if (cfg.topeMensual > 0 && facturadoMes(ventas, mes) + venta.total > cfg.topeMensual) {
    venta.fiscal = omitido("tope", "Se alcanzó el tope mensual de CAE. El ticket quedó registrado en caja.");
    await guardar(ventas);
    return;
  }
  try {
    const tipo = tipoFactura(cfg);
    const cbte = CBTE[tipo];
    const cae = await emitirCae({ cbte, total: venta.total, doc: documento });
    venta.fiscal = {
      estado: "cae",
      tipoAfip: cae.tipoAfip,
      puntoVenta: cae.puntoVenta,
      numeroAfip: cae.numero,
      numeroTxt: cae.numeroTxt,
      cae: cae.cae,
      caeVto: cae.caeVto,
      condicionIvaReceptor: cae.condicionIvaReceptor,
    };
  } catch (e) {
    venta.fiscal = omitido("error", e instanceof ArcaError ? e.message : "No se pudo pedir el CAE.");
  }
  await guardar(ventas);
}

export async function notaCreditoDevolucion(ventaId: string, devolucionId: string, documento = "") {
  const ventas = await leerVentasCaja();
  const venta = ventas.find((v) => v.id === ventaId);
  const devolucion = venta?.devoluciones?.find((d) => d.id === devolucionId);
  if (!venta || !devolucion) return;
  if (devolucion.fiscal?.cae) return;
  if (!venta.fiscal?.cae || !venta.fiscal.tipoAfip || !venta.fiscal.numeroAfip) {
    devolucion.fiscal = omitido("omitido", "La venta original no tiene CAE.");
    await guardar(ventas);
    return;
  }
  const cfg = await leerArcaConfig();
  if (!cfg.emisionActiva || !arcaListo(cfg)) {
    devolucion.fiscal = omitido("omitido", "ARCA no está activo para emitir la nota de crédito.");
    await guardar(ventas);
    return;
  }
  try {
    const cbte = tipoNotaCredito(venta.fiscal.tipoAfip);
    const cae = await emitirCae({
      cbte,
      total: devolucion.total,
      doc: documento,
      asociados: [
        {
          tipo: venta.fiscal.tipoAfip,
          pto: venta.fiscal.puntoVenta ?? cfg.puntoVenta,
          nro: venta.fiscal.numeroAfip,
        },
      ],
    });
    devolucion.fiscal = {
      estado: "cae",
      tipoAfip: cae.tipoAfip,
      puntoVenta: cae.puntoVenta,
      numeroAfip: cae.numero,
      numeroTxt: cae.numeroTxt,
      cae: cae.cae,
      caeVto: cae.caeVto,
      condicionIvaReceptor: cae.condicionIvaReceptor,
    };
  } catch (e) {
    devolucion.fiscal = omitido("error", e instanceof ArcaError ? e.message : "No se pudo emitir la nota de crédito.");
  }
  await guardar(ventas);
}
