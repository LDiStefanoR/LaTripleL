import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import forge from "node-forge";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "secrets", "arca");
mkdirSync(dir, { recursive: true });

const keys = forge.pki.rsa.generateKeyPair(2048);
const csr = forge.pki.createCertificationRequest();
csr.publicKey = keys.publicKey;
csr.setSubject([
  { name: "countryName", value: "AR" },
  { name: "organizationName", value: "La Triple L" },
  { name: "commonName", value: "latriplel-caja-wsfe" },
  { name: "serialNumber", value: "CUIT 20430080068" },
]);
csr.sign(keys.privateKey, forge.md.sha256.create());

const keyPem = forge.pki.privateKeyToPem(keys.privateKey);
const csrPem = forge.pki.certificationRequestToPem(csr);

writeFileSync(join(dir, "privada.key"), keyPem);
writeFileSync(join(dir, "pedido.csr"), csrPem);
console.log("OK", dir);
