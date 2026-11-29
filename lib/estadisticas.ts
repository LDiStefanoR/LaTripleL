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
  totalVentas: number;
};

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
    const nombre = new Date(Number(anio), Number(mes) - 1, 1).toLocaleDateString("es-AR", {
      month: "short",
      year: "numeric",
    });
    return nombre.replace(".", "");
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

export function enumerarPeriodos(desde: string, hasta: string, grano: GranularidadEstadistica) {
  if (!desde || !hasta || desde > hasta) return [];
  const out: string[] = [];
  if (grano === "mes") {
    let cursor = desde.slice(0, 7);
    const fin = hasta.slice(0, 7);
    while (cursor <= fin) {
      out.push(cursor);
      const [anio, mes] = cursor.split("-").map(Number);
      const siguiente = mes === 12 ? `${anio + 1}-01` : `${anio}-${String(mes + 1).padStart(2, "0")}`;
      cursor = siguiente;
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

  type Evento = { clave: string; productoId: string; deltaAtras: number };
  const eventos: Evento[] = [];
  for (const venta of ventasOk) {
    const clave = clavePeriodo(venta.creadoEn, datos.grano);
    for (const linea of venta.lineas) {
      if (!linea.productoId) continue;
      eventos.push({ clave, productoId: linea.productoId, deltaAtras: linea.cantidad });
    }
    for (const dev of venta.devoluciones ?? []) {
      const claveDev = clavePeriodo(dev.creadoEn, datos.grano);
      for (const linea of dev.lineas) {
        if (!linea.productoId) continue;
        eventos.push({ clave: claveDev, productoId: linea.productoId, deltaAtras: -linea.cantidad });
      }
    }
  }
  for (const entrada of datos.entradas ?? []) {
    eventos.push({
      clave: clavePeriodo(entrada.creadoEn, datos.grano),
      productoId: entrada.productoId,
      deltaAtras: -entrada.cantidad,
    });
  }

  const aplicar = (clave: string) => {
    for (const ev of eventos) {
      if (ev.clave !== clave) continue;
      stock.set(ev.productoId, (stock.get(ev.productoId) ?? 0) + ev.deltaAtras);
    }
  };

  const hoyClave = clavePeriodo(diaArgentina(), datos.grano);
  const finClave = clavePeriodo(hasta, datos.grano);
  if (hoyClave > finClave) {
    let cursor = hoyClave;
    while (cursor > finClave) {
      aplicar(cursor);
      if (datos.grano === "mes") {
        const [anio, mes] = cursor.split("-").map(Number);
        cursor = mes === 1 ? `${anio - 1}-12` : `${anio}-${String(mes - 1).padStart(2, "0")}`;
      } else {
        cursor = sumarDia(cursor, -1);
      }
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
  for (const punto of puntos) {
    if (!maxStockCosto || punto.stockCosto > maxStockCosto.stockCosto) maxStockCosto = punto;
    if (!maxStockVenta || punto.stockVenta > maxStockVenta.stockVenta) maxStockVenta = punto;
  }

  return {
    puntos,
    maxStockCosto,
    maxStockVenta,
    totalVentas: puntos.reduce((suma, p) => suma + p.ventas, 0),
  };
}
