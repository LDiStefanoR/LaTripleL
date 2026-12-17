/**
 * Asigna fotos por EAN / nombre desde supermercados AR (VTEX) y Open Food Facts.
 * Solo guarda URLs (sin descargar) para no ocupar disco.
 *
 * Uso: node scripts/asignar-fotos-url-super.mjs
 */
import { readFileSync, writeFileSync, existsSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PRODUCTOS = path.join(root, "data", "productos.json");
const CACHE = path.join(root, "data", "super-url-cache.json");

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const STORES = [
  "https://www.carrefour.com.ar",
  "https://www.jumbo.com.ar",
  "https://www.disco.com.ar",
  "https://www.vea.com.ar",
  "https://diaonline.supermercadosdia.com.ar",
];

const STOP = new Set([
  "x",
  "gr",
  "g",
  "ml",
  "lt",
  "l",
  "kg",
  "un",
  "u",
  "pack",
  "paq",
  "lata",
  "doypack",
  "frasco",
  "nvo",
  "nuevo",
  "c",
  "de",
  "con",
  "sin",
  "para",
  "sabor",
  "original",
  "clasico",
  "the",
  "and",
]);

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function getJson(url, timeoutMs = 14000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        "User-Agent": UA,
        Accept: "application/json,text/plain,*/*",
        "Accept-Language": "es-AR,es;q=0.9",
      },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

function imagenVtex(payload) {
  if (!Array.isArray(payload) || !payload.length) return "";
  const items = payload[0]?.items || [];
  if (!items.length) return "";
  const images = items[0]?.images || [];
  const url = images[0]?.imageUrl || "";
  return url ? String(url).split("?")[0] : "";
}

function variantesEan(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length < 8) return [];
  const out = [digits];
  if (digits.length < 13) out.push(digits.padStart(13, "0"));
  return [...new Set(out)];
}

function barrasDe(prod) {
  const list = [...(prod.codigosBarra || [])];
  const m = String(prod.descripcion || "").match(/EAN\s+(\S+)/i);
  if (m) list.push(m[1]);
  return [
    ...new Set(
      list
        .map((c) => String(c).replace(/\D/g, ""))
        .filter((c) => c.length >= 8),
    ),
  ];
}

function tokens(texto) {
  const s = String(texto || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
  return [...s.matchAll(/[a-z0-9]+/g)]
    .map((m) => m[0])
    .filter((p) => !STOP.has(p) && p.length > 2);
}

function coincide(nombre, encontrado) {
  const a = new Set(tokens(nombre));
  const b = new Set(tokens(encontrado));
  if (!a.size || !b.size) return false;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter += 1;
  if (inter >= 2) return true;
  const first = tokens(nombre)[0];
  return Boolean(first && b.has(first) && inter >= 1);
}

/** Solo vacías o genéricas compartidas (p11/p361/rubro). Nunca pisa foto propia. */
function esPlaceholder(imagen) {
  const i = String(imagen || "").trim();
  if (!i) return true;
  if (i.startsWith("http://") || i.startsWith("https://")) return false;
  if (i.startsWith("/recursos/imagenes-rubros/")) return true;
  // Placeholders reutilizados del catálogo viejo
  if (/\/p11\.jpe?g$/i.test(i) || /\/p361\.jpe?g$/i.test(i)) return true;
  // Cualquier otra ruta local de producto se considera foto ya cargada
  if (i.startsWith("/recursos/imagenes-productos/")) return false;
  return false;
}

async function buscarEan(ean) {
  for (const code of variantesEan(ean)) {
    for (const store of STORES) {
      const data = await getJson(
        `${store}/api/catalog_system/pub/products/search?fq=alternateIds_Ean:${code}`,
      );
      const url = imagenVtex(data);
      if (url) return url;
      await sleep(80);
    }
  }
  return "";
}

async function buscarNombre(nombre) {
  const q = tokens(nombre).slice(0, 5).join(" ");
  if (q.length < 4) return "";
  const pathQ = encodeURIComponent(q).replace(/%20/g, "%20");
  for (const store of STORES.slice(0, 4)) {
    const data = await getJson(
      `${store}/api/catalog_system/pub/products/search/${pathQ}`,
    );
    if (!Array.isArray(data)) continue;
    for (const prod of data.slice(0, 8)) {
      const titulo = `${prod.productName || ""} ${prod.brand || ""}`;
      if (coincide(nombre, titulo)) {
        const url = imagenVtex([prod]);
        if (url) return url;
      }
    }
    await sleep(80);
  }
  return "";
}

async function buscarOff(ean) {
  for (const code of variantesEan(ean)) {
    const data = await getJson(
      `https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=image_front_url,image_url,image_front_small_url`,
    );
    if (data?.status === 1) {
      const p = data.product || {};
      const url =
        p.image_front_url || p.image_url || p.image_front_small_url || "";
      if (url) return url;
    }
    await sleep(100);
  }
  return "";
}

async function mapPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let idx = 0;
  async function run() {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await worker(items[i], i);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => run()),
  );
  return results;
}

const productos = JSON.parse(readFileSync(PRODUCTOS, "utf8"));
let cache = {};
if (existsSync(CACHE)) {
  try {
    cache = JSON.parse(readFileSync(CACHE, "utf8"));
  } catch {
    cache = {};
  }
}

const candidatos = productos.filter(
  (p) => barrasDe(p).length && String(p.nombre || "").trim() && esPlaceholder(p.imagen),
);

console.log(
  `Candidatos (barra + nombre + foto genérica/local): ${candidatos.length}/${productos.length}`,
);

let hits = 0;
let done = 0;
const total = candidatos.length;

await mapPool(candidatos, 4, async (prod) => {
  const eans = barrasDe(prod);
  const cacheKey = `ean:${eans[0]}`;
  let url = cache[cacheKey] || "";
  if (!url) {
    for (const ean of eans) {
      url = await buscarEan(ean);
      if (url) break;
    }
    if (!url) url = await buscarNombre(prod.nombre);
    if (!url) {
      for (const ean of eans) {
        url = await buscarOff(ean);
        if (url) break;
      }
    }
    cache[cacheKey] = url || "";
  }
  if (url) {
    prod.imagen = url;
    hits += 1;
  }
  done += 1;
  if (done % 25 === 0 || done === total) {
    writeFileSync(CACHE, JSON.stringify(cache, null, 2), "utf8");
    writeFileSync(PRODUCTOS, `${JSON.stringify(productos, null, 2)}\n`, "utf8");
    console.log(`  ${done}/${total} hits=${hits}`);
  }
  return url;
});

writeFileSync(CACHE, JSON.stringify(cache, null, 2), "utf8");
writeFileSync(PRODUCTOS, `${JSON.stringify(productos, null, 2)}\n`, "utf8");

const conHttp = productos.filter((p) =>
  String(p.imagen || "").startsWith("http"),
).length;
console.log(
  JSON.stringify(
    {
      candidatos: total,
      hitsEstePase: hits,
      productosConUrlHttp: conHttp,
      total: productos.length,
    },
    null,
    2,
  ),
);
