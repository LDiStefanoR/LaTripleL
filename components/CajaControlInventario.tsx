"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  cerrarControlInventarioCaja,
  contarControlInventarioCaja,
  iniciarControlInventarioCaja,
  type EstadoDeposito,
} from "@/app/acciones/deposito";
import { caja } from "@/components/caja-estilo";
import type { ProductoCaja } from "@/components/CajaPanel";
import type { ControlInventario } from "@/lib/control-inventario-modelo";
import { nombreVitrina } from "@/lib/format";

/** Conteos de esta sesión, visibles aunque se vuelva antes de que la caja se refresque. */
const conteoSesion = new Map<string, Record<string, number>>();

function norm(texto: string) {
  return texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function ControlInventarioPanel({
  productos,
  control,
  etiqueta,
  onVolver,
}: {
  productos: ProductoCaja[];
  control: ControlInventario | null;
  etiqueta: Record<string, string>;
  onVolver: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [aviso, setAviso] = useState<EstadoDeposito>(null);
  const [confirmar, setConfirmar] = useState("");
  const [acepta, setAcepta] = useState(false);

  function correr(tarea: () => Promise<EstadoDeposito>, luego?: () => void) {
    setAviso(null);
    start(async () => {
      const r = await tarea();
      setAviso(r);
      if (r?.ok) {
        luego?.();
        router.refresh();
      }
    });
  }

  const mensaje = (
    <>
      {aviso?.error && <p className={`${caja.avisoErrorPlano} mt-3`}>{aviso.error}</p>}
      {aviso?.ok && <p className={`${caja.avisoOkPlano} mt-3`}>{aviso.ok}</p>}
    </>
  );

  if (control) {
    return (
      <ConteoActivo
        key={control.id}
        productos={productos}
        control={control}
        etiqueta={etiqueta}
        pending={pending}
        mensaje={mensaje}
        onAviso={setAviso}
        onCerrar={() => correr(() => cerrarControlInventarioCaja())}
        onVolver={onVolver}
      />
    );
  }

  const unidades = productos.reduce((s, p) => s + (p.stock && p.stock > 0 ? p.stock : 0), 0);

  return (
    <section className="mx-auto max-w-3xl px-4 py-6">
      <p className={caja.kicker}>Stock del local</p>
      <h2 className={caja.titulo}>Control de inventario</h2>
      <p className="mt-2 text-sm text-neutral-600">
        Esta función especial pone todo el stock en 0. Después cargás producto por producto lo que hay realmente en el
        local y cerrás el control.
      </p>
      {mensaje}
      <div className="mt-5 rounded-2xl border-2 border-cape bg-red-50 p-5" role="alert">
        <h3 className="font-display text-2xl font-black text-cape">⚠️ Este cambio es irreversible</h3>
        <p className="mt-2 text-sm font-semibold text-neutral-800">
          Se va a borrar el stock actual de los {productos.length} productos ({unidades} unidades). No se puede deshacer
          ni recuperar el stock anterior.
        </p>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-neutral-800">
          <li>Los productos que no cuentes van a quedar en 0.</li>
          <li>Mientras dure el control conviene no vender.</li>
          <li>Al cerrar el control, vas a volver a poder descontar stock únicamente.</li>
        </ul>
        <form
          className="mt-4 grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData();
            data.set("confirmar", confirmar);
            correr(() => iniciarControlInventarioCaja(data), () => {
              setConfirmar("");
              setAcepta(false);
            });
          }}
        >
          <label className="flex items-center gap-2 text-sm font-bold text-neutral-900">
            <input type="checkbox" checked={acepta} onChange={(e) => setAcepta(e.target.checked)} className="h-4 w-4 accent-red-600" />
            Entiendo que este cambio es irreversible
          </label>
          <label className="text-sm font-bold">
            Escribí INVENTARIO para confirmar
            <input value={confirmar} onChange={(e) => setConfirmar(e.target.value)} className={`${caja.campo} mt-1 block max-w-xs`} />
          </label>
          <button
            type="submit"
            disabled={pending || !acepta || confirmar.trim().toUpperCase() !== "INVENTARIO"}
            className={caja.peligroAlto}
          >
            {pending ? "Poniendo en 0…" : "Poner todo en 0 y empezar el control"}
          </button>
        </form>
      </div>
      <button type="button" className={`${caja.boton} mt-6`} onClick={onVolver}>
        Volver
      </button>
    </section>
  );
}

function ConteoActivo({
  productos,
  control,
  etiqueta,
  pending,
  mensaje,
  onAviso,
  onCerrar: cerrar,
  onVolver,
}: {
  productos: ProductoCaja[];
  control: ControlInventario;
  etiqueta: Record<string, string>;
  pending: boolean;
  mensaje: React.ReactNode;
  onAviso: (aviso: EstadoDeposito) => void;
  onCerrar: () => void;
  onVolver: () => void;
}) {
  const [q, setQ] = useState("");
  const [seccion, setSeccion] = useState("");
  const [soloPendientes, setSoloPendientes] = useState(false);
  const [elegido, setElegido] = useState<string | null>(null);
  const [cantidad, setCantidad] = useState("");
  const [cerrando, setCerrando] = useState(false);
  const buscador = useRef<HTMLInputElement>(null);
  const campoCantidad = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [locales, setLocalesEstado] = useState<Record<string, number>>(() => conteoSesion.get(control.id) ?? {});
  function setLocales(cambio: (previo: Record<string, number>) => Record<string, number>) {
    const nuevo = cambio(conteoSesion.get(control.id) ?? {});
    conteoSesion.set(control.id, nuevo);
    setLocalesEstado(nuevo);
  }
  const [enCola, setEnCola] = useState(0);
  const cola = useRef<Promise<unknown>>(Promise.resolve());
  const huboCambios = useRef(false);
  const conteo = useMemo(() => ({ ...control.contados, ...locales }), [control.contados, locales]);

  useEffect(() => {
    return () => {
      if (huboCambios.current) void cola.current.then(() => router.refresh());
    };
  }, [router]);

  function onContar(id: string, valor: string) {
    const unidades = Number(valor);
    const previo = conteo[id];
    const data = new FormData();
    data.set("productoId", id);
    data.set("cantidad", valor);
    huboCambios.current = true;
    onAviso(null);
    setLocales((l) => ({ ...l, [id]: unidades }));
    setEnCola((n) => n + 1);
    cola.current = cola.current.then(async () => {
      let r: EstadoDeposito;
      try {
        r = await contarControlInventarioCaja(data);
      } catch {
        r = { error: "No se pudo guardar ese conteo. Volvé a cargarlo." };
      }
      if (!r?.ok) {
        onAviso(r);
        setLocales((l) => {
          const copia = { ...l };
          if (copia[id] !== unidades) return l;
          if (previo === undefined) delete copia[id];
          else copia[id] = previo;
          return copia;
        });
      }
      setEnCola((n) => n - 1);
    });
  }

  function onCerrar() {
    huboCambios.current = false;
    conteoSesion.delete(control.id);
    cerrar();
  }

  const valores = Object.values(conteo);
  const contados = valores.length;
  const unidades = valores.reduce((s, v) => s + v, 0);
  const secciones = useMemo(
    () => [...new Set(productos.map((p) => p.seccion))].sort((a, b) => (etiqueta[a] ?? a).localeCompare(etiqueta[b] ?? b, "es")),
    [productos, etiqueta],
  );
  const lista = useMemo(() => {
    const t = norm(q.trim());
    return productos.filter((p) => {
      if (seccion && p.seccion !== seccion) return false;
      if (soloPendientes && conteo[p.id] !== undefined) return false;
      if (!t) return true;
      return norm(p.nombre).includes(t) || norm(p.codigo).includes(t) || (p.codigosBarra ?? []).some((c) => norm(c).includes(t));
    });
  }, [productos, q, seccion, soloPendientes, conteo]);
  const producto = productos.find((p) => p.id === elegido) ?? null;

  function elegir(p: ProductoCaja) {
    setElegido(p.id);
    const previo = conteo[p.id];
    setCantidad(previo === undefined ? "" : String(previo));
    requestAnimationFrame(() => {
      campoCantidad.current?.focus();
      campoCantidad.current?.select();
    });
  }

  return (
    <section className="mx-auto max-w-5xl px-4 py-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className={caja.kicker}>Control de inventario en curso</p>
          <h2 className={caja.titulo}>Contá lo que hay en el local</h2>
          <p className="mt-1 text-sm font-semibold text-neutral-600">
            {contados} de {productos.length} productos contados · {unidades} unidades
            {enCola > 0 ? " · Guardando…" : contados > 0 ? " · Guardado" : ""}
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" className={caja.boton} disabled={enCola > 0} onClick={onVolver}>
            Seguir después
          </button>
          <button type="button" className={caja.primario} onClick={() => setCerrando(true)}>
            Terminar control
          </button>
        </div>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-neutral-200">
        <div className="h-full bg-movipack" style={{ width: `${productos.length ? (contados / productos.length) * 100 : 0}%` }} />
      </div>
      {cerrando && (
        <div className="mt-3 rounded-2xl border-2 border-cape bg-red-50 p-4" role="alert">
          <p className="font-black text-cape">¿Terminar el control de inventario?</p>
          <p className="mt-1 text-sm text-neutral-800">
            {productos.length - contados} productos sin contar van a quedar en 0. Después de cerrar no vas a poder corregir
            estas cantidades para arriba.
          </p>
          <div className="mt-3 flex gap-2">
            <button type="button" disabled={pending || enCola > 0} className={`${caja.peligroAlto} min-h-0 px-4 py-2`} onClick={onCerrar}>
              {pending ? "Cerrando…" : enCola > 0 ? "Guardando conteo…" : "Sí, terminar"}
            </button>
            <button type="button" className={caja.boton} onClick={() => setCerrando(false)}>
              Seguir contando
            </button>
          </div>
        </div>
      )}
      {mensaje}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <input
          ref={buscador}
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            const t = q.trim().toLowerCase();
            if (!t) return;
            const exacto = productos.find(
              (p) => p.codigo.toLowerCase() === t || (p.codigosBarra ?? []).some((c) => c.toLowerCase() === t),
            );
            const unico = exacto ?? (lista.length === 1 ? lista[0] : null);
            if (unico) elegir(unico);
          }}
          placeholder="Escaneá el código de barras o buscá por nombre o código"
          className={`${caja.campo} min-w-[16rem] flex-1`}
        />
        <select value={seccion} onChange={(e) => setSeccion(e.target.value)} className={caja.campo.replace("w-full", "w-auto")} aria-label="Sección">
          <option value="">Todas las secciones</option>
          {secciones.map((s) => (
            <option key={s} value={s}>
              {etiqueta[s] ?? s}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm font-bold">
          <input type="checkbox" checked={soloPendientes} onChange={(e) => setSoloPendientes(e.target.checked)} />
          Solo sin contar
        </label>
      </div>

      {producto && (
        <form
          className="sticky top-2 z-10 mt-3 flex flex-wrap items-end gap-3 rounded-2xl border-2 border-movipack/40 bg-white p-4 shadow-lg"
          onSubmit={(e) => {
            e.preventDefault();
            if (!/^\d+$/.test(cantidad)) return;
            onContar(producto.id, String(Number(cantidad)));
            setElegido(null);
            setCantidad("");
            setQ("");
            buscador.current?.focus();
          }}
        >
          <p className="min-w-[14rem] flex-1 font-bold">
            {producto.codigo} · {nombreVitrina(producto.nombre)}
          </p>
          <label className="text-sm font-bold">
            Cantidad en el local
            <input
              ref={campoCantidad}
              required
              inputMode="numeric"
              value={cantidad}
              onChange={(e) => setCantidad(e.target.value.replace(/\D/g, "").slice(0, 5))}
              className={`${caja.campo.replace("w-full", "w-32")} mt-1 block`}
            />
          </label>
          <button type="submit" disabled={pending} className={caja.primario}>
            Guardar
          </button>
        </form>
      )}

      <ul className={`${caja.panel} mt-3 max-h-[28rem] overflow-y-auto`}>
        {lista.slice(0, 150).map((p) => {
          const contado = conteo[p.id];
          return (
            <li key={p.id} className="border-b border-neutral-100 last:border-0">
              <button
                type="button"
                onClick={() => elegir(p)}
                className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm ${
                  elegido === p.id ? "bg-movipack/10" : contado !== undefined ? "bg-emerald-50" : "hover:bg-movipack/5"
                }`}
              >
                <span>
                  <span className="text-neutral-500">{p.codigo}</span> · <span className="font-bold">{nombreVitrina(p.nombre)}</span>
                </span>
                <span className={`shrink-0 font-black ${contado !== undefined ? "text-emerald-800" : "text-neutral-400"}`}>
                  {contado !== undefined ? `✓ ${contado}` : "Sin contar"}
                </span>
              </button>
            </li>
          );
        })}
        {lista.length === 0 && <li className="px-3 py-6 text-sm text-neutral-500">Sin resultados.</li>}
      </ul>
      {lista.length > 150 && <p className="mt-1 text-xs text-neutral-500">Mostrando 150 de {lista.length}. Usá el buscador o la sección.</p>}
    </section>
  );
}
