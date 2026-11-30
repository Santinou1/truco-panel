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
    await page.clock.install();
    const submit = page.getByRole('button', { name: 'Entrar al panel' });
    await page.getByLabel('Email', { exact: true }).fill(email);
    for (const remaining of [2, 1, 0]) {
      await page.getByLabel('Contraseña', { exact: true }).fill('Incorrecta123!');
      const response = page.waitForResponse(response => response.url().endsWith('/api/auth/login'));
      await submit.click();
      assert.equal((await response).status(), remaining ? 401 : 429);
      await expect(page.getByLabel('Contraseña', { exact: true })).toHaveValue('');
      if (remaining) await expect(page.getByRole('status')).toContainText(remaining === 1 ? 'queda 1 intento' : 'quedan 2 intentos');
    }
    await expect(submit).toBeDisabled();
    await expect(page.getByRole('status')).toContainText('Acceso temporalmente bloqueado');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: dir + '/bloqueo-mobile.png', fullPage: true });

    // Advancing the client clock only enables the form; the server still rejects the request.
    await page.clock.fastForward(901000);
    await expect(submit).toBeEnabled();
    await page.getByLabel('Contraseña', { exact: true }).fill('Incorrecta123!');
    const stillBlocked = page.waitForResponse(response => response.url().endsWith('/api/auth/login'));
    await submit.click();
    assert.equal((await stillBlocked).status(), 429);
    await expect(submit).toBeDisabled();

    await page.reload();
    await page.getByLabel('Email', { exact: true }).fill(email.toUpperCase());
    await page.getByLabel('Contraseña', { exact: true }).fill('Incorrecta123!');
    const afterReload = page.waitForResponse(response => response.url().endsWith('/api/auth/login'));
    await submit.click();
    assert.equal((await afterReload).status(), 429);
    await expect(submit).toBeDisabled();
    await expect(page.getByRole('status')).toContainText('Acceso temporalmente bloqueado');
    assert.deepEqual(errors, []);
    const report = { status: 'passed', scope: 'Panel + API y PostgreSQL reales; correo simulado, dirección inexistente',
      checks: ['Tres fallos y contraseña borrada', 'Intentos restantes', 'Bloqueo y espera accesibles a 320px',
        'Vencimiento visual habilita formulario', 'Adelantar reloj o recargar no elimina bloqueo del servidor'] };
    await writeFile(dir + '/verification.json', JSON.stringify(report, null, 2));
    return report;
  } finally {
    await context.close();
  }
}
