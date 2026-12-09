import {test} from "node:test";
import assert from "node:assert/strict";
import {flashAvailability,newerFlashSettings,sameFlashPolicy} from "../src/flash-availability.mjs";

const baseline = () => ({version:4,enabled:true,updatedAt:"2026-12-09T12:00:00Z",
  probabilities:[{multiplierBps:15000,probabilityBps:5000},{multiplierBps:20000,probabilityBps:2500},
    {multiplierBps:30000,probabilityBps:1800},{multiplierBps:50000,probabilityBps:600},{multiplierBps:100000,probabilityBps:100}],
  restrictedPlayers:[{userId:"a",username:"antes",displayName:"Antes"},{userId:"b",username:null,displayName:"Otro"}],
});

test("missing availability is unknown rather than an invented active or maintenance state",()=>{
  assert.equal(flashAvailability(null),null);
  assert.equal(flashAvailability({version:1}),null);
  assert.equal(flashAvailability({version:1,enabled:"false"}),null);
  assert.equal(flashAvailability({version:0,enabled:true}),null);
  assert.equal(flashAvailability({version:1,enabled:false}),false);
  assert.equal(flashAvailability(baseline()),true);
});

test("a pure availability change permits a draft version rebase without changing its policy",()=>{
  const first=baseline(),next=structuredClone(first);
  next.version++; next.enabled=false; next.updatedAt="2026-12-09T13:00:00Z";
  next.probabilities.reverse();next.restrictedPlayers.reverse();next.restrictedPlayers[1].displayName="Renombrado";
  assert.equal(sameFlashPolicy(first,next),true);
  assert.equal(first.enabled,true);
  assert.equal(first.restrictedPlayers[0].displayName,"Antes");
});

test("changed probabilities or restricted IDs cannot silently rebase and overwrite another admin's policy",()=>{
  const first=baseline(),odds=structuredClone(first),players=structuredClone(first);
  odds.version++;odds.probabilities[0].probabilityBps--;odds.probabilities[1].probabilityBps++;
  players.version++;players.restrictedPlayers[0].userId="c";
  assert.equal(sameFlashPolicy(first,odds),false);
  assert.equal(sameFlashPolicy(first,players),false);
  assert.equal(sameFlashPolicy(first,null),false);
  assert.equal(sameFlashPolicy(first,{...first,probabilities:undefined}),false);
});

test("late responses never replace a newer confirmed availability or policy snapshot",()=>{
  const old=baseline(),current={...baseline(),version:6,enabled:false};
  assert.equal(newerFlashSettings(current,old),current);
  assert.equal(newerFlashSettings(current,null),current);
  assert.equal(newerFlashSettings(current,{...old,version:NaN}),current);
  const next={...old,version:7};
  assert.equal(newerFlashSettings(current,next),next);
  assert.equal(newerFlashSettings(null,next),next);
});
