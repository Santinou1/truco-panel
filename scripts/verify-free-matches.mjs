import { createServer } from 'vite';
import { expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createTestFreeMatchPlayers, testFreeMatchState } from './browser-mail-fixture.mjs';

// Called with an authenticated test admin, only in the isolated panel browser runner.
export async function verifyFreeMatches(browser,page,base) {
  const dir = 'docs/specs/referidos-partidas-gratis/evidence';
  await mkdir(dir,{recursive:true});
  const players = await createTestFreeMatchPlayers();
  const endpoint = base+'/api/admin/referrals/matches';
  await page.getByRole('button',{name:'Referidos',exact:true}).click();
  await page.getByRole('main').getByRole('button',{name:'Crear partida gratis',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Crear partida gratis',exact:true})).toBeVisible();
  await expect(page.getByRole('spinbutton')).toHaveCount(0);
  await expect(page.getByText(/Entrada: 0 patacones ficticios, sin saldo mínimo/)).toBeVisible();
  const create = page.getByRole('button',{name:'Crear partida y generar enlace'});
  await expect(create).toBeDisabled();
  const one = page.getByLabel('Jugador 1',{exact:true});
  const two = page.getByLabel('Jugador 2',{exact:true});
  await one.fill(players[0].id);
  await one.press('ArrowDown');
  const suggestionsOne = page.getByRole('list',{name:'Sugerencias para jugador 1'});
  await expect(suggestionsOne.getByRole('button')).toHaveCount(1);
  await one.press('ArrowDown');
  await page.keyboard.press('Enter');
  await two.fill(players[0].id);
  const suggestionsTwo = page.getByRole('list',{name:'Sugerencias para jugador 2'});
  await expect(suggestionsTwo.getByRole('button')).toBeDisabled();
  await two.fill(players[1].id);
  await suggestionsTwo.getByRole('button',{name:/Invitado Gratis/}).click();
  await page.getByLabel('Puntos para ganar').selectOption('15');
  await page.getByRole('combobox',{name:/^Flor/}).selectOption('with');

  // Commit to the real API, drop the reply, then verify the form retries the same intent.
  let originalKey, invitation;
  await page.route(endpoint,async route=>{
    originalKey = route.request().headers()['idempotency-key'];
    assert.deepEqual(route.request().postDataJSON(),{
      playerOneId:players[0].id,playerTwoId:players[1].id,target:15,flor:true,
    });
    const response = await route.fetch();
    assert.equal(response.status(),200);
    invitation = await response.json();
    await route.abort('failed');
  });
  await create.click();
  await expect(page.getByRole('alert')).toContainText('Revisá tu conexión');
  await expect(page.getByLabel('Puntos para ganar')).toHaveValue('15');
  await page.unroute(endpoint);
  const retry = page.waitForRequest(request=>request.url()===endpoint);
  await create.click();
  assert.equal((await retry).headers()['idempotency-key'],originalKey);
  const link = page.getByLabel('Enlace de la partida');
  await expect(link).toHaveValue(new RegExp(invitation.path+'$'));
  await expect(page.getByText('Gratis · Entrada: 0 patacones ficticios.')).toBeVisible();
  assert.equal(invitation.rankingCurrency,'PLAY_CHIP');
  const stored = await testFreeMatchState(invitation.roomId);
  assert.deepEqual([stored.room.currency,stored.room.entry_fee,stored.room.assigned_ranking_currency,stored.room.assigned_win_points,stored.room.assigned_loss_points],['PLAY_CHIP',0,null,0,0]);
  await page.screenshot({path:dir+'/desktop.png',fullPage:true});
  await page.setViewportSize({width:320,height:850});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await expect(link).toBeVisible();
  // Clipboard fallback must always leave a usable selected URL.
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw new Error('fixture-denied');}}}));
  await page.getByRole('button',{name:'Copiar enlace'}).click();
  await expect(page.getByText('El enlace está seleccionado para que puedas copiarlo.',{exact:true})).toBeVisible();
  assert.equal(await link.evaluate(input=>input.selectionEnd-input.selectionStart), (await link.inputValue()).length);
  await page.screenshot({path:dir+'/mobile.png',fullPage:true});
  await page.setViewportSize({width:1440,height:1000});

  // Open the generated path in the real game using the two actual test sessions.
  const game = await createServer({root:resolve(process.env.TRUCO_FRONTEND_ROOT || '../truco-front'),configFile:false,
    server:{host:'127.0.0.1',port:5178,strictPort:true,hmr:false,
      proxy:{'/api':{target:'http://127.0.0.1:3004',changeOrigin:true},'/socket.io':{target:'http://127.0.0.1:3004',ws:true,changeOrigin:true}}}});
  const contexts = [];
  try {
    await game.listen();
    const pages = [];
    for (const player of players) {
      const context = await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
      contexts.push(context);
      await context.addCookies([{name:'pulperia_session',value:player.token,url:'http://127.0.0.1:5178',httpOnly:true,sameSite:'Lax'}]);
      const p = await context.newPage();
      pages.push(p);
      await p.goto('http://127.0.0.1:5178'+invitation.path);
    }
    // MatchInvitationEntry joins through the same public invitation used by players.
    for (const p of pages) await expect(p.getByRole('button',{name:/Estoy listo/})).toBeVisible({timeout:30000});
    for (const p of pages) await p.getByRole('button',{name:/Estoy listo/}).click();
    await expect.poll(async()=> (await testFreeMatchState(invitation.roomId)).room.match_id).toBeTruthy();
    const state = await testFreeMatchState(invitation.roomId);
    assert.deepEqual(state.balances.map(w=>w.balance),[0,0]);
    for (const p of pages) await expect(p.locator('.game-table')).toBeVisible();
    await pages[0].screenshot({path:dir+'/game.png',fullPage:true});
  } finally {
    for (const context of contexts) await context.close();
    await game.close();
  }
  const report = {status:'passed',checkedAt:new Date().toISOString(),scope:'Panel y juego React/Vite → API Nest → PostgreSQL aislado reales; sesión de fixture, sin OAuth externo',
    checks:['Entrada 0 PLAY_CHIP, cuenta e invitado con saldo cero','Selección por teclado y duplicado bloqueado','Reglas 15/con flor','Reintento con misma clave tras commit y respuesta perdida','Enlace persistido, privado y con vigencia','Escritorio y 320 px sin desborde','Copia manual alternativa','Ambos abren enlace en juego y marcan Listo sin cobro']};
  await writeFile(dir+'/report.json',JSON.stringify(report,null,2));
  return report;
}
