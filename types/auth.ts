export type RolUsuario = "admin" | "operador" | "superadmin" | "cliente" | "caja" | "franquiciado" | "franquiciada";

export type EstadoCuenta = "pendiente" | "activa" | "rechazada";

export type TipoPersona = "persona" | "empresa";

export type TipoCuentaCliente =
  | "generico"
  | "descuentos"
  | "credito_super"
  | "linea_credito";

export type PerfilCliente = {
  tipoPersona: TipoPersona;
  tipoLocal: string;
  productosInteres: string;
  direccion: string;
  /** Otras direcciones que el cliente cargó al pedir. */
  direcciones?: string[];
  telefono: string;
  horarioAtencion: string;
  deseaAsesor: boolean;
  franjaReparto?: "manana" | "tarde";
  fotoPerfil?: string;
  codigo?: string;
  apellido?: string;
  /** Fecha AAAA-MM-DD. */
  cumpleanos?: string;
  /** CUIT o DNI. */
  documento?: string;
  /** Porcentaje propio de esta ficha. En caja reemplaza al descuento general. */
  descuento?: number;
};

export type SesionPublica = {
  email: string;
  nombre: string;
  rol: RolUsuario;
  tipoCuenta?: TipoCuentaCliente;
  /** Descuento propio de la ficha. En el catálogo reemplaza al general. */
  descuento?: number;
  /** Local de la franquicia. Vacío en administración y en la caja central. */
  franquiciaId?: string;
};

export type Usuario = SesionPublica & {
  id: string;
  passwordHash: string;
  estado: EstadoCuenta;
  perfil?: PerfilCliente;
  tipoCuenta?: TipoCuentaCliente;
  notaInterna?: string;
  /** Partes del menú de caja. Si no está, un empleado ve todo menos Deudas. */
  permisosCaja?: string[];
  /** Si es franquiciada, el local que maneja. Si es su empleado, el id de esa franquicia. */
  franquiciaId?: string;
  reglasEmpleado?: ReglasEmpleado;
  creadoEn: string;
};

export type ReglasEmpleado = {
  /** No puede cobrar cuentas / imputar pagos (legado; preferir permiso "cobrar"). */
  impedirCobrarDeudas: boolean;
  /** No puede dejar ventas en deuda (legado; preferir permiso "generarDeuda"). */
  impedirGenerarDeuda?: boolean;
  /** Ve un aviso cuando su acción queda registrada como incidencia. */
  mostrarIncidencias: boolean;
  /** Puede sacar un producto ya cargado en la venta. */
  puedeBorrarLinea: boolean;
  /** Puede cobrarse a sí mismo, con el descuento de su ficha de cliente. */
  puedeDescontarse: boolean;
  /** Ficha de cliente que es este mismo empleado. Vacío si no tiene. */
  clientePropioId: string;
  /** Fichas de cliente que este empleado no puede cobrar. */
  clientesBloqueados: string[];
};

export type UsuarioPublico = Omit<Usuario, "passwordHash">;
