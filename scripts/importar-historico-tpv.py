# -*- coding: utf-8 -*-
"""Importa stock (ProductosTPV) y movimientos/clientes desde los PDF del TPV."""
from __future__ import annotations

import json
import re
import unicodedata
import uuid
from collections import defaultdict
from datetime import datetime, timezone, timedelta
from pathlib import Path

import pymupdf
import xlrd

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
XLS_PROD = Path(r"C:\Users\leord\Downloads\ProductosTPV al 29-11.xls")
PDF_PROD = Path(r"C:\Users\leord\Downloads\ProductosTPV 12-10 (1).pdf")
PDF_MOV = Path(r"C:\Users\leord\Downloads\Productos 30-11 pdf.pdf")
AR = timezone(timedelta(hours=-3))

MONEY = re.compile(r"^-?\d{1,3}(?:\.\d{3})*,\d{2}$|^-?\d+,\d{2}$")
DATE = re.compile(r"^(\d{2})/(\d{2})/(\d{4})$")


def slug(texto: str) -> str:
    n = unicodedata.normalize("NFD", texto)
    n = "".join(c for c in n if unicodedata.category(c) != "Mn")
    n = re.sub(r"[^a-z0-9]+", "-", n.lower()).strip("-")
    return n or "cliente"


def money(texto: str) -> int | None:
    t = texto.strip().replace(".", "").replace(" ", "")
    if "," in t:
        t = t.replace(",", ".")
    try:
        return int(round(float(t)))
    except ValueError:
        return None


def num(texto: str) -> float | None:
    t = texto.strip().replace(".", "").replace(" ", "").replace(",", ".")
    try:
        return float(t)
    except ValueError:
        return None


def title_name(texto: str) -> str:
    limpio = re.sub(r"\s+", " ", texto).strip(" .")
    if not limpio:
        return ""
    partes = []
    for p in limpio.split(" "):
        if p.lower() in {"de", "del", "la", "las", "los", "y"}:
            partes.append(p.lower())
        else:
            partes.append(p[:1].upper() + p[1:].lower() if p else p)
    return " ".join(partes)


def iso_from_date(d: str, hora="12:00:00") -> str:
    m = DATE.match(d)
    if not m:
        return datetime.now(AR).isoformat()
    dt = datetime(int(m.group(3)), int(m.group(2)), int(m.group(1)), 12, 0, 0, tzinfo=AR)
    return dt.isoformat()


def words_page(page):
    rows: dict[float, list] = defaultdict(list)
    for w in page.get_text("words"):
        rows[round(w[1], 1)].append(w)
    out = []
    for y in sorted(rows):
        ws = sorted(rows[y], key=lambda x: x[0])
        out.append((y, ws))
    return out


def col_text(ws, x0, x1):
    return " ".join(w[4] for w in ws if x0 <= w[0] < x1).strip()


def parse_productos(doc):
    productos = []
    actual = None
    for page in doc:
        for y, ws in words_page(page):
            text = " ".join(w[4] for w in ws)
            if "Codigo" in text and "Nombre" in text:
                continue
            if text.startswith("Página") or text.startswith("Listado") or text.startswith("Triple") or text.startswith("Garay"):
                continue
            if DATE.match(text.strip()):
                continue
            codigo = col_text(ws, 0, 80)
            barra = col_text(ws, 80, 190)
            nombre = col_text(ws, 190, 440)
            coste = col_text(ws, 440, 490)
            precio = col_text(ws, 490, 532)
            stock = col_text(ws, 575, 616)
            minimo = col_text(ws, 616, 638)
            seccion = col_text(ws, 638, 698)
            proveedor = col_text(ws, 698, 900)
            if codigo and not codigo.lower().startswith("pag"):
                actual = {
                    "codigo": codigo.strip(),
                    "barra": barra.strip(),
                    "nombre": nombre.strip(),
                    "coste": coste,
                    "precio": precio,
                    "stock": stock,
                    "min": minimo,
                    "seccion": seccion,
                    "proveedor": proveedor,
                }
                productos.append(actual)
            elif actual:
                if nombre:
                    actual["nombre"] = (actual["nombre"] + " " + nombre).strip()
                if seccion:
                    actual["seccion"] = (actual["seccion"] + " " + seccion).strip()
                if proveedor:
                    actual["proveedor"] = (actual["proveedor"] + " " + proveedor).strip()
                if barra and not actual["barra"]:
                    actual["barra"] = barra
    limpios = []
    vistos = set()
    for p in productos:
        codigo = p["codigo"].strip()
        nombre = re.sub(r"\s+", " ", p["nombre"]).strip()
        if not codigo or not nombre:
            continue
        if codigo.lower() in {"codigo", "listado"}:
            continue
        if codigo in vistos:
            continue
        vistos.add(codigo)
        costo = money(p["coste"]) or 0
        precio = money(p["precio"]) or 0
        stock_n = num(p["stock"])
        min_n = num(p["min"])
        seccion = re.sub(r"\s+", " ", p["seccion"]).strip().upper() or "ALMACEN GENERAL"
        proveedor = re.sub(r"\s+", " ", p["proveedor"]).strip()
        margen = None
        if costo > 0 and precio > 0:
            margen = round((precio - costo) * 1000 / costo) / 10
        barras = []
        b = re.sub(r"\s+", "", p["barra"])
        if re.fullmatch(r"\d{6,}", b):
            barras.append(b)
        limpios.append(
            {
                "codigo": codigo,
                "nombre": nombre,
                "costo": costo,
                "precio": precio,
                "stock": int(round(stock_n)) if stock_n is not None else 0,
                "stockMinimo": int(round(min_n)) if min_n is not None else 0,
                "seccion": seccion,
                "proveedor": proveedor,
                "margen": margen,
                "codigosBarra": barras,
            }
        )
    return limpios


def parse_xls_productos(path: Path):
    wb = xlrd.open_workbook(str(path))
    hoja = wb.sheet_by_index(0)
    limpios = []
    vistos = set()
    for r in range(hoja.nrows):
        codigo_c = hoja.cell_value(r, 0)
        nombre = str(hoja.cell_value(r, 3)).strip()
        precio_c = hoja.cell_value(r, 9)
        coste_c = hoja.cell_value(r, 8)
        stock_c = hoja.cell_value(r, 11)
        min_c = hoja.cell_value(r, 12)
        seccion = str(hoja.cell_value(r, 13)).strip()
        proveedor = str(hoja.cell_value(r, 15)).strip() if hoja.ncols > 15 else ""
        barra_c = hoja.cell_value(r, 1)
        if isinstance(codigo_c, float):
            codigo = str(int(codigo_c)) if codigo_c == int(codigo_c) else str(codigo_c)
        else:
            codigo = str(codigo_c).strip()
        if not codigo or not nombre or not seccion:
            continue
        if not isinstance(precio_c, (int, float)):
            continue
        if codigo.lower() in {"codigo", "listado", "triple l"}:
            continue
        if codigo in vistos:
            continue
        vistos.add(codigo)
        costo = int(round(float(coste_c))) if isinstance(coste_c, (int, float)) else 0
        precio = int(round(float(precio_c)))
        stock_n = int(round(float(stock_c))) if isinstance(stock_c, (int, float)) else 0
        min_n = int(round(float(min_c))) if isinstance(min_c, (int, float)) else 0
        seccion_u = re.sub(r"\s+", " ", seccion).strip().upper() or "ALMACEN GENERAL"
        margen = None
        if costo > 0 and precio > 0:
            margen = round((precio - costo) * 1000 / costo) / 10
        barras = []
        if isinstance(barra_c, float):
            b = str(int(barra_c)) if barra_c == int(barra_c) else str(barra_c)
        else:
            b = re.sub(r"\s+", "", str(barra_c or ""))
        if re.fullmatch(r"\d{6,}", b):
            barras.append(b)
        limpios.append(
            {
                "codigo": codigo,
                "nombre": re.sub(r"\s+", " ", nombre).strip(),
                "costo": costo,
                "precio": precio,
                "stock": stock_n,
                "stockMinimo": min_n,
                "seccion": seccion_u,
                "proveedor": re.sub(r"\s+", " ", proveedor).strip(),
                "margen": margen,
                "codigosBarra": barras,
            }
        )
    return limpios


PAGO_FIN = re.compile(
    r"(Contado|Transferencia|Tarjeta|Mixto|Venta no cobr(?:ada)?|Pago en Espe(?:cie)?|Pago parcial)\s*$",
    re.I,
)
EMP_FIN = re.compile(
    r"(Leyla(?:\s+H\.?)?|Leonardo(?:\s+R\.?)?|Gisela(?:\s+\S+)?|Iara(?:\s+H(?:eredia)?\.?)?)\s*$",
    re.I,
)
MONEY_FIND = re.compile(r"-?\d{1,3}(?:\.\d{3})*,\d{2}|-?\d+,\d{2}")


def parse_data_line(text: str):
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) < 10 or not DATE.match(text[:10]):
        return None
    fecha = text[:10]
    rest = text[10:].strip()
    moneys = list(MONEY_FIND.finditer(rest))
    if len(moneys) < 2:
        return None
    total = moneys[-1].group(0)
    importe = moneys[-3].group(0) if len(moneys) >= 3 else moneys[-1].group(0)
    corte = moneys[-3].start() if len(moneys) >= 3 else moneys[-1].start()
    head = rest[:corte].strip()
    pm = PAGO_FIN.search(head)
    pago = pm.group(1) if pm else ""
    if pm:
        head = head[: pm.start()].strip()
    em = EMP_FIN.search(head)
    empleado = em.group(1) if em else ""
    if em:
        head = head[: em.start()].strip()
    nm = re.match(r"(\d+(?:\s*/\s*\d+)?)\s+(.*)$", head)
    if not nm:
        return None
    numero, mid = nm.group(1), nm.group(2).strip()
    lin = re.search(r"^(.*)\s+(\d+)\s*[xX]\s+(.*)$", mid)
    cob = re.search(r"^(.*?)\s+(Pago Pendiente de Factura:.*)$", mid, re.I)
    abo = re.search(r"^(.*?)\s+(Abono:.*)$", mid, re.I)
    if lin and "pago pendiente" not in mid.lower():
        cliente = lin.group(1).strip()
        concepto = f"{lin.group(2)} X {lin.group(3).strip()}"
    elif cob:
        cliente, concepto = cob.group(1).strip(), cob.group(2).strip()
    elif abo:
        cliente, concepto = abo.group(1).strip(), abo.group(2).strip()
    else:
        cliente, concepto = "", mid
    return {
        "fecha": fecha,
        "numero": numero.replace(" ", ""),
        "cliente": cliente,
        "concepto": concepto,
        "empleado": empleado,
        "pago": pago,
        "importe": importe,
        "total": total,
    }


def parse_movimientos(doc):
    seccion = ""
    filas = []
    for page in doc:
        for _y, ws in words_page(page):
            text = " ".join(w[4] for w in ws).strip()
            if not text:
                continue
            if text.startswith("Página") or text.startswith("Pag.") or text.startswith("Triple") or text.startswith("Garay"):
                continue
            if text.startswith("Fecha") and "Numero" in text:
                continue
            if text.startswith("Totales") or text.startswith("Total Caja") or text.startswith("Total General"):
                continue
            if text.startswith("Cobros de Deudas"):
                seccion = "cobros"
                continue
            if text.startswith("Devoluciones"):
                seccion = "devoluciones"
                continue
            if text.startswith("Gastos"):
                seccion = "gastos"
                continue
            if text.startswith("Ventas Generales"):
                seccion = "ventas"
                continue
            if text.startswith("Ventas no Cobradas"):
                seccion = "deuda"
                continue
            if text.startswith("Caja Diaria") or text.startswith("Desde ") or text.startswith("Hasta "):
                continue
            if not seccion:
                continue
            fila = parse_data_line(text)
            if not fila:
                continue
            fila["seccion"] = seccion
            filas.append(fila)
    return filas


LINEA = re.compile(r"^(\d+)\s*[xX]\s*(.+)$")
PAGO_FAC = re.compile(r"Pago Pendiente de Factura:\s*(\d+)", re.I)


def map_pago(raw: str) -> str:
    t = re.sub(r"\s+", " ", raw).strip().lower()
    if t.startswith("contado"):
        return "Contado"
    if t.startswith("transfer"):
        return "Transferencia"
    if t.startswith("tarjeta"):
        return "Tarjeta"
    if t.startswith("mixto"):
        return "Mixto"
    if "espe" in t:
        return "Pago en especie"
    if "no cobr" in t:
        return "deuda"
    if "parcial" in t:
        return "Pago parcial"
    return title_name(raw) or "Contado"


def map_empleado(raw: str) -> str:
    t = re.sub(r"\s+", " ", raw).strip().lower().replace(".", "")
    t = re.sub(r"\s*1005$", "", t)
    if t.startswith("leyla"):
        return "Leyla Heredia"
    if t.startswith("leonardo"):
        return "Administración"
    if t.startswith("gisela"):
        return "Gisela Veronica"
    if t.startswith("iara"):
        return "Iara Heredia"
    return title_name(raw) or "Administración"


ALIAS_CLIENTE = {
    "gaso nor": "Gasonor",
    "gasonor": "Gasonor",
    "local local": "Local",
    "local": "Local",
    "generico": "Cliente genérico",
    "genérico": "Cliente genérico",
    "cliente generico": "Cliente genérico",
    "cliente genérico": "Cliente genérico",
    "leonardo rodriguez": "Leonardo Rodriguez",
    "elisabet lefelman (her": "Elisabet Lefelman",
    "elisabet lefelman (hermana": "Elisabet Lefelman",
    "elisabet lefelman": "Elisabet Lefelman",
    "judith adriana lefelma": "Judith Adriana Lefelman",
    "judith adriana lefelman": "Judith Adriana Lefelman",
    "gisela veronica di stef": "Gisela Veronica Di Stefano",
    "gisela veronica di stefano": "Gisela Veronica Di Stefano",
    "iara hermana ley": "Iara Hermana Leyla",
    "marci .": "Marci",
    "marci": "Marci",
}


def map_cliente(raw: str) -> str:
    t = re.sub(r"\s+", " ", raw).strip()
    t = re.sub(r"\s*(1005|Garay 1005|Garay)\s*$", "", t, flags=re.I).strip()
    t = re.sub(r"\s*\([^)]*$", "", t).strip(" .")
    low = t.lower().replace(".", "")
    if low in ALIAS_CLIENTE:
        return ALIAS_CLIENTE[low]
    for clave, dest in ALIAS_CLIENTE.items():
        if low.startswith(clave) or clave.startswith(low) and len(low) >= 8:
            return dest
    if not t:
        return "Cliente genérico"
    return title_name(t)


def parse_linea(concepto: str):
    m = LINEA.match(concepto.strip())
    if not m:
        return None
    return int(m.group(1)), m.group(2).strip()


def agrupar_ventas(filas):
    ventas: dict[int, dict] = {}
    cobros = []
    devoluciones = []
    gastos = []
    for f in filas:
        seccion = f["seccion"]
        numero_txt = f["numero"].replace(" ", "")
        if seccion == "gastos":
            gastos.append(
                {
                    "fecha": f["fecha"],
                    "concepto": f["concepto"] or f["cliente"] or "Gasto TPV",
                    "empleado": map_empleado(f["empleado"]),
                    "total": abs(money(f["total"]) or money(f["importe"]) or 0),
                }
            )
            continue
        if seccion == "cobros":
            m = PAGO_FAC.search(f["concepto"])
            nro = int(m.group(1)) if m else None
            cobros.append(
                {
                    "fecha": f["fecha"],
                    "recibo": numero_txt,
                    "factura": nro,
                    "cliente": map_cliente(f["cliente"]),
                    "empleado": map_empleado(f["empleado"]),
                    "pago": map_pago(f["pago"]),
                    "total": money(f["total"]) or money(f["importe"]) or 0,
                }
            )
            continue
        if seccion == "devoluciones":
            partes = re.split(r"/", numero_txt)
            nro = None
            if len(partes) >= 2 and partes[-1].isdigit():
                nro = int(partes[-1])
            elif numero_txt.isdigit():
                nro = int(numero_txt)
            lin = parse_linea(f["concepto"]) or (1, f["concepto"])
            devoluciones.append(
                {
                    "fecha": f["fecha"],
                    "factura": nro,
                    "cliente": map_cliente(f["cliente"]),
                    "empleado": map_empleado(f["empleado"]),
                    "pago": map_pago(f["pago"]),
                    "cantidad": lin[0],
                    "nombre": lin[1].replace("Abono:", "").strip(),
                    "total": abs(money(f["total"]) or money(f["importe"]) or 0),
                }
            )
            continue
        if seccion not in {"ventas", "deuda"}:
            continue
        nro = None
        mnum = re.search(r"\d+", numero_txt)
        if mnum:
            nro = int(mnum.group(0))
        if not nro:
            continue
        v = ventas.get(nro)
        if not v:
            v = {
                "numero": nro,
                "fecha": f["fecha"],
                "cliente": map_cliente(f["cliente"]),
                "empleado": map_empleado(f["empleado"]),
                "pago": map_pago(f["pago"]),
                "lineas": [],
                "total": 0,
                "deuda": seccion == "deuda" or map_pago(f["pago"]) == "deuda",
            }
            ventas[nro] = v
        else:
            if map_pago(f["pago"]) == "deuda" or seccion == "deuda":
                v["deuda"] = True
            if f["cliente"] and not v["cliente"]:
                v["cliente"] = map_cliente(f["cliente"])
        concepto = f["concepto"].strip()
        if re.search(r"venta no cobr", concepto, re.I):
            v["deuda"] = True
            continue
        lin = parse_linea(concepto)
        importe = money(f["importe"]) or money(f["total"]) or 0
        if lin:
            cant, nombre = lin
            if re.search(r"venta no cobr", nombre, re.I):
                v["deuda"] = True
                continue
            precio = int(round(importe / cant)) if cant else importe
            v["lineas"].append({"nombre": nombre, "cantidad": cant, "precio": precio, "importe": importe})
        elif concepto and not PAGO_FAC.search(concepto):
            v["lineas"].append({"nombre": concepto, "cantidad": 1, "precio": importe, "importe": importe})
        if importe > 0:
            v["total"] = (v["total"] or 0) + importe
        if map_pago(f["pago"]) not in {"deuda", ""}:
            v["pago"] = map_pago(f["pago"])
    for v in list(ventas.values()):
        v["lineas"] = [l for l in v["lineas"] if l["importe"] > 0 and not re.search(r"venta no cobr", l["nombre"], re.I)]
        v["total"] = sum(l["importe"] for l in v["lineas"]) or v["total"]
        if not v["lineas"]:
            v["lineas"] = [{"nombre": "Venta TPV", "cantidad": 1, "precio": v["total"], "importe": v["total"]}]
        if v["deuda"]:
            v["pago"] = "deuda"
    return ventas, cobros, devoluciones, gastos


def load_json(nombre, vacio):
    p = DATA / nombre
    if not p.exists():
        return vacio
    return json.loads(p.read_text(encoding="utf-8"))


def save_json(nombre, valor):
    (DATA / nombre).write_text(json.dumps(valor, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main():
    print("Leyendo productos…")
    fuente_prod = XLS_PROD if XLS_PROD.exists() else PDF_PROD
    if fuente_prod.suffix.lower() in {".xls", ".xlsx"}:
        prods_pdf = parse_xls_productos(fuente_prod)
    else:
        prods_pdf = parse_productos(pymupdf.open(fuente_prod))
    print("productos", fuente_prod.name, len(prods_pdf))
    print("Leyendo movimientos…")
    filas = parse_movimientos(pymupdf.open(PDF_MOV))
    print("filas movimiento", len(filas), "secciones", {f["seccion"] for f in filas})
    ventas_map, cobros, devoluciones, gastos = agrupar_ventas(filas)
    print("ventas", len(ventas_map), "cobros", len(cobros), "devoluciones", len(devoluciones), "gastos", len(gastos))

    productos = load_json("productos.json", [])
    proveedores = load_json("proveedores.json", [])
    rubros = load_json("rubros.json", [])
    usuarios_raw = load_json("usuarios.json", [])
    usuarios = [
        u
        for u in usuarios_raw
        if u.get("rol") in {"admin", "caja"} or u.get("email") == "leo.rds.21@gmail.com"
    ]
    cuentas = load_json("cuentas.json", {})
    ventas_todas = load_json("ventas-caja.json", [])
    ventas_actuales = [
        v
        for v in ventas_todas
        if (v.get("fiscal") or {}).get("error") != "Comprobante histórico importado del TPV (sin CAE)."
    ]
    medios = load_json("medios-pago.json", [])
    cuentas["clientes"] = [c for c in (cuentas.get("clientes") or []) if c.get("email") == "leo.rds.21@gmail.com"]
    cuentas["tickets"] = []
    cuentas["pagos"] = []

    # proveedores
    def prov_id(nombre: str) -> str:
        if not nombre:
            return ""
        for p in proveedores:
            if p["nombre"].strip().lower() == nombre.lower():
                return p["id"]
        pid = str(uuid.uuid5(uuid.NAMESPACE_URL, "prov:" + slug(nombre)))
        proveedores.append({"id": pid, "nombre": nombre, "telefono": "", "nota": "Importado TPV 12-10"})
        return pid

    by_code = {str(p.get("codigo", "")).strip().lower(): p for p in productos}
    nuevos_prod = 0
    actualizados = 0
    for row in prods_pdf:
        clave = row["codigo"].lower()
        pid_prov = prov_id(row["proveedor"])
        actual = by_code.get(clave)
        if actual:
            actual["nombre"] = row["nombre"]
            actual["precio"] = row["precio"]
            actual["costo"] = row["costo"]
            actual["stock"] = row["stock"]
            actual["stockMinimo"] = row["stockMinimo"]
            actual["seccion"] = row["seccion"]
            if row["margen"] is not None:
                actual["margen"] = row["margen"]
            if pid_prov:
                actual["proveedorId"] = pid_prov
            barras = list(actual.get("codigosBarra") or [])
            for b in row["codigosBarra"]:
                if b not in barras:
                    barras.append(b)
            actual["codigosBarra"] = barras
            actual["mostrarEnCaja"] = True
            actualizados += 1
        else:
            nuevo = {
                "id": "tpv-" + slug(row["codigo"])[:40],
                "codigo": row["codigo"],
                "nombre": row["nombre"],
                "seccion": row["seccion"],
                "precio": row["precio"],
                "imagen": "",
                "descripcion": "",
                "costo": row["costo"],
                "stock": row["stock"],
                "stockMinimo": row["stockMinimo"],
                "margen": row["margen"],
                "proveedorId": pid_prov,
                "codigosBarra": row["codigosBarra"],
                "mostrarEnCaja": True,
            }
            productos.append(nuevo)
            by_code[clave] = nuevo
            nuevos_prod += 1

    def norm_nom(texto: str) -> str:
        n = unicodedata.normalize("NFD", texto)
        n = "".join(c for c in n if unicodedata.category(c) != "Mn")
        n = re.sub(r"[^a-z0-9]+", " ", n.lower())
        return re.sub(r"\s+", " ", n).strip()

    def match_producto(nombre: str):
        n = norm_nom(nombre)
        if not n:
            return None
        exactos = [p for p in productos if norm_nom(p["nombre"]) == n]
        if exactos:
            return exactos[0]
        empieza = [p for p in productos if norm_nom(p["nombre"]).startswith(n) and len(n) >= 6]
        if len(empieza) == 1:
            return empieza[0]
        if len(empieza) > 1:
            empieza.sort(key=lambda p: (len(norm_nom(p["nombre"])), p["nombre"]))
            return empieza[0]
        cubre = [p for p in productos if n.startswith(norm_nom(p["nombre"])) and len(norm_nom(p["nombre"])) >= 8]
        if cubre:
            cubre.sort(key=lambda p: -len(norm_nom(p["nombre"])))
            return cubre[0]
        return None

    def alta_producto(nombre: str, precio: int):
        pid = "mov-" + slug(nombre)[:40]
        existente = next((p for p in productos if p["id"] == pid), None)
        if existente:
            return existente
        codigo = "MOV-" + slug(nombre)[:12].upper().replace("-", "")[:10]
        if any(str(p.get("codigo", "")).lower() == codigo.lower() for p in productos):
            codigo = codigo + str(len(productos))
        nuevo = {
            "id": pid,
            "codigo": codigo,
            "nombre": title_name(nombre),
            "seccion": "ALMACEN GENERAL",
            "precio": max(0, precio),
            "imagen": "",
            "descripcion": "Alta automática desde movimiento TPV",
            "costo": 0,
            "stock": 0,
            "stockMinimo": 0,
            "margen": None,
            "proveedorId": "",
            "codigosBarra": [],
            "mostrarEnCaja": True,
        }
        productos.append(nuevo)
        by_code[codigo.lower()] = nuevo
        return nuevo

    # rubros
    secs = sorted({p.get("seccion") or "ALMACEN GENERAL" for p in productos})
    existentes = {r.get("clave") for r in rubros}
    for s in secs:
        clave = slug(s).replace("-", "_")[:40] or "almacen"
        if clave not in existentes and s not in existentes:
            rubros.append({"clave": s, "etiqueta": title_name(s)})
            existentes.add(s)

    # clientes / usuarios
    HASH_PIN = "$2b$10$WBLi7Kb4cB1hYQpY.DXTUO6PrOX/qGo6g068yc1wSPnoKMPWQKNoS"
    nombres_clientes = set()
    for v in ventas_map.values():
        nombres_clientes.add(v["cliente"])
    for c in cobros:
        nombres_clientes.add(c["cliente"])

    def split_nombre(nombre: str):
        partes = nombre.split(" ", 1)
        return partes[0], partes[1] if len(partes) > 1 else ""

    clientes_fiado = cuentas.get("clientes") or []
    tickets = []
    pagos = []
    by_user_email = {u["email"].lower(): u for u in usuarios}

    def nombre_completo(u):
        ape = ((u.get("perfil") or {}).get("apellido") or "").strip()
        return title_name((u.get("nombre") or "") + (" " + ape if ape else "")).strip()

    by_user_name = {}
    for u in usuarios:
        if u.get("rol") != "cliente":
            continue
        by_user_name[nombre_completo(u).lower()] = u
        by_user_name[(u.get("nombre") or "").strip().lower()] = u
    mapa_cliente_id = {}  # display name -> usuario id
    mapa_fiado_id = {}

    generic = next((u for u in usuarios if u["email"] == "leo.rds.21@gmail.com"), None)
    if generic:
        mapa_cliente_id["Cliente genérico"] = generic["id"]

    fiado_generic = next((c for c in clientes_fiado if c.get("email") == "leo.rds.21@gmail.com"), None)
    if fiado_generic:
        mapa_fiado_id["Cliente genérico"] = fiado_generic["id"]

    reservados = {u["email"].lower() for u in usuarios}

    for nombre in sorted(nombres_clientes):
        if nombre in mapa_cliente_id:
            continue
        nom, ape = split_nombre(nombre)
        email = f"{slug(nombre)}@mostrador.latriplel"
        if email in reservados or email in by_user_email:
            email = f"{slug(nombre)}-{len(usuarios)}@mostrador.latriplel"
        existente = by_user_name.get(nombre.lower())
        if not existente:
            for clave, u in by_user_name.items():
                if not clave or u.get("rol") != "cliente":
                    continue
                if nombre.lower().startswith(clave) or (len(nombre) >= 8 and clave.startswith(nombre.lower())):
                    existente = u
                    break
        if existente and existente.get("rol") == "cliente":
            mapa_cliente_id[nombre] = existente["id"]
            u = existente
            ape = ((u.get("perfil") or {}).get("apellido") or "").strip()
            if ape and not (u.get("nombre") or "").lower().endswith(ape.lower()):
                pass
        else:
            uid = str(uuid.uuid5(uuid.NAMESPACE_URL, "user:" + email))
            usuario = {
                "id": uid,
                "email": email,
                "nombre": nom,
                "rol": "cliente",
                "passwordHash": HASH_PIN,
                "estado": "activa",
                "perfil": {
                    "tipoPersona": "persona",
                    "tipoLocal": "Cliente de mostrador",
                    "productosInteres": "Almacén y bebidas",
                    "direccion": "Rosario",
                    "telefono": "3410000000",
                    "horarioAtencion": "",
                    "deseaAsesor": False,
                    "codigo": "",
                    "apellido": ape,
                    "cumpleanos": "",
                    "documento": "",
                },
                "tipoCuenta": "generico",
                "notaInterna": "Importado del TPV histórico",
                "creadoEn": "2026-07-01T12:00:00-03:00",
            }
            usuarios.append(usuario)
            by_user_email[email] = usuario
            mapa_cliente_id[nombre] = uid
        uid = mapa_cliente_id[nombre]
        u = next(x for x in usuarios if x["id"] == uid)
        fid = str(uuid.uuid5(uuid.NAMESPACE_URL, "fiado:" + u["email"]))
        if not any(c.get("email", "").lower() == u["email"].lower() for c in clientes_fiado):
            clientes_fiado.append(
                {
                    "id": fid,
                    "nombre": nombre,
                    "telefono": u.get("perfil", {}).get("telefono") or "3410000000",
                    "email": u["email"],
                    "pinInicial": "1234",
                    "limiteAlmacen": 50000,
                    "limiteEfectivo": 0,
                    "aliasCbu": "",
                    "activo": True,
                }
            )
        else:
            fid = next(c["id"] for c in clientes_fiado if c.get("email", "").lower() == u["email"].lower())
        mapa_fiado_id[nombre] = fid

    ley = next((u for u in usuarios if "leyla" in u.get("nombre", "").lower()), None)
    admin = next((u for u in usuarios if u.get("rol") == "admin"), None)
    gisela = next((u for u in usuarios if "gisela" in u.get("nombre", "").lower() and u.get("rol") == "caja"), None)
    if not gisela:
        gisela = {
            "id": str(uuid.uuid5(uuid.NAMESPACE_URL, "user:gisela-caja")),
            "email": "gisela.caja@mostrador.latriplel",
            "nombre": "Gisela Veronica",
            "rol": "caja",
            "passwordHash": HASH_PIN,
            "estado": "activa",
            "perfil": {
                "tipoPersona": "persona",
                "tipoLocal": "Empleado de caja",
                "productosInteres": "Caja",
                "direccion": "Garay 1005",
                "telefono": "",
                "horarioAtencion": "",
                "deseaAsesor": False,
                "codigo": "",
                "apellido": "Di Stefano",
                "cumpleanos": "",
                "documento": "",
            },
            "notaInterna": "Importada del TPV",
            "permisosCaja": ["venta", "listados", "stock", "clientes", "productos", "deudas"],
            "creadoEn": "2026-07-01T12:00:00-03:00",
        }
        usuarios.append(gisela)
    iara = next((u for u in usuarios if "iara" in u.get("nombre", "").lower() and u.get("rol") == "caja"), None)
    if not iara:
        iara = {
            "id": str(uuid.uuid5(uuid.NAMESPACE_URL, "user:iara-caja")),
            "email": "iara.caja@mostrador.latriplel",
            "nombre": "Iara",
            "rol": "caja",
            "passwordHash": HASH_PIN,
            "estado": "activa",
            "perfil": {
                "tipoPersona": "persona",
                "tipoLocal": "Empleado de caja",
                "productosInteres": "Caja",
                "direccion": "Garay 1005",
                "telefono": "",
                "horarioAtencion": "",
                "deseaAsesor": False,
                "codigo": "",
                "apellido": "Heredia",
                "cumpleanos": "",
                "documento": "",
            },
            "notaInterna": "Importada del TPV",
            "permisosCaja": ["venta", "listados", "stock", "clientes", "productos", "deudas"],
            "creadoEn": "2026-11-01T12:00:00-03:00",
        }
        usuarios.append(iara)
    emp_email = {
        "Leyla Heredia": ley["email"] if ley else "leylaheredia0@gmail.com",
        "Administración": admin["email"] if admin else "digitalpreseciavip@gmail.com",
        "Gisela Veronica": gisela["email"],
        "Iara Heredia": iara["email"],
    }

    def prod_linea(lin):
        p = match_producto(lin["nombre"])
        if not p:
            p = alta_producto(lin["nombre"], lin["precio"])
        return {
            "productoId": p["id"],
            "codigo": p.get("codigo") or "",
            "nombre": p["nombre"] if len(p["nombre"]) >= len(lin["nombre"]) else title_name(lin["nombre"]),
            "precio": lin["precio"],
            "cantidad": lin["cantidad"],
            "descontoStock": False,
        }

    ventas_out = []
    for nro, v in sorted(ventas_map.items()):
        uid = mapa_cliente_id.get(v["cliente"])
        emp = v["empleado"]
        venta = {
            "id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"venta-tpv:{nro}")),
            "numero": nro,
            "creadoEn": iso_from_date(v["fecha"]),
            "empleado": emp,
            "empleadoEmail": emp_email.get(emp, emp_email["Administración"]),
            "cliente": v["cliente"],
            "clienteId": uid,
            "formaPago": v["pago"],
            "lineas": [prod_linea(l) for l in v["lineas"]],
            "total": max(0, v["total"]),
            "fiscal": {"estado": "omitido", "error": "Comprobante histórico importado del TPV (sin CAE)."},
        }
        devs = [d for d in devoluciones if d["factura"] == nro]
        if devs:
            venta["devoluciones"] = []
            for i, d in enumerate(devs):
                venta["devoluciones"].append(
                    {
                        "id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"dev-tpv:{nro}:{i}")),
                        "creadoEn": iso_from_date(d["fecha"]),
                        "empleado": d["empleado"],
                        "reponerStock": False,
                        "lineas": [
                            {
                                "productoId": prod_linea({"nombre": d["nombre"], "precio": d["total"], "cantidad": d["cantidad"]})[
                                    "productoId"
                                ],
                                "codigo": "",
                                "nombre": d["nombre"],
                                "cantidad": d["cantidad"],
                                "precio": int(round(d["total"] / d["cantidad"])) if d["cantidad"] else d["total"],
                            }
                        ],
                        "total": d["total"],
                        "fiscal": {"estado": "omitido", "error": "Devolución histórica TPV."},
                    }
                )
        ventas_out.append(venta)
        fid = mapa_fiado_id.get(v["cliente"])
        if v["deuda"] and fid:
            pagado = sum(c["total"] for c in cobros if c["factura"] == nro)
            debe = max(0, v["total"] - pagado)
            tickets.append(
                {
                    "id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"ticket-tpv:{nro}")),
                    "numero": str(nro),
                    "clienteId": fid,
                    "fecha": v["fecha"][6:10] + "-" + v["fecha"][3:5] + "-" + v["fecha"][0:2] if len(v["fecha"]) == 10 else v["fecha"],
                    "descripcion": f"Factura {nro} (TPV)",
                    "tipo": "almacen",
                    "total": v["total"],
                    "debe": debe,
                    "ultimoPago": None,
                    "estado": "pagada" if debe <= 0 else "vigente",
                    "origen": "tpv-historico",
                    "medioPago": "cuenta",
                    "lineas": [{"nombre": l["nombre"], "codigo": "", "monto": l["importe"]} for l in v["lineas"]],
                }
            )

    for c in cobros:
        fid = mapa_fiado_id.get(c["cliente"])
        if not fid:
            continue
        ticket_id = None
        if c["factura"]:
            ticket_id = str(uuid.uuid5(uuid.NAMESPACE_URL, f"ticket-tpv:{c['factura']}"))
            t = next((x for x in tickets if x["id"] == ticket_id), None)
            if t:
                t["ultimoPago"] = iso_from_date(c["fecha"])
        pagos.append(
            {
                "id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"pago-tpv:{c['recibo']}:{c['factura']}")),
                "clienteId": fid,
                "ticketId": ticket_id,
                "monto": c["total"],
                "tipo": "parcial",
                "medio": c["pago"],
                "nota": f"Cobro TPV recibo {c['recibo']} factura {c['factura']}",
                "comprobante": "",
                "creadoEn": iso_from_date(c["fecha"]),
                "estado": "confirmado",
            }
        )

    # conservar ventas locales posteriores (con CAE) si el número no choca
    usados = {v["numero"] for v in ventas_out}
    max_n = max(usados) if usados else 0
    extra_local = 0
    for v in ventas_actuales:
        if v["numero"] in usados:
            v = dict(v)
            max_n += 1
            v["numero"] = max_n
        ventas_out.append(v)
        extra_local += 1
        usados.add(v["numero"])
        if not v.get("anulada") and str(v.get("creadoEn") or "") > "2026-11-29T23:59:59":
            for lin in v.get("lineas") or []:
                p = next((x for x in productos if x["id"] == lin.get("productoId")), None)
                if p and isinstance(p.get("stock"), (int, float)):
                    p["stock"] = p["stock"] - lin.get("cantidad", 0)

    # medios
    nombres_m = {m["nombre"].lower() for m in medios}
    if "transferencia" not in nombres_m:
        medios.append({"id": "transferencia", "nombre": "Transferencia", "efectivo": False})

    cuentas["clientes"] = clientes_fiado
    cuentas["tickets"] = tickets
    cuentas["pagos"] = pagos
    cuentas.setdefault("solicitudes", [])
    cuentas.setdefault("novedades", [])
    cuentas.setdefault("ajustes", {})
    cuentas["ajustes"]["ultimoTicketTienda"] = max((v["numero"] for v in ventas_out), default=0)
    cuentas["ajustes"]["archivoOrigen"] = "TPV productos 29-11 y caja 1-1 a 30-11-2026"
    cuentas["ajustes"]["importadoEn"] = datetime.now(AR).isoformat()

    emp_id_email = {
        "Leyla Heredia": emp_email["Leyla Heredia"],
        "Administración": emp_email["Administración"],
        "Gisela Veronica": emp_email["Gisela Veronica"],
        "Iara Heredia": emp_email["Iara Heredia"],
    }
    retiros = [
        {
            "id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"retiro-tpv:{g['fecha']}:{g['concepto']}:{g['total']}")),
            "creadoEn": iso_from_date(g["fecha"]),
            "empleado": g["empleado"],
            "empleadoEmail": emp_id_email.get(g["empleado"], emp_email["Administración"]),
            "concepto": g["concepto"],
            "monto": g["total"],
        }
        for g in gastos
        if g["total"] > 0
    ]

    save_json("productos.json", productos)
    save_json("proveedores.json", proveedores)
    save_json("rubros.json", rubros)
    save_json("usuarios.json", usuarios)
    save_json("cuentas.json", cuentas)
    save_json("ventas-caja.json", sorted(ventas_out, key=lambda v: v["numero"]))
    save_json("medios-pago.json", medios)
    save_json("retiros-caja.json", retiros)

    print(
        json.dumps(
            {
                "productosPdf": len(prods_pdf),
                "productosActualizados": actualizados,
                "productosNuevos": nuevos_prod,
                "productosTotal": len(productos),
                "ventas": len(ventas_map),
                "ventasArchivo": len(ventas_out),
                "localesConservadas": extra_local,
                "clientes": len([u for u in usuarios if u.get("rol") == "cliente"]),
                "empleados": len([u for u in usuarios if u.get("rol") in ("caja", "admin")]),
                "tickets": len(tickets),
                "pagos": len(pagos),
                "cobros": len(cobros),
                "devoluciones": len(devoluciones),
                "gastos": len(retiros),
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
