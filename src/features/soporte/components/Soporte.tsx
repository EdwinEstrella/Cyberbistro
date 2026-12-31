import { useState, useEffect } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router";
import { supabase, createIsolatedAuthClient, formatSupabaseConnectivityError } from "../../../shared/lib/supabase";
import { useAuth } from "../../../shared/hooks/useAuth";
import { useSucursal } from "../../../app/context/SucursalContext";
import { buildStaffProvisioningRecoveryMessage } from "./staffProvisioning";
import { loadCantidadMesas, saveCantidadMesas } from "../../../shared/lib/tenantMesasSettings";
import {
  countActiveUsersByRole,
  extractTenantUserLimitConfig,
  getLimitForRole,
  type TenantUserLimitConfig,
} from "../../../shared/lib/tenantUserLimits";
import { ConfirmModal } from "../../../shared/components/ConfirmModal";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../shared/ui/select";

const STAFF_ROLES = [
  { value: "cajera", label: "Cajera / Venta" },
  { value: "contabilidad", label: "Contabilidad" },
  { value: "mesero", label: "Camarera" },
  { value: "cocina", label: "Cocina" },
] as const;

interface TenantUserRow {
  id: string;
  email: string;
  rol: string;
  nombre: string | null;
  activo: boolean | null;
  auth_user_id: string | null;
}

interface TenantRow {
  id: string;
  [key: string]: unknown;
}

// ─────────────────────────────────────────────
// USUARIOS PANEL
// ─────────────────────────────────────────────

function UsuariosPanel() {
  const { tenantId, tenantUser, user } = useAuth();
  const { sucursales } = useSucursal();
  const [teamUsers, setTeamUsers] = useState<TenantUserRow[]>([]);
  const [tenantLimitConfig, setTenantLimitConfig] = useState<TenantUserLimitConfig>({
    userLimitEnabled: false,
    adminUserLimit: null,
    cajeraUserLimit: null,
    cocinaUserLimit: null,
    meseroUserLimit: null,
  });
  const [listLoading, setListLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [nombre, setNombre] = useState("");
  const [rol, setRol] = useState<(typeof STAFF_ROLES)[number]["value"]>("cajera");
  const [selectedBranchIds, setSelectedBranchIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [success, setSuccess] = useState("");
  const [error, setError] = useState("");

  const [confirmState, setConfirmState] = useState<{ open: boolean; message: string; onConfirm: () => void, title?: string, variant?: "danger" | "primary" }>({ open: false, message: "", onConfirm: () => {} });
  const showConfirm = (message: string, onConfirm: () => void, title = "Confirmar", variant: "danger" | "primary" = "danger") => setConfirmState({ open: true, message, onConfirm, title, variant });

  async function loadUsers() {
    if (!tenantId) return;
    setListLoading(true);
    const [usersRes, tenantRes] = await Promise.all([
      supabase.from("tenant_users").select("id, email, rol, nombre, activo, auth_user_id").eq("tenant_id", tenantId).order("email"),
      supabase.from("tenants").select("*").eq("id", tenantId).maybeSingle(),
    ]);
    if (!usersRes.error && usersRes.data) setTeamUsers(usersRes.data as TenantUserRow[]);
    if (!tenantRes.error && tenantRes.data) setTenantLimitConfig(extractTenantUserLimitConfig(tenantRes.data as TenantRow));
    setListLoading(false);
  }

  useEffect(() => { void loadUsers(); }, [tenantId]);
  useEffect(() => {
    setSelectedBranchIds((current) => current.filter((id) => sucursales.some((branch) => branch.id === id)));
  }, [sucursales]);

  function handleDeleteUser(row: TenantUserRow) {
    if (!tenantId || (row.auth_user_id === user?.id)) return;
    
    showConfirm(`¿Eliminar completamente el acceso de «${row.email}» y todo lo relacionado?`, async () => {
      setDeletingId(row.id);
      
      const { error } = await supabase.rpc("cloudix_owner_delete_staff_user", {
        p_tenant_user_id: row.id,
      });
      
      setDeletingId(null);
      if (error) {
        setSuccess("");
        setError(`No se pudo eliminar el usuario: ${error.message}`);
      } else {
        await loadUsers();
      }
    }, "Eliminar Usuario");
  }

  async function handleCreate() {
    if (!email.trim() || !password.trim() || selectedBranchIds.length === 0) { setError("Completa los campos y asigna al menos una sucursal."); return; }
    if (!tenantId || !tenantUser?.email) return;

    const staffEmail = email.trim();
    if (teamUsers.some(u => u.email.toLowerCase() === staffEmail.toLowerCase())) {
      setError("Este usuario ya está registrado en este restaurante.");
      return;
    }

    setCreating(true); setError(""); setSuccess("");
    
    const managedRole = rol as Parameters<typeof countActiveUsersByRole>[1];
    const currentForRole = countActiveUsersByRole(teamUsers, managedRole);
    const roleLimit = getLimitForRole(tenantLimitConfig, managedRole);
    if (roleLimit !== null && currentForRole >= roleLimit) {
      setError(`Límite de usuarios (${roleLimit}) alcanzado para este rol.`);
      setCreating(false); return;
    }

    const tempClient = createIsolatedAuthClient();

    let newUserId: string | null = null;
    const { data: signData, error: authError } = await tempClient.auth.signUp({ email: staffEmail, password });
    
    if (authError) {
      const connectivity = formatSupabaseConnectivityError(authError);
      if (connectivity) {
        setError(connectivity);
        setCreating(false);
        return;
      }

      const isAlreadyRegistered =
        /already registered|already exists|ya está registrado/i.test(authError.message) ||
        (authError as any).status === 422 ||
        (authError as any).status === 400;

      if (isAlreadyRegistered) {
        const { data: signInData, error: signInError } = await tempClient.auth.signInWithPassword({
          email: staffEmail,
          password,
        });
        if (signInError || !signInData.user?.id) {
          const signInConn = signInError ? formatSupabaseConnectivityError(signInError) : null;
          setError(signInConn ?? `El correo ${staffEmail} ya está registrado en el sistema. Verificá la contraseña ingresada.`);
          setCreating(false);
          return;
        }
        newUserId = signInData.user.id;
      } else {
        setError(formatSupabaseConnectivityError(authError) ?? (authError as any).message);
        setCreating(false);
        return;
      }
    } else {
      newUserId = signData?.user?.id ?? null;
      if (signData?.user && Array.isArray(signData.user.identities) && signData.user.identities.length === 0) {
        const { data: signInData, error: signInError } = await tempClient.auth.signInWithPassword({
          email: staffEmail,
          password,
        });
        if (signInError || !signInData.user?.id) {
          const signInConn = signInError ? formatSupabaseConnectivityError(signInError) : null;
          setError(signInConn ?? `El correo ${staffEmail} ya está registrado en el sistema. Verificá la contraseña ingresada.`);
          setCreating(false);
          return;
        }
        newUserId = signInData.user.id;
      }
    }

    if (!newUserId) {
      setError("No se pudo obtener el identificador de autenticación del usuario.");
      setCreating(false);
      return;
    }

    const { error: insertError } = await supabase.rpc("cloudix_owner_create_staff_membership", {
      p_auth_user_id: newUserId,
      p_email: staffEmail,
      p_nombre: nombre.trim(),
      p_rol: rol,
      p_sucursal_ids: selectedBranchIds,
    });
    
    if (insertError) {
      setError(buildStaffProvisioningRecoveryMessage({
        email: staffEmail,
        authUserId: newUserId,
        cause: insertError.message,
      }));
      setCreating(false);
      return;
    }

    setSuccess(`Usuario creado.`); setEmail(""); setPassword(""); setNombre(""); setSelectedBranchIds([]); await loadUsers();
    setCreating(false);
  }

  return (
    <div className="flex-1 p-4 sm:p-8 bg-background transition-colors duration-300 overflow-y-auto">
      <div className="max-w-[1000px] mx-auto grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-8 items-start">
        <div className="bg-card rounded-[24px] border border-black/10 dark:border-white/10 p-6 sm:p-8 shadow-sm h-fit">
          <h2 className="font-['Space_Grotesk'] text-xl font-bold text-foreground mb-1">Equipo de Trabajo</h2>
          <p className="text-muted-foreground text-[13px] mb-6">Gestión de accesos para ventas, contabilidad y operación.</p>
          
          {listLoading ? <div className="py-10 text-center text-muted-foreground text-sm">Cargando...</div> : (
            <div className="overflow-x-auto rounded-xl border border-black/5 dark:border-white/5 bg-muted/20">
               <table className="w-full text-left border-collapse">
                  <thead className="bg-muted text-muted-foreground text-[10px] font-bold uppercase tracking-widest">
                     <tr><th className="px-4 py-3">Email / Usuario</th><th className="px-4 py-3">Rol</th><th className="px-4 py-3 text-right">Acción</th></tr>
                  </thead>
                  <tbody className="text-[13px] divide-y divide-black/5 dark:divide-white/5">
                     {teamUsers.map(u => (
                        <tr key={u.id} className="hover:bg-muted/30 transition-colors">
                           <td className="px-4 py-4"><div className="text-foreground font-medium">{u.email}</div><div className="text-[11px] text-muted-foreground">{u.nombre || "Sin nombre"}</div></td>
                           <td className="px-4 py-4 uppercase text-[11px] font-bold text-primary">{u.rol}</td>
                           <td className="px-4 py-4 text-right">
                              <button onClick={() => void handleDeleteUser(u)} disabled={deletingId === u.id || u.auth_user_id === user?.id} className="text-destructive/60 hover:text-destructive font-bold text-[11px] uppercase tracking-widest border-none bg-transparent cursor-pointer disabled:opacity-20 transition-colors">Eliminar</button>
                           </td>
                        </tr>
                     ))}
                  </tbody>
               </table>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-8">
          <div className="bg-card rounded-[24px] border border-black/10 dark:border-white/10 p-6 sm:p-8 shadow-sm h-fit flex flex-col gap-6">
           <h2 className="font-['Space_Grotesk'] text-xl font-bold text-foreground">Crear Acceso</h2>
           {success && <div className="bg-green-500/10 border border-green-500/20 rounded-xl px-4 py-3 text-green-600 dark:text-green-400 text-sm">{success}</div>}
           {error && <div className="bg-destructive/10 border border-destructive/20 rounded-xl px-4 py-3 text-destructive text-sm">{error}</div>}
           
           <div className="space-y-4">
              <div className="flex flex-col gap-1.5"><label className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest ml-1">Rol</label>
                <Select value={rol} onValueChange={val => setRol(val as any)}>
                   <SelectTrigger className="rounded-xl">
                     <SelectValue placeholder="Seleccionar rol" />
                   </SelectTrigger>
                   <SelectContent className="rounded-xl">
                     {STAFF_ROLES.map(r => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
                   </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5"><label className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest ml-1">Nombre</label>
                <input type="text" value={nombre} onChange={e => setNombre(e.target.value)} className="input-field" placeholder="Ej. Juan - Caja" />
              </div>
              <div className="flex flex-col gap-1.5"><label className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest ml-1">Email</label>
                <input type="email" value={email} onChange={e => setEmail(e.target.value)} className="input-field" placeholder="email@negocio.com" />
              </div>
               <div className="flex flex-col gap-1.5"><label className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest ml-1">Contraseña</label>
                 <input type="password" value={password} onChange={e => setPassword(e.target.value)} className="input-field" placeholder="Mín. 6 caracteres" />
               </div>
               <fieldset className="flex flex-col gap-2 rounded-xl border border-black/10 bg-muted/20 p-3 dark:border-white/10">
                 <legend className="px-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Sucursales asignadas</legend>
                 {sucursales.length === 0 ? <p className="text-xs text-destructive">Crea una sucursal activa antes de registrar personal.</p> : sucursales.map((branch) => (
                   <label key={branch.id} className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
                     <input type="checkbox" checked={selectedBranchIds.includes(branch.id)} onChange={(event) => setSelectedBranchIds((ids) => event.target.checked ? [...ids, branch.id] : ids.filter((id) => id !== branch.id))} />
                     {branch.nombre}
                   </label>
                 ))}
               </fieldset>
           </div>
           <button onClick={handleCreate} disabled={creating} className="bg-primary text-primary-foreground rounded-xl py-3.5 font-bold uppercase text-[12px] tracking-widest shadow-lg hover:opacity-90 disabled:opacity-50 transition-all border-none cursor-pointer mt-2">{creating ? "Creando..." : "Registrar Miembro"}</button>
          </div>
          <ChangePasswordCard />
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
      <style>{`
        .input-field {
          width: 100%;
          background-color: var(--muted);
          border: 1px solid var(--border);
          border-radius: 10px;
          padding: 10px 14px;
          font-family: 'Inter', sans-serif;
          font-size: 14px;
          color: var(--foreground);
          outline: none;
          transition: all 0.2s;
        }
        .input-field:focus {
          border-color: var(--primary);
          background-color: transparent;
        }
      `}</style>
    </div>
  );
}

function ChangePasswordCard() {
  const { user } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<boolean>(false);

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    if (!user?.email || !currentPassword || !newPassword) {
      setError("Completa ambos campos");
      return;
    }
    setLoading(true);
    setError(null);
    setSuccess(false);

    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: currentPassword,
      });

      if (signInError) {
        const connectivity = formatSupabaseConnectivityError(signInError);
        setError(connectivity ?? "La contraseña actual es incorrecta");
        setLoading(false);
        return;
      }

      const { error: updateError } = await supabase.rpc("cloudix_update_my_password", {
        p_new_password: newPassword,
      });

      if (updateError) {
        setError(updateError.message || "Error al actualizar contraseña");
      } else {
        setSuccess(true);
        setCurrentPassword("");
        setNewPassword("");
      }
    } catch (err: any) {
      setError(formatSupabaseConnectivityError(err) ?? "Error de conexión");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="bg-card rounded-[24px] border border-black/10 dark:border-white/10 p-6 sm:p-8 shadow-sm h-fit flex flex-col gap-6">
      <h2 className="font-['Space_Grotesk'] text-xl font-bold text-foreground">Cambiar Contraseña</h2>
      <p className="text-xs text-muted-foreground leading-relaxed mb-6">
        Escribe tu contraseña actual para verificar tu identidad y luego elige la nueva.
      </p>
      
      <form onSubmit={handleChangePassword} className="flex flex-col gap-4 max-w-md">
        {error && (
          <div className="bg-[rgba(255,115,70,0.1)] border border-[#ff7346] rounded-[6px] sm:rounded-[8px] p-2 sm:p-3 text-[#ff7346] text-xs font-medium text-center animate-shake">
            {error}
          </div>
        )}
        {success && (
          <div className="bg-[rgba(89,238,80,0.08)] border border-[rgba(89,238,80,0.25)] rounded-[6px] sm:rounded-[8px] p-2 sm:p-3 text-[#59ee50] text-xs font-medium text-center">
            Contraseña actualizada correctamente
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest ml-1">Contraseña Actual</label>
          <input
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="input-field"
            placeholder="••••••••••••"
          />
        </div>
        
        <div className="flex flex-col gap-1.5">
          <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest ml-1">Nueva Contraseña</label>
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="input-field"
            placeholder="••••••••••••"
          />
        </div>
        
        <button
          type="submit"
          disabled={loading || !currentPassword || !newPassword}
          className="bg-primary text-primary-foreground rounded-xl py-3 font-bold uppercase text-[11px] tracking-[0.2em] shadow-sm hover:opacity-90 disabled:opacity-50 transition-all border-none cursor-pointer mt-2"
        >
          {loading ? "Actualizando..." : "Actualizar Contraseña"}
        </button>
      </form>
    </div>
  );
}

// ─────────────────────────────────────────────
// PANEL DE MESAS
// ─────────────────────────────────────────────
function MesasPanel() {
  const { tenantId } = useAuth();
  const [cantidad, setCantidad] = useState<number>(20);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ type: "success" | "error"; message: string } | null>(null);

  useEffect(() => {
    if (!tenantId) return;
    setLoading(true);
    setStatus(null);
    loadCantidadMesas(tenantId)
      .then(val => {
        console.info("[MesasPanel] Loaded cantidad_mesas", { tenantId, cantidad: val });
        setCantidad(val);
      })
      .catch((error: any) => {
        console.error("[MesasPanel] Failed to load cantidad_mesas", error);
        setStatus({ type: "error", message: error?.message || "No se pudo cargar la cantidad de mesas." });
      })
      .finally(() => setLoading(false));
  }, [tenantId]);

  async function handleSave() {
    if (!tenantId) return;
    if (cantidad < 1 || cantidad > 100) { setStatus({ type: "error", message: "Escribe un número entre 1 y 100." }); return; }
    setSaving(true);
    setStatus(null);
    const { error } = await saveCantidadMesas(tenantId, cantidad);
    setSaving(false);
    if (error) {
      console.error("[MesasPanel] Failed to save cantidad_mesas", error);
      const message = error.message || "No se pudo guardar la configuración.";
      setStatus({ type: "error", message });
    } else {
      console.info("[MesasPanel] Saved cantidad_mesas", { tenantId, cantidad });
      setStatus({ type: "success", message: "Configuración guardada." });
    }
  }

  if (loading) return <div className="p-10 text-muted-foreground font-['Space_Grotesk'] text-center">Cargando...</div>;

  return (
    <div className="flex-1 p-4 sm:p-10 bg-background transition-colors duration-300 overflow-y-auto">
      <div className="max-w-[520px] mx-auto bg-card rounded-[24px] border border-black/10 dark:border-white/10 p-6 sm:p-10 shadow-sm flex flex-col gap-8">
        <div className="space-y-2">
           <h2 className="font-['Space_Grotesk'] text-2xl font-bold text-foreground">Gestión de Mesas</h2>
           <p className="text-muted-foreground text-sm leading-relaxed">Define la cantidad total de mesas para tu salón. El sistema ajustará la distribución automáticamente.</p>
        </div>
        <div className="flex flex-col gap-6">
           <div className="flex flex-col gap-2">
              <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest ml-1">Cantidad de Mesas</label>
              <input type="number" value={cantidad} onChange={e => setCantidad(parseInt(e.target.value) || 1)} className="input-field text-lg font-bold" />
            </div>
            {status && (
              <div className={`rounded-xl border px-4 py-3 text-sm ${status.type === "success" ? "border-green-500/20 bg-green-500/10 text-green-600 dark:text-green-400" : "border-destructive/20 bg-destructive/10 text-destructive"}`} role="status">
                {status.message}
              </div>
            )}
            <button onClick={handleSave} disabled={saving} className="bg-primary text-primary-foreground rounded-xl py-4 font-bold uppercase text-[12px] tracking-widest shadow-lg hover:opacity-90 disabled:opacity-50 transition-all border-none cursor-pointer">{saving ? "Guardando..." : "Guardar Distribución"}</button>
         </div>
      </div>
      <style>{`
        .input-field {
          width: 100%;
          background-color: var(--muted);
          border: 1px solid var(--border);
          border-radius: 12px;
          padding: 12px 16px;
          font-family: 'Inter', sans-serif;
          font-size: 14px;
          color: var(--foreground);
          outline: none;
          transition: all 0.2s;
        }
        .input-field:focus {
          border-color: var(--primary);
          background-color: transparent;
        }
      `}</style>
    </div>
  );
}

// ─────────────────────────────────────────────
// MAIN PANEL (tabs after unlock)
// ─────────────────────────────────────────────
type Tab = "usuarios" | "mesas";

function SoportePanel() {
  const [activeTab, setActiveTab] = useState<Tab>("usuarios");

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-background transition-colors duration-300">
      <div className="flex flex-wrap items-center justify-between px-4 sm:px-[32px] pt-[20px] pb-0 border-b border-black/10 dark:border-white/10 shrink-0">
        <div className="flex items-end gap-6">
          <h1 className="font-['Space_Grotesk'] font-bold text-foreground text-2xl pb-4">Panel Soporte</h1>
          <div className="flex gap-1">
            {(["usuarios", "mesas"] as Tab[]).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`px-5 py-4 font-['Space_Grotesk'] font-bold text-[13px] tracking-widest uppercase border-b-2 transition-all bg-transparent cursor-pointer ${activeTab === tab ? "text-primary border-primary" : "text-muted-foreground border-transparent hover:text-foreground"}`}
              >
                {tab === "usuarios" ? "Usuarios" : "Mesas"}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="flex-1 overflow-hidden flex flex-col min-h-0">
        {activeTab === "mesas" ? <MesasPanel /> : <UsuariosPanel />}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// EXPORT
// ─────────────────────────────────────────────
export function Soporte() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { loading, isAuthenticated, rol } = useAuth();

  const tabParam = searchParams.get("tab");
  if (tabParam === "carta" || tabParam === "categorias") {
    return <Navigate to="/carta" replace />;
  }
  if (
    tabParam === "digitalMenu" ||
    tabParam === "menu-publico" ||
    tabParam === "menu_publico" ||
    tabParam === "public-menu"
  ) {
    return <Navigate to="/menu-links" replace />;
  }

  if (loading) return <div className="flex-1 flex items-center justify-center font-['Space_Grotesk'] text-muted-foreground">Cargando...</div>;
  if (!isAuthenticated) return <Navigate to="/" replace />;

  if (rol !== "admin") {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-6 p-8 bg-background">
        <h2 className="font-['Space_Grotesk'] font-bold text-foreground text-2xl text-center max-w-md">Acceso Restringido</h2>
        <p className="text-muted-foreground text-sm text-center max-w-md leading-relaxed">El módulo de Soporte está reservado para la administración del negocio. Si eres el dueño, asegúrate de estar usando tu cuenta principal.</p>
        <button onClick={() => navigate("/dashboard")} className="bg-primary text-primary-foreground rounded-xl px-8 py-3 font-bold uppercase text-[12px] tracking-widest shadow-lg hover:opacity-90 transition-all border-none cursor-pointer">Volver al Panel</button>
      </div>
    );
  }

  return <SoportePanel />;
}
