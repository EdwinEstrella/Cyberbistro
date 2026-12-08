import { defaultRouteForRol, isAppRouteAllowed } from "../../shared/lib/roleNav";

type DecisionInput = {
  loading: boolean;
  isAuthenticated: boolean;
  userExists: boolean;
  tenantId: string | null;
  rol: string | null;
  salesAccessGranted?: boolean;
  pathname: string;
  tenantAccessDeniedReason?: 'blocked' | 'unlinked' | null;
  tenantAccessValidated?: boolean;
};

export type RoleGuardDecision =
  | { type: "loading" }
  | { type: "redirect_login" }
  | { type: "tenant_access_denied"; reason: 'blocked' | 'unlinked' }
  | { type: "redirect_role"; to: string }
  | { type: "allow" };

export function getRoleGuardDecision(input: DecisionInput): RoleGuardDecision {
  if (input.loading) return { type: "loading" };
  if (!input.isAuthenticated) return { type: "redirect_login" };
  if (input.tenantAccessDeniedReason) {
    return { type: "tenant_access_denied", reason: input.tenantAccessDeniedReason };
  }
  if (input.tenantAccessValidated === false) return { type: "loading" };
  if (input.userExists && !input.tenantId) {
    return { type: "tenant_access_denied", reason: input.tenantAccessDeniedReason ?? 'unlinked' };
  }
  if (!isAppRouteAllowed(input.rol, input.pathname, input.salesAccessGranted === true)) {
    return { type: "redirect_role", to: defaultRouteForRol(input.rol) };
  }
  return { type: "allow" };
}
