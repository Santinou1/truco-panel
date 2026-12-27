import assert from "node:assert/strict";
import { expect } from "@playwright/test";

export async function verifyTournamentRecurrence(page, base, dir, checks) {
  const endpoint = base + "/api/admin/tournaments";
  const button = name => page.getByRole("button", { name, exact: true });
  const toggle = page.getByRole("checkbox", { name: "Repetir automáticamente" });
  const days = page.getByRole("spinbutton", { name: "Repetir cada cuántos días" });
  const detail = page.locator(".tournament-management");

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
  await page.getByLabel("Nombre", { exact: true }).fill("Copa diaria");
  await page.getByLabel("Premio total en pesos (ARS)").fill("0");
  const mode = page.getByLabel("Inicio");
  await mode.selectOption("scheduled");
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
  assert.equal(draft.repeatEveryDays, 7);
  assert.equal(draft.recurrenceActive, false);
  await expect(detail).toContainText("Cada 7 días · Se activa al publicar");
  checks.push("Solo programados, teclado, límites del intervalo y borrador semanal.");

  await button("Editar borrador").click();
  await expect(days).toHaveValue("7");
  await days.fill("1");
  await page.setViewportSize({ width: 320, height: 850 });
  await capture(page.locator(".tournament-editor"), "editor-320");
  const edited = await post(`/${draft.id}/edit`, "Guardar borrador");
  assert.equal(edited.repeatEveryDays, 1);
  await expect(detail).toContainText("Todos los días · Se activa al publicar");
  await button("Duplicar").click();
  await expect(toggle).not.toBeChecked();
  await button("Cerrar formulario").click();
  const published = await post(`/${draft.id}/publish`, "Publicar torneo");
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
}
