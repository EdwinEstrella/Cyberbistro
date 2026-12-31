/** La misma orden que se ve en la pantalla, como sale impresa en la cocina. */
export function Ticket({ className = "" }: { className?: string }) {
  return (
    <div className={`ticket w-56 px-5 pt-5 text-[13px] leading-snug ${className}`} aria-label="Comanda de ejemplo para la cocina">
      <p className="text-center text-base font-bold">COMANDA</p>
      <p className="mt-2 flex justify-between border-y border-dashed border-ink py-1.5"><span>Mesa</span><b>3</b></p>
      <p className="mt-2.5 flex justify-between gap-2"><b>Churrasco a la Parrilla</b><b>1×</b></p>
      <p className="mt-1.5 flex justify-between gap-2"><b>Papas Supremas</b><b>1×</b></p>
      <p className="mt-2.5 border-t border-dashed border-ink pt-2">Nota: churrasco término medio</p>
    </div>
  );
}
