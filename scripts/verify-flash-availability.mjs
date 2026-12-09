import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {mkdir,writeFile} from "node:fs/promises";
import {expect as playwrightExpect} from "@playwright/test";
import {prepareFlashAdminPlayers} from "./browser-mail-fixture.mjs";

const expect=playwrightExpect.configure({timeout:15000});
const factors=[15000,20000,30000,50000,100000];
const endpoint="/api/admin/flash";
const policyOf=settings=>({probabilities:settings.probabilities,ids:settings.restrictedPlayers.map(player=>player.userId).sort()});

export async function verifyFlashAvailability(browser,base) {
  const directory="docs/specs/flash-maintenance-2026-12-09/evidence";
  await mkdir(directory,{recursive:true});
  const fixture=await prepareFlashAdminPlayers();
  const context=await browser.newContext({viewport:{width:1440,height:1000}});
  const anonymous=await browser.newContext(),regular=await browser.newContext();
  await context.addCookies([{name:"pulperia_session",value:fixture.admin.token,url:base,httpOnly:true,sameSite:"Lax"}]);
  await regular.addCookies([{name:"pulperia_session",value:fixture.players[0].token,url:base,httpOnly:true,sameSite:"Lax"}]);
  const page=await context.newPage(),errors=[],checks=[];
  const report={scope:"React panel → HTTP/cookies/CSRF → API3004 → PostgreSQL pulperia_panel_browser_flash_test; cuentas verificadas de fixture, sin OAuth/banco públicos. Compatibilidad sin enabled y respuesta perdida se simulan únicamente en transporte.",checks,errors};
  page.on("pageerror",error=>errors.push(error.message));
  const get=async()=>{
    const response=await context.request.get(base+endpoint);
    assert.equal(response.status(),200);return response.json();
  };
  const post=(path,body,key=randomUUID(),client=context)=>client.request.post(base+endpoint+path,{
    headers:{"X-Requested-With":"LaPulperia","Idempotency-Key":key},data:body,
  });
  const card=()=>page.getByRole("region",{name:"Disponibilidad de Truco Flash",exact:true});
  const control=()=>card().getByRole("switch",{name:"Truco Flash habilitado",exact:true});
  const editor=()=>page.locator(".flash-admin-editor");
  const save=()=>page.getByRole("button",{name:"Guardar cambios",exact:true});
  const input=factor=>page.getByRole("textbox",{name:`Probabilidad ×${factor/10000} (%)`,exact:true});
  const selected=()=>page.getByRole("list",{name:"Usuarios que no se enfrentarán entre sí",exact:true});
  async function edit(values){for(const[index,value]of values.entries())await input(factors[index]).fill(value);}
  async function add(player){
    await page.getByRole("searchbox",{name:"Buscar usuario para agregar",exact:true}).fill(player.username);
    await page.getByRole("button",{name:`Agregar a ${player.displayName} a la lista`,exact:true}).click();
  }
  async function toggle(action=()=>control().click(),status=200){
    const response=page.waitForResponse(response=>response.request().method()==="POST"&&response.url()===base+endpoint+"/availability");
    await action();const result=await response;assert.equal(result.status(),status);return result.json();
  }
  async function capture(name){
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,name+": sin desborde horizontal");
    await page.screenshot({path:`${directory}/${name}.png`,fullPage:true});
  }
  try {
    let initial=await get();
    assert.equal(typeof initial.settings.enabled,"boolean");
    if(!initial.settings.enabled){
      const enabled=await post("/availability",{enabled:true,expectedVersion:initial.settings.version});
      assert.equal(enabled.status(),200);initial=await get();
    }
    const deniedBody={enabled:false,expectedVersion:initial.settings.version};
    assert.equal((await post("/availability",deniedBody,randomUUID(),anonymous)).status(),401);
    assert.equal((await post("/availability",deniedBody,randomUUID(),regular)).status(),403);

    const legacy=structuredClone(initial);delete legacy.settings.enabled;
    await page.route(base+endpoint,route=>route.fulfill({status:200,contentType:'application/json',json:legacy}));
    await page.goto(base+"/");
    await page.getByRole("button",{name:"Truco Flash",exact:true}).click();
    await expect(card().getByText("Estado no disponible",{exact:true})).toBeVisible();
    await expect(control()).toBeDisabled();
    await page.unrouteAll({behavior:'wait'});
    await card().getByRole("button",{name:"Actualizar estado",exact:true}).click();
    await expect(control()).toHaveAttribute("aria-checked","true");
    await expect(control()).toBeEnabled();
    checks.push("Disponibilidad ausente se muestra desconocida y deshabilitada; Actualizar estado recupera el valor real. Endpoint401/403 sin permisos.");

    await input(15000).fill("1,005");await add(fixture.players[0]);
    const draftList=await selected().innerText();
    await expect(save()).toBeDisabled();
    const off=await toggle(async()=>{await control().focus();await page.keyboard.press("Space");});
    assert.equal(off.enabled,false);assert.deepEqual(policyOf(off),policyOf(initial.settings));
    await expect(control()).toHaveAttribute("aria-checked","false");
    await expect(input(15000)).toHaveValue("1,005");assert.equal(await selected().innerText(),draftList);
    await expect(editor()).toHaveAttribute("data-flash-settings-version",String(off.version));
    const on=await toggle();assert.equal(on.enabled,true);
    await expect(input(15000)).toHaveValue("1,005");assert.equal(await selected().innerText(),draftList);
    await edit(["49","26","18","6","1"]);
    const policyResponse=page.waitForResponse(response=>response.request().method()==="POST"&&response.url()===base+endpoint+"/settings");
    await save().click();const savedResponse=await policyResponse;
    assert.equal(savedResponse.status(),200);
    const policyBody=savedResponse.request().postDataJSON();
    assert.equal(policyBody.expectedVersion,on.version);assert.equal(policyBody.enabled,undefined);
    const saved=await savedResponse.json();assert.equal(saved.enabled,true);
    checks.push("Space/click desactivan y activan aun con borrador inválido; porcentajes y usuarios permanecen intactos. El editor rebasa CAS y guarda sin enviar enabled.");

    await edit(["48","27","18","6","1"]);await add(fixture.players[1]);
    const concurrentList=await selected().innerText();
    const beforeConflict=await get();
    const changed=await post("/settings",{expectedVersion:beforeConflict.settings.version,
      probabilities:factors.map((multiplierBps,index)=>({multiplierBps,probabilityBps:[5000,2500,1800,600,100][index]})),
      restrictedUserIds:[fixture.players[2].userId]});
    assert.equal(changed.status(),200);
    await toggle(()=>control().click(),409);
    await expect(card().getByRole("alert")).toContainText("estado cambió en otra sesión");
    await expect(input(15000)).toHaveValue("48");assert.equal(await selected().innerText(),concurrentList);
    await expect(save()).toBeDisabled();
    await toggle();await expect(control()).toHaveAttribute("aria-checked","false");
    await expect(input(15000)).toHaveValue("48");await expect(save()).toBeDisabled();
    await toggle();await expect(control()).toHaveAttribute("aria-checked","true");
    await page.getByRole("button",{name:"Descartar borrador y recargar",exact:true}).click();
    await expect(input(15000)).toHaveValue("50");
    checks.push("Cambio ajeno de política produce409: se actualiza la disponibilidad sin pisar el borrador; nuevos toggles no rebasan una política distinta ni habilitan sobrescritura.");

    await input(15000).fill("1,005");await add(fixture.players[0]);
    const retryList=await selected().innerText(),auditsBefore=await fixture.auditCount();
    const attempts=[];let committed;
    await page.route(base+endpoint+"/availability",async route=>{
      attempts.push({key:route.request().headers()["idempotency-key"],body:route.request().postDataJSON()});
      const response=await route.fetch();assert.equal(response.status(),200);
      if(attempts.length===1){committed=await response.json();await route.abort("failed");}
      else await route.fulfill({response});
    });
    await control().click();
    await expect(card().getByRole("alert")).toContainText("No pudimos confirmar el cambio de estado");
    await expect(control()).toHaveAttribute("aria-checked","true");await expect(control()).toBeDisabled();
    await expect(input(15000)).toBeDisabled();await expect(save()).toBeDisabled();
    assert.equal((await get()).settings.enabled,false);assert.equal(await fixture.auditCount(),auditsBefore+1);
    await card().getByRole("button",{name:"Reintentar cambio de estado",exact:true}).click();
    await expect(control()).toHaveAttribute("aria-checked","false");await expect(control()).toBeEnabled();
    await page.unrouteAll({behavior:'wait'});
    assert.equal(attempts.length,2);assert.deepEqual(attempts[1],attempts[0]);
    assert.match(attempts[0].key,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    assert.deepEqual(Object.keys(attempts[0].body).sort(),["enabled","expectedVersion"]);
    assert.equal((await get()).settings.version,committed.version);assert.equal(await fixture.auditCount(),auditsBefore+1);
    await expect(input(15000)).toHaveValue("1,005");assert.equal(await selected().innerText(),retryList);
    checks.push("Commit real con respuesta perdida mantiene estado visual confirmado anterior; retry conserva UUID/body, sólo una auditoría y borrador intacto; cambios cruzados quedan bloqueados.");

    await toggle();await expect(control()).toHaveAttribute("aria-checked","true");
    await edit(["47","28","18","6","1"]);
    let policyAttempts=0;
    await page.route(base+endpoint+"/settings",async route=>{
      const response=await route.fetch();assert.equal(response.status(),200);
      assert.equal(route.request().postDataJSON().enabled,undefined);
      if(++policyAttempts===1)await route.abort("failed");else await route.fulfill({response});
    });
    await save().click();await expect(editor().getByRole("button",{name:"Reintentar guardado",exact:true})).toBeEnabled();
    await expect(control()).toBeDisabled();
    await editor().getByRole("button",{name:"Reintentar guardado",exact:true}).click();
    await expect(control()).toBeEnabled();await page.unrouteAll({behavior:'wait'});
    assert.equal(policyAttempts,2);assert.equal((await get()).settings.enabled,true);
    checks.push("Un guardado de política incierto bloquea el switch hasta confirmar su propio recibo; guardar porcentajes/lista conserva la disponibilidad.");

    for(const width of[1440,390,320]){
      await page.setViewportSize({width,height:900});
      await expect(control()).toBeVisible();await control().scrollIntoViewIfNeeded();
      assert.ok((await control().boundingBox()).height>=44);
      await capture("flash-availability-"+width);
    }
    await page.emulateMedia({reducedMotion:"reduce"});
    await page.keyboard.press("Tab");await control().focus();await expect(control()).toBeFocused();
    assert.equal(await control().evaluate(element=>element.matches(":focus-visible")),true);
    await expect(control().locator("span")).toHaveCSS("transition-duration","0s");
    await capture("flash-availability-320-keyboard-reduced");
    checks.push("Control accesible por teclado, foco visible y área táctil; escritorio390/320 sin scroll horizontal y movimiento reducido.");

    await fixture.revoke();
    const denied=page.waitForResponse(response=>response.url()===base+endpoint&&response.status()===403);
    await card().getByRole("button",{name:"Actualizar estado",exact:true}).click();await denied;
    await expect(page.getByRole("heading",{name:"Este panel es privado",exact:true})).toBeVisible();
    await expect(control()).toHaveCount(0);
    assert.equal((await post("/availability",attempts[0].body,attempts[0].key)).status(),403);
    checks.push("Revocación real retira disponibilidad y datos del panel; incluso un replay de disponibilidad queda rechazado403.");
    assert.deepEqual(errors,[]);report.status="passed";
  } catch(error) {
    report.status="failed";report.error=error.message;
    await page.screenshot({path:`${directory}/panel-availability-failure.png`,fullPage:true}).catch(()=>{});
    throw error;
  } finally {
    await writeFile(`${directory}/panel-availability-report.json`,JSON.stringify(report,null,2));
    await Promise.all([context,anonymous,regular].map(context=>context.close()));
    console.log(JSON.stringify(report,null,2));
  }
}
