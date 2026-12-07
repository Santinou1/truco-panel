import assert from "node:assert/strict";
import {mkdir,writeFile} from "node:fs/promises";
import {expect as baseExpect} from "@playwright/test";
import {prepareFlashHistoryFixture} from "./browser-mail-fixture.mjs";
import {flashMoney} from "../src/flash-admin.mjs";

const expect=baseExpect.configure({timeout:15000});
export async function verifyFlashHistory(browser,base) {
  const directory="docs/specs/002-flash-history/evidence";
  await mkdir(directory,{recursive:true});
  const fixture=await prepareFlashHistoryFixture();
  const contexts=[],errors=[],checks=[];
  const report={scope:"Panel real → HTTP/cookie → API3004 → PostgreSQL pulperia_panel_browser_flash_history_test;25 partidas por servicios con depósitos locales, sin banco/OAuth externos; coordinador de background sustituido para comprobar lecturas sin mutaciones. Fallo HTTP503 simulado únicamente para recuperación.",checks,errors};
  try {
    const context=await browser.newContext({viewport:{width:1440,height:1000}});
    const anonymous=await browser.newContext(),regular=await browser.newContext();
    contexts.push(context,anonymous,regular);
    const cookie=actor=>({name:"pulperia_session",value:actor.token,url:base,httpOnly:true,sameSite:"Lax"});
    await context.addCookies([cookie(fixture.admin)]);
    await regular.addCookies([cookie(fixture.players[0])]);
    assert.equal((await anonymous.request.get(base+"/api/admin/flash/matches")).status(),401);
    assert.equal((await regular.request.get(base+"/api/admin/flash/matches")).status(),403);
    const page=await context.newPage();
    page.on("pageerror",error=>errors.push(error.message));
    const before=await fixture.fingerprint();
    await page.goto(base);
    await page.getByRole("button",{name:"Truco Flash",exact:true}).click();
    const history=page.getByRole("region",{name:"Historial de Truco Flash",exact:true});
    const rows=history.locator("[data-match-id]");
    const summary=history.locator(".flash-history-summary");
    await expect(summary).toHaveAttribute("data-total-draws","25");
    await expect(summary).toHaveAttribute("data-unknown-draws","1");
    await expect(rows).toHaveCount(20);
    const response=await context.request.get(base+"/api/admin/flash/matches");
    assert.equal(response.status(),200);assert.equal(response.headers()["cache-control"],"no-store");
    const first=await response.json();
    assert.equal(first.total,"25");assert.equal(first.stats.totalDraws,"25");
    assert.deepEqual(first.stats.byMultiplier,fixture.expectedStats);
    assert.deepEqual(first.matches.map(row=>row.matchId),fixture.rows.slice(0,20).map(row=>row.matchId));
    for(const expected of fixture.expectedStats)
      await expect(history.locator('[data-multiplier="'+expected.multiplierBps+'"]')).toHaveAttribute("data-appearances",expected.appearances);
    await expect(history.locator('[data-multiplier="30000"]')).toContainText("16%");
    await expect(history.locator('[data-multiplier="50000"]')).toContainText("20%");
    for(const expected of fixture.rows.slice(0,20)) {
      const row=history.locator('[data-match-id="'+expected.matchId+'"]');
      await expect(row).toHaveAttribute("data-match-status",expected.status);
      await expect(row).toHaveAttribute("data-pot-status",expected.potStatus);
      for(const player of fixture.players)await expect(row.locator(".flash-history-players")).toContainText(player.displayName);
      await expect(row).not.toContainText(fixture.renamed);
      await expect(row).toContainText(flashMoney(expected.entryFeeMinor));
      await expect(row.locator(".flash-history-drawn")).toHaveText(expected.multiplierBps===null?"No registrado":"×"+expected.multiplierBps/10000);
      const payout=row.locator("[data-history-payout]");
      if(expected.payoutMinor!==null) {
        await expect(payout).toHaveAttribute("data-payout-minor",expected.payoutMinor);
        await expect(payout).toHaveText(flashMoney(expected.payoutMinor));
        await expect(row.locator("[data-winner-id]")).toHaveAttribute("data-winner-id",expected.winnerUserId);
      } else {await expect(payout).toHaveText("—");assert.equal(await payout.getAttribute("data-payout-minor"),null);}
    }
    checks.push("Historial HTTP real de25 sorteos: ambos nombres originales, entradas, factores reales, ganador y neto confirmado; activos/cancelados sin premio inventado, desconocido explícito y cinco conteos sin duplicación");
    const draft=page.getByRole("textbox",{name:"Probabilidad ×1.5 (%)",exact:true});
    await draft.fill("37,25");
    await history.getByRole("button",{name:"Siguiente",exact:true}).click();
    await expect(rows).toHaveCount(5);
    assert.deepEqual(await rows.evaluateAll(elements=>elements.map(node=>node.dataset.matchId)),fixture.rows.slice(20).map(row=>row.matchId));
    await expect(summary).toHaveAttribute("data-total-draws","25");
    await expect(draft).toHaveValue("37,25");
    await expect(history.getByRole("button",{name:"Siguiente",exact:true})).toBeDisabled();
    const legacy=fixture.rows.find(row=>row.multiplierBps===50000&&fixture.rows.indexOf(row)>19);
    assert.ok(legacy);
    await expect(history.locator('[data-match-id="'+legacy.matchId+'"] .flash-history-drawn')).toHaveText("×5");
    await history.getByRole("button",{name:"Anterior",exact:true}).click();
    await expect(rows).toHaveCount(20);
    assert.deepEqual(await rows.evaluateAll(elements=>elements.map(node=>node.dataset.matchId)),fixture.rows.slice(0,20).map(row=>row.matchId));
    await expect(draft).toHaveValue("37,25");
    checks.push("Paginación20+5 con cursor y vuelta estable; frecuencias globales constantes, V1sector4 sigue×5 y borrador de porcentajes intacto");
    await page.route("**/api/admin/flash/matches?**",route=>route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({message:"Fallo simulado de lectura"})}));
    await history.getByRole("button",{name:"Actualizar historial",exact:true}).click();
    await expect(history.getByRole("alert")).toContainText("Fallo simulado");
    await expect(draft).toHaveValue("37,25");
    await page.unroute("**/api/admin/flash/matches?**");
    await history.getByRole("button",{name:"Reintentar historial",exact:true}).click();
    await expect(rows).toHaveCount(20);
    await expect(draft).toHaveValue("37,25");
    await history.getByRole("button",{name:"Actualizar historial",exact:true}).click();
    await expect(rows).toHaveCount(20);
    checks.push("Error503 de transporte simulado y reintento recuperan API real sin perder borrador; refrescar historial mantiene configuración en edición");
    for(const viewport of [{width:1440,height:1000},{width:390,height:844},{width:320,height:844}]) {
      await page.setViewportSize(viewport);
      await history.getByRole("heading",{name:"Historial de Truco Flash",exact:true}).scrollIntoViewIfNeeded();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await page.screenshot({path:directory+"/history-"+viewport.width+".png",fullPage:false});
      const paid=rows.filter({has:page.locator('[data-payout-minor]')}).first();
      await paid.screenshot({path:directory+"/paid-row-"+viewport.width+".png"});
      for(const element of await history.locator(".flash-history-details").all())
        assert.equal(await element.evaluate(node=>node.scrollWidth<=node.clientWidth),true);
    }
    assert.equal(before,await fixture.fingerprint(),"El recorrido solo lector no modifica partidas ni ledger");
    checks.push("Escritorio/390/320 legibles y sin scroll horizontal; fingerprint de partidas y liquidaciones inmutable tras todo el recorrido");
    await fixture.revoke();
    await history.getByRole("button",{name:"Actualizar historial",exact:true}).click();
    await expect(history).toHaveCount(0);
    await expect(page.getByRole("button",{name:"Truco Flash",exact:true})).toHaveCount(0);
    assert.equal((await context.request.get(base+"/api/admin/flash/matches")).status(),403);
    assert.deepEqual(errors,[]);
    checks.push("Revocación de rol devuelve403 real y retira sección y datos de historial");
    report.status="passed";
  } catch(failure) {
    report.status="failed";report.error=failure.message;
    for(const [index,context]of contexts.entries())await context.pages()[0]?.screenshot({path:directory+"/failure-"+index+".png",fullPage:true}).catch(()=>{});
    throw failure;
  } finally {
    await writeFile(directory+"/browser-report.json",JSON.stringify(report,null,2));
    for(const context of contexts)await context.close();
    console.log(JSON.stringify({status:report.status,checks,error:report.error},null,2));
  }
}
