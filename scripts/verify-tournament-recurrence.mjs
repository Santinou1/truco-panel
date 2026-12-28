import assert from "node:assert/strict";
import { expect } from "@playwright/test";

export async function verifyTournamentRecurrence(page, base, dir, checks) {
  const endpoint = base + "/api/admin/tournaments";
  const button = name => page.getByRole("button", { name, exact: true });
  const toggle = page.getByRole("checkbox", { name: "Repetir automáticamente" });
  const days = page.getByRole("spinbutton", { name: "Repetir cada cuántos días" });
  const capacity = page.getByRole("combobox", { name: "Participantes" });
  const bots = page.getByRole("spinbutton", { name: "Bots de simulación" });
  const detail = page.locator(".tournament-management");
  const description = page.getByRole("textbox", { name: "Descripción", exact: true });
  const preview = page.getByRole("region", { name: "Vista previa" });
  const title = "¡Torneo especial de La Pulpería!";
  const markdown = `🏆 **${title}**\n🪙 Inscripción: 5.000 patacones reales.\n💰 Premio: 40.000 patacones reales.`;

  async function post(path, action) {
    const pending = page.waitForResponse(r => r.url() === endpoint + path && r.request().method() === "POST");
    await button(action).click();
    const response = await pending;
    assert.equal(response.status(), 200);
    assert.ok(response.request().headers()["idempotency-key"]);
    return response.json();
  }

  async function capture(locator, name) {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name);
    await locator.screenshot({ path: `${dir}/${name}.png` });
  }

  await page.getByRole("button", { name: /Torneos/ }).click();
  await page.getByRole("button", { name: /Crear torneo/ }).click();
  await expect(toggle).toHaveCount(0);
  await expect(capacity).toHaveValue("16");
  await expect(capacity.locator("option")).toHaveText(["4 jugadores", "8 jugadores", "16 jugadores", "32 jugadores"]);
  await capacity.press("Home");
  await expect(capacity).toHaveValue("4");
  await page.getByLabel("Nombre", { exact: true }).fill("Copa diaria");
  await page.keyboard.press("Tab");
  await expect(description).toBeFocused();
  await expect(description).toHaveAttribute("maxlength", "1500");
  await description.fill("x".repeat(1501));
  await expect(description).toHaveValue("x".repeat(1500));
  await expect(page.locator("#tournament-description-count")).toHaveText("1500/1500");
  await expect(preview.locator("p")).toBeVisible();
  assert.ok(await preview.evaluate(el => el.scrollWidth <= el.clientWidth));
  await description.fill(markdown);
  await expect(preview.locator("strong")).toHaveText(title);
  await expect(preview).toContainText("💰 Premio: 40.000 patacones reales.");
  await page.getByLabel("Premio total en pesos (ARS)").fill("0");
  const mode = page.getByLabel("Inicio");
  await expect(mode.locator("option:checked")).toHaveText("Al completar 4 cupos");
  await mode.selectOption("scheduled");
  await expect(page.locator(".tournament-editor")).toContainText("Con 4 inscriptos arranca");
  await expect(toggle).not.toBeChecked();
  await toggle.focus();
  await page.keyboard.press("Space");
  await expect(days).toHaveValue("1");
  await mode.selectOption("when_full");
  await expect(toggle).toHaveCount(0);
  await mode.selectOption("scheduled");
  await expect(toggle).not.toBeChecked();
  const startsAt = await page.evaluate(() => {
    const d = new Date(Date.now() + 48 * 3600000);
    d.setHours(21, 30, 0, 0);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  await page.getByLabel("Fecha y hora local").fill(startsAt);
  await toggle.check();
  for (const invalid of ["", "0", "2.5", "366"]) {
    await days.fill(invalid);
    assert.equal(await days.evaluate(input => input.validity.valid), false);
  }
  await days.fill("7");
  await expect(page.locator("#tournament-repeat-preview")).toContainText("Cada 7 días");
  await capture(page.locator(".tournament-editor"), "editor");
  const draft = await post("", "Guardar borrador");
  assert.equal(draft.description, markdown);
  await expect(detail.getByText(title, { exact: true })).toBeVisible();
  assert.equal(draft.capacity, 4);
  assert.equal(draft.repeatEveryDays, 7);
  assert.equal(draft.recurrenceActive, false);
  await expect(detail).toContainText("0/4 inscriptos");
  await expect(detail).toContainText("Cada 7 días · Se activa al publicar");
  checks.push("Cupos de 4, 8, 16 y 32 con 16 inicial. Teclado, límites del intervalo y borrador semanal de cuatro.");

  await button("Editar borrador").click();
  await expect(capacity).toHaveValue("4");
  await expect(days).toHaveValue("7");
  await expect(description).toHaveValue(markdown);
  const updated = markdown + "\n\n*¡Demostrá tu habilidad en el truco!* 🃏";
  await description.fill(updated);
  await expect(preview.locator("em")).toHaveText("¡Demostrá tu habilidad en el truco!");
  await days.fill("1");
  await page.setViewportSize({ width: 320, height: 850 });
  await capture(page.locator(".tournament-editor"), "editor-320");
  const edited = await post(`/${draft.id}/edit`, "Guardar borrador");
  assert.equal(edited.description, updated);
  await expect(detail.locator("em")).toHaveText("¡Demostrá tu habilidad en el truco!");
  assert.equal(edited.capacity, 4);
  assert.equal(edited.repeatEveryDays, 1);
  await expect(detail).toContainText("Todos los días · Se activa al publicar");
  await button("Duplicar").click();
  await expect(capacity).toHaveValue("4");
  await expect(description).toHaveValue(updated);
  await expect(toggle).not.toBeChecked();
  await button("Cerrar formulario").click();
  const published = await post(`/${draft.id}/publish`, "Publicar torneo");
  assert.equal(published.description, updated);
  await expect(detail.getByText(title, { exact: true })).toBeVisible();
  checks.push("Markdown en vista previa y detalle. Teclado, límite y texto original al guardar, editar, duplicar y publicar.");
  assert.equal(published.capacity, 4);
  await expect(page.locator('.tournament-list [aria-pressed="true"]')).toContainText("0/4");
  assert.equal(published.recurrenceActive, true);
  assert.ok(published.nextOccurrenceAt);
  await expect(detail).toContainText("Todos los días · Repetición activa");
  await expect(detail).toContainText("Próxima fecha por publicar");
  await capture(detail, "serie-320");
  checks.push("Edición diaria, copia sin repetición, publicación y detalle en móvil.");

  await detail.getByText("Cancelar torneo", { exact: true }).click();
  await detail.getByLabel("Motivo").fill("Cancelar únicamente la edición de prueba");
  const cancelled = await post(`/${draft.id}/cancel`, "Confirmar cancelación");
  assert.equal(cancelled.recurrenceActive, true);
  await detail.getByText("Detener repetición", { exact: true }).click();
  const stopped = await post(`/${draft.id}/stop-recurrence`, "Confirmar detención");
  assert.equal(stopped.recurrenceActive, false);
  assert.equal(stopped.nextOccurrenceAt, null);
  await expect(detail.locator(".tournament-repeat")).toHaveText("Repetición detenida");
  await expect(button("Confirmar detención")).toHaveCount(0);
  checks.push("Cancelar una edición conserva la serie. La detención confirmada quita la próxima fecha.");

  await button("Duplicar").click();
  await mode.selectOption("when_full");
  await capacity.selectOption("8");
  await bots.fill("8");
  await capacity.selectOption("4");
  await expect(bots).toHaveAttribute("max", "4");
  await expect(bots).toHaveValue("4");
  await expect(page.locator("#bot-help")).toContainText("4 bots y 0 lugares para personas");
  const copy = await post("", "Guardar borrador");
  assert.equal(copy.capacity, 4);
  assert.equal(copy.botCount, 4);
  assert.equal(copy.repeatEveryDays, null);
  await expect(detail).toContainText("Empieza al completar 4 cupos");
  const simulation = await post(`/${copy.id}/publish`, "Publicar torneo");
  assert.equal(simulation.status, "running");
  assert.deepEqual(simulation.games.map(game => game.round), [3, 3, 4]);
  await detail.getByText("Participantes y cuadro", { exact: true }).click();
  await expect(detail.getByText(/^Semifinal ·/)).toHaveCount(2);
  await expect(detail.getByText(/^Final ·/)).toBeVisible();
  await capture(detail, "cuadro-4-320");
  await detail.getByText("Cancelar torneo", { exact: true }).click();
  await detail.getByLabel("Motivo").fill("Fin de la simulación de cuatro");
  await post(`/${copy.id}/cancel`, "Confirmar cancelación");
  checks.push("Copia al completar cuatro cupos, máximo de bots y cuadro con dos semifinales y una final a 320 px.");
}
