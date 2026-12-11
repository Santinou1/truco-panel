import {createServer} from 'vite';
import {expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {preparePortalCreatorFixture,testFreeMatchState} from './browser-mail-fixture.mjs';

export async function verifyFreeMatches(browser,adminPage,base){
 const dir='docs/specs/trucogold-enlace-abierto/evidence';await mkdir(dir,{recursive:true});
 const admin=await (await adminPage.request.get(base+'/api/users/me')).json();
 const fixture=await preparePortalCreatorFixture(admin.id),endpoint=base+'/api/admin/referral-portal/accounts/'+fixture.account.id+'/free-matches';
 await adminPage.goto(base+'/');await adminPage.getByRole('button',{name:'Referidos',exact:true}).click();
 const record=adminPage.locator('.referral-portal-admin .portal-records > li').filter({hasText:fixture.account.email});
 const [page]=await Promise.all([adminPage.waitForEvent('popup'),record.getByRole('link',{name:/Ir al panel de/}).click()]);
 const errors=[],calls=[];page.on('pageerror',error=>errors.push(error.message));page.on('request',r=>calls.push(r.url()));
 try{
  const navigation=page.getByRole('navigation',{name:'Secciones del panel de referidos'});
  await navigation.getByRole('button',{name:'Crear partida gratis',exact:true}).click();
  await expect(page.locator('main')).toHaveCount(1);
  await expect(page.getByRole('heading',{name:'Crear partida gratis',exact:true,level:2})).toBeVisible();
  await expect(page.getByLabel('Jugador 1',{exact:true})).toHaveCount(0);await expect(page.getByLabel('Jugador 2',{exact:true})).toHaveCount(0);
  await expect(page.getByRole('searchbox')).toHaveCount(0);await expect(page.getByRole('spinbutton')).toHaveCount(0);
  const create=page.getByRole('button',{name:'Crear partida y generar enlace'});await expect(create).toBeEnabled();
  await page.getByLabel('Puntos para ganar').selectOption('15');await page.getByRole('combobox',{name:/^Flor/}).selectOption('with');
  let originalKey,invitation;
  await page.route(endpoint,async route=>{
   originalKey=route.request().headers()['idempotency-key'];assert.deepEqual(route.request().postDataJSON(),{target:15,flor:true});
   const response=await route.fetch();assert.equal(response.status(),200);invitation=await response.json();await route.abort('failed');
  });
  await create.click();await expect(page.getByRole('alert')).toContainText('Revisá tu conexión');
  await page.unroute(endpoint);const retry=page.waitForRequest(r=>r.url()===endpoint);await create.click();
  assert.equal((await retry).headers()['idempotency-key'],originalKey);
  const link=page.getByLabel('Enlace de la partida');await expect(link).toHaveValue(new RegExp(invitation.path+'$'));
  await expect(page.getByText('Solo pueden entrar jugadores con el referido de TrucoGold. Cupo: 2 jugadores.')).toBeVisible();
  const stored=await testFreeMatchState(invitation.roomId);
  assert.deepEqual([stored.room.currency,stored.room.entry_fee,stored.room.referral_join_code,stored.room.assigned_win_points,stored.room.assigned_loss_points],['PLAY_CHIP',0,fixture.account.code,0,0]);
  assert.equal(stored.balances.length,0);assert.ok(!calls.some(url=>url.endsWith('/players/search')));
  await page.screenshot({path:dir+'/enlace-desktop.png',fullPage:true});await page.setViewportSize({width:320,height:850});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('fixture');}}}));
  await page.getByRole('button',{name:'Copiar enlace'}).click();await expect(page.getByText('El enlace está seleccionado para que puedas copiarlo.',{exact:true})).toBeVisible();
  await page.screenshot({path:dir+'/enlace-mobile.png',fullPage:true});

  const game=await createServer({root:resolve(process.env.TRUCO_FRONTEND_ROOT||'../truco-front'),configFile:false,server:{host:'127.0.0.1',port:5178,strictPort:true,hmr:false,
   proxy:{'/api':{target:'http://127.0.0.1:3004',changeOrigin:true},'/socket.io':{target:'http://127.0.0.1:3004',ws:true,changeOrigin:true}}}});
  const contexts=[];
  async function enter(player){
   const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'});contexts.push(context);
   await context.addCookies([{name:'pulperia_session',value:player.token,url:'http://127.0.0.1:5178',httpOnly:true,sameSite:'Lax'}]);
   const p=await context.newPage();await p.goto('http://127.0.0.1:5178'+invitation.path);
   await expect(p.getByRole('progressbar',{name:'Recursos preparados'})).toHaveCount(0,{timeout:30000});return p;
  }
  try{
   await game.listen();
   const denied=await enter(fixture.outsider);
   await expect(denied.getByRole('alert')).toContainText('código referido de TrucoGold');
   assert.equal((await testFreeMatchState(invitation.roomId)).balances.length,0);
   await denied.screenshot({path:dir+'/jugador-sin-codigo.png',fullPage:true});
   const pages=[];for(const player of fixture.players.slice(0,2))pages.push(await enter(player));
   for(const p of pages)await expect(p.getByRole('button',{name:/Estoy listo/})).toBeVisible({timeout:30000});
   const third=await enter(fixture.players[2]);await expect(third.getByRole('alert')).toContainText('Sala completa');
   for(const p of pages)await p.getByRole('button',{name:/Estoy listo/}).click();
   await expect.poll(async()=>(await testFreeMatchState(invitation.roomId)).room.match_id).toBeTruthy();
   assert.deepEqual((await testFreeMatchState(invitation.roomId)).balances.map(w=>w.balance),[0,0]);
   for(const p of pages)await expect(p.locator('.game-table')).toBeVisible();
   await pages[0].screenshot({path:dir+'/juego-gratis.png',fullPage:true});
  }finally{for(const context of contexts)await context.close();await game.close();}
  await navigation.getByRole('button',{name:'Resumen del referido',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Todos mis usuarios',exact:true})).toBeVisible();await page.reload();
  await navigation.getByRole('button',{name:'Crear partida gratis',exact:true}).click();await expect(create).toBeEnabled();
  await page.route(endpoint,route=>route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({message:'Permiso retirado en fixture'})}));
  await create.click();await expect(page.getByRole('alert')).toContainText('Tu sesión de soporte venció');await expect(navigation).toHaveCount(0);
  assert.deepEqual(errors,[]);
  const report={status:'passed',scope:'Panel y juego React/Vite → Nest → PostgreSQL aislados reales; correo simulado',checks:['formulario sin participantes; solo puntos/flor','enlace abierto idempotente tras respuesta perdida','código TrucoGold obligatorio en juego y sin ocupar lugar para ajeno','dos primeros jugadores; tercero rechazado','partida real con entrada0 y saldo0','retirada ante403, copia alternativa y móvil320px']};
  await writeFile(dir+'/browser.json',JSON.stringify(report,null,2));return report;
 }finally{await page.close();}
}
