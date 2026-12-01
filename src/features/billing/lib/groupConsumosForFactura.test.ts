import { describe, expect, it } from "vitest";
import type { OptionSnapshot } from "../../menu/lib/modifiers";
import { groupConsumosForFactura, type FacturaConsumoInput } from "./groupConsumosForFactura";

const polloHorneado: OptionSnapshot = {
  group_id: "g1",
  group_name: "Carne",
  option_id: "o-pollo",
  option_name: "Pollo horneado",
  extra_price: 75,
  quantity: 1,
};

const resGuisada: OptionSnapshot = {
  group_id: "g1",
  group_name: "Carne",
  option_id: "o-res",
  option_name: "Res guisada",
  extra_price: 0,
  quantity: 1,
};

const aguacate: OptionSnapshot = {
  group_id: "g2",
  group_name: "Adicionales",
  option_id: "o-aguacate",
  option_name: "Aguacate",
  extra_price: 40,
  quantity: 2,
};

describe("groupConsumosForFactura", () => {
  it("keeps the same dish with two different option sets on separate lines", () => {
    const consumos: FacturaConsumoInput[] = [
      {
        plato_id: 10,
        nombre: "Arroz blanco",
        categoria: "Almuerzos",
        cantidad: 1,
        precio_unitario: 225,
        subtotal: 225,
        opciones: [polloHorneado],
      },
      {
        plato_id: 10,
        nombre: "Arroz blanco",
        categoria: "Almuerzos",
        cantidad: 1,
        precio_unitario: 150,
        subtotal: 150,
        opciones: [resGuisada],
      },
    ];

    const result = groupConsumosForFactura(consumos);
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({
      plato_id: 10,
      nombre: "Arroz blanco",
      categoria: "Almuerzos",
      cantidad: 1,
      precio_unitario: 225,
      subtotal: 225,
      opciones: [polloHorneado],
      descripcion: "Pollo horneado",
    });
    expect(result[1]).toEqual({
      plato_id: 10,
      nombre: "Arroz blanco",
      categoria: "Almuerzos",
      cantidad: 1,
      precio_unitario: 150,
      subtotal: 150,
      opciones: [resGuisada],
      descripcion: "Res guisada",
    });
  });

  it("never merges same dish with different options even when precio_unitario matches", () => {
    const optA: OptionSnapshot = {
      group_id: "g1",
      group_name: "Carne",
      option_id: "o-a",
      option_name: "Pollo",
      extra_price: 0,
      quantity: 1,
    };
    const optB: OptionSnapshot = {
      group_id: "g1",
      group_name: "Carne",
      option_id: "o-b",
      option_name: "Cerdo",
      extra_price: 0,
      quantity: 1,
    };

    const result = groupConsumosForFactura([
      { plato_id: 10, nombre: "Arroz", cantidad: 1, precio_unitario: 150, subtotal: 150, opciones: [optA] },
      { plato_id: 10, nombre: "Arroz", cantidad: 1, precio_unitario: 150, subtotal: 150, opciones: [optB] },
    ]);

    expect(result).toHaveLength(2);
    expect(result[0].descripcion).toBe("Pollo");
    expect(result[1].descripcion).toBe("Cerdo");
  });

  it("merges consumos with identical plato_id, option fingerprint, and precio_unitario", () => {
    const result = groupConsumosForFactura([
      {
        plato_id: 10,
        nombre: "Arroz blanco",
        cantidad: 1,
        precio_unitario: 305,
        subtotal: 305,
        opciones: [polloHorneado, aguacate],
      },
      {
        plato_id: 10,
        nombre: "Arroz blanco",
        cantidad: 2,
        precio_unitario: 305,
        subtotal: 610,
        // Reversed order + serialized JSON string from SQLite
        opciones: JSON.stringify([aguacate, polloHorneado]),
      },
    ]);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      plato_id: 10,
      nombre: "Arroz blanco",
      cantidad: 3,
      precio_unitario: 305,
      subtotal: 915,
      descripcion: "Pollo horneado, 2x Aguacate",
    });
    expect(result[0].opciones).toHaveLength(2);
  });

  it("handles legacy consumos without opciones identically to before and resolves category from map", () => {
    const categoriaPorPlato = new Map<number, string>([[5, "Bebidas"]]);
    const result = groupConsumosForFactura(
      [
        { plato_id: 5, nombre: "Jugo natural", cantidad: 1, precio_unitario: 80, subtotal: 80 },
        { plato_id: 5, nombre: "Jugo natural", cantidad: 2, precio_unitario: 80, subtotal: 160, opciones: null },
      ],
      categoriaPorPlato,
    );

    expect(result).toEqual([
      {
        plato_id: 5,
        nombre: "Jugo natural",
        categoria: "Bebidas",
        cantidad: 3,
        precio_unitario: 80,
        subtotal: 240,
      },
    ]);
  });

  it("keeps different unit prices for the same dish separate even without options", () => {
    const result = groupConsumosForFactura([
      { plato_id: 5, nombre: "Jugo natural", cantidad: 1, precio_unitario: 80, subtotal: 80 },
      { plato_id: 5, nombre: "Jugo natural", cantidad: 1, precio_unitario: 95, subtotal: 95 },
    ]);

    expect(result).toHaveLength(2);
    expect(result.map((r) => r.precio_unitario)).toEqual([80, 95]);
  });

  it("keeps null-plato consumos with different names separate at the same price and merges same-name ones", () => {
    const result = groupConsumosForFactura([
      { plato_id: null, nombre: "Agua", cantidad: 1, precio_unitario: 50, subtotal: 50 },
      { plato_id: null, nombre: "Refresco", cantidad: 1, precio_unitario: 50, subtotal: 50 },
      { plato_id: null, nombre: " agua ", cantidad: 2, precio_unitario: 50, subtotal: 100 },
    ]);

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      plato_id: null,
      nombre: "Agua",
      cantidad: 3,
      precio_unitario: 50,
      subtotal: 150,
    });
    expect(result[1]).toMatchObject({
      plato_id: null,
      nombre: "Refresco",
      cantidad: 1,
      precio_unitario: 50,
      subtotal: 50,
    });
  });
});
