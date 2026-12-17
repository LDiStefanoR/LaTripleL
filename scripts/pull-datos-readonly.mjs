/**
 * READ-ONLY pull of production JSON docs from Turso into local data/.
 * Never INSERT/UPDATE/DELETE/CREATE. SELECT only.
 *
 * Usage: node --env-file=.env.production.local scripts/pull-datos-readonly.mjs
 */
import { createClient } from "@libsql/client";
import { createDecipheriv, createHash } from "crypto";
import { promises as fs } from "fs";
import path from "path";

const SENSIBLES = new Set(["usuarios.json", "pedidos.json", "cuentas.json"]);

const url = process.env.TURSO_DATABASE_URL?.trim();
const authToken = process.env.TURSO_AUTH_TOKEN?.trim();
const secret = process.env.AUTH_SECRET?.trim();

if (!url) {
  console.error("Falta TURSO_DATABASE_URL (solo lectura).");
  process.exit(1);
}

function desencriptar(texto) {
  if (!secret || secret.length < 16) {
    throw new Error("Falta AUTH_SECRET para descifrar sensibles.");
  }
  const parsed = JSON.parse(texto);
  if (!parsed?._mp) return texto;
  const decipher = createDecipheriv(
    "aes-256-gcm",
    createHash("sha256").update(secret).digest(),
    Buffer.from(parsed.iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(parsed.tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(parsed.d, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

function contar(nombre, data) {
  if (Array.isArray(data)) return data.length;
  if (data && typeof data === "object") {
    if (Array.isArray(data.ventas)) return data.ventas.length;
    if (Array.isArray(data.tickets)) return data.tickets.length;
    if (Array.isArray(data.clientes)) return data.clientes.length;
    if (Array.isArray(data.pagos)) return data.pagos.length;
    return Object.keys(data).length;
  }
  return null;
}

function ventasDeHoy(ventas) {
  const ahora = new Date();
  const y = ahora.getFullYear();
  const m = String(ahora.getMonth() + 1).padStart(2, "0");
  const d = String(ahora.getDate()).padStart(2, "0");
  const hoy = `${y}-${m}-${d}`;
  const lista = Array.isArray(ventas) ? ventas : [];
  const deHoy = lista.filter((v) => String(v.creadoEn || "").startsWith(hoy) || String(v.creadoEn || "").includes(`T`) && String(v.creadoEn || "").slice(0, 10) === hoy);
  // Also match timezone-shifted local dates
  const deHoy2 = lista.filter((v) => {
    if (!v?.creadoEn) return false;
    const local = new Date(v.creadoEn);
    if (Number.isNaN(local.getTime())) return false;
    const ly = local.getFullYear();
    const lm = String(local.getMonth() + 1).padStart(2, "0");
    const ld = String(local.getDate()).padStart(2, "0");
    return `${ly}-${lm}-${ld}` === hoy;
  });
  return { hoy, deHoy: deHoy2.length ? deHoy2 : deHoy };
}

const client = createClient({ url, authToken: authToken || undefined });
const dataDir = path.join(process.cwd(), "data");
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const backupDir = path.join(dataDir, "imports", `backup-local-antes-pull-${stamp}`);
const outDir = path.join(dataDir, "imports", `pull-produccion-${stamp}`);

await fs.mkdir(backupDir, { recursive: true });
await fs.mkdir(outDir, { recursive: true });

// SELECT only — no CREATE/INSERT/UPDATE/DELETE
const listado = await client.execute(
  "SELECT nombre, actualizado, length(cuerpo) AS bytes FROM documentos ORDER BY nombre",
);

const resumen = {
  mode: "read-only SELECT from Turso documentos",
  source: url.replace(/\/\/.*@/, "//***@"),
  pulledAt: new Date().toISOString(),
  files: [],
  today: null,
};

for (const fila of listado.rows) {
  const nombre = String(fila.nombre);
  const actualizado = String(fila.actualizado ?? "");
  const row = await client.execute({
    sql: "SELECT cuerpo FROM documentos WHERE nombre = ?",
    args: [nombre],
  });
  let raw = row.rows[0]?.cuerpo;
  if (typeof raw !== "string") {
    resumen.files.push({ nombre, error: "sin cuerpo", actualizado });
    continue;
  }
  if (SENSIBLES.has(nombre)) {
    try {
      raw = desencriptar(raw);
    } catch (error) {
      resumen.files.push({
        nombre,
        error: `no se pudo descifrar: ${error.message}`,
        actualizado,
      });
      continue;
    }
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    resumen.files.push({ nombre, error: `JSON inválido: ${error.message}`, actualizado });
    continue;
  }

  // Backup existing local file if present
  const localPath = path.join(dataDir, nombre);
  try {
    await fs.copyFile(localPath, path.join(backupDir, nombre));
  } catch {
    /* no local yet */
  }

  // Write ONLY locally
  await fs.writeFile(localPath, `${JSON.stringify(parsed, null, 2)}\n`, "utf8");
  await fs.writeFile(path.join(outDir, nombre), `${JSON.stringify(parsed, null, 2)}\n`, "utf8");

  const entry = {
    nombre,
    actualizado,
    bytes: Buffer.byteLength(raw, "utf8"),
    records: contar(nombre, parsed),
    savedLocal: localPath,
    savedCopy: path.join(outDir, nombre),
  };

  if (nombre === "ventas-caja.json") {
    const { hoy, deHoy } = ventasDeHoy(parsed);
    const totalHoy = deHoy.reduce((s, v) => s + Number(v.total || 0), 0);
    const conCae = deHoy.filter((v) => v.fiscal?.estado === "ok" || v.fiscal?.cae).length;
    const sinCae = deHoy.length - conCae;
    entry.today = {
      date: hoy,
      salesCount: deHoy.length,
      salesTotal: totalHoy,
      withCae: conCae,
      withoutCae: sinCae,
      sampleNumeros: deHoy.slice(0, 5).map((v) => v.numero),
    };
    resumen.today = entry.today;
  }

  resumen.files.push(entry);
  console.log(
    `✓ ${nombre} records=${entry.records ?? "?"} updated=${actualizado}`,
  );
}

await fs.writeFile(
  path.join(outDir, "_resumen.json"),
  JSON.stringify(resumen, null, 2),
);
console.log(JSON.stringify(resumen, null, 2));
