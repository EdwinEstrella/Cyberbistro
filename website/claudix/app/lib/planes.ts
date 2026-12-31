export interface Plan {
  name: string;
  price: number;
  audience: string;
  features: string[];
  recommended?: boolean;
}

export const plans: Plan[] = [
  {
    name: "Básico",
    price: 50,
    audience: "Para cafeterías y food trucks que quieren dejar el papel.",
    features: [
      "1 sucursal",
      "3 usuarios, más el administrador",
      "Punto de venta",
      "Control de mesas",
      "Comandas digitales",
      "Facturación con NCF",
      "Soporte estándar",
    ],
  },
  {
    name: "Profesional",
    price: 90,
    audience: "Para restaurantes que quieren saber cuánto ganan con cada plato.",
    features: [
      "Hasta 3 sucursales",
      "5 usuarios, más el administrador",
      "Factura electrónica e-CF (DGII)",
      "Inventario con recetas",
      "Cuentas por pagar y por cobrar",
      "Menú digital con pedidos por QR",
      "Compras de insumos",
      "Soporte prioritario",
    ],
  },
  {
    name: "Empresarial",
    price: 175,
    recommended: true,
    audience: "Para cadenas y restaurantes que también venden a empresas.",
    features: [
      "Todo lo del plan Profesional",
      "Sucursales y usuarios ilimitados",
      "Menú digital para empresas: 2 enlaces",
      "Menús distintos por día",
      "Extras configurables por enlace",
      "Estado de cuenta en PDF por fechas",
      "Control central de todas las sedes",
      "Integraciones por API",
      "Soporte 24/7 dedicado",
    ],
  },
  {
    name: "Corporativo",
    price: 299,
    audience: "Para catering y servicios de comida a empresas grandes.",
    features: [
      "Todo lo del plan Empresarial",
      "Menú digital para empresas: 6 enlaces",
      "Factura e-CF consolidada al mes por empresa",
      "Lista de empleados autorizados",
      "Límite de crédito con bloqueo automático",
      "Reportes detallados por empresa",
      "Configuración asistida",
    ],
  },
];

interface MenuItem {
  name: string;
  detail: string;
  plan: string;
}

export const featureMenu: { title: string; items: MenuItem[] }[] = [
  {
    title: "En el salón",
    items: [
      { name: "Punto de venta", detail: "Mesas, para llevar, notas y cuentas divididas.", plan: "Básico" },
      { name: "Control de mesas", detail: "Cuáles están libres, ocupadas o por limpiar.", plan: "Básico" },
      { name: "Comandas digitales", detail: "La cocina recibe solo lo nuevo de cada mesa.", plan: "Básico" },
    ],
  },
  {
    title: "En la trastienda",
    items: [
      { name: "Recetas e inventario", detail: "Cada venta descuenta sus ingredientes.", plan: "Profesional" },
      { name: "Compras de insumos", detail: "Facturas de proveedores y costos al día.", plan: "Profesional" },
      { name: "Cuentas por pagar y cobrar", detail: "Quién te debe y a quién le debes.", plan: "Profesional" },
    ],
  },
  {
    title: "Con tus clientes",
    items: [
      { name: "Menú digital con QR", detail: "El cliente pide y la caja acepta.", plan: "Profesional" },
      { name: "Menús por día", detail: "El lunes una carta, el viernes otra.", plan: "Empresarial" },
      { name: "Crédito a empresas", detail: "Con límite y bloqueo automático.", plan: "Corporativo" },
    ],
  },
  {
    title: "Con la DGII",
    items: [
      { name: "Comprobantes NCF", detail: "Consumo, crédito fiscal y gubernamental.", plan: "Básico" },
      { name: "Factura electrónica e-CF", detail: "Se emite desde la misma caja.", plan: "Profesional" },
      { name: "Factura consolidada", detail: "Una sola al mes por cada empresa.", plan: "Corporativo" },
    ],
  },
];
