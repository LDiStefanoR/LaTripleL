# -*- coding: utf-8 -*-
"""Corrige códigos, barras, nombres y costos con el PDF del TPV."""
from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
PDF = Path(r"C:\Users\leord\Downloads\ProductosTPV 2-12.pdf")

EMPLEADO = re.compile(
    r"\s+(?:iara|leyla|gisela|leonardo)(?:\s+\w\.?)?\s*$",
    re.I,
)
BASURA_ID = {
    "tpv-proveedor",
    "tpv-agustina-monthelado",
    "tpv-coto",
    "tpv-das-mayorista",
    "tpv-j-y-m",
    "tpv-los-nietos",
    "tpv-marve-pack",
    "tpv-mi-cocacola",
    "tpv-naty-hermana-ley",
    "tpv-otros",
    "tpv-proveedor-de-bebidas",
    "tpv-proveedor-de-cigarrillos",
    "tpv-tadeo-vapers",
    "tpv-tyna-srl",
    "mov-30",
}


def norm(texto: str) -> str:
    n = unicodedata.normalize("NFD", texto or "")
    n = "".join(c for c in n if unicodedata.category(c) != "Mn")
    n = re.sub(r"[^a-z0-9]+", " ", n.lower())
    return re.sub(r"\s+", " ", n).strip()


def limpiar_nombre(texto: str) -> str:
    limpio = EMPLEADO.sub("", texto or "")
    return re.sub(r"\s+", " ", limpio).strip(" .-")


def money(texto: str) -> int:
    t = texto.strip().replace(".", "").replace(" ", "").replace(",", ".")
    try:
        return int(round(float(t)))
    except ValueError:
        return 0


def entero(texto: str) -> int:
    t = texto.strip().replace(".", "").replace(" ", "").replace(",", ".")
    try:
        return int(round(float(t)))
    except ValueError:
        return 0


def codigo_lindo(valor) -> bool:
    return bool(re.fullmatch(r"\d{1,4}", str(valor or "").strip()))


def parse_pdf(path: Path):
    doc = pymupdf.open(path)
    filas = []
    for page in doc:
        grupos: dict[float, list] = {}
        for w in page.get_text("words"):
            y = round(w[1], 0)
            grupos.setdefault(y, []).append(w)
        for y in sorted(grupos):
            ws = sorted(grupos[y], key=lambda w: w[0])
            codigo = " ".join(w[4] for w in ws if w[0] < 70).strip()
            if not codigo or codigo.lower() in {"codigo", "listado", "pagina", "página", "triple", "garay"}:
                continue
            barra = " ".join(w[4] for w in ws if 70 <= w[0] < 180).strip()
            nombre = " ".join(w[4] for w in ws if 180 <= w[0] < 430).strip()
            coste = " ".join(w[4] for w in ws if 430 <= w[0] < 485).strip()
            precio = " ".join(w[4] for w in ws if 485 <= w[0] < 530).strip()
            stock = " ".join(w[4] for w in ws if 575 <= w[0] < 616).strip()
            minimo = " ".join(w[4] for w in ws if 616 <= w[0] < 640).strip()
            seccion = " ".join(w[4] for w in ws if 640 <= w[0] < 698).strip()
            if not nombre or (not re.search(r"\d", precio) and not re.search(r"\d", coste)):
                continue
            barras = []
            b = re.sub(r"\s+", "", barra)
            if re.fullmatch(r"\d{6,}", b):
                barras.append(b)
            costo = money(coste)
            venta = money(precio)
            margen = round((venta - costo) * 1000 / costo) / 10 if costo > 0 and venta > 0 else None
            filas.append(
                {
                    "codigo": codigo,
                    "nombre": re.sub(r"\s+", " ", nombre).strip(),
                    "codigosBarra": barras,
                    "costo": costo,
                    "precio": venta,
                    "stock": entero(stock),
                    "stockMinimo": entero(minimo),
                    "seccion": re.sub(r"\s+", " ", seccion).strip().upper() or "ALMACEN GENERAL",
                    "margen": margen,
                }
            )
    return filas


def mejor_pdf(nombre: str, filas: list[dict]):
    n = norm(limpiar_nombre(nombre))
    if len(n) < 8:
        return None
    exactos = [f for f in filas if norm(f["nombre"]) == n]
    if len(exactos) == 1:
        return exactos[0]
    empieza = [f for f in filas if norm(f["nombre"]).startswith(n) or n.startswith(norm(f["nombre"]))]
    empieza = [f for f in empieza if min(len(norm(f["nombre"])), len(n)) >= 12]
    if not empieza:
        return None
    empieza.sort(key=lambda f: abs(len(norm(f["nombre"])) - len(n)))
    if len(empieza) > 1 and abs(len(norm(empieza[0]["nombre"])) - len(n)) == abs(len(norm(empieza[1]["nombre"])) - len(n)):
        return None
    return empieza[0]


def main():
    filas = parse_pdf(PDF)
    por_codigo = {f["codigo"].lower(): f for f in filas}
    productos = json.loads((DATA / "productos.json").read_text(encoding="utf-8"))
    ocupados = {str(p.get("codigo")) for p in productos if codigo_lindo(p.get("codigo"))}

    def nuevo_codigo() -> str:
        n = 1001
        while str(n) in ocupados:
            n += 1
        ocupados.add(str(n))
        return str(n)

    borrados = []
    renombrados = []
    recodificados = []
    barras = 0
    costos = 0
    quedaron = []

    for p in list(productos):
        if p.get("id") in BASURA_ID:
            productos.remove(p)
            borrados.append(p.get("codigo"))
            continue
        oficial = por_codigo.get(str(p.get("codigo") or "").strip().lower())
        if not oficial and not codigo_lindo(p.get("codigo")):
            oficial = mejor_pdf(p.get("nombre") or "", filas)
            duplicado = None
            if oficial:
                duplicado = next(
                    (o for o in productos if o is not p and str(o.get("codigo")) == oficial["codigo"]),
                    None,
                )
            if duplicado and (p.get("stock") or 0) <= 0:
                productos.remove(p)
                borrados.append(f"{p.get('codigo')} -> {oficial['codigo']}")
                continue
        if oficial:
            if not p.get("codigosBarra") and oficial["codigosBarra"]:
                p["codigosBarra"] = list(oficial["codigosBarra"])
                barras += 1
            elif oficial["codigosBarra"]:
                actuales = list(p.get("codigosBarra") or [])
                for b in oficial["codigosBarra"]:
                    if b not in actuales:
                        actuales.append(b)
                        barras += 1
                p["codigosBarra"] = actuales
            if oficial["costo"] > 0 and not p.get("costo"):
                p["costo"] = oficial["costo"]
                if oficial["margen"] is not None:
                    p["margen"] = oficial["margen"]
                if not p.get("precio") and oficial["precio"]:
                    p["precio"] = oficial["precio"]
                costos += 1
        nombre = limpiar_nombre(p.get("nombre") or "")
        if nombre and nombre != p.get("nombre"):
            renombrados.append(f"{p.get('codigo')}: {p.get('nombre')} -> {nombre}")
            p["nombre"] = nombre
        if not codigo_lindo(p.get("codigo")):
            anterior = p.get("codigo")
            if oficial and codigo_lindo(oficial["codigo"]) and oficial["codigo"] not in ocupados:
                p["codigo"] = oficial["codigo"]
                ocupados.add(oficial["codigo"])
            else:
                p["codigo"] = nuevo_codigo()
            recodificados.append(f"{anterior} -> {p['codigo']} | {p.get('nombre')}")

    grupos: dict[str, list] = {}
    for p in productos:
        grupos.setdefault(norm(p.get("nombre") or ""), []).append(p)
    for nombre, grupo in grupos.items():
        if not nombre or len(grupo) < 2:
            continue
        grupo.sort(key=lambda p: (0 if codigo_lindo(p.get("codigo")) else 1, len(str(p.get("codigo")))))
        queda = grupo[0]
        for otro in grupo[1:]:
            if not queda.get("codigosBarra") and otro.get("codigosBarra"):
                queda["codigosBarra"] = list(otro["codigosBarra"])
                barras += 1
            if not queda.get("costo") and otro.get("costo"):
                queda["costo"] = otro["costo"]
                if otro.get("margen") is not None:
                    queda["margen"] = otro["margen"]
                costos += 1
            if (queda.get("stock") or 0) <= 0 and (otro.get("stock") or 0) > 0:
                queda["stock"] = otro["stock"]
            productos.remove(otro)
            borrados.append(f"{otro.get('codigo')} duplicado de {queda.get('codigo')}")

    (DATA / "productos.json").write_text(
        json.dumps(productos, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    feos = [p for p in productos if not codigo_lindo(p.get("codigo"))]
    sin_costo = [p for p in productos if not p.get("costo")]
    sin_barra = [p for p in productos if not p.get("codigosBarra")]
    con_iara = [p for p in productos if re.search(r"iara|leyla|gisela", p.get("nombre") or "", re.I)]
    print(
        json.dumps(
            {
                "pdf": len(filas),
                "catalogo": len(productos),
                "borrados": len(borrados),
                "recodificados": len(recodificados),
                "nombres": len(renombrados),
                "barrasNuevas": barras,
                "costosNuevos": costos,
                "siguenFeos": len(feos),
                "sinCosto": len(sin_costo),
                "sinBarra": len(sin_barra),
                "conEmpleado": len(con_iara),
            },
            ensure_ascii=False,
        )
    )
    print("--- recodificados ---")
    for linea in recodificados:
        print(linea)
    print("--- sin costo ---")
    for p in sin_costo:
        print(p.get("codigo"), p.get("nombre"), p.get("precio"))


if __name__ == "__main__":
    main()
