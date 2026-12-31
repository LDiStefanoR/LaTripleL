"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  anularVenta,
  cobrarVenta,
  estadoFiscalVenta,
  generarDeudaVenta,
  registrarRetiroCaja,
  type EstadoCaja,
} from "@/app/acciones/caja";
import { guardarPrecioPublicoCaja } from "@/app/acciones/deposito";
import { CostosOperadorPanel, DespachoOperador } from "@/components/CajaOperador";
import { ProductosLocal } from "@/components/CajaProductosLocal";
import type { ControlInventario } from "@/lib/control-inventario-modelo";
import { COSTOS_OPERADOR_VACIO, type CostosOperador } from "@/lib/costos-operador-modelo";
import { registrarIncidenciaCaja } from "@/app/acciones/turno";
import { CajaArqueo, HistorialArqueoCaja, PanelIncidencias } from "@/components/CajaArqueo";
import { desglosarVentasPorMedio, estadoCajaActual, type ArqueoCaja } from "@/lib/arqueo-caja-modelo";
import { CajaCierre, type ComprobanteCaja, type PagoCierre } from "@/components/CajaCierre";
import { salir } from "@/app/acciones/auth";
import { ID_LINEA_ENVIO } from "@/lib/carrito";
import { costoEnvio, etiquetaCostoEnvio } from "@/lib/envio";
import { digitosMonto, formatoPesos, nombreVitrina, textoMonto } from "@/lib/format";
import type { EscalaEnvio } from "@/types/ajustes";
import type { MedioPago } from "@/lib/medios-pago";
import { diaArgentina, etiquetaFormaPago, fechaCaeTxt, fechaHoraVenta, nombreVisible } from "@/lib/venta-texto";
import type { ComprobanteCompra } from "@/lib/deposito";
import { RUBROS_EXTRACCION, type RetiroCaja } from "@/lib/retiros-caja-shared";
import type { IncidenciaCaja } from "@/lib/incidencias";
import type { VentaCaja } from "@/lib/caja";
import type { EntradaStock } from "@/lib/deposito";
import {
  IconoCliente,
  IconoDeuda,
  IconoListado,
  IconoMantenimiento,
  IconoPedido,
  IconoProducto,
  IconoStock,
  IconoVenta,
  TarjetaAccion,
} from "@/components/CajaIconos";
import type { PermisoCaja } from "@/lib/permisos-caja";
import { CajaListados } from "@/components/CajaListados";
import type { PagoListado } from "@/lib/listados";
import type { ResumenArcaVista } from "@/components/CajaArca";
import {
  CajaDeposito,
  type CompraCaja,
  type DeudaCaja,
  type PersonaCaja,
} from "@/components/CajaDeposito";
import { CajaDeudasPanel, PopupCobroRapidoDeuda } from "@/components/CajaDeudasPanel";
import { CajaBuscarCliente } from "@/components/CajaBuscarCliente";
import { CajaUltimasVentas } from "@/components/CajaUltimasVentas";
import { AdminAlarma } from "@/components/AdminAlarma";
import { AdminPedidosPanel } from "@/components/AdminPedidosPanel";
import { caja } from "@/components/caja-estilo";
import { esFranquiciada, esLocalAjeno, esUsuarioLocal, puedeAdministrarFranquicias } from "@/lib/roles";
import {
  CANAL_CAJA_PEDIDO,
  CLAVE_CAJA_PEDIDO,
  clavePedidoCaja,
  leerPedidoEnCaja,
  limpiarPedidoEnCaja,
  type CargaPedidoCaja,
} from "@/lib/caja-pedido-web";
import type { AlertasAdmin } from "@/types/cuenta";
import type { CreditoPendiente } from "@/lib/cuentas";
import type { Pedido } from "@/types/pedido";
import type { PedidoProveedor, Proveedor, RegularizacionStock } from "@/lib/deposito";
import type { NovedadAdmin, ResumenCliente, SolicitudCuenta } from "@/types/cuenta";
import type { Producto } from "@/types/producto";
import type { Rubro } from "@/types/rubro";
import { AdminFranquicias, PedidoFranquiciaPanel } from "@/components/CajaFranquicia";
import { filaListadoPedido, type PedidoFranquicia } from "@/lib/pedidos-franquicia-modelo";
import { APP_VERSION } from "@/lib/app-version";
import { BRAND_NAME, SITE_CATALOG_URL } from "@/lib/brand";

export type ProductoCaja = {
  id: string;
  codigo: string;
  nombre: string;
  seccion: string;
  precio: number;
  stock: number | null;
  stockMinimo: number | null;
  costo: number | null;
  margen: number | null;
  proveedorId: string;
  /** Precio que el operador cobró / asignó a la franquicia. */
  precioOperador?: number | null;
  mostrarEnCaja: boolean;
  codigosBarra?: string[];
  /** Foto del producto (ruta pública) si está cargada. */
  imagen?: string;
};

const POR_PAGINA = 12;
type Vista = "inicio" | "empleado" | "venta" | "cierre" | "listados" | "stock" | "clientes" | "productos" | "mantenimiento" | "deudas" | "pedidos" | "reposicion" | "franquicias" | "incidencias" | "proveedores" | "compras" | "margenes" | "precios" | "pedidosFranquicia" | "empleados" | "extracciones" | "historialCaja";
type Linea = { id: string; cantidad: number; precio?: number };

const GRILLA_TICKET = "grid grid-cols-[minmax(0,1fr)_6.5rem_5.5rem_5.5rem] items-center gap-1";

export function CajaPanel({
  productos,
  rubros,
  ventas,
  historial,
  empleado,
  cajaUsuarioId,
  ultimaFactura,
  ultimaFacturaCae = 0,
  esAdmin,
  esSuper = false,
  rol = "",
  margenGanancia = 0,
  proveedores,
  pedidosProveedor,
  regularizaciones,
  entradas,
  personas,
  deudas,
  compras,
  fichaProductos,
  fichaRubros,
  descuentoClienteGenerico,
  recargoWeb,
  tasasCuota,
  moraCredito,
  moraCuenta,
  plazoCuenta,
  permisos,
  ajustePorSeccion,
  mediosPago,
  fichas,
  novedades: _novedades,
  solicitudes: _solicitudes,
  alertasIniciales,
  retiros,
  pagosListado,
  comprobantes,
  envio,
  pedidosWeb,
  creditos,
  arca,
  pedidosFranquicia = [],
  franquicias = [],
  aumentoPorLocal = {},
  vistaInicial = "inicio",
  permitirVentaSinStock = false,
  mostrarStockEnCaja = true,
  franquiciaId = "",
  costosOperador = COSTOS_OPERADOR_VACIO,
  controlInventario = null,
  incidencias = [],
  arqueo = { exigir: false, billetes: [100, 200, 500, 1000, 2000, 10000, 20000], movimientos: [] },
}: {
  productos: ProductoCaja[];
  rubros: { clave: string; etiqueta: string }[];
  ventas: VentaCaja[];
  historial: VentaCaja[];
  empleado: string;
  cajaUsuarioId: string;
  ultimaFactura: number;
  ultimaFacturaCae?: number;
  esAdmin: boolean;
  esSuper?: boolean;
  rol?: string;
  margenGanancia?: number;
  proveedores: Proveedor[];
  pedidosProveedor: PedidoProveedor[];
  regularizaciones: RegularizacionStock[];
  entradas: EntradaStock[];
  personas: PersonaCaja[];
  deudas: DeudaCaja[];
  compras: CompraCaja[];
  fichaProductos: Producto[];
  fichaRubros: Rubro[];
  descuentoClienteGenerico: number;
  recargoWeb: number;
  tasasCuota: { 1: number; 2: number; 3: number; 6: number };
  moraCredito: number[];
  moraCuenta: number[];
  plazoCuenta: number;
  permisos: PermisoCaja[];
  ajustePorSeccion: Record<string, number>;
  mediosPago: MedioPago[];
  fichas: ResumenCliente[];
  novedades: NovedadAdmin[];
  solicitudes: SolicitudCuenta[];
  alertasIniciales: AlertasAdmin;
  retiros: RetiroCaja[];
  pagosListado: PagoListado[];
  comprobantes: ComprobanteCompra[];
  envio: EscalaEnvio;
  pedidosWeb: Pedido[];
  creditos: CreditoPendiente[];
  arca?: ResumenArcaVista | null;
  pedidosFranquicia?: PedidoFranquicia[];
  franquicias?: { id: string; nombre: string; direccion: string; telefono: string; titular: string; recibePedidos: boolean; creadoEn: string }[];
  aumentoPorLocal?: Record<string, { usuarioId: string; nombre: string; permitido: boolean }>;
  vistaInicial?: Vista;
  permitirVentaSinStock?: boolean;
  mostrarStockEnCaja?: boolean;
  franquiciaId?: string;
  costosOperador?: CostosOperador;
  controlInventario?: ControlInventario | null;
  incidencias?: IncidenciaCaja[];
  arqueo?: { exigir: boolean; billetes: number[]; movimientos: ArqueoCaja[] };
}) {
  const router = useRouter();
  const [vista, setVista] = useState<Vista>(vistaInicial);
  const [seccion, setSeccion] = useState(rubros[0]?.clave ?? "");
  const [pagina, setPagina] = useState(0);
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [borradorListo, setBorradorListo] = useState(false);
  const [pedidoWeb, setPedidoWeb] = useState<CargaPedidoCaja | null>(null);
  const pedidoWebId = pedidoWeb?.pedidoId ?? "";
  const pedidoWebNumero = pedidoWeb?.numero ?? "";
  const [cliente, setCliente] = useState("Cliente genérico");
  const [clienteVenta, setClienteVenta] = useState<PersonaCaja | null>(null);
  const [comprobante, setComprobante] = useState<ComprobanteCaja | null>(null);
  const [codigo, setCodigo] = useState("");
  const codigoRef = useRef<HTMLInputElement>(null);
  const [cartel, setCartel] = useState<ComprobanteCaja | null>(null);
  const [retiroAbierto, setRetiroAbierto] = useState(false);
  const [conceptoRetiro, setConceptoRetiro] = useState("");
  const [rubroRetiro, setRubroRetiro] = useState("Varios");
  const [montoRetiro, setMontoRetiro] = useState("");
  const [mensaje, setMensaje] = useState<EstadoCaja>(null);
  const [reloj, setReloj] = useState("");
  const empleadoTurno = useMemo(
    () =>
      personas.find(
        (p) =>
          p.id === cajaUsuarioId &&
          (p.rol === "caja" ||
            p.rol === "admin" ||
            p.rol === "superadmin" ||
            p.rol === "franquiciado" ||
            p.rol === "franquiciada" ||
            p.rol === "operador"),
      ) ?? null,
    [personas, cajaUsuarioId],
  );
  const puedeCobrarDeudasAhora =
    esAdmin ||
    esFranquiciada(rol) ||
    (permisos.includes("deudas") &&
      permisos.includes("cobrar") &&
      !empleadoTurno?.reglasEmpleado?.impedirCobrarDeudas);
  const [buscarProductos, setBuscarProductos] = useState(false);
  const [turno, setTurno] = useState<"apertura" | "cierre" | null>(null);
  const [cambioUsuarioPendiente, setCambioUsuarioPendiente] = useState(false);
  const [ultimasModo, setUltimasModo] = useState<null | "devolucion" | "reimprimir">(null);
  const [deudaAbierta, setDeudaAbierta] = useState<string | null>(null);
  const [cobroRapido, setCobroRapido] = useState<DeudaCaja | null>(null);
  const panelDeudas = useRef<HTMLDivElement>(null);
  const [pending, start] = useTransition();
  const esCentral = esAdmin || puedeAdministrarFranquicias(rol);
  const ajeno = esLocalAjeno(franquiciaId);
  const alcanceCaja = ajeno ? franquiciaId : "central";
  const listadoPedidos = useMemo(() => pedidosFranquicia.map(filaListadoPedido), [pedidosFranquicia]);
  const pedidosNuevos = esCentral
    ? pedidosFranquicia.filter((p) => p.estado === "armado" || p.estado === "cotizado").length
    : 0;
  const [modoOperador, setModoOperador] = useState(false);
  const enOperador = rol === "operador" || (esCentral && modoOperador);
  function cambiarModoOperador(activo: boolean) {
    setModoOperador(activo);
    try {
      sessionStorage.setItem("caja-modo-operador", activo ? "1" : "0");
    } catch {
      /* sin almacenamiento */
    }
    setVista("inicio");
  }
  useEffect(() => {
    try {
      if (sessionStorage.getItem("caja-modo-operador") === "1") setModoOperador(true);
    } catch {
      /* sin almacenamiento */
    }
  }, []);
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(`caja-borrador:${alcanceCaja}:${cajaUsuarioId}`);
      if (raw) {
        const data = JSON.parse(raw) as { lineas?: Linea[] };
        if (Array.isArray(data.lineas)) setLineas(data.lineas.filter((l) => l && l.id && l.cantidad > 0));
      }
    } catch {
      /* el borrador de otro usuario no se mezcla */
    }
    setBorradorListo(true);
  }, [alcanceCaja, cajaUsuarioId]);
  useEffect(() => {
    if (!borradorListo) return;
    sessionStorage.setItem(
      `caja-borrador:${alcanceCaja}:${cajaUsuarioId}`,
      JSON.stringify({ lineas }),
    );
  }, [lineas, borradorListo, alcanceCaja, cajaUsuarioId]);
  useEffect(() => {
    const pintar = () => {
      setReloj(
        new Intl.DateTimeFormat("es-AR", {
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
          timeZone: "America/Argentina/Buenos_Aires",
        }).format(new Date()),
      );
    };
    pintar();
    const id = window.setInterval(pintar, 15000);
    return () => window.clearInterval(id);
  }, []);

  const debeControlCaja = rol !== "operador" && rol !== "admin";

  function terminarVenta() {
    if (lineas.length === 0 || pending) return;
    if (pedirAperturaSiFalta()) return;
    setBuscarProductos(false);
    setComprobante(null);
    setMensaje(null);
    setVista("cierre");
  }

  useEffect(() => {
    if (!cartel) return;
    const id = window.setTimeout(() => setCartel(null), cartel.fiscal?.cae || cartel.fiscal?.error ? 10000 : 25000);
    return () => window.clearTimeout(id);
  }, [cartel]);

  useEffect(() => {
    if (!cartel || cartel.fiscal?.cae || cartel.fiscal?.error) return;
    let vivo = true;
    const id = window.setInterval(() => {
      void estadoFiscalVenta(cartel.id).then((fiscal) => {
        if (!vivo || (!fiscal?.cae && !fiscal?.error)) return;
        setCartel((actual) => (actual && actual.id === cartel.id ? { ...actual, fiscal } : actual));
      });
    }, 2000);
    return () => {
      vivo = false;
      window.clearInterval(id);
    };
  }, [cartel]);

  useEffect(() => {
    if (vista === "venta" && clienteVenta) codigoRef.current?.focus();
  }, [vista, clienteVenta]);

  useEffect(() => {
    if (vista !== "venta") return;
    function tecla(e: KeyboardEvent) {
      if (e.key === "F4") {
        e.preventDefault();
        setBuscarProductos((abierto) => !abierto);
      }
      if (e.key === "F9") {
        e.preventDefault();
        terminarVenta();
      }
      if (e.key === "Escape") setBuscarProductos(false);
    }
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [vista, lineas.length, pending]);

  useEffect(() => {
    panelDeudas.current?.scrollTo({ top: 0 });
  }, [deudaAbierta, vista]);

  const fecha = new Intl.DateTimeFormat("es-AR", {
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "America/Argentina/Buenos_Aires",
  }).format(new Date());

  const porId = useMemo(
    () => new Map(productos.map((p) => [p.id, p])),
    [productos],
  );
  const etiqueta = useMemo(
    () => Object.fromEntries(rubros.map((r) => [r.clave, r.etiqueta])),
    [rubros],
  );
  const deSeccion = productos.filter(
    (p) => p.seccion === seccion && p.mostrarEnCaja,
  );
  const paginas = Math.max(1, Math.ceil(deSeccion.length / POR_PAGINA));
  const visibles = deSeccion.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA);
  const descuentoVenta = clienteVenta?.descuento ?? 0;
  function precioDeLinea(l: Linea, envioEscala: number) {
    if (typeof l.precio === "number" && Number.isFinite(l.precio)) return Math.max(0, Math.round(l.precio));
    if (l.id === ID_LINEA_ENVIO) return envioEscala;
    const p = porId.get(l.id);
    if (!p) return 0;
    return descuentoVenta > 0 ? Math.round(p.precio * (1 - descuentoVenta / 100)) : p.precio;
  }
  const subtotalProductosVenta = lineas.reduce((suma, l) => {
    if (l.id === ID_LINEA_ENVIO) return suma;
    return suma + precioDeLinea(l, 0) * l.cantidad;
  }, 0);
  const llevaEnvio = lineas.some((l) => l.id === ID_LINEA_ENVIO);
  const precioEnvio = llevaEnvio ? costoEnvio(subtotalProductosVenta, envio) : 0;
  const total = lineas.reduce((suma, l) => suma + precioDeLinea(l, precioEnvio) * l.cantidad, 0);
  const unidades = lineas.reduce((suma, l) => suma + l.cantidad, 0);
  const ventasOk = ventas.filter((v) => !v.anulada);
  const hoyCaja = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
  const diaCaja = (iso: string) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(iso));
  const estadoCaja = estadoCajaActual(arqueo.movimientos);
  const cajaAbierta = estadoCaja.abierta;
  const cajaAbiertaPorMi = cajaAbierta && estadoCaja.apertura?.empleadoId === cajaUsuarioId;
  const cajaAbiertaPorOtro =
    cajaAbierta && Boolean(estadoCaja.apertura) && estadoCaja.apertura!.empleadoId !== cajaUsuarioId;
  const aperturaHoy = estadoCaja.apertura?.total ?? 0;
  const empleadoCajaAbierta = estadoCaja.apertura?.empleado ?? "";
  const emailSesion = (empleadoTurno?.email ?? "").toLowerCase();
  const ventasMiasHoy = ventasOk.filter((v) => emailSesion && v.empleadoEmail.toLowerCase() === emailSesion);
  const totalMioHoy = ventasMiasHoy.reduce((suma, v) => suma + v.total, 0);
  // El arqueo cuenta solo lo vendido desde la apertura del turno abierto, no todo el día.
  const inicioTurno = estadoCaja.apertura?.creadoEn ?? null;
  const ventasTurno = inicioTurno
    ? historial.filter((v) => !v.anulada && v.creadoEn >= inicioTurno)
    : ventasOk;
  const titularTurno =
    (estadoCaja.apertura
      ? personas.find((p) => p.id === estadoCaja.apertura?.empleadoId)
      : undefined) ?? empleadoTurno;
  const ventasEmpleadoTurno = ventasTurno.filter(
    (v) => titularTurno && v.empleadoEmail.toLowerCase() === titularTurno.email.toLowerCase(),
  );
  const totalEmpleado = ventasEmpleadoTurno.reduce((suma, v) => suma + v.total, 0);
  const resumenTurno = desglosarVentasPorMedio(ventasTurno, mediosPago);
  const ultima = ventasOk[0] ?? null;

  useEffect(() => {
    if (!debeControlCaja) {
      setCambioUsuarioPendiente(false);
      return;
    }
    // En el menú no forzamos el popup: solo marcamos si quedó abierta por otro.
    setCambioUsuarioPendiente(cajaAbiertaPorOtro);
  }, [debeControlCaja, cajaAbiertaPorOtro]);

  function agregar(id: string) {
    const p = porId.get(id);
    if (!p) return;
    setLineas((prev) => {
      const actual = prev.find((l) => l.id === id);
      const siguiente = (actual?.cantidad ?? 0) + 1;
      if (!permitirVentaSinStock && p.stock != null && siguiente > p.stock) {
        setMensaje({ error: `Quedan ${p.stock} de ${nombreVitrina(p.nombre)}.` });
        return prev;
      }
      setMensaje(null);
      if (actual) {
        return prev.map((l) =>
          l.id === id ? { ...l, cantidad: l.cantidad + 1 } : l,
        );
      }
      return [...prev, { id, cantidad: 1 }];
    });
  }

  function puedeSacarLinea() {
    if (esAdmin || empleadoTurno?.reglasEmpleado?.puedeBorrarLinea !== false) return true;
    setMensaje({ error: "No tenés permiso para sacar productos de la venta." });
    return false;
  }

  function anotarBorrado(detalle: string) {
    if (esAdmin || !detalle.trim()) return;
    const data = new FormData();
    data.set("detalle", detalle);
    void registrarIncidenciaCaja(data).then((r) => {
      if (r?.ok) setMensaje({ error: r.ok });
    });
  }

  function frenoCobro(clienteId?: string, email?: string) {
    const reglas = empleadoTurno?.reglasEmpleado;
    if (!reglas || esAdmin) return "";
    const mismo =
      (clienteId && clienteId === empleadoTurno?.id) ||
      (clienteId && reglas.clientePropioId && clienteId === reglas.clientePropioId) ||
      Boolean(email && empleadoTurno?.email && email.toLowerCase() === empleadoTurno.email.toLowerCase());
    if (mismo && !reglas.puedeDescontarse) {
      return "No podés cobrarte a vos mismo. Tiene que cobrarte otro empleado.";
    }
    if (mismo) return "";
    if (clienteId && reglas.clientesBloqueados.includes(clienteId)) {
      return "No podés cobrar a este cliente.";
    }
    return "";
  }

  function setCantidad(id: string, cantidad: number) {
    if (cantidad < 1) {
      if (!puedeSacarLinea()) return;
      const actual = lineas.find((l) => l.id === id);
      const producto = porId.get(id);
      setLineas((prev) => prev.filter((l) => l.id !== id));
      if (actual && producto) {
        anotarBorrado(`Sacó ${actual.cantidad} de ${nombreVitrina(producto.nombre)} (${producto.codigo}) de la venta.`);
      }
      return;
    }
    setLineas((prev) => {
      const p = porId.get(id);
      if (!permitirVentaSinStock && p?.stock != null && cantidad > p.stock) {
        setMensaje({ error: `Quedan ${p.stock} de ${nombreVitrina(p.nombre)}.` });
        return prev;
      }
      return prev.map((l) => (l.id === id ? { ...l, cantidad } : l));
    });
  }

  function buscarCodigo(valor: string) {
    const q = valor.trim().toLowerCase();
    if (!q) return;
    const exacto =
      productos.find((item) => item.codigo.toLowerCase() === q) ??
      productos.find((item) =>
        (item.codigosBarra ?? []).some((codigo) => codigo.toLowerCase() === q),
      );
    const p =
      exacto ??
      productos.find((item) => item.nombre.toLowerCase().includes(q));
    if (!p) {
      setMensaje({ error: "No hay un producto con ese código." });
      return;
    }
    if (!p.mostrarEnCaja) {
      setMensaje({ error: "Ese producto no está habilitado en caja." });
      return;
    }
    if (p.seccion !== seccion) {
      setSeccion(p.seccion);
      setPagina(0);
    }
    agregar(p.id);
    setCodigo("");
    codigoRef.current?.focus();
  }

  function datosVenta(extra: {
    cliente: string;
    email?: string;
    telefono?: string;
    clienteId?: string;
    documento?: string;
    formaPago?: PagoCierre;
  }) {
    const data = new FormData();
    data.set("cliente", extra.cliente);
    data.set("email", extra.email ?? "");
    data.set("telefono", extra.telefono ?? "");
    data.set("clienteId", extra.clienteId ?? "");
    data.set("documento", extra.documento || clienteVenta?.documento || "");
    data.set("empleadoId", empleadoTurno?.id ?? cajaUsuarioId);
    if (extra.formaPago) data.set("formaPago", extra.formaPago);
    data.set(
      "lineas",
      JSON.stringify(
        lineas.map((l) => ({
          productoId: l.id,
          cantidad: l.cantidad,
          precio: precioDeLinea(l, precioEnvio),
        })),
      ),
    );
    if (pedidoWebId) data.set("pedidoWebId", pedidoWebId);
    return data;
  }

  function soltarPedidoWeb() {
    setPedidoWeb(null);
    limpiarPedidoEnCaja();
  }

  function fijarPrecio(id: string, valor: string) {
    if (pedidoWebId) return;
    const precio = Number(digitosMonto(valor)) || 0;
    setLineas((prev) => prev.map((l) => (l.id === id ? { ...l, precio } : l)));
  }

  function detalleActual() {
    return lineas.map((l) => {
      if (l.id === ID_LINEA_ENVIO) {
        const precio = precioDeLinea(l, precioEnvio);
        return {
          codigo: "ENVIO",
          nombre: etiquetaCostoEnvio(precio),
          cantidad: 1,
          precio,
        };
      }
      const p = porId.get(l.id);
      return {
        codigo: p?.codigo ?? "",
        nombre: p?.nombre ?? "Producto",
        cantidad: l.cantidad,
        precio: precioDeLinea(l, precioEnvio),
      };
    });
  }

  function generarPresupuesto() {
    if (!clienteVenta || lineas.length === 0 || pending) return;
    start(async () => {
      const res = await fetch("/caja/presupuesto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cliente: nombreVisible(clienteVenta),
          telefono: clienteVenta.telefono,
          email: clienteVenta.email,
          descuento: clienteVenta.descuento,
          lineas: detalleActual(),
        }),
      });
      if (!res.ok) {
        const texto = await res.text();
        setMensaje({ error: texto || "No se pudo armar el presupuesto." });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `presupuesto-${nombreVisible(clienteVenta).replace(/\s+/g, "-")}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      setMensaje({ ok: "📄 Presupuesto PDF generado." });
    });
  }

  function alternarEnvio() {
    setLineas((prev) =>
      prev.some((l) => l.id === ID_LINEA_ENVIO)
        ? prev.filter((l) => l.id !== ID_LINEA_ENVIO)
        : [...prev, { id: ID_LINEA_ENVIO, cantidad: 1 }],
    );
  }

  function seguirVendiendo(comp: ComprobanteCaja) {
    setLineas([]);
    soltarPedidoWeb();
    setCliente("Cliente genérico");
    setClienteVenta(null);
    setComprobante(null);
    setMensaje(null);
    setCartel(comp);
    setVista("venta");
  }

  function cerrarCobrando(datos: {
    cliente: string;
    formaPago: PagoCierre;
    email: string;
    clienteId?: string;
    efectivoMixto?: number;
    transferenciaMixto?: number;
    omitirCae?: boolean;
  }) {
    const freno = frenoCobro(datos.clienteId, datos.email);
    if (freno) {
      setMensaje({ error: freno });
      return;
    }
    const snapshot = detalleActual();
    const importe = total;
    const forma =
      datos.efectivoMixto != null
        ? `Efectivo ${formatoPesos(datos.efectivoMixto)} + Electrónico ${formatoPesos(datos.transferenciaMixto ?? 0)}`
        : datos.formaPago;
    setCliente(datos.cliente);
    setMensaje(null);
    start(async () => {
      const data = datosVenta({ ...datos, formaPago: datos.formaPago });
      if (datos.efectivoMixto != null) {
        data.set("efectivoMixto", String(datos.efectivoMixto ?? 0));
        data.set("transferenciaMixto", String(datos.transferenciaMixto ?? 0));
      }
      if (datos.omitirCae) data.set("omitirCae", "1");
      const r = await cobrarVenta(data);
      if (r?.ventaId && r.numero) {
        seguirVendiendo({
          id: r.ventaId,
          numero: r.numero,
          forma,
          cliente: datos.cliente,
          total: importe,
          lineas: snapshot,
          fiscal: r.fiscal,
        });
        router.refresh();
        return;
      }
      setMensaje(r);
    });
  }

  function cerrarEnDeuda(datos: {
    cliente: string;
    email: string;
    telefono: string;
    clienteId?: string;
  }) {
    if (
      !esAdmin &&
      !esFranquiciada(rol) &&
      (empleadoTurno?.reglasEmpleado?.impedirGenerarDeuda ||
        empleadoTurno?.reglasEmpleado?.impedirCobrarDeudas ||
        !permisos.includes("generarDeuda"))
    ) {
      setMensaje({ error: "No podés generar ventas en deuda." });
      return;
    }
    const freno = frenoCobro(datos.clienteId, datos.email);
    if (freno) {
      setMensaje({ error: freno });
      return;
    }
    const snapshot = detalleActual();
    const importe = total;
    setCliente(datos.cliente);
    setMensaje(null);
    start(async () => {
      const r = await generarDeudaVenta(datosVenta(datos));
      if (r?.ventaId && r.numero) {
        seguirVendiendo({
          id: r.ventaId,
          numero: r.numero,
          forma: "deuda",
          cliente: datos.cliente,
          total: importe,
          lineas: snapshot,
          fiscal: r.fiscal,
        });
        router.refresh();
        return;
      }
      setMensaje(r);
    });
  }

  function irMenu() {
    setVista("inicio");
    if (typeof window !== "undefined" && window.location.search) {
      router.replace("/caja");
    }
  }

  function pedirAperturaSiFalta() {
    if (!(arqueo.exigir || debeControlCaja) || cajaAbiertaPorMi) return false;
    setCambioUsuarioPendiente(cajaAbiertaPorOtro);
    setTurno("apertura");
    setMensaje({
      error: cajaAbiertaPorOtro
        ? `La caja quedó abierta por ${empleadoCajaAbierta}. Contá el efectivo encontrado para vender.`
        : "Para entrar a caja tenés que contar los billetes y abrir el turno.",
    });
    return true;
  }

  function abrirVenta(nueva: boolean) {
    if (nueva) {
      setLineas([]);
      soltarPedidoWeb();
      setCliente("Cliente genérico");
      setClienteVenta(null);
      setComprobante(null);
      setCartel(null);
    }
    setMensaje(null);
    setVista("venta");
    // Obligatorio al entrar a vender; en el menú se puede trabajar sin abrir.
    pedirAperturaSiFalta();
  }

  function guardarRetiro() {
    const data = new FormData();
    data.set("empleadoId", empleadoTurno?.id ?? cajaUsuarioId);
    data.set("concepto", conceptoRetiro);
    data.set("rubro", rubroRetiro);
    data.set("monto", montoRetiro);
    start(async () => {
      const r = await registrarRetiroCaja(data);
      setMensaje(r);
      if (r?.ok) {
        setConceptoRetiro("");
        setRubroRetiro("Varios");
        setMontoRetiro("");
        setRetiroAbierto(false);
        router.refresh();
      }
    });
  }

  const empleadoRef = useRef(empleadoTurno);
  empleadoRef.current = empleadoTurno;

  useEffect(() => {
    function tomar(data: CargaPedidoCaja | null) {
      if (!data?.pedidoId) return;
      const nuevas: Linea[] = [];
      const faltan: string[] = [];
      for (const linea of data.lineas) {
        const precio =
          typeof linea.precio === "number" && Number.isFinite(linea.precio)
            ? Math.max(0, Math.round(linea.precio))
            : undefined;
        if (String(linea.codigo).toUpperCase() === "ENVIO") {
          nuevas.push({ id: ID_LINEA_ENVIO, cantidad: 1, ...(precio !== undefined ? { precio } : {}) });
          continue;
        }
        const producto = productos.find((p) => p.codigo.toLowerCase() === String(linea.codigo).toLowerCase());
        if (!producto) faltan.push(linea.codigo || "sin código");
        else {
          nuevas.push({
            id: producto.id,
            cantidad: Math.max(1, Math.round(linea.cantidad) || 1),
            ...(precio !== undefined ? { precio } : {}),
          });
        }
      }
      if (nuevas.length === 0) {
        setMensaje({ error: "Ese pedido no tiene productos que estén en la caja." });
        return;
      }
      setLineas(nuevas);
      setPedidoWeb(data);
      setComprobante(null);
      const persona = personas.find(
        (p) => data.email && p.email.toLowerCase() === data.email.toLowerCase(),
      );
      if (persona) {
        setClienteVenta(persona);
        setCliente(nombreVisible(persona));
      } else {
        setClienteVenta(null);
        setCliente(data.cliente || "Cliente genérico");
      }
      setMensaje(
        faltan.length
          ? { error: `Cargamos el pedido ${data.numero}. No están en la caja: ${faltan.join(", ")}.` }
          : { ok: `Pedido ${data.numero} cargado. Cerrá la venta para marcarlo como enviando.` },
      );
      setVista("venta");
    }
    function onStorage(e: StorageEvent) {
      if (e.key !== clavePedidoCaja(alcanceCaja) || !e.newValue) return;
      try {
        tomar(JSON.parse(e.newValue) as CargaPedidoCaja);
      } catch {
        /* pedido ilegible */
      }
    }
    window.addEventListener("storage", onStorage);
    let canal: BroadcastChannel | null = null;
    try {
      canal = new BroadcastChannel(CANAL_CAJA_PEDIDO);
      canal.onmessage = (evento) => {
        if (alcanceCaja !== "central") return;
        tomar(evento.data as CargaPedidoCaja);
      };
    } catch {
      /* este navegador no tiene BroadcastChannel */
    }
    tomar(leerPedidoEnCaja(alcanceCaja));
    return () => {
      window.removeEventListener("storage", onStorage);
      canal?.close();
    };
  }, [productos, personas, alcanceCaja]);

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
      {!buscarProductos && <PantallaCarga activo={pending} />}
      <AdminAlarma
        inicial={alertasIniciales}
        enCaja
        onPedidos={esAdmin ? () => setVista("pedidos") : undefined}
      />
      {pedidoWebId && (
        <p className="shrink-0 bg-amber-100 px-4 py-2 text-sm font-bold text-amber-950">
          Pedido web {pedidoWebNumero || ""} cargado. Los precios quedan los del pedido. Al cobrarlo pasa a enviando y, 30 minutos después, a entregado.
        </p>
      )}
      <header className={`${caja.header} shrink-0 ${enOperador ? "!bg-[#090d1f]" : ""}`}>
        <a
          href={SITE_CATALOG_URL}
          target="_blank"
          rel="noreferrer"
          className={`${caja.marca} rounded-lg outline-offset-4 hover:underline`}
        >
          {BRAND_NAME}
        </a>
        <p className={`text-xs font-bold uppercase tracking-[0.18em] ${enOperador ? "text-cyan-300" : "text-white/60"}`}>
          {enOperador ? "Operador" : "Caja"} · beta {APP_VERSION}
        </p>
        <p className={caja.reloj}>{reloj || " "}</p>
        <p className={`${caja.meta} capitalize`}>{fecha}</p>
        <p className={caja.meta}>
          Última factura sin CAE: <span className={caja.metaFuerte}>{ultimaFactura || "—"}</span>
        </p>
        <p className={caja.meta}>
          Última FC con CAE: <span className={caja.metaFuerte}>{ultimaFacturaCae || "—"}</span>
        </p>
        {vista === "venta" && (
          <>
            <button
              type="button"
              onClick={() => abrirVenta(true)}
              className={caja.botonHeaderPrimario}
            >
              🛒 Nueva venta
            </button>
            <button
              type="button"
              onClick={() => setUltimasModo("devolucion")}
              className="rounded-xl bg-cape px-3 py-2 text-sm font-bold text-white transition hover:brightness-110"
            >
              ↩️ Devolución
            </button>
            <button
              type="button"
              onClick={() => setUltimasModo("reimprimir")}
              className={caja.botonHeader}
            >
              🖨️ Reimprimir
            </button>
          </>
        )}
        <p className={caja.meta}>
          <span className={caja.metaFuerte}>
            {(empleadoTurno ? nombreVisible(empleadoTurno) : empleado)
              .replace(/Leyla/gi, "Leila")
              .replace(/\bFranquiciad[oa]\s+/gi, "")
              .trim()}
          </span>
        </p>
        <p className={caja.meta}>
          Hoy {formatoPesos(totalMioHoy)} · {ventasMiasHoy.length} ventas
        </p>
        {rol !== "operador" && cajaAbiertaPorMi && (
          <button
            type="button"
            className={caja.botonHeader}
            onClick={() => setTurno("cierre")}
          >
            Cerrar caja
          </button>
        )}
        <div className="ml-auto flex gap-2">
          {esCentral && rol !== "operador" && (
            <button
              type="button"
              onClick={() => cambiarModoOperador(!modoOperador)}
              className={modoOperador ? caja.botonHeader : "rounded-xl bg-cyan-400 px-3 py-2 text-sm font-black text-slate-950 transition hover:bg-cyan-300"}
            >
              {modoOperador ? "Ir a caja del local" : "Operador central"}
            </button>
          )}
          <button type="button" onClick={irMenu} className={caja.botonHeader}>
            Menú
          </button>
          <form action={salir}>
            <button type="submit" className={caja.botonHeader}>
              Salir
            </button>
          </form>
        </div>
      </header>

      {mensaje?.error && <p className={caja.avisoError}>{mensaje.error}</p>}
      {mensaje?.ok && <p className={caja.avisoOk}>{mensaje.ok}</p>}

      {vista === "inicio" && (
        <div className="min-h-0 flex-1 overflow-auto">
        <MenuCaja
          esAdmin={esAdmin}
          rol={enOperador ? "operador" : rol}
          permisos={permisos}
          onVenta={() => abrirVenta(false)}
          onListados={() => setVista("listados")}
          onStock={() => setVista("stock")}
          onClientes={() => setVista("clientes")}
          onProductos={() => setVista("productos")}
          onMantenimiento={() => setVista("mantenimiento")}
          onReposicion={!esCentral && esUsuarioLocal(rol) ? () => setVista("reposicion") : undefined}
          pedidosNuevos={pedidosNuevos}
          onFranquicias={esSuper || rol === "operador" ? () => setVista("franquicias") : undefined}
          onIncidencias={
            esAdmin || esFranquiciada(rol) || permisos.includes("incidencias")
              ? () => setVista("incidencias")
              : undefined
          }
          onPedidos={esFranquiciada(rol) ? undefined : () => setVista("pedidos")}
          onProveedores={enOperador ? () => setVista("proveedores") : undefined}
          onCompras={enOperador ? () => setVista("compras") : undefined}
          onMargenes={esCentral ? () => setVista("margenes") : undefined}
          onPrecios={enOperador ? () => setVista("precios") : undefined}
          onPedidosFranquicia={esCentral ? () => setVista("pedidosFranquicia") : undefined}
          onEmpleados={
            esFranquiciada(rol) || permisos.includes("empleados") ? () => setVista("empleados") : undefined
          }
          onExtracciones={esFranquiciada(rol) || Boolean(franquiciaId) || rol === "caja" || esAdmin ? () => setVista("extracciones") : undefined}
          onHistorialCaja={
            esAdmin || rol === "operador" || esFranquiciada(rol) || permisos.includes("historialCaja")
              ? () => setVista("historialCaja")
              : undefined
          }
          cajaAbierta={cajaAbierta}
          cajaAbiertaPorMi={cajaAbiertaPorMi}
          empleadoCajaAbierta={empleadoCajaAbierta}
          onDeudas={
            esAdmin ||
            esFranquiciada(rol) ||
            rol === "caja" ||
            permisos.includes("deudas") ||
            Boolean(franquiciaId)
              ? () => {
                  setDeudaAbierta(null);
                  setVista("deudas");
                }
              : undefined
          }
        />
        </div>
      )}

      {vista === "venta" && (
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(18.5rem,26rem)]">
          <section className="flex min-h-0 flex-col">
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <CajaBuscarCliente
              personas={personas}
              deudas={deudas}
              compras={compras}
              cliente={clienteVenta}
              autoFocus
              esAdmin={esAdmin}
              tasasCuota={tasasCuota}
              moraCredito={moraCredito}
              moraCuenta={moraCuenta}
              plazoGeneral={plazoCuenta}
              puedeCobrarDeudas={puedeCobrarDeudasAhora}
              onAbrirDeudas={(clienteId) => {
                setDeudaAbierta(clienteId ?? null);
                setVista("deudas");
              }}
              onElegir={(persona) => {
                setClienteVenta(persona);
                setCliente(persona ? nombreVisible(persona) : "Cliente genérico");
              }}
            />
            <p className={caja.kicker}>Secciones</p>
            <div className="mt-2 flex gap-2 overflow-x-auto pb-2">
              {rubros.map((r) => (
                <button
                  key={r.clave}
                  type="button"
                  onClick={() => {
                    setSeccion(r.clave);
                    setPagina(0);
                  }}
                  className={`${caja.chip} ${seccion === r.clave ? caja.chipActivo : caja.chipIdle}`}
                >
                  {r.etiqueta}
                </button>
              ))}
            </div>

            <div className="mt-4 flex items-center justify-between gap-2">
              <p className="text-lg">
                Productos de{" "}
                <span className="font-display text-xl font-bold">{etiqueta[seccion] ?? "sección"}</span>
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className={caja.pager}
                  onClick={() => setPagina((n) => Math.max(0, n - 1))}
                  aria-label="Productos anteriores"
                >
                  ‹
                </button>
                <span className="text-sm font-bold">
                  {pagina + 1}/{paginas}
                </span>
                <button
                  type="button"
                  className={caja.pager}
                  onClick={() => setPagina((n) => Math.min(paginas - 1, n + 1))}
                  aria-label="Productos siguientes"
                >
                  ›
                </button>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
              {visibles.map((p) => {
                const agotado = p.stock === 0;
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={(!permitirVentaSinStock && agotado) || pending}
                    onClick={() => agregar(p.id)}
                    className={caja.producto}
                  >
                    <span className="line-clamp-3 text-sm font-bold leading-tight">
                      {nombreVitrina(p.nombre)}
                    </span>
                    <span>
                      <span className={caja.precio}>{formatoPesos(p.precio)}</span>
                      <span className="mt-1 block text-[11px] font-semibold text-neutral-500">
                        {!mostrarStockEnCaja || p.stock == null
                          ? `Cód. ${p.codigo}`
                          : agotado
                            ? "Sin stock"
                            : `Stock ${p.stock}`}
                      </span>
                    </span>
                  </button>
                );
              })}
              {visibles.length === 0 && (
                <p className="col-span-full text-sm">No hay productos en esta sección.</p>
              )}
            </div>
            </div>
            {retiroAbierto && (
              <div className="shrink-0 border-t border-neutral-200 bg-amber-50 px-4 py-3">
                <p className="text-sm font-black">Extracción de caja</p>
                <div className="mt-2 grid gap-2 sm:grid-cols-[10rem_1fr_10rem_auto]">
                  <select value={rubroRetiro} onChange={(e) => setRubroRetiro(e.target.value)} className={caja.campo}>
                    {RUBROS_EXTRACCION.map((rubro) => (
                      <option key={rubro} value={rubro}>
                        {rubro}
                      </option>
                    ))}
                  </select>
                  <input
                    value={conceptoRetiro}
                    onChange={(e) => setConceptoRetiro(e.target.value)}
                    placeholder="Detalle, por ejemplo factura o nombre"
                    className={caja.campo}
                  />
                  <input
                    inputMode="numeric"
                    value={textoMonto(montoRetiro)}
                    onChange={(e) => setMontoRetiro(digitosMonto(e.target.value))}
                    placeholder="$0"
                    className={caja.campo}
                  />
                  <button type="button" disabled={pending} className={caja.primario} onClick={guardarRetiro}>
                    Registrar
                  </button>
                </div>
                <ul className="mt-2 max-h-24 space-y-1 overflow-auto text-xs">
                  {retiros.filter((retiro) => diaArgentina(new Date(retiro.creadoEn)) === diaArgentina()).length === 0 && (
                    <li className="text-neutral-600">Hoy no hay extracciones.</li>
                  )}
                  {retiros
                    .filter((retiro) => diaArgentina(new Date(retiro.creadoEn)) === diaArgentina())
                    .map((retiro) => (
                    <li key={retiro.id}>
                      {fechaHoraVenta(retiro.creadoEn).hora} · {retiro.rubro || "Varios"} · {retiro.concepto} · {formatoPesos(retiro.monto)} · {retiro.empleado}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <form
              className="flex shrink-0 items-end gap-2 border-t border-neutral-200 bg-white p-3"
              onSubmit={(e) => {
                e.preventDefault();
                buscarCodigo(codigo);
              }}
            >
              <label className="min-w-0 flex-1 text-sm font-bold">
                Escanear
                <input
                  ref={codigoRef}
                  value={codigo}
                  onChange={(e) => setCodigo(e.target.value)}
                  placeholder="Código de barras, código o nombre"
                  className={`${caja.campo} mt-1`}
                />
              </label>
              <button type="submit" className={caja.primario}>
                ➕ Agregar
              </button>
              <button type="button" className={caja.boton} onClick={() => setBuscarProductos(true)}>
                🔍 Buscar F4
              </button>
              <button type="button" className={caja.boton} onClick={alternarEnvio}>
                {llevaEnvio ? "🚫 Quitar envío" : "🚚 Envío"}
              </button>
              <button
                type="button"
                className={caja.boton}
                onClick={() => setRetiroAbierto((abierto) => !abierto)}
              >
                Extracción
              </button>
              <button
                type="button"
                className={`${caja.boton} border-cape/30 text-cape`}
                onClick={() => setUltimasModo("devolucion")}
              >
                ↩️ Devolución
              </button>
            </form>
          </section>

          <aside className="flex min-h-0 flex-col border-l border-neutral-200 bg-white">
            <div className="shrink-0 border-b border-neutral-100 bg-movipack-deep px-4 py-3 text-right text-white">
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-confetti">Venta actual</p>
              <p className="font-display text-5xl font-bold leading-none">
                {formatoPesos(total)}
              </p>
              <p className="text-sm text-white/70">{unidades} artículos</p>
            </div>
            <div className={`${GRILLA_TICKET} border-b border-neutral-100 px-3 py-2 text-[11px] font-bold uppercase tracking-wide text-neutral-500`}>
              <span>Detalle de venta</span>
              <span className="text-right">Precio</span>
              <span className="text-right">Cant.</span>
              <span className="text-right">Total</span>
            </div>
            <ul className="min-h-0 flex-1 overflow-y-auto">
              {lineas.length === 0 && (
                <li className="px-3 py-6 text-center text-sm text-neutral-600">
                  Tocá un producto para armar la venta.
                </li>
              )}
              {lineas.map((l) => {
                if (l.id === ID_LINEA_ENVIO) {
                  return (
                    <li
                      key={l.id}
                      className={`${GRILLA_TICKET} border-b border-neutral-100 px-3 py-2 text-sm`}
                    >
                      <div className="min-w-0">
                        <p className="truncate font-bold">{etiquetaCostoEnvio(precioDeLinea(l, precioEnvio))}</p>
                        <p className="text-[11px] text-neutral-500">Cód. ENVIO</p>
                      </div>
                      <PrecioTicket
                        valor={precioDeLinea(l, precioEnvio)}
                        bloqueado={Boolean(pedidoWebId)}
                        onChange={(valor) => fijarPrecio(l.id, valor)}
                      />
                      <span className="flex items-center justify-end gap-0.5">
                        <button
                          type="button"
                          className="h-7 w-7 rounded-lg border border-neutral-200 font-bold hover:border-movipack hover:text-movipack"
                          onClick={() => setLineas((prev) => prev.filter((item) => item.id !== ID_LINEA_ENVIO))}
                        >
                          −
                        </button>
                        <span className="w-5 text-center font-bold">1</span>
                      </span>
                      <span className="text-right font-bold">{formatoPesos(precioDeLinea(l, precioEnvio))}</span>
                    </li>
                  );
                }
                const p = porId.get(l.id);
                if (!p) return null;
                return (
                  <li
                    key={l.id}
                    className={`${GRILLA_TICKET} border-b border-neutral-100 px-3 py-2 text-sm`}
                  >
                    <div className="min-w-0">
                      <p className="truncate font-bold">{nombreVitrina(p.nombre)}</p>
                      <p className="text-[11px] text-neutral-500">
                        Cód. {p.codigo}
                        {mostrarStockEnCaja && p.stock != null ? ` · Quedan ${p.stock - l.cantidad}` : ""}
                      </p>
                    </div>
                    <PrecioTicket
                      valor={precioDeLinea(l, precioEnvio)}
                      bloqueado={Boolean(pedidoWebId)}
                      onChange={(valor) => fijarPrecio(l.id, valor)}
                    />
                    <span className="flex items-center justify-end gap-0.5">
                      <button
                        type="button"
                        className="h-7 w-7 rounded-lg border border-neutral-200 font-bold hover:border-movipack hover:text-movipack"
                        onClick={() => setCantidad(l.id, l.cantidad - 1)}
                      >
                        −
                      </button>
                      <span className="w-5 text-center font-bold">{l.cantidad}</span>
                      <button
                        type="button"
                        className="h-7 w-7 rounded-lg border border-neutral-200 font-bold hover:border-movipack hover:text-movipack"
                        onClick={() => setCantidad(l.id, l.cantidad + 1)}
                      >
                        +
                      </button>
                    </span>
                    <span className="text-right font-bold">
                      {formatoPesos(precioDeLinea(l, precioEnvio) * l.cantidad)}
                    </span>
                  </li>
                );
              })}
            </ul>

            <p className="shrink-0 px-4 pt-3 text-sm font-semibold text-neutral-600">
              Cliente: <span className="text-foreground">{clienteVenta ? nombreVisible(clienteVenta) : cliente}</span>
              {descuentoVenta > 0 ? ` · descuento ${descuentoVenta}%` : ""}
            </p>
            {(() => {
              if (!clienteVenta) return null;
              const d =
                deudas.find((x) => x.clienteId && x.clienteId === clienteVenta.id) ??
                deudas.find((x) => x.email.trim().toLowerCase() === clienteVenta.email.trim().toLowerCase());
              if (!d || d.debe <= 0) return null;
              return (
                <div className="mx-4 mt-2 shrink-0 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs">
                  <p className="font-black text-red-900">Deuda {formatoPesos(d.debe + (d.interes || 0))}</p>
                  <div className="mt-1 flex flex-wrap gap-2">
                    {puedeCobrarDeudasAhora && d.clienteId && (
                      <button
                        type="button"
                        className="font-bold text-movipack underline"
                        onClick={() => setCobroRapido(d)}
                      >
                        Cobrar / imputar
                      </button>
                    )}
                    {puedeCobrarDeudasAhora && (
                      <button
                        type="button"
                        className="font-bold text-neutral-700 underline"
                        onClick={() => {
                          setDeudaAbierta(d.clienteId ?? null);
                          setVista("deudas");
                        }}
                      >
                        Ver panel
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}

            <div className="m-3 shrink-0 space-y-2 rounded-2xl bg-confetti/20 px-3 py-3 text-center">
              <p className={caja.kicker}>Última venta</p>
              <p className="mt-1 font-display text-3xl font-bold text-movipack">
                {ultima ? formatoPesos(ultima.total) : formatoPesos(0)}
              </p>
              <p className="mt-1 text-sm font-semibold">
                {ultima ? etiquetaFormaPago(ultima.formaPago) : "Contado"}
              </p>
              {ultima && (
                <p className="text-xs text-neutral-600">
                  Factura {ultima.numero} · {ultima.cliente}
                </p>
              )}
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className="flex h-12 items-center justify-center rounded-xl bg-cape text-sm font-bold text-white"
                  onClick={() => setUltimasModo("devolucion")}
                >
                  ↩️ Devolución
                </button>
                <button
                  type="button"
                  className="flex h-12 items-center justify-center rounded-xl border border-neutral-300 bg-white text-sm font-bold"
                  onClick={() => setUltimasModo("reimprimir")}
                >
                  🖨️ Reimprimir
                </button>
              </div>
            </div>

            <div className="grid shrink-0 gap-2 p-3 pt-0">
              {clienteVenta && lineas.length > 0 && (
                <button
                  type="button"
                  disabled={pending}
                  className={`${caja.boton} h-12 border-movipack/40 text-movipack`}
                  onClick={generarPresupuesto}
                >
                  📄 Presupuesto PDF
                </button>
              )}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className={caja.boton}
                  onClick={() => {
                    const detalle = lineas
                      .filter((l) => l.id !== ID_LINEA_ENVIO)
                      .map((l) => {
                        const p = porId.get(l.id);
                        return p ? `${l.cantidad} ${nombreVitrina(p.nombre)}` : "";
                      })
                      .filter(Boolean)
                      .join(", ");
                    if (detalle && !puedeSacarLinea()) return;
                    setLineas([]);
                    soltarPedidoWeb();
                    setMensaje(null);
                    if (detalle) anotarBorrado(`Borró la venta: ${detalle}.`);
                  }}
                >
                  🗑️ Borrar
                </button>
                <button
                  type="button"
                  disabled={pending || lineas.length === 0}
                  className={caja.oscuro}
                  onClick={terminarVenta}
                >
                  ✅ Terminar venta F9
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {turno && (
        <CajaArqueo
          tipo={turno}
          billetes={arqueo.billetes.length > 0 ? arqueo.billetes : [100, 200, 500, 1000, 2000, 10000, 20000]}
          ventasContado={resumenTurno.ventasEfectivo}
          ventasTotales={resumenTurno.ventasTotales}
          cantidadVentas={resumenTurno.cantidadVentas}
          ventasPorMedio={resumenTurno.porMedio}
          ventasEmpleado={totalEmpleado}
          apertura={aperturaHoy}
          modoCambioUsuario={cambioUsuarioPendiente && turno === "apertura"}
          empleadoAnterior={empleadoCajaAbierta}
          ventas={ventasTurno.map((v) => ({
            id: v.id,
            numero: v.numero,
            cliente: v.cliente,
            total: v.total,
            formaPago: v.formaPago,
          }))}
          onCerrar={() => {
            setTurno(null);
            // Si canceló la apertura obligatoria, vuelve al menú (ahí no es obligatorio).
            if (turno === "apertura" && !cajaAbiertaPorMi && vista === "venta") {
              setVista("inicio");
              setMensaje(null);
            }
          }}
          onListo={(texto) => {
            setCambioUsuarioPendiente(false);
            setMensaje({ ok: texto });
            router.refresh();
          }}
        />
      )}

      {cobroRapido && cobroRapido.clienteId && (
        <PopupCobroRapidoDeuda
          deuda={cobroRapido}
          clienteId={cobroRapido.clienteId}
          onCerrar={() => setCobroRapido(null)}
          onOk={(texto) => {
            setCobroRapido(null);
            setMensaje({ ok: texto });
            router.refresh();
          }}
        />
      )}

      {ultimasModo && (
        <CajaUltimasVentas
          modo={ultimasModo}
          ventas={historial.length > 0 ? historial : ventas}
          deudas={deudas.map((d) => ({
            nombre: d.nombre,
            tickets: d.tickets.map((t) => ({ numero: t.numero, debe: t.debe })),
          }))}
          onCerrar={() => setUltimasModo(null)}
          onHecho={(r) => {
            setMensaje(r);
            if (r.ok) {
              router.refresh();
            }
          }}
        />
      )}

      {vista === "venta" && buscarProductos && (
        <BuscarProductoVenta
          productos={productos}
          rubros={rubros}
          etiqueta={etiqueta}
          onElegir={agregar}
          onCerrar={() => setBuscarProductos(false)}
        />
      )}

      {vista === "pedidosFranquicia" && esCentral && (
        <div className="min-h-0 flex-1 overflow-auto bg-[#0b1026]">
          <DespachoOperador
            pedidos={pedidosFranquicia}
            productos={productos}
            proveedores={proveedores}
            costos={costosOperador}
            onVolver={() => setVista("inicio")}
            onCostos={() => setVista("margenes")}
          />
        </div>
      )}

      {(vista === "cierre" || vista === "listados" || vista === "stock" || vista === "clientes" || vista === "productos" || vista === "mantenimiento" || vista === "deudas" || vista === "pedidos" || vista === "reposicion" || vista === "franquicias" || vista === "incidencias" || vista === "proveedores" || vista === "compras" || vista === "margenes" || vista === "precios" || vista === "empleados" || vista === "extracciones" || vista === "historialCaja") && (
        <div className="min-h-0 flex-1 overflow-auto">
      {vista === "historialCaja" && (
        <HistorialArqueoCaja
          movimientos={arqueo.movimientos}
          ventas={historial}
          mediosPago={mediosPago}
          onVolver={() => setVista("inicio")}
          onAbrirCierre={cajaAbierta ? () => setTurno("cierre") : undefined}
        />
      )}
      {vista === "cierre" && (
        <CajaCierre
          total={total}
          articulos={unidades}
          lineas={detalleActual()}
          personas={personas}
          clienteInicial={cliente}
          clienteFicha={clienteVenta}
          pedidoWeb={pedidoWeb}
          pending={pending}
          comprobante={comprobante}
          medios={mediosPago}
          deudas={deudas}
          arca={arca}
          impedirDeudas={
            !esAdmin &&
            !esFranquiciada(rol) &&
            (empleadoTurno?.reglasEmpleado?.impedirCobrarDeudas === true ||
              (Boolean(franquiciaId) && !permisos.includes("deudas")))
          }
          ventas={ventasOk.slice(0, 12).map((v) => ({
            id: v.id,
            numero: v.numero,
            creadoEn: v.creadoEn,
            cliente: v.cliente,
            formaPago: v.formaPago,
            total: v.total,
            lineas: v.lineas.map((l) => ({ nombre: l.nombre, cantidad: l.cantidad, precio: l.precio })),
          }))}
          onVolver={() => setVista("venta")}
          onCliente={(persona) => {
            setClienteVenta(persona);
            setCliente(persona ? nombreVisible(persona) : "Cliente genérico");
          }}
          onCobrar={cerrarCobrando}
          onDeuda={cerrarEnDeuda}
          onNueva={() => abrirVenta(true)}
        />
      )}

      {vista === "listados" && (
        <CajaListados
          perfil={enOperador ? "operador" : esCentral ? "local" : "franquicia"}
          costosOperador={esCentral ? costosOperador : undefined}
          productos={productos}
          ventas={historial}
          deudas={deudas}
          comprobantes={comprobantes.map((c) => ({
            numero: c.numero,
            fecha: c.fecha,
            proveedorNombre: c.proveedorNombre,
            origen: c.origen,
            articulos: c.lineas.length,
            total: c.total,
          }))}
          retiros={retiros.map((r) => ({
            creadoEn: r.creadoEn,
            empleado: r.empleado,
            concepto: r.concepto,
            rubro: r.rubro,
            monto: r.monto,
          }))}
          pedidosFranquicia={listadoPedidos}
          pagos={pagosListado}
          entradas={[
            ...comprobantes.flatMap((c) =>
              c.lineas.map((l) => ({
                creadoEn: c.creadoEn || `${c.fecha}T12:00:00-03:00`,
                productoId: l.productoId,
                cantidad: l.cantidad,
              })),
            ),
            ...entradas
              .filter((e) => {
                const dia = e.creadoEn.slice(0, 10);
                return !comprobantes.some(
                  (c) =>
                    (c.creadoEn || c.fecha).slice(0, 10) === dia &&
                    c.lineas.some((l) => l.productoId === e.productoId && l.cantidad === e.cantidad),
                );
              })
              .map((e) => ({
                creadoEn: e.creadoEn,
                productoId: e.productoId,
                cantidad: e.cantidad,
              })),
            ...pedidosFranquicia.flatMap((p) =>
              p.recibidoEn
                ? p.lineas
                    .filter((l) => (l.recibido ?? 0) > 0)
                    .map((l) => ({ creadoEn: p.recibidoEn as string, productoId: l.productoId, cantidad: l.recibido ?? 0 }))
                : [],
            ),
            ...regularizaciones.map((r) => ({
              creadoEn: r.creadoEn,
              productoId: r.productoId,
              cantidad: r.nuevo - (r.anterior ?? 0),
            })),
          ]}
          etiqueta={etiqueta}
          pending={pending}
          onVolver={() => setVista("inicio")}
          onAnular={(id) => {
            const data = new FormData();
            data.set("id", id);
            start(async () => {
              const r = await anularVenta(data);
              setMensaje(r);
              if (r?.ok) router.refresh();
            });
          }}
        />
      )}

      {vista === "stock" && (
        <CajaDeposito
          modo="stock"
          productos={productos}
          proveedores={esCentral ? proveedores : []}
          esCentral={esCentral}
          pedidosFranquicia={pedidosFranquicia}
          controlInventario={controlInventario}
          puedeControl={esCentral || esFranquiciada(rol)}
          pedidos={pedidosProveedor}
          regularizaciones={regularizaciones}
          entradas={entradas}
          personas={personas}
          esAdmin={esAdmin}
          esSuper={esSuper}
          gestionaEmpleados={esFranquiciada(rol)}
          franquiciaId={franquiciaId}
          etiqueta={etiqueta}
          compras={compras}
          deudas={deudas}
          fichaProductos={fichaProductos}
          fichaRubros={fichaRubros}
          descuentoClienteGenerico={descuentoClienteGenerico}
          recargoWeb={recargoWeb}
          tasasCuota={tasasCuota}
          moraCredito={moraCredito}
          moraCuenta={moraCuenta}
          plazoCuenta={plazoCuenta}
          envio={envio}
          ajustePorSeccion={ajustePorSeccion}
          mediosPago={mediosPago}
          onPedidoCentral={esCentral ? undefined : () => setVista("reposicion")}
          puedeAumentarStock={permisos.includes("aumentoStock")}
          onSalir={() => setVista("inicio")}
        />
      )}

      {vista === "productos" && !esCentral && (
        <ProductosLocal productos={productos} rubros={rubros} onVolver={() => setVista("inicio")} />
      )}

      {(vista === "clientes" || (vista === "productos" && esCentral)) && (
        <CajaDeposito
          modo={vista === "productos" ? "productos" : "clientes"}
          esCentral={esCentral}
          productos={productos}
          proveedores={proveedores}
          pedidos={pedidosProveedor}
          regularizaciones={regularizaciones}
          entradas={entradas}
          personas={personas}
          esAdmin={esAdmin}
          esSuper={esSuper}
          franquiciaId={franquiciaId}
          etiqueta={etiqueta}
          compras={compras}
          deudas={deudas}
          fichaProductos={fichaProductos}
          fichaRubros={fichaRubros}
          descuentoClienteGenerico={descuentoClienteGenerico}
          recargoWeb={recargoWeb}
          tasasCuota={tasasCuota}
          moraCredito={moraCredito}
          moraCuenta={moraCuenta}
          plazoCuenta={plazoCuenta}
          envio={envio}
          ajustePorSeccion={ajustePorSeccion}
          mediosPago={mediosPago}
          sinPrestamos={ajeno}
          puedeCobrarDeudas={puedeCobrarDeudasAhora}
          onSalir={() => setVista("inicio")}
        />
      )}

      {vista === "extracciones" && (
        <section className="mx-auto max-w-3xl px-4 py-6">
          <p className={caja.kicker}>Caja</p>
          <h2 className="font-display text-3xl font-bold">Extracciones</h2>
          <p className="mt-2 text-sm text-neutral-600">
            Anotá los gastos del día. Después los ves mes a mes en Listados → Extracciones / gastos.
          </p>
          <div className="mt-4 grid gap-2 sm:grid-cols-[10rem_1fr_10rem_auto]">
            <select value={rubroRetiro} onChange={(e) => setRubroRetiro(e.target.value)} className={caja.campo}>
              {RUBROS_EXTRACCION.map((rubro) => (
                <option key={rubro} value={rubro}>
                  {rubro}
                </option>
              ))}
            </select>
            <input
              value={conceptoRetiro}
              onChange={(e) => setConceptoRetiro(e.target.value)}
              placeholder="Detalle"
              className={caja.campo}
            />
            <input
              inputMode="numeric"
              value={textoMonto(montoRetiro)}
              onChange={(e) => setMontoRetiro(digitosMonto(e.target.value))}
              placeholder="$0"
              className={caja.campo}
            />
            <button type="button" disabled={pending} className={caja.primario} onClick={guardarRetiro}>
              Registrar
            </button>
          </div>
          <ul className="mt-6 space-y-2 text-sm">
            {retiros.length === 0 && <li className="text-neutral-600">Todavía no hay extracciones.</li>}
            {retiros.slice(0, 40).map((retiro) => (
              <li key={retiro.id} className="rounded-2xl border border-neutral-200 bg-white px-3 py-2">
                <span className="font-bold">{retiro.rubro || "Varios"}</span>
                {" · "}
                {retiro.concepto} · {formatoPesos(retiro.monto)}
                <span className="block text-xs text-neutral-500">
                  {fechaHoraVenta(retiro.creadoEn).dia} {fechaHoraVenta(retiro.creadoEn).hora} · {retiro.empleado}
                </span>
              </li>
            ))}
          </ul>
          <button type="button" className={`${caja.boton} mt-4`} onClick={() => setVista("inicio")}>
            Volver
          </button>
        </section>
      )}

      {(vista === "proveedores" || vista === "compras") && esCentral && (
        <CajaDeposito
          esCentral
          modo={vista === "compras" ? "stock" : "mantenimiento"}
          inicioMant={vista === "proveedores" ? "proveedores" : undefined}
          inicioStock={vista === "compras" ? "pedido" : undefined}
          productos={productos}
          proveedores={proveedores}
          pedidos={pedidosProveedor}
          regularizaciones={regularizaciones}
          entradas={entradas}
          personas={personas}
          esAdmin={esCentral}
          esSuper={false}
          franquiciaId=""
          etiqueta={etiqueta}
          compras={compras}
          deudas={deudas}
          fichaProductos={fichaProductos}
          fichaRubros={fichaRubros}
          descuentoClienteGenerico={descuentoClienteGenerico}
          recargoWeb={recargoWeb}
          tasasCuota={tasasCuota}
          moraCredito={moraCredito}
          moraCuenta={moraCuenta}
          plazoCuenta={plazoCuenta}
          envio={envio}
          ajustePorSeccion={ajustePorSeccion}
          mediosPago={mediosPago}
          onSalir={() => setVista("inicio")}
        />
      )}

      {vista === "margenes" && esCentral && (
        <CostosOperadorPanel
          productos={productos}
          proveedores={proveedores}
          costos={costosOperador}
          etiqueta={etiqueta}
          onVolver={() => setVista("inicio")}
        />
      )}
      {vista === "precios" && (
        <PantallaPrecios productos={productos} margen={margenGanancia} onVolver={() => setVista("inicio")} />
      )}

      {vista === "mantenimiento" && (
        <CajaDeposito
          modo="mantenimiento"
          esCentral={esCentral}
          gestionaEmpleados={
            esFranquiciada(rol) || rol === "operador" || permisos.includes("empleados")
          }
          productos={productos}
          proveedores={proveedores}
          pedidos={pedidosProveedor}
          regularizaciones={regularizaciones}
          entradas={entradas}
          personas={personas}
          esAdmin={esAdmin || rol === "operador"}
          esSuper={esSuper || rol === "operador"}
          franquiciaId={franquiciaId}
          etiqueta={etiqueta}
          compras={compras}
          deudas={deudas}
          fichaProductos={fichaProductos}
          fichaRubros={fichaRubros}
          descuentoClienteGenerico={descuentoClienteGenerico}
          recargoWeb={recargoWeb}
          tasasCuota={tasasCuota}
          moraCredito={moraCredito}
          moraCuenta={moraCuenta}
          plazoCuenta={plazoCuenta}
          envio={envio}
          ajustePorSeccion={ajustePorSeccion}
          mediosPago={mediosPago}
          arca={arca}
          permitirVentaSinStock={permitirVentaSinStock}
          mostrarStockEnCaja={mostrarStockEnCaja}
          exigirArqueo={arqueo.exigir}
          billetesArqueo={arqueo.billetes}
          franquicias={franquicias}
          aumentoPorLocal={aumentoPorLocal}
          pedidosFranquicia={pedidosFranquicia}
          onSalir={() => setVista("inicio")}
        />
      )}

      {vista === "empleados" && (
        <CajaDeposito
          modo="mantenimiento"
          inicioMant="empleados"
          gestionaEmpleados
          productos={productos}
          proveedores={[]}
          pedidos={pedidosProveedor}
          regularizaciones={regularizaciones}
          entradas={entradas}
          personas={personas}
          esAdmin={false}
          esSuper={false}
          franquiciaId={franquiciaId}
          etiqueta={etiqueta}
          compras={compras}
          deudas={deudas}
          fichaProductos={fichaProductos}
          fichaRubros={fichaRubros}
          descuentoClienteGenerico={descuentoClienteGenerico}
          recargoWeb={recargoWeb}
          tasasCuota={tasasCuota}
          moraCredito={moraCredito}
          moraCuenta={moraCuenta}
          plazoCuenta={plazoCuenta}
          envio={envio}
          ajustePorSeccion={ajustePorSeccion}
          mediosPago={mediosPago}
          onSalir={() => setVista("inicio")}
        />
      )}

      {vista === "reposicion" && (
        <PedidoFranquiciaPanel
          productos={productos}
          etiqueta={etiqueta}
          pedidos={pedidosFranquicia}
          onVolver={() => setVista(permisos.includes("stock") ? "stock" : "inicio")}
        />
      )}

      {vista === "franquicias" && (
        <AdminFranquicias
          pedidos={pedidosFranquicia}
          locales={franquicias}
          aumentoPorLocal={aumentoPorLocal}
          onVolver={() => setVista("inicio")}
          onPedidos={() => setVista("pedidosFranquicia")}
        />
      )}

      {vista === "incidencias" && (
        <PanelIncidencias incidencias={incidencias} onVolver={() => setVista("inicio")} />
      )}

      {vista === "pedidos" && (
        <section className="flex h-full min-h-0 flex-col">
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-neutral-200 bg-white px-4 py-3">
            <div>
              <h2 className="font-display text-2xl font-bold leading-none">Pedidos</h2>
              <p className="mt-1 text-xs font-semibold text-neutral-500">
                Mercadería de la web, crédito y saldo
              </p>
            </div>
            <button type="button" className={caja.boton} onClick={irMenu}>
              Menú
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-auto px-4 py-3">
            <AdminPedidosPanel pedidos={pedidosWeb} creditos={creditos} />
          </div>
        </section>
      )}

      {vista === "deudas" && (
        <div ref={panelDeudas} className="min-h-0 flex-1 overflow-auto px-4 py-3">
          <CajaDeudasPanel
            resumenes={fichas}
            ventas={[...historial, ...ventas].filter(
              (v, i, arr) => arr.findIndex((x) => x.id === v.id) === i,
            )}
            puedeCobrar={puedeCobrarDeudasAhora}
            clienteInicialId={deudaAbierta}
            onVolver={() => {
              setDeudaAbierta(null);
              setVista("inicio");
            }}
          />
        </div>
      )}
        </div>
      )}

      {cartel && (
        <div className="pointer-events-none fixed bottom-4 right-4 z-50 w-[min(22rem,calc(100vw-1.5rem))]">
          <div
            className={`pointer-events-auto rounded-2xl border px-4 py-3 shadow-2xl shadow-black/25 ${
              cartel.fiscal?.cae
                ? "border-emerald-200 bg-white"
                : cartel.fiscal?.error
                  ? "border-red-200 bg-white"
                  : "border-amber-200 bg-white"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-movipack">
                  {cartel.fiscal?.cae
                    ? "CAE autorizado"
                    : cartel.fiscal?.error
                      ? "CAE no autorizado"
                      : "Cerrando CAE"}
                </p>
                <p className="font-display text-xl font-bold text-neutral-900">
                  Factura {cartel.numero} · {formatoPesos(cartel.total)}
                </p>
                <p className="text-sm font-semibold text-neutral-600">
                  {cartel.cliente} · {etiquetaFormaPago(cartel.forma)}
                </p>
                {cartel.fiscal?.cae ? (
                  <p className="mt-1 text-xs font-semibold text-emerald-800">
                    CAE {cartel.fiscal.cae}
                    {cartel.fiscal.numeroTxt ? ` · ${cartel.fiscal.numeroTxt}` : ""}
                    {cartel.fiscal.caeVto ? ` · vence ${fechaCaeTxt(cartel.fiscal.caeVto)}` : ""}
                  </p>
                ) : (
                  <p className="mt-1 text-xs font-semibold text-neutral-600">
                    {cartel.fiscal?.error
                      ? `Ticket interno: ${cartel.fiscal.error}`
                      : "La venta ya está en caja. El CAE de esta factura se cierra solo."}
                  </p>
                )}
              </div>
              <button type="button" className="text-xs font-bold text-movipack" onClick={() => setCartel(null)}>
                Cerrar
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-3 text-xs font-bold">
              <a href={`/caja/comprobante/${cartel.id}?formato=ticket`} className="text-movipack underline">
                Ticket
              </a>
              <a href={`/caja/comprobante/${cartel.id}?formato=a4`} className="text-movipack underline">
                Factura A4
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PantallaCarga({ activo }: { activo: boolean }) {
  const [pct, setPct] = useState(8);
  useEffect(() => {
    if (!activo) return;
    setPct(8);
    const id = window.setInterval(() => {
      setPct((n) => (n >= 92 ? n : Math.min(92, n + Math.max(1, Math.round((92 - n) / 6)))));
    }, 160);
    return () => window.clearInterval(id);
  }, [activo]);
  if (!activo) return null;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/45 p-4">
      <div className="w-full max-w-sm rounded-3xl bg-white px-6 py-7 text-center shadow-2xl">
        <p className="font-display text-5xl font-bold text-movipack">{pct}%</p>
        <p className="mt-1 text-sm font-bold text-neutral-700">Procesando</p>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-neutral-200">
          <div className="h-full rounded-full bg-movipack transition-[width] duration-150" style={{ width: `${pct}%` }} />
        </div>
      </div>
    </div>
  );
}

function PrecioTicket({
  valor,
  bloqueado,
  onChange,
}: {
  valor: number;
  bloqueado: boolean;
  onChange: (valor: string) => void;
}) {
  if (bloqueado) {
    return <span className="text-right font-semibold">{formatoPesos(valor)}</span>;
  }
  return (
    <input
      inputMode="numeric"
      aria-label="Precio"
      value={textoMonto(valor)}
      onChange={(e) => onChange(e.target.value)}
      className="w-full rounded-lg border border-neutral-200 px-1 py-1 text-right text-sm font-semibold outline-none focus:border-movipack"
    />
  );
}

function BuscarProductoVenta({
  productos,
  rubros,
  etiqueta,
  onElegir,
  onCerrar,
}: {
  productos: ProductoCaja[];
  rubros: { clave: string; etiqueta: string }[];
  etiqueta: Record<string, string>;
  onElegir: (id: string) => void;
  onCerrar: () => void;
}) {
  const [nombre, setNombre] = useState("");
  const [codigo, setCodigo] = useState("");
  const [barras, setBarras] = useState("");
  const [seccion, setSeccion] = useState("");
  const qNombre = nombre.trim().toLowerCase();
  const qCodigo = codigo.trim().toLowerCase();
  const qBarras = barras.trim().toLowerCase();
  const hayFiltro = Boolean(qNombre || qCodigo || qBarras || seccion);
  const lista = useMemo(() => {
    if (!hayFiltro) return [];
    return productos
      .filter((p) => p.mostrarEnCaja)
      .filter((p) => !seccion || p.seccion === seccion)
      .filter(
        (p) =>
          !qNombre ||
          nombreVitrina(p.nombre).toLowerCase().includes(qNombre) ||
          p.nombre.toLowerCase().includes(qNombre),
      )
      .filter((p) => !qCodigo || p.codigo.toLowerCase().includes(qCodigo))
      .filter(
        (p) =>
          !qBarras ||
          (p.codigosBarra ?? []).some((c) => c.toLowerCase().includes(qBarras)),
      )
      .slice(0, 60);
  }, [productos, hayFiltro, seccion, qNombre, qCodigo, qBarras]);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-12">
      <div className={`${caja.popup} max-h-[88dvh] max-w-3xl overflow-hidden`}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className={caja.kicker}>F4 · tiempo real</p>
            <h2 className="font-display text-2xl font-bold">Buscar producto</h2>
          </div>
          <button type="button" className={caja.boton} onClick={onCerrar}>
            Salir
          </button>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <label className="text-sm font-bold">
            Nombre
            <input
              autoFocus
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Escribí el nombre y se filtra al instante"
              className={`${caja.campo} mt-1`}
            />
          </label>
          <label className="text-sm font-bold">
            Código
            <input
              value={codigo}
              onChange={(e) => setCodigo(e.target.value)}
              placeholder="Ej. 95"
              className={`${caja.campo} mt-1`}
            />
          </label>
          <label className="text-sm font-bold">
            Código de barras
            <input
              value={barras}
              onChange={(e) => setBarras(e.target.value)}
              placeholder="EAN / barras"
              className={`${caja.campo} mt-1`}
            />
          </label>
          <label className="text-sm font-bold">
            Sección
            <select
              value={seccion}
              onChange={(e) => setSeccion(e.target.value)}
              className={`${caja.campo} mt-1`}
            >
              <option value="">Todas</option>
              {rubros.map((r) => (
                <option key={r.clave} value={r.clave}>
                  {r.etiqueta}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="mt-2 text-xs font-semibold text-neutral-500">
          {hayFiltro ? `${lista.length} resultado${lista.length === 1 ? "" : "s"}` : "Completá al menos un campo"}
        </p>
        <div className="mt-2 max-h-[48dvh] overflow-y-auto rounded-xl border border-neutral-200 bg-white">
          {!hayFiltro && (
            <p className="px-3 py-6 text-center text-sm text-neutral-600">
              Escribí código, barras, nombre o elegí una sección. La lista se actualiza sola.
            </p>
          )}
          {hayFiltro && lista.length === 0 && (
            <p className="px-3 py-6 text-center text-sm text-neutral-600">No hay productos con ese filtro.</p>
          )}
          {lista.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`${caja.fila} grid w-full grid-cols-[5rem_1fr_auto] items-center gap-2 px-3 py-2.5 text-left text-sm`}
              onClick={() => onElegir(p.id)}
            >
              <span className="font-bold">{p.codigo}</span>
              <span className="min-w-0 truncate">
                {nombreVitrina(p.nombre)}
                <span className="block text-xs text-neutral-500">
                  {etiqueta[p.seccion] ?? p.seccion}
                  {(p.codigosBarra?.length ?? 0) > 0
                    ? ` · ${p.codigosBarra![0]}`
                    : ""}
                </span>
              </span>
              <span className="font-display font-bold text-movipack">{formatoPesos(p.precio)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function MenuCaja({
  esAdmin,
  rol = "",
  permisos,
  onVenta,
  onListados,
  onStock,
  onClientes,
  onProductos,
  onMantenimiento,
  onDeudas,
  onPedidos,
  onReposicion,
  onFranquicias,
  onIncidencias,
  onProveedores,
  onCompras,
  onMargenes,
  pedidosNuevos = 0,
  onPrecios,
  onPedidosFranquicia,
  onEmpleados,
  onExtracciones,
  onHistorialCaja,
  cajaAbierta = false,
  cajaAbiertaPorMi = false,
  empleadoCajaAbierta = "",
}: {
  esAdmin: boolean;
  rol?: string;
  permisos: PermisoCaja[];
  onVenta: () => void;
  onListados: () => void;
  onStock: () => void;
  onClientes: () => void;
  onProductos: () => void;
  onMantenimiento: () => void;
  onDeudas?: () => void;
  onPedidos?: () => void;
  onReposicion?: () => void;
  onFranquicias?: () => void;
  onIncidencias?: () => void;
  onProveedores?: () => void;
  onCompras?: () => void;
  onMargenes?: () => void;
  pedidosNuevos?: number;
  onPrecios?: () => void;
  onPedidosFranquicia?: () => void;
  onEmpleados?: () => void;
  onExtracciones?: () => void;
  onHistorialCaja?: () => void;
  cajaAbierta?: boolean;
  cajaAbiertaPorMi?: boolean;
  empleadoCajaAbierta?: string;
}) {
  const puede = (permiso: PermisoCaja) => permisos.includes(permiso);
  const estadoCajaTexto = !cajaAbierta
    ? "Caja cerrada"
    : cajaAbiertaPorMi
      ? "Caja abierta (tu turno)"
      : `Caja abierta · ${empleadoCajaAbierta || "otro usuario"}`;
  const estadoCajaClase = !cajaAbierta
    ? "border-neutral-300 bg-neutral-100 text-neutral-700"
    : cajaAbiertaPorMi
      ? "border-emerald-300 bg-emerald-50 text-emerald-900"
      : "border-amber-300 bg-amber-50 text-amber-950";
  if (rol === "operador") {
    return (
      <div className="tema-operador w-full">
        <div className="mx-auto grid max-w-5xl items-start gap-6 px-4 py-8 lg:grid-cols-[280px_1fr]">
          <div className="flex min-h-[22rem] flex-col items-center justify-end overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-600 via-indigo-800 to-cyan-700 px-5 pb-8 pt-10 text-center text-white shadow-xl shadow-cyan-500/10">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/recursos/logo.jpg"
              alt={BRAND_NAME}
              className="mb-4 h-28 w-28 rounded-2xl object-cover shadow-lg ring-2 ring-white/70"
            />
            <p className="text-xs font-bold uppercase tracking-[0.22em] text-cyan-200">Operador central</p>
            <p className="mt-2 font-display text-4xl font-bold italic leading-none drop-shadow-sm">{BRAND_NAME}</p>
            <p className="mt-3 text-sm text-white/85">España · Argentina · Garay 1005</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {onPedidosFranquicia && (
              <button
                type="button"
                onClick={onPedidosFranquicia}
                className="flex min-h-[8.5rem] w-full items-center gap-5 rounded-3xl border-2 border-cyan-300 bg-gradient-to-br from-cyan-400 to-indigo-500 px-5 py-5 text-left text-slate-950 shadow-xl shadow-cyan-500/25 transition hover:brightness-110 sm:col-span-2"
              >
                <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-slate-950/15 text-4xl sm:h-20 sm:w-20 sm:text-5xl">🚚</span>
                <span className="min-w-0">
                  <span className="block font-display text-3xl font-bold leading-tight">Pedidos del local</span>
                  <span className="mt-1 block text-sm font-bold sm:text-base">
                    {pedidosNuevos > 0
                      ? `${pedidosNuevos} pedido${pedidosNuevos === 1 ? "" : "s"} nuevo${pedidosNuevos === 1 ? "" : "s"} para despachar`
                      : "Despachá lo que enviás y definí el precio al local"}
                  </span>
                </span>
              </button>
            )}
            {onMargenes && <TarjetaAccion icono={<IconoProducto />} titulo="Costos y recargos" detalle="Mi costo de compra y mi margen" onClick={onMargenes} />}
            {onListados && (
              <TarjetaAccion
                icono={<IconoListado />}
                titulo="Mis listados"
                detalle="Costos, reventa y ganancia"
                onClick={onListados}
              />
            )}
            {onProveedores && <TarjetaAccion icono={<IconoPedido />} titulo="Proveedores" detalle="Catálogo real de proveedores" onClick={onProveedores} />}
            {onCompras && <TarjetaAccion icono={<IconoStock />} titulo="Compras" detalle="Pedidos de compra por proveedor" onClick={onCompras} />}
            {onPrecios && <TarjetaAccion icono={<IconoProducto />} titulo="Precios web" detalle="Precios de venta que ve la tienda" onClick={onPrecios} />}
            {onMantenimiento && <TarjetaAccion icono={<IconoMantenimiento />} titulo="Mantenimiento" detalle="Local, productos, web, ARCA y más" onClick={onMantenimiento} />}
            {onFranquicias && <TarjetaAccion icono={<IconoCliente />} titulo="Otros locales" detalle="Alta, datos y activar o pausar" onClick={onFranquicias} />}
            {onHistorialCaja && (
              <TarjetaAccion
                icono={<IconoListado />}
                titulo="Historial de caja"
                detalle="Aperturas, cierres y desglose por medio de pago"
                onClick={onHistorialCaja}
              />
            )}
          </div>
        </div>
      </div>
    );
  }
  if (esFranquiciada(rol)) {
    return (
      <div className="fondo-local w-full">
        <div className="mx-auto grid max-w-5xl items-start gap-6 px-4 py-8 lg:grid-cols-[280px_1fr]">
          <div className="hero-local flex min-h-[20rem] flex-col items-center justify-end overflow-hidden rounded-3xl px-5 pb-8 pt-10 text-center text-white shadow-xl">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/recursos/logo.jpg"
              alt={BRAND_NAME}
              className="mb-4 h-28 w-28 rounded-2xl object-cover shadow-lg ring-2 ring-white/70"
            />
            <p className="text-xs font-bold uppercase tracking-[0.22em] text-confetti">Leila Heredia</p>
            <p className="mt-2 font-display text-4xl font-bold italic leading-none drop-shadow-sm">{BRAND_NAME}</p>
            <p className="mt-3 text-sm text-white/85">España · Argentina · Garay 1005</p>
          </div>
          <div className="grid gap-3">
            <div className={`rounded-2xl border px-4 py-3 text-sm font-bold ${estadoCajaClase}`}>
              {estadoCajaTexto}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {puede("venta") && <TarjetaAccion icono={<IconoVenta />} titulo="Caja / Ventas" detalle="Cobrar en el local" onClick={onVenta} />}
              {onDeudas && (
                <TarjetaAccion icono={<IconoDeuda />} titulo="Deudas" detalle="Cobrar, imputar y ver comprobantes" onClick={onDeudas} />
              )}
              {puede("stock") && (
                <TarjetaAccion
                  icono={<IconoStock />}
                  titulo="Stock"
                  detalle={
                    permisos.includes("aumentoStock")
                      ? "Aumento de stock, costos, precios y pedidos"
                      : "📦 Pedidos de mercadería al operador"
                  }
                  onClick={onStock}
                />
              )}
              {puede("productos") && (
                <TarjetaAccion
                  icono={<IconoProducto />}
                  titulo="Productos"
                  detalle="Precios de venta e imágenes"
                  onClick={onProductos}
                />
              )}
              {puede("listados") && (
                <TarjetaAccion
                  icono={<IconoListado />}
                  titulo="Listados"
                  detalle="Tus ventas, pedidos al operador y gastos"
                  onClick={onListados}
                />
              )}
              {puede("mantenimiento") && onMantenimiento && (
                <TarjetaAccion
                  icono={<IconoMantenimiento />}
                  titulo="Mantenimiento"
                  detalle="Empleados, clientes y datos del local"
                  onClick={onMantenimiento}
                />
              )}
              {(puede("empleados") || onEmpleados) && onEmpleados && (
                <TarjetaAccion
                  icono={<IconoCliente />}
                  titulo="Empleados"
                  detalle="Alta, usuario, clave y permisos"
                  onClick={onEmpleados}
                />
              )}
              {(puede("incidencias") || onIncidencias) && onIncidencias && (
                <TarjetaAccion
                  icono={<IconoListado />}
                  titulo="Incidencias"
                  detalle="Regularizaciones y borrados de línea"
                  onClick={onIncidencias}
                />
              )}
              {onExtracciones && <TarjetaAccion icono={<IconoDeuda />} titulo="Extracciones" detalle="Gastos del día: proveedores, uber, sueldos…" onClick={onExtracciones} />}
              {(puede("historialCaja") || onHistorialCaja) && onHistorialCaja && (
                <TarjetaAccion
                  icono={<IconoListado />}
                  titulo="Historial de caja"
                  detalle="Aperturas, cierres y cambios de usuario"
                  onClick={onHistorialCaja}
                />
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="fondo-local w-full">
      <div className="mx-auto grid max-w-5xl items-start gap-6 px-4 py-8 lg:grid-cols-[280px_1fr]">
        <div className="hero-local flex min-h-[20rem] flex-col items-center justify-end overflow-hidden rounded-3xl px-5 pb-8 pt-10 text-center text-white shadow-xl">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/recursos/logo.jpg"
            alt={BRAND_NAME}
            className="mb-4 h-28 w-28 rounded-2xl object-cover shadow-lg ring-2 ring-white/70"
          />
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-confetti">Minimarket</p>
          <a
            href={SITE_CATALOG_URL}
            target="_blank"
            rel="noreferrer"
            className="mt-2 font-display text-4xl font-bold italic leading-none drop-shadow-sm hover:underline"
          >
            {BRAND_NAME}
          </a>
          <p className="mt-3 text-sm text-white/85">España · Argentina · Garay 1005</p>
          <p className="mt-2 text-xs font-semibold tracking-wide text-white/70">Versión beta {APP_VERSION}</p>
        </div>
        <div className="grid gap-3">
          <div className={`rounded-2xl border px-4 py-3 text-sm font-bold ${estadoCajaClase}`}>
            {estadoCajaTexto}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {puede("venta") && <TarjetaAccion icono={<IconoVenta />} titulo="Caja / Ventas" detalle="Cobrar en el local" onClick={onVenta} />}
            {onDeudas && (
              <TarjetaAccion icono={<IconoDeuda />} titulo="Deudas" detalle="Cobrar, imputar y ver comprobantes" onClick={onDeudas} />
            )}
            {puede("listados") && <TarjetaAccion icono={<IconoListado />} titulo="Listados" detalle="Ventas, stock y clientes" onClick={onListados} />}
            {puede("stock") && (
              <TarjetaAccion
                icono={<IconoStock />}
                titulo="Stock"
                detalle={onReposicion ? "Pedir al operador e inventario" : "Pedidos, entrada e inventario"}
                onClick={onStock}
              />
            )}
            {onReposicion && !puede("stock") && puede("pedidos") && (
              <TarjetaAccion
                icono={<IconoPedido />}
                titulo="Pedir mercadería"
                detalle="Pedido al operador"
                onClick={onReposicion}
              />
            )}
            {puede("clientes") && !puede("mantenimiento") && (
              <TarjetaAccion icono={<IconoCliente />} titulo="Clientes" detalle="Fichas y cuentas" onClick={onClientes} />
            )}
            {puede("productos") && (
              <TarjetaAccion
                icono={<IconoProducto />}
                titulo="Productos"
                detalle="Precios de venta e imágenes"
                onClick={onProductos}
              />
            )}
            {onPedidosFranquicia && (
              <TarjetaAccion
                icono={<IconoPedido />}
                titulo="Pedidos del local"
                detalle={pedidosNuevos > 0 ? `${pedidosNuevos} para despachar` : "Despachar y poner precio"}
                onClick={onPedidosFranquicia}
              />
            )}
            {onMargenes && (
              <TarjetaAccion icono={<IconoProducto />} titulo="Costos y recargos" detalle="Costo y margen del operador" onClick={onMargenes} />
            )}
            {onFranquicias && <TarjetaAccion icono={<IconoPedido />} titulo="Otros locales" detalle="Garay 1005 y las nuevas" onClick={onFranquicias} />}
            {puede("mantenimiento") && (
              <TarjetaAccion
                icono={<IconoMantenimiento />}
                titulo="Mantenimiento"
                detalle={puedeAdministrarFranquicias(rol) || esAdmin ? "Clientes, productos y datos del local" : "Clientes y datos del local"}
                onClick={onMantenimiento}
              />
            )}
            {(puede("empleados") || onEmpleados) && onEmpleados && (
              <TarjetaAccion
                icono={<IconoCliente />}
                titulo="Empleados"
                detalle="Alta, usuario, clave y permisos"
                onClick={onEmpleados}
              />
            )}
            {(puede("incidencias") || onIncidencias) && onIncidencias && (
              <TarjetaAccion
                icono={<IconoListado />}
                titulo="Incidencias"
                detalle="Borrados de caja y cambios de stock"
                onClick={onIncidencias}
              />
            )}
            {(puede("historialCaja") || onHistorialCaja) && onHistorialCaja && (
              <TarjetaAccion
                icono={<IconoListado />}
                titulo="Historial de caja"
                detalle="Aperturas, cierres y cambios de usuario"
                onClick={onHistorialCaja}
              />
            )}
            {esAdmin && <TarjetaAccion icono={<IconoPedido />} titulo="Pedidos" detalle="Web, crédito y saldo" onClick={onPedidos} />}
          </div>
        </div>
      </div>
    </div>
  );
}

function PantallaPrecios({
  productos,
  margen,
  onVolver,
}: {
  productos: ProductoCaja[];
  margen: number;
  onVolver: () => void;
}) {
  const [aviso, setAviso] = useState("");
  const [pending, start] = useTransition();
  return (
    <section className="mx-auto max-w-5xl px-4 py-6">
      <h2 className="font-display text-3xl font-bold">Precios web</h2>
      <p className="mt-2 text-sm text-neutral-600">
        Estos son los precios de venta que ve la tienda. El porcentaje de referencia es {margen}%.
        {productos.some((p) => p.costo != null) ? " También ves el costo y el precio sugerido." : " El costo lo carga el operador central."}
      </p>
      {aviso && <p className="mt-3 text-sm font-bold">{aviso}</p>}
      <ul className="mt-4 space-y-2">
        {productos.slice(0, 40).map((p) => {
          const sugerido = p.costo == null ? null : Math.round(p.costo * (1 + margen / 100));
          return (
            <li key={p.id}>
              <form
                className="grid items-end gap-2 rounded-2xl border border-neutral-200 bg-white p-3 sm:grid-cols-[1fr_8rem_8rem_auto]"
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  data.set("id", p.id);
                  start(async () => {
                    const r = await guardarPrecioPublicoCaja(data);
                    setAviso(r?.ok || r?.error || "");
                  });
                }}
              >
                <span>
                  <span className="font-bold">{p.codigo} · {nombreVitrina(p.nombre)}</span>
                  <span className="block text-xs text-neutral-500">Precio actual {formatoPesos(p.precio)}{sugerido == null ? "" : ` · referencia ${formatoPesos(sugerido)}`}</span>
                </span>
                <label className="text-xs font-bold">Precio web<input name="precio" defaultValue={p.precio} className={`${caja.campo} mt-1`} /></label>
                <button type="submit" disabled={pending} className={caja.boton}>Publicar</button>
              </form>
            </li>
          );
        })}
      </ul>
      <button type="button" className={`${caja.boton} mt-4`} onClick={onVolver}>Volver</button>
    </section>
  );
}
