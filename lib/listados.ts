import { COSTOS_OPERADOR_VACIO, precioConRecargo, recargoDe, type CostosOperador } from "@/lib/costos-operador-modelo";
import { formatoPesos, nombreVitrina } from "@/lib/format";
import { diaArgentina, etiquetaFormaPago, fechaHoraVenta } from "@/lib/venta-texto";

export type TipoListado =
  | "stock-actual"
  | "stock-minimo"
  | "sin-stock"
  | "mas-vendidos"
  | "menos-vendidos"
  | "mejores-clientes"
  | "mas-deudas"
  | "morosidad"
  | "ventas"
  | "ventas-empleado"
  | "caja-dia"
  | "cobros-deuda"
  | "deudas-nuevas"
  | "costo-ventas"
  | "ganancia"
  | "valor-stock"
  | "compras-proveedor"
  | "salidas-caja"
  | "pedidos-operador"
  | "ventas-franquicia"
  | "reventa-productos"
  | "margenes-operador"
  | "comprobantes-arca"
  | "tickets-sin-cae"
  | "notas-credito";

export type ProductoListado = {
  id: string;
  codigo: string;
  nombre: string;
  seccion: string;
  precio: number;
  stock: number | null;
  stockMinimo: number | null;
  costo: number | null;
};

export type VentaListado = {
  id: string;
  numero: number;
  creadoEn: string;
  empleado: string;
  cliente: string;
  formaPago: string;
  total: number;
  anulada?: boolean;
  conservarEnListados?: boolean;
  lineas: { productoId: string; cantidad: number; precio: number }[];
  fiscal?: { estado: string; cae?: string; numeroTxt?: string; error?: string };
  devoluciones?: {
    id: string;
    creadoEn: string;
    total: number;
    empleado: string;
    fiscal?: { estado?: string; cae?: string; numeroTxt?: string };
  }[];
};

export type DeudaListado = {
  nombre: string;
  telefono: string;
  debe: number;
  interes: number;
  semanas: number;
};

export type ComprobanteListado = {
  numero: string;
  fecha: string;
  proveedorNombre: string;
  origen: string;
  articulos: number;
  total: number;
};

export type RetiroListado = {
  creadoEn: string;
  empleado: string;
  concepto: string;
  rubro?: string;
  monto: number;
};

export type PedidoFranquiciaListado = {
  creadoEn: string;
  numero: number;
  franquicia: string;
  estado: string;
  articulos: number;
  total: number;
  despachado?: boolean;
  lineas?: { productoId: string; codigo: string; nombre: string; cantidad: number; precio: number; costo?: number }[];
};

export type PagoListado = {
  creadoEn: string;
  cliente: string;
  factura: string;
  medio: string;
  monto: number;
  nota: string;
};

export type FiltroListado = {
  desde?: string;
  hasta?: string;
  q?: string;
};

export type TablaListado = {
  titulo: string;
  columnas: string[];
  filas: string[][];
};

const TITULOS: Record<TipoListado, string> = {
  "stock-actual": "Stock actual",
  "stock-minimo": "Stock mínimo",
  "sin-stock": "Sin stock",
  "mas-vendidos": "Productos más vendidos",
  "menos-vendidos": "Productos menos vendidos",
  "mejores-clientes": "Mejores clientes",
  "mas-deudas": "Clientes con más deudas",
  morosidad: "Clientes con alta morosidad",
  ventas: "Ventas",
  "ventas-empleado": "Ventas por empleado",
  "caja-dia": "Caja del día",
  "cobros-deuda": "Cobros de deudas",
  "deudas-nuevas": "Deudas nuevas",
  "costo-ventas": "Costo de productos vendidos",
  ganancia: "Ganancia de mercadería",
  "valor-stock": "Costo de mercadería en stock",
  "compras-proveedor": "Comprobantes de recepción",
  "salidas-caja": "Extracciones / gastos de caja",
  "pedidos-operador": "Pedidos al operador central",
  "ventas-franquicia": "Reventa al local por pedido",
  "reventa-productos": "Ganancia de reventa por producto",
  "margenes-operador": "Costos y márgenes del operador",
  "comprobantes-arca": "Comprobantes con CAE",
  "tickets-sin-cae": "Tickets sin CAE",
  "notas-credito": "Notas de crédito / devoluciones",
};

export const LISTADOS_CENTRALES: TipoListado[] = [
  "compras-proveedor",
  "ventas-franquicia",
  "reventa-productos",
  "margenes-operador",
];

function pct(ganancia: number, costo: number) {
  return costo > 0 ? `${Math.round((ganancia / costo) * 1000) / 10}%` : "—";
}

export function tituloListado(tipo: TipoListado) {
  return TITULOS[tipo];
}

export function esTipoListado(valor: string): valor is TipoListado {
  return valor in TITULOS;
}

function texto(valor: string) {
  return valor.trim().toLowerCase();
}

function enRango(iso: string, filtro: FiltroListado) {
  const dia = diaArgentina(new Date(iso));
  if (filtro.desde && dia < filtro.desde) return false;
  if (filtro.hasta && dia > filtro.hasta) return false;
  return true;
}

function montosPorFormaPago(forma: string, total: number): Record<string, number> {
  const mix = forma.match(/Efectivo\s+(.+?)\s+\+\s+Transferencia\s+(.+)/i);
  if (mix) {
    const efectivo = Number(mix[1].replace(/\D/g, "")) || 0;
    const transferencia = Number(mix[2].replace(/\D/g, "")) || 0;
    return { Efectivo: efectivo, Transferencia: transferencia };
  }
  return { [etiquetaFormaPago(forma)]: total };
}

const PRESTAMO_EFECTIVO = new Set(["1g", "1g2"]);

function esPrestamoEfectivo(producto: { codigo?: string; nombre?: string }) {
  const codigo = (producto.codigo ?? "").trim().toLowerCase();
  if (PRESTAMO_EFECTIVO.has(codigo)) return true;
  const nombre = (producto.nombre ?? "").trim().toLowerCase();
  return nombre === "gramo" || nombre === "g m-d";
}

function esVentaDeuda(forma: string) {
  return forma.trim().toLowerCase() === "deuda";
}

function coincide(q: string, partes: string[]) {
  const busqueda = texto(q);
  if (!busqueda) return true;
  return partes.some((parte) => texto(parte).includes(busqueda));
}

function unidadesVendidas(ventas: VentaListado[], filtro: FiltroListado) {
  const mapa = new Map<string, { unidades: number; importe: number }>();
  for (const venta of ventas) {
    if ((venta.anulada && !venta.conservarEnListados) || !enRango(venta.creadoEn, filtro)) continue;
    for (const linea of venta.lineas) {
      const actual = mapa.get(linea.productoId) ?? { unidades: 0, importe: 0 };
      actual.unidades += linea.cantidad;
      actual.importe += linea.precio * linea.cantidad;
      mapa.set(linea.productoId, actual);
    }
  }
  return mapa;
}

/** Stock numérico seguro (incluye negativos; descarta NaN/Infinity). */
function stockSeguro(valor: number | null | undefined): number | null {
  if (valor == null) return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

function montoSeguro(valor: number | null | undefined): number {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

function filaProducto(
  producto: ProductoListado,
  etiqueta: Record<string, string>,
  extra: string[] = [],
) {
  const stock = stockSeguro(producto.stock);
  const minimo = stockSeguro(producto.stockMinimo);
  return [
    producto.codigo,
    nombreVitrina(producto.nombre),
    etiqueta[producto.seccion] ?? producto.seccion,
    stock == null ? "Sin control" : String(stock),
    minimo == null ? "—" : String(minimo),
    producto.costo == null || !Number.isFinite(Number(producto.costo)) ? "—" : formatoPesos(montoSeguro(producto.costo)),
    formatoPesos(montoSeguro(producto.precio)),
    ...extra,
  ];
}

const COLUMNAS_PRODUCTO = ["Código", "Producto", "Sección", "Stock", "Mínimo", "Costo", "Precio"];

export function armarListado(
  tipo: TipoListado,
  datos: {
    productos: ProductoListado[];
    ventas: VentaListado[];
    deudas: DeudaListado[];
    etiqueta: Record<string, string>;
    comprobantes?: ComprobanteListado[];
    retiros?: RetiroListado[];
    pagos?: PagoListado[];
    pedidosFranquicia?: PedidoFranquiciaListado[];
    costosOperador?: CostosOperador;
  },
  filtro: FiltroListado = {},
): TablaListado {
  const q = filtro.q ?? "";
  if (tipo === "valor-stock") {
    // Se listan stocks reales (también negativos: billetes -59, pilas -4).
    // La valuación de cada fila y del total solo usa stock > 0; los negativos no restan capital.
    const lista = datos.productos.filter((p) => {
      if (esPrestamoEfectivo(p)) return false;
      const stock = stockSeguro(p.stock);
      if (stock == null || stock === 0) return false;
      return coincide(q, [p.codigo, p.nombre]);
    });
    const filas = lista.map((p) => {
      const stock = stockSeguro(p.stock) ?? 0;
      const costoUnit = p.costo == null || !Number.isFinite(Number(p.costo)) ? null : montoSeguro(p.costo);
      const precio = montoSeguro(p.precio);
      const valua = stock > 0;
      const costoEnStock = valua && costoUnit != null ? costoUnit * stock : null;
      const ventaEnStock = valua ? precio * stock : null;
      return [
        p.codigo,
        nombreVitrina(p.nombre),
        String(stock),
        costoUnit == null ? "Sin costo" : formatoPesos(costoUnit),
        costoEnStock == null ? (stock < 0 ? "Sin valuación" : "—") : formatoPesos(costoEnStock),
        formatoPesos(precio),
        ventaEnStock == null ? (stock < 0 ? "Sin valuación" : "—") : formatoPesos(ventaEnStock),
      ];
    });
    const costoTotal = lista.reduce((suma, p) => {
      const stock = stockSeguro(p.stock) ?? 0;
      if (stock <= 0) return suma;
      if (p.costo == null || !Number.isFinite(Number(p.costo))) return suma;
      return suma + montoSeguro(p.costo) * stock;
    }, 0);
    const ventaTotal = lista.reduce((suma, p) => {
      const stock = stockSeguro(p.stock) ?? 0;
      if (stock <= 0) return suma;
      return suma + montoSeguro(p.precio) * stock;
    }, 0);
    if (filas.length > 0) {
      filas.push(["", "Total valuado (solo stock > 0)", "", "", formatoPesos(costoTotal), "", formatoPesos(ventaTotal)]);
    }
    return {
      titulo: TITULOS[tipo],
      columnas: ["Código", "Producto", "Stock", "Costo", "Costo en stock", "Precio", "Venta en stock"],
      filas,
    };
  }
  if (tipo === "compras-proveedor") {
    const lista = (datos.comprobantes ?? [])
      .filter((c) => {
        if (filtro.desde && c.fecha < filtro.desde) return false;
        if (filtro.hasta && c.fecha > filtro.hasta) return false;
        return coincide(q, [c.numero, c.proveedorNombre, c.origen]);
      })
      .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.numero.localeCompare(a.numero));
    const filas = lista.map((c) => [
      c.fecha.split("-").reverse().join("/"),
      c.numero,
      c.proveedorNombre,
      c.origen === "pedido" ? "Pedido" : "Sin pedido",
      String(c.articulos),
      formatoPesos(c.total),
    ]);
    if (filas.length > 0) {
      filas.push(["", "", "Total", "", "", formatoPesos(lista.reduce((suma, c) => suma + c.total, 0))]);
    }
    return {
      titulo: TITULOS[tipo],
      columnas: ["Fecha", "Factura", "Proveedor", "Origen", "Artículos", "Costo"],
      filas,
    };
  }
  if (tipo === "salidas-caja") {
    const lista = (datos.retiros ?? [])
      .filter((r) => enRango(r.creadoEn, filtro) && coincide(q, [r.concepto, r.empleado, r.rubro ?? ""]))
      .sort((a, b) => b.creadoEn.localeCompare(a.creadoEn));
    const filas = lista.map((r) => {
      const cuando = fechaHoraVenta(r.creadoEn);
      return [cuando.dia, cuando.hora, r.empleado, r.rubro || "Varios", r.concepto, formatoPesos(r.monto)];
    });
    if (filas.length > 0) {
      filas.push(["", "", "", "Total", "", formatoPesos(lista.reduce((suma, r) => suma + r.monto, 0))]);
    }
    return {
      titulo: TITULOS[tipo],
      columnas: ["Día", "Hora", "Empleado", "Rubro", "Detalle", "Importe"],
      filas,
    };
  }

  if (tipo === "ventas-franquicia" || tipo === "reventa-productos" || tipo === "margenes-operador") {
    const costos = datos.costosOperador ?? COSTOS_OPERADOR_VACIO;
    if (tipo === "margenes-operador") {
      const filas = datos.productos
        .filter((p) => !esPrestamoEfectivo(p) && coincide(q, [p.codigo, p.nombre, datos.etiqueta[p.seccion] ?? p.seccion]))
        .map((p) => {
          const costo = costos.productos[p.id]?.costo;
          const recargo = recargoDe(costos, p.id);
          const reventa = costo ? precioConRecargo(costo, recargo) : null;
          return [
            p.codigo,
            nombreVitrina(p.nombre),
            costo ? formatoPesos(costo) : "Sin costo",
            `${recargo}%`,
            reventa == null ? "—" : formatoPesos(reventa),
            reventa == null || !costo ? "—" : formatoPesos(reventa - costo),
          ];
        });
      return {
        titulo: TITULOS[tipo],
        columnas: ["Código", "Producto", "Mi costo", "Recargo", "Precio al local", "Ganancia c/u"],
        filas,
      };
    }
    const pedidos = (datos.pedidosFranquicia ?? [])
      .filter((p) => p.despachado && enRango(p.creadoEn, filtro))
      .sort((a, b) => b.creadoEn.localeCompare(a.creadoEn));
    const columnasFinales = ["Mi costo", "Venta al local", "Ganancia", "Margen"];
    if (tipo === "ventas-franquicia") {
      const lista = pedidos.filter((p) => coincide(q, [String(p.numero), p.franquicia, p.estado]));
      let unidadesT = 0;
      let costoT = 0;
      let ventaT = 0;
      const filas = lista.map((p) => {
        const costo = (p.lineas ?? []).reduce((s, l) => s + (l.costo ?? 0) * l.cantidad, 0);
        unidadesT += p.articulos;
        costoT += costo;
        ventaT += p.total;
        return [
          String(p.numero),
          fechaHoraVenta(p.creadoEn).dia,
          p.franquicia,
          p.estado,
          String(p.articulos),
          formatoPesos(costo),
          formatoPesos(p.total),
          formatoPesos(p.total - costo),
          pct(p.total - costo, costo),
        ];
      });
      if (filas.length > 0) {
        filas.push(["", "Total", "", "", String(unidadesT), formatoPesos(costoT), formatoPesos(ventaT), formatoPesos(ventaT - costoT), pct(ventaT - costoT, costoT)]);
      }
      return { titulo: TITULOS[tipo], columnas: ["Pedido", "Día", "Local", "Estado", "Unidades", ...columnasFinales], filas };
    }
    const mapa = new Map<string, { codigo: string; nombre: string; unidades: number; costo: number; venta: number }>();
    for (const p of pedidos) {
      for (const l of p.lineas ?? []) {
        if (l.cantidad < 1 || !coincide(q, [l.codigo, l.nombre])) continue;
        const fila = mapa.get(l.productoId) ?? { codigo: l.codigo, nombre: l.nombre, unidades: 0, costo: 0, venta: 0 };
        fila.unidades += l.cantidad;
        fila.costo += (l.costo ?? 0) * l.cantidad;
        fila.venta += l.precio * l.cantidad;
        mapa.set(l.productoId, fila);
      }
    }
    const lista = [...mapa.values()].sort((a, b) => b.venta - b.costo - (a.venta - a.costo));
    const filas = lista.map((f) => [
      f.codigo,
      nombreVitrina(f.nombre),
      String(f.unidades),
      formatoPesos(f.costo),
      formatoPesos(f.venta),
      formatoPesos(f.venta - f.costo),
      pct(f.venta - f.costo, f.costo),
    ]);
    if (filas.length > 0) {
      const costo = lista.reduce((s, f) => s + f.costo, 0);
      const venta = lista.reduce((s, f) => s + f.venta, 0);
      filas.push(["", "Total", String(lista.reduce((s, f) => s + f.unidades, 0)), formatoPesos(costo), formatoPesos(venta), formatoPesos(venta - costo), pct(venta - costo, costo)]);
    }
    return { titulo: TITULOS[tipo], columnas: ["Código", "Producto", "Unidades", ...columnasFinales], filas };
  }

  if (tipo === "pedidos-operador") {
    const lista = (datos.pedidosFranquicia ?? [])
      .filter((p) => enRango(p.creadoEn, filtro) && coincide(q, [String(p.numero), p.franquicia, p.estado]))
      .sort((a, b) => b.creadoEn.localeCompare(a.creadoEn));
    const filas = lista.map((p) => {
      const cuando = fechaHoraVenta(p.creadoEn);
      return [
        String(p.numero),
        cuando.dia,
        p.franquicia,
        p.estado,
        String(p.articulos),
        formatoPesos(p.total),
      ];
    });
    if (filas.length > 0) {
      filas.push(["", "", "", "Total", "", formatoPesos(lista.reduce((suma, p) => suma + p.total, 0))]);
    }
    return {
      titulo: TITULOS[tipo],
      columnas: ["Pedido", "Día", "Destino", "Estado", "Artículos", "Importe"],
      filas,
    };
  }

  if (tipo === "cobros-deuda") {
    const lista = (datos.pagos ?? [])
      .filter((p) => enRango(p.creadoEn, filtro) && coincide(q, [p.cliente, p.factura, p.medio, p.nota]))
      .sort((a, b) => b.creadoEn.localeCompare(a.creadoEn));
    const filas = lista.map((p) => {
      const cuando = fechaHoraVenta(p.creadoEn);
      return [cuando.dia, p.factura || "—", p.cliente, p.medio, formatoPesos(p.monto)];
    });
    if (filas.length > 0) {
      filas.push(["", "", "Total", "", formatoPesos(lista.reduce((suma, p) => suma + p.monto, 0))]);
    }
    return {
      titulo: TITULOS[tipo],
      columnas: ["Día", "Factura", "Cliente", "Medio", "Importe"],
      filas,
    };
  }

  if (tipo === "deudas-nuevas") {
    const lista = datos.ventas
      .filter((v) => !(v.anulada && !v.conservarEnListados) && esVentaDeuda(v.formaPago) && enRango(v.creadoEn, filtro))
      .filter((v) => coincide(q, [v.cliente, v.empleado, String(v.numero)]))
      .sort((a, b) => b.numero - a.numero);
    const filas = lista.map((v) => {
      const cuando = fechaHoraVenta(v.creadoEn);
      return [String(v.numero), cuando.dia, v.empleado, v.cliente, formatoPesos(v.total)];
    });
    if (filas.length > 0) {
      filas.push(["", "", "", "Total", formatoPesos(lista.reduce((suma, v) => suma + v.total, 0))]);
    }
    return {
      titulo: TITULOS[tipo],
      columnas: ["Factura", "Día", "Empleado", "Cliente", "Importe"],
      filas,
    };
  }

  if (tipo === "caja-dia") {
    const ventasDia = datos.ventas.filter((v) => !(v.anulada && !v.conservarEnListados) && enRango(v.creadoEn, filtro));
    const cobradas = ventasDia.filter((v) => !esVentaDeuda(v.formaPago));
    const deudas = ventasDia.filter((v) => esVentaDeuda(v.formaPago));
    const cobros = (datos.pagos ?? []).filter((p) => enRango(p.creadoEn, filtro));
    const gastos = (datos.retiros ?? []).filter((r) => enRango(r.creadoEn, filtro));
    const costoPorId = new Map(datos.productos.map((p) => [p.id, p.costo]));
    let costo = 0;
    for (const v of ventasDia) {
      for (const l of v.lineas) {
        const unitario = costoPorId.get(l.productoId);
        if (typeof unitario === "number") costo += unitario * l.cantidad;
      }
    }
    const ventaTotal = cobradas.reduce((s, v) => s + v.total, 0) + deudas.reduce((s, v) => s + v.total, 0);
    const cobradoVentas = cobradas.reduce((s, v) => s + v.total, 0);
    const deudaNueva = deudas.reduce((s, v) => s + v.total, 0);
    const cobradoDeuda = cobros.reduce((s, p) => s + p.monto, 0);
    const gastado = gastos.reduce((s, r) => s + r.monto, 0);
    const filas = [
      ["Ventas cobradas", String(cobradas.length), formatoPesos(cobradoVentas)],
      ["Deudas nuevas", String(deudas.length), formatoPesos(deudaNueva)],
      ["Total ventas (como el TPV)", String(ventasDia.length), formatoPesos(ventaTotal)],
      ["Cobros de deudas", String(cobros.length), formatoPesos(cobradoDeuda)],
      ["Dinero que entra (cobradas + cobros)", "", formatoPesos(cobradoVentas + cobradoDeuda)],
      ["Costo de la mercadería vendida", "", formatoPesos(costo)],
      ["Ganancia de mercadería (venta − costo)", "", formatoPesos(ventaTotal - costo)],
      ["Gastos / retiros", String(gastos.length), formatoPesos(gastado)],
    ];
    return {
      titulo: TITULOS[tipo],
      columnas: ["Concepto", "Cantidad", "Importe"],
      filas,
    };
  }

  const productos = datos.productos.filter(
    (p) =>
      !esPrestamoEfectivo(p) &&
      coincide(q, [p.codigo, p.nombre, datos.etiqueta[p.seccion] ?? p.seccion]),
  );

  if (tipo === "stock-actual" || tipo === "stock-minimo" || tipo === "sin-stock") {
    const lista = productos.filter((p) => {
      const stock = stockSeguro(p.stock);
      const minimo = stockSeguro(p.stockMinimo);
      if (tipo === "stock-minimo") {
        return stock != null && minimo != null && stock <= minimo;
      }
      if (tipo === "sin-stock") return stock === 0;
      return true;
    });
    const filas = lista.map((p) => filaProducto(p, datos.etiqueta));
    if (tipo === "stock-actual" && filas.length > 0) {
      let costoVal = 0;
      let ventaVal = 0;
      for (const p of lista) {
        const stock = stockSeguro(p.stock);
        // Negativos (billetes -59, pilas -4, etc.) se ven en la lista pero no valuán.
        if (stock == null || stock <= 0) continue;
        if (p.costo != null && Number.isFinite(Number(p.costo))) {
          costoVal += montoSeguro(p.costo) * stock;
        }
        ventaVal += montoSeguro(p.precio) * stock;
      }
      filas.push(["", "Valoración de stock a costo", "", "", "", formatoPesos(costoVal), ""]);
      filas.push(["", "Valoración de stock a precio de venta", "", "", "", "", formatoPesos(ventaVal)]);
    }
    return {
      titulo: TITULOS[tipo],
      columnas: COLUMNAS_PRODUCTO,
      filas,
    };
  }

  if (tipo === "mas-vendidos" || tipo === "menos-vendidos") {
    const vendido = unidadesVendidas(datos.ventas, filtro);
    const lista = productos
      .map((p) => ({ producto: p, ...(vendido.get(p.id) ?? { unidades: 0, importe: 0 }) }))
      .filter((fila) => (tipo === "mas-vendidos" ? fila.unidades > 0 : true))
      .sort((a, b) =>
        tipo === "mas-vendidos" ? b.unidades - a.unidades : a.unidades - b.unidades,
      );
    return {
      titulo: TITULOS[tipo],
      columnas: [...COLUMNAS_PRODUCTO, "Unidades", "Importe"],
      filas: lista.map((fila) => [
        ...filaProducto(fila.producto, datos.etiqueta),
        String(fila.unidades),
        formatoPesos(fila.importe),
      ]),
    };
  }

  if (tipo === "costo-ventas" || tipo === "ganancia") {
    const vendido = unidadesVendidas(datos.ventas, filtro);
    const lista = productos
      .map((p) => {
        const venta = vendido.get(p.id) ?? { unidades: 0, importe: 0 };
        const costoTotal = p.costo == null ? null : p.costo * venta.unidades;
        const ganancia = costoTotal == null ? null : venta.importe - costoTotal;
        return { producto: p, ...venta, costoTotal, ganancia };
      })
      .filter((fila) => fila.unidades > 0)
      .sort((a, b) => b.importe - a.importe);
    if (tipo === "costo-ventas") {
      const filas = lista.map((fila) => [
        fila.producto.codigo,
        nombreVitrina(fila.producto.nombre),
        String(fila.unidades),
        fila.producto.costo == null ? "Sin costo" : formatoPesos(fila.producto.costo),
        fila.costoTotal == null ? "—" : formatoPesos(fila.costoTotal),
      ]);
      const total = lista.reduce((suma, fila) => suma + (fila.costoTotal ?? 0), 0);
      if (filas.length > 0) filas.push(["", "Total", "", "", formatoPesos(total)]);
      return {
        titulo: TITULOS[tipo],
        columnas: ["Código", "Producto", "Unidades", "Costo", "Costo total"],
        filas,
      };
    }
    const filas = lista.map((fila) => [
      fila.producto.codigo,
      nombreVitrina(fila.producto.nombre),
      String(fila.unidades),
      formatoPesos(fila.importe),
      fila.costoTotal == null ? "Sin costo" : formatoPesos(fila.costoTotal),
      fila.ganancia == null ? "—" : formatoPesos(fila.ganancia),
    ]);
    if (filas.length > 0) {
      filas.push([
        "",
        "Total",
        "",
        formatoPesos(lista.reduce((suma, fila) => suma + fila.importe, 0)),
        formatoPesos(lista.reduce((suma, fila) => suma + (fila.costoTotal ?? 0), 0)),
        formatoPesos(lista.reduce((suma, fila) => suma + (fila.ganancia ?? 0), 0)),
      ]);
    }
    return {
      titulo: TITULOS[tipo],
      columnas: ["Código", "Producto", "Unidades", "Venta", "Costo", "Ganancia"],
      filas,
    };
  }

  if (tipo === "mejores-clientes") {
    const mapa = new Map<string, { nombre: string; compras: number; total: number }>();
    for (const venta of datos.ventas) {
      if ((venta.anulada && !venta.conservarEnListados) || !enRango(venta.creadoEn, filtro)) continue;
      const nombre = venta.cliente.trim() || "Cliente genérico";
      if (!coincide(q, [nombre])) continue;
      const clave = nombre.toLowerCase();
      const actual = mapa.get(clave) ?? { nombre, compras: 0, total: 0 };
      actual.compras += 1;
      actual.total += venta.total;
      mapa.set(clave, actual);
    }
    const filas = [...mapa.values()].sort((a, b) => b.total - a.total);
    return {
      titulo: TITULOS[tipo],
      columnas: ["Cliente", "Compras", "Total"],
      filas: filas.map((fila) => [fila.nombre, String(fila.compras), formatoPesos(fila.total)]),
    };
  }

  if (tipo === "mas-deudas" || tipo === "morosidad") {
    const lista = datos.deudas
      .filter((d) => (tipo === "morosidad" ? d.semanas >= 1 || d.interes > 0 : d.debe > 0))
      .filter((d) => coincide(q, [d.nombre, d.telefono]))
      .sort((a, b) =>
        tipo === "morosidad" ? b.semanas - a.semanas || b.interes - a.interes : b.debe - a.debe,
      );
    return {
      titulo: TITULOS[tipo],
      columnas: ["Cliente", "Teléfono", "Deuda", "Interés", "Semanas de atraso"],
      filas: lista.map((d) => [
        d.nombre,
        d.telefono || "—",
        formatoPesos(d.debe),
        formatoPesos(d.interes),
        String(d.semanas),
      ]),
    };
  }

  if (tipo === "comprobantes-arca" || tipo === "tickets-sin-cae") {
    const conCae = tipo === "comprobantes-arca";
    const lista = datos.ventas
      .filter((v) => enRango(v.creadoEn, filtro))
      .filter((v) => (conCae ? Boolean(v.fiscal?.cae) : !v.fiscal?.cae))
      .filter((v) =>
        coincide(q, [
          v.cliente,
          v.empleado,
          String(v.numero),
          v.fiscal?.cae ?? "",
          v.fiscal?.numeroTxt ?? "",
          v.fiscal?.estado ?? "",
        ]),
      )
      .sort((a, b) => b.creadoEn.localeCompare(a.creadoEn));
    return {
      titulo: TITULOS[tipo],
      columnas: ["Caja", "ARCA", "CAE", "Día", "Cliente", "Estado", "Importe"],
      filas: lista.map((v) => {
        const cuando = fechaHoraVenta(v.creadoEn);
        return [
          String(v.numero),
          v.fiscal?.numeroTxt ?? "—",
          v.fiscal?.cae ?? "—",
          cuando.dia,
          v.cliente,
          v.fiscal?.estado === "cae" ? "CAE" : v.fiscal?.estado === "tope" ? "Tope" : v.fiscal?.estado === "error" ? "Error" : "Sin CAE",
          formatoPesos(v.total),
        ];
      }),
    };
  }

  if (tipo === "notas-credito") {
    const filas: string[][] = [];
    for (const v of datos.ventas) {
      for (const d of v.devoluciones ?? []) {
        if (!enRango(d.creadoEn, filtro)) continue;
        if (!coincide(q, [v.cliente, d.empleado, String(v.numero), d.fiscal?.cae ?? "", d.fiscal?.numeroTxt ?? ""])) {
          continue;
        }
        const cuando = fechaHoraVenta(d.creadoEn);
        filas.push([
          String(v.numero),
          d.fiscal?.numeroTxt ?? "interna",
          d.fiscal?.cae ?? "—",
          cuando.dia,
          v.cliente,
          d.empleado,
          formatoPesos(d.total),
        ]);
      }
    }
    filas.sort((a, b) => b[3].localeCompare(a[3]));
    return {
      titulo: TITULOS[tipo],
      columnas: ["Venta caja", "NC ARCA", "CAE", "Día", "Cliente", "Empleado", "Importe"],
      filas,
    };
  }

  if (tipo === "ventas-empleado") {
    const lista = datos.ventas
      .filter((v) => !(v.anulada && !v.conservarEnListados))
      .filter((v) => enRango(v.creadoEn, filtro))
      .filter((v) => coincide(q, [v.empleado, v.formaPago]));
    const medios = new Set<string>();
    const porEmpleado = new Map<
      string,
      { ventas: number; total: number; pagos: Record<string, number> }
    >();
    for (const v of lista) {
      const fila = porEmpleado.get(v.empleado) ?? { ventas: 0, total: 0, pagos: {} };
      fila.ventas += 1;
      fila.total += v.total;
      for (const [medio, monto] of Object.entries(montosPorFormaPago(v.formaPago, v.total))) {
        medios.add(medio);
        fila.pagos[medio] = (fila.pagos[medio] ?? 0) + monto;
      }
      porEmpleado.set(v.empleado, fila);
    }
    const columnasPago = [...medios].sort((a, b) => a.localeCompare(b, "es"));
    const filas = [...porEmpleado.entries()]
      .sort((a, b) => b[1].total - a[1].total)
      .map(([empleado, fila]) => [
        empleado,
        String(fila.ventas),
        ...columnasPago.map((medio) => (fila.pagos[medio] ? formatoPesos(fila.pagos[medio]) : "—")),
        formatoPesos(fila.total),
      ]);
    const totales = [...porEmpleado.values()].reduce(
      (acc, fila) => {
        acc.ventas += fila.ventas;
        acc.total += fila.total;
        for (const medio of columnasPago) acc.pagos[medio] = (acc.pagos[medio] ?? 0) + (fila.pagos[medio] ?? 0);
        return acc;
      },
      { ventas: 0, total: 0, pagos: {} as Record<string, number> },
    );
    if (filas.length > 0) {
      filas.push([
        "Total",
        String(totales.ventas),
        ...columnasPago.map((medio) => (totales.pagos[medio] ? formatoPesos(totales.pagos[medio]) : "—")),
        formatoPesos(totales.total),
      ]);
    }
    return {
      titulo: TITULOS["ventas-empleado"],
      columnas: ["Empleado", "Ventas", ...columnasPago, "Total"],
      filas,
    };
  }

  const ventas = datos.ventas
    .filter((v) => enRango(v.creadoEn, filtro))
    .filter((v) => coincide(q, [v.cliente, v.empleado, String(v.numero), v.formaPago, v.fiscal?.cae ?? "", v.fiscal?.estado ?? ""]))
    .sort((a, b) => b.numero - a.numero);
  return {
    titulo: TITULOS.ventas,
    columnas: ["Factura", "Día", "Hora", "Empleado", "Cliente", "Pago", "ARCA", "Importe"],
    filas: ventas.map((v) => {
      const cuando = fechaHoraVenta(v.creadoEn);
      return [
        `${v.numero}${v.anulada ? " anulada" : ""}`,
        cuando.dia,
        cuando.hora,
        v.empleado,
        v.cliente,
        etiquetaFormaPago(v.formaPago),
        v.fiscal?.cae ? v.fiscal.numeroTxt ?? "CAE" : v.fiscal?.estado === "tope" ? "Sin CAE (tope)" : "Sin CAE",
        formatoPesos(v.total),
      ];
    }),
  };
}
