import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = ts.transpileModule(
  readFileSync(new URL("../src/api.ts", import.meta.url), "utf8"),
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
    },
  },
).outputText;
const { api, ApiError, LOGIN_ERROR_MESSAGE } = await import(
  "data:text/javascript;base64," + Buffer.from(source).toString("base64")
);

test("precio: envía cookie HttpOnly y cabecera CSRF al backend compartido; conserva 401/403", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(url, "/api/admin/assets");
      assert.equal(options.credentials, "include");
      assert.equal(options.headers["X-Requested-With"], "LaPulperia");
      assert.deepEqual(JSON.parse(options.body), {
        category: "frames",
        assetId: "oro",
        price: 275,
      });
      return new Response('{"price":275}', { status: 200 });
    };
    assert.deepEqual(
      await api("/admin/assets", {
        category: "frames",
        assetId: "oro",
        price: 275,
      }),
      { price: 275 },
    );
    for (const status of [401, 403]) {
      globalThis.fetch = async () =>
        new Response('{"message":"Acceso denegado"}', { status });
      await assert.rejects(
        api("/admin/assets"),
        (error) => error instanceof ApiError && error.status === status,
      );
    }
    globalThis.fetch = async () => {
      throw new TypeError("offline");
    };
    await assert.rejects(
      api("/admin/assets"),
      (error) => error instanceof ApiError && error.status === 0,
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("login: conserva intentos restantes y espera del servidor, incluido Retry-After", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({message:"Email o contraseña incorrectos", attemptsRemaining:2}), {status:401});
    await assert.rejects(api("/auth/login", {}), error => error instanceof ApiError && error.attemptsRemaining === 2 && error.retryAfterSeconds === undefined);
    globalThis.fetch = async () => new Response(JSON.stringify({message:"Bloqueado", retryAfterSeconds:900}), {status:429});
    await assert.rejects(api("/auth/login", {}), error => error.status === 429 && error.retryAfterSeconds === 900);
    globalThis.fetch = async () => new Response('{"message":"Demasiados intentos"}', {status:429, headers:{"Retry-After":"43"}});
    await assert.rejects(api("/auth/login", {}), error => error.retryAfterSeconds === 43);
  } finally {
    globalThis.fetch = original;
  }
});

test("login: credenciales, bloqueo, servidor y respuestas inválidas tienen el mismo mensaje", async () => {
  const original = globalThis.fetch;
  try {
    for (const status of [400, 401, 403, 429, 500, 502, 504]) {
      globalThis.fetch = async () => new Response(JSON.stringify({ message: "private-diagnostic: límite, espera o timeout" }), { status });
      await assert.rejects(api("/auth/login", {}), error => error instanceof ApiError
        && error.status === status && error.message === LOGIN_ERROR_MESSAGE);
    }
    globalThis.fetch = async () => new Response("private-diagnostic: invalid response", { status: 502 });
    await assert.rejects(api("/auth/login", {}), error => error.message === LOGIN_ERROR_MESSAGE);
    globalThis.fetch = async () => { throw new TypeError("private-diagnostic: network failure"); };
    await assert.rejects(api("/auth/login", {}), error => error.status === 0 && error.message === LOGIN_ERROR_MESSAGE);
    globalThis.fetch = async () => new Response('{"message":"Error operativo"}', { status: 503 });
    await assert.rejects(api("/admin/assets"), error => error.message === "Error operativo");
  } finally {
    globalThis.fetch = original;
  }
});

test("login: el timeout del AbortController también devuelve el mensaje genérico", async () => {
  const originalFetch = globalThis.fetch, originalTimer = globalThis.setTimeout;
  try {
    globalThis.setTimeout = (callback, delay, ...args) => originalTimer(callback, delay === 12000 ? 0 : delay, ...args);
    globalThis.fetch = async (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new DOMException("private-diagnostic: timeout", "AbortError")), { once: true });
    });
    await assert.rejects(api("/auth/login", {}), error => error instanceof ApiError
      && error.status === 0 && error.message === LOGIN_ERROR_MESSAGE);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.setTimeout = originalTimer;
  }
});
