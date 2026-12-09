import {test} from "node:test";
import assert from "node:assert/strict";
import {configurePanelBrowserMode} from "../scripts/panel-browser-mode.mjs";

test("Flash availability and policy browser commands select the same guarded isolated fixture",()=>{
  for(const mode of ["verify-flash-admin","verify-flash-availability"]){
    const env={PANEL_FLASH_HISTORY_BROWSER_TEST:"1"};
    configurePanelBrowserMode(mode,env);
    assert.equal(env.PANEL_FLASH_BROWSER_TEST,"1");
    assert.equal(env.PANEL_BROWSER_DATABASE_NAME,"pulperia_panel_browser_flash_test");
    assert.equal(env.PANEL_FLASH_HISTORY_BROWSER_TEST,undefined);
  }
});

test("history keeps its separate background fixture and conflicting overrides fail before setup",()=>{
  const env={};configurePanelBrowserMode("verify-flash-history",env);
  assert.equal(env.PANEL_BROWSER_DATABASE_NAME,"pulperia_panel_browser_flash_history_test");
  assert.equal(env.PANEL_FLASH_HISTORY_BROWSER_TEST,"1");
  for(const mode of ["verify-flash-admin","verify-flash-history","verify-flash-availability"]){
    const wrong={PANEL_BROWSER_DATABASE_NAME:"pulperia_panel_browser_other_test"},before={...wrong};
    assert.throws(()=>configurePanelBrowserMode(mode,wrong),/requiere PANEL_BROWSER_DATABASE_NAME=/);
    assert.deepEqual(wrong,before);
  }
});

test("ordinary panel browser modes preserve their existing environment",()=>{
  const env={PANEL_BROWSER_DATABASE_NAME:"pulperia_panel_browser_regression_test"},before={...env};
  configurePanelBrowserMode(undefined,env);
  assert.deepEqual(env,before);
  configurePanelBrowserMode("verify-login-limit",env);
  assert.deepEqual(env,before);
  configurePanelBrowserMode("toString",env);
  assert.deepEqual(env,before);
});
