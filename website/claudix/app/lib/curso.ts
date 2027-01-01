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
          file: "01-empezar-v3",
          seconds: 315,
          topics: [
            [3, "Qué vas a aprender"],
            [20, "Entrar al sistema"],
            [32, "El menú del sistema"],
            [45, "Clientes, inventario y finanzas"],
            [61, "Tu sucursal"],
            [74, "Abrir Ajustes"],
            [79, "Datos del negocio"],
            [95, "Dirección y teléfono"],
            [104, "¿Tienes cocina?"],
            [120, "El logo"],
            [129, "Vista previa del recibo"],
            [145, "Guardar"],
            [155, "Impuestos y propina"],
            [170, "¿ITBIS incluido o aparte?"],
            [189, "Otras opciones de cobro"],
            [209, "Medir la velocidad"],
            [221, "Las impresoras"],
            [239, "Crear a tus empleados"],
            [253, "Ejemplo: María, la cajera"],
            [270, "Tus mesas"],
            [282, "Errores comunes"],
            [296, "Resumen"],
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
        description: "Sin caja abierta no se cobra: cuenta el efectivo, inicia el ciclo y mira cómo se lleva la gaveta.",
        video: {
          file: "03-abrir-caja-v2",
          seconds: 248,
          topics: [
            [3, "Qué vas a aprender"],
            [16, "Sin caja abierta no se cobra"],
            [35, "¿Qué es un ciclo?"],
            [48, "La pantalla de Cierre"],
            [61, "Primero, cuenta el dinero"],
            [80, "Iniciar el ciclo"],
            [92, "Revisa y confirma"],
            [101, "La caja está abierta"],
            [113, "La caja esperada"],
            [127, "Una venta de prueba"],
            [141, "La cuenta se lleva sola"],
            [153, "Tarjeta, transferencia y gastos"],
            [167, "Una sola caja por sucursal"],
            [182, "¿Y si pasa la medianoche?"],
            [202, "Errores comunes"],
            [224, "Resumen"],
          ],
          practice: [
            "Cuenta el dinero de tu gaveta y abre la caja con ese monto.",
            "Haz una venta en efectivo y mira cómo cambia la caja esperada.",
            "Haz una con tarjeta y compara.",
          ],
        },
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
        description: "Cuatro ejemplos: una mesa que sigue pidiendo, dividir la cuenta, platos con opciones y un pedido para llevar.",
        video: {
          file: "04-venta-v2",
          seconds: 417,
          topics: [
            [3, "Qué vas a aprender"],
            [24, "La pantalla de Venta"],
            [35, "Buscar un plato"],
            [44, "El buscador"],
            [54, "Ejemplo 1: la mesa tres"],
            [65, "Elegir la mesa"],
            [69, "Agregar los platos"],
            [80, "Cambiar cantidades"],
            [89, "Nota para la cocina"],
            [97, "Mandar la orden"],
            [105, "La cuenta abierta"],
            [116, "Piden algo más"],
            [128, "Cobrar"],
            [135, "Comprobante, ITBIS y propina"],
            [149, "Ejemplo con ITBIS"],
            [164, "Ejemplo 2: dividir la cuenta"],
            [180, "La pre-cuenta"],
            [191, "Cliente"],
            [198, "Pagar en efectivo"],
            [216, "Confirmar el pago"],
            [225, "Ejemplo 3: platos con opciones"],
            [239, "Opción obligatoria"],
            [257, "Escoger el término"],
            [265, "Adicionales que se cobran"],
            [286, "Nota de un solo plato"],
            [297, "Corregir una opción"],
            [314, "Dos términos distintos"],
            [328, "Mandar y cobrar con opciones"],
            [350, "Ejemplo 4: para llevar"],
            [361, "Cobrar para llevar"],
            [373, "Errores comunes"],
            [400, "Resumen"],
          ],
          practice: [
            "Abre una orden en una mesa y agrégale algo después.",
            "Practica dividir una cuenta entre dos personas.",
            "Vende un plato con opciones y mira cómo se suma un adicional.",
            "Haz un pedido para llevar y revisa el cambio.",
          ],
        },
      },
      {
        number: 5,
        slug: "mesas-camarera",
        title: "Mesas y Camarera",
        description: "Mira el salón de un vistazo, une mesas y toma la orden al lado del cliente, desde el teléfono o la tableta.",
        video: {
          file: "05-mesas-camarera-v1",
          seconds: 289,
          topics: [
            [3, "Qué vas a aprender"],
            [21, "El plano de mesas"],
            [37, "Ver qué pidió una mesa"],
            [50, "Unir dos mesas"],
            [64, "Separarlas otra vez"],
            [81, "La campana"],
            [92, "La pantalla de la Camarera"],
            [106, "Cada una con su usuario"],
            [123, "Escoger la mesa"],
            [136, "Tomar la orden"],
            [146, "Platos con opciones"],
            [160, "Confirmar y mandar"],
            [174, "Saber cuáles son tus mesas"],
            [190, "La caja lo ve al momento"],
            [207, "Piden algo más"],
            [218, "Quitar un plato ya mandado"],
            [232, "Cobrar la mesa"],
            [247, "Errores comunes"],
            [269, "Resumen"],
          ],
          practice: [
            "Une dos mesas y vuelve a separarlas.",
            "Desde Camarera, manda una orden con un plato con opciones.",
            "Abre Venta, escoge esa mesa y comprueba que la orden ya está ahí.",
          ],
        },
      },
      {
        number: 6,
        slug: "cocina-entregas",
        title: "Cocina y Entregas",
        description: "Sigue cada plato desde la comanda hasta la mesa.",
        video: {
          file: "06-cocina-entregas-v1",
          seconds: 251,
          topics: [
            [3, "Qué vas a aprender"],
            [16, "Las tres columnas"],
            [30, "Cómo leer una comanda"],
            [44, "Ejemplo: llega una orden"],
            [61, "La cocina la recibe"],
            [79, "Empezar a prepararla"],
            [89, "Listo para entrega"],
            [100, "Si se perdió el papel"],
            [113, "La pantalla de Entregas"],
            [129, "Marcar lo entregado"],
            [141, "Los filtros"],
            [154, "Sacarla de la cocina"],
            [169, "Cuidado al cobrar antes"],
            [182, "Cerrar la cocina"],
            [197, "Una pantalla en la cocina"],
            [211, "Errores comunes"],
            [231, "Resumen"],
          ],
          practice: [
            "Manda una orden con un plato que vaya a cocina.",
            "Pásala por las tres columnas hasta Listos para entregar.",
            "En Entregas, marca cada plato y mira cómo sube el progreso.",
          ],
        },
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
        video: {
          file: "07-menu-digital-v1",
          seconds: 330,
          topics: [
            [3, "Qué vas a aprender"],
            [21, "Menú y Menú digital"],
            [40, "Actívalo y ponle nombre"],
            [57, "Los datos para tus clientes"],
            [70, "Recargo por envío"],
            [90, "Ponle foto a cada plato"],
            [109, "Consejos para las fotos"],
            [124, "Ocultar un plato"],
            [135, "Así lo ve el cliente"],
            [148, "Ejemplo: elegir un plato"],
            [162, "Recoger o a domicilio"],
            [178, "Un menú para cada día"],
            [194, "Marca sus platos enseguida"],
            [211, "Se agotó por hoy"],
            [231, "Quitar el calendario"],
            [245, "Comparte tu enlace"],
            [259, "Un código para cada mesa"],
            [271, "El cliente en la mesa"],
            [290, "Errores comunes"],
            [306, "Resumen"],
          ],
          practice: [
            "Activa tu menú y escribe el WiFi y el WhatsApp de tu negocio.",
            "Ponle foto a tus cinco platos más vendidos.",
            "Escanea el código con tu teléfono y mira cómo lo ve el cliente.",
          ],
        },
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
    title: "Equipo y empresas",
    description: "Lo que pagas cada quincena y las empresas que te compran a cuenta.",
    lessons: [
      {
        number: 11,
        slug: "gastos-nomina",
        title: "Gastos y nómina",
        description: "Registra lo que sale y paga a tu equipo.",
        video: {
          file: "11-gastos-nomina-v1",
          seconds: 308,
          topics: [
            [3, "Qué vas a aprender"],
            [18, "La pantalla de Gastos"],
            [31, "Crea tus categorías"],
            [45, "Una categoría tuya"],
            [60, "Registra un gasto"],
            [77, "Categoría, proveedor y fecha"],
            [88, "El historial"],
            [99, "Lo que no va aquí"],
            [115, "La nómina"],
            [126, "Registra a tu empleada"],
            [146, "El directorio"],
            [161, "El día y la quincena"],
            [174, "Un bono"],
            [187, "Un descuento"],
            [199, "El descuento de la TSS"],
            [214, "Revisa y paga"],
            [230, "Su recibo"],
            [244, "Si te equivocaste"],
            [256, "La nómina también es un gasto"],
            [268, "Tres consejos"],
            [285, "Resumen"],
          ],
          practice: [
            "Crea tus categorías y registra un gasto de hoy con su método de pago.",
            "Agrega a un empleado con su salario mensual y su frecuencia de pago.",
            "Prepara su quincena con un bono y un descuento, y revisa el total antes de pagar.",
          ],
        },
      },
      {
        number: 12,
        slug: "empresas",
        title: "Empresas y enlaces personalizados",
        description: "Crea el enlace de cada empresa, escoge sus platos y sus empleados, y cobra todo en un solo corte.",
      },
    ],
  },
  {
    title: "Cuadrar el negocio",
    description: "Cierre de caja, reportes, correcciones y ayuda.",
    lessons: [
      {
        number: 13,
        slug: "cierre",
        title: "Cierre de caja",
        description: "Cobra lo pendiente, cuenta la gaveta y cierra el día con su reporte.",
      },
      {
        number: 14,
        slug: "analiticas",
        title: "Analíticas y reporte 607",
        description: "Busca cualquier factura, compara tus días y mira quién te debe.",
      },
      {
        number: 15,
        slug: "anular",
        title: "Anular una venta y notas de crédito",
        description: "Qué hacer cuando te equivocas en una venta ya cobrada.",
      },
      {
        number: 16,
        slug: "soporte",
        title: "Soporte y dudas comunes",
        description: "Accesos de tu equipo, códigos de las mesas y qué hacer si algo falla.",
      },
    ],
  },
];

export const allLessons = courseModules.flatMap((module) => module.lessons);

export const publishedLessons = allLessons.filter((lesson): lesson is PublishedLesson => Boolean(lesson.video));

export const videoUrl = (file: string, extension: "mp4" | "vtt" | "jpg") => `${BASE}/${file}.${extension}`;

export const formatTime = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
