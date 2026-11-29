/**
 * Factura electrónica ARCA / AFIP (WSAA + WSFEv1).
 */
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

async function postSoap(url: string, body: string, soapAction: string): Promise<string> {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "text/xml; charset=utf-8",
      SOAPAction: soapAction,
    },
    body,
  });
  const text = await res.text();
  if (!res.ok) throw new ArcaError(`No se pudo conectar con ARCA (${res.status}).`);
  return text;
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

export async function probarArca() {
  const cfg = await leerArcaConfig();
  const ambiente = cfg.ambiente === "homo" ? "homologación" : "producción";
  const dummy = await feDummy(cfg.ambiente);
  const resultado: {
    ok: true;
    ambiente: string;
    appserver: string;
    dbserver: string;
    authserver: string;
    autenticado: boolean;
    ultimo?: number;
    tipo?: number;
    puntoVenta?: number;
    aviso?: string;
  } = {
    ok: true,
    ambiente,
    appserver: dummy.appserver,
    dbserver: dummy.dbserver,
    authserver: dummy.authserver,
    autenticado: false,
  };
  if (!arcaListo(cfg)) {
    resultado.aviso =
      "AFIP/ARCA responde. Falta CUIT, certificado PEM y clave privada para autenticar el punto de venta.";
    return resultado;
  }
  await login(cfg);
  resultado.autenticado = true;
  const cbte = CBTE[tipoFactura(cfg)];
  const nro = await ultimo(cfg, cbte);
  resultado.ultimo = nro;
  resultado.tipo = cbte;
  resultado.puntoVenta = cfg.puntoVenta;
  return resultado;
}

export async function emitirCae(opts: {
  cbte: number;
  total: number;
  doc?: string;
  asociados?: { tipo: number; pto: number; nro: number }[];
}): Promise<ResultadoCae> {
  const cfg = await leerArcaConfig();
  const doc = String(opts.doc ?? "").replace(/\D/g, "");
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
  };
}
