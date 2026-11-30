import { expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';

export async function verifyLoginLimit(browser, base) {
  const dir = 'docs/evidence/072-limite-login-panel';
  await mkdir(dir, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 320, height: 844 } });
  const page = await context.newPage(), email = `limite-${randomUUID()}@example.test`;
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(base);
    const submit = page.getByRole('button', { name: 'Entrar al panel' });
    const genericMessage = 'No se pudo iniciar sesión.';
    async function expectGeneric() {
      await expect(page.getByRole('alert')).toContainText(genericMessage);
      await expect(page.getByLabel('Contraseña', { exact: true })).toHaveValue('');
      await expect(submit).toBeEnabled();
      assert.doesNotMatch(await page.locator('body').innerText(), /Alcanzaste|límite|intentos|minutos|Esperá|reintent|timeout|No pudimos conectar|private-diagnostic/i);
    }
    await page.getByLabel('Email', { exact: true }).fill(email);
    for (const expected of [401, 401, 429, 429]) {
      await page.getByLabel('Contraseña', { exact: true }).fill('Incorrecta123!');
      const response = page.waitForResponse(response => response.url().endsWith('/api/auth/login'));
      await submit.click();
      assert.equal((await response).status(), expected);
      await expectGeneric();
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: dir + '/bloqueo-mobile.png', fullPage: true });
    await page.reload();
    await page.getByLabel('Email', { exact: true }).fill(email.toUpperCase());
    await page.getByLabel('Contraseña', { exact: true }).fill('Incorrecta123!');
    const afterReload = page.waitForResponse(response => response.url().endsWith('/api/auth/login'));
    await submit.click();
    assert.equal((await afterReload).status(), 429);
    await expectGeneric();
    for (const status of [401, 429, 500, 502, 504]) {
      await page.route('**/api/auth/login', route => route.fulfill({
        status, contentType: 'application/json', body: JSON.stringify({ message: 'private-diagnostic: timeout o bloqueo', retryAfterSeconds: 900, attemptsRemaining: 1 }),
      }));
      await page.getByLabel('Contraseña', { exact: true }).fill('Incorrecta123!');
      const response = page.waitForResponse(response => response.url().endsWith('/api/auth/login'));
      await submit.click();
      assert.equal((await response).status(), status);
      await expectGeneric();
      await page.unroute('**/api/auth/login');
    }
    for (const reason of ['timedout', 'connectionrefused']) {
      await page.route('**/api/auth/login', route => route.abort(reason));
      await page.getByLabel('Contraseña', { exact: true }).fill('Incorrecta123!');
      const failed = page.waitForEvent('requestfailed', request => request.url().endsWith('/api/auth/login'));
      await submit.click();
      await failed;
      await expectGeneric();
      await page.unroute('**/api/auth/login');
    }
    assert.deepEqual(errors, []);
    const report = { status: 'passed', scope: 'Panel + API y PostgreSQL reales; correo simulado, dirección inexistente',
      checks: ['API real: tres fallos bloquean y la cuarta solicitud sigue rechazada', 'Mensaje único para credenciales y bloqueo, también después de recargar',
        'Sin intentos restantes, política, cuenta regresiva ni motivo técnico a 320px', 'Errores 5xx, red y timeout simulados muestran el mismo mensaje', 'Contraseña borrada y formulario con el mismo estado tras cualquier fallo'] };
    await writeFile(dir + '/verification.json', JSON.stringify(report, null, 2));
    return report;
  } finally {
    await context.close();
  }
}
