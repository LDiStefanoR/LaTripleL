import { SignJWT, jwtVerify } from "jose";
import { secretSesion } from "@/lib/auth-config";
import type { RolUsuario, SesionPublica } from "@/types/auth";

const encoder = new TextEncoder();

function clave() {
  return encoder.encode(secretSesion());
}

export async function firmarSesion(datos: SesionPublica) {
  return new SignJWT({
    email: datos.email,
    nombre: datos.nombre,
    rol: datos.rol,
    ...(datos.franquiciaId ? { franquiciaId: datos.franquiciaId } : {}),
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(clave());
}

export async function leerSesionToken(
  token: string | undefined,
): Promise<SesionPublica | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, clave());
    const email = String(payload.email ?? "");
    const nombre = String(payload.nombre ?? "");
    const rol = payload.rol as RolUsuario;
    if (!email || (rol !== "admin" && rol !== "operador" && rol !== "superadmin" && rol !== "cliente" && rol !== "caja" && rol !== "franquiciado" && rol !== "franquiciada")) {
      return null;
    }
    const franquiciaId = String(payload.franquiciaId ?? "").trim();
    return { email, nombre, rol, ...(franquiciaId ? { franquiciaId } : {}) };
  } catch {
    return null;
  }
}
