"use client";

import { useMemo, useState } from "react";
import { CajaEstadisticas } from "@/components/CajaEstadisticas";
import { CajaVentasDia } from "@/components/CajaVentasDia";
import { caja } from "@/components/caja-estilo";
import type { VentaCaja } from "@/lib/caja";
import {
  armarListado,
  tituloListado,
  type ComprobanteListado,
  type DeudaListado,
  type ProductoListado,
  type PagoListado,
  type RetiroListado,
  type TipoListado,
} from "@/lib/listados";
import type { MovimientoStock } from "@/lib/estadisticas";
import { diaArgentina } from "@/lib/venta-texto";

const GRUPOS_BASE: { titulo: string; tipos: { id: TipoListado; texto: string }[] }[] = [
  {
    titulo: "Productos",
    tipos: [
      { id: "stock-actual", texto: "Stock actual" },
      { id: "stock-minimo", texto: "Stock mínimo" },
      { id: "sin-stock", texto: "Sin stock" },
      { id: "mas-vendidos", texto: "Más vendidos" },
      { id: "menos-vendidos", texto: "Menos vendidos" },
    ],
  },
  {
    titulo: "Ventas",
    tipos: [
      { id: "caja-dia", texto: "Caja del día" },
      { id: "ventas", texto: "Ventas" },
      { id: "cobros-deuda", texto: "Cobros de deudas" },
      { id: "deudas-nuevas", texto: "Deudas nuevas" },
      { id: "ventas-empleado", texto: "Por empleado" },
      { id: "costo-ventas", texto: "Costo de productos" },
      { id: "ganancia", texto: "Ganancia" },
    ],
  },
  {
    titulo: "Compras",
    tipos: [
      { id: "valor-stock", texto: "Costo de mercadería" },
      { id: "compras-proveedor", texto: "Recepciones" },
      { id: "salidas-caja", texto: "Extracciones / gastos" },
    ],
  },
  {
    titulo: "Clientes",
    tipos: [
      { id: "mejores-clientes", texto: "Mejores clientes" },
      { id: "mas-deudas", texto: "Más deudas" },
      { id: "morosidad", texto: "Alta morosidad" },
    ],
  },
  {
    titulo: "ARCA",
    tipos: [
      { id: "comprobantes-arca", texto: "Con CAE" },
      { id: "tickets-sin-cae", texto: "Sin CAE" },
      { id: "notas-credito", texto: "Notas de crédito" },
    ],
  },
];

const CON_FECHAS = new Set<TipoListado>([
  "caja-dia",
  "ventas",
  "cobros-deuda",
  "deudas-nuevas",
  "ventas-empleado",
  "costo-ventas",
  "ganancia",
  "mas-vendidos",
  "menos-vendidos",
  "mejores-clientes",
  "compras-proveedor",
  "salidas-caja",
  "pedidos-operador",
  "ventas-franquicia",
  "reventa-productos",
  "comprobantes-arca",
  "tickets-sin-cae",
  "notas-credito",
]);

function gruposPara(perfil: "local" | "franquicia" | "operador") {
  if (perfil === "franquicia") {
    return [
      GRUPOS_BASE[1],
      GRUPOS_BASE[0],
      {
        titulo: "Compras y gastos",
        tipos: [
          { id: "valor-stock" as const, texto: "Costo de mercadería" },
          { id: "pedidos-operador" as const, texto: "Pedidos al operador" },
          { id: "salidas-caja" as const, texto: "Extracciones / gastos" },
        ],
      },
      GRUPOS_BASE[3],
      GRUPOS_BASE[4],
    ];
  }
  const reventa = {
    titulo: "Mi reventa",
    tipos: [
      { id: "ventas-franquicia" as const, texto: "Ganancia por pedido" },
      { id: "reventa-productos" as const, texto: "Ganancia por producto" },
      { id: "margenes-operador" as const, texto: "Mis costos y márgenes" },
      { id: "pedidos-operador" as const, texto: "Pedidos recibidos" },
    ],
  };
  if (perfil === "operador") {
    return [
      reventa,
      {
        titulo: "Proveedores",
        tipos: [{ id: "compras-proveedor" as const, texto: "Compras a proveedores" }],
      },
      {
        titulo: "Rendimiento del local",
        tipos: [
          { id: "caja-dia" as const, texto: "Caja del día (local)" },
          { id: "ventas" as const, texto: "Ventas del local" },
          { id: "ventas-empleado" as const, texto: "Por empleado del local" },
          { id: "costo-ventas" as const, texto: "Costo del local" },
          { id: "ganancia" as const, texto: "Ganancia del local" },
          { id: "valor-stock" as const, texto: "Mercadería del local" },
        ],
      },
      ...GRUPOS_BASE.filter((g) => g.titulo === "Productos" || g.titulo === "Clientes"),
    ];
  }
  return [reventa, ...GRUPOS_BASE];
}

export function CajaListados({
  productos,
  ventas,
  deudas,
  comprobantes,
  retiros,
  pagos,
  entradas,
  etiqueta,
  pedidosFranquicia = [],
  costosOperador,
  perfil = "local",
  pending,
  onAnular,
  onVolver,
}: {
  productos: ProductoListado[];
  ventas: VentaCaja[];
  deudas: DeudaListado[];
  comprobantes: ComprobanteListado[];
  retiros: RetiroListado[];
  pagos: PagoListado[];
  entradas: MovimientoStock[];
  etiqueta: Record<string, string>;
  pedidosFranquicia?: import("@/lib/listados").PedidoFranquiciaListado[];
  costosOperador?: import("@/lib/costos-operador-modelo").CostosOperador;
  perfil?: "local" | "franquicia" | "operador";
  pending: boolean;
  onAnular: (id: string) => void;
  onVolver: () => void;
}) {
  const GRUPOS = gruposPara(perfil);
  const tipoInicial =
    perfil === "operador" ? ("ventas-franquicia" as TipoListado) : ("caja-dia" as TipoListado);
  const hoy = diaArgentina();
  const diaConMovimientos = useMemo(() => {
    const hayHoy = ventas.some((v) => !v.anulada && diaArgentina(new Date(v.creadoEn)) === hoy);
    if (hayHoy) return hoy;
    const ultima = ventas
      .filter((v) => !v.anulada)
      .sort((a, b) => b.creadoEn.localeCompare(a.creadoEn))[0];
    return ultima ? diaArgentina(new Date(ultima.creadoEn)) : hoy;
  }, [ventas, hoy]);
  const [tipo, setTipo] = useState<TipoListado>(tipoInicial);
  const operador = perfil === "operador";
  const [desde, setDesde] = useState(operador ? `${hoy.slice(0, 8)}01` : diaConMovimientos);
  const [hasta, setHasta] = useState(operador ? hoy : diaConMovimientos);
  const [q, setQ] = useState("");
  const [columna, setColumna] = useState<Record<string, string>>({});
  const [estadistica, setEstadistica] = useState(false);
  const usaFechas = estadistica || CON_FECHAS.has(tipo);
  const filtro = {
    desde: usaFechas ? desde : "",
    hasta: usaFechas ? hasta : "",
    q,
  };
  const tabla = useMemo(
    () =>
      armarListado(
        tipo,
        { productos, ventas, deudas, etiqueta, comprobantes, retiros, pagos, pedidosFranquicia, costosOperador },
        filtro,
      ),
    [tipo, productos, ventas, deudas, etiqueta, comprobantes, retiros, pagos, pedidosFranquicia, costosOperador, filtro.desde, filtro.hasta, filtro.q],
  );
  const ventasVisibles = useMemo(() => {
    if (tipo !== "ventas") return [];
    const busqueda = q.trim().toLowerCase();
    return ventas.filter((venta) => {
      const dia = diaArgentina(new Date(venta.creadoEn));
      if (desde && dia < desde) return false;
      if (hasta && dia > hasta) return false;
      if (!busqueda) return true;
      return [venta.cliente, venta.empleado, String(venta.numero), venta.formaPago].some((parte) =>
        parte.toLowerCase().includes(busqueda),
      );
    });
  }, [tipo, ventas, desde, hasta, q]);

  const params = new URLSearchParams({ tipo });
  if (filtro.desde) params.set("desde", filtro.desde);
  if (filtro.hasta) params.set("hasta", filtro.hasta);
  if (filtro.q) params.set("q", filtro.q);

  return (
    <section className={operador ? "tema-operador px-4 py-6" : "px-4 py-6"}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className={caja.kicker}>{operador ? "Operador central" : "Informes"}</p>
          <h2 className={caja.titulo}>{operador ? "Listados del operador" : "Listados"}</h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={estadistica ? caja.primario : caja.boton}
            onClick={() => {
              setEstadistica((abierto) => {
                const siguiente = !abierto;
                if (siguiente && desde && hasta && desde === hasta) {
                  const fin = new Date(`${hasta}T12:00:00-03:00`);
                  const ini = new Date(fin);
                  ini.setDate(ini.getDate() - 29);
                  setDesde(ini.toISOString().slice(0, 10));
                }
                return siguiente;
              });
            }}
          >
            Estadística
          </button>
          {!estadistica && (
            <>
              <a href={`/caja/listado?${params.toString()}`} className={caja.oscuro}>
                Bajar PDF
              </a>
              <a href={`/caja/listado?${params.toString()}&formato=xlsx`} className={caja.boton}>
                Bajar Excel
              </a>
            </>
          )}
          <button type="button" onClick={onVolver} className={caja.boton}>
            Volver
          </button>
        </div>
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-4">
        {GRUPOS.map((grupo) => (
          <div key={grupo.titulo}>
            <p className={caja.kicker}>{grupo.titulo}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {grupo.tipos.map((opcion) => (
                <button
                  key={opcion.id}
                  type="button"
                  onClick={() => {
                    setTipo(opcion.id);
                    setColumna({});
                    setEstadistica(false);
                  }}
                  className={`${caja.chip} ${tipo === opcion.id ? caja.chipActivo : caja.chipIdle}`}
                >
                  {opcion.texto}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {!estadistica && (
      <div className="mt-4 flex flex-wrap items-end gap-2">
        <label className="text-sm font-bold">
          Buscar
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tipo === "ventas" ? "Factura, cliente o empleado" : "Nombre o código"}
            className={`${caja.campo} mt-1 w-64`}
          />
        </label>
        {usaFechas && (
          <>
            <label className="text-sm font-bold">
              Desde
              <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className={`${caja.campo} mt-1`} />
            </label>
            <label className="text-sm font-bold">
              Hasta
              <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} className={`${caja.campo} mt-1`} />
            </label>
            <button
              type="button"
              className={caja.boton}
              onClick={() => {
                setDesde("");
                setHasta("");
              }}
            >
              Todo el historial
            </button>
            <button
              type="button"
              className={caja.boton}
              onClick={() => {
                setDesde(hoy);
                setHasta(hoy);
              }}
            >
              Solo hoy
            </button>
          </>
        )}
      </div>
      )}

      {estadistica ? (
        <>
          <h3 className="mt-6 font-display text-2xl font-bold">Estadística</h3>
          <p className="mt-1 max-w-3xl text-sm text-neutral-600">
            Ventas del período elegido y capital en stock (a costo y a precio de venta), para comparar picos entre días o meses.
          </p>
          <CajaEstadisticas
            productos={productos}
            ventas={ventas}
            entradas={entradas}
            desde={desde}
            hasta={hasta}
            onRango={(d, h) => {
              setDesde(d);
              setHasta(h);
            }}
          />
        </>
      ) : (
        <>
      <h3 className="mt-6 font-display text-2xl font-bold">{tituloListado(tipo)}</h3>
      {tipo === "stock-actual" && (
        <p className="mt-1 max-w-3xl text-sm text-neutral-600">
          Se muestra el stock real, también si es negativo (billetes −59, pilas −4, etc.). La valoración final solo suma stock positivo: los negativos no bajan el capital. No cuenta préstamos de efectivo.
        </p>
      )}
      {tipo === "valor-stock" && (
        <p className="mt-1 max-w-3xl text-sm text-neutral-600">
          Lista el stock real (incluye negativos). En “costo/venta en stock” y en el total, solo valúa cantidad &gt; 0; los negativos aparecen como “Sin valuación” y no restan.
        </p>
      )}
      {tipo === "compras-proveedor" && (
        <p className="mt-1 max-w-3xl text-sm text-neutral-600">
          Cada fila es una factura cargada al recepcionar un pedido o al entrar mercadería sin pedido. El importe es el costo de lo que entró.
        </p>
      )}
      {tipo === "salidas-caja" && (
        <p className="mt-1 max-w-3xl text-sm text-neutral-600">
          Extracciones del día o del mes: proveedores, uber, sueldos, impuestos, luz, alquiler y otros. Filtrá por fechas para ver el historial.
        </p>
      )}
      {tipo === "pedidos-operador" && (
        <p className="mt-1 max-w-3xl text-sm text-neutral-600">
          {perfil === "franquicia"
            ? "Pedidos que mandaste al operador central y el importe de lo que te envió."
            : "Todos los pedidos que llegaron del local y lo que le cobraste por lo enviado."}
        </p>
      )}
      {(tipo === "ventas-franquicia" || tipo === "reventa-productos") && (
        <p className="mt-1 max-w-3xl text-sm text-neutral-600">
          Pedidos que enviaste al local: lo que te costó la mercadería, lo que le cobraste y tu ganancia.
        </p>
      )}
      {tipo === "margenes-operador" && (
        <p className="mt-1 max-w-3xl text-sm text-neutral-600">
          Tu costo de compra actual, el recargo configurado y el precio que le corresponde al local.
        </p>
      )}
      {(tipo === "comprobantes-arca" || tipo === "tickets-sin-cae" || tipo === "notas-credito") && (
        <p className="mt-1 max-w-3xl text-sm text-neutral-600">
          Filtrá por columna como en Excel. Con CAE son los autorizados por ARCA. Sin CAE son tickets internos (emisión apagada, tope o error). Las devoluciones equivalen a nota de crédito.
        </p>
      )}
      {tipo === "caja-dia" && (
        <p className="mt-1 max-w-3xl text-sm text-neutral-600">
          Resumen tipo TPV: ventas cobradas, deudas nuevas, cobros de facturas anteriores y ganancia de mercadería (venta menos costo). Los préstamos de efectivo (1g / 1g2) no entran.
        </p>
      )}
      {tipo === "cobros-deuda" && (
        <p className="mt-1 max-w-3xl text-sm text-neutral-600">
          Plata que ya se debía y se cobró en el período. No es venta nueva: es cancelación de deuda.
        </p>
      )}
      {tipo === "deudas-nuevas" && (
        <p className="mt-1 max-w-3xl text-sm text-neutral-600">
          Ventas del período que quedaron como venta no cobrada / cuenta corriente.
        </p>
      )}
      {tipo === "ventas-empleado" && (
        <p className="mt-1 max-w-3xl text-sm text-neutral-600">
          Totales por cajero. La columna Deuda es fiado, no dinero que entró. El mixto se parte en efectivo y transferencia.
        </p>
      )}
      {(tipo === "costo-ventas" || tipo === "ganancia") && (
        <p className="mt-1 max-w-3xl text-sm text-neutral-600">
          El costo es el último cargado en cada producto. La ganancia de mercadería es venta menos ese costo, aunque la venta haya quedado de fiado.
        </p>
      )}
      <p className="mt-1 text-sm font-semibold text-neutral-500">{tabla.filas.length} filas</p>

      {tipo === "ventas" ? (
        <div className="mt-3">
          <CajaVentasDia ventas={ventasVisibles} pending={pending} onAnular={onAnular} titulo="" />
        </div>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-2xl border border-neutral-200 bg-white shadow-sm">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-neutral-100 text-xs uppercase">
              <tr>
                {tabla.columnas.map((nombre) => (
                  <th key={nombre} className="px-2 py-2">
                    {nombre}
                  </th>
                ))}
              </tr>
              <tr>
                {tabla.columnas.map((nombre, i) => {
                  const valores = [...new Set(tabla.filas.map((fila) => fila[i]).filter((v) => v && v !== "—"))].slice(0, 40);
                  return (
                    <th key={`f-${nombre}`} className="px-1 pb-2">
                      <input
                        list={`col-${tipo}-${i}`}
                        value={columna[nombre] ?? ""}
                        onChange={(e) => setColumna((prev) => ({ ...prev, [nombre]: e.target.value }))}
                        placeholder="Filtrar…"
                        className="w-full rounded border border-neutral-300 bg-white px-1 py-1 text-xs font-semibold normal-case"
                      />
                      <datalist id={`col-${tipo}-${i}`}>
                        {valores.map((valor) => (
                          <option key={valor} value={valor} />
                        ))}
                      </datalist>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {tabla.filas
                .filter((fila) =>
                  tabla.columnas.every((nombre, i) => {
                    const buscado = (columna[nombre] ?? "").trim().toLowerCase();
                    if (!buscado) return true;
                    return String(fila[i] ?? "").toLowerCase().includes(buscado);
                  }),
                )
                .map((fila, indice) => {
                  const esTotal = /total|valoraci[oó]n/i.test(String(fila[1] ?? fila[0] ?? ""));
                  return (
                <tr
                  key={`${tipo}-${indice}`}
                  className={`border-t border-neutral-200 ${esTotal ? "bg-neutral-50 font-bold" : ""}`}
                >
                  {fila.map((celda, i) => (
                    <td key={`${indice}-${i}`} className="px-2 py-2">
                      {celda}
                    </td>
                  ))}
                </tr>
                  );
              })}
            </tbody>
          </table>
          {tabla.filas.length === 0 && (
            <p className="px-3 py-6 text-sm font-semibold text-neutral-500">No hay datos con ese filtro.</p>
          )}
        </div>
      )}
        </>
      )}
    </section>
  );
}
