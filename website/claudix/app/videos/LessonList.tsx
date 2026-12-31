"use client";

import Link from "next/link";
import { Check } from "lucide-react";
import { formatTime, type Lesson } from "../lib/curso";
import { useDoneLessons } from "./progress";

interface LessonListProps {
  lessons: Lesson[];
  currentSlug?: string;
  showDescription?: boolean;
}

export function LessonList({ lessons, currentSlug, showDescription = false }: LessonListProps) {
  const done = useDoneLessons();
  return (
    <ol className="flex flex-col">
      {lessons.map((lesson) => {
        const seen = done.has(lesson.slug);
        const current = lesson.slug === currentSlug;
        const row = (
          <>
            <span
              className={`flex size-8 shrink-0 items-center justify-center rounded-full border text-sm font-semibold tabular-nums ${
                seen ? "border-transparent gradient-primary text-primary-foreground" : current ? "border-primary text-primary" : "border-border"
              }`}
            >
              {seen ? <Check size={16} aria-label="Vista" /> : lesson.number}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium leading-snug">{lesson.title}</span>
              {showDescription && <span className="mt-1 block text-sm text-muted-foreground">{lesson.description}</span>}
            </span>
            <span className="shrink-0 pt-1 text-sm text-muted-foreground tabular-nums">
              {lesson.video ? formatTime(lesson.video.seconds) : "Próximamente"}
            </span>
          </>
        );
        return (
          <li key={lesson.slug} className="border-t border-border first:border-t-0">
            {lesson.video ? (
              <Link
                href={`/videos/${lesson.slug}`}
                aria-current={current ? "page" : undefined}
                className={`flex items-start gap-4 px-4 py-4 transition-colors hover:bg-secondary/60 ${current ? "bg-secondary" : ""}`}
              >
                {row}
              </Link>
            ) : (
              <div className="flex items-start gap-4 px-4 py-4 text-muted-foreground">{row}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
