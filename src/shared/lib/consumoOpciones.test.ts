import { describe, expect, it } from "vitest";
import { parseConsumoOpciones, serializeConsumoOpciones } from "./consumoOpciones";

describe("consumoOpciones", () => {
  it("returns null for null, undefined, and empty/whitespace input", () => {
    expect(parseConsumoOpciones(null)).toBeNull();
    expect(parseConsumoOpciones(undefined)).toBeNull();
    expect(parseConsumoOpciones("")).toBeNull();
    expect(parseConsumoOpciones("   \t\n  ")).toBeNull();

    expect(serializeConsumoOpciones(null)).toBeNull();
    expect(serializeConsumoOpciones(undefined)).toBeNull();
    expect(serializeConsumoOpciones("")).toBeNull();
    expect(serializeConsumoOpciones("   ")).toBeNull();
  });

  it("returns the array as-is when given an array", () => {
    const opciones = [
      { group_id: "g1", group_name: "Salsa", option_id: "o1", option_name: "BBQ", extra_price: 25, quantity: 1 },
    ];
    expect(parseConsumoOpciones(opciones)).toEqual(opciones);
  });

  it("parses a JSON string holding an array", () => {
    const raw = '[{"group_id":"g1","option_id":"o1","option_name":"Queso","extra_price":50,"quantity":2}]';
    expect(parseConsumoOpciones(raw)).toEqual([
      { group_id: "g1", option_id: "o1", option_name: "Queso", extra_price: 50, quantity: 2 },
    ]);
  });

  it("returns null for a JSON string holding a non-array", () => {
    expect(parseConsumoOpciones('{"group_id":"g1"}')).toBeNull();
    expect(parseConsumoOpciones("123")).toBeNull();
    expect(parseConsumoOpciones('"hello"')).toBeNull();
    expect(parseConsumoOpciones("true")).toBeNull();
    expect(parseConsumoOpciones("null")).toBeNull();

    expect(serializeConsumoOpciones('{"group_id":"g1"}')).toBeNull();
  });

  it("returns null for malformed JSON", () => {
    expect(parseConsumoOpciones("[{broken")).toBeNull();
    expect(serializeConsumoOpciones("[{broken")).toBeNull();
  });

  it("round-trips through serializeConsumoOpciones and parseConsumoOpciones", () => {
    const opciones = [
      { group_id: "g1", group_name: "Tamaño", option_id: "o1", option_name: "Grande", extra_price: 100, quantity: 1 },
      { group_id: "g2", group_name: "Extras", option_id: "o2", option_name: "Tocineta", extra_price: 75, quantity: 2 },
    ];
    const serialized = serializeConsumoOpciones(opciones);
    expect(typeof serialized).toBe("string");
    expect(parseConsumoOpciones(serialized)).toEqual(opciones);
    expect(serializeConsumoOpciones(serialized)).toBe(serialized);
  });
});
