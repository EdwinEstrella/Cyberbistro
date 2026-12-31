/** Los archivos viven en Cloudflare R2 (bucket `cloudix-videos`), no en este servidor. */
const BASE = "https://videos.azokia.com";

export interface TutorialVideo {
  number: number;
  /** Nombre del archivo sin extensión. Cambia al corregir un video: quedan en caché un año. */
  file: string;
  title: string;
  description: string;
  duration: string;
}

export const publishedVideos: TutorialVideo[] = [
  {
    number: 4,
    file: "04-venta-v1",
    title: "Venta: tomar la orden y cobrar",
    description:
      "Mesa, platos, notas para la cocina, cobro y cambio. Con tres ejemplos: una mesa que pide más, dividir la cuenta y un pedido para llevar.",
    duration: "4:36",
  },
];

export const videoUrl = (file: string, extension: "mp4" | "vtt" | "jpg") => `${BASE}/${file}.${extension}`;
