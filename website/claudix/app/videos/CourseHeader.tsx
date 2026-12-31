import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export function CourseHeader({ backHref, backLabel }: { backHref: string; backLabel: string }) {
  return (
    <nav className="sticky top-0 z-50 glass-strong border-b border-white/5">
      <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-3">
          <img src="/logo.svg" className="w-8 h-8 object-contain" alt="" width={32} height={32} />
          <span className="text-xl font-display font-800 tracking-tight">Cloudix</span>
        </Link>
        <Link href={backHref} className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft size={16} aria-hidden="true" />
          {backLabel}
        </Link>
      </div>
    </nav>
  );
}
