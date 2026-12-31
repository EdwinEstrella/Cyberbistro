import Link from "next/link";
import { WHATSAPP_URL } from "../lib/contacto";

const linkClass = "py-3 font-semibold underline-offset-4 decoration-2 hover:underline";

export function Logo() {
  return (
    <svg viewBox="0 0 22.5 30" className="h-7 w-auto fill-current" aria-hidden="true">
      <path d="M4.5 30V16.275C3.225 15.925 2.15625 15.225 1.29375 14.175C0.43125 13.125 0 11.9 0 10.5V0H3V10.5H4.5V0H7.5V10.5H9V0H12V10.5C12 11.9 11.5688 13.125 10.7063 14.175C9.84375 15.225 8.775 15.925 7.5 16.275V30H4.5M19.5 30V18H15V7.5C15 5.425 15.7313 3.65625 17.1938 2.19375C18.6563 0.73125 20.425 0 22.5 0V30H19.5" />
    </svg>
  );
}

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-50 bg-white text-ink">
      <nav aria-label="Principal" className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5 md:px-8">
        <Link href="/" className="flex items-center gap-2.5 text-tomato">
          <Logo />
          <span className="sign text-3xl">Cloudix</span>
        </Link>
        <div className="flex items-center gap-5 md:gap-8">
          <Link href="/#funciones" className={`${linkClass} hidden md:block`}>Funciones</Link>
          <Link href="/#planes" className={`${linkClass} hidden sm:block`}>Planes</Link>
          <Link href="/#equipo" className={`${linkClass} hidden md:block`}>Equipo</Link>
          <Link href="/videos" className={linkClass}>Curso</Link>
          <a
            href={WHATSAPP_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-sm bg-ink px-4 py-2.5 font-bold text-white transition-colors hover:bg-tomato"
          >
            Pedir demo
          </a>
        </div>
      </nav>
    </header>
  );
}
