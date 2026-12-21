"use server";

import { revalidatePath } from "next/cache";
import {
  estadoCajaActual,
  guardarConfigArqueo,
  leerArqueo,
  registrarArqueo,
  registrarCambioUsuario,
  type ConteoBillete,
  type DesgloseMedioArqueo,
} from "@/lib/arqueo-caja";
import { registrarIncidencia } from "@/lib/incidencias";
import { puedeCobrar } from "@/lib/roles";
import { getSesion } from "@/lib/sesion";
import { listarUsuarios, reglasEmpleadoDe } from "@/lib/usuarios";

export type EstadoTurno = { error?: string; ok?: string } | null;

function revalidar() {
  revalidatePath("/caja");
}

export async function registrarIncidenciaCaja(form: FormData): Promise<EstadoTurno> {
  const sesion = await getSesion();
  if (!sesion || !puedeCobrar(sesion.rol) || sesion.rol === "admin") return { ok: "" };
  const usuarios = await listarUsuarios();
  const usuario = usuarios.find((u) => u.email === sesion.email);
  if (!usuario) return { error: "No encontramos tu usuario." };
  const detalle = String(form.get("detalle") ?? "").trim();
  if (detalle.length < 3) return { error: "Falta el detalle." };
  await registrarIncidencia({
    empleadoId: usuario.id,
    empleado: usuario.nombre,
    tipo: "borro_linea",
    detalle,
  });
  revalidar();
  return reglasEmpleadoDe(usuario.reglasEmpleado).mostrarIncidencias
    ? { ok: `Incidencia registrada: ${detalle}` }
    : { ok: "" };
}

export async function guardarArqueoCaja(form: FormData): Promise<EstadoTurno> {
  const sesion = await getSesion();
  if (!sesion || !puedeCobrar(sesion.rol)) return { error: "No podés abrir o cerrar la caja." };
  const tipo = String(form.get("tipo") ?? "") === "cierre" ? "cierre" : "apertura";
  const usuarios = await listarUsuarios();
  const usuario = usuarios.find((u) => u.email === sesion.email);
  if (!usuario) return { error: "No encontramos tu usuario." };
  let conteo: ConteoBillete[] = [];
  try {
    conteo = JSON.parse(String(form.get("conteo") ?? "[]"));
  } catch {
    return { error: "El conteo no se pudo leer." };
  }
  const conteoLimpio = conteo
    .map((item) => ({
      valor: Math.round(Number(item.valor) || 0),
      cantidad: Math.max(0, Math.round(Number(item.cantidad) || 0)),
    }))
    .filter((item) => item.valor > 0);
  const sumaBilletes = conteoLimpio.reduce((s, item) => s + item.valor * item.cantidad, 0);
  const totalDeclaradoInput = Math.round(
    Number(String(form.get("totalDeclarado") ?? "").replace(/\D/g, "")) || 0,
  );
  const totalEfectivo = sumaBilletes > 0 ? sumaBilletes : totalDeclaradoInput;
  const haraExtraccion = String(form.get("haraExtraccion") ?? "") === "1";
  const extraccionPosterior = haraExtraccion
    ? Math.round(Number(String(form.get("extraccionPosterior") ?? "").replace(/\D/g, "")) || 0)
    : 0;
  if (tipo === "cierre" && haraExtraccion && extraccionPosterior <= 0) {
    return { error: "Ingresá el monto de la extracción o marcá que no harás extracción." };
  }
  if (tipo === "cierre" && extraccionPosterior > totalEfectivo) {
    return { error: "La extracción no puede superar el efectivo declarado al cierre." };
  }
  const dejaEnCaja = tipo === "cierre" ? Math.max(0, totalEfectivo - extraccionPosterior) : 0;
  const conceptoExtraccion = haraExtraccion ? String(form.get("conceptoExtraccion") ?? "").trim() : "";
  let ventasPorMedio: DesgloseMedioArqueo[] | undefined;
  const rawPorMedio = form.get("ventasPorMedio");
  if (typeof rawPorMedio === "string" && rawPorMedio.trim()) {
    try {
      const parsed = JSON.parse(rawPorMedio);
      if (Array.isArray(parsed)) ventasPorMedio = parsed;
    } catch {
      /* se reconstruye desde las ventas si hiciera falta */
    }
  }
  const movimiento = await registrarArqueo({
    tipo,
    empleadoId: usuario.id,
    empleado: usuario.nombre,
    conteo: conteoLimpio,
    totalDeclarado: totalDeclaradoInput,
    ventasContado: Math.round(Number(form.get("ventasContado") ?? 0) || 0),
    ventasEmpleado: Math.round(Number(form.get("ventasEmpleado") ?? 0) || 0),
    ventasTotales: Math.round(Number(form.get("ventasTotales") ?? 0) || 0),
    cantidadVentas: Math.round(Number(form.get("cantidadVentas") ?? 0) || 0),
    ventasPorMedio,
    dejaEnCaja: tipo === "cierre" ? dejaEnCaja : undefined,
    extraccionPosterior: tipo === "cierre" ? extraccionPosterior : undefined,
    conceptoExtraccion: tipo === "cierre" && conceptoExtraccion ? conceptoExtraccion : undefined,
  });
  revalidar();
  const extra =
    tipo === "cierre"
      ? `${extraccionPosterior > 0 ? ` Extracción ${extraccionPosterior.toLocaleString("es-AR")}.` : ""} Queda en caja ${dejaEnCaja.toLocaleString("es-AR")}.`
      : "";
  return {
    ok:
      tipo === "apertura"
        ? `Caja abierta con ${movimiento.total.toLocaleString("es-AR")}.`
        : `Caja cerrada. Declarado ${movimiento.total.toLocaleString("es-AR")}. Diferencia ${movimiento.diferencia.toLocaleString("es-AR")}.${extra}`,
  };
}

export async function guardarConfigArqueoCaja(form: FormData): Promise<EstadoTurno> {
  const sesion = await getSesion();
  if (sesion?.rol !== "admin" && sesion?.rol !== "operador") {
    return { error: "Solo el operador central configura la caja." };
  }
  const billetes = String(form.get("billetes") ?? "")
    .split(/[^\d]+/)
    .map((n) => Number(n))
    .filter((n) => n > 0);
  await guardarConfigArqueo(form.get("exigir") === "1", billetes);
  revalidar();
  return { ok: "Guardamos la apertura y el cierre de caja." };
}

export async function leerTurnoCaja() {
  const sesion = await getSesion();
  if (!sesion || !puedeCobrar(sesion.rol)) return null;
  return leerArqueo();
}

/** Tras cambio de usuario: cierra la caja anterior y abre con el efectivo encontrado. */
export async function continuarTrasCambioUsuario(form: FormData): Promise<EstadoTurno> {
  const sesion = await getSesion();
  if (!sesion || !puedeCobrar(sesion.rol)) return { error: "No podés continuar la caja." };
  const usuarios = await listarUsuarios();
  const actual = usuarios.find((u) => u.email === sesion.email);
  if (!actual) return { error: "No encontramos tu usuario." };

  const arqueo = await leerArqueo();
  const estado = estadoCajaActual(arqueo.movimientos);
  if (!estado.abierta || !estado.apertura) {
    return { error: "No hay una caja abierta de otro usuario." };
  }
  if (estado.apertura.empleadoId === actual.id) {
    return { error: "La caja ya está abierta a tu nombre." };
  }

  let conteo: ConteoBillete[] = [];
  try {
    conteo = JSON.parse(String(form.get("conteo") ?? "[]"));
  } catch {
    return { error: "El conteo no se pudo leer." };
  }
  const limpio = conteo
    .map((item) => ({
      valor: Math.round(Number(item.valor) || 0),
      cantidad: Math.max(0, Math.round(Number(item.cantidad) || 0)),
    }))
    .filter((item) => item.valor > 0);

  let ventasPorMedio: DesgloseMedioArqueo[] | undefined;
  const rawPorMedio = form.get("ventasPorMedio");
  if (typeof rawPorMedio === "string" && rawPorMedio.trim()) {
    try {
      const parsed = JSON.parse(rawPorMedio);
      if (Array.isArray(parsed)) ventasPorMedio = parsed;
    } catch {
      /* se reconstruye desde las ventas si hiciera falta */
    }
  }
  const anterior = {
    id: estado.apertura.empleadoId,
    nombre: estado.apertura.empleado,
  };
  const { apertura } = await registrarCambioUsuario({
    anterior,
    actual: { id: actual.id, nombre: actual.nombre },
    conteo: limpio,
    ventasContado: Math.round(Number(form.get("ventasContado") ?? 0) || 0),
    ventasEmpleadoAnterior: Math.round(Number(form.get("ventasEmpleado") ?? 0) || 0),
    ventasTotales: Math.round(Number(form.get("ventasTotales") ?? 0) || 0),
    cantidadVentas: Math.round(Number(form.get("cantidadVentas") ?? 0) || 0),
    ventasPorMedio,
  });
  revalidar();
  return {
    ok: `Se cerró la caja de ${anterior.nombre} y abriste con ${apertura.total.toLocaleString("es-AR")} (efectivo encontrado).`,
  };
}
