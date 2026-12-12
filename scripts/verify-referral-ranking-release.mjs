import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createServer } from "vite";
import { chromium, expect } from "@playwright/test";
import {
  startBrowserApi,
  prepareReferralRankingReleaseFixture,
  referralRankingReleaseState,
} from "./browser-mail-fixture.mjs";

process.env.PANEL_BROWSER_DATABASE_NAME =
  "pulperia_panel_browser_referral_release_test";
const dir = "docs/specs/referral-ranking-launch-20261212/evidence";
await mkdir(dir, { recursive: true });
const base = "http://127.0.0.1:5177",
  gameBase = "http://127.0.0.1:5178",
  headers = { "X-Requested-With": "LaPulperia" };
let app, panel, game, browser;
const contexts = [],
  errors = [];
const report = {
  status: "running",
  checkedAt: new Date().toISOString(),
  scope:
    "Tres repos limpios de development: panel/juego React → API Nest → PostgreSQL aislado reales. Credenciales y ledger de fixture; correo simulado y proveedor bancario bloqueado. Sin usuarios ni dinero públicos.",
  checks: [],
};
async function request(page, path, data, key, status = 200) {
  const result = await page.request[data === undefined ? "get" : "post"](
    base + "/api" + path,
    data === undefined
      ? {}
      : {
          headers: { ...headers, ...(key ? { "Idempotency-Key": key } : {}) },
          data,
        },
  );
  assert.equal(result.status(), status, await result.text());
  return result.json();
}
function assertFirstPeriod(ranking) {
  assert.ok(ranking);
  assert.deepEqual(
    [ranking.startsAt, ranking.firstPrizeAt, ranking.isFirstPeriod,
      ranking.weekStartsAt, ranking.weekEndsAt],
    ["2026-12-12T03:00:00.000Z", "2026-12-20T02:59:59.000Z", true,
      "2026-12-12T03:00:00.000Z", "2026-12-20T03:00:00.000Z"],
  );
}
async function session(account, origin = base) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
  });
  contexts.push(context);
  if (account)
    await context.addCookies([
      {
        name: "pulperia_session",
        value: account.token,
        url: origin,
        httpOnly: true,
        sameSite: "Lax",
      },
    ]);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("pageerror", (error) => errors.push(error.message));
  return page;
}
async function loginPortal(account) {
  const page = await session();
  await page.goto(base + "/referidos");
  await page.getByLabel("Email del panel", { exact: true }).fill(account.email);
  await page
    .getByLabel("Contraseña del panel", { exact: true })
    .fill(account.password);
  await page
    .getByRole("button", { name: "Entrar a mis referidos", exact: true })
    .click();
  return page;
}
async function naturalGame(pages, matchId) {
  const path = "/matches/" + matchId;
  let commands = 0,
    plays = 0;
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    const snapshots = await Promise.all(
      pages.map((page) => request(page, path)),
    );
    const finished = snapshots.find((s) => s.status !== "active");
    if (finished) {
      assert.equal(finished.status, "finished");
      assert.equal(finished.game.finishReason, "points");
      assert.ok(plays >= 8);
      return { finished, commands, plays, hands: finished.game.hand.number };
    }
    let selected;
    for (const type of ["vale_cuatro", "retruco", "accept", "truco", "play"]) {
      for (let index = 0; index < snapshots.length; index++) {
        const action = snapshots[index].game.legalActions.find(
          (a) => a.type === type,
        );
        if (action) {
          selected = { index, action, snapshot: snapshots[index] };
          break;
        }
      }
      if (selected) break;
    }
    if (!selected) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      continue;
    }
    const { index, action, snapshot } = selected;
    const response = await pages[index].request.post(
      base + "/api" + path + "/commands",
      {
        headers,
        data: {
          commandId: randomUUID(),
          expectedVersion: snapshot.version,
          action,
        },
      },
    );
    if (response.status() === 409) continue;
    assert.equal(response.status(), 200, await response.text());
    commands++;
    if (action.type === "play") plays++;
  }
  throw Error("La partida legal no terminó a puntos dentro de120s");
}
try {
  app = await startBrowserApi();
  const fixture = await prepareReferralRankingReleaseFixture();
  panel = await createServer({
    define: { "import.meta.env.VITE_GAME_URL": JSON.stringify(gameBase) },
    server: {
      host: "127.0.0.1",
      port: 5177,
      strictPort: true,
      hmr: false,
      proxy: {
        "/api": { target: "http://127.0.0.1:3004", changeOrigin: true },
      },
    },
  });
  game = await createServer({
    root: resolve(process.env.TRUCO_FRONTEND_ROOT || "../truco-front"),
    configFile: false,
    server: {
      host: "127.0.0.1",
      port: 5178,
      strictPort: true,
      hmr: false,
      proxy: {
        "/api": { target: "http://127.0.0.1:3004", changeOrigin: true },
        "/socket.io": {
          target: "http://127.0.0.1:3004",
          changeOrigin: true,
          ws: true,
        },
      },
    },
  });
  await panel.listen();
  await game.listen();
  browser = await chromium.launch();
  const admin = await session(fixture.admin);
  await admin.goto(base);
  await admin.getByRole("button", { name: "Referidos", exact: true }).click();
  await expect(
    admin.getByRole("heading", {
      name: "Accesos y códigos premium",
      exact: true,
    }),
  ).toBeVisible();
  const premium = admin
    .locator(".referral-portal-admin .portal-records > li")
    .filter({ hasText: fixture.parent.email });
  await expect(
    premium.getByLabel("Comisión por jugador referido (%)"),
  ).toHaveValue("2.5");
  await admin
    .getByLabel("Buscar ranking por código o alias")
    .fill(fixture.alias);
  await admin
    .getByRole("button", { name: "Buscar rankings", exact: true })
    .click();
  await admin
    .getByRole("button", { name: "Editar trucogold", exact: true })
    .click();
  await admin.getByLabel("Ranking habilitado", { exact: true }).check();
  await admin
    .getByLabel("Subir imagen del ranking")
    .setInputFiles(
      resolve("../truco-front/public/assets/referrals/trucogold.png"),
    );
  const save = admin.getByRole("button", {
    name: "Guardar ranking exclusivo",
    exact: true,
  });
  await expect(save).toBeEnabled();
  await admin.route("**/api/admin/referrals/rankings", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({
        message: "Configuración temporalmente no disponible",
      }),
    }),
  );
  await save.click();
  await expect(
    admin
      .getByRole("alert")
      .filter({ hasText: "Configuración temporalmente no disponible" }),
  ).toBeVisible();
  await expect(admin.getByLabel("Premio semanal en ARS")).toHaveValue("50000");
  await admin.unroute("**/api/admin/referrals/rankings");
  await save.click();
  await expect(
    admin.getByRole("status").filter({ hasText: "Ranking exclusivo guardado" }),
  ).toBeVisible();
  await expect(
    admin.getByLabel("Cuentas creadoras (ID, uno por línea)"),
  ).toHaveCount(0);
  await admin.setViewportSize({ width: 320, height: 900 });
  assert.ok(
    await admin.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await admin.screenshot({
    path: dir + "/release-admin-mobile.png",
    fullPage: true,
  });
  report.checks.push(
    "General conserva editor premium2,5% y configura imagen/premio/habilitación con borrador recuperable; no permisos paralelos",
  );
  const support = await session(fixture.admin);
  await support.goto(base + "/referidos/admin/" + fixture.parent.id);
  const nav = support.getByRole("navigation", {
    name: "Secciones del panel de referidos",
    exact: true,
  });
  await nav.getByRole("button", { name: "Crear usuario", exact: true }).click();
  const creator = {
    email: "ranking-creator-" + randomUUID() + "@example.test",
    password: "CreadorRankingSoloPruebas123!",
  };
  await support
    .getByLabel("Nombre del usuario", { exact: true })
    .fill("Creador Gold QA");
  await support
    .getByLabel("Email del usuario", { exact: true })
    .fill(creator.email);
  await support
    .getByLabel("Contraseña del usuario", { exact: true })
    .fill(creator.password);
  const createCreator = support.waitForResponse(
    (response) =>
      response.url() ===
        base +
          "/api/admin/referral-portal/accounts/" +
          fixture.parent.id +
          "/creators" && response.request().method() === "POST",
  );
  await support
    .getByRole("form", { name: "Crear usuario referido" })
    .getByRole("button", { name: "Crear usuario", exact: true })
    .click();
  const creatorResult = await createCreator;
  assert.equal(creatorResult.status(), 200);
  creator.id = (await creatorResult.json()).id;
  await nav
    .getByRole("button", { name: "Crear partida de ranking", exact: true })
    .click();
  await expect(
    support.getByRole("heading", {
      name: "Crear partida de ranking exclusivo",
      exact: true,
    }),
  ).toBeVisible();
  const supportCreated = support.waitForResponse(
    (response) =>
      response.url().endsWith("/ranking-matches") &&
      response.request().method() === "POST",
  );
  await support
    .getByRole("button", {
      name: "Crear partida y generar enlace",
      exact: true,
    })
    .click();
  const supportInvite = await (await supportCreated).json();
  assert.equal(
    (await referralRankingReleaseState(supportInvite.roomId)).room.entry_fee,
    100000,
  );
  report.checks.push(
    "Soporte crea usuario match_creator y enlace abierto de ranking desde el portal canónico del referido",
  );
  const parent = await loginPortal(fixture.parent);
  await parent
    .getByRole("navigation", {
      name: "Secciones del panel de referidos",
      exact: true,
    })
    .getByRole("button", { name: "Crear partida de ranking", exact: true })
    .click();
  await expect(
    parent.getByRole("heading", {
      name: "Crear partida de ranking exclusivo",
      exact: true,
    }),
  ).toBeVisible();
  const page = await loginPortal(creator);
  await expect(
    page.getByRole("heading", { name: "Creador de partidas", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Comisiones generadas", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Crear usuario", exact: true }),
  ).toHaveCount(0);
  assert.equal(
    (await page.request.get(base + "/api/referral-portal/summary")).status(),
    403,
  );
  assert.equal(
    (await page.request.get(base + "/api/admin/assets")).status(),
    401,
  );
  await page
    .getByRole("navigation", {
      name: "Tipo de partida del referido",
      exact: true,
    })
    .getByRole("button", { name: "Crear partida de ranking", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "Crear partida de ranking exclusivo",
      exact: true,
    }),
  ).toBeVisible();
  assertFirstPeriod((await request(page, "/referral-portal/ranking")).ranking);
  assertFirstPeriod((await request(admin, "/admin/referrals/rankings/trucogold/standings")).ranking);
  await expect(page.getByLabel("Jugador 1", { exact: true })).toHaveCount(0);
  await page.getByLabel("Puntos para ganar").selectOption("15");
  const endpoint = base + "/api/referral-portal/ranking-matches";
  let invitation, key;
  await page.route(endpoint, async (route) => {
    key = route.request().headers()["idempotency-key"];
    assert.deepEqual(route.request().postDataJSON(), {
      target: 15,
      flor: false,
    });
    const response = await route.fetch();
    assert.equal(response.status(), 200, await response.text());
    invitation = await response.json();
    await route.abort("failed");
  });
  const create = page.getByRole("button", {
    name: "Crear partida y generar enlace",
    exact: true,
  });
  await create.click();
  await expect(page.getByRole("alert")).toContainText("Revisá tu conexión");
  await page.unroute(endpoint);
  const retry = page.waitForRequest((r) => r.url() === endpoint);
  await create.click();
  assert.equal((await retry).headers()["idempotency-key"], key);
  await expect(page.getByLabel("Enlace de la partida")).toHaveValue(
    gameBase + invitation.path,
  );
  let stored = await referralRankingReleaseState(invitation.roomId);
  assert.deepEqual(
    [
      stored.room.currency,
      stored.room.entry_fee,
      stored.room.referral_ranking_code,
      stored.room.assigned_portal_account_id,
    ],
    ["ARS", 100000, fixture.code, creator.id],
  );
  await page.setViewportSize({ width: 320, height: 900 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.screenshot({
    path: dir + "/release-creator-mobile.png",
    fullPage: true,
  });
  report.checks.push(
    "Creador real ingresa por cookie propia, sin informes ni soporte, crea enlace2lugares idempotente tras commit/respuesta perdida",
  );
  const outsider = await session(fixture.outsider, gameBase);
  await request(
    outsider,
    "/rooms/" + invitation.roomId + "/join-invitation",
    {},
    randomUUID(),
    403,
  );
  const pages = [];
  for (const player of fixture.players.slice(0, 2)) {
    const p = await session(player, gameBase);
    pages.push(p);
    await p.goto(gameBase + invitation.path);
  }
  for (const p of pages)
    await expect(p.getByRole("button", { name: /Estoy listo/ })).toBeVisible({
      timeout: 40000,
    });
  const third = await session(fixture.players[2], gameBase);
  await request(
    third,
    "/rooms/" + invitation.roomId + "/join-invitation",
    {},
    randomUUID(),
    409,
  );
  for (const p of pages)
    await p.getByRole("button", { name: /Estoy listo/ }).click();
  await expect
    .poll(
      async () =>
        (await referralRankingReleaseState(invitation.roomId)).room.match_id,
    )
    .toBeTruthy();
  stored = await referralRankingReleaseState(invitation.roomId);
  assert.deepEqual(
    stored.entries.map((e) => Number(e.stake_minor)),
    [100000, 100000],
  );
  assert.deepEqual(
    stored.premium.map((p) => p.commission_bps),
    [250, 250],
  );
  for (const p of pages) await expect(p.locator(".game-table")).toBeVisible();
  await pages[0].screenshot({
    path: dir + "/release-real-game.png",
    fullPage: true,
  });
  const played = await naturalGame(pages, stored.room.match_id);
  report.game = {
    commands: played.commands,
    plays: played.plays,
    hands: played.hands,
    scores: played.finished.game.scores,
    finishReason: played.finished.game.finishReason,
  };
  const winner = played.finished.game.winner;
  assert.ok(winner === 0 || winner === 1);
  for (let index = 0; index < pages.length; index++) {
    const board = await request(pages[index], "/referrals/ranking");
    assertFirstPeriod(board.ranking);
    assert.equal(board.ranking.mine.points, index === winner ? 2 : 1);
    assert.equal(board.ranking.mine.played, 1);
  }
  for (const week of ["2026-12-12", "2026-12-13", "2026-12-19"]) {
    assertFirstPeriod((await request(pages[0], "/referrals/ranking?week=" + week)).ranking);
    assertFirstPeriod((await request(admin, "/admin/referrals/rankings/trucogold/standings?week=" + week)).ranking);
  }
  for (const week of ["2026-12-11", "2026-12-20"]) {
    await request(pages[0], "/referrals/ranking?week=" + week, undefined, undefined, 400);
    await request(admin, "/admin/referrals/rankings/trucogold/standings?week=" + week, undefined, undefined, 400);
  }
  report.calendar = {
    firstPeriodVerified: true,
    startsAt: "2026-12-12T03:00:00.000Z",
    firstPrizeAt: "2026-12-20T02:59:59.000Z",
    weekStartsAt: "2026-12-12T03:00:00.000Z",
    weekEndsAt: "2026-12-20T03:00:00.000Z",
    normalizedDates: ["2026-12-12", "2026-12-13", "2026-12-19"],
    prelaunchRejected: true,
    futurePeriodRejected: true,
    observedVia: ["affiliate", "portal-match-creator", "general-admin"],
  };
  report.checks.push("Primer período12–19 y primera entrega19/12 a23:59:59BA confirmados por API; fechas12/13/19 normalizan igual, pre12 y20 futuro devuelven400");
  stored = await referralRankingReleaseState(invitation.roomId);
  assert.deepEqual(
    stored.credits.map((c) => [c.bps, Number(c.amount_minor)]),
    [[500, 10000]],
  );
  report.checks.push(
    "Dos afiliados reales del fixture juegan cartas y cantos legales hasta15 puntos, sin resign ni modificar estado: ganador2/perdedor1; tercero y ajeno rechazados; comisión1000bps y premium250bps/asiento conservados",
  );
  const winPage = pages[winner];
  await winPage.goto(gameBase + "/lobby");
  await expect(
    winPage.getByRole("heading", { name: "¿Sale un truco?", exact: true }),
  ).toBeVisible({ timeout: 40000 });
  const tutorial = winPage.getByRole("dialog", {
    name: "Creá tu código de referido",
  });
  if (await tutorial.isVisible())
    await tutorial.getByRole("button", { name: "Cerrar", exact: true }).click();
  const hero = winPage.locator(".lobby-banner.lobby-room-banner"),
    exclusive = hero.locator('a[href="/ranking-exclusivo"]');
  await expect(exclusive).toBeVisible();
  await expect(exclusive).toContainText("$50.000 ARS/semanales");
  await hero.screenshot({ path: dir + "/release-hero-1440.png" });
  await exclusive.focus();
  await winPage.keyboard.press("Enter");
  await expect(
    winPage.getByRole("heading", {
      name: "Posiciones del período",
      exact: true,
    }),
  ).toBeVisible();
  await expect(winPage.getByText("Período del 12 de diciembre al 19 de diciembre.", { exact: true })).toBeVisible();
  await expect(winPage.locator(".exclusive-ranking-first-prize")).toContainText("sábado 19 de diciembre");
  await expect(winPage.getByLabel("Período a consultar", { exact: true })).toHaveAttribute("min", "2026-12-12");
  await expect(
    winPage.locator(".exclusive-ranking-list li").filter({ hasText: "· Vos" }),
  ).toContainText("2 pts");
  await winPage.setViewportSize({ width: 320, height: 900 });
  assert.ok(
    await winPage.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await winPage.screenshot({
    path: dir + "/release-ranking-mobile.png",
    fullPage: true,
  });
  await admin.setViewportSize({ width: 1440, height: 1000 });
  await admin
    .getByRole("button", { name: "Ver posiciones de trucogold", exact: true })
    .click();
  await expect(
    admin.getByRole("region", { name: "Clasificación del período de trucogold" }),
  ).toContainText(fixture.players[winner].name);
  const periodDate = admin.getByLabel("Fecha del período a consultar");
  await expect(periodDate).toHaveAttribute("min", "2026-12-12");
  await expect(admin.getByText("Período del 12 dic 2026 al 19 dic 2026. Cierre a las 23:59:59, hora argentina.", { exact: true })).toBeVisible();
  await expect(admin.getByText("Primera entrega de premios: 19 dic 2026.", { exact: true })).toBeVisible();
  await admin.locator(".referral-ranking-standings").screenshot({ path: dir + "/release-period-admin.png" });
  await periodDate.fill("2026-12-19");
  await expect(admin.getByRole("region", { name: "Clasificación del período de trucogold" })).toContainText(fixture.players[winner].name);
  const prelaunch = admin.waitForResponse(response => response.url().includes("/standings?") && response.url().includes("week=2026-12-11"));
  await periodDate.fill("2026-12-11");
  assert.equal((await prelaunch).status(), 400);
  await expect(admin.getByRole("alert").filter({ hasText: /./ })).toBeVisible();
  await expect(periodDate).toHaveAttribute("min", "2026-12-12");
  await admin.getByRole("button", { name: "Consultar período actual", exact: true }).click();
  await expect(admin.getByRole("region", { name: "Clasificación del período de trucogold" })).toContainText(fixture.players[winner].name);
  report.checks.push(
    "Hero original con imagen editable y50.000semanales, posiciones reales, teclado, móvil320 e historial semanal general",
  );
  await page
    .getByRole("navigation", {
      name: "Tipo de partida del referido",
      exact: true,
    })
    .getByRole("button", { name: "Crear partida gratis", exact: true })
    .click();
  const freeCreated = page.waitForResponse(
    (r) =>
      r.url() === base + "/api/referral-portal/free-matches" &&
      r.request().method() === "POST",
  );
  await page
    .getByRole("button", {
      name: "Crear partida y generar enlace",
      exact: true,
    })
    .click();
  const free = await (await freeCreated).json();
  const freeRoom = (await referralRankingReleaseState(free.roomId)).room;
  assert.deepEqual(
    [freeRoom.currency, freeRoom.entry_fee, freeRoom.referral_ranking_code],
    ["PLAY_CHIP", 0, null],
  );
  await parent
    .getByRole("navigation", {
      name: "Secciones del panel de referidos",
      exact: true,
    })
    .getByRole("button", { name: "Crear usuario", exact: true })
    .click();
  await parent
    .getByRole("button", {
      name: "Revocar acceso de " + creator.email,
      exact: true,
    })
    .click();
  await expect(
    parent.getByRole("status").filter({ hasText: "Acceso revocado" }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", {
      name: "Entrá a tu panel de referidos",
      exact: true,
    }),
  ).toBeVisible();
  assert.equal(
    (
      await page.request.post(endpoint, {
        headers: { ...headers, "Idempotency-Key": randomUUID() },
        data: { target: 15, flor: false },
      })
    ).status(),
    401,
  );
  report.checks.push(
    "Gratis legado conservaPLAY_CHIP0; revocación publicada impide inmediatamente crear nuevas partidas de ranking",
  );
  assert.deepEqual(errors, []);
  report.status = "passed";
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  report.status = "failed";
  report.failure = error.stack ?? String(error);
  report.pageErrors = errors;
  for (const [index, context] of contexts.entries())
    for (const [pindex, page] of context.pages().entries())
      await page
        .screenshot({
          path: `${dir}/release-failure-${index}-${pindex}.png`,
          fullPage: true,
        })
        .catch(() => {});
  throw error;
} finally {
  await writeFile(
    dir + "/release-report.json",
    JSON.stringify(report, null, 2),
  );
  for (const context of contexts) await context.close();
  await browser?.close();
  await game?.close();
  await panel?.close();
  await app?.close();
}
