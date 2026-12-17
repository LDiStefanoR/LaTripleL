"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { cargarClienteCaja } from "@/app/acciones/deposito";
import { caja } from "@/components/caja-estilo";
import { CajaClienteForm } from "@/components/CajaClienteForm";
import { CajaFichaCliente } from "@/components/CajaFichaCliente";
import type { CompraCaja, DeudaCaja, PersonaCaja } from "@/components/CajaDeposito";
import { PopupCobroRapidoDeuda } from "@/components/CajaDeudasPanel";
import { formatoPesos } from "@/lib/format";
import { nombreVisible } from "@/lib/venta-texto";
import { useRouter } from "next/navigation";

function deudaDe(persona: PersonaCaja, deudas: DeudaCaja[]) {
  const porId = deudas.find((d) => d.clienteId && d.clienteId === persona.id);
  if (porId) return porId;
  const email = persona.email.trim().toLowerCase();
  const porMail = email.includes("@") ? deudas.find((d) => d.email.trim().toLowerCase() === email) : undefined;
  if (porMail) return porMail;
  const tel = persona.telefono.replace(/\D/g, "");
  if (tel.length < 8) return null;
  const porTel = deudas.filter((d) => d.telefono.replace(/\D/g, "") === tel);
  return porTel.length === 1 ? porTel[0] : null;
}

function clientesDe(personas: PersonaCaja[]) {
  return personas.filter((p) => p.rol === "cliente");
}

function cuitDe(persona: PersonaCaja) {
  return (persona.documento || "").replace(/\D/g, "");
}

export function filtrarClientes(
  personas: PersonaCaja[],
  filtros: { codigo: string; nombre: string; cuit: string },
) {
  const codigo = filtros.codigo.trim().toLowerCase();
  const nombre = filtros.nombre.trim().toLowerCase();
  const cuit = filtros.cuit.replace(/\D/g, "");
  return clientesDe(personas).filter((p) => {
    if (codigo && !p.codigo.toLowerCase().includes(codigo)) return false;
    if (nombre && !nombreVisible(p).toLowerCase().includes(nombre)) return false;
    if (cuit && !cuitDe(p).includes(cuit)) return false;
    return true;
  });
}

function porCodigo(personas: PersonaCaja[], codigo: string) {
  const q = codigo.trim().toLowerCase();
  if (!q) return [];
  const lista = clientesDe(personas);
  const exactos = lista.filter((p) => p.codigo.trim().toLowerCase() === q);
  if (exactos.length === 1) return exactos;
  return lista.filter((p) => p.codigo.trim().toLowerCase().startsWith(q));
}

export function PopupBuscarClientes({
  personas,
  deudas = [],
  inicialCodigo = "",
  onElegir,
  onFicha,
  onNuevo,
  onCerrar,
}: {
  personas: PersonaCaja[];
  deudas?: DeudaCaja[];
  inicialCodigo?: string;
  onElegir: (persona: PersonaCaja) => void;
  onFicha?: (persona: PersonaCaja) => void;
  onNuevo?: () => void;
  onCerrar: () => void;
}) {
  const [codigo, setCodigo] = useState(inicialCodigo);
  const [nombre, setNombre] = useState("");
  const [cuit, setCuit] = useState("");
  const [indice, setIndice] = useState(0);
  const codigoRef = useRef<HTMLInputElement>(null);
  const listaRef = useRef<HTMLUListElement>(null);

  const filas = useMemo(
    () => filtrarClientes(personas, { codigo, nombre, cuit }),
    [personas, codigo, nombre, cuit],
  );

  useEffect(() => {
    codigoRef.current?.focus();
    codigoRef.current?.select();
  }, []);

  useEffect(() => {
    setIndice(0);
  }, [codigo, nombre, cuit]);

  useEffect(() => {
    const fila = listaRef.current?.children[indice] as HTMLElement | undefined;
    fila?.scrollIntoView({ block: "nearest" });
  }, [indice]);

  function confirmar(persona?: PersonaCaja) {
    const elegido = persona ?? filas[indice];
    if (!elegido) return;
    onElegir(elegido);
  }

  function tecla(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      onCerrar();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndice((i) => Math.min(filas.length - 1, i + 1));
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndice((i) => Math.max(0, i - 1));
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      confirmar();
    }
  }

  const campo = `${caja.campo} mt-1`;

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4" onClick={onCerrar}>
      <div
        className={`${caja.panel} flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden p-5`}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={tecla}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className={caja.kicker}>F6 · Clientes</p>
            <h2 className="font-display text-2xl font-bold">Buscar cliente</h2>
            <p className="text-sm text-neutral-600">Código, nombre y CUIT por separado. La lista cambia al tipear.</p>
          </div>
          <button type="button" className={caja.boton} onClick={onCerrar}>
            Cerrar
          </button>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <label className="text-sm font-bold">
            Código
            <input
              ref={codigoRef}
              value={codigo}
              onChange={(e) => setCodigo(e.target.value)}
              className={campo}
              autoComplete="off"
            />
          </label>
          <label className="text-sm font-bold">
            Nombre
            <input
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              className={campo}
              autoComplete="off"
            />
          </label>
          <label className="text-sm font-bold">
            CUIT
            <input
              value={cuit}
              onChange={(e) => setCuit(e.target.value)}
              inputMode="numeric"
              className={campo}
              autoComplete="off"
            />
          </label>
        </div>
        <div className="mt-3 grid grid-cols-[7rem_minmax(0,1fr)_9rem_auto] gap-2 px-2 text-xs font-black uppercase tracking-wide text-neutral-500">
          <span>Código</span>
          <span>Nombre</span>
          <span>CUIT</span>
          <span />
        </div>
        <ul ref={listaRef} className="mt-1 min-h-0 flex-1 overflow-auto rounded-xl border border-neutral-200">
          {filas.length === 0 && (
            <li className="px-3 py-6 text-center text-sm text-neutral-600">Ningún cliente con ese filtro.</li>
          )}
          {filas.map((persona, i) => {
            const suDeuda = deudaDe(persona, deudas);
            return (
              <li
                key={persona.id}
                className={`grid cursor-pointer grid-cols-[7rem_minmax(0,1fr)_9rem_auto] items-center gap-2 px-3 py-2 text-left text-sm ${
                  i === indice ? "bg-movipack/10" : "hover:bg-neutral-50"
                }`}
                onMouseEnter={() => setIndice(i)}
                onClick={() => confirmar(persona)}
              >
                <span className="font-mono font-black">{persona.codigo || "—"}</span>
                <span className="min-w-0">
                  <span className="block truncate font-bold">{nombreVisible(persona)}</span>
                  {suDeuda && suDeuda.debe > 0 ? (
                    <span className="text-xs font-bold text-red-700">Deuda {formatoPesos(suDeuda.debe)}</span>
                  ) : null}
                </span>
                <span className="font-mono text-neutral-700">{persona.documento || "—"}</span>
                {onFicha ? (
                  <button
                    type="button"
                    className="rounded border border-neutral-300 bg-white px-1.5 py-0.5 text-[10px] font-black text-neutral-800"
                    onClick={(e) => {
                      e.stopPropagation();
                      onFicha(persona);
                    }}
                  >
                    Ficha
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-neutral-500">
            {filas.length} {filas.length === 1 ? "cliente" : "clientes"} · Enter elige · Esc cierra
          </p>
          {onNuevo ? (
            <button type="button" className={caja.boton} onClick={onNuevo}>
              Nuevo cliente
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function CajaBuscarCliente({
  personas,
  deudas = [],
  compras = [],
  cliente = null,
  elegido,
  esAdmin = false,
  tasasCuota,
  moraCredito,
  moraCuenta,
  plazoGeneral,
  onElegir,
  onAbrirDeudas,
  puedeCobrarDeudas = false,
  autoFocus = false,
}: {
  personas: PersonaCaja[];
  deudas?: DeudaCaja[];
  compras?: CompraCaja[];
  cliente?: PersonaCaja | null;
  elegido?: PersonaCaja | null;
  esAdmin?: boolean;
  tasasCuota?: { 1: number; 2: number; 3: number; 6: number };
  moraCredito?: number[];
  moraCuenta?: number[];
  plazoGeneral?: number;
  onElegir: (persona: PersonaCaja | null) => void;
  onAbrirDeudas?: (clienteId?: string) => void;
  puedeCobrarDeudas?: boolean;
  autoFocus?: boolean;
}) {
  const router = useRouter();
  const actual = elegido ?? cliente;
  const [codigo, setCodigo] = useState(actual?.codigo ?? "");
  const [popup, setPopup] = useState(false);
  const [alta, setAlta] = useState(false);
  const [ficha, setFicha] = useState<PersonaCaja | null>(null);
  const [verDeuda, setVerDeuda] = useState(false);
  const [cobrarAbierto, setCobrarAbierto] = useState(false);
  const [aviso, setAviso] = useState("");
  const [pending, start] = useTransition();
  const codigoRef = useRef<HTMLInputElement>(null);

  const deuda = actual ? deudaDe(actual, deudas) : null;
  const ultimoCodigo = useRef("");

  useEffect(() => {
    if (actual) {
      ultimoCodigo.current = actual.codigo ?? "";
      setCodigo(actual.codigo ?? "");
      return;
    }
    setCodigo((c) => (c.trim() === ultimoCodigo.current.trim() ? "" : c));
    ultimoCodigo.current = "";
    setAviso("");
  }, [actual]);

  useEffect(() => {
    if (autoFocus && !actual) codigoRef.current?.focus();
  }, [autoFocus, actual]);

  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      if (e.key === "F4") {
        setPopup(false);
        return;
      }
      if (e.key !== "F6") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      e.preventDefault();
      setAlta(false);
      setPopup((abierto) => !abierto);
    }
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, []);

  function vaciar() {
    setCodigo("");
    setAviso("");
    setVerDeuda(false);
    onElegir(null);
    window.setTimeout(() => codigoRef.current?.focus(), 0);
  }

  function asignar(persona: PersonaCaja) {
    setAviso("");
    setCodigo(persona.codigo);
    setPopup(false);
    setAlta(false);
    setVerDeuda(true);
    onElegir(persona);
  }

  function cargarCodigo(valor = codigo) {
    const hallados = porCodigo(personas, valor);
    if (hallados.length === 1) {
      asignar(hallados[0]);
      return;
    }
    if (hallados.length > 1) {
      setPopup(true);
      return;
    }
    setAviso("No hay cliente con ese código. F6 para buscar.");
    onElegir(null);
  }

  function crear(form: FormData) {
    setAviso("");
    start(async () => {
      const r = await cargarClienteCaja(form);
      if (r?.error) {
        setAviso(r.error);
        return;
      }
      if (r?.cliente) {
        asignar(r.cliente);
        setVerDeuda(false);
      }
      setAviso(r?.ok ?? "Cliente cargado.");
    });
  }

  const cargado = Boolean(actual);

  return (
    <div className="mb-3">
      <div className={`${caja.panel} p-4`}>
        <p className={caja.kicker}>{cargado ? "Cliente" : "Código de cliente"}</p>
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="min-w-[10rem] flex-1 text-sm font-bold">
            Código
            <input
              ref={codigoRef}
              value={codigo}
              onChange={(e) => {
                setCodigo(e.target.value);
                setAviso("");
                if (actual) onElegir(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  cargarCodigo(e.currentTarget.value);
                }
                if (e.key === "Escape" && (codigo || actual)) {
                  e.preventDefault();
                  vaciar();
                }
              }}
              placeholder="Enter carga · F6 busca"
              className={`${caja.campo} mt-1 font-mono text-lg`}
              autoComplete="off"
            />
          </label>
          <button
            type="button"
            className={`${caja.primario} h-12 px-4`}
            title="Buscar cliente (F6)"
            onClick={() => {
              setAlta(false);
              setPopup(true);
            }}
          >
            F6
          </button>
          <button
            type="button"
            className={`${caja.boton} h-12`}
            onClick={() => {
              setAviso("");
              setAlta(true);
              setPopup(false);
            }}
          >
            Nuevo
          </button>
          {cargado ? (
            <>
              <button type="button" className={`${caja.boton} h-12`} onClick={() => setFicha(actual)}>
                Ficha
              </button>
              <button type="button" className={`${caja.boton} h-12`} onClick={vaciar}>
                Vaciar
              </button>
            </>
          ) : null}
        </div>
        {cargado && actual ? (
          <div className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm">
            <p className="font-black text-emerald-950">
              {nombreVisible(actual)}
              {actual.descuento > 0 ? ` · ${actual.descuento}%` : ""}
            </p>
            <p className="text-emerald-900">
              {[actual.codigo && `Cód. ${actual.codigo}`, actual.documento && `CUIT ${actual.documento}`]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
        ) : (
          <p className="mt-2 text-sm text-neutral-600">
            Vacío: consumidor final. Enter carga el código. F6 abre la lista en vivo.
          </p>
        )}
        {aviso ? <p className="mt-2 text-sm font-bold text-rose-700">{aviso}</p> : null}
      </div>

      {actual && actual.descuento > 0 && (
        <p className={`mt-2 ${caja.nota}`}>
          Esta ficha tiene {actual.descuento}% de descuento. La venta lo toma sola.
        </p>
      )}
      {deuda && deuda.debe > 0 && (
        <div className="mt-2 rounded-2xl border border-red-400 bg-red-50 px-3 py-3 text-sm">
          <p className="font-black text-red-900">
            Deuda actual: {formatoPesos(deuda.debe + (deuda.interes || 0))}
          </p>
          <p className="text-xs text-red-800">
            {deuda.tickets.length} comprobante{deuda.tickets.length === 1 ? "" : "s"} en cuenta
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {puedeCobrarDeudas && deuda.clienteId && (
              <button
                type="button"
                onClick={() => setCobrarAbierto(true)}
                className="rounded-xl bg-movipack px-3 py-1.5 text-xs font-black text-white"
              >
                Cobrar / imputar
              </button>
            )}
            <button
              type="button"
              onClick={() => setVerDeuda((v) => !v)}
              className="rounded-xl border border-neutral-800 bg-white px-3 py-1.5 text-xs font-black"
            >
              {verDeuda ? "Ocultar" : "Ver comprobantes"}
            </button>
            {onAbrirDeudas && (
              <button
                type="button"
                onClick={() => onAbrirDeudas(deuda.clienteId)}
                className="rounded-xl border border-neutral-800 bg-white px-3 py-1.5 text-xs font-black"
              >
                Panel deudas
              </button>
            )}
          </div>
          {verDeuda && (
            <ul className="mt-2 space-y-1">
              {deuda.tickets.map((t) => (
                <li key={`${t.id || t.numero}-${t.fecha}-${t.debe}`} className="flex justify-between gap-3 font-semibold">
                  <span>
                    {t.numero ? `Factura ${t.numero}` : "Ticket"} · {t.fecha}
                    {t.descripcion ? ` · ${t.descripcion}` : ""}
                  </span>
                  <span>{formatoPesos(t.debe)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {cobrarAbierto && deuda && deuda.clienteId && (
        <PopupCobroRapidoDeuda
          deuda={deuda}
          clienteId={deuda.clienteId}
          onCerrar={() => setCobrarAbierto(false)}
          onOk={(mensaje) => {
            setCobrarAbierto(false);
            setAviso(mensaje);
            router.refresh();
          }}
        />
      )}

      {popup ? (
        <PopupBuscarClientes
          personas={personas}
          deudas={deudas}
          inicialCodigo={codigo}
          onElegir={asignar}
          onFicha={(persona) => {
            setFicha(persona);
            setPopup(false);
          }}
          onNuevo={() => {
            setAviso("");
            setAlta(true);
            setPopup(false);
          }}
          onCerrar={() => {
            setPopup(false);
            codigoRef.current?.focus();
          }}
        />
      ) : null}

      {alta && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-black/30 p-3 pt-10">
          <div className="w-full max-w-xl shadow-xl">
            <CajaClienteForm
              pending={pending}
              aviso={aviso}
              tasasCuota={tasasCuota}
              moraCredito={moraCredito}
              moraCuenta={moraCuenta}
              plazoGeneral={plazoGeneral}
              onCancelar={() => {
                setAlta(false);
                setAviso("");
              }}
              onCrear={crear}
            />
          </div>
        </div>
      )}

      {ficha && (
        <div className="fixed inset-0 z-50 overflow-auto bg-background p-3">
          <CajaFichaCliente
            persona={ficha}
            compras={compras}
            deuda={deudaDe(ficha, deudas)}
            tasasCuota={tasasCuota}
            moraCredito={moraCredito}
            moraCuenta={moraCuenta}
            plazoGeneral={plazoGeneral}
            onVolver={() => setFicha(null)}
            onElegir={() => {
              asignar(ficha);
              setFicha(null);
            }}
            onActualizado={(p) => {
              setFicha(p);
              if (actual?.id === p.id) onElegir(p);
            }}
          />
        </div>
      )}
    </div>
  );
}
