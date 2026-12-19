import { cookies } from "next/headers";
import { COOKIE_SESION } from "@/lib/auth-config";
import { firmarSesion, leerSesionToken } from "@/lib/sesion-token";
import type { SesionPublica } from "@/types/auth";

export { leerSesionToken, firmarSesion };

export async function getSesion(): Promise<SesionPublica | null> {
  const jar = await cookies();
  const base = await leerSesionToken(jar.get(COOKIE_SESION)?.value);
  if (!base) return base;
  const { buscarUsuarioPorEmail } = await import("@/lib/usuarios");
  const usuario = await buscarUsuarioPorEmail(base.email);
  if (!usuario) return base;
  // El token dura 30 días: el rol y el local salen de la cuenta guardada, no del token.
  const actual: SesionPublica = {
    email: base.email,
    nombre: base.nombre,
    rol: usuario.rol,
    ...(usuario.franquiciaId ? { franquiciaId: usuario.franquiciaId } : {}),
  };
  if (actual.rol !== "cliente") return actual;
  const { parseTipoCuenta } = await import("@/lib/tipo-cuenta");
  const descuento = Math.min(100, Math.max(0, Math.round(usuario.perfil?.descuento ?? 0)));
  return { ...actual, tipoCuenta: parseTipoCuenta(usuario.tipoCuenta), descuento };
}

export async function guardarSesion(
  datos: SesionPublica,
  opciones?: { recordar?: boolean },
) {
  const token = await firmarSesion(datos);
  const jar = await cookies();
  const recordar = opciones?.recordar ?? false;
  jar.set(COOKIE_SESION, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    ...(recordar ? { maxAge: 60 * 60 * 24 * 30 } : {}),
    secure: process.env.NODE_ENV === "production",
  });
}

export async function borrarSesion() {
  const jar = await cookies();
  jar.set(COOKIE_SESION, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    secure: process.env.NODE_ENV === "production",
  });
  jar.delete(COOKIE_SESION);
}
