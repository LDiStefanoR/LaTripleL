import { diaArgentina } from "@/lib/venta-texto";
import type { VentaCaja } from "@/lib/caja";
import type { ProductoListado } from "@/lib/listados";

export type GranularidadEstadistica = "dia" | "mes";

export type PuntoEstadistica = {
  clave: string;
  etiqueta: string;
  ventas: number;
  stockCosto: number;
  stockVenta: number;
};

export type SerieEstadistica = {
  puntos: PuntoEstadistica[];
  maxStockCosto: PuntoEstadistica | null;
  maxStockVenta: PuntoEstadistica | null;
  minStockCosto: PuntoEstadistica | null;
  totalVentas: number;
  stockHoyCosto: number;
  stockHoyVenta: number;
};

/** Movimiento de unidades: positivo = entró mercadería ese día. */
export type MovimientoStock = {
  creadoEn: string;
  productoId: string;
  cantidad: number;
};

function esPrestamo(codigo: string, nombre: string) {
  const c = codigo.trim().toLowerCase();
  if (c === "1g" || c === "1g2") return true;
  const n = nombre.trim().toLowerCase();
  return n === "gramo" || n === "g m-d";
}

export function clavePeriodo(isoODia: string, grano: GranularidadEstadistica) {
  const dia = isoODia.length <= 10 ? isoODia : diaArgentina(new Date(isoODia));
  return grano === "mes" ? dia.slice(0, 7) : dia;
}

export function etiquetaPeriodo(clave: string) {
  if (/^\d{4}-\d{2}$/.test(clave)) {
    const [anio, mes] = clave.split("-");
    const meses = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
    return `${meses[Number(mes) - 1] ?? mes} ${anio}`;
  }
  const m = clave.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return clave;
  return `${m[3]}/${m[2]}`;
}

function sumarDia(dia: string, dias: number) {
  const d = new Date(`${dia}T12:00:00-03:00`);
  d.setDate(d.getDate() + dias);
  return diaArgentina(d);
}

function periodoAnterior(clave: string, grano: GranularidadEstadistica) {
  if (grano === "mes") {
    const [anio, mes] = clave.split("-").map(Number);
    return mes === 1 ? `${anio - 1}-12` : `${anio}-${String(mes - 1).padStart(2, "0")}`;
  }
  return sumarDia(clave, -1);
}

export function enumerarPeriodos(desde: string, hasta: string, grano: GranularidadEstadistica) {
  if (!desde || !hasta || desde > hasta) return [];
  const out: string[] = [];
  if (grano === "mes") {
    let cursor = desde.slice(0, 7);
    const fin = hasta.slice(0, 7);
    while (cursor <= fin) {
      out.push(cursor);
      const [anio, mes] = cursor.split("-").map(Number);
      cursor = mes === 12 ? `${anio + 1}-01` : `${anio}-${String(mes + 1).padStart(2, "0")}`;
      if (out.length > 60) break;
    }
    return out;
  }
  let cursor = desde;
  while (cursor <= hasta) {
    out.push(cursor);
    cursor = sumarDia(cursor, 1);
    if (out.length > 400) break;
  }
  return out;
}

function valorar(stock: Map<string, number>, productos: ProductoListado[]) {
  let costo = 0;
  let venta = 0;
  for (const p of productos) {
    if (esPrestamo(p.codigo, p.nombre)) continue;
    const unidades = stock.get(p.id) ?? 0;
    if (unidades <= 0) continue;
    if (p.costo != null) costo += p.costo * unidades;
    venta += p.precio * unidades;
  }
  return { costo: Math.round(costo), venta: Math.round(venta) };
}

export function armarEstadisticas(datos: {
  productos: ProductoListado[];
  ventas: VentaCaja[];
  entradas?: MovimientoStock[];
  desde: string;
  hasta: string;
  grano: GranularidadEstadistica;
}): SerieEstadistica {
  const ventasOk = datos.ventas.filter((v) => !v.anulada);
  const diasVentas = ventasOk.map((v) => diaArgentina(new Date(v.creadoEn))).sort();
  const desde = datos.desde || diasVentas[0] || diaArgentina();
  const hasta = datos.hasta || diasVentas.at(-1) || diaArgentina();
  const periodos = enumerarPeriodos(desde, hasta, datos.grano);
  const ventasPorClave = new Map<string, number>();
  for (const venta of ventasOk) {
    const clave = clavePeriodo(venta.creadoEn, datos.grano);
    ventasPorClave.set(clave, (ventasPorClave.get(clave) ?? 0) + venta.total);
  }

  const stock = new Map<string, number>();
  for (const p of datos.productos) {
    if (esPrestamo(p.codigo, p.nombre)) continue;
    stock.set(p.id, typeof p.stock === "number" ? p.stock : 0);
  }
  const hoyValor = valorar(stock, datos.productos);

  const porClave = new Map<string, Map<string, number>>();
  const acumular = (clave: string, productoId: string, deltaAtras: number) => {
    if (!productoId || !deltaAtras) return;
    let fila = porClave.get(clave);
    if (!fila) {
      fila = new Map();
      porClave.set(clave, fila);
    }
    fila.set(productoId, (fila.get(productoId) ?? 0) + deltaAtras);
  };

  for (const venta of ventasOk) {
    const clave = clavePeriodo(venta.creadoEn, datos.grano);
    for (const linea of venta.lineas) {
      if (!linea.productoId || linea.descontoStock !== true) continue;
      if (esPrestamo(linea.codigo, linea.nombre)) continue;
      acumular(clave, linea.productoId, linea.cantidad);
    }
    for (const dev of venta.devoluciones ?? []) {
      if (!dev.reponerStock) continue;
      const claveDev = clavePeriodo(dev.creadoEn, datos.grano);
      for (const linea of dev.lineas) {
        if (!linea.productoId) continue;
        acumular(claveDev, linea.productoId, -linea.cantidad);
      }
    }
  }
  for (const entrada of datos.entradas ?? []) {
    acumular(clavePeriodo(entrada.creadoEn, datos.grano), entrada.productoId, -entrada.cantidad);
  }

  const aplicar = (clave: string) => {
    const fila = porClave.get(clave);
    if (!fila) return;
    for (const [productoId, delta] of fila) {
      stock.set(productoId, (stock.get(productoId) ?? 0) + delta);
    }
  };

  const hoyClave = clavePeriodo(diaArgentina(), datos.grano);
  const finClave = clavePeriodo(hasta, datos.grano);
  if (hoyClave > finClave) {
    let cursor = hoyClave;
    while (cursor > finClave) {
      aplicar(cursor);
      cursor = periodoAnterior(cursor, datos.grano);
    }
  }

  const valorPorClave = new Map<string, { costo: number; venta: number }>();
  for (let i = periodos.length - 1; i >= 0; i--) {
    const clave = periodos[i];
    valorPorClave.set(clave, valorar(stock, datos.productos));
    aplicar(clave);
  }

  const puntos = periodos.map((clave) => {
    const valor = valorPorClave.get(clave) ?? { costo: 0, venta: 0 };
    return {
      clave,
      etiqueta: etiquetaPeriodo(clave),
      ventas: ventasPorClave.get(clave) ?? 0,
      stockCosto: valor.costo,
      stockVenta: valor.venta,
    };
  });

  let maxStockCosto: PuntoEstadistica | null = null;
  let maxStockVenta: PuntoEstadistica | null = null;
  let minStockCosto: PuntoEstadistica | null = null;
  for (const punto of puntos) {
    if (!maxStockCosto || punto.stockCosto > maxStockCosto.stockCosto) maxStockCosto = punto;
    if (!maxStockVenta || punto.stockVenta > maxStockVenta.stockVenta) maxStockVenta = punto;
    if (!minStockCosto || punto.stockCosto < minStockCosto.stockCosto) minStockCosto = punto;
  }

  return {
    puntos,
    maxStockCosto,
    maxStockVenta,
    minStockCosto,
    totalVentas: puntos.reduce((suma, p) => suma + p.ventas, 0),
    stockHoyCosto: hoyValor.costo,
    stockHoyVenta: hoyValor.venta,
  };
}
