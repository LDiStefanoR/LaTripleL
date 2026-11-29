/**
 * Factura electrónica ARCA / AFIP (WSAA + WSFEv1).
 */
import https from "https";
import forge from "node-forge";
import { arcaListo, leerArcaConfig, type ArcaConfig } from "@/lib/arca-config";

const URLS = {
  homo: {
    wsaa: "https://wsaahomo.afip.gov.ar/ws/services/LoginCms",
    wsfe: "https://wswhomo.afip.gov.ar/wsfev1/service.asmx",
  },
  prod: {
    wsaa: "https://wsaa.afip.gov.ar/ws/services/LoginCms",
    wsfe: "https://servicios1.afip.gov.ar/wsfev1/service.asmx",
  },
} as const;

export const CBTE = {
  factura_a: 1,
  factura_b: 6,
  factura_c: 11,
  nc_a: 3,
  nc_b: 8,
  nc_c: 13,
} as const;

/** Códigos ARCA de condición frente al IVA del receptor (RG 5616 / WSFEv1 4.8). */
export const IVA_RECEPTOR = {
  ri: 1,
  exento: 4,
  consumidorFinal: 5,
  monotributo: 6,
  noCategorizado: 7,
} as const;

export function letraDeCbte(cbte: number) {
  if (cbte === 1 || cbte === 3) return "A";
  if (cbte === 6 || cbte === 8) return "B";
  return "C";
}

/** Obligatorio desde el 1/12/2026. Sin este campo ARCA rechaza el CAE (error 10246). */
export function codigoIvaReceptor(cbte: number, documento = "") {
  const letra = letraDeCbte(cbte);
  const cuit = String(documento).replace(/\D/g, "").length === 11;
  if (letra === "A") return IVA_RECEPTOR.ri;
  if (!cuit) return IVA_RECEPTOR.consumidorFinal;
  if (letra === "B") return IVA_RECEPTOR.noCategorizado;
  return IVA_RECEPTOR.monotributo;
}

export function etiquetaIvaReceptor(codigo: number) {
  if (codigo === 1) return "IVA Responsable Inscripto";
  if (codigo === 4) return "IVA Sujeto Exento";
  if (codigo === 5) return "Consumidor Final";
  if (codigo === 6) return "Responsable Monotributo";
  if (codigo === 7) return "Sujeto No Categorizado";
  return `Condición IVA ${codigo}`;
}

type TokenCache = { token: string; sign: string; vence: number };
const TOKEN: Record<string, TokenCache> = {};

export class ArcaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ArcaError";
  }
}

function xmlEsc(texto: unknown) {
  return String(texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function texts(xml: string, name: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`<(?:[\\w-]+:)?${name}[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, "gi");
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) out.push(m[1].trim());
  return out;
}

function uno(xml: string, name: string) {
  return texts(xml, name)[0] || "";
}

function firmarCms(tra: string, certPem: string, keyPem: string): string {
  try {
    const cert = forge.pki.certificateFromPem(certPem);
    const key = forge.pki.privateKeyFromPem(keyPem);
    const p7 = forge.pkcs7.createSignedData();
    p7.content = forge.util.createBuffer(tra, "utf8");
    p7.addCertificate(cert);
    p7.addSigner({
      key,
      certificate: cert,
      digestAlgorithm: forge.pki.oids.sha256,
      authenticatedAttributes: [
        { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
        { type: forge.pki.oids.messageDigest },
        { type: forge.pki.oids.signingTime, value: new Date() as never },
      ],
    });
    p7.sign({ detached: false });
    const der = forge.asn1.toDer(p7.toAsn1()).getBytes();
    return forge.util.encode64(der);
  } catch {
    throw new ArcaError("El certificado o la clave privada de ARCA no se pueden usar.");
  }
}

const agenteArca = new https.Agent({
  keepAlive: false,
  minDHSize: 1024,
  ciphers: "DEFAULT:@SECLEVEL=1",
});

function postSoap(url: string, body: string, soapAction: string): Promise<string> {
  const destino = new URL(url);
  const payload = Buffer.from(body, "utf8");
  const action = soapAction ? `"${soapAction.replace(/"/g, "")}"` : '""';
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        protocol: "https:",
        hostname: destino.hostname,
        port: 443,
        path: `${destino.pathname}${destino.search}`,
        method: "POST",
        family: 4,
        servername: destino.hostname,
        timeout: 25000,
        agent: agenteArca,
        headers: {
          Host: destino.hostname,
          "Content-Type": "text/xml; charset=utf-8",
          "Content-Length": payload.length,
          SOAPAction: action,
          Accept: "text/xml",
          "User-Agent": "LaTripleL-WSFEv1/1.3",
        },
      },
      (res) => {
        const partes: Buffer[] = [];
        res.on("data", (chunk) => partes.push(chunk as Buffer));
        res.on("end", () => {
          const text = Buffer.concat(partes).toString("utf8");
          if (!res.statusCode || res.statusCode >= 400) {
            reject(new ArcaError(`ARCA respondió HTTP ${res.statusCode}.`));
            return;
          }
          resolve(text);
        });
      },
    );
    req.on("timeout", () => {
      req.destroy();
      reject(new ArcaError("ARCA no contestó a tiempo (25 s)."));
    });
    req.on("error", (err) => {
      const extra = "code" in err && err.code ? ` (${String(err.code)})` : "";
      reject(new ArcaError(`No se pudo conectar con ARCA: ${err.message}${extra}`));
    });
    req.write(payload);
    req.end();
  });
}

function arNow() {
  return new Date(Date.now() - 3 * 60 * 60 * 1000);
}

function fmtIsoAr(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}-03:00`;
}

async function login(cfg: ArcaConfig): Promise<{ token: string; sign: string }> {
  if (!arcaListo(cfg)) {
    throw new ArcaError("Falta completar ARCA: CUIT, certificado y clave privada.");
  }
  const clave = `${cfg.ambiente}:${cfg.cuit}:${cfg.cert.length}`;
  const guardado = TOKEN[clave];
  if (guardado && guardado.vence > Date.now() + 5 * 60 * 1000) {
    return { token: guardado.token, sign: guardado.sign };
  }
  const ahora = arNow();
  const gen = new Date(ahora.getTime() - 10 * 60 * 1000);
  const exp = new Date(ahora.getTime() + 12 * 60 * 60 * 1000);
  const tra =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<loginTicketRequest version="1.0"><header>' +
    `<uniqueId>${Math.floor(Date.now() / 1000)}</uniqueId>` +
    `<generationTime>${fmtIsoAr(gen)}</generationTime>` +
    `<expirationTime>${fmtIsoAr(exp)}</expirationTime>` +
    "</header><service>wsfe</service></loginTicketRequest>";
  const cms = firmarCms(tra, cfg.cert, cfg.key);
  const body =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" ' +
    'xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov">' +
    "<soapenv:Header/><soapenv:Body><wsaa:loginCms>" +
    `<wsaa:in0>${cms}</wsaa:in0>` +
    "</wsaa:loginCms></soapenv:Body></soapenv:Envelope>";
  const xml = await postSoap(URLS[cfg.ambiente].wsaa, body, "");
  const fault = uno(xml, "faultstring");
  if (fault) throw new ArcaError(`ARCA rechazó el acceso: ${fault}`);
  let interno = uno(xml, "loginCmsReturn");
  if (!interno) throw new ArcaError("ARCA no devolvió el ticket de acceso.");
  interno = interno.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const token = uno(interno, "token");
  const sign = uno(interno, "sign");
  if (!token || !sign) throw new ArcaError("ARCA no autorizó el certificado.");
  const expTxt = uno(interno, "expirationTime");
  let vence = Date.now() + 10 * 60 * 60 * 1000;
  if (expTxt) {
    const t = Date.parse(expTxt);
    if (Number.isFinite(t)) vence = t;
  }
  TOKEN[clave] = { token, sign, vence };
  return { token, sign };
}

async function wsfe(cfg: ArcaConfig, inner: string, action: string): Promise<string> {
  const { token, sign } = await login(cfg);
  let body =
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" ' +
    'xmlns:ar="http://ar.gov.afip.dif.FEV1/">' +
    "<soapenv:Header/><soapenv:Body>" +
    `<ar:${action}>` +
    "<ar:Auth>" +
    `<ar:Token>${xmlEsc(token)}</ar:Token>` +
    `<ar:Sign>${xmlEsc(sign)}</ar:Sign>` +
    `<ar:Cuit>${cfg.cuit}</ar:Cuit>` +
    "</ar:Auth>" +
    `${inner}` +
    `</ar:${action}>` +
    "</soapenv:Body></soapenv:Envelope>";
  if (action === "FEDummy") {
    body =
      '<?xml version="1.0" encoding="utf-8"?>' +
      '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" ' +
      'xmlns:ar="http://ar.gov.afip.dif.FEV1/">' +
      "<soapenv:Header/><soapenv:Body><ar:FEDummy/></soapenv:Body></soapenv:Envelope>";
  }
  const xml = await postSoap(URLS[cfg.ambiente].wsfe, body, `http://ar.gov.afip.dif.FEV1/${action}`);
  const fault = uno(xml, "faultstring");
  if (fault) throw new ArcaError(`ARCA: ${fault}`);
  return xml;
}

export function tipoFactura(cfg: ArcaConfig) {
  return cfg.condicion === "responsable_inscripto" ? "factura_b" : "factura_c";
}

export function tipoNotaCredito(tipoAfip: number) {
  if (tipoAfip === 1) return CBTE.nc_a;
  if (tipoAfip === 11) return CBTE.nc_c;
  return CBTE.nc_b;
}

function importes(total: number, cbte: number, alicuota: number) {
  const t = Math.round(total * 100) / 100;
  if (cbte === 11 || cbte === 13 || alicuota <= 0) return { total: t, neto: t, iva: 0 };
  const factor = 1 + alicuota / 100;
  const neto = Math.round((t / factor) * 100) / 100;
  const iva = Math.round((t - neto) * 100) / 100;
  return { total: t, neto, iva };
}

function ivaId(pct: number) {
  if (Math.abs(pct - 10.5) < 0.05) return 4;
  if (Math.abs(pct - 27) < 0.05) return 6;
  if (pct <= 0) return 3;
  return 5;
}

async function ultimo(cfg: ArcaConfig, cbte: number) {
  const root = await wsfe(
    cfg,
    `<ar:PtoVta>${cfg.puntoVenta}</ar:PtoVta><ar:CbteTipo>${cbte}</ar:CbteTipo>`,
    "FECompUltimoAutorizado",
  );
  const errores = texts(root, "Msg");
  const nro = uno(root, "CbteNro");
  if (!nro && errores.length) throw new ArcaError("ARCA: " + errores.slice(0, 3).join(" "));
  if (!nro) throw new ArcaError("ARCA no informó el último número de comprobante.");
  return parseInt(nro, 10);
}

export type ResultadoCae = {
  cae: string;
  caeVto: string;
  numero: number;
  numeroTxt: string;
  puntoVenta: number;
  tipoAfip: number;
  condicionIvaReceptor: number;
};

async function feDummy(ambiente: ArcaConfig["ambiente"]) {
  const body =
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
    'xmlns:xsd="http://www.w3.org/2001/XMLSchema" ' +
    'xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">' +
    "<soap:Body><FEDummy xmlns=\"http://ar.gov.afip.dif.FEV1/\" /></soap:Body></soap:Envelope>";
  const xml = await postSoap(URLS[ambiente].wsfe, body, "http://ar.gov.afip.dif.FEV1/FEDummy");
  const fault = uno(xml, "faultstring");
  if (fault) throw new ArcaError(`ARCA: ${fault}`);
  return {
    appserver: uno(xml, "AppServer") || "ok",
    dbserver: uno(xml, "DbServer") || "ok",
    authserver: uno(xml, "AuthServer") || "ok",
  };
}

export type ChequeoArca = {
  id: string;
  ok: boolean;
  etiqueta: string;
  detalle: string;
};

export type InformeArca = {
  ok: boolean;
  ambiente: string;
  cuit: string;
  puntoVenta: number;
  emisionActiva: boolean;
  chequeos: ChequeoArca[];
};

function cuitDelCertificado(cert: forge.pki.Certificate) {
  const valores = cert.subject.attributes.map((a) => String(a.value ?? ""));
  const texto = valores.join(" ");
  const m = texto.match(/(\d{11})/) || texto.replace(/\D/g, " ").match(/(\d{11})/);
  return m?.[1] ?? "";
}

function venceCertificado(cert: forge.pki.Certificate) {
  const d = cert.validity.notAfter;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
}

function claveDelCertificado(certPem: string, keyPem: string) {
  const cert = forge.pki.certificateFromPem(certPem);
  const key = forge.pki.privateKeyFromPem(keyPem) as forge.pki.rsa.PrivateKey;
  const pub = cert.publicKey as forge.pki.rsa.PublicKey;
  return pub.n.toString(16) === key.n.toString(16);
}

export async function probarArca(): Promise<InformeArca> {
  const cfg = await leerArcaConfig();
  const ambiente = cfg.ambiente === "homo" ? "homologación" : "producción";
  const chequeos: ChequeoArca[] = [];
  const push = (c: ChequeoArca) => chequeos.push(c);

  push({
    id: "cuit",
    ok: cfg.cuit.length === 11,
    etiqueta: "CUIT del facturador",
    detalle: cfg.cuit.length === 11 ? `CUIT ${cfg.cuit}` : "Falta el CUIT de 11 dígitos.",
  });
  push({
    id: "pv",
    ok: cfg.puntoVenta >= 1,
    etiqueta: "Punto de venta",
    detalle: `Punto de venta ${String(cfg.puntoVenta).padStart(5, "0")} · ${cfg.condicion === "monotributo" ? "Factura C" : "Factura B"}`,
  });
  push({
    id: "emision",
    ok: cfg.emisionActiva,
    etiqueta: "Pedir CAE al cerrar",
    detalle: cfg.emisionActiva ? "Activo: cada ticket pide CAE." : "Apagado: los tickets se guardan sin consultar ARCA.",
  });

  let cert: forge.pki.Certificate | null = null;
  if (cfg.cert.includes("BEGIN CERTIFICATE")) {
    try {
      cert = forge.pki.certificateFromPem(cfg.cert);
      const vence = cert.validity.notAfter;
      const vigente = vence.getTime() > Date.now();
      const cuitCert = cuitDelCertificado(cert);
      push({
        id: "cert",
        ok: vigente,
        etiqueta: "Certificado digital",
        detalle: vigente
          ? `Vigente hasta ${venceCertificado(cert)}${cuitCert ? ` · CUIT del certificado ${cuitCert}` : ""}`
          : `Venció el ${venceCertificado(cert)}. Hay que renovarlo en ARCA.`,
      });
      if (cuitCert && cfg.cuit.length === 11) {
        push({
          id: "cuit-cert",
          ok: cuitCert === cfg.cuit,
          etiqueta: "CUIT = certificado",
          detalle:
            cuitCert === cfg.cuit
              ? "El CUIT cargado coincide con el del certificado."
              : `El certificado es de ${cuitCert} y en caja figura ${cfg.cuit}.`,
        });
      }
    } catch {
      push({
        id: "cert",
        ok: false,
        etiqueta: "Certificado digital",
        detalle: "El PEM del certificado no se pudo leer.",
      });
    }
  } else {
    push({
      id: "cert",
      ok: false,
      etiqueta: "Certificado digital",
      detalle: "No hay certificado PEM cargado.",
    });
  }

  if (cfg.key.includes("PRIVATE KEY")) {
    try {
      const coincide = cert ? claveDelCertificado(cfg.cert, cfg.key) : true;
      push({
        id: "clave",
        ok: coincide,
        etiqueta: "Clave privada",
        detalle: coincide
          ? "La clave privada corresponde al certificado."
          : "La clave privada no es la del certificado cargado.",
      });
    } catch {
      push({
        id: "clave",
        ok: false,
        etiqueta: "Clave privada",
        detalle: "La clave privada PEM no se pudo leer.",
      });
    }
  } else {
    push({
      id: "clave",
      ok: false,
      etiqueta: "Clave privada",
      detalle: "No hay clave privada PEM cargada.",
    });
  }

  try {
    const dummy = await feDummy(cfg.ambiente);
    const servers = [dummy.appserver, dummy.dbserver, dummy.authserver].map((s) => s.toUpperCase());
    const ok = servers.every((s) => s === "OK" || s === "OK.");
    push({
      id: "dummy",
      ok,
      etiqueta: `ARCA WSFEv1 (${ambiente})`,
      detalle: `App ${dummy.appserver} · Base ${dummy.dbserver} · Auth ${dummy.authserver}`,
    });
  } catch (e) {
    push({
      id: "dummy",
      ok: false,
      etiqueta: `ARCA WSFEv1 (${ambiente})`,
      detalle: e instanceof Error ? e.message : "Sin respuesta de ARCA.",
    });
    return { ok: false, ambiente, cuit: cfg.cuit, puntoVenta: cfg.puntoVenta, emisionActiva: cfg.emisionActiva, chequeos };
  }

  if (!arcaListo(cfg)) {
    push({
      id: "wsaa",
      ok: false,
      etiqueta: "Autenticación WSAA",
      detalle: "Falta CUIT, certificado y clave para entrar como facturador.",
    });
    return { ok: false, ambiente, cuit: cfg.cuit, puntoVenta: cfg.puntoVenta, emisionActiva: cfg.emisionActiva, chequeos };
  }

  try {
    await login(cfg);
    push({
      id: "wsaa",
      ok: true,
      etiqueta: "Autenticación WSAA",
      detalle: `ARCA reconoció el certificado del CUIT ${cfg.cuit} para el servicio wsfe.`,
    });
  } catch (e) {
    push({
      id: "wsaa",
      ok: false,
      etiqueta: "Autenticación WSAA",
      detalle: e instanceof Error ? e.message : "ARCA rechazó el certificado.",
    });
    return { ok: false, ambiente, cuit: cfg.cuit, puntoVenta: cfg.puntoVenta, emisionActiva: cfg.emisionActiva, chequeos };
  }

  const cbte = CBTE[tipoFactura(cfg)];
  try {
    const nro = await ultimo(cfg, cbte);
    push({
      id: "ultimo",
      ok: true,
      etiqueta: "Facturador / último comprobante",
      detalle: `Tipo ${cbte} en punto ${cfg.puntoVenta}: último autorizado ${nro}. El próximo será ${nro + 1}.`,
    });
  } catch (e) {
    push({
      id: "ultimo",
      ok: false,
      etiqueta: "Facturador / último comprobante",
      detalle: e instanceof Error ? e.message : "No se pudo leer el punto de venta.",
    });
  }

  try {
    const xml = await wsfe(cfg, "", "FEParamGetPtosVenta");
    const nros = texts(xml, "Nro").filter(Boolean);
    if (nros.length) {
      const hay = nros.includes(String(cfg.puntoVenta));
      push({
        id: "ptos",
        ok: hay,
        etiqueta: "Puntos de venta en ARCA",
        detalle: hay
          ? `El punto ${cfg.puntoVenta} está habilitado (${nros.join(", ")}).`
          : `ARCA tiene los puntos ${nros.join(", ")}. El ${cfg.puntoVenta} no figura.`,
      });
    }
  } catch {
    /* opcional */
  }

  const ok = chequeos.filter((c) => c.id !== "emision").every((c) => c.ok);
  return { ok, ambiente, cuit: cfg.cuit, puntoVenta: cfg.puntoVenta, emisionActiva: cfg.emisionActiva, chequeos };
}

export async function emitirCae(opts: {
  cbte: number;
  total: number;
  doc?: string;
  condicionIvaReceptor?: number;
  asociados?: { tipo: number; pto: number; nro: number }[];
}): Promise<ResultadoCae> {
  const cfg = await leerArcaConfig();
  const doc = String(opts.doc ?? "").replace(/\D/g, "");
  const ivaReceptor = opts.condicionIvaReceptor ?? codigoIvaReceptor(opts.cbte, doc);
  if (opts.cbte === 1 && doc.length !== 11) {
    throw new ArcaError("La factura A necesita el CUIT del cliente.");
  }
  const docTipo = doc.length === 11 ? 80 : 99;
  const docNro = docTipo === 80 ? doc : "0";
  const { total: impTotal, neto: impNeto, iva: impIva } = importes(
    opts.total,
    opts.cbte,
    cfg.preciosConIva ? cfg.ivaAlicuota : 0,
  );
  if (impTotal <= 0) throw new ArcaError("El total tiene que ser mayor a cero.");
  const nro = (await ultimo(cfg, opts.cbte)) + 1;
  const d = arNow();
  const p = (n: number) => String(n).padStart(2, "0");
  const fch = `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}`;
  let ivaXml = "";
  if (opts.cbte !== 11 && opts.cbte !== 13 && impIva > 0) {
    const id = ivaId(cfg.ivaAlicuota);
    ivaXml =
      `<ar:Iva><ar:AlicIva><ar:Id>${id}</ar:Id>` +
      `<ar:BaseImp>${impNeto.toFixed(2)}</ar:BaseImp>` +
      `<ar:Importe>${impIva.toFixed(2)}</ar:Importe>` +
      "</ar:AlicIva></ar:Iva>";
  }
  let asocXml = "";
  if (opts.asociados?.length) {
    asocXml =
      "<ar:CbtesAsoc>" +
      opts.asociados
        .map(
          (a) =>
            `<ar:CbteAsoc><ar:Tipo>${a.tipo}</ar:Tipo><ar:PtoVta>${a.pto}</ar:PtoVta><ar:Nro>${a.nro}</ar:Nro></ar:CbteAsoc>`,
        )
        .join("") +
      "</ar:CbtesAsoc>";
  }
  const det =
    "<ar:FeCAEReq><ar:FeCabReq>" +
    "<ar:CantReg>1</ar:CantReg>" +
    `<ar:PtoVta>${cfg.puntoVenta}</ar:PtoVta>` +
    `<ar:CbteTipo>${opts.cbte}</ar:CbteTipo>` +
    "</ar:FeCabReq><ar:FeDetReq><ar:FECAEDetRequest>" +
    "<ar:Concepto>1</ar:Concepto>" +
    `<ar:DocTipo>${docTipo}</ar:DocTipo>` +
    `<ar:DocNro>${docNro}</ar:DocNro>` +
    `<ar:CbteDesde>${nro}</ar:CbteDesde>` +
    `<ar:CbteHasta>${nro}</ar:CbteHasta>` +
    `<ar:CbteFch>${fch}</ar:CbteFch>` +
    `<ar:ImpTotal>${impTotal.toFixed(2)}</ar:ImpTotal>` +
    "<ar:ImpTotConc>0</ar:ImpTotConc>" +
    `<ar:ImpNeto>${impNeto.toFixed(2)}</ar:ImpNeto>` +
    "<ar:ImpOpEx>0</ar:ImpOpEx>" +
    `<ar:ImpIVA>${impIva.toFixed(2)}</ar:ImpIVA>` +
    "<ar:ImpTrib>0</ar:ImpTrib>" +
    "<ar:MonId>PES</ar:MonId>" +
    "<ar:MonCotiz>1</ar:MonCotiz>" +
    `<ar:CondicionIVAReceptorId>${ivaReceptor}</ar:CondicionIVAReceptorId>` +
    `${asocXml}` +
    `${ivaXml}` +
    "</ar:FECAEDetRequest></ar:FeDetReq></ar:FeCAEReq>";
  const root = await wsfe(cfg, det, "FECAESolicitar");
  const resultado = uno(root, "Resultado");
  const cae = uno(root, "CAE");
  let vto = uno(root, "CAEFchVto");
  const msgs = texts(root, "Msg");
  if (resultado !== "A" || !cae) {
    throw new ArcaError(msgs.slice(0, 4).join(" ") || "ARCA no autorizó el comprobante.");
  }
  if (/^\d{8}$/.test(vto)) vto = `${vto.slice(0, 4)}-${vto.slice(4, 6)}-${vto.slice(6, 8)}`;
  return {
    cae,
    caeVto: vto,
    numero: nro,
    numeroTxt: `${String(cfg.puntoVenta).padStart(5, "0")}-${String(nro).padStart(8, "0")}`,
    puntoVenta: cfg.puntoVenta,
    tipoAfip: opts.cbte,
    condicionIvaReceptor: ivaReceptor,
  };
}
