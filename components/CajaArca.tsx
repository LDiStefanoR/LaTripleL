"use client";

import { useState, useTransition } from "react";
import { guardarArcaCaja, probarArcaCaja, type EstadoArca } from "@/app/acciones/arca";
import { caja } from "@/components/caja-estilo";
import { formatoPesos } from "@/lib/format";
import type { ArcaConfig } from "@/lib/arca-config";

export type ResumenArcaVista = {
  cfg: {
    emisionActiva: boolean;
    ambiente: "homo" | "prod";
    cuit: string;
    puntoVenta: number;
    condicion: ArcaConfig["condicion"];
    ivaAlicuota: number;
    preciosConIva: boolean;
    certOk: boolean;
    keyOk: boolean;
    topeMensual: number;
    modoCae: "todos" | "solo_electronicos" | "tope_sigue_electronicos";
    permitirSaltearCae: boolean;
    listo: boolean;
  };
  mes: string;
  facturado: number;
  conCae: number;
  sinCae: number;
  notas: number;
  topeAlcanzado: boolean;
};

export function CajaArca({
  resumen,
  esAdmin,
  onVolver,
}: {
  resumen: ResumenArcaVista;
  esAdmin: boolean;
  onVolver: () => void;
}) {
  const [pending, start] = useTransition();
  const [aviso, setAviso] = useState<EstadoArca>(null);
  const cfg = resumen.cfg;
  const [emision, setEmision] = useState(cfg.emisionActiva);

  function enviar(tarea: () => Promise<EstadoArca>) {
    setAviso(null);
    start(async () => setAviso((await tarea()) ?? null));
  }

  return (
    <section className="mx-auto max-w-3xl px-4 py-6">
      <p className={caja.kicker}>Mantenimiento</p>
      <h2 className="font-display text-3xl font-bold">ARCA / AFIP</h2>
      <p className="mt-2 text-sm text-neutral-600">
        Al cerrar un ticket en caja, si la emisión está activa se pide el CAE solo. Una devolución emite la nota de
        crédito asociada. Los tickets siempre quedan registrados en los listados.
      </p>

      <button
        type="button"
        disabled={pending}
        className={`${caja.oscuro} mt-5 w-full sm:w-auto`}
        onClick={() => enviar(() => probarArcaCaja())}
      >
        {pending ? "Comprobando AFIP…" : "Comprobar conexión a AFIP"}
      </button>
      <p className="mt-2 text-xs text-neutral-500">
        Consulta WSFEv1 (FEDummy). Si hay certificado, también autentica WSAA y lee el último número del punto de venta.{" "}
        <a
          href="https://www.arca.gob.ar/ws/documentacion/wsaa.asp"
          target="_blank"
          rel="noreferrer"
          className="font-semibold underline"
        >
          Documentación ARCA
        </a>
      </p>

      {aviso?.error && (
        <p className="mt-3 rounded border border-red-300 bg-red-50 px-3 py-2 text-sm font-bold text-red-800">{aviso.error}</p>
      )}
      {aviso?.ok && (
        <p className="mt-3 rounded border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-900">
          {aviso.ok}
        </p>
      )}
      {aviso?.informe && (
        <ul className="mt-4 space-y-2">
          {aviso.informe.chequeos.map((item) => (
            <li
              key={item.id}
              className={`rounded-2xl border px-3 py-2 text-sm ${
                item.ok ? "border-emerald-200 bg-emerald-50 text-emerald-950" : "border-amber-200 bg-amber-50 text-amber-950"
              }`}
            >
              <p className="font-bold">
                {item.ok ? "*" : "!"} {item.etiqueta}
              </p>
              <p className="mt-0.5 text-xs font-semibold opacity-80">{item.detalle}</p>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <Dato etiqueta="Mes" valor={resumen.mes} />
        <Dato etiqueta="Facturado con CAE" valor={formatoPesos(resumen.facturado)} />
        <Dato etiqueta="Comprobantes con CAE" valor={String(resumen.conCae)} />
        <Dato etiqueta="Tickets sin CAE" valor={String(resumen.sinCae)} />
        <Dato etiqueta="Notas de crédito" valor={String(resumen.notas)} />
        <Dato
          etiqueta="Tope"
          valor={
            cfg.topeMensual > 0
              ? `${formatoPesos(resumen.facturado)} / ${formatoPesos(cfg.topeMensual)}${resumen.topeAlcanzado ? " · alcanzado" : ""}`
              : "Sin tope"
          }
        />
      </div>

      {!esAdmin ? (
        <p className="mt-6 text-sm font-semibold text-neutral-600">Solo administración puede editar ARCA.</p>
      ) : (
        <form
          className="mt-6 grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            enviar(() => guardarArcaCaja(data));
          }}
        >
          <label className="flex items-center gap-2 text-sm font-bold">
            <input
              type="checkbox"
              name="emisionActiva"
              value="1"
              checked={emision}
              onChange={(e) => setEmision(e.target.checked)}
            />
            Pedir CAE al cerrar cada ticket
          </label>
          <p className="text-xs text-neutral-500">
            Si está apagado, la caja guarda el ticket y no consulta ARCA. Sirve para cargar el certificado o cuando el
            servicio no está disponible.
          </p>
          <label className="text-sm font-bold">
            Ambiente
            <select name="ambiente" defaultValue={cfg.ambiente} className={`${caja.campo} mt-1 w-full`}>
              <option value="homo">Homologación</option>
              <option value="prod">Producción</option>
            </select>
          </label>
          <label className="text-sm font-bold">
            CUIT
            <input name="cuit" defaultValue={cfg.cuit} className={`${caja.campo} mt-1 w-full`} />
          </label>
          <label className="text-sm font-bold">
            Punto de venta
            <input name="puntoVenta" type="number" min={1} defaultValue={cfg.puntoVenta} className={`${caja.campo} mt-1 w-full`} />
          </label>
          <label className="text-sm font-bold">
            Condición IVA
            <select name="condicion" defaultValue={cfg.condicion} className={`${caja.campo} mt-1 w-full`}>
              <option value="monotributo">Monotributo (factura C)</option>
              <option value="responsable_inscripto">Responsable inscripto (factura B a consumidor final)</option>
            </select>
          </label>
          <label className="text-sm font-bold">
            IVA %
            <input name="ivaAlicuota" defaultValue={String(cfg.ivaAlicuota)} className={`${caja.campo} mt-1 w-full`} />
          </label>
          <label className="flex items-center gap-2 text-sm font-bold">
            <input type="checkbox" name="preciosConIva" value="1" defaultChecked={cfg.preciosConIva} />
            Los precios de caja ya incluyen IVA
          </label>
          <label className="flex items-center gap-2 text-sm font-bold">
            <input type="checkbox" name="permitirSaltearCae" value="1" defaultChecked={cfg.permitirSaltearCae} />
            Permitir en caja una venta puntual sin CAE
          </label>
          <label className="text-sm font-bold">
            Qué ventas piden CAE
            <select name="modoCae" defaultValue={cfg.modoCae} className={`${caja.campo} mt-1 w-full`}>
              <option value="todos">Todas, hasta el tope</option>
              <option value="solo_electronicos">Solo electrónicos, transferencia y mixtos</option>
              <option value="tope_sigue_electronicos">Al llegar al tope, seguir con electrónicos y dejar el contado sin CAE</option>
            </select>
          </label>
          <label className="text-sm font-bold">
            Tope mensual de CAE (0 = sin tope)
            <input name="topeMensual" defaultValue={cfg.topeMensual || ""} className={`${caja.campo} mt-1 w-full`} />
          </label>
          <p className="text-xs text-neutral-500">
            Al llegar al tope los tickets siguen guardándose y se marcan como sin CAE. Aparecen en el listado de tickets
            sin facturar.
          </p>
          <label className="text-sm font-bold">
            Certificado PEM {cfg.certOk ? "· cargado" : ""}
            <textarea name="cert" rows={4} placeholder="-----BEGIN CERTIFICATE-----" className={`${caja.campo} mt-1 w-full font-mono text-xs`} />
          </label>
          <label className="text-sm font-bold">
            Clave privada PEM {cfg.keyOk ? "· cargada" : ""}
            <textarea name="key" rows={4} placeholder="-----BEGIN PRIVATE KEY-----" className={`${caja.campo} mt-1 w-full font-mono text-xs`} />
          </label>
          <p className="text-xs text-neutral-500">
            Homologación: certificado por WSASS. Producción: Administrador de certificados digitales. El certificado hay
            que asociarlo al servicio <span className="font-mono">wsfe</span>. Homologación y producción no se mezclan.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={pending} className={caja.oscuro}>
              Guardar
            </button>
            <button
              type="button"
              disabled={pending}
              className={caja.boton}
              onClick={() => enviar(() => probarArcaCaja())}
            >
              Comprobar conexión a AFIP
            </button>
          </div>
        </form>
      )}

      <button type="button" className={`${caja.boton} mt-8`} onClick={onVolver}>
        Volver
      </button>
    </section>
  );
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-3">
      <p className={caja.kicker}>{etiqueta}</p>
      <p className="mt-1 font-bold">{valor}</p>
    </div>
  );
}
