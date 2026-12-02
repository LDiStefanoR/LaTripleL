# -*- coding: utf-8 -*-
"""Actualiza stock, costo y precio de venta con el listado ProductosTPV."""
from __future__ import annotations

import importlib.util
import json
import re
import unicodedata
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
XLS = Path(r"C:\Users\leord\Downloads\ProductosTPV 2-12.xls")
TURSO = DATA / "productos.turso.json"

spec = importlib.util.spec_from_file_location(
    "importar_historico_tpv",
    ROOT / "scripts" / "importar-historico-tpv.py",
)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


def norm(texto: str) -> str:
    n = unicodedata.normalize("NFD", texto or "")
    n = "".join(c for c in n if unicodedata.category(c) != "Mn")
    n = re.sub(r"[^a-z0-9]+", " ", n.lower())
    return re.sub(r"\s+", " ", n).strip()


def codigo_clave(valor) -> str:
    texto = str(valor or "").strip()
    if re.fullmatch(r"\d+\.0", texto):
        texto = texto[:-2]
    return texto.lower()


def load(nombre, vacio):
    ruta = DATA / nombre
    if not ruta.exists():
        return vacio
    return json.loads(ruta.read_text(encoding="utf-8"))


def save(nombre, valor):
    (DATA / nombre).write_text(
        json.dumps(valor, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def main():
    filas = mod.parse_xls_productos(XLS)
    productos = load("productos.json", [])
    if TURSO.exists():
        remotos = json.loads(TURSO.read_text(encoding="utf-8"))
        codigos = {codigo_clave(p.get("codigo")) for p in productos}
        barras = {
            b
            for p in productos
            for b in (p.get("codigosBarra") or [])
        }
        sumados = 0
        for remoto in remotos:
            clave = codigo_clave(remoto.get("codigo"))
            propias = set(remoto.get("codigosBarra") or [])
            if clave and clave in codigos:
                continue
            if propias and propias & barras:
                continue
            productos.append(remoto)
            if clave:
                codigos.add(clave)
            barras.update(propias)
            sumados += 1
        print("sumados desde turso", sumados)

    proveedores = load("proveedores.json", [])
    rubros = load("rubros.json", [])
    claves_rubro = {r["clave"] for r in rubros}

    def prov_id(nombre: str) -> str:
        limpio = re.sub(r"\s+", " ", nombre).strip()
        if not limpio:
            return ""
        for p in proveedores:
            if p["nombre"].strip().lower() == limpio.lower():
                return p["id"]
        pid = str(uuid.uuid5(uuid.NAMESPACE_URL, "prov:" + norm(limpio)))
        proveedores.append(
            {"id": pid, "nombre": limpio, "telefono": "", "nota": "Importado TPV 2-12"}
        )
        return pid

    por_codigo = {}
    por_barra = {}
    por_nombre = {}
    for producto in productos:
        clave = codigo_clave(producto.get("codigo"))
        if clave and clave not in por_codigo:
            por_codigo[clave] = producto
        for barra in producto.get("codigosBarra") or []:
            if barra and barra not in por_barra:
                por_barra[barra] = producto
        nombre = norm(producto.get("nombre") or "")
        if nombre and nombre not in por_nombre:
            por_nombre[nombre] = producto

    usados = set()
    actualizados = 0
    nuevos = 0
    por_codigo_n = 0
    por_barra_n = 0
    por_nombre_n = 0
    repetidos = 0

    for fila in filas:
        actual = por_codigo.get(codigo_clave(fila["codigo"]))
        via = "codigo"
        if not actual:
            for barra in fila["codigosBarra"]:
                actual = por_barra.get(barra)
                if actual:
                    via = "barra"
                    break
        if not actual:
            actual = por_nombre.get(norm(fila["nombre"]))
            if actual:
                via = "nombre"
        if actual and id(actual) in usados:
            repetidos += 1
            actual = None
            via = "nuevo"
        if actual:
            usados.add(id(actual))
            if via == "codigo":
                por_codigo_n += 1
            elif via == "barra":
                por_barra_n += 1
            else:
                por_nombre_n += 1
            actualizados += 1
        else:
            actual = {
                "id": "tpv-" + fila["codigo"],
                "imagen": "",
                "descripcion": "",
            }
            productos.append(actual)
            usados.add(id(actual))
            nuevos += 1
            via = "nuevo"

        actual["codigo"] = fila["codigo"]
        actual["nombre"] = fila["nombre"]
        actual["seccion"] = fila["seccion"]
        actual["precio"] = fila["precio"]
        actual["costo"] = fila["costo"]
        actual["stock"] = fila["stock"]
        actual["stockMinimo"] = fila["stockMinimo"]
        if fila["margen"] is not None:
            actual["margen"] = fila["margen"]
        pid = prov_id(fila["proveedor"])
        if pid:
            actual["proveedorId"] = pid
        barras = list(actual.get("codigosBarra") or [])
        for barra in fila["codigosBarra"]:
            if barra not in barras:
                barras.append(barra)
        actual["codigosBarra"] = barras
        actual["mostrarEnCaja"] = True
        por_codigo[codigo_clave(fila["codigo"])] = actual
        for barra in barras:
            por_barra[barra] = actual
        por_nombre[norm(fila["nombre"])] = actual
        if fila["seccion"] not in claves_rubro:
            rubros.append({"clave": fila["seccion"], "etiqueta": fila["seccion"].title()})
            claves_rubro.add(fila["seccion"])

    en_cero = 0
    for producto in productos:
        if id(producto) in usados:
            continue
        if producto.get("stock") != 0:
            en_cero += 1
        producto["stock"] = 0

    save("productos.json", productos)
    save("proveedores.json", proveedores)
    save("rubros.json", rubros)
    con_stock = sum(1 for p in productos if (p.get("stock") or 0) > 0)
    print(
        json.dumps(
            {
                "excel": len(filas),
                "catalogo": len(productos),
                "actualizados": actualizados,
                "porCodigo": por_codigo_n,
                "porBarra": por_barra_n,
                "porNombre": por_nombre_n,
                "nuevos": nuevos,
                "repetidos": repetidos,
                "stockEnCero": en_cero,
                "conStock": con_stock,
                "proveedores": len(proveedores),
                "rubros": len(rubros),
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
