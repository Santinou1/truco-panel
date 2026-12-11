import {expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {preparePortalCreatorFixture,testFreeMatchState} from './browser-mail-fixture.mjs';

export async function verifyPortalCreators(browser,adminPage,base){
 const admin=await (await adminPage.request.get(base+'/api/users/me')).json();
 const fixture=await preparePortalCreatorFixture(admin.id);
 const dir='docs/specs/trucogold-enlace-abierto/evidence';await mkdir(dir,{recursive:true});
 const contexts=[];let support;
 const headers={'X-Requested-With':'LaPulperia'};
 try{
  await adminPage.goto(base+'/');
  await adminPage.getByRole('button',{name:'Referidos',exact:true}).click();
  const row=adminPage.locator('.referral-portal-admin .portal-records > li').filter({hasText:fixture.account.email});
  [support]=await Promise.all([adminPage.waitForEvent('popup'),row.getByRole('link',{name:/Ir al panel de/}).click()]);
  await support.getByRole('navigation',{name:'Secciones del panel de referidos'}).getByRole('button',{name:'Crear usuario',exact:true}).click();
  const password='CreadorBrowser123!',email='creador-'+fixture.account.id+'@example.test';
  await support.getByLabel('Nombre del usuario',{exact:true}).fill('Creador de TrucoGold');
  await support.getByLabel('Email del usuario',{exact:true}).fill(email);
  await support.getByLabel('Contraseña del usuario',{exact:true}).fill(password);
  await expect(support.getByRole('combobox',{name:'Rol',exact:true})).toHaveValue('match_creator');
  await expect(support.getByRole('combobox',{name:'Rol',exact:true}).getByRole('option')).toHaveCount(1);
  // Real commit followed by a lost reply; the UI must retry the same request UUID.
  const endpoint=base+'/api/admin/referral-portal/accounts/'+fixture.account.id+'/creators';let originalKey,created;
  await support.route(endpoint,async route=>{
   originalKey=route.request().headers()['idempotency-key'];assert.equal(route.request().postDataJSON().role,'match_creator');const result=await route.fetch();assert.equal(result.status(),200);created=await result.json();await route.abort('failed');
  });
  await support.getByRole('form',{name:'Crear usuario referido'}).getByRole('button',{name:'Crear usuario',exact:true}).click();
  await expect(support.getByRole('alert')).toContainText('Revisá tu conexión');
  await support.unroute(endpoint);
  const retry=support.waitForRequest(r=>r.url()===endpoint);
  await support.getByRole('form',{name:'Crear usuario referido'}).getByRole('button',{name:'Crear usuario',exact:true}).click();
  assert.equal((await retry).headers()['idempotency-key'],originalKey);
  await expect(support.getByRole('status').filter({hasText:'Acceso creado para '+email})).toBeVisible();
  await expect(support.getByLabel('Contraseña del usuario',{exact:true})).toHaveValue('');
  await expect(support.getByRole('list',{name:'Usuarios del código'}).locator('li')).toHaveCount(1);
  await support.screenshot({path:dir+'/crear-acceso-desktop.png',fullPage:true});
  await support.setViewportSize({width:320,height:850});
  assert.ok(await support.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await support.screenshot({path:dir+'/crear-acceso-mobile.png',fullPage:true});

  const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'});contexts.push(context);
  const page=await context.newPage(),errors=[],calls=[];
  page.on('pageerror',error=>errors.push(error.message));page.on('request',r=>{if(r.url().includes('/api/'))calls.push(r.url());});
  await page.goto(base+'/referidos');
  await page.getByLabel('Email del panel',{exact:true}).fill(email);
  await page.getByLabel('Contraseña del panel',{exact:true}).fill(password);
  await page.getByRole('button',{name:'Entrar a mis referidos',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Creador de partidas',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Crear usuario',exact:true})).toHaveCount(0);
  await expect(page.getByText('Comisiones generadas',{exact:true})).toHaveCount(0);
  assert.ok(!calls.some(url=>/\/referral-portal\/(summary|users\/search|matches\/search|creators)/.test(url)));
  assert.equal((await context.request.get(base+'/api/referral-portal/summary')).status(),403);
  assert.equal((await context.request.post(base+'/api/referral-portal/creators/search',{headers,data:{}})).status(),403);
  assert.equal((await context.request.get(base+'/api/admin/assets')).status(),401);
  await expect(page.getByLabel('Jugador 1',{exact:true})).toHaveCount(0);
  await expect(page.getByLabel('Jugador 2',{exact:true})).toHaveCount(0);
  await page.getByLabel('Puntos para ganar').selectOption('15');
  await page.getByRole('combobox',{name:/^Flor/}).selectOption('with');
  const creating=page.waitForRequest(r=>r.url()===base+'/api/referral-portal/free-matches');
  await page.getByRole('button',{name:'Crear partida y generar enlace'}).click();
  assert.deepEqual((await creating).postDataJSON(),{target:15,flor:true});
  const link=page.getByLabel('Enlace de la partida');await expect(link).toHaveValue(/\/invitacion\//);
  const roomId=new URL(await link.inputValue()).pathname.split('/').at(-1);
  const state=await testFreeMatchState(roomId);
  assert.deepEqual([state.room.entry_fee,state.room.currency,state.room.target,state.room.flor],[0,'PLAY_CHIP',15,true]);
  assert.equal(await fixture.author(roomId),created.id);
  assert.equal((await context.storageState()).origins.length,0);
  await page.screenshot({path:dir+'/creador-desktop.png',fullPage:true});
  await page.setViewportSize({width:320,height:850});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:dir+'/creador-mobile.png',fullPage:true});
  await page.reload();await expect(page.getByRole('heading',{name:'Creador de partidas',exact:true})).toBeVisible();

  // The parent administrator also sees management in their own portal cookie.
  const parentContext=await browser.newContext();contexts.push(parentContext);
  const parent=await parentContext.newPage();await parent.goto(base+'/referidos');
  await parent.getByLabel('Email del panel',{exact:true}).fill(fixture.account.email);
  await parent.getByLabel('Contraseña del panel',{exact:true}).fill(fixture.password);
  await parent.getByRole('button',{name:'Entrar a mis referidos',exact:true}).click();
  await parent.getByRole('navigation',{name:'Secciones del panel de referidos'}).getByRole('button',{name:'Crear usuario',exact:true}).click();
  await expect(parent.getByRole('list',{name:'Usuarios del código'}).locator('li')).toHaveCount(1);
  await parent.getByRole('button',{name:'Revocar acceso de '+email,exact:true}).click();
  await expect(parent.getByRole('status').filter({hasText:'Acceso revocado'})).toBeVisible();
  await page.reload();await expect(page.getByRole('heading',{name:'Entrá a tu panel de referidos',exact:true})).toBeVisible();
  assert.equal((await context.request.post(base+'/api/referral-portal/free-matches/players/search',{headers,data:{search:'Gold'}})).status(),401);
  assert.deepEqual(errors,[]);
  const report={status:'passed',scope:'React/Vite + Nest + PostgreSQL reales; proveedor email simulado; sin altas públicas',checks:['soporte crea acceso desde TrucoGold','reintento incierto idempotente','ingreso creador y restauración','solo sección crear partidas; otras rutas403','reglas sin participantes, referido fijo y autor real','administrador del código revoca acceso','320px y escritorio']};
  await writeFile(dir+'/browser.json',JSON.stringify(report,null,2));return report;
 }finally{await support?.close();for(const context of contexts)await context.close();}
}
