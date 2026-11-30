import { describe, expect, it, vi } from "vitest";
import {
  MEGAPLUS_URL,
  corsHeaders,
  handleRequest,
  type LookupDeps,
} from "../supabase/functions/lookup-business-rnc/handler";

function makeRequest(
  body: unknown,
  opts: { method?: string; raw?: string } = {},
): Request {
  const method = opts.method ?? "POST";
  return new Request("https://example.test/lookup-business-rnc", {
    method,
    headers: { "Content-Type": "application/json" },
    body:
      method === "GET" || method === "OPTIONS"
        ? undefined
        : (opts.raw ?? JSON.stringify(body)),
  });
}

function makeAbortError(): Error {
  const err = new Error("The operation was aborted");
  err.name = "AbortError";
  return err;
}

describe("lookup-business-rnc handler", () => {
  it("answers OPTIONS preflight with 204 and CORS headers", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const res = await handleRequest(makeRequest(null, { method: "OPTIONS" }), {
      fetch: fetchMock,
    });

    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    for (const [key, value] of Object.entries(corsHeaders)) {
      expect(res.headers.get(key)).toBe(value);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects GET requests with 405", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const res = await handleRequest(makeRequest(null, { method: "GET" }), {
      fetch: fetchMock,
    });

    expect(res.status).toBe(405);
    expect(await res.json()).toEqual({ message: "Method not allowed." });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 400 when request body is invalid JSON", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const res = await handleRequest(makeRequest(null, { raw: "{not-json" }), {
      fetch: fetchMock,
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      message: "El cuerpo de la solicitud debe ser JSON válido.",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("normalizes formatted RNC and sends POST to MEGAPLUS_URL", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          cedula_rnc: "131653822",
          nombre_razon_social: "ACME SRL",
          nombre_comercial: "ACME",
          estado: "ACTIVO",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const res = await handleRequest(makeRequest({ rnc: "131-65382-2" }), {
      fetch: fetchMock,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(MEGAPLUS_URL);
    expect(init?.method).toBe("POST");
    expect(init?.headers).toEqual({
      Accept: "application/json",
      "Content-Type": "application/json",
    });
    expect(init?.body).toBe(JSON.stringify({ rnc: "131653822" }));
    expect(init?.signal).toBeInstanceOf(AbortSignal);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      rnc: "131653822",
      legalName: "ACME SRL",
      tradeName: "ACME",
      status: "ACTIVO",
    });
  });

  it("returns 400 and does not call upstream when RNC has wrong length", async () => {
    const fetchMock = vi.fn<typeof fetch>();

    for (const badBody of [{ rnc: "12345" }, { rnc: "1234567890" }, { rnc: "" }, {}]) {
      const res = await handleRequest(makeRequest(badBody), {
        fetch: fetchMock,
      });

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        message: "Ingresá un RNC válido de 9 dígitos.",
      });
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 404 when upstream responds with 404", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({}), { status: 404 }),
    );

    const res = await handleRequest(makeRequest({ rnc: "131653822" }), {
      fetch: fetchMock,
    });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      message: "No encontramos un negocio registrado con ese RNC.",
    });
  });

  it("returns 404 when upstream responds with 200 and an error field", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: "Not found" }), { status: 200 }),
    );

    const res = await handleRequest(makeRequest({ rnc: "131653822" }), {
      fetch: fetchMock,
    });

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      message: "No encontramos un negocio registrado con ese RNC.",
    });
  });

  it("returns 502 when upstream responds with 500", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("Internal Server Error", { status: 500 }),
    );

    const res = await handleRequest(makeRequest({ rnc: "131653822" }), {
      fetch: fetchMock,
    });

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      message:
        "No pudimos consultar la DGII. Intentá de nuevo o completá los datos manualmente.",
    });
  });

  it("returns 502 when upstream responds with 200 without nombre_razon_social", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ cedula_rnc: "131653822" }), { status: 200 }),
    );

    const res = await handleRequest(makeRequest({ rnc: "131653822" }), {
      fetch: fetchMock,
    });

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      message:
        "No pudimos consultar la DGII. Intentá de nuevo o completá los datos manualmente.",
    });
  });

  it("falls back to input rnc and empty strings for missing tradeName/status", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          nombre_razon_social: "NEGOCIO SIN NOMBRE COMERCIAL SRL",
        }),
        { status: 200 },
      ),
    );

    const res = await handleRequest(makeRequest({ rnc: "131-65382-2" }), {
      fetch: fetchMock,
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      rnc: "131653822",
      legalName: "NEGOCIO SIN NOMBRE COMERCIAL SRL",
      tradeName: "",
      status: "",
    });
  });

  it("returns 502 with timeout message when fetch rejects with AbortError", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(makeAbortError());

    const res = await handleRequest(makeRequest({ rnc: "131653822" }), {
      fetch: fetchMock,
    });

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      message:
        "La consulta tardó demasiado. Intentá de nuevo o completá los datos manualmente.",
    });
  });

  it("returns 502 with connection message when fetch rejects with a generic error", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error("ECONNREFUSED"));

    const res = await handleRequest(makeRequest({ rnc: "131653822" }), {
      fetch: fetchMock,
    });

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      message:
        "No pudimos conectar con la DGII. Intentá de nuevo o completá los datos manualmente.",
    });
  });

  it("aborts and returns 502 timeout message when upstream hangs past timeoutMs", async () => {
    const hangingFetch: LookupDeps["fetch"] = (_input, init) =>
      new Promise((_resolve, reject) => {
        const signal = init?.signal;
        if (signal?.aborted) {
          reject(makeAbortError());
          return;
        }
        signal?.addEventListener("abort", () => reject(makeAbortError()), {
          once: true,
        });
      });

    const res = await handleRequest(makeRequest({ rnc: "131653822" }), {
      fetch: hangingFetch,
      timeoutMs: 20,
    });

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      message:
        "La consulta tardó demasiado. Intentá de nuevo o completá los datos manualmente.",
    });
  });
});
