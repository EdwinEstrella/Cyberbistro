import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteFooter } from "../../components/SiteFooter";
import { SiteHeader } from "../../components/SiteHeader";
import { courseModules, publishedLessons } from "../../lib/curso";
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
      <SiteHeader />
      <div className="flex-1 max-w-7xl w-full mx-auto px-5 md:px-8 pt-4 pb-20 grid gap-10 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <main className="min-w-0">
          <Link href="/videos" className="mb-3 inline-block py-2 font-semibold underline underline-offset-4 decoration-2 hover:text-tomato">Curso de Cloudix</Link>
          <LessonPlayer key={lesson.slug} lesson={lesson} />
          {next && (
            <Link
              href={`/videos/${next.slug}`}
              className="mt-12 block bg-tomato px-7 py-7 text-white transition-colors hover:bg-tomato-dark"
            >
              <span className="block font-semibold">Siguiente lección</span>
              <span className="sign mt-2 block text-4xl">{next.title}</span>
            </Link>
          )}
        </main>

        <aside aria-label="Contenido del curso" className="lg:sticky lg:top-24 lg:self-start lg:max-h-[calc(100vh-7rem)] overflow-y-auto border-t-4 border-ink">
          <div className="py-4 pr-4"><ProgressBar /></div>
          {courseModules.map((module) => (
            <section key={module.title} className="border-t-2 border-ink">
              <h2 className="sign pt-4 pb-1 text-2xl">
                {module.title}
              </h2>
              <LessonList lessons={module.lessons} currentSlug={lesson.slug} />
            </section>
          ))}
        </aside>
      </div>
      <SiteFooter />
    </div>
  );
}
