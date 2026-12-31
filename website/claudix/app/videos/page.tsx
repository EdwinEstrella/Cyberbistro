import type { Metadata } from "next";
import { SiteFooter } from "../components/SiteFooter";
import { SiteHeader } from "../components/SiteHeader";
import { allLessons, courseModules, publishedLessons } from "../lib/curso";
import { ProgressBar, StartButton } from "./CourseProgress";
import { LessonList } from "./LessonList";

export const metadata: Metadata = {
  title: "Curso de Cloudix — Aprende a manejar tu restaurante",
  description: "Curso en video para usar Cloudix desde cero, módulo por módulo, con ejemplos reales y ejercicios.",
};

export default function CoursePage() {
  return (
    <div className="flex min-h-screen flex-col overflow-x-clip">
      <SiteHeader />
      <main className="flex-1">
        <header className="bg-tomato text-white">
          <div className="awning" aria-hidden="true" />
          <div className="mx-auto grid max-w-7xl items-end gap-10 px-5 pb-16 pt-10 md:px-8 lg:grid-cols-[7fr_5fr]">
            <div>
              <h1 className="sign text-[clamp(3.5rem,9vw,7.25rem)]">Curso de Cloudix</h1>
              <p className="mt-6 max-w-xl text-xl leading-relaxed">
                Aprende a manejar tu restaurante desde cero. Cada lección usa lo que hiciste en la anterior, con ejemplos y ejercicios para practicar en tu negocio.
              </p>
            </div>
            <div>
              <ProgressBar />
              <div className="mt-6"><StartButton /></div>
            </div>
          </div>
        </header>

        <div className="mx-auto max-w-7xl px-5 py-16 md:px-8 md:py-20">
          <p className="text-lg text-muted-foreground">
            {allLessons.length} lecciones en {courseModules.length} módulos. {publishedLessons.length} ya disponibles; las demás se irán publicando.
          </p>
          {courseModules.map((module, index) => (
            <section key={module.title} aria-labelledby={`modulo-${index + 1}`} className="mt-12 grid gap-6 border-t-4 border-ink pt-6 lg:grid-cols-[4fr_8fr] lg:gap-12">
              <div>
                <h2 id={`modulo-${index + 1}`} className="sign text-4xl">{module.title}</h2>
                <p className="mt-3 max-w-xs text-muted-foreground">{module.description}</p>
              </div>
              <LessonList lessons={module.lessons} showDescription />
            </section>
          ))}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
