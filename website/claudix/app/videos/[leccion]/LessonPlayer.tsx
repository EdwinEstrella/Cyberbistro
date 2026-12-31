"use client";

import { useRef, useState } from "react";
import { Check } from "lucide-react";
import { formatTime, videoUrl, type PublishedLesson } from "../../lib/curso";
import { setLessonDone, useDoneLessons } from "../progress";

/** Al quedar solo el resumen, la lección cuenta como vista. */
const SEEN_BEFORE_END_SECONDS = 12;

export function LessonPlayer({ lesson }: { lesson: PublishedLesson }) {
  const { file, seconds, topics, practice } = lesson.video;
  const videoRef = useRef<HTMLVideoElement>(null);
  const [topicIndex, setTopicIndex] = useState(-1);
  const markedRef = useRef(false);
  const seen = useDoneLessons().has(lesson.slug);

  function handleTimeUpdate() {
    const time = videoRef.current?.currentTime ?? 0;
    setTopicIndex(topics.findLastIndex(([start]) => start <= time));
    if (!markedRef.current && time >= seconds - SEEN_BEFORE_END_SECONDS) {
      markedRef.current = true;
      setLessonDone(lesson.slug, true);
    }
  }

  function goTo(start: number) {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = start;
    void video.play().catch(() => undefined);
    video.scrollIntoView({ block: "center" });
  }

  return (
    <>
      <video
        ref={videoRef}
        controls
        playsInline
        preload="none"
        crossOrigin="anonymous"
        poster={videoUrl(file, "jpg")}
        aria-label={lesson.title}
        onTimeUpdate={handleTimeUpdate}
        className="w-full aspect-video rounded-md border border-border bg-black"
      >
        <source src={videoUrl(file, "mp4")} type="video/mp4" />
        <track kind="captions" src={videoUrl(file, "vtt")} srcLang="es" label="Español" />
      </video>

      <div className="mt-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 basis-80">
          <p className="text-sm text-primary font-medium">Lección {lesson.number}</p>
          <h1 className="mt-1 text-2xl md:text-3xl font-display font-800 tracking-tight">{lesson.title}</h1>
          <p className="mt-3 text-muted-foreground leading-relaxed max-w-2xl">{lesson.description}</p>
        </div>
        <button
          type="button"
          aria-pressed={seen}
          onClick={() => setLessonDone(lesson.slug, !seen)}
          className={`inline-flex items-center gap-2 rounded-full border px-5 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
            seen ? "border-primary text-primary" : "border-border hover:border-primary"
          }`}
        >
          <Check size={16} aria-hidden="true" />
          {seen ? "Lección vista" : "Marcar como vista"}
        </button>
      </div>

      <section className="mt-10" aria-labelledby="practica">
        <h2 id="practica" className="text-xl font-display font-700">Practica en tu negocio</h2>
        <ol className="mt-4 flex flex-col gap-3 list-decimal pl-5 marker:text-primary marker:font-semibold">
          {practice.map((task) => (
            <li key={task} className="pl-2 leading-relaxed">{task}</li>
          ))}
        </ol>
      </section>

      <section className="mt-10" aria-labelledby="temas">
        <h2 id="temas" className="text-xl font-display font-700">Temas de esta lección</h2>
        <p className="mt-1 text-sm text-muted-foreground">Toca un tema para ir a esa parte del video.</p>
        <ol className="mt-4 grid gap-x-6 sm:grid-cols-2">
          {topics.map(([start, title], index) => (
            <li key={start}>
              <button
                type="button"
                aria-current={index === topicIndex ? "true" : undefined}
                onClick={() => goTo(start)}
                className={`flex w-full items-baseline gap-4 rounded-sm px-3 py-2.5 text-left transition-colors cursor-pointer hover:bg-secondary/60 ${
                  index === topicIndex ? "bg-secondary text-primary" : ""
                }`}
              >
                <span className="w-10 shrink-0 text-sm text-muted-foreground tabular-nums">{formatTime(start)}</span>
                {title}
              </button>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
