export function OpcionesTab() {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center flex flex-col items-center gap-3 shadow-sm">
      <span className="inline-flex items-center rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">
        Próximamente
      </span>
      <h2 className="font-['Space_Grotesk'] text-lg font-bold text-foreground">
        Biblioteca de grupos de opciones
      </h2>
      <p className="text-xs text-muted-foreground max-w-md">
        Muy pronto podrás crear y administrar grupos de opciones reutilizables (proteínas, acompañantes, adicionales y sus recetas) desde esta pestaña.
      </p>
    </div>
  );
}
