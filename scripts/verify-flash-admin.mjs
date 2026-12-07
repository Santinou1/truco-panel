import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { expect as baseExpect } from "@playwright/test";
import { prepareFlashAdminPlayers } from "./browser-mail-fixture.mjs";

const expect = baseExpect.configure({ timeout: 15000 });
const factors = [15000, 20000, 30000, 50000, 100000];
const endpoint = "/api/admin/flash";
const percent = (value) =>
  (value / 100).toLocaleString("es-AR", {
    useGrouping: false,
    maximumFractionDigits: 2,
  });
export async function verifyFlashAdmin(browser, base) {
  const dir = "docs/specs/001-truco-flash-admin/evidence";
  await mkdir(dir, { recursive: true });
  const fixture = await prepareFlashAdminPlayers();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const regular = await browser.newContext();
  const anonymous = await browser.newContext();
  const contexts = [context, regular, anonymous];
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await context.addCookies([
    {
      name: "pulperia_session",
      value: fixture.admin.token,
      url: base,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  await regular.addCookies([
    {
      name: "pulperia_session",
      value: fixture.players[0].token,
      url: base,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  const report = {
    checkedAt: new Date().toISOString(),
    scope:
      "React panel → HTTP/cookie/CSRF → Nest API3004 → PostgreSQL pulperia_panel_browser_flash_test reales; identidades y sesiones de fixture verificadas, correo/Cresium sustituidos; sin OAuth ni pagos externos reales",
    checks: [],
    errors,
  };
  const get = async () => {
    const response = await context.request.get(base + endpoint);
    assert.equal(response.status(), 200);
    assert.equal(response.headers()["cache-control"], "no-store");
    return response.json();
  };
  const post = (body, key = randomUUID()) =>
    context.request.post(base + endpoint + "/settings", {
      headers: { "X-Requested-With": "LaPulperia", "Idempotency-Key": key },
      data: body,
    });
  const input = (factor) =>
    page.getByRole("textbox", {
      name: `Probabilidad ×${factor / 10000} (%)`,
      exact: true,
    });
  const selected = () =>
    page.getByRole("list", {
      name: "Usuarios que no se enfrentarán entre sí",
      exact: true,
    });
  async function edit(values) {
    for (const [index, value] of values.entries())
      await input(factors[index]).fill(percent(value));
  }
  async function enter() {
    await page
      .getByRole("button", { name: "Truco Flash", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Truco Flash", exact: true }),
    ).toBeVisible();
    await expect(input(15000)).toBeVisible();
  }
  async function add(player) {
    const search = page.getByRole("searchbox", {
      name: "Buscar usuario para agregar",
      exact: true,
    });
    await search.fill(player.username);
    await page
      .getByRole("button", {
        name: `Agregar a ${player.displayName} a la lista`,
        exact: true,
      })
      .click();
    await expect(search).toBeFocused();
    await expect(selected()).toContainText(player.displayName);
  }
  async function capture(name) {
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
      name + ": no horizontal overflow",
    );
    await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
  }
  try {
    assert.equal((await anonymous.request.get(base + endpoint)).status(), 401);
    assert.equal((await regular.request.get(base + endpoint)).status(), 403);
    await page.goto(base + "/");
    await enter();
    const initial = await get();
    assert.equal(initial.overview.scope.companyId, "42");
    assert.equal(initial.overview.scope.environment, "sandbox");
    assert.ok(initial.overview.financials);
    for (const value of Object.values(initial.overview.financials))
      assert.equal(typeof value, "string");
    await expect(
      page.getByText(
        "Diferencia entre entradas y premios (antes de otros costos)",
        { exact: true },
      ),
    ).toBeVisible();
    report.checks.push(
      "Endpoint real401 sin sesión y403 con usuario común; panel superadmin carga métricas y liquidaciones del proveedor sandbox42 sin llamar al banco",
    );

    const next =
      initial.settings.probabilities.find((row) => row.multiplierBps === 15000)
        .probabilityBps === 4925
        ? [5000, 2500, 1800, 600, 100]
        : [4925, 2575, 1800, 600, 100];
    await edit(next);
    await add(fixture.players[0]);
    await add(fixture.players[1]);
    // Invalid totals are rejected locally without losing either selected player.
    await input(15000).fill("1,005");
    await expect(
      page.getByRole("button", { name: "Guardar cambios", exact: true }),
    ).toBeDisabled();
    await expect(selected().locator("li")).toHaveCount(
      initial.settings.restrictedPlayers.filter(
        (player) =>
          !fixture.players
            .slice(0, 2)
            .some((current) => current.userId === player.userId),
      ).length + 2,
    );
    await input(15000).fill(percent(next[0]));
    const [savedResponse] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          response.url() === base + endpoint + "/settings",
      ),
      page
        .getByRole("button", { name: "Guardar cambios", exact: true })
        .click(),
    ]);
    assert.equal(savedResponse.status(), 200);
    const saved = await savedResponse.json();
    assert.deepEqual(
      saved.probabilities.map((row) => row.probabilityBps),
      next,
    );
    assert.ok(
      saved.restrictedPlayers.some(
        (player) => player.userId === fixture.players[0].userId,
      ),
    );
    assert.ok(
      saved.restrictedPlayers.some(
        (player) => player.userId === fixture.players[1].userId,
      ),
    );
    await expect(
      page.getByRole("status").filter({ hasText: "Cambios guardados" }),
    ).toBeVisible();
    await expect(page.locator("[data-flash-settings-version]")).toHaveAttribute(
      "data-flash-settings-version",
      String(saved.version),
    );
    await capture("01-flash-admin-desktop");
    await page.reload();
    await enter();
    await expect(input(15000)).toHaveValue(percent(next[0]));
    await expect(selected()).toContainText(fixture.players[0].displayName);
    report.checks.push(
      "UI busca cuentas verificadas reales por nombre y guarda porcentajes con dos decimales junto a la lista en una transacción; un total inválido no guarda; recarga conserva configuración",
    );

    const concurrentDraft = [4725, 2775, 1800, 600, 100];
    await edit(concurrentDraft);
    await add(fixture.players[2]);
    const beforeConflict = await get();
    const changed = await post({
      expectedVersion: beforeConflict.settings.version,
      probabilities: factors.map((multiplierBps, index) => ({
        multiplierBps,
        probabilityBps: [5000, 2500, 1800, 600, 100][index],
      })),
      restrictedUserIds: [fixture.players[2].userId],
    });
    assert.equal(changed.status(), 200);
    const other = await changed.json();
    const [conflict] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url() === base + endpoint + "/settings" &&
          response.status() === 409,
      ),
      page
        .getByRole("button", { name: "Guardar cambios", exact: true })
        .click(),
    ]);
    assert.equal(conflict.status(), 409);
    await expect(page.getByRole("alert")).toContainText(
      "Conservamos tu borrador",
    );
    await expect(input(15000)).toHaveValue("47,25");
    await expect(selected()).toContainText(fixture.players[0].displayName);
    await page
      .getByRole("button", { name: "Actualizar resumen", exact: true })
      .click();
    await expect(
      page.getByRole("status").filter({ hasText: "Resumen actualizado" }),
    ).toBeVisible();
    await expect(input(15000)).toHaveValue("47,25");
    await expect(
      page.getByRole("button", { name: "Guardar cambios", exact: true }),
    ).toBeDisabled();
    await capture("02-conflicto-con-borrador");
    await page
      .getByRole("button", {
        name: "Descartar borrador y recargar",
        exact: true,
      })
      .click();
    await expect(page.locator("[data-flash-settings-version]")).toHaveAttribute(
      "data-flash-settings-version",
      String(other.version),
    );
    await expect(input(15000)).toHaveValue("50");
    await expect(selected().locator("li")).toHaveCount(1);
    await expect(selected()).toContainText(fixture.players[2].displayName);
    report.checks.push(
      "CAS409 real tras otro guardado preserva porcentajes/lista; Actualizar resumen no pisa el borrador; solo Descartar borrador y recargar carga la versión nueva",
    );

    await edit([0, 0, 10000, 0, 0]);
    await add(fixture.players[0]);
    const beforeRetry = await get();
    const auditsBefore = await fixture.auditCount();
    const attempts = [];
    let committed;
    const url = base + endpoint + "/settings";
    await page.route(url, async (route) => {
      attempts.push({
        key: route.request().headers()["idempotency-key"],
        body: route.request().postDataJSON(),
      });
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      if (attempts.length === 1) {
        committed = await response.json();
        await route.abort("failed");
      } else await route.fulfill({ response });
    });
    await page
      .getByRole("button", { name: "Guardar cambios", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText(
      "No pudimos confirmar el guardado",
    );
    await expect(input(30000)).toHaveValue("100");
    await expect(input(30000)).toBeDisabled();
    assert.equal(
      (await get()).settings.version,
      beforeRetry.settings.version + 1,
    );
    assert.equal(await fixture.auditCount(), auditsBefore + 1);
    await page
      .getByRole("button", { name: "Reintentar guardado", exact: true })
      .click();
    await expect(
      page.getByRole("status").filter({ hasText: "Cambios guardados" }),
    ).toBeVisible();
    await page.unroute(url);
    assert.equal(attempts.length, 2);
    assert.match(
      attempts[0].key,
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    assert.deepEqual(attempts[1], attempts[0]);
    assert.equal((await get()).settings.version, committed.version);
    assert.equal(await fixture.auditCount(), auditsBefore + 1);
    await expect(input(30000)).toBeEnabled();
    await expect(input(15000)).toHaveValue("0");
    report.checks.push(
      "Respuesta perdida después de commit real: el reintento usa exactamente la misma clave/body y devuelve el resultado guardado; versión y auditoría suben una vez; cero desactiva factores y ×3 puede quedar en100% sin límites extra",
    );

    for (const viewport of [
      { width: 390, height: 844 },
      { width: 320, height: 850 },
    ]) {
      await page.setViewportSize(viewport);
      await capture(`03-flash-admin-${viewport.width}`);
      await expect(
        page.getByRole("button", { name: "Guardar cambios", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", {
          name: `Quitar a ${fixture.players[0].displayName} de la lista`,
          exact: true,
        }),
      ).toBeVisible();
    }
    report.checks.push(
      "Panel y lista legibles a390/320px sin desborde horizontal; botones Guardar/Quitar y entradas accesibles",
    );
    await fixture.revoke();
    const [denied] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url() === base + endpoint && response.status() === 403,
      ),
      page
        .getByRole("button", { name: "Actualizar resumen", exact: true })
        .click(),
    ]);
    assert.equal(denied.status(), 403);
    await expect(
      page.getByRole("heading", { name: "Este panel es privado", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Truco Flash", exact: true }),
    ).toHaveCount(0);
    assert.equal(
      (
        await context.request.post(url, {
          headers: {
            "X-Requested-With": "LaPulperia",
            "Idempotency-Key": randomUUID(),
          },
          data: attempts[0].body,
        })
      ).status(),
      403,
    );
    report.checks.push(
      "Revocación de rol real en DB aislada devuelve403, cierra la sección y rechaza nuevos guardados",
    );
    assert.deepEqual(errors, []);
    report.status = "passed";
  } catch (error) {
    report.status = "failed";
    report.error = error.message;
    await page
      .screenshot({ path: dir + "/failure.png", fullPage: true })
      .catch(() => {});
    throw error;
  } finally {
    await writeFile(
      dir + "/browser-report.json",
      JSON.stringify(report, null, 2),
    );
    await Promise.all(contexts.map((value) => value.close()));
    console.log(JSON.stringify(report, null, 2));
  }
}
