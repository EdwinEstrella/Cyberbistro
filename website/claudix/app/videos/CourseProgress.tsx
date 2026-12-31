"use client";

import Link from "next/link";
import { publishedLessons } from "../lib/curso";
import { useDoneLessons } from "./progress";

export function ProgressBar() {
  const done = useDoneLessons();
  const total = publishedLessons.length;
  const seen = publishedLessons.filter((lesson) => done.has(lesson.slug)).length;
  return (
    <div>
      <p className="font-semibold">
        {seen} de {total} lecciones disponibles vistas
      </p>
      <div
        role="progressbar"
        aria-label="Tu avance en el curso"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={seen}
        className="mt-3 h-3 overflow-hidden bg-ink/20"
      >
        <div className="h-full bg-mustard transition-[width]" style={{ width: `${(seen / total) * 100}%` }} />
      </div>
    </div>
  );
}

export function StartButton() {
  const done = useDoneLessons();
  const next = publishedLessons.find((lesson) => !done.has(lesson.slug)) ?? publishedLessons[0];
  const started = publishedLessons.some((lesson) => done.has(lesson.slug));
  return (
    <Link
      href={`/videos/${next.slug}`}
      className="inline-block rounded-sm bg-mustard px-7 py-4 text-lg font-bold text-ink transition-colors hover:bg-white"
    >
      {started ? `Continuar: lección ${next.number}` : "Empezar el curso"}
    </Link>
  );
}
