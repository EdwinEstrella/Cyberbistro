interface TableAccount {
  numero: number;
  deuda_pendiente?: number;
  items_pendientes?: number;
}

/** Puts the open account of every table on the table buttons: owed amount, dishes and occupied or free. */
export function applyOpenAccounts<T extends TableAccount>(mesas: T[], openRows: readonly Record<string, unknown>[]): T[] {
  const byTable = new Map<number, { owed: number; count: number }>();
  for (const row of openRows) {
    const numero = Number(row.mesa_numero ?? 0);
    if (numero <= 0 || row.estado === "pagado") continue;
    const account = byTable.get(numero) ?? { owed: 0, count: 0 };
    account.owed += Number(row.subtotal ?? 0);
    account.count += 1;
    byTable.set(numero, account);
  }
  return mesas.map((mesa) => {
    const account = byTable.get(mesa.numero);
    return {
      ...mesa,
      estado: account ? ("ocupada" as const) : ("libre" as const),
      deuda_pendiente: account?.owed ?? 0,
      items_pendientes: account?.count ?? 0,
    };
  });
}
