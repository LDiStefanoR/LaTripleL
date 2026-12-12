"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { actualizarFranquiciaCaja, cotizarFranquicia, crearFranquiciaCaja, guardarRecepcionFranquiciaCaja, pedirMercaderiaFranquicia } from "@/app/acciones/franquicia";
import type { FranquiciaLocal } from "@/lib/franquicias";
import { caja } from "@/components/caja-estilo";
import { formatoPesos, nombreVitrina } from "@/lib/format";
import type { PedidoFranquicia } from "@/lib/pedidos-franquicia";
import type { Proveedor } from "@/lib/deposito";

type ProductoPedido = {
  id: string;
  codigo: string;
  nombre: string;
  seccion: string;
  stock: number | null;
  proveedorId?: string;
  /** Precio que el operador central asignó a la franquicia (no el costo de proveedor). */
  precioOperador?: number | null;
};

export function PedidoFranquiciaPanel({
  productos,
  etiqueta,
  pedidos,
  onVolver,
}: {
  productos: ProductoPedido[];
  etiqueta: Record<string, string>;
  pedidos: PedidoFranquicia[];
  onVolver: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [aviso, setAviso] = useState("");
  const [cantidades, setCantidades] = useState<Record<string, string>>({});
  const [grupo, setGrupo] = useState("");
  const grupos = useMemo(() => {
    const claves = new Set(productos.map((p) => p.seccion));
    return [...claves].map((clave) => ({ clave, etiqueta: etiqueta[clave] ?? clave }));
  }, [productos, etiqueta]);
  const lista = productos.filter((p) => !grupo || p.seccion === grupo);

  function enviar() {
    const lineas = Object.entries(cantidades)
      .map(([productoId, cantidad]) => ({ productoId, cantidad: Number(cantidad) || 0 }))
      .filter((l) => l.cantidad > 0);
    const data = new FormData();
    data.set("lineas", JSON.stringify(lineas));
    setAviso("");
    start(async () => {
      const r = await pedirMercaderiaFranquicia(data);
      setAviso(r?.ok || r?.error || "");
      if (r?.ok) {
        setCantidades({});
        router.refresh();
      }
    });
  }

  return (
    <section className="mx-auto max-w-5xl px-4 py-6">
      <p className={caja.kicker}>Franquicia</p>
      <h2 className="font-display text-3xl font-bold">Pedir mercadería</h2>
      <p className="mt-2 max-w-2xl text-sm text-neutral-600">
        Pedís al operador central. Ves el precio que él te asignó (no el proveedor ni su costo). Cuando cotiza o entrega, queda el importe en el historial del pedido.
      </p>
      {aviso && <p className="mt-3 text-sm font-bold">{aviso}</p>}
      <div className="mt-4 flex gap-2 overflow-x-auto">
        <button type="button" className={`${caja.chip} ${grupo === "" ? caja.chipActivo : caja.chipIdle}`} onClick={() => setGrupo("")}>
          Todas
        </button>
        {grupos.map((g) => (
          <button key={g.clave} type="button" className={`${caja.chip} ${grupo === g.clave ? caja.chipActivo : caja.chipIdle}`} onClick={() => setGrupo(g.clave)}>
            {g.etiqueta}
          </button>
        ))}
      </div>
      <ul className="mt-4 overflow-hidden rounded-2xl border border-neutral-200 bg-white">
        {lista.slice(0, 80).map((p) => (
          <li key={p.id} className="grid grid-cols-[1fr_7rem_5rem] items-center gap-2 border-b border-neutral-100 px-3 py-2 text-sm last:border-0">
            <span>
              <span className="font-bold">{nombreVitrina(p.nombre)}</span>
              <span className="block text-xs text-neutral-500">
                {etiqueta[p.seccion] ?? p.seccion} · stock {p.stock ?? 0}
                {p.precioOperador != null && p.precioOperador > 0
                  ? ` · precio operador ${formatoPesos(p.precioOperador)}`
                  : " · sin precio del operador todavía"}
              </span>
            </span>
            <span className="text-right text-xs font-semibold text-neutral-500">{p.codigo}</span>
            <input
              inputMode="numeric"
              value={cantidades[p.id] ?? ""}
              onChange={(e) => setCantidades((prev) => ({ ...prev, [p.id]: e.target.value.replace(/\D/g, "") }))}
              placeholder="0"
              className={`${caja.campo} text-right`}
            />
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" disabled={pending} className={caja.primario} onClick={enviar}>
          {pending ? "Enviando…" : "Enviar pedido"}
        </button>
        <button type="button" className={caja.boton} onClick={onVolver}>
          Volver
        </button>
      </div>
      {pedidos.length > 0 && (
        <>
          <h3 className="mt-8 font-display text-xl font-bold">Pedidos enviados</h3>
          <ul className="mt-2 space-y-2 text-sm">
            {pedidos.slice(0, 8).map((p) => (
              <li key={p.id} className="rounded-2xl border border-neutral-200 bg-white px-3 py-2">
                <p className="font-bold">Pedido {p.numero} · {p.estado === "armado" ? "en el operador" : p.estado === "cotizado" ? "con precio" : "entregado"}</p>
                <p className="text-neutral-600">
                  {p.lineas.map((l) => `${l.cantidad} ${l.nombre}${l.precioFranquicia != null ? ` · ${formatoPesos(l.precioFranquicia)}` : ""}`).join(" · ")}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function PedidosOperador({
  pedidos,
  productos,
  proveedores,
  onVolver,
}: {
  pedidos: PedidoFranquicia[];
  productos: ProductoPedido[];
  proveedores: Proveedor[];
  onVolver: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [aviso, setAviso] = useState("");
  const [precios, setPrecios] = useState<Record<string, string>>({});

  function proveedorDe(productoId: string) {
    const producto = productos.find((p) => p.id === productoId);
    return proveedores.find((p) => p.id === producto?.proveedorId)?.nombre || "Sin proveedor cargado";
  }

  function guardar(pedido: PedidoFranquicia, entregar: boolean) {
    const data = new FormData();
    data.set("id", pedido.id);
    if (entregar) data.set("entregar", "1");
    data.set(
      "precios",
      JSON.stringify(
        pedido.lineas.map((l) => ({
          productoId: l.productoId,
          precio: Number(precios[`${pedido.id}:${l.productoId}`] ?? l.precioFranquicia ?? 0) || 0,
        })),
      ),
    );
    setAviso("");
    start(async () => {
      const r = await cotizarFranquicia(data);
      setAviso(r?.ok || r?.error || "");
      if (r?.ok) router.refresh();
    });
  }

  return (
    <section className="mx-auto max-w-5xl px-4 py-6">
      <p className={caja.kicker}>Operador central</p>
      <h2 className="font-display text-3xl font-bold">Pedidos de franquicias</h2>
      <p className="mt-2 max-w-2xl text-sm text-neutral-600">
        Leila arma el pedido sin ver proveedores. Acá ves el proveedor real de cada artículo, comprás, y cargás el precio de costo que ella va a ver.
      </p>
      {aviso && <p className="mt-3 text-sm font-bold">{aviso}</p>}
      <ul className="mt-4 space-y-4">
        {pedidos.length === 0 && <li className="text-sm">Todavía no llegó ningún pedido.</li>}
        {pedidos.map((pedido) => (
          <li key={pedido.id} className="rounded-2xl border border-neutral-200 bg-white p-4">
            <p className="font-black">
              Pedido {pedido.numero} · {pedido.franquiciadoNombre} · {pedido.estado}
            </p>
            <ul className="mt-3 space-y-2">
              {pedido.lineas.map((l) => (
                <li key={l.productoId} className="grid gap-2 sm:grid-cols-[1fr_8rem] sm:items-center">
                  <span className="text-sm">
                    <span className="font-bold">{l.cantidad} × {nombreVitrina(l.nombre)}</span>
                    <span className="block text-xs text-neutral-500">{l.grupo} · {l.codigo} · Proveedor: {proveedorDe(l.productoId)}</span>
                  </span>
                  <label className="text-xs font-bold">
                    Costo para la franquicia
                    <input
                      inputMode="numeric"
                      defaultValue={l.precioFranquicia ? String(l.precioFranquicia) : ""}
                      onChange={(e) =>
                        setPrecios((prev) => ({
                          ...prev,
                          [`${pedido.id}:${l.productoId}`]: e.target.value.replace(/\D/g, ""),
                        }))
                      }
                      className={`${caja.campo} mt-1`}
                    />
                  </label>
                </li>
              ))}
            </ul>
            {pedido.estado !== "entregado" && (
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" disabled={pending} className={caja.boton} onClick={() => guardar(pedido, false)}>
                  Guardar costos
                </button>
                <button type="button" disabled={pending} className={caja.primario} onClick={() => guardar(pedido, true)}>
                  Entregar a la franquicia
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <button type="button" className={`${caja.boton} mt-6`} onClick={onVolver}>
        Volver
      </button>
    </section>
  );
}

export function AdminFranquicias({
  pedidos,
  locales = [],
  onVolver,
}: {
  pedidos: PedidoFranquicia[];
  locales?: FranquiciaLocal[];
  onVolver: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [aviso, setAviso] = useState("");
  const [editando, setEditando] = useState<string | null>(null);
  const [precios, setPrecios] = useState<Record<string, string>>({});

  function guardar(pedido: PedidoFranquicia, entregar: boolean) {
    const data = new FormData();
    data.set("id", pedido.id);
    if (entregar) data.set("entregar", "1");
    data.set(
      "precios",
      JSON.stringify(
        pedido.lineas.map((l) => ({
          productoId: l.productoId,
          precio: Number(precios[`${pedido.id}:${l.productoId}`] ?? l.precioFranquicia ?? 0) || 0,
        })),
      ),
    );
    setAviso("");
    start(async () => {
      const r = await cotizarFranquicia(data);
      setAviso(r?.ok || r?.error || "");
      if (r?.ok) router.refresh();
    });
  }

  return (
    <section className="mx-auto max-w-5xl px-4 py-6">
      <p className={caja.kicker}>Operador central</p>
      <h2 className="font-display text-3xl font-bold">Franquiciadas</h2>
      <p className="mt-2 text-sm text-neutral-600">
        Acá cargás franquiciadas nuevas, editás datos y las activás o pausás. Sus empleados los carga cada una; vos no los ves ni los administrás.
      </p>
      <form
        className="mt-4 grid gap-2 rounded-2xl border border-neutral-200 bg-white p-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const data = new FormData(form);
          setAviso("");
          start(async () => {
            const r = await crearFranquiciaCaja(data);
            setAviso(r?.ok || r?.error || "");
            if (r?.ok) {
              form.reset();
              router.refresh();
            }
          });
        }}
      >
        <label className="text-sm font-bold">Nombre de la franquicia<input name="nombre" required className={`${caja.campo} mt-1`} /></label>
        <label className="text-sm font-bold">Franquiciado<input name="titular" required className={`${caja.campo} mt-1`} /></label>
        <label className="text-sm font-bold">Dirección<input name="direccion" className={`${caja.campo} mt-1`} /></label>
        <label className="text-sm font-bold">Teléfono<input name="telefono" className={`${caja.campo} mt-1`} /></label>
        <label className="text-sm font-bold">Mail<input name="email" className={`${caja.campo} mt-1`} /></label>
        <label className="text-sm font-bold">Clave de ingreso<input name="pin" required className={`${caja.campo} mt-1`} /></label>
        <button type="submit" disabled={pending} className={`${caja.primario} sm:col-span-2`}>
          Cargar franquicia
        </button>
      </form>
      <ul className="mt-4 space-y-2">
        {locales.length === 0 && <li className="text-sm">Todavía no hay franquicias cargadas.</li>}
        {locales.map((local) => (
          <li key={local.id} className="rounded-2xl border border-neutral-200 bg-white px-3 py-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <span className="font-black">{local.nombre}</span>
                {local.casa && <span className="ml-2 text-xs font-bold uppercase text-neutral-500">Actual</span>}
                <span className="block text-neutral-600">{local.titular} · {local.direccion || "Sin dirección"}</span>
              </span>
              <span className="flex flex-wrap gap-2">
                <button type="button" className={caja.boton} onClick={() => setEditando(editando === local.id ? null : local.id)}>
                  Modificar
                </button>
                {!local.casa && (
                  <button
                    type="button"
                    className={caja.boton}
                    onClick={() => {
                      const data = new FormData();
                      data.set("id", local.id);
                      data.set("recibe", local.recibePedidos ? "0" : "1");
                      start(async () => {
                        const r = await guardarRecepcionFranquiciaCaja(data);
                        setAviso(r?.ok || r?.error || "");
                        if (r?.ok) router.refresh();
                      });
                    }}
                  >
                    {local.recibePedidos ? "Recibe pedidos" : "Pedidos en pausa"}
                  </button>
                )}
              </span>
            </div>
            {editando === local.id && (
              <form
                className="mt-3 grid gap-2 sm:grid-cols-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  data.set("id", local.id);
                  start(async () => {
                    const r = await actualizarFranquiciaCaja(data);
                    setAviso(r?.ok || r?.error || "");
                    if (r?.ok) {
                      setEditando(null);
                      router.refresh();
                    }
                  });
                }}
              >
                <label className="text-xs font-bold">Nombre<input name="nombre" defaultValue={local.nombre} required className={`${caja.campo} mt-1`} /></label>
                <label className="text-xs font-bold">Titular<input name="titular" defaultValue={local.titular} className={`${caja.campo} mt-1`} /></label>
                <label className="text-xs font-bold">Dirección<input name="direccion" defaultValue={local.direccion} className={`${caja.campo} mt-1`} /></label>
                <label className="text-xs font-bold">Teléfono<input name="telefono" defaultValue={local.telefono} className={`${caja.campo} mt-1`} /></label>
                <button type="submit" disabled={pending} className={`${caja.primario} sm:col-span-2`}>
                  Guardar cambios
                </button>
              </form>
            )}
          </li>
        ))}
      </ul>
      <h3 className="mt-8 font-display text-2xl font-bold">Pedidos que llegaron</h3>
      <p className="mt-2 text-sm text-neutral-600">
        Ponés el precio de reventa. Al entregar, la mercadería entra en el stock de esa franquicia.
      </p>
      {aviso && <p className="mt-3 text-sm font-bold">{aviso}</p>}
      <ul className="mt-4 space-y-4">
        {pedidos.length === 0 && <li className="text-sm">Todavía no hay pedidos de franquicia.</li>}
        {pedidos.map((pedido) => (
          <li key={pedido.id} className="rounded-2xl border border-neutral-200 bg-white p-4">
            <p className="font-black">
              Pedido {pedido.numero} · {pedido.franquiciadoNombre} · {pedido.estado}
            </p>
            <ul className="mt-3 space-y-2">
              {pedido.lineas.map((l) => (
                <li key={l.productoId} className="grid gap-2 sm:grid-cols-[1fr_8rem] sm:items-center">
                  <span className="text-sm">
                    <span className="font-bold">{l.cantidad} × {nombreVitrina(l.nombre)}</span>
                    <span className="block text-xs text-neutral-500">{l.grupo} · {l.codigo}</span>
                  </span>
                  <label className="text-xs font-bold">
                    Precio franquicia
                    <input
                      inputMode="numeric"
                      defaultValue={l.precioFranquicia ? String(l.precioFranquicia) : ""}
                      onChange={(e) =>
                        setPrecios((prev) => ({
                          ...prev,
                          [`${pedido.id}:${l.productoId}`]: e.target.value.replace(/\D/g, ""),
                        }))
                      }
                      className={`${caja.campo} mt-1`}
                    />
                  </label>
                </li>
              ))}
            </ul>
            {pedido.estado !== "entregado" && (
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" disabled={pending} className={caja.boton} onClick={() => guardar(pedido, false)}>
                  Guardar precios
                </button>
                <button type="button" disabled={pending} className={caja.primario} onClick={() => guardar(pedido, true)}>
                  Cotizar y entregar
                </button>
              </div>
            )}
            {pedido.estado !== "armado" && (
              <p className="mt-2 text-sm font-semibold">
                Total franquicia {formatoPesos(pedido.lineas.reduce((s, l) => s + (l.precioFranquicia ?? 0) * l.cantidad, 0))}
              </p>
            )}
          </li>
        ))}
      </ul>
      <button type="button" className={`${caja.boton} mt-6`} onClick={onVolver}>
        Volver
      </button>
    </section>
  );
}
