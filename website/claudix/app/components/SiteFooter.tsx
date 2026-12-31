import Link from "next/link";
import { PHONE_LABEL, PHONE_URL, WHATSAPP_URL } from "../lib/contacto";
import { Logo } from "./SiteHeader";

const linkClass = "underline-offset-4 decoration-2 hover:underline";

export function SiteFooter() {
  return (
    <footer className="bg-ink text-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-end justify-between gap-10 px-5 py-14 md:px-8">
        <div>
          <p className="flex items-center gap-3">
            <Logo />
            <span className="sign text-5xl">Cloudix</span>
          </p>
          <p className="mt-4 text-white/75">Hecho en Santo Domingo por Azokia LLC. © 2026</p>
        </div>
        <ul className="flex flex-wrap gap-x-8 gap-y-3 font-semibold">
          <li><a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className={linkClass}>WhatsApp</a></li>
          <li><a href={PHONE_URL} className={linkClass}>{PHONE_LABEL}</a></li>
          <li><Link href="/videos" className={linkClass}>Curso de Cloudix</Link></li>
          <li><a href="https://azokia.com" className={linkClass}>azokia.com</a></li>
        </ul>
        <p className="w-full text-sm text-white/75">Ventas y soporte técnico de lunes a sábado.</p>
      </div>
    </footer>
  );
}
