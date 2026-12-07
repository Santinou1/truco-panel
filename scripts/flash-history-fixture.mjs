import {createRequire} from "node:module";
import {resolve} from "node:path";
import {randomUUID} from "node:crypto";

export async function createFlashHistoryFixture(app,db,backend) {
  const database=(await db.query("SELECT current_database() AS name")).rows[0].name;
  if(process.env.PANEL_FLASH_HISTORY_BROWSER_TEST!=="1"||database!=="pulperia_panel_browser_flash_history_test")
    throw Error("History fixtures require their dedicated local browser database");
  await db.query("TRUNCATE identity.users CASCADE");
  await db.query("UPDATE gaming.flash_settings SET version=1,x15_bps=5000,x2_bps=2500,x3_bps=1800,x5_bps=600,x10_bps=100");
  const require=createRequire(resolve(backend,"package.json"));
  const {UsersService}=require("./dist/modules/users/users.service.js");
  const {SessionService}=require("./dist/modules/auth/session.service.js");
  const {FiatCrypto}=require("./dist/modules/fiat/fiat-crypto.js");
  const {FlashSettingsService}=require("./dist/modules/flash-settings/flash-settings.service.js");
  const {FlashService}=require("./dist/modules/flash/flash.service.js");
  const {MatchesService}=require("./dist/modules/matches/matches.service.js");
  const users=app.get(UsersService), sessions=app.get(SessionService), crypto=app.get(FiatCrypto);
  const settings=app.get(FlashSettingsService),flash=app.get(FlashService),matches=app.get(MatchesService);
  const suffix=randomUUID().slice(0,6), factors=[15000,20000,30000,50000,100000], stakeOptions=[100000,250000,500000,1000000];
  async function account(name,email) {
    const userId=await users.google({sub:randomUUID(),email,name});
    const profile=await users.profile(userId,{username:name,avatarId:"paisano"});
    return {userId,username:profile.username,displayName:profile.displayName,token:(await sessions.create(userId)).accessToken};
  }
  const admin=await account("HistAdmin_"+suffix,"soporte@lapulperia.cloud");
  const players=[await account("HistUno_"+suffix,"histuno-"+suffix+"@example.test"),await account("HistDos_"+suffix,"histdos-"+suffix+"@example.test")];
  for(const player of players) {
    const account={type:"CBU",value:"0110599520000001234567",uuid:"27301234564"}, order=randomUUID(),deposit=randomUUID(),balance=200000000;
    await db.transaction(async tx=>{
      await tx.query("INSERT INTO identity.personas(user_id,details_ciphertext) VALUES($1,$2)",[player.userId,crypto.encrypt("{}","persona:"+player.userId)]);
      await tx.query("INSERT INTO economy_fiat.withdrawal_destinations(id,user_id,account_fingerprint,account_ciphertext) VALUES($1,$2,$3,$4)",[randomUUID(),player.userId,crypto.accountFingerprint(account.value),crypto.encrypt(JSON.stringify(account),"origin:"+player.userId)]);
      await tx.query("INSERT INTO economy_fiat.deposit_orders(id,user_id,request_id,company_id,amount_minor,alias) VALUES($1,$2,$1,'42',$3,'fixture-history')",[order,player.userId,balance]);
      await tx.query("INSERT INTO economy_fiat.deposit_transactions(id,order_id,company_id,provider_transaction_id,gross_minor,net_minor) VALUES($1::uuid,$2,'42',$1::text,$3,$3)",[deposit,order,balance]);
      await tx.query("INSERT INTO economy_fiat.journal_entries(deposit_id,user_id,amount_minor) VALUES($1,$2,$3)",[deposit,player.userId,balance]);
    });
  }
  await db.query("UPDATE economy_fiat.game_settings SET enabled=true");
  // Reruns keep historical test data isolated, rather than clearing a shared DB.
  const before=(await db.query("SELECT count(*)::text AS n FROM gaming.matches m JOIN gaming.rooms r ON r.id=m.room_id JOIN economy_fiat.match_pots p ON p.match_id=m.id WHERE r.mode='flash' AND m.flash IS NOT NULL AND p.company_id='42' AND p.environment='sandbox'")).rows[0].n;
  if(before!=="0")throw Error("Use a fresh dedicated Flash history fixture database for a reproducible report");
  for(const player of players) matches.online.add(player.userId);
  const rows=[];
  for(let index=0;index<25;index++) {
    const multiplierBps=factors[index%factors.length], entryFeeMinor=stakeOptions[index%stakeOptions.length];
    const policy=await settings.current();
    await settings.update(admin.userId,randomUUID(),{expectedVersion:policy.version,probabilities:factors.map(factor=>({multiplierBps:factor,probabilityBps:factor===multiplierBps?10000:0})),restrictedUserIds:[]});
    await flash.join(players[0].userId,randomUUID(),{entryFeeMinor});
    const room=await flash.join(players[1].userId,randomUUID(),{entryFeeMinor}),matchId=room.matchId;
    if(!matchId)throw Error("Fixture pair did not start a real Flash match");
    if(index<23) {
      const quitter=players[index%2].userId;
      const {rows:[current]}=await db.query("SELECT version FROM gaming.matches WHERE id=$1",[matchId]);
      await matches.command(matchId,quitter,{commandId:randomUUID(),expectedVersion:current.version,action:{type:"resign"}});
    } else if(index===23) {
      await db.query("UPDATE gaming.matches SET disconnect_deadlines=$2 WHERE id=$1",[matchId,JSON.stringify([Date.now()-1,Date.now()-1])]);
      await matches.synchronize(matchId);
    }
    if(index===3) {
      const {rows:[saved]}=await db.query("SELECT flash FROM gaming.matches WHERE id=$1",[matchId]);
      const legacy={...saved.flash,policyVersion:1,sectorIndex:4};
      delete legacy.sectorMultipliersBps;delete legacy.matchupStartsAt;delete legacy.settingsVersion;delete legacy.probabilitiesBps;
      await db.query("UPDATE gaming.matches SET flash=$2 WHERE id=$1",[matchId,JSON.stringify(legacy)]);
    }
    if(index===7) await db.query("UPDATE gaming.matches SET flash=flash-'multiplierBps' WHERE id=$1",[matchId]);
    const {rows:[pot]}=await db.query("SELECT winner_id,status,commission_minor FROM economy_fiat.match_pots WHERE match_id=$1",[matchId]);
    const {rows:ledger}=await db.query("SELECT payout_minor::text FROM economy_fiat.flash_house_settlements WHERE match_id=$1",[matchId]);
    rows.push({matchId,entryFeeMinor:String(entryFeeMinor),multiplierBps:index===7?null:multiplierBps,winnerUserId:pot.winner_id,payoutMinor:ledger[0]?.payout_minor??null,status:index<23?"finished":index===23?"cancelled":"active",potStatus:pot.status});
    // Preserve database precision and deterministic order without changing game outcomes.
    await db.query("UPDATE gaming.matches SET created_at='2026-12-01T12:00:00Z'::timestamptz+$2*interval '1 second' WHERE id=$1",[matchId,index]);
  }
  for(const player of players)matches.online.delete(player.userId);
  const renamed="HistCambio_"+suffix;
  await users.profile(players[0].userId,{username:renamed,avatarId:"paisano"});
  const expectedStats=factors.map(multiplierBps=>({multiplierBps,appearances:String(rows.filter(row=>row.multiplierBps===multiplierBps).length)}));
  async function fingerprint() {
    const {rows:state}=await db.query("SELECT m.id,m.status,m.version,m.flash,p.status AS pot_status,p.winner_id,p.commission_minor,p.closed_at,(SELECT jsonb_agg(to_jsonb(s) ORDER BY s.user_id) FROM economy_fiat.match_settlements s WHERE s.match_id=m.id) AS settlements FROM gaming.matches m JOIN economy_fiat.match_pots p ON p.match_id=m.id ORDER BY m.id");
    return JSON.stringify(state);
  }
  return {admin,players,renamed,rows:rows.reverse(),expectedStats,fingerprint,
    async revoke(){await db.query("UPDATE identity.users SET role='user' WHERE id=$1",[admin.userId]);}};
}
