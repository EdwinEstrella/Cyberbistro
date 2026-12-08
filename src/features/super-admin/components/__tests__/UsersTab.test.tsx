import { describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SalesAccessToggle, UsersTab } from "../UsersTab";
import type { TenantUserRow } from "../../lib/types";

function makeUser(overrides: Partial<TenantUserRow>): TenantUserRow {
  return {
    id: "user-1",
    tenant_id: "tenant-1",
    email: "user@test.local",
    rol: "cajera",
    nombre: null,
    activo: true,
    auth_user_id: "auth-1",
    ...overrides,
  };
}

const LABEL = "También puede vender";

describe("UsersTab sales access toggle", () => {
  it("shows the toggle only on contabilidad rows", () => {
    const html = renderToStaticMarkup(
      <UsersTab
        users={[
          makeUser({ id: "c1", rol: "cajera", email: "cajera@test.local" }),
          makeUser({ id: "m1", rol: "mesero", email: "mesero@test.local" }),
          makeUser({ id: "a1", rol: "admin", email: "admin@test.local" }),
        ]}
        onDeleteUser={vi.fn()}
        onSetSalesAccess={vi.fn()}
        rowActionId={null}
      />,
    );
    expect(html).not.toContain(LABEL);

    const withContador = renderToStaticMarkup(
      <UsersTab
        users={[makeUser({ id: "k1", rol: "contabilidad", email: "contador@test.local" })]}
        onDeleteUser={vi.fn()}
        onSetSalesAccess={vi.fn()}
        rowActionId={null}
      />,
    );
    // Desktop table + mobile cards each render one toggle.
    expect(withContador.split(LABEL)).toHaveLength(3);
  });

  it("reflects the current grant and disables while the row is busy", () => {
    const granted = renderToStaticMarkup(
      <SalesAccessToggle
        user={makeUser({ rol: "contabilidad", sales_access_granted: true })}
        disabled={false}
        onSetSalesAccess={vi.fn()}
      />,
    );
    expect(granted).toContain("checked");

    const busy = renderToStaticMarkup(
      <SalesAccessToggle
        user={makeUser({ rol: "contabilidad", sales_access_granted: false })}
        disabled={true}
        onSetSalesAccess={vi.fn()}
      />,
    );
    expect(busy).not.toContain("checked");
    expect(busy).toContain("disabled");
  });

  it("calls the handler with the user and the new value", () => {
    const onSetSalesAccess = vi.fn();
    const user = makeUser({ rol: "contabilidad", sales_access_granted: false });
    const label = SalesAccessToggle({ user, disabled: false, onSetSalesAccess }) as ReactElement<{
      children: ReactElement<{ onChange: (event: { target: { checked: boolean } }) => void }>[];
    }>;
    const input = label.props.children[0];
    input.props.onChange({ target: { checked: true } });
    expect(onSetSalesAccess).toHaveBeenCalledWith(user, true);
  });
});
