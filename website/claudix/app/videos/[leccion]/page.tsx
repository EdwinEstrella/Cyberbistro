import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { courseModules, publishedLessons } from "../../lib/curso";
import { CourseHeader } from "../CourseHeader";
import { ProgressBar } from "../CourseProgress";
import { LessonList } from "../LessonList";
import { LessonPlayer } from "./LessonPlayer";

interface LessonPageProps {
  params: Promise<{ leccion: string }>;
}

export const dynamicParams = false;

export function generateStaticParams() {
  return publishedLessons.map((lesson) => ({ leccion: lesson.slug }));
}

export async function generateMetadata({ params }: LessonPageProps): Promise<Metadata> {
  const { leccion } = await params;
  const lesson = publishedLessons.find((item) => item.slug === leccion);
  return lesson ? { title: `${lesson.title} — Curso de Cloudix`, description: lesson.description } : {};
}

export default async function LessonPage({ params }: LessonPageProps) {
  const { leccion } = await params;
  const index = publishedLessons.findIndex((item) => item.slug === leccion);
  if (index === -1) notFound();
  const lesson = publishedLessons[index];
  const next = publishedLessons[index + 1];

  return (
    <div className="flex flex-col min-h-screen">
      <CourseHeader backHref="/videos" backLabel="Ver el curso" />
      <div className="flex-1 max-w-7xl w-full mx-auto px-6 py-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <main className="min-w-0">
          <LessonPlayer key={lesson.slug} lesson={lesson} />
          {next && (
            <Link
              href={`/videos/${next.slug}`}
              className="mt-10 flex items-center justify-between gap-4 rounded-md border border-border bg-card px-6 py-5 transition-colors hover:border-primary"
            >
              <span>
                <span className="block text-sm text-muted-foreground">Siguiente lección</span>
                <span className="mt-1 block font-display font-700 text-lg">{next.title}</span>
              </span>
              <ArrowRight className="shrink-0 text-primary" aria-hidden="true" />
            </Link>
          )}
        </main>

        <aside aria-label="Contenido del curso" className="lg:sticky lg:top-24 lg:self-start lg:max-h-[calc(100vh-7rem)] overflow-y-auto rounded-md border border-border bg-card">
          <div className="p-4 border-b border-border"><ProgressBar /></div>
          {courseModules.map((module, moduleIndex) => (
            <section key={module.title} className="border-b border-border last:border-b-0">
              <h2 className="px-4 pt-5 pb-2 text-sm font-display font-700">
                Módulo {moduleIndex + 1}: {module.title}
              </h2>
              <LessonList lessons={module.lessons} currentSlug={lesson.slug} />
            </section>
          ))}
        </aside>
      </div>
    </div>
  );
}
