import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const versionFile = join(root, "lib", "app-version.ts");
const pkgFile = join(root, "package.json");

const texto = readFileSync(versionFile, "utf8");
const match = texto.match(/APP_VERSION = "(\d+)\.(\d+)(?:\.\d+)?"/);
if (!match) {
  console.error("No se encontró APP_VERSION en lib/app-version.ts");
  process.exit(1);
}

const major = Number(match[1]);
const minor = Number(match[2]);
// Formato X.Y. Tras 3.9 → 4.0 (sin tercer dígito).
const siguiente = minor >= 9 ? `${major + 1}.0` : `${major}.${minor + 1}`;

writeFileSync(versionFile, texto.replace(/APP_VERSION = "[^"]+"/, `APP_VERSION = "${siguiente}"`));

const pkg = JSON.parse(readFileSync(pkgFile, "utf8"));
pkg.version = siguiente;
writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`);

process.stdout.write(siguiente);
