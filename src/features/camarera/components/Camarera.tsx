import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLiveTables } from "../../../shared/hooks/useLiveTables";
import { supabase } from "../../../shared/lib/supabase";
import { useAuth } from "../../../shared/hooks/useAuth";
import { useTenantCurrency } from "../../../shared/hooks/useTenantCurrency";
import { generateMesasConfig } from "../../tables/config/mesas";
import { loadCantidadMesas } from "../../../shared/lib/tenantMesasSettings";
import { buildComandaReceiptHtml } from "../../../shared/lib/receiptTemplates";
import { getThermalPrintSettings } from "../../../shared/lib/thermalStorage";
import { printThermalHtml } from "../../../shared/lib/thermalPrint";
import { resolveKitchenPrintTenant } from "../../../shared/lib/kitchenPrintTenant";
import { isDesktopCloudUnavailable } from "../../../shared/lib/cloudAvailability";
import { readLocalMirror } from "../../../shared/lib/localFirst";
import { normalizeTenantRol } from "../../../shared/lib/roleNav";
import { readLocalConsumos, saveLocalConsumos, deleteLocalConsumo, readLocalComandas, saveLocalComanda, deleteLocalComanda } from "../../../shared/lib/ordersLocal";
import { ConfirmModal } from "../../../shared/components/ConfirmModal";
import { useSucursal } from "../../../app/context/SucursalContext";
import { buildOrderWrites, persistOrderWrites, splitCartByDestination } from "../../pos/lib/orderWrites";
import { useKitchenEnabled } from "../../../shared/lib/tenantKitchenSettings";
import { loadTenantBillingSettings } from "../../../shared/lib/tenantBillingSettings";
import { tableOrderBlockedReason } from "../../cierre/lib/openCycle";
import { printDispatchSlip } from "../../../shared/lib/dispatchSlip";
import {
  optionsFingerprint,
  parseOptionSnapshot,
  type ModifierGroup,
  type OptionSnapshot,
} from "../../menu/lib/modifiers";
import { useDishModifiers } from "../../pos/hooks/useDishModifiers";
import {
  addCartLine,
  changeCartLineQty,
  getCartItemCount,
  getCartSubtotal,
  getDishCountInCart,
  removeCartLine,
  resolveDishTapAction,
  updateCartLine,
  type PosCartLine,
} from "../../pos/lib/cartLines";
import {
  ModifierPickerDialog,
  type ModifierPickerConfirmPayload,
} from "../../pos/components/ModifierPickerDialog";
import { CartLineOptionsSummary } from "../../pos/components/CartLineOptionsSummary";

interface Plato {
  id: number;
  nombre: string;
  precio: number;
  categoria: string;
  disponible: boolean;
  va_a_cocina: boolean;
}

interface MesaOption {
  id: string;
  numero: number;
  deuda_pendiente: number;
  items_pendientes: number;
  mine_pending: boolean;
  owner_names: string[];
}

type CartItem = PosCartLine<Plato>;

interface MesaConsumoRow {
  id: string;
  comanda_id: string | null;
  plato_id: number | null;
  nombre: string;
  cantidad: number;
  precio_unitario: number;
  subtotal: number;
  tipo: "cocina" | "directo" | string;
  estado: string;
  created_at: string;
  created_by_auth_user_id: string | null;
  mesa_numero?: number | null;
  sucursal_id?: string | null;
  opciones?: unknown;
}

interface TenantUserLite {
  auth_user_id: string | null;
  nombre: string | null;
  email: string | null;
}

interface MesaConsumoGroup {
  key: string;
  rows: MesaConsumoRow[];
  ids: string[];
  comandaIds: string[];
  plato_id: number | null;
  nombre: string;
  cantidad: number;
  precio_unitario: number;
  subtotal: number;
  opciones: OptionSnapshot[];
  tipo: string;
  estado: string;
  ownerId: string | null;
  ownerName: string;
}

interface TenantPrintRow {
  nombre_negocio: string | null;
  rnc: string | null;
  direccion: string | null;
  telefono: string | null;
  logo_url: string | null;
  moneda?: string | null;
}

function getTenantUserName(row: TenantUserLite | undefined, fallback = "Sin asignar") {
  if (!row) return fallback;
  return row.nombre?.trim() || row.email?.trim() || fallback;
}

function buildOwnerNameMap(users: TenantUserLite[]) {
  const map = new Map<string, string>();
  for (const userRow of users) {
    if (!userRow.auth_user_id) continue;
    map.set(userRow.auth_user_id, getTenantUserName(userRow));
  }
  return map;
}

function getMesaConsumoGroupKey(row: MesaConsumoRow) {
  const fp = optionsFingerprint(parseOptionSnapshot(row.opciones));
  return [
    row.plato_id ?? row.nombre,
    row.nombre,
    fp,
    row.precio_unitario,
    row.tipo,
    row.estado,
    row.created_by_auth_user_id ?? "sin-camarera",
  ].join("|");
}

function groupMesaConsumos(rows: MesaConsumoRow[], ownerNameByAuthId: Map<string, string>) {
  const groups = new Map<string, MesaConsumoGroup>();

  for (const row of rows) {
    const key = getMesaConsumoGroupKey(row);
    const ownerName = row.created_by_auth_user_id
      ? ownerNameByAuthId.get(row.created_by_auth_user_id) ?? "Camarera"
      : "Sin asignar";
    const current = groups.get(key);
    if (!current) {
      groups.set(key, {
        key,
        rows: [row],
        ids: [row.id],
        comandaIds: row.comanda_id ? [row.comanda_id] : [],
        plato_id: row.plato_id,
        nombre: row.nombre,
        cantidad: Number(row.cantidad),
        precio_unitario: Number(row.precio_unitario),
        subtotal: Number(row.subtotal),
        opciones: parseOptionSnapshot(row.opciones),
        tipo: row.tipo,
        estado: row.estado,
        ownerId: row.created_by_auth_user_id,
        ownerName,
      });
      continue;
    }

    current.rows.push(row);
    current.ids.push(row.id);
    if (row.comanda_id && !current.comandaIds.includes(row.comanda_id)) current.comandaIds.push(row.comanda_id);
    current.cantidad += Number(row.cantidad);
    current.subtotal += Number(row.subtotal);
  }

  return Array.from(groups.values());
}

const LIVE_TABLES = ["consumos"] as const;

export function Camarera() {
  const { tenantId, user, rol, plan, loading: authLoading } = useAuth();
  const { activeSucursalId } = useSucursal();
  const kitchenEnabled = useKitchenEnabled(tenantId);
  const { formatMoney } = useTenantCurrency();
  const [posModifierPickerEnabled, setPosModifierPickerEnabled] = useState(true);
  const { groupsForDish } = useDishModifiers(tenantId, plan, { pickerEnabled: posModifierPickerEnabled });
  const [platos, setPlatos] = useState<Plato[]>([]);
  const [mesas, setMesas] = useState<MesaOption[]>([]);
  const [selectedMesaNumero, setSelectedMesaNumero] = useState<number | null>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [pickerTarget, setPickerTarget] = useState<{
    mode: "add" | "edit";
    plato: Plato;
    groups: ModifierGroup[];
    line?: CartItem;
  } | null>(null);
  const [mesaConsumos, setMesaConsumos] = useState<MesaConsumoRow[]>([]);
  const [ownerNameByAuthId, setOwnerNameByAuthId] = useState<Map<string, string>>(new Map());
  const [deletingConsumoId, setDeletingConsumoId] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState("Todos");
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const [orderNotes, setOrderNotes] = useState("");

  const [confirmState, setConfirmState] = useState<{ open: boolean; message: string; onConfirm: () => void, title?: string, variant?: "danger" | "primary" }>({ open: false, message: "", onConfirm: () => {} });
  const showConfirm = (message: string, onConfirm: () => void, title = "Confirmar", variant: "danger" | "primary" = "danger") => setConfirmState({ open: true, message, onConfirm, title, variant });

  useEffect(() => {
    if (!tenantId) return;
    let cancelled = false;
    void loadTenantBillingSettings(tenantId).then((settings) => {
      if (cancelled || !settings) return;
      setPosModifierPickerEnabled(settings.posModifierPickerEnabled);
    });
    return () => {
      cancelled = true;
    };
  }, [tenantId]);

  useEffect(() => {
    if (authLoading) return;
    if (!tenantId) {
      setPlatos([]);
      setMesas([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    const loadOpenConsumos = async () => {
      try {
        const rows = await readLocalConsumos(tenantId, { sucursalId: activeSucursalId, unpaidOnly: true });
        return {
          data: (rows as unknown as MesaConsumoRow[])
            .filter((row) => row.estado !== "pagado" && (!row.sucursal_id || row.sucursal_id === activeSucursalId)),
          error: null,
        };
      } catch (err) {
        return { data: [], error: err };
      }
    };

    Promise.all([
      supabase
        .from("platos")
        .select("*")
        .eq("tenant_id", tenantId)
        .eq("sucursal_id", activeSucursalId)
        .eq("disponible", true)
        .order("categoria"),
      loadOpenConsumos(),
      loadCantidadMesas(tenantId),
      supabase
        .from("tenant_users")
        .select("auth_user_id, nombre, email")
        .eq("tenant_id", tenantId),
    ]).then(([platosRes, consumosRes, cantidadMesas, usersRes]) => {
      if (cancelled) return;
      if (!platosRes.error && platosRes.data) setPlatos(platosRes.data as Plato[]);

      const ownerMap = !usersRes.error && usersRes.data
        ? buildOwnerNameMap(usersRes.data as TenantUserLite[])
        : new Map<string, string>();
      setOwnerNameByAuthId(ownerMap);

      const deudaPorMesa = new Map<number, { deuda: number; items: number; mine: boolean; owners: Set<string> }>();
      if (!consumosRes.error && consumosRes.data) {
        for (const row of consumosRes.data as Array<{ mesa_numero: number | null; subtotal: number; created_by_auth_user_id: string | null }>) {
          const mesaNumero = Number(row.mesa_numero);
          if (mesaNumero <= 0) continue;
          const current = deudaPorMesa.get(mesaNumero) ?? { deuda: 0, items: 0, mine: false, owners: new Set<string>() };
          current.deuda += Number(row.subtotal);
          current.items += 1;
          if (row.created_by_auth_user_id && row.created_by_auth_user_id === user?.id) current.mine = true;
          if (row.created_by_auth_user_id) {
            current.owners.add(ownerMap.get(row.created_by_auth_user_id) ?? "Camarera");
          }
          deudaPorMesa.set(mesaNumero, current);
        }
      }

      setMesas(
        generateMesasConfig(cantidadMesas).map((mesa) => {
          const deuda = deudaPorMesa.get(mesa.numero);
          return {
            id: String(mesa.id),
            numero: mesa.numero,
            deuda_pendiente: deuda?.deuda ?? 0,
            items_pendientes: deuda?.items ?? 0,
            mine_pending: deuda?.mine ?? false,
            owner_names: deuda ? Array.from(deuda.owners) : [],
          };
        })
      );
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [authLoading, tenantId, user?.id, activeSucursalId]);

  const loadSelectedMesaConsumos = useCallback(async (mesaNumero: number | null, { live = false } = {}) => {
    if (!tenantId || !mesaNumero) {
      setMesaConsumos([]);
      return;
    }
    try {
      const rows = await readLocalConsumos(tenantId, { sucursalId: activeSucursalId, mesaNumero, unpaidOnly: true, throwOnError: true });
      if (live && selectedMesaRef.current !== mesaNumero) return;
      setMesaConsumos(
        (rows as unknown as MesaConsumoRow[])
          .filter((row) => Number(row.mesa_numero) === mesaNumero && row.estado !== "pagado" && (!row.sucursal_id || row.sucursal_id === activeSucursalId))
          .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
      );
      return;
    } catch {
      // A failed live refresh must not blank the account on screen.
      if (live) return;
    }
    const { data, error } = await supabase
      .from("consumos")
      .select("id, comanda_id, plato_id, nombre, cantidad, precio_unitario, subtotal, tipo, estado, created_at, created_by_auth_user_id")
      .eq("tenant_id", tenantId)
      .eq("sucursal_id", activeSucursalId)
      .eq("mesa_numero", mesaNumero)
      .neq("estado", "pagado")
      .order("created_at", { ascending: false });

    if (error || !data) {
      setMesaConsumos([]);
      return;
    }
    setMesaConsumos(data as MesaConsumoRow[]);
  }, [tenantId, activeSucursalId]);

  const selectedMesaRef = useRef(selectedMesaNumero);
  useLayoutEffect(() => {
    selectedMesaRef.current = selectedMesaNumero;
  }, [selectedMesaNumero]);
  useLiveTables(tenantId, LIVE_TABLES, () => {
    if (selectedMesaNumero) void loadSelectedMesaConsumos(selectedMesaNumero, { live: true });
  });

  useEffect(() => {
    void loadSelectedMesaConsumos(selectedMesaNumero);
  }, [loadSelectedMesaConsumos, selectedMesaNumero]);

  const categories = useMemo(
    () => ["Todos", ...Array.from(new Set(platos.map((p) => p.categoria || "General")))],
    [platos]
  );

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const filteredPlatos = platos.filter((plato) => {
    const matchesCategory = activeCategory === "Todos" || (plato.categoria || "General") === activeCategory;
    if (!matchesCategory) return false;
    if (!normalizedSearch) return true;
    return `${plato.nombre} ${plato.categoria || "General"}`.toLowerCase().includes(normalizedSearch);
  });

  const selectedMesa = mesas.find((mesa) => mesa.numero === selectedMesaNumero) ?? null;
  const mesaConsumoGroups = useMemo(() => groupMesaConsumos(mesaConsumos, ownerNameByAuthId), [mesaConsumos, ownerNameByAuthId]);
  const normalizedRole = normalizeTenantRol(rol);
  const isCamareraRole = normalizedRole === "mesero";
  const selectedMesaHasOtherOwner = Boolean(
    selectedMesa && selectedMesa.items_pendientes > 0 && !selectedMesa.mine_pending
  );
  const canEditSelectedMesa = Boolean(selectedMesa) && (!isCamareraRole || !selectedMesaHasOtherOwner);
  const selectedMesaOwnerLabel = selectedMesa?.owner_names.length
    ? selectedMesa.owner_names.join(", ")
    : selectedMesa?.items_pendientes ? "Sin asignar" : "Sin camarera";
  const cartTotal = getCartSubtotal(cart);
  const cartItemsCount = getCartItemCount(cart);

  function handleDishTap(plato: Plato) {
    if (!canEditSelectedMesa) {
      setMessage("Esta mesa pertenece a otra camarera. Puedes verla, pero no editarla.");
      return;
    }
    const action = resolveDishTapAction(plato, groupsForDish(plato.id));
    if (action.type === "open_picker") {
      setPickerTarget({
        mode: "add",
        plato: action.plato,
        groups: action.groups,
      });
      return;
    }
    setCart((prev) => addCartLine(prev, { plato: action.plato }));
  }

  function handleEditCartLine(item: CartItem) {
    if (!canEditSelectedMesa) return;
    const groups = groupsForDish(item.plato.id);
    if (groups.length === 0) return;
    setPickerTarget({
      mode: "edit",
      plato: item.plato,
      groups,
      line: item,
    });
  }

  function handlePickerConfirm(payload: ModifierPickerConfirmPayload) {
    if (!pickerTarget) return;
    if (pickerTarget.mode === "edit" && pickerTarget.line) {
      const targetLineId = pickerTarget.line.lineId;
      setCart((prev) =>
        updateCartLine(prev, targetLineId, {
          opciones: payload.opciones,
          unitPrice: payload.unitPrice,
          cantidad: payload.cantidad,
          nota: payload.nota,
        }),
      );
    } else {
      setCart((prev) =>
        addCartLine(prev, {
          plato: pickerTarget.plato,
          opciones: payload.opciones,
          unitPrice: payload.unitPrice,
          cantidad: payload.cantidad,
          nota: payload.nota,
        }),
      );
    }
    setPickerTarget(null);
  }

  function changeQty(lineId: string, delta: number) {
    setCart((prev) => changeCartLineQty(prev, lineId, delta));
  }

  function removeItem(lineId: string) {
    setCart((prev) => removeCartLine(prev, lineId));
  }

  async function submitOrder() {
    if (!tenantId || !selectedMesa || cart.length === 0 || !canEditSelectedMesa) return;
    setSending(true);
    setMessage("");

    const blocked = await tableOrderBlockedReason(tenantId, activeSucursalId);
    if (blocked) {
      setMessage(blocked);
      setSending(false);
      return;
    }

    const { kitchenItems } = splitCartByDestination(cart, kitchenEnabled);

    if (kitchenItems.length > 0) {
      const { data: cocinaEstado } = await supabase
        .from("cocina_estado")
        .select("activa")
        .eq("tenant_id", tenantId)
        .eq("sucursal_id", activeSucursalId)
        .limit(1);

      if (cocinaEstado?.[0]?.activa === false) {
        setMessage("Cocina está cerrada. No se pudo mandar la orden.");
        setSending(false);
        return;
      }
    }

    const orderWrites = buildOrderWrites(cart, {
      tenantId,
      sucursalId: activeSucursalId ?? "",
      mesaNumero: selectedMesa.numero,
      userId: user?.id ?? null,
      notes: orderNotes,
      kitchenEnabled,
    });

    try {
      await persistOrderWrites(
        { saveComanda: saveLocalComanda, saveConsumos: saveLocalConsumos },
        tenantId,
        orderWrites,
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "No se pudo registrar la orden.");
      setSending(false);
      return;
    }

    // Printed only once the account has it: the kitchen must not cook what nobody will charge.
    if (orderWrites.comanda) {
      const comanda = orderWrites.comanda;

      // Cloud when reachable, else the local tenant row, else a minimal header:
      // the kitchen ticket must print even with the cloud down.
      const tenantRow = await resolveKitchenPrintTenant({
        cloudUnavailable: !navigator.onLine || (await isDesktopCloudUnavailable().catch(() => true)),
        fetchCloud: async (columns) =>
          await supabase.from("tenants").select(columns).eq("id", tenantId).single(),
        readLocal: async () => {
          const rows = await readLocalMirror<TenantPrintRow & { id?: string }>(tenantId, "tenants");
          return rows.find((row) => row.id === tenantId) ?? null;
        },
      });

      {
        const printSettings = getThermalPrintSettings();
        if (printSettings.printComandas !== false) {
          const paperWidthMm = printSettings.paperWidthMm;
          const html = buildComandaReceiptHtml(
            tenantRow,
            {
              id: String(comanda.id),
              numero_comanda: (comanda as { numero_comanda?: number }).numero_comanda,
              mesa_numero: comanda.mesa_numero as number | null,
              items: (comanda.items as Array<{ nombre: string; cantidad: number; precio?: number; categoria?: string; notas?: string; opciones?: unknown }>) ?? [],
              notas: (comanda.notas as string | null) ?? null,
              created_at: (comanda.created_at as string | null) ?? null,
            },
            paperWidthMm
          );
          void printThermalHtml(html, { printType: "kitchen" });
        }
      }
    } else if (!kitchenEnabled) {
      void printDispatchSlip(tenantId, {
        mesa_numero: selectedMesa.numero,
        items: cart.map((item) => ({
          nombre: item.plato.nombre,
          categoria: item.plato.categoria || "General",
          cantidad: item.cantidad,
          ...(item.opciones.length > 0 ? { opciones: item.opciones } : {}),
          ...(item.nota?.trim() ? { notas: item.nota.trim() } : {}),
        })),
        notas: orderNotes.trim() || null,
        created_at: new Date().toISOString(),
      });
    }

    setMesas((prev) =>
      prev.map((mesa) =>
        mesa.numero === selectedMesa.numero
          ? {
              ...mesa,
              deuda_pendiente: mesa.deuda_pendiente + cartTotal,
              items_pendientes: mesa.items_pendientes + cart.length,
              mine_pending: true,
              owner_names: Array.from(new Set([...mesa.owner_names, ownerNameByAuthId.get(user?.id ?? "") ?? "Tu mesa"])),
            }
          : mesa
      )
    );
    setCart([]);
    setOrderNotes("");
    await loadSelectedMesaConsumos(selectedMesa.numero);
    setMessage(`Orden enviada a Mesa ${String(selectedMesa.numero).padStart(2, "0")}.`);
    setSending(false);
  }

  async function deleteMesaConsumoGroup(group: MesaConsumoGroup) {
    if (!tenantId || !selectedMesa) return;
    if (isCamareraRole && group.ownerId !== user?.id) {
      setMessage("Solo puedes editar los consumos de tus propias mesas.");
      return;
    }
    showConfirm(`Eliminar ${group.cantidad}× ${group.nombre} de la Mesa ${selectedMesa.numero}?`, async () => {
      setDeletingConsumoId(group.key);
      setMessage("");

    for (const consumoId of group.ids) {
      await deleteLocalConsumo(tenantId, consumoId);
    }

    for (const comandaId of group.comandaIds) {
      const remaining = (await readLocalConsumos(tenantId, { comandaId, unpaidOnly: true }))
        .filter((row: any) => !group.ids.includes(row.id));

      if (!remaining || remaining.length === 0) {
        await deleteLocalComanda(tenantId, comandaId);
      } else {
        const qtyToRemove = group.rows
          .filter((row) => row.comanda_id === comandaId)
          .reduce((sum, row) => sum + Number(row.cantidad), 0);
        const comandas = await readLocalComandas(tenantId);
        const comanda = comandas.find((row: any) => row.id === comandaId);
        const items = Array.isArray(comanda?.items) ? [...(comanda.items as any[])] : [];
        const groupFp = optionsFingerprint(group.opciones);
        const idx = items.findIndex(
          (item) =>
            item.nombre === group.nombre &&
            Number(item.precio) === Number(group.precio_unitario) &&
            optionsFingerprint(parseOptionSnapshot(item.opciones)) === groupFp
        );
        if (idx >= 0) {
          const currentQty = Number(items[idx].cantidad || 0);
          if (currentQty <= qtyToRemove) items.splice(idx, 1);
          else items[idx] = { ...items[idx], cantidad: currentQty - qtyToRemove };
          if (comanda) {
            await saveLocalComanda(tenantId, { ...comanda, items });
          }
        }
      }
    }

    await loadSelectedMesaConsumos(selectedMesa.numero);
    setMesas((prev) => prev.map((mesa) => {
      if (mesa.numero !== selectedMesa.numero) return mesa;
      const nextItems = Math.max(0, mesa.items_pendientes - group.ids.length);
      return {
        ...mesa,
        deuda_pendiente: Math.max(0, mesa.deuda_pendiente - Number(group.subtotal)),
        items_pendientes: nextItems,
        mine_pending: nextItems > 0 ? mesa.mine_pending : false,
        owner_names: nextItems > 0 ? mesa.owner_names : [],
      };
    }));
      setMessage(`${group.nombre} eliminado de la mesa.`);
      setDeletingConsumoId(null);
    }, "Eliminar Consumo");
  }

  if (authLoading || loading) {
    return <div className="flex-1 grid place-items-center text-muted-foreground">Cargando módulo de camarera...</div>;
  }

  return (
    <div className="flex-1 min-h-0 bg-background p-3 pb-28 sm:p-5 sm:pb-5 lg:p-6 overflow-y-auto">
      <div className="mx-auto max-w-[1280px] flex flex-col gap-4 sm:gap-5">
        {message ? <div className="rounded-2xl border border-primary/20 bg-primary/10 px-4 py-3 text-sm font-semibold text-primary">{message}</div> : null}

        <section className="grid grid-cols-1 xl:grid-cols-[360px_280px_minmax(0,1fr)] gap-4 lg:gap-5 items-start">
          <aside className="order-2 rounded-[20px] sm:rounded-[24px] border border-black/10 dark:border-white/10 bg-card p-3 sm:p-5 xl:sticky xl:top-4">
            <h2 className="font-['Space_Grotesk'] text-sm sm:text-lg font-bold text-foreground">Mesas</h2>
            <div className="mt-3 sm:mt-4 grid grid-cols-5 min-[390px]:grid-cols-6 min-[480px]:grid-cols-7 sm:grid-cols-8 md:grid-cols-10 xl:grid-cols-3 gap-1.5 sm:gap-2">
              {mesas.map((mesa) => {
                const selected = selectedMesaNumero === mesa.numero;
                return (
                    <button
                      key={mesa.id}
                      type="button"
                      onClick={() => {
                        if (selectedMesaNumero !== mesa.numero) {
                          setSelectedMesaNumero(mesa.numero);
                          setCart([]);
                          setOrderNotes("");
                        }
                      }}
                      className={`min-h-[46px] sm:min-h-[58px] rounded-xl sm:rounded-2xl border px-1.5 py-1.5 sm:p-2 text-center sm:text-left transition-all active:scale-[0.98] ${
                      selected
                        ? "border-primary bg-primary text-primary-foreground shadow-lg"
                        : mesa.items_pendientes > 0
                          ? mesa.mine_pending
                            ? "border-destructive/60 bg-destructive/10 text-destructive ring-2 ring-emerald-500/70 hover:border-destructive"
                            : "border-destructive/50 bg-destructive/10 text-destructive hover:border-destructive"
                          : "border-black/10 dark:border-white/10 bg-muted/30 text-foreground hover:border-primary/50"
                    }`}
                  >
                    <span className="flex items-center gap-1 font-['Space_Grotesk'] text-sm sm:text-lg font-bold leading-none">{mesa.mine_pending ? <span className="size-2 rounded-full bg-emerald-500" aria-label="Tu mesa" /> : null}{String(mesa.numero).padStart(2, "0")}</span>
                    <span className={`mt-1 block text-[8px] sm:text-[10px] font-bold uppercase leading-none ${selected ? "text-primary-foreground/75" : mesa.items_pendientes > 0 ? "text-destructive/80" : "text-muted-foreground"}`}>
                      {mesa.items_pendientes > 0 ? `${mesa.items_pendientes} pend.` : "Libre"}
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>

          <main className="order-3 min-w-0 rounded-[24px] border border-black/10 dark:border-white/10 bg-card p-3 sm:p-5">
            <div className="mb-3">
              <label htmlFor="camarera-search" className="sr-only">Buscar platos</label>
              <input
                id="camarera-search"
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="BUSCAR PLATO..."
                autoComplete="off"
                className="w-full rounded-2xl border border-black/10 bg-background px-4 py-3 font-['Space_Grotesk'] text-sm font-bold uppercase tracking-widest text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/50 dark:border-white/10"
              />
            </div>

            <div className="-mx-3 sm:-mx-5 px-3 sm:px-5 flex gap-2 overflow-x-auto pb-3">
              {categories.map((category) => (
                <button
                  key={category}
                  type="button"
                  onClick={() => setActiveCategory(category)}
                  className={`shrink-0 rounded-full px-4 py-2 text-[11px] font-bold uppercase tracking-widest border transition-colors ${
                    activeCategory === category
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-muted/40 text-muted-foreground border-black/10 dark:border-white/10"
                  }`}
                >
                  {category}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-3 2xl:grid-cols-4 gap-2.5 sm:gap-4">
              {filteredPlatos.length === 0 ? (
                <div className="col-span-full rounded-2xl border border-dashed border-black/10 p-6 text-center text-sm text-muted-foreground dark:border-white/10">
                  No hay platos que coincidan con la búsqueda.
                </div>
              ) : filteredPlatos.map((plato) => {
                const hasOptions = groupsForDish(plato.id).length > 0;
                const qtyInCart = getDishCountInCart(cart, plato.id);
                return (
                <button
                  key={plato.id}
                  type="button"
                  onClick={() => handleDishTap(plato)}
                  disabled={!canEditSelectedMesa}
                  className="min-h-[118px] sm:min-h-[132px] rounded-[18px] sm:rounded-[20px] border border-black/10 dark:border-white/10 bg-background p-3 sm:p-4 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/45 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <span className="block font-['Space_Grotesk'] text-sm sm:text-base font-bold text-foreground leading-tight">{plato.nombre}</span>
                  <span className="mt-2 block text-[11px] text-muted-foreground uppercase tracking-widest">
                    {plato.categoria || "General"}
                    {hasOptions ? " · con opciones" : ""}
                  </span>
                  <div className="mt-3 sm:mt-4 flex items-baseline justify-between gap-2">
                    <span className="text-base sm:text-lg font-bold text-primary">{formatMoney(plato.precio)}</span>
                    {qtyInCart > 0 ? (
                      <span className="text-[10px] font-bold uppercase text-primary">{qtyInCart}</span>
                    ) : null}
                  </div>
                </button>
                );
              })}
            </div>
          </main>

          <aside className="order-1 rounded-[24px] border border-black/10 dark:border-white/10 bg-card p-4 sm:p-5 xl:sticky xl:top-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-['Space_Grotesk'] text-lg font-bold text-foreground">Pedido</h2>
                <p className="text-xs text-muted-foreground">{selectedMesa ? `Mesa ${String(selectedMesa.numero).padStart(2, "0")} - ${selectedMesaOwnerLabel}` : "Selecciona una mesa"}</p>
              </div>
              {cart.length > 0 ? (
                <button type="button" onClick={() => { setCart([]); setOrderNotes(""); }} className="text-[10px] font-bold uppercase tracking-widest text-destructive bg-transparent border-none">Vaciar</button>
              ) : null}
            </div>

            {selectedMesa ? (
              <div className="mt-4 rounded-2xl border border-black/10 dark:border-white/10 bg-background p-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Mesa actual</span>
                  <span className="text-[10px] font-bold uppercase tracking-widest text-destructive">
                    {mesaConsumoGroups.length > 0 ? `${mesaConsumoGroups.reduce((sum, group) => sum + group.cantidad, 0)} pendiente(s)` : "Libre"}
                  </span>
                </div>
                <div className="mt-3 max-h-44 overflow-y-auto space-y-2 pr-1">
                  {mesaConsumoGroups.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No hay consumos cargados en esta mesa.</p>
                  ) : mesaConsumoGroups.map((group) => {
                    const canDeleteGroup = !isCamareraRole || group.ownerId === user?.id;
                    return (
                      <div key={group.key} className={`rounded-xl border p-2 ${canDeleteGroup ? "border-destructive/15 bg-destructive/5" : "border-black/10 bg-muted/25 dark:border-white/10"}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-[13px] font-bold text-foreground leading-tight">{group.cantidad}× {group.nombre}</p>
                            <CartLineOptionsSummary
                              opciones={group.opciones}
                              className="pl-0 mt-0.5"
                            />
                            <p className="text-[10px] font-bold uppercase text-muted-foreground">{group.tipo} · {group.estado}</p>
                            <p className="text-[10px] font-semibold text-muted-foreground">Camarera: {group.ownerName}</p>
                          </div>
                          <p className="text-[12px] font-bold text-destructive">{formatMoney(Number(group.subtotal))}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void deleteMesaConsumoGroup(group)}
                          disabled={!canDeleteGroup || deletingConsumoId === group.key}
                          className="mt-2 text-[10px] font-bold uppercase tracking-widest text-destructive bg-transparent border-none disabled:opacity-40"
                        >
                          {deletingConsumoId === group.key ? "Eliminando..." : canDeleteGroup ? "Eliminar de mesa" : "Solo lectura"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div className="mt-4 max-h-none xl:max-h-[48vh] overflow-y-auto space-y-3 pr-1">
              {cart.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-black/10 dark:border-white/10 p-6 text-center text-sm text-muted-foreground">
                  {canEditSelectedMesa ? "Agrega platos desde la carta. Si algo se cargo mal, lo podes eliminar antes de mandar." : "Esta mesa es de otra camarera. Podes verla en rojo, pero no editarla."}
                </div>
              ) : cart.map((item) => {
                const canEditOptions = groupsForDish(item.plato.id).length > 0;
                return (
                <div key={item.lineId} className="rounded-2xl border border-black/10 dark:border-white/10 bg-background p-3">
                  <div className="flex items-start justify-between gap-3">
                    {canEditOptions ? (
                      <button
                        type="button"
                        onClick={() => handleEditCartLine(item)}
                        className="text-left bg-transparent border-none p-0 cursor-pointer hover:opacity-85 min-w-0 flex-1"
                      >
                        <p className="font-bold text-foreground leading-tight">{item.cantidad} × {item.plato.nombre}</p>
                        <CartLineOptionsSummary
                          opciones={item.opciones}
                          nota={item.nota}
                          className="pl-2 mt-0.5"
                        />
                        <p className="text-xs text-muted-foreground mt-0.5">{formatMoney(item.unitPrice)} c/u</p>
                      </button>
                    ) : (
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-foreground leading-tight">{item.cantidad} × {item.plato.nombre}</p>
                        <CartLineOptionsSummary
                          opciones={item.opciones}
                          nota={item.nota}
                          className="pl-2 mt-0.5"
                        />
                        <p className="text-xs text-muted-foreground mt-0.5">{formatMoney(item.unitPrice)} c/u</p>
                      </div>
                    )}
                    <p className="font-bold text-primary shrink-0">{formatMoney(item.unitPrice * item.cantidad)}</p>
                  </div>
                  <div className="mt-3 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => changeQty(item.lineId, -1)} className="min-w-[44px] min-h-[44px] rounded-xl bg-muted text-foreground font-bold border border-black/10 dark:border-white/10">−</button>
                      <span className="w-8 text-center font-bold tabular-nums">{item.cantidad}</span>
                      <button type="button" onClick={() => changeQty(item.lineId, 1)} className="min-w-[44px] min-h-[44px] rounded-xl bg-muted text-foreground font-bold border border-black/10 dark:border-white/10">+</button>
                    </div>
                    <button type="button" onClick={() => removeItem(item.lineId)} className="text-[10px] font-bold uppercase tracking-widest text-destructive bg-transparent border-none">Eliminar</button>
                  </div>
                </div>
                );
              })}
            </div>
            
            {cart.length > 0 ? (
              <div className="mt-4">
                <label htmlFor="camarera-notes" className="sr-only">Notas de la orden</label>
                <textarea
                  id="camarera-notes"
                  value={orderNotes}
                  onChange={(e) => setOrderNotes(e.target.value)}
                  placeholder="Notas para la cocina (opcional)..."
                  className="w-full rounded-[14px] border border-black/10 bg-background px-4 py-3 font-['Inter'] text-sm text-foreground outline-none resize-none h-[72px] dark:border-white/10 focus:border-primary/50 transition-colors"
                />
              </div>
            ) : null}

            <div className="mt-5 border-t border-black/10 dark:border-white/10 pt-4 space-y-3">
              <div className="flex items-center justify-between font-bold text-foreground">
                <span>Total</span>
                <span className="text-xl text-primary">{formatMoney(cartTotal)}</span>
              </div>
              <button
                type="button"
                onClick={submitOrder}
                disabled={!selectedMesa || cart.length === 0 || sending || !canEditSelectedMesa}
                className="w-full rounded-2xl bg-primary px-5 py-4 font-bold uppercase tracking-widest text-primary-foreground shadow-lg transition-all hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {sending ? "Mandando..." : "Confirmar y mandar"}
              </button>
            </div>
          </aside>
        </section>

        <div className="fixed inset-x-3 bottom-3 z-40 rounded-[22px] border border-black/10 bg-card/95 p-3 shadow-2xl backdrop-blur dark:border-white/10 sm:hidden">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
                {selectedMesa ? `Mesa ${String(selectedMesa.numero).padStart(2, "0")}` : "Sin mesa"}
              </p>
              <p className="font-['Space_Grotesk'] text-lg font-bold text-primary">{formatMoney(cartTotal)}</p>
            </div>
            <button
              type="button"
              onClick={submitOrder}
              disabled={!selectedMesa || cart.length === 0 || sending || !canEditSelectedMesa}
              className="shrink-0 rounded-2xl bg-primary px-4 py-3 text-[11px] font-bold uppercase tracking-widest text-primary-foreground shadow-lg disabled:opacity-45"
            >
              {sending ? "Mandando" : `Mandar ${cartItemsCount || ""}`}
            </button>
          </div>
        </div>
      </div>
      
      <ConfirmModal
        open={confirmState.open}
        title={confirmState.title ?? "Confirmar"}
        message={confirmState.message}
        onConfirm={() => {
          confirmState.onConfirm();
          setConfirmState(s => ({ ...s, open: false }));
        }}
        onCancel={() => setConfirmState(s => ({ ...s, open: false }))}
        variant={confirmState.variant}
      />

      {pickerTarget && (
        <ModifierPickerDialog
          open={true}
          mode={pickerTarget.mode}
          platoName={pickerTarget.plato.nombre}
          basePrice={pickerTarget.plato.precio}
          groups={pickerTarget.groups}
          initialOptions={pickerTarget.line?.opciones}
          initialQuantity={pickerTarget.line?.cantidad}
          initialNote={pickerTarget.line?.nota}
          formatMoney={formatMoney}
          onClose={() => setPickerTarget(null)}
          onConfirm={handlePickerConfirm}
        />
      )}
    </div>
  );
}
