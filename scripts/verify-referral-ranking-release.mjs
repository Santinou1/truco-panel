import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createServer } from "vite";
import { argentinaDay, expectedPeriod, launch, launchDay, periodLabel } from "./ranking-period.mjs";
import { chromium, expect } from "@playwright/test";
import {
  startBrowserApi,
  prepareReferralRankingReleaseFixture,
  referralRankingReleaseState,
  inspectReferralRankingReleasePlayers,
  expireReferralRankingReleaseInvitation,
  cancelReferralRankingReleaseMatch,
  prepareLegacyReferralRankingReleaseInvitation,
} from "./browser-mail-fixture.mjs";

process.env.PANEL_BROWSER_DATABASE_NAME =
  "pulperia_panel_browser_referral_release_test";
const alfOnly = process.argv.includes("--alf");
const dir = alfOnly ? "docs/specs/011-alf-ranking/evidence" : "docs/specs/008-ranking-invitados/evidence";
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
    "Panel/juego React → API Nest → PostgreSQL local aislado reales. Cuentas de fixture sin financiación; correo simulado, banca deshabilitada/bloqueada. Partidas gratuitas sin movimientos de saldo. Sin usuarios ni dinero públicos.",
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
function assertPeriod(ranking, period = expectedPeriod(Date.now())) {
  assert.ok(ranking);
  assert.deepEqual([ranking.currency, ranking.entryFee, ranking.configurablePoints, ranking.winPoints, ranking.lossPoints], ["PLAY_CHIP", 0, true, 2, 1]);
  for (const [key, value] of Object.entries(period)) assert.equal(ranking[key], value, key);
}

// Standings belong to the period in which the match started, even if it ended on Sunday.
function matchBoard(room) {
  assert.ok(room.match_started_at);
  return "/referrals/ranking?week=" + argentinaDay(room.match_started_at);
}

async function assertCalendar(page, period, admin = false) {
  await expect(page.getByText(periodLabel(period, admin), { exact: true })).toBeVisible();
  const prize = admin
    ? page.locator(".referral-ranking-standings").getByText("Primera entrega de premios: 19 dic 2026.", { exact: true })
    : page.locator(".exclusive-ranking-first-prize");
  if (period.isFirstPeriod) {
    await expect(prize).toBeVisible();
    if (!admin) await expect(prize).toContainText("sábado 19 de diciembre");
  } else {
    await expect(prize).toHaveCount(0);
  }
}
function assertNoRankingActivity(players, matches = 0) {
  for (const { walletBalance, walletMovements, walletMovementSum, ...player } of players) {
    assert.equal(walletBalance, 0);
    assert.ok(walletMovements >= 1);
    assert.equal(walletMovementSum, "0");
    assert.deepEqual(player, { matches, personas: 0, destinations: 0,
      deposits: 0, deposittransactions: 0, journals: 0, entries: 0, settlements: 0,
      withdrawals: 0, commissions: 0, balanceMinor: "0", availableMinor: "0" });
  }
}
function assertMoneyUnchanged(before, after) {
  const money = players => players.map(({ matches, ...player }) => player);
  assert.deepEqual(money(after), money(before));
}
async function dailyPoints(page) {
  const result = {};
  for (const currency of ["ARS", "PLAY_CHIP"]) {
    const board = await request(page, "/ranking/daily?currency=" + currency);
    result[currency] = board.mine;
  }
  return result;
}
function assertWaitingWithoutCharge(state, count) {
  assert.equal(state.room.status, "waiting");
  assert.equal(state.room.match_id, null);
  assert.equal(state.members.length, count);
  assert.ok(state.members.every(member => member.ready === false));
  assert.deepEqual([state.entries.length, state.premium.length, state.credits.length], [0, 0, 0]);
}
async function verifyRankingAlf(page, endpoint, target, role) {
  const flor = page.getByRole("combobox", { name: "Flor", exact: true });
  await flor.selectOption("with");
  const four = page.getByRole("radio", { name: "4 jugadores" });
  await four.check();
  await four.press("ArrowRight");
  await expect(page.getByRole("radio", { name: /ALF/ })).toBeChecked();
  await expect(flor).toBeDisabled();
  await expect(flor).toHaveValue("without");
  await page.getByLabel("Puntos para ganar").selectOption(String(target));
  await page.getByLabel("Puntos al ganar", { exact: true }).fill("8");
  await page.getByLabel("Puntos al perder", { exact: true }).fill("3");
  const response = page.waitForResponse(r => r.url() === endpoint && r.request().method() === "POST");
  await page.getByRole("button", { name: "Crear partida y generar enlace" }).click();
  const created = await response;
  assert.equal(created.status(), 200);
  assert.deepEqual(created.request().postDataJSON(), {
    playerCount: 2, rulesVariant: "alf", target, flor: false, winPoints: 8, lossPoints: 3,
  });
  const invitation = await created.json();
  assert.equal(invitation.rulesVariant, "alf");
  const state = await referralRankingReleaseState(invitation.roomId);
  assertWaitingWithoutCharge(state, 0);
  const room = state.room;
  assert.deepEqual([room.rules_variant, room.player_count, room.target, room.flor, room.currency,
    room.entry_fee, room.assigned_win_points, room.assigned_loss_points], ["alf", 2, target, false, "PLAY_CHIP", 0, 8, 3]);
  await expect(page.getByLabel("Enlace de la partida")).toHaveValue(gameBase + invitation.path);
  await page.locator(".assigned-matches").screenshot({ path: dir + "/alf-" + role + ".png" });
  await four.check();
  await expect(flor).toBeEnabled();
  await expect(flor).toHaveValue("with");
  await expect(page.locator(".assigned-link")).toContainText(`ALF · A la falta · 2 jugadores · ${target} puntos · Sin flor`);
  await expect(page.locator(".assigned-link")).toContainText("+8 puntos al ganar y +3 al perder");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  return invitation;
}
async function verifyAlfLinks(support, parent, creator, parentId) {
  const portal = base + "/api/referral-portal/ranking-matches";
  await verifyRankingAlf(support, base + "/api/admin/referral-portal/accounts/" + parentId + "/ranking-matches", 30, "soporte");
  await verifyRankingAlf(parent, portal, 15, "administrador");
  await creator.setViewportSize({ width: 320, height: 900 });
  const invitation = await verifyRankingAlf(creator, portal, 30, "creador");
  report.checks.push("Soporte, administrador y creador generan enlaces ALF gratis para dos, sin flor y con puntos propios.");
  return invitation;
}
async function playRankingAlf(fixture, invitation) {
  const pages = [], before = [];
  for (const player of fixture.players.slice(0, 2)) {
    const page = await session(player, gameBase);
    pages.push(page);
    before.push(await dailyPoints(page));
    await page.goto(gameBase + invitation.path);
    await expect(page.getByRole("button", { name: /Estoy listo/ })).toBeVisible({ timeout: 40000 });
  }
  for (const page of pages) await page.getByRole("button", { name: /Estoy listo/ }).click();
  await expect.poll(async () => (await referralRankingReleaseState(invitation.roomId)).room.match_id).toBeTruthy();
  const { room } = await referralRankingReleaseState(invitation.roomId);
  assert.ok(room.match_id);
  const path = "/matches/" + room.match_id;
  const initial = await request(pages[0], path);
  const mano = initial.game.hand.mano;
  await pages[mano].locator('.alf-action[data-action="falta_envido"]').click({ timeout: 9500 });
  await pages[1-mano].locator('.alf-action[data-action="accept"]').click({ timeout: 9500 });
  await expect.poll(async () => (await request(pages[0], path)).status).toBe("finished");
  const { game } = await request(pages[0], path);
  assert.equal(game.finishReason, "points");
  assert.equal(game.scores[game.winner], 30);
  for (const [index, page] of pages.entries()) {
    const { mine } = (await request(page, matchBoard(room))).ranking;
    assert.equal(mine.played, 1);
    assert.equal(mine.points, index === game.winner ? 8 : 3);
    assert.deepEqual(await dailyPoints(page), before[index]);
    const { items } = await request(page, "/elo/movements");
    assert.equal(items.filter(item => item.matchId === room.match_id).length, 1);
  }
  assertNoRankingActivity(await inspectReferralRankingReleasePlayers(fixture.players.slice(0, 2).map(p => p.id)), 1);
  report.checks.push("Duelo ALF a 30 con dos cuentas sin saldo. Ganador +8 y rival +3 en el ranking exclusivo. Un movimiento ELO por jugador y ningún cargo ni punto diario.");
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
  let lastCommand;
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
      return { finished, commands, plays, hands: finished.game.hand.number, lastCommand };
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
    const command = { commandId: randomUUID(), expectedVersion: snapshot.version, action };
    const response = await pages[index].request.post(
      base + "/api" + path + "/commands",
      {
        headers,
        data: command,
      },
    );
    if (response.status() === 409) continue;
    assert.equal(response.status(), 200, await response.text());
    lastCommand = { index, command };
    commands++;
    if (action.type === "play") plays++;
  }
  throw Error("La partida legal no terminó a puntos dentro de120s");
}
async function verifyRelease() {
  app = await startBrowserApi();
  const fixture = await prepareReferralRankingReleaseFixture({ funded: false });
  const affiliateIds = fixture.players.slice(0, 2).map(player => player.id);
  const initialPlayers = await inspectReferralRankingReleasePlayers(affiliateIds);
  assertNoRankingActivity(initialPlayers);
  report.entry = { initialPlayers };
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
    cacheDir: resolve("node_modules/.vite-referral-ranking-game"),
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
  if (alfOnly) {
    // Run the short ALF scenario independently from the full release suite.
    const parent = await loginPortal(fixture.parent);
    const page = await loginPortal(creator);
    for (const portal of [parent, page]) {
      await portal.getByRole("button", { name: "Crear partida de ranking", exact: true }).click();
    }
    const invitation = await verifyAlfLinks(support, parent, page, fixture.parent.id);
    await playRankingAlf(fixture, invitation);
    return;
  }
  const playerGroup = support.getByRole("group", { name: "Jugadores", exact: true });
  await expect(playerGroup.getByRole("radio", { name: "2 jugadores" })).toBeChecked();
  await expect(playerGroup.getByRole("radio", { name: "4 jugadores" })).not.toBeChecked();
  await expect(support.locator(".assigned-matches legend")).toHaveText([
    "Jugadores", "Reglas de la partida", "Puntos del ranking exclusivo",
  ]);
  await playerGroup.getByRole("radio", { name: "4 jugadores" }).check();
  await support.getByLabel("Puntos para ganar").selectOption("15");
  await support.locator(".assigned-matches").screenshot({ path: dir + "/release-four-players.png" });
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
  assert.equal(supportInvite.playerCount, 4);
  await expect(support.locator(".assigned-link")).toContainText("4 jugadores · 15 puntos · Sin flor");
  assert.equal(
    (await referralRankingReleaseState(supportInvite.roomId)).room.entry_fee,
    0,
  );
  assert.deepEqual([supportInvite.winPoints, supportInvite.lossPoints, supportInvite.rankingCurrency, supportInvite.entryFee], [2, 1, "PLAY_CHIP", 0]);
  await expect(support.getByLabel("Enlace de la partida")).toHaveValue(gameBase + supportInvite.path);
  await expect(support.locator(".assigned-link")).toContainText("sin cuenta ni código de referido");
  const guest = await session();
  await guest.setViewportSize({ width: 320, height: 900 });
  const outsider = await session(fixture.outsider, gameBase);
  const supportLink = await support.getByLabel("Enlace de la partida").inputValue();
  await guest.goto(supportLink);
  const readyGuest = guest.getByRole("button", { name: /Estoy listo/ });
  await expect(readyGuest).toBeVisible({ timeout: 40000 });
  const guestProfile = await request(guest, "/users/me");
  assert.equal(guestProfile.kind, "guest");
  assert.match(guestProfile.displayName, /^Guest_\d{4}$/);
  assert.ok(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await guest.screenshot({ path: dir + "/release-guest-320.png", fullPage: true });
  await guest.goto(supportLink);
  await expect(readyGuest).toBeVisible();
  assert.equal((await request(guest, "/users/me")).id, guestProfile.id);
  assertWaitingWithoutCharge(await referralRankingReleaseState(supportInvite.roomId), 1);
  await outsider.goto(supportLink);
  const readyOutsider = outsider.getByRole("button", { name: /Estoy listo/ });
  await expect(readyOutsider).toBeVisible();
  await expect(outsider.locator(".waiting-table")).toContainText(guestProfile.displayName);
  const waitingGuests = await referralRankingReleaseState(supportInvite.roomId);
  assertWaitingWithoutCharge(waitingGuests, 2);
  assert.deepEqual(waitingGuests.members.map(member => member.user_id), [guestProfile.id, fixture.outsider.id]);
  const teamPlayers = [guest, outsider];
  for (let seat = 2; seat < 4; seat++) {
    const player = await session();
    await player.goto(supportLink);
    await expect(player.getByRole("button", { name: /Estoy listo/ })).toBeVisible();
    teamPlayers.push(player);
  }
  assertWaitingWithoutCharge(await referralRankingReleaseState(supportInvite.roomId), 4);
  for (const player of teamPlayers) await player.getByRole("button", { name: /Estoy listo/ }).click();
  for (const player of teamPlayers) await expect(player.locator(".game-table")).toBeVisible();
  const guestGame = await referralRankingReleaseState(supportInvite.roomId);
  assert.ok(guestGame.room.match_id);
  const teamGame = await naturalGame(teamPlayers, guestGame.room.match_id);
  assert.equal(teamGame.finished.game.rulesVersion, "argentino-2v2-v1");
  assert.equal(teamGame.finished.game.target, 15);
  for (const [seat, player] of teamPlayers.entries()) {
    const result = player === outsider
      ? (await request(player, matchBoard(guestGame.room))).ranking.mine
      : (await request(player, "/auth/ranking-guest?matchId=" + guestGame.room.match_id)).offer;
    assert.equal(result.points, seat % 2 === teamGame.finished.game.winner ? 2 : 1);
    if (player !== outsider) await player.close();
  }
  report.checks.push(
    "Soporte crea un usuario match_creator y un enlace de cuatro. Tres invitados y una cuenta sin el referido juegan hasta 15. Cada jugador recibe el puntaje de su equipo.",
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
  await expect(parent.getByLabel("Puntos al ganar", { exact: true })).toHaveValue("2");
  await expect(parent.getByLabel("Puntos al perder", { exact: true })).toHaveValue("1");
  await parent.getByLabel("Puntos para ganar").selectOption("15");
  const parentEndpoint = base + "/api/referral-portal/ranking-matches";
  const legacyKey = randomUUID();
  const legacy = await prepareLegacyReferralRankingReleaseInvitation(fixture.parent.id, legacyKey);
  await parent.route(parentEndpoint, route => route.continue({ headers: { ...route.request().headers(), "idempotency-key": legacyKey } }));
  const legacyResponse = parent.waitForResponse(response => response.url() === parentEndpoint && response.request().method() === "POST");
  await parent.getByRole("button", { name: "Crear partida y generar enlace", exact: true }).click();
  const legacyRecovered = await (await legacyResponse).json();
  assert.equal(legacyRecovered.roomId, legacy.roomId);
  assert.equal(legacyRecovered.entryFee, 100000);
  assert.equal(legacyRecovered.winPoints, undefined);
  await expect(parent.getByRole("status").filter({ hasText: "Enlace anterior recuperado" })).toBeVisible();
  await expect(parent.locator(".assigned-link")).toContainText("2 jugadores · 15 puntos · Sin flor");
  await expect(parent.locator(".assigned-link")).toContainText("Entrada: $1.000 ARS por jugador");
  await expect(parent.locator(".assigned-link")).toContainText("+2 puntos al ganar y +1 al perder");
  await expect(parent.locator(".assigned-link")).not.toContainText("Partida gratuita");
  assert.deepEqual([(await referralRankingReleaseState(legacy.roomId)).room.currency, (await referralRankingReleaseState(legacy.roomId)).room.entry_fee], ["ARS", 100000]);
  await parent.unroute(parentEndpoint);
  report.entry.legacyArsReplayPreserved = true;
  const four = parent.getByRole("radio", { name: "4 jugadores" });
  await parent.getByRole("radio", { name: "2 jugadores" }).press("ArrowRight");
  await expect(four).toBeChecked();
  await parent.getByRole("combobox", { name: "Flor", exact: true }).selectOption("with");
  await parent.getByLabel("Puntos al ganar", { exact: true }).fill("0");
  await parent.getByLabel("Puntos al perder", { exact: true }).fill("0");
  let zeroKey;
  await parent.route(parentEndpoint, async route => {
    zeroKey = route.request().headers()["idempotency-key"];
    const response = await route.fetch();
    assert.equal(response.status(), 200);
    const incomplete = await response.json();
    delete incomplete.winPoints; delete incomplete.lossPoints;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(incomplete) });
  });
  await parent.getByRole("button", { name: "Crear partida y generar enlace", exact: true }).click();
  await expect(parent.getByRole("alert")).toContainText("No pudimos confirmar los puntos de la partida");
  await expect(parent.getByLabel("Puntos al ganar", { exact: true })).toBeDisabled();
  await expect(four).toBeDisabled();
  await parent.unroute(parentEndpoint);
  const zeroResponse = parent.waitForResponse(response => response.url() === parentEndpoint && response.request().method() === "POST");
  await parent.getByRole("button", { name: "Crear partida y generar enlace", exact: true }).click();
  const zeroRetry = await zeroResponse;
  assert.equal(zeroRetry.request().headers()["idempotency-key"], zeroKey);
  assert.deepEqual(zeroRetry.request().postDataJSON(), { playerCount: 4, target: 15, flor: true, winPoints: 0, lossPoints: 0 });
  const zero = await zeroRetry.json();
  const { room: fourRoom } = await referralRankingReleaseState(zero.roomId);
  assert.deepEqual([zero.playerCount, fourRoom.player_count, fourRoom.target, fourRoom.flor], [4, 4, 15, true]);
  await parent.getByRole("radio", { name: "2 jugadores" }).check();
  await expect(parent.locator(".assigned-link")).toContainText("4 jugadores · 15 puntos · Con flor");
  report.checks.push("El administrador elige 4 jugadores con teclado. El reintento mantiene el cupo y las reglas, y el enlace conserva el resultado confirmado.");
  assert.deepEqual([zero.winPoints, zero.lossPoints, zero.rankingCurrency, zero.entryFee], [0, 0, "PLAY_CHIP", 0]);
  await expect(parent.getByText(/\+0 puntos al ganar y \+0 al perder/)).toBeVisible();
  await expect(parent.getByRole("status").filter({ hasText: "Enlace anterior recuperado" })).toHaveCount(0);
  const targeted = await request(admin, "/referrals/rankings/matches", { code: fixture.code, playerOneId: affiliateIds[0], playerTwoId: affiliateIds[1], target: 15, flor: false, winPoints: 0, lossPoints: 0 }, randomUUID());
  const targetedState = await referralRankingReleaseState(targeted.roomId);
  assert.deepEqual([targetedState.room.currency, targetedState.room.entry_fee, targetedState.room.assigned_win_points, targetedState.room.assigned_loss_points], ["PLAY_CHIP", 0, 0, 0]);
  const page = await loginPortal(creator);
  await expect(
    page.getByRole("heading", { name: "Creador de partidas", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("group", { name: "Jugadores", exact: true })).toHaveCount(0);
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
  assertPeriod((await request(page, "/referral-portal/ranking")).ranking);
  await expect(page.getByRole("region", { name: "Reglas del ranking exclusivo" })).toContainText("Guest_1234");
  await expect(page.locator(".assigned-matches")).toContainText("registrarse o iniciar sesión");
  await expect(page.locator(".assigned-matches")).toContainText("vinculadas automáticamente a " + fixture.alias);
  assertPeriod((await request(admin, "/admin/referrals/rankings/trucogold/standings")).ranking);
  await expect(page.getByLabel("Jugador 1", { exact: true })).toHaveCount(0);
  await page.getByLabel("Puntos para ganar").selectOption("15");
  const winInput = page.getByLabel("Puntos al ganar", { exact: true });
  const lossInput = page.getByLabel("Puntos al perder", { exact: true });
  await expect(winInput).toHaveValue("2");
  await expect(lossInput).toHaveValue("1");
  await winInput.fill("-1");
  await page.getByRole("button", { name: "Crear partida y generar enlace", exact: true }).click();
  assert.equal(await winInput.evaluate(input => input.validity.rangeUnderflow), true);
  await expect(winInput).toBeFocused();
  await winInput.fill("1.5");
  assert.equal(await winInput.evaluate(input => input.validity.stepMismatch), true);
  await winInput.fill("7");
  await lossInput.fill("1001");
  await page.getByRole("button", { name: "Crear partida y generar enlace", exact: true }).click();
  assert.equal(await lossInput.evaluate(input => input.validity.rangeOverflow), true);
  await expect(lossInput).toBeFocused();
  await lossInput.fill("3");
  await winInput.focus();
  await page.keyboard.press("Tab");
  await expect(lossInput).toBeFocused();
  await page.setViewportSize({ width: 320, height: 900 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: dir + "/release-free-inputs-320.png", fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  const endpoint = base + "/api/referral-portal/ranking-matches";
  let invitation, key;
  await page.route(endpoint, async (route) => {
    key = route.request().headers()["idempotency-key"];
    assert.deepEqual(route.request().postDataJSON(), {
      playerCount: 2,
      target: 15,
      flor: false,
      winPoints: 7,
      lossPoints: 3,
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
  await expect(winInput).toBeDisabled();
  await expect(lossInput).toBeDisabled();
  await expect(page.getByLabel("Puntos para ganar")).toBeDisabled();
  await page.unroute(endpoint);
  const retry = page.waitForRequest((r) => r.url() === endpoint);
  await create.click();
  const retried = await retry;
  assert.equal(retried.headers()["idempotency-key"], key);
  assert.deepEqual(retried.postDataJSON(), { playerCount: 2, target: 15, flor: false, winPoints: 7, lossPoints: 3 });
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
      stored.room.commission_bps,
    ],
    ["PLAY_CHIP", 0, fixture.code, creator.id, null],
  );
  assert.deepEqual([stored.room.assigned_win_points, stored.room.assigned_loss_points, invitation.winPoints, invitation.lossPoints], [7, 3, 7, 3]);
  await expect(page.getByText(/\+7 puntos al ganar y \+3 al perder/)).toBeVisible();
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
  assertWaitingWithoutCharge(await referralRankingReleaseState(invitation.roomId), 0);
  const pages = [], dailyBefore = [];
  const readyPath = "/rooms/" + invitation.roomId + "/ready";
  for (const [index, player] of fixture.players.slice(0, 2).entries()) {
    const p = await session(player, gameBase);
    pages.push(p);
    dailyBefore.push(await dailyPoints(p));
    await p.goto(gameBase + invitation.path);
    await expect(p.getByRole("button", { name: /Estoy listo/ })).toBeVisible({ timeout: 40000 });
    assertWaitingWithoutCharge(await referralRankingReleaseState(invitation.roomId), index + 1);
    const waiting = await request(p, "/rooms/" + invitation.roomId);
    assert.deepEqual(waiting.referralRanking, { code: fixture.code, winPoints: 7, lossPoints: 3 });
    await expect(p.getByRole("region", { name: "Puntos del ranking exclusivo", exact: true })).toContainText("7 puntos si ganás");
    await expect(p.getByRole("region", { name: "Puntos del ranking exclusivo", exact: true })).toContainText("3 puntos si perdés");
    if (index === 0) {
      const alone = await request(p, readyPath, { ready: true }, randomUUID());
      assert.equal(alone.matchId, null);
      assert.equal((await referralRankingReleaseState(invitation.roomId)).members[0].ready, true);
      await request(p, readyPath, { ready: false }, randomUUID());
      assertNoRankingActivity(await inspectReferralRankingReleasePlayers(affiliateIds));
    }
  }
  assertNoRankingActivity(await inspectReferralRankingReleasePlayers(affiliateIds));
  await pages[0].screenshot({ path: dir + "/release-free-waiting.png", fullPage: true });
  report.entry.waitingJoinWithoutFiat = true;
  const third = await session(fixture.players[2], gameBase);
  await request(third, "/rooms/" + invitation.roomId + "/join-invitation", {}, randomUUID(), 409);
  const joinKey = randomUUID();
  await request(pages[0], "/rooms/" + invitation.roomId + "/join-invitation", {}, joinKey);
  await request(pages[0], "/rooms/" + invitation.roomId + "/join-invitation", {}, joinKey);
  const expired = await request(page, "/referral-portal/ranking-matches", { target: 15, flor: false }, randomUUID());
  assert.deepEqual([expired.winPoints, expired.lossPoints], [2, 1]);
  await expireReferralRankingReleaseInvitation(expired.roomId);
  await request(third, "/rooms/" + expired.roomId + "/join-invitation", {}, randomUUID(), 409);
  const expiredState = await referralRankingReleaseState(expired.roomId);
  assert.equal(expiredState.room.status, "closed");
  assert.equal(expiredState.room.match_id, null);
  assert.equal(expiredState.members.length, 0);
  const readyKeys = [randomUUID(), randomUUID()];
  const oneReady = await request(pages[0], readyPath, { ready: true }, readyKeys[0]);
  assert.equal(oneReady.matchId, null);
  let firstReadyState = await referralRankingReleaseState(invitation.roomId);
  assert.deepEqual(firstReadyState.members.map(member => member.ready), [true, false]);
  assert.deepEqual([firstReadyState.entries.length, firstReadyState.premium.length], [0, 0]);
  const started = await request(pages[1], readyPath, { ready: true }, readyKeys[1]);
  assert.ok(started.matchId);
  const replay = await request(pages[1], readyPath, { ready: true }, readyKeys[1]);
  assert.equal(replay.matchId, started.matchId);
  assertNoRankingActivity(await inspectReferralRankingReleasePlayers(affiliateIds), 1);
  assertMoneyUnchanged(initialPlayers, await inspectReferralRankingReleasePlayers(affiliateIds));
  report.entry.readyWithoutFiat = true;
  report.entry.startWithoutFiat = true;
  report.entry.defaultAndZeroPoints = true;
  report.entry.immutableRetry = true;
  report.entry.expiryAndCapacityPreserved = true;
  report.checks.push("Ranking gratuito sin perfil bancario, depósitos ni ARS. Se verifican 2/1, 0/0 y 7/3 puntos, foco, rango, 320 px, reintento, cupo, expiración y roles.");
  await expect
    .poll(
      async () =>
        (await referralRankingReleaseState(invitation.roomId)).room.match_id,
    )
    .toBeTruthy();
  stored = await referralRankingReleaseState(invitation.roomId);
  assert.deepEqual(
    stored.entries.map((e) => Number(e.stake_minor)),
    [],
  );
  assert.deepEqual(
    stored.premium.map((p) => p.commission_bps),
    [],
  );
  for (const p of pages) await expect(p.locator(".game-table")).toBeVisible();
  await pages[0].screenshot({
    path: dir + "/release-real-game.png",
    fullPage: true,
  });
  const played = await naturalGame(pages, stored.room.match_id);
  assert.deepEqual(played.finished.referralRanking, { code: fixture.code, winPoints: 7, lossPoints: 3 });
  report.game = {
    commands: played.commands,
    plays: played.plays,
    hands: played.hands,
    scores: played.finished.game.scores,
    finishReason: played.finished.game.finishReason,
  };
  const matchPeriod = expectedPeriod(stored.room.match_started_at);
  const scorePath = matchBoard(stored.room);
  const winner = played.finished.game.winner;
  assert.ok(winner === 0 || winner === 1);
  for (let index = 0; index < pages.length; index++) {
    const board = await request(pages[index], scorePath);
    assertPeriod(board.ranking, matchPeriod);
    assert.equal(board.ranking.mine.points, index === winner ? 7 : 3);
    assert.equal(board.ranking.mine.played, 1);
  }
  const normalizedDates = [launchDay, "2026-12-13", "2026-12-19"];
  const current = expectedPeriod(Date.now());
  const futureWeek = argentinaDay(current.weekEndsAt);
  for (const [actor, path] of [
    [pages[0], "/referrals/ranking"],
    [admin, "/admin/referrals/rankings/trucogold/standings"],
  ]) {
    assertPeriod((await request(actor, path)).ranking);
    for (const week of normalizedDates) {
      assertPeriod((await request(actor, path + "?week=" + week)).ranking, launch);
    }
    for (const week of ["2026-12-11", futureWeek]) {
      await request(actor, path + "?week=" + week, undefined, undefined, 400);
    }
  }
  report.calendar = {
    ...launch, firstPeriodVerified: true, normalizedDates,
    current, matchPeriod, futureWeek,
    prelaunchRejected: true, futurePeriodRejected: true,
    observedVia: ["affiliate", "portal-match-creator", "general-admin"],
  };
  report.checks.push("El ranking distingue la semana vigente, la inaugural y la de la partida. Rechaza fechas anteriores al lanzamiento y períodos futuros.");
  stored = await referralRankingReleaseState(invitation.roomId);
  assert.deepEqual(stored.credits, []);
  report.checks.push(
    "Dos afiliados nuevos sin finanzas juegan gratis con comandos legales hasta15: exclusivo ganador7/perdedor3; sin movimientos de fichas/ARS ni puntos diarios",
  );
  assert.ok(played.lastCommand);
  await request(pages[played.lastCommand.index], "/matches/" + stored.room.match_id + "/commands", played.lastCommand.command);
  for (const [index, p] of pages.entries()) {
    assert.deepEqual(await dailyPoints(p), dailyBefore[index]);
    assert.equal((await request(p, "/ranking/daily/matches/" + stored.room.match_id)).result, null);
    assert.equal((await request(p, scorePath)).ranking.mine.points, index === winner ? 7 : 3);
  }
  const cancelled = await request(page, "/referral-portal/ranking-matches", { target: 15, flor: false, winPoints: 999, lossPoints: 888 }, randomUUID());
  for (const p of pages) await request(p, "/rooms/" + cancelled.roomId + "/join-invitation", {}, randomUUID());
  await request(pages[0], "/rooms/" + cancelled.roomId + "/ready", { ready: true }, randomUUID());
  const cancelStart = await request(pages[1], "/rooms/" + cancelled.roomId + "/ready", { ready: true }, randomUUID());
  await cancelReferralRankingReleaseMatch(cancelStart.matchId);
  assert.equal((await request(pages[0], "/matches/" + cancelStart.matchId)).status, "cancelled");
  for (const [index, p] of pages.entries()) {
    const afterCancel = (await request(p, scorePath)).ranking;
    assert.equal(afterCancel.mine.points, index === winner ? 7 : 3);
    assert.equal(afterCancel.mine.played, 1);
    assert.deepEqual(await dailyPoints(p), dailyBefore[index]);
  }
  assertNoRankingActivity(await inspectReferralRankingReleasePlayers(affiliateIds), 2);
  assertMoneyUnchanged(initialPlayers, await inspectReferralRankingReleasePlayers(affiliateIds));
  report.entry.noMoneyMovements = true;
  report.game.winPoints = stored.room.assigned_win_points;
  report.game.lossPoints = stored.room.assigned_loss_points;
  report.game.exclusiveOnly = true;
  report.game.replayAndCancellationWithoutExtraPoints = true;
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
  const playerDate = winPage.getByLabel("Período a consultar", { exact: true });
  await expect(playerDate).toHaveAttribute("min", launchDay);
  const active = expectedPeriod(Date.now());
  await assertCalendar(winPage, active);
  if (active.weekStartsAt !== matchPeriod.weekStartsAt)
    await playerDate.fill(argentinaDay(matchPeriod.weekStartsAt));
  await expect(
    winPage.locator(".exclusive-ranking-list li").filter({ hasText: "· Vos" }),
  ).toContainText("7 pts");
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
  await playerDate.fill("2026-12-19");
  await assertCalendar(winPage, launch);
  await winPage.getByRole("button", { name: "Período actual", exact: true }).click();
  await assertCalendar(winPage, expectedPeriod(Date.now()));
  await admin.setViewportSize({ width: 1440, height: 1000 });
  await admin
    .getByRole("button", { name: "Ver posiciones de trucogold", exact: true })
    .click();
  const periodDate = admin.getByLabel("Fecha del período a consultar");
  const standings = admin.getByRole("region", { name: "Clasificación del período de trucogold" });
  await expect(periodDate).toHaveAttribute("min", launchDay);
  const adminPeriod = expectedPeriod(Date.now());
  await assertCalendar(admin, adminPeriod, true);
  if (adminPeriod.weekStartsAt !== matchPeriod.weekStartsAt)
    await periodDate.fill(argentinaDay(matchPeriod.weekStartsAt));
  await expect(standings).toContainText(fixture.players[winner].name);
  await admin.locator(".referral-ranking-standings").screenshot({ path: dir + "/release-period-admin.png" });
  await periodDate.fill("2026-12-19");
  await assertCalendar(admin, launch, true);
  const prelaunch = admin.waitForResponse(response => response.url().includes("/standings?") && response.url().includes("week=2026-12-11"));
  await periodDate.fill("2026-12-11");
  assert.equal((await prelaunch).status(), 400);
  await expect(admin.getByRole("alert").filter({ hasText: /./ })).toBeVisible();
  await expect(periodDate).toHaveAttribute("min", launchDay);
  await admin.getByRole("button", { name: "Consultar período actual", exact: true }).click();
  await expect(periodDate).toHaveValue("");
  const restored = expectedPeriod(Date.now());
  await assertCalendar(admin, restored, true);
  if (restored.weekStartsAt === matchPeriod.weekStartsAt)
    await expect(standings).toContainText(fixture.players[winner].name);
  report.checks.push(
    "Hero original con imagen editable y50.000semanales, posiciones reales, teclado, móvil320 e historial semanal general",
  );
  await verifyAlfLinks(support, parent, page, fixture.parent.id);
  await page
    .getByRole("navigation", {
      name: "Tipo de partida del referido",
      exact: true,
    })
    .getByRole("button", { name: "Crear partida gratis", exact: true })
    .click();
  await expect(page.getByRole("radio", { name: /ALF/ })).toHaveCount(0);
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
  await request(outsider, "/rooms/" + free.roomId + "/join-invitation", {}, randomUUID(), 403);
  await request(third, "/rooms/" + free.roomId + "/join-invitation", {}, randomUUID());
  assert.equal((await referralRankingReleaseState(free.roomId)).members.length, 1);
  assertNoRankingActivity(await inspectReferralRankingReleasePlayers([fixture.players[2].id]));
  report.entry.freeWaitingWithoutFiat = true;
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
}
try {
  await verifyRelease();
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
