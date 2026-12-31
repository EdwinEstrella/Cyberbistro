import type { Metadata } from "next";
import { allLessons, courseModules, publishedLessons } from "../lib/curso";
import { CourseHeader } from "./CourseHeader";
import { ProgressBar, StartButton } from "./CourseProgress";
import { LessonList } from "./LessonList";

export const metadata: Metadata = {
  title: "Curso de Cloudix — Aprende a manejar tu restaurante",
  description: "Curso en video para usar Cloudix desde cero, módulo por módulo, con ejemplos reales y ejercicios.",
};

export default function CoursePage() {
  return (
    <div className="flex flex-col min-h-screen">
      <CourseHeader backHref="/" backLabel="Volver al inicio" />
      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-12 md:py-20 grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <header className="lg:sticky lg:top-28 lg:self-start">
          <h1 className="text-4xl md:text-5xl font-display font-800 tracking-tight">Curso de Cloudix</h1>
          <p className="mt-5 text-lg text-muted-foreground max-w-xl">
            Aprende a manejar tu restaurante desde cero. Cada lección usa lo que hiciste en la anterior, con ejemplos reales y ejercicios para practicar en tu negocio.
          </p>
          <p className="mt-5 text-sm text-muted-foreground">
            {allLessons.length} lecciones en {courseModules.length} módulos. {publishedLessons.length} ya disponibles; las demás se irán publicando.
          </p>
          <div className="mt-8"><StartButton /></div>
          <div className="mt-8 max-w-sm"><ProgressBar /></div>
        </header>

        <div className="flex flex-col gap-10">
          {courseModules.map((module, index) => (
            <section key={module.title} aria-labelledby={`modulo-${index + 1}`}>
              <h2 id={`modulo-${index + 1}`} className="text-xl font-display font-700">
                Módulo {index + 1}: {module.title}
              </h2>
              <p className="mt-1 text-muted-foreground">{module.description}</p>
              <div className="mt-4 overflow-hidden rounded-md border border-border bg-card">
                <LessonList lessons={module.lessons} showDescription />
              </div>
            </section>
          ))}
        </div>
      </main>
    </div>
  );
}
