import { describe, expect, it, vi, beforeEach } from "vitest";
import { registrarCompra } from "./purchaseService";
import { enqueueLocalWrite, readLocalMirror } from "../../../shared/lib/localFirst";

// Mock localFirst functions
vi.mock("../../../shared/lib/localFirst", () => ({
  readLocalMirror: vi.fn(),
  shouldReadLocalFirst: vi.fn().mockResolvedValue(true),
  enqueueLocalWrite: vi.fn().mockResolvedValue(undefined),
  getDeviceId: vi.fn().mockResolvedValue("device-123"),
}));

describe("purchaseService", () => {
  const mockTenantId = "tenant-abc";
  const mockProducts = [
    {
      id: "prod-simple",
      nombre: "Vaso Plástico",
      unidad_base: "unidad",
      contenido_por_unidad_compra: null,
      mostrar_en_fracciones: false,
      stock_actual: 10,
      costo_promedio: 5.00,
    },
    {
      id: "prod-liquid",
      nombre: "Ron Premium",
      unidad_base: "ml",
      contenido_por_unidad_compra: 1000,
      mostrar_en_fracciones: true,
      stock_actual: 2000,
      costo_promedio: 0.02,
    },
    {
      id: "prod-empty",
      nombre: "Papa Frita",
      unidad_base: "g",
      contenido_por_unidad_compra: null,
      mostrar_en_fracciones: false,
      stock_actual: 0,
      costo_promedio: 0.00,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(readLocalMirror).mockImplementation(async (_tenantId, tableName) => {
      if (tableName === "productos_inventario") {
        return mockProducts as any;
      }
      if (tableName === "cierres_operativos") {
        return [
          {
            id: "cycle-active-123",
            closed_at: null,
            sucursal_id: "suc-1",
            opened_at: "2026-06-08T10:00:00Z",
          }
        ] as any;
      }
      if (tableName === "gasto_categorias") {
        return [
          {
            id: "cat-compras-uuid",
            nombre: "Compras",
            activa: true,
          }
        ] as any;
      }
      if (tableName === "proveedores") {
        return [
          {
            id: "prov-1",
            nombre: "Distribuidora Brugal",
            rnc: "101123456",
          }
        ] as any;
      }
      return [] as any;
    });
  });

  it("calculates weighted average cost correctly for simple items", async () => {
    const result = await registrarCompra({
      tenantId: mockTenantId,
      sucursalId: "suc-1",
      usuarioId: "user-1",
      proveedorId: "prov-1",
      numeroFactura: "FAC-001",
      tipoPago: "contado",
      metodoPago: "efectivo",
      items: [
        {
          producto_id: "prod-simple",
          cantidad: 5,
          costo_unitario: 8.00,
        },
      ],
    });

    expect(result.compraId).toBeDefined();
    
    // Check update catalog write
    const updateCall = vi.mocked(enqueueLocalWrite).mock.calls.find(
      call => call[0].tableName === "productos_inventario"
    );
    expect(updateCall).toBeDefined();
    const payload = updateCall?.[0]?.payload as any;
    expect(payload).toBeDefined();
    expect(payload.stock_actual).toBe(15);
    // ((10 * 5) + (5 * 8)) / 15 = 6.00
    expect(payload.costo_promedio).toBe(6.00);
  });

  it("dates the fiscal record on the Dominican day of an evening purchase", async () => {
    await registrarCompra({
      tenantId: mockTenantId, sucursalId: "suc-1", usuarioId: "user-1", proveedorId: "prov-1",
      numeroFactura: "B0100000001", tipoPago: "contado", metodoPago: "efectivo",
      items: [{ producto_id: "prod-simple", cantidad: 1, costo_unitario: 8 }],
      fechaCompra: "2026-07-01T01:30:00.000Z",
    });
    const fiscal = vi.mocked(enqueueLocalWrite).mock.calls.find((call) => call[0].tableName === "compra_fiscal");
    expect(fiscal?.[0].payload).toMatchObject({ fecha_comprobante: "2026-06-30", fecha_pago: "2026-06-30" });
  });

  it("calculates cost and liquid volumes correctly for bottles", async () => {
    await registrarCompra({
      tenantId: mockTenantId,
      sucursalId: "suc-1",
      usuarioId: "user-1",
      proveedorId: "prov-1",
      numeroFactura: "FAC-002",
      tipoPago: "contado",
      metodoPago: "efectivo",
      items: [
        {
          producto_id: "prod-liquid",
          cantidad: 3, // 3 bottles of 1000ml = 3000ml
          costo_unitario: 30.00, // 30 per bottle = 0.03 per ml
        },
      ],
    });

    // Check catalog update
    const updateCall = vi.mocked(enqueueLocalWrite).mock.calls.find(
      call => call[0].tableName === "productos_inventario"
    );
    const payload = updateCall?.[0]?.payload as any;
    expect(payload).toBeDefined();
    expect(payload.stock_actual).toBe(5000); // 2000 + 3000
    // ((2000 * 0.02) + (3000 * 0.03)) / 5000 = 0.0260
    expect(payload.costo_promedio).toBe(0.0260);

    // Check movements list
    const movCall = vi.mocked(enqueueLocalWrite).mock.calls.find(
      call => call[0].tableName === "inventario_movimientos"
    );
    expect(movCall).toBeDefined();
    const movPayload = movCall?.[0]?.payload as any;
    expect(movPayload).toBeDefined();
    expect(movPayload.cantidad).toBe(3000); // quantity in base unit
    expect(movPayload.costo_unitario).toBe(0.03); // cost per base unit
  });

  it("resets cost to purchase unit cost if previous stock is <= 0", async () => {
    await registrarCompra({
      tenantId: mockTenantId,
      sucursalId: "suc-1",
      usuarioId: "user-1",
      proveedorId: "prov-1",
      numeroFactura: "FAC-003",
      tipoPago: "contado",
      metodoPago: "efectivo",
      items: [
        {
          producto_id: "prod-empty",
          cantidad: 10,
          costo_unitario: 15.00,
        },
      ],
    });

    const updateCall = vi.mocked(enqueueLocalWrite).mock.calls.find(
      call => call[0].tableName === "productos_inventario"
    );
    const payload = updateCall?.[0]?.payload as any;
    expect(payload).toBeDefined();
    expect(payload.stock_actual).toBe(10);
    expect(payload.costo_promedio).toBe(15.00); // equals purchase cost
  });

  it("throws error if any purchase has no active cycle", async () => {
    // Mock readLocalMirror to return no cycles
    vi.mocked(readLocalMirror).mockImplementation(async (_tenantId, tableName) => {
      if (tableName === "productos_inventario") return mockProducts as any;
      if (tableName === "cierres_operativos") return [] as any;
      return [] as any;
    });

    await expect(
      registrarCompra({
        tenantId: mockTenantId,
        sucursalId: "suc-1",
        usuarioId: "user-1",
        proveedorId: "prov-1",
        numeroFactura: "FAC-ERR",
        tipoPago: "contado",
        metodoPago: "efectivo",
        items: [
          {
            producto_id: "prod-simple",
            cantidad: 5,
            costo_unitario: 8.00,
          },
        ],
      })
    ).rejects.toThrow("No hay un ciclo operativo abierto para registrar una compra.");
  });

  it("records a transfer purchase in the active cycle", async () => {
    vi.mocked(readLocalMirror).mockImplementation(async (_tenantId, tableName) => {
      if (tableName === "productos_inventario") return mockProducts as any;
      if (tableName === "cierres_operativos") return [{ id: "cycle-active-123", closed_at: null, sucursal_id: "suc-1", opened_at: "2026-06-08T10:00:00Z" }] as any;
      if (tableName === "gasto_categorias") return [{ id: "cat-compras-uuid", nombre: "Compras", activa: true }] as any;
      if (tableName === "proveedores") return [{ id: "prov-1", nombre: "Distribuidora Brugal", rnc: "101123456" }] as any;
      return [] as any;
    });

    await registrarCompra({
      tenantId: mockTenantId,
      sucursalId: "suc-1",
      usuarioId: "user-1",
      proveedorId: "prov-1",
      numeroFactura: "FAC-TRANSFER",
      tipoPago: "contado",
      metodoPago: "transferencia",
      items: [{ producto_id: "prod-simple", cantidad: 5, costo_unitario: 8 }],
    });

    const gastoCall = vi.mocked(enqueueLocalWrite).mock.calls.find(
      call => call[0].tableName === "gastos" && call[0].op === "insert"
    );
    expect((gastoCall?.[0] as any)?.payload).toMatchObject({
      monto: 40,
      metodo_pago: "transferencia",
      sucursal_id: "suc-1",
      cycle_id: "cycle-active-123",
    });
  });

  it("requires an active cycle for credito purchases", async () => {
    // Mock readLocalMirror to return no cycles
    vi.mocked(readLocalMirror).mockImplementation(async (_tenantId, tableName) => {
      if (tableName === "productos_inventario") return mockProducts as any;
      if (tableName === "cierres_operativos") return [] as any;
      return [] as any;
    });

    await expect(registrarCompra({
      tenantId: mockTenantId, sucursalId: "suc-1", usuarioId: "user-1", proveedorId: "prov-1", numeroFactura: "FAC-CRED", tipoPago: "credito",
      items: [{ producto_id: "prod-simple", cantidad: 5, costo_unitario: 8 }],
    })).rejects.toThrow("No hay un ciclo operativo abierto para registrar una compra.");
  });

  it("creates Compras category if it does not exist when registering contado purchase", async () => {
    vi.mocked(readLocalMirror).mockImplementation(async (_tenantId, tableName) => {
      if (tableName === "productos_inventario") return mockProducts as any;
      if (tableName === "cierres_operativos") {
        return [
          {
            id: "cycle-active-123",
            closed_at: null,
            sucursal_id: "suc-1",
            opened_at: "2026-06-08T10:00:00Z",
          }
        ] as any;
      }
      if (tableName === "gasto_categorias") return [] as any; // No categories
      if (tableName === "proveedores") return [{ id: "prov-1", nombre: "Distribuidora Brugal", rnc: "101123456" }] as any;
      return [] as any;
    });

    await registrarCompra({
      tenantId: mockTenantId,
      sucursalId: "suc-1",
      usuarioId: "user-1",
      proveedorId: "prov-1",
      numeroFactura: "FAC-CAT",
      tipoPago: "contado",
      metodoPago: "efectivo",
      items: [
        {
          producto_id: "prod-simple",
          cantidad: 5,
          costo_unitario: 8.00,
        },
      ],
    });

    // Check that category insert is enqueued
    const catCall = vi.mocked(enqueueLocalWrite).mock.calls.find(
      call => call[0].tableName === "gasto_categorias" && call[0].op === "insert"
    );
    expect(catCall).toBeDefined();
    expect((catCall?.[0] as any)?.payload?.nombre).toBe("Compras");

    // Check that gasto is enqueued
    const gastoCall = vi.mocked(enqueueLocalWrite).mock.calls.find(
      call => call[0].tableName === "gastos" && call[0].op === "insert"
    );
    expect(gastoCall).toBeDefined();
    const gastoPayload = gastoCall?.[0].payload as any;
    expect(gastoPayload.monto).toBe(40.00); // 5 * 8.00 = 40.00
    expect(gastoPayload.cycle_id).toBe("cycle-active-123");
  });

  it("throws error if contado or parcial purchase has no payment method", async () => {
    await expect(
      registrarCompra({
        tenantId: mockTenantId,
        sucursalId: "suc-1",
        usuarioId: "user-1",
        proveedorId: "prov-1",
        numeroFactura: "FAC-NOMETHOD",
        tipoPago: "contado",
        items: [
          {
            producto_id: "prod-simple",
            cantidad: 5,
            costo_unitario: 8.00,
          },
        ],
      })
    ).rejects.toThrow("Selecciona un método de pago.");

    await expect(
      registrarCompra({
        tenantId: mockTenantId,
        sucursalId: "suc-1",
        usuarioId: "user-1",
        proveedorId: "prov-1",
        numeroFactura: "FAC-NOMETHOD2",
        tipoPago: "parcial",
        montoPagado: 10,
        items: [
          {
            producto_id: "prod-simple",
            cantidad: 5,
            costo_unitario: 8.00,
          },
        ],
      })
    ).rejects.toThrow("Selecciona un método de pago.");
  });

  it("throws error if parcial purchase has invalid or excessive montoPagado", async () => {
    // Total is 40.00 (5 * 8.00)
    await expect(
      registrarCompra({
        tenantId: mockTenantId,
        sucursalId: "suc-1",
        usuarioId: "user-1",
        proveedorId: "prov-1",
        numeroFactura: "FAC-INVALID-M1",
        tipoPago: "parcial",
        metodoPago: "tarjeta",
        montoPagado: -5,
        items: [{ producto_id: "prod-simple", cantidad: 5, costo_unitario: 8.00 }],
      })
    ).rejects.toThrow("El monto pagado inicial debe ser mayor a cero.");

    await expect(
      registrarCompra({
        tenantId: mockTenantId,
        sucursalId: "suc-1",
        usuarioId: "user-1",
        proveedorId: "prov-1",
        numeroFactura: "FAC-INVALID-M2",
        tipoPago: "parcial",
        metodoPago: "tarjeta",
        montoPagado: 40,
        items: [{ producto_id: "prod-simple", cantidad: 5, costo_unitario: 8.00 }],
      })
    ).rejects.toThrow("El monto pagado no puede ser mayor o igual al total a pagar de la compra.");

    await expect(
      registrarCompra({
        tenantId: mockTenantId,
        sucursalId: "suc-1",
        usuarioId: "user-1",
        proveedorId: "prov-1",
        numeroFactura: "FAC-INVALID-M3",
        tipoPago: "parcial",
        metodoPago: "tarjeta",
        montoPagado: 45,
        items: [{ producto_id: "prod-simple", cantidad: 5, costo_unitario: 8.00 }],
      })
    ).rejects.toThrow("El monto pagado no puede ser mayor o igual al total a pagar de la compra.");
  });

  it("correctly registers partial purchase with gasto and cuentas_pagar", async () => {
    // Total is 40.00 (5 * 8.00), paying 15.00, remaining 25.00
    const result = await registrarCompra({
      tenantId: mockTenantId,
      sucursalId: "suc-1",
      usuarioId: "user-1",
      proveedorId: "prov-1",
      numeroFactura: "FAC-PARTIAL-OK",
      tipoPago: "parcial",
      metodoPago: "transferencia",
      montoPagado: 15.00,
      items: [
        {
          producto_id: "prod-simple",
          cantidad: 5,
          costo_unitario: 8.00,
        },
      ],
    });

    expect(result.compraId).toBeDefined();

    // Check purchase table payload has correct total, tipo_pago, metodo_pago, and monto_pagado
    const purchaseCall = vi.mocked(enqueueLocalWrite).mock.calls.find(
      call => call[0].tableName === "compras" && call[0].op === "insert"
    );
    expect(purchaseCall).toBeDefined();
    const purchasePayload = purchaseCall?.[0].payload as any;
    expect(purchasePayload.total).toBe(40.00);
    expect(purchasePayload.tipo_pago).toBe("parcial");
    expect(purchasePayload.metodo_pago).toBe("transferencia");
    expect(purchasePayload.monto_pagado).toBe(15.00);

    // Verify gasto is enqueued for 15.00
    const gastoCall = vi.mocked(enqueueLocalWrite).mock.calls.find(
      call => call[0].tableName === "gastos" && call[0].op === "insert"
    );
    expect(gastoCall).toBeDefined();
    const gastoPayload = gastoCall?.[0].payload as any;
    expect(gastoPayload.monto).toBe(15.00);
    expect(gastoPayload.metodo_pago).toBe("transferencia");

    // Verify cuentas_pagar is enqueued for remaining 25.00
    const cxpCall = vi.mocked(enqueueLocalWrite).mock.calls.find(
      call => call[0].tableName === "cuentas_pagar" && call[0].op === "insert"
    );
    expect(cxpCall).toBeDefined();
    const cxpPayload = cxpCall?.[0].payload as any;
    expect(cxpPayload.monto_total).toBe(25.00);
    expect(cxpPayload.monto_pagado).toBe(0.00);
    expect(cxpPayload.estado).toBe("pendiente");
  });
});
