import { describe, expect, it } from "vitest";

import {
  MAX_WEB_SAVED_LOGINS,
  WEB_SAVED_LOGINS_KEY,
  forgetWebLogin,
  readWebSavedLogins,
  rememberWebLogin,
  type StorageLike,
} from "./webSavedLogins";

function createMemoryStorage(initial: Record<string, string> = {}): {
  storage: StorageLike;
  store: Map<string, string>;
} {
  const store = new Map<string, string>(Object.entries(initial));
  const storage: StorageLike = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
  };
  return { storage, store };
}

describe("webSavedLogins", () => {
  it("returns an empty list for missing, non-array, or invalid JSON data", () => {
    expect(readWebSavedLogins(createMemoryStorage().storage)).toEqual([]);
    expect(
      readWebSavedLogins(createMemoryStorage({ [WEB_SAVED_LOGINS_KEY]: "not-json" }).storage)
    ).toEqual([]);
    expect(
      readWebSavedLogins(
        createMemoryStorage({ [WEB_SAVED_LOGINS_KEY]: JSON.stringify({ email: "a@b.com" }) }).storage
      )
    ).toEqual([]);
    expect(
      readWebSavedLogins(createMemoryStorage({ [WEB_SAVED_LOGINS_KEY]: "123" }).storage)
    ).toEqual([]);
  });

  it("normalizes, dedupes, and drops empty or non-string entries when reading", () => {
    const { storage } = createMemoryStorage({
      [WEB_SAVED_LOGINS_KEY]: JSON.stringify([
        "  Owner@Example.COM ",
        "",
        "   ",
        null,
        42,
        { email: "nested@example.com" },
        "owner@example.com",
        "Accountant@Bistro.com",
      ]),
    });

    expect(readWebSavedLogins(storage)).toEqual([
      "owner@example.com",
      "accountant@bistro.com",
    ]);
  });

  it("orders most recent first and moves re-remembered emails to the front", () => {
    const { storage } = createMemoryStorage();

    expect(rememberWebLogin(storage, "first@example.com")).toEqual(["first@example.com"]);
    expect(rememberWebLogin(storage, "second@example.com")).toEqual([
      "second@example.com",
      "first@example.com",
    ]);
    expect(rememberWebLogin(storage, "  FIRST@Example.com ")).toEqual([
      "first@example.com",
      "second@example.com",
    ]);
  });

  it("ignores empty emails without modifying stored entries", () => {
    const { storage, store } = createMemoryStorage();
    rememberWebLogin(storage, "one@example.com");

    expect(rememberWebLogin(storage, "   ")).toEqual(["one@example.com"]);
    expect(JSON.parse(store.get(WEB_SAVED_LOGINS_KEY) ?? "[]")).toEqual(["one@example.com"]);
  });

  it("caps saved logins at MAX_WEB_SAVED_LOGINS (10)", () => {
    const { storage } = createMemoryStorage();

    for (let i = 1; i <= MAX_WEB_SAVED_LOGINS + 2; i++) {
      rememberWebLogin(storage, `user${i}@example.com`);
    }

    const list = readWebSavedLogins(storage);
    expect(list).toHaveLength(MAX_WEB_SAVED_LOGINS);
    expect(list[0]).toBe(`user${MAX_WEB_SAVED_LOGINS + 2}@example.com`);
    expect(list).not.toContain("user1@example.com");
    expect(list).not.toContain("user2@example.com");
  });

  it("forgets a saved email case-insensitively and preserves remaining order", () => {
    const { storage } = createMemoryStorage();
    rememberWebLogin(storage, "a@example.com");
    rememberWebLogin(storage, "b@example.com");
    rememberWebLogin(storage, "c@example.com");

    expect(forgetWebLogin(storage, "  B@Example.COM ")).toEqual([
      "c@example.com",
      "a@example.com",
    ]);
    expect(readWebSavedLogins(storage)).toEqual(["c@example.com", "a@example.com"]);
  });

  it("handles storage that throws on getItem and setItem", () => {
    const throwingGet: StorageLike = {
      getItem: () => {
        throw new Error("storage blocked");
      },
      setItem: () => {
        throw new Error("storage blocked");
      },
    };

    expect(readWebSavedLogins(throwingGet)).toEqual([]);
    expect(rememberWebLogin(throwingGet, "user@example.com")).toEqual(["user@example.com"]);
    expect(forgetWebLogin(throwingGet, "user@example.com")).toEqual([]);

    const throwingSet: StorageLike = {
      getItem: () => JSON.stringify(["old@example.com", "keep@example.com"]),
      setItem: () => {
        throw new Error("quota exceeded");
      },
    };

    expect(rememberWebLogin(throwingSet, "new@example.com")).toEqual([
      "new@example.com",
      "old@example.com",
      "keep@example.com",
    ]);
    expect(forgetWebLogin(throwingSet, "old@example.com")).toEqual(["keep@example.com"]);
  });

  it("never stores anything other than normalized email strings (no passwords)", () => {
    const { storage, store } = createMemoryStorage();

    rememberWebLogin(storage, "  Chef@Bistro.com ");
    rememberWebLogin(storage, "Accountant@Bistro.com");

    const raw = store.get(WEB_SAVED_LOGINS_KEY);
    expect(raw).toBeDefined();
    const parsed = JSON.parse(raw!);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toEqual(["accountant@bistro.com", "chef@bistro.com"]);
    expect(raw).not.toContain("password");
    expect(raw).not.toContain("secret");
  });
});
