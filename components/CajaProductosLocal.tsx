"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { guardarProductoLocal, subirImagenProducto, type EstadoImagen } from "@/app/acciones/imagenes";
import { caja } from "@/components/caja-estilo";
import type { ProductoCaja } from "@/components/CajaPanel";
import { digitosMonto, formatoPesos, nombreVitrina, textoMonto } from "@/lib/format";

function norm(texto: string) {
  return texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Achica fotos pesadas del celular antes de subirlas. */
async function prepararFoto(archivo: File): Promise<Blob> {
  if (archivo.size < 1.5 * 1024 * 1024) return archivo;
  try {
    const bitmap = await createImageBitmap(archivo);
    const escala = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
    const lienzo = document.createElement("canvas");
    lienzo.width = Math.round(bitmap.width * escala);
    lienzo.height = Math.round(bitmap.height * escala);
    lienzo.getContext("2d")?.drawImage(bitmap, 0, 0, lienzo.width, lienzo.height);
    const blob = await new Promise<Blob | null>((ok) => lienzo.toBlob(ok, "image/jpeg", 0.85));
    return blob ?? archivo;
  } catch {
    return archivo;
  }
}

export function ProductosLocal({
  productos,
  rubros,
  onVolver,
}: {
  productos: ProductoCaja[];
  rubros: { clave: string; etiqueta: string }[];
  onVolver: () => void;
}) {
  const [q, setQ] = useState("");
  const [seccion, setSeccion] = useState("");
  const [sinFoto, setSinFoto] = useState(false);
  const [elegido, setElegido] = useState<string | null>(null);
  const [limite, setLimite] = useState(60);
  const faltanFoto = productos.filter((p) => !p.imagen?.trim()).length;
  const lista = useMemo(() => {
    const t = norm(q.trim());
    return productos.filter((p) => {
      if (sinFoto && p.imagen?.trim()) return false;
      if (seccion && p.seccion !== seccion) return false;
      if (!t) return true;
      return norm(p.nombre).includes(t) || norm(p.codigo).includes(t) || (p.codigosBarra ?? []).some((c) => norm(c).includes(t));
    });
  }, [productos, q, seccion, sinFoto]);
  const producto = productos.find((p) => p.id === elegido) ?? null;
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (elegido && window.matchMedia("(max-width: 1023px)").matches) panel.current?.scrollIntoView({ block: "start" });
  }, [elegido]);

  return (
    <section className="mx-auto max-w-7xl px-4 py-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className={caja.kicker}>Catálogo del local</p>
          <h2 className={caja.titulo}>Productos</h2>
          <p className="mt-1 text-sm text-neutral-600">Cambiá precios de venta, datos y fotos de tus productos.</p>
        </div>
        <button type="button" className={caja.boton} onClick={onVolver}>
          Volver
        </button>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por nombre, código o barra"
          className={`${caja.campo} min-w-[16rem] flex-1`}
        />
        <select value={seccion} onChange={(e) => setSeccion(e.target.value)} className={caja.campo.replace("w-full", "w-auto")} aria-label="Sección">
          <option value="">Todas las secciones</option>
          {rubros.map((r) => (
            <option key={r.clave} value={r.clave}>
              {r.etiqueta}
            </option>
          ))}
        </select>
        <button
          type="button"
          aria-pressed={sinFoto}
          onClick={() => setSinFoto((v) => !v)}
          className={`rounded-xl border px-3 py-2 text-sm font-bold ${sinFoto ? caja.chipActivo : caja.chipIdle}`}
        >
          📷 Sin imagen ({faltanFoto})
        </button>
      </div>
      <p className="mt-2 text-sm font-semibold text-neutral-500">{lista.length} productos</p>

      <div className="mt-3 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className={producto ? "order-2 lg:order-1" : ""}>
          <ul className="grid gap-2 sm:grid-cols-2">
            {lista.slice(0, limite).map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => setElegido(p.id)}
                  className={`flex w-full items-center gap-3 rounded-2xl border bg-white p-2 text-left shadow-sm transition hover:border-movipack/40 ${
                    elegido === p.id ? "border-movipack ring-2 ring-movipack/20" : "border-neutral-200"
                  }`}
                >
                  <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-neutral-100 text-center text-[10px] font-bold text-neutral-400">
                    {p.imagen?.trim() ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.imagen} alt="" loading="lazy" className="h-full w-full object-contain" />
                    ) : (
                      "Sin imagen"
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-sm font-bold leading-tight">{nombreVitrina(p.nombre)}</span>
                    <span className="block text-xs text-neutral-500">
                      {p.codigo} · Stock {p.stock ?? "—"}
                    </span>
                  </span>
                  <span className="shrink-0 font-display text-lg font-bold text-movipack">{formatoPesos(p.precio)}</span>
                </button>
              </li>
            ))}
          </ul>
          {lista.length === 0 && <p className={`${caja.panel} p-6 text-sm font-semibold text-neutral-500`}>No hay productos con ese filtro.</p>}
          {lista.length > limite && (
            <button type="button" className={`${caja.boton} mt-3`} onClick={() => setLimite((n) => n + 60)}>
              Ver más
            </button>
          )}
        </div>
        <div ref={panel} className={`${producto ? "order-1 lg:order-2" : ""} scroll-mt-3 lg:sticky lg:top-4`}>
          {producto ? (
            <EditorProductoLocal key={producto.id} producto={producto} rubros={rubros} onCerrar={() => setElegido(null)} />
          ) : (
            <p className={`${caja.panel} p-4 text-sm text-neutral-600`}>Elegí un producto para editarlo.</p>
          )}
        </div>
      </div>
    </section>
  );
}

function EditorProductoLocal({
  producto,
  rubros,
  onCerrar,
}: {
  producto: ProductoCaja;
  rubros: { clave: string; etiqueta: string }[];
  onCerrar: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [aviso, setAviso] = useState<EstadoImagen>(null);
  const [nombre, setNombre] = useState(producto.nombre);
  const [seccion, setSeccion] = useState(producto.seccion);
  const [precio, setPrecio] = useState(String(producto.precio));
  const [minimo, setMinimo] = useState(producto.stockMinimo == null ? "" : String(producto.stockMinimo));
  const [barras, setBarras] = useState((producto.codigosBarra ?? []).join(", "));
  const [enCaja, setEnCaja] = useState(producto.mostrarEnCaja);
  const costo = producto.costo;
  const venta = Number(precio) || 0;

  function correr(tarea: () => Promise<EstadoImagen>) {
    setAviso(null);
    start(async () => {
      try {
        const r = await tarea();
        setAviso(r);
        if (r?.ok) router.refresh();
      } catch {
        setAviso({ error: "No se pudo guardar. Probá de nuevo." });
      }
    });
  }

  return (
    <div className={`${caja.panel} grid gap-3 p-4`}>
      <div className="flex items-start justify-between gap-2">
        <p className="font-display text-xl font-bold leading-tight">{nombreVitrina(producto.nombre)}</p>
        <button type="button" className="text-sm font-bold text-neutral-500" onClick={onCerrar}>
          Cerrar
        </button>
      </div>
      {aviso?.error && <p className={caja.avisoErrorPlano}>{aviso.error}</p>}
      {aviso?.ok && <p className={caja.avisoOkPlano}>{aviso.ok}</p>}
      <div className="flex items-center gap-3">
        <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-neutral-100 text-xs font-bold text-neutral-400">
          {producto.imagen?.trim() ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={producto.imagen} alt={producto.nombre} className="h-full w-full object-contain" />
          ) : (
            "Sin imagen"
          )}
        </div>
        <label className={`${caja.boton} cursor-pointer ${pending ? "pointer-events-none opacity-50" : ""}`}>
          📷 {producto.imagen?.trim() ? "Cambiar imagen" : "Cargar imagen"}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            aria-label="Imagen del producto"
            onChange={(e) => {
              const archivo = e.target.files?.[0];
              e.target.value = "";
              if (!archivo) return;
              correr(async () => {
                const foto = await prepararFoto(archivo);
                const data = new FormData();
                data.set("productoId", producto.id);
                data.set("imagen", foto, archivo.name);
                return subirImagenProducto(data);
              });
            }}
          />
        </label>
      </div>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData();
          data.set("productoId", producto.id);
          data.set("nombre", nombre);
          data.set("seccion", seccion);
          data.set("precio", precio);
          data.set("stockMinimo", minimo);
          data.set("barras", barras);
          data.set("mostrarEnCaja", enCaja ? "1" : "0");
          correr(() => guardarProductoLocal(data));
        }}
      >
        <label className="text-sm font-bold">
          Precio de venta
          <input
            value={textoMonto(precio)}
            onChange={(e) => setPrecio(digitosMonto(e.target.value))}
            inputMode="numeric"
            required
            className={`${caja.campo} mt-1 text-lg`}
          />
        </label>
        <p className="text-xs font-semibold text-neutral-600">
          Código {producto.codigo} · Stock {producto.stock ?? "—"} · Costo {costo ? formatoPesos(costo) : "—"}
          {costo && venta > 0 ? ` · Ganancia ${formatoPesos(venta - costo)} (${Math.round(((venta - costo) / costo) * 1000) / 10}%)` : ""}
        </p>
        <label className="text-sm font-bold">
          Nombre
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} required className={`${caja.campo} mt-1`} />
        </label>
        <label className="text-sm font-bold">
          Sección
          <select value={seccion} onChange={(e) => setSeccion(e.target.value)} className={`${caja.campo} mt-1`}>
            {rubros.map((r) => (
              <option key={r.clave} value={r.clave}>
                {r.etiqueta}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-bold">
          Stock mínimo
          <input value={minimo} onChange={(e) => setMinimo(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder="Sin mínimo" className={`${caja.campo} mt-1`} />
        </label>
        <label className="text-sm font-bold">
          Códigos de barra
          <input value={barras} onChange={(e) => setBarras(e.target.value)} placeholder="Separados por coma" className={`${caja.campo} mt-1`} />
        </label>
        <label className="flex items-center gap-2 text-sm font-bold">
          <input type="checkbox" checked={enCaja} onChange={(e) => setEnCaja(e.target.checked)} className="h-4 w-4" />
          Mostrar en caja
        </label>
        <button type="submit" disabled={pending} className={caja.primario}>
          {pending ? "Guardando…" : "Guardar cambios"}
        </button>
      </form>
    </div>
  );
}
