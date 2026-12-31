import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Clock } from "lucide-react";
import { publishedVideos, videoUrl } from "../lib/videos";

export const metadata: Metadata = {
  title: "Videos tutoriales — Cloudix",
  description: "Aprende a usar Cloudix módulo por módulo, con ejemplos de situaciones reales de un restaurante.",
};

export default function VideosPage() {
  return (
    <div className="flex flex-col min-h-screen">
      <nav className="sticky top-0 z-50 glass-strong border-b border-white/5">
        <div className="max-w-7xl mx-auto px-6 h-20 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-3">
            <img src="/logo.svg" className="w-10 h-10 object-contain" alt="" width={40} height={40} />
            <span className="text-2xl font-display font-800 tracking-tight">Cloudix</span>
          </Link>
          <Link href="/" className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeft size={16} />
            Volver al inicio
          </Link>
        </div>
      </nav>

      <main className="flex-1 max-w-5xl w-full mx-auto px-6 py-16 md:py-24">
        <h1 className="text-4xl md:text-6xl font-display font-800 tracking-tight">Aprende a usar Cloudix</h1>
        <p className="text-muted-foreground mt-4 text-lg max-w-2xl">
          Un video por módulo, con ejemplos de situaciones reales de un restaurante. Iremos agregando los demás.
        </p>

        <ol className="mt-14 flex flex-col gap-16">
          {publishedVideos.map((video) => (
            <li key={video.file}>
              <video
                controls
                playsInline
                preload="none"
                crossOrigin="anonymous"
                poster={videoUrl(video.file, "jpg")}
                aria-label={video.title}
                className="w-full aspect-video rounded-md border border-border bg-black"
              >
                <source src={videoUrl(video.file, "mp4")} type="video/mp4" />
                <track kind="captions" src={videoUrl(video.file, "vtt")} srcLang="es" label="Español" />
              </video>
              <h2 className="mt-6 text-2xl font-display font-700">{video.title}</h2>
              <p className="mt-2 text-muted-foreground leading-relaxed">{video.description}</p>
              <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
                <Clock size={16} className="text-primary" />
                {video.duration}
              </p>
            </li>
          ))}
        </ol>
      </main>
    </div>
  );
}
