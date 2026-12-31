"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { publishedLessons } from "../lib/curso";
import { useDoneLessons } from "./progress";

export function ProgressBar() {
  const done = useDoneLessons();
  const total = publishedLessons.length;
  const seen = publishedLessons.filter((lesson) => done.has(lesson.slug)).length;
  return (
    <div>
      <p className="text-sm text-muted-foreground">
        {seen} de {total} lecciones disponibles vistas
      </p>
      <div
        role="progressbar"
        aria-label="Tu avance en el curso"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={seen}
        className="mt-2 h-2 rounded-full bg-secondary overflow-hidden"
      >
        <div className="h-full gradient-primary transition-[width]" style={{ width: `${(seen / total) * 100}%` }} />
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
      className="inline-flex items-center gap-2 rounded-full gradient-primary px-7 py-3.5 font-semibold text-primary-foreground hover:opacity-90 transition-opacity"
    >
      {started ? `Continuar: lección ${next.number}` : "Empezar el curso"}
      <ArrowRight size={18} aria-hidden="true" />
    </Link>
  );
}
