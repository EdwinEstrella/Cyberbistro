/** Curso de Cloudix. Los archivos viven en Cloudflare R2 (bucket `cloudix-videos`), no en este servidor. */
const BASE = "https://videos.azokia.com";

export interface LessonVideo {
  /** Nombre del archivo sin extensión. Cambia al corregir un video: quedan en caché un año. */
  file: string;
  seconds: number;
  /** [segundo en que empieza, tema] */
  topics: [number, string][];
  practice: string[];
}

export interface Lesson {
  number: number;
  slug: string;
  title: string;
  description: string;
  /** Sin video, la lección aparece como próxima. */
  video?: LessonVideo;
}

export interface CourseModule {
  title: string;
  description: string;
  lessons: Lesson[];
}

export type PublishedLesson = Lesson & { video: LessonVideo };

export const courseModules: CourseModule[] = [
  {
    title: "Primeros pasos",
    description: "Deja tu negocio listo antes de la primera venta.",
    lessons: [
      {
        number: 1,
        slug: "empezar",
        title: "Entrar y configurar tu negocio",
        description: "Entra al sistema, conoce el menú y configura tus datos, recibos, impuestos, impresoras, empleados y mesas.",
        video: {
          file: "01-empezar-v1",
          seconds: 309,
          topics: [
            [3, "Qué vas a aprender"],
            [20, "Entrar al sistema"],
            [32, "El menú del sistema"],
            [45, "Clientes, inventario y finanzas"],
            [61, "Tu sucursal"],
            [74, "Abrir Ajustes"],
            [79, "Datos del negocio"],
            [93, "Dirección y teléfono"],
            [102, "¿Tienes cocina?"],
            [118, "El logo"],
            [127, "Vista previa del recibo"],
            [142, "Guardar"],
            [152, "Impuestos y propina"],
            [169, "¿ITBIS incluido o aparte?"],
            [187, "Otras opciones de cobro"],
            [204, "Medir la velocidad"],
            [216, "Las impresoras"],
            [234, "Crear a tus empleados"],
            [248, "Ejemplo: María, la cajera"],
            [265, "Tus mesas"],
            [276, "Errores comunes"],
            [291, "Resumen"],
          ],
          practice: [
            "Escribe los datos de tu negocio en Ajustes y guarda los cambios.",
            "Imprime una prueba del recibo.",
            "Crea un usuario para cada empleado, con su rol.",
          ],
        },
      },
      {
        number: 2,
        slug: "menu",
        title: "Menú: categorías, platos y opciones",
        description: "Crea un plato completo: categoría, precio, término de la carne y receta que descuenta el inventario.",
        video: {
          file: "02-menu-v1",
          seconds: 302,
          topics: [
            [3, "Qué vas a aprender"],
            [18, "Menú y Menú digital"],
            [30, "La pantalla en tres partes"],
            [41, "Crear una categoría"],
            [54, "¿Cuántas categorías?"],
            [70, "Crear un plato"],
            [79, "Escoger la categoría"],
            [84, "¿Pasa por cocina?"],
            [100, "¿Qué es un extra?"],
            [114, "Guardar el plato"],
            [120, "Las opciones"],
            [133, "Ejemplo: término de la carne"],
            [148, "Agregar las opciones"],
            [159, "Precio extra"],
            [175, "Unir el grupo al plato"],
            [188, "Un grupo, muchos platos"],
            [201, "La receta"],
            [218, "¿Cuánto ganas?"],
            [233, "Se acabó un plato"],
            [245, "Buscar un plato"],
            [253, "Probarlo en Venta"],
            [265, "Errores comunes"],
            [283, "Resumen"],
          ],
          practice: [
            "Crea tus categorías y tus primeros diez platos.",
            "Crea un grupo de opciones y únelo a un plato.",
            "Marca un plato como agotado y vuelve a activarlo.",
          ],
        },
      },
      {
        number: 3,
        slug: "abrir-caja",
        title: "Abrir la caja del día",
        description: "Con cuánto efectivo empiezas y por qué importa al cerrar.",
      },
    ],
  },
  {
    title: "Vender en el local",
    description: "De la orden al cobro, pasando por la cocina.",
    lessons: [
      {
        number: 4,
        slug: "venta",
        title: "Venta: tomar la orden y cobrar",
        description: "Tres ejemplos: una mesa que sigue pidiendo, dividir la cuenta y un pedido para llevar.",
        video: {
          file: "04-venta-v1",
          seconds: 276,
          topics: [
            [3, "Qué vas a aprender"],
            [18, "La pantalla de Venta"],
            [30, "Buscar un plato"],
            [39, "El buscador"],
            [48, "Ejemplo 1: la mesa tres"],
            [59, "Elegir la mesa"],
            [64, "Agregar los platos"],
            [74, "Cambiar cantidades"],
            [83, "Nota para la cocina"],
            [92, "Mandar la orden"],
            [99, "La cuenta abierta"],
            [110, "Piden algo más"],
            [123, "Cobrar"],
            [130, "Comprobante, ITBIS y propina"],
            [142, "Ejemplo con ITBIS"],
            [156, "Ejemplo 2: dividir la cuenta"],
            [173, "La pre-cuenta"],
            [183, "Cliente"],
            [190, "Pagar en efectivo"],
            [208, "Confirmar el pago"],
            [217, "Ejemplo 3: para llevar"],
            [228, "Cobrar para llevar"],
            [240, "Errores comunes"],
            [259, "Resumen"],
          ],
          practice: [
            "Abre una orden en una mesa y agrégale algo después.",
            "Practica dividir una cuenta entre dos personas.",
            "Haz un pedido para llevar y revisa el cambio.",
          ],
        },
      },
      {
        number: 5,
        slug: "mesas-camarera",
        title: "Mesas y Camarera",
        description: "Atiende el salón desde el teléfono o la tableta.",
      },
      {
        number: 6,
        slug: "cocina-entregas",
        title: "Cocina y Entregas",
        description: "Sigue cada plato desde la comanda hasta la mesa.",
      },
    ],
  },
  {
    title: "Vender por internet",
    description: "Tu carta en el teléfono del cliente.",
    lessons: [
      {
        number: 7,
        slug: "menu-digital",
        title: "Menú digital",
        description: "Fotos, horarios, apariencia, enlace y código QR.",
      },
      {
        number: 8,
        slug: "pedidos",
        title: "Pedidos",
        description: "El cliente pide y la caja acepta.",
      },
    ],
  },
  {
    title: "Clientes e inventario",
    description: "Quién te debe, a quién le debes y qué te queda.",
    lessons: [
      {
        number: 9,
        slug: "clientes",
        title: "Clientes y cuentas por cobrar",
        description: "Vende a crédito y registra los abonos.",
      },
      {
        number: 10,
        slug: "compras",
        title: "Productos, compras y cuentas por pagar",
        description: "Controla lo que entra y lo que debes.",
      },
    ],
  },
  {
    title: "Cuadrar el negocio",
    description: "Gastos, cierre y comprobantes.",
    lessons: [
      {
        number: 11,
        slug: "gastos-nomina",
        title: "Gastos y nómina",
        description: "Registra lo que sale y paga a tu equipo.",
      },
      {
        number: 12,
        slug: "cierre",
        title: "Cierre de caja y analíticas",
        description: "Cuadra el efectivo y entiende tus números.",
      },
      {
        number: 13,
        slug: "facturacion-electronica",
        title: "Facturación electrónica y notas de crédito",
        description: "Qué necesitas para emitir comprobantes electrónicos.",
      },
      {
        number: 14,
        slug: "soporte",
        title: "Soporte y dudas comunes",
        description: "Qué hacer cuando algo no sale como esperabas.",
      },
    ],
  },
];

export const allLessons = courseModules.flatMap((module) => module.lessons);

export const publishedLessons = allLessons.filter((lesson): lesson is PublishedLesson => Boolean(lesson.video));

export const videoUrl = (file: string, extension: "mp4" | "vtt" | "jpg") => `${BASE}/${file}.${extension}`;

export const formatTime = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
