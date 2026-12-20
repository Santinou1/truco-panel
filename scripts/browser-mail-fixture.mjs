import { createRequire } from "node:module";
import { resolve, join, dirname, basename } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { randomInt, randomUUID } from "node:crypto";
const backend = resolve(process.env.TRUCO_BACKEND_ROOT || "../truco-back");
const require = createRequire(resolve(backend, "package.json"));
let fixture;
export function assertTestMail() {
  if (!fixture)
    throw new Error(
      "Ejecutar npm run test:browser para usar el proveedor de correo simulado.",
    );
}
let testPool;
let testApp;
export async function createTestFreeMatchPlayers() {
  assertTestMail();
  const { UsersService } = require("./dist/modules/users/users.service.js");
  const { SessionService } = require("./dist/modules/auth/session.service.js");
  const users = testApp.get(UsersService);
  const one = await users.google({sub:randomUUID(),email:`gratis-${randomUUID()}@example.test`,name:"Amiga Gratis"});
  const two = await users.guest(randomUUID(),"Invitado Gratis");
  await testPool.query('UPDATE economy.wallets SET balance=0 WHERE user_id=ANY($1::uuid[])',[[one,two]]);
  await testPool.query("UPDATE identity.users SET username=$2,avatar_id='paisana',profile_completed_at=now(),referral_prompt_resolved_at=now() WHERE id=$1",[one,'Gratis'+randomUUID().slice(0,8)]);
  await testPool.query("UPDATE identity.users SET avatar_id='paisano',profile_completed_at=now() WHERE id=$1",[two]);
  return Promise.all([one,two].map(async id => ({
    id,token:(await testApp.get(SessionService).create(id)).accessToken,
  })));
}

export async function testFreeMatchState(roomId) {
  assertTestMail();
  const {rows:[room]} = await testPool.query('SELECT id,match_id,currency,entry_fee,target,flor,referral_join_code,assigned_ranking_currency,assigned_win_points,assigned_loss_points FROM gaming.rooms WHERE id=$1',[roomId]);
  const {rows:balances} = await testPool.query('SELECT w.balance FROM economy.wallets w JOIN gaming.members m ON m.user_id=w.user_id WHERE m.room_id=$1',[roomId]);
  return {room,balances};
}

export async function createTestFreeMatchPortalAccount(ownerId, adminId) {
  assertTestMail();
  const { ReferralsService } = require("./dist/modules/referrals/referrals.service.js");
  const { PortalAuthService } = require("./dist/modules/referral-portal/portal-auth.service.js");
  const {code} = await testApp.get(ReferralsService).createCode(ownerId);
  return testApp.get(PortalAuthService).invite(adminId,randomUUID(),{code,email:"partidas-portal-"+randomUUID()+"@example.test",premium:false});
}

export async function createTestReferralOwner() {
  assertTestMail();
  const { UsersService } = require("./dist/modules/users/users.service.js");
  const { ReferralsService } = require("./dist/modules/referrals/referrals.service.js");
  const id = await testApp.get(UsersService).google({
    sub: randomUUID(), email: "referido-fixture@example.test", name: "Invitador de prueba",
  });
  return { id, summary: () => testApp.get(ReferralsService).summary(id) };
}

export async function createTestReferralLinks(code) {
  assertTestMail();
  const { UsersService } = require("./dist/modules/users/users.service.js");
  const { ReferralsService } = require("./dist/modules/referrals/referrals.service.js");
  const users = testApp.get(UsersService);
  const referrals = testApp.get(ReferralsService);
  for (const [name, alias, games] of [
    ["Amiga por empezar", "por-empezar", 0],
    ["Amigo en camino", "en-camino", 4],
    ["Amiga premiada", "premiada", 10],
  ]) {
    const sub = randomUUID();
    const id = await users.google({ sub, name, email: alias + "@example.test" });
    await referrals.link(id, code);
    await testPool.query(
      "UPDATE identity.referrals SET games=$2::smallint, rewarded_at=CASE WHEN $2::smallint=10 THEN now() END WHERE referred_id=$1",
      [id, games],
    );
  }
}

export async function createTestTransfers() {
  assertTestMail();
  const { UsersService } = require("./dist/modules/users/users.service.js");
  const email = `transferencias-${randomUUID()}@example.test`;
  const userId = await testApp.get(UsersService).google({
    sub: randomUUID(), email, name: "Titular de prueba",
  });
  const credited = randomUUID(), review = randomUUID(), issuanceError = randomUUID();
  const pending = randomUUID(), rejected = randomUUID();
  const providerReference = String(randomInt(1000000000, 1000000000000));
  const deposit = randomUUID();
  await testPool.transaction(async tx => {
    await tx.query("INSERT INTO identity.personas(user_id,details_ciphertext) VALUES($1,'private-fixture')", [userId]);
    for (const [id, cvu] of [[credited, "0000000000000000000001"], [review, "0000000000000000000002"], [issuanceError, null]]) {
      await tx.query(`
        INSERT INTO economy_fiat.deposit_orders(id,user_id,request_id,company_id,amount_minor,alias,cvu,attempts,expires_at)
        VALUES($1,$2,$3,'77',50000,$4,$5::text,1,CASE WHEN $5::text IS NOT NULL THEN now()+interval '30 minutes' END)
      `, [id, userId, randomUUID(), "fixture." + id, cvu]);
    }
    await tx.query(`
      INSERT INTO economy_fiat.deposit_transactions(id,order_id,company_id,provider_transaction_id,gross_minor,net_minor,review_reason)
      VALUES($1,$2,'77',$3,50000,48675,NULL),($4,$5,'77',$6,50000,48675,'origin_unconfirmed')
    `, [deposit, credited, providerReference, randomUUID(), review, String(randomInt(1000000000, 1000000000000))]);
    await tx.query("INSERT INTO economy_fiat.journal_entries(deposit_id,user_id,amount_minor) VALUES($1,$2,48675)",
      [deposit, userId]);
    await tx.query('UPDATE economy_fiat.deposit_transactions SET cresium_fee_minor=1325 WHERE order_id=$1',[review]);
    await tx.query(`
      INSERT INTO economy_fiat.cresium_audit(id,order_id,company_id,operation,outcome,http_status,response_ciphertext)
      VALUES($1,$2,'77','create_order','provider_error',500,'private-fixture')
    `, [randomUUID(), issuanceError]);
    await tx.query(`
      INSERT INTO economy_fiat.withdrawal_destinations(user_id,account_fingerprint,account_ciphertext,id)
      VALUES($1,'fixture','private-fixture',gen_random_uuid())
    `, [userId]);
    for (const id of [pending, rejected]) {
      await tx.query(`
        INSERT INTO economy_fiat.withdrawals(id,user_id,request_id,company_id,environment,amount_minor,
          account_fingerprint,account_type,account_suffix)
        VALUES($1,$2,$3,'77','sandbox',20000,'fixture','CBU','0001')
      `, [id, userId, randomUUID()]);
    }
    await tx.query(`
      UPDATE economy_fiat.withdrawals
      SET status='awaiting_signature',provider_address_id='123',provider_transaction_id=$2,net_minor=19350
      WHERE id=$1
    `, [pending, String(randomInt(1000000000, 1000000000000))]);
    await tx.query("UPDATE economy_fiat.withdrawals SET status='failed' WHERE id=$1", [rejected]);
    await tx.query(`
      INSERT INTO economy_fiat.cresium_audit(id,withdrawal_id,company_id,operation,outcome,http_status,created_at)
      SELECT gen_random_uuid(),$1,'77','withdrawal_lookup_transaction','received',200,now()-n*interval '1 second'
      FROM generate_series(1,50) AS n
    `, [rejected]);
  });
  return { email, userId, credited, review, issuanceError, rejected, providerReference };
}

// Only this isolated browser-test database is used; never creates a production admin.
export async function prepareTestAdmin(password) {
  assertTestMail();
  const email = "soporte@lapulperia.cloud";
  const { UsersService } = require("./dist/modules/users/users.service.js");
  const { passwordHash } = require("./dist/modules/auth/password.js");
  const existing = (
    await testPool.query(
      "SELECT id FROM identity.users WHERE kind='email' AND email=$1",
      [email],
    )
  ).rows[0];
  const userId =
    existing?.id ||
    (await testApp.get(UsersService).register({
      email,
      password,
      username: "SoporteAdminBrowser",
      avatarId: "paisano",
    }));
  await testPool.query("DELETE FROM identity.sessions WHERE user_id=$1", [
    userId,
  ]);
  await testPool.query(
    "DELETE FROM identity.email_challenges WHERE user_id=$1",
    [userId],
  );
  await testPool.query(
    "UPDATE identity.users SET role='user',email_verified_at=NULL WHERE id=$1",
    [userId],
  );
  await testPool.query(
    "UPDATE identity.email_credentials SET password_hash=$2 WHERE user_id=$1",
    [userId, await passwordHash(password)],
  );
  return { userId, email };
}
export async function revokeTestAdmin(userId) {
  assertTestMail();
  await testPool.query(
    "UPDATE identity.users SET role='user' WHERE id=$1 AND email='soporte@lapulperia.cloud'",
    [userId],
  );
}
export function testOtp(email) {
  const code = fixture?.inbox.get(email.toLowerCase())?.code;
  if (!code)
    throw new Error(
      "Usar npm run test:browser: OTP disponible únicamente en el proveedor simulado en memoria.",
    );
  return code;
}
export async function startBrowserApi(port = 3004) {
  require("reflect-metadata");
  const { Pool } = require("pg");
  const env = {
    ...require("dotenv").parse(
      await readFile(resolve(backend, ".env"), "utf8").catch(() => ""),
    ),
    ...process.env,
  };
  const dbUrl = new URL(env.TEST_DATABASE_URL || env.DATABASE_URL);
  const flashAdmin = process.env.PANEL_FLASH_BROWSER_TEST === "1";
  if (flashAdmin && !["localhost","127.0.0.1"].includes(dbUrl.hostname)) throw Error("Flash admin browser requires local PostgreSQL");
  const databaseName = process.env.PANEL_BROWSER_DATABASE_NAME || "pulperia_panel_browser_test";
  if (process.env.PANEL_FLASH_HISTORY_BROWSER_TEST === "1" && (!flashAdmin || databaseName !== "pulperia_panel_browser_flash_history_test"))
    throw Error("Flash history background fixture requires its dedicated test database");
  if (!/^pulperia_panel_browser(?:_[a-z0-9]+)*_test$/.test(databaseName))
    throw new Error("PANEL_BROWSER_DATABASE_NAME debe ser una base aislada pulperia_panel_browser_*_test");
  dbUrl.pathname = "/" + databaseName;
  const adminUrl = new URL(dbUrl);
  adminUrl.pathname = "/postgres";
  const admin = new Pool({ connectionString: adminUrl.toString() });
  try {
    if (
      !(
        await admin.query("SELECT 1 FROM pg_database WHERE datname=$1", [
          databaseName,
        ])
      ).rowCount
    )
      await admin.query(`CREATE DATABASE "${databaseName}"`);
  } finally {
    await admin.end();
  }
  const { migrate } = await import(
    pathToFileURL(resolve(backend, "scripts/migrate.mjs"))
  );
  await migrate(dbUrl.toString());
  const { emailFixture } = await import(
    pathToFileURL(resolve(backend, "tests/email-fixture.mjs"))
  );
  fixture = emailFixture();
  const { Test } = require("@nestjs/testing");
  const { AppModule } = require("./dist/app.module.js");
  const { CONFIG, readConfig } = require("./dist/config.js");
  const { configureApp } = require("./dist/bootstrap.js");
  const { EmailProvider } = require("./dist/modules/email/email.provider.js");
  const { Database } = require("./dist/database/database.module.js");
  const flashSecrets = flashAdmin ? await mkdtemp(join(tmpdir(), "pulperia-panel-flash-")) : null;
  if (flashSecrets) await Promise.all([
    writeFile(join(flashSecrets,"cresium_api_key"),"panel-browser-fixture-key"),
    writeFile(join(flashSecrets,"cresium_secret"),"panel-browser-fixture-secret"),
    writeFile(join(flashSecrets,"fiat_data_key"),Buffer.alloc(32,7).toString("base64")),
  ]);
  const config = readConfig({
    DATABASE_URL: dbUrl.toString(),
    ...fixture.config,
    NODE_ENV: "test",
    LOBBY_ACTIVITY_ENABLED: flashAdmin ? "0" : "1",
    ...(flashSecrets ? {FIAT_DEPOSITS_ENABLED:"1", CRESIUM_COMPANY_ID:"42", CRESIUM_ENVIRONMENT:"sandbox", CRESIUM_SECRETS_DIR:flashSecrets, CRESIUM_WEBHOOK_URL:`http://localhost:${port}/api/fiat/cresium/webhook`} : {}),
    PORT: String(port),
    ADMIN_PANEL_URL: "http://127.0.0.1:5177",
    APP_URL: `http://localhost:${port}`,
    ALLOWED_ORIGINS: `http://localhost:${port},http://localhost:5177,http://127.0.0.1:5177,http://127.0.0.1:5178,http://localhost:5175,http://127.0.0.1:5175`,
  });
  const { CRESIUM_FETCH } = require("./dist/modules/cresium/cresium.module.js");
  const builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(CONFIG)
    .useValue(config)
    .overrideProvider(CRESIUM_FETCH).useValue(() => { throw Error("El runner del panel no permite llamadas bancarias reales"); })
    .overrideProvider(EmailProvider)
    .useValue(fixture.provider)
    ;
  if (process.env.PANEL_FLASH_HISTORY_BROWSER_TEST === "1") {
    const { RealtimeService } = require("./dist/modules/realtime/realtime.module.js");
    builder.overrideProvider(RealtimeService).useValue({});
  }
  const module = await builder.compile();
  const app = configureApp(
    module.createNestApplication({ logger: false, rawBody: true }),
  );
  await app.listen(port, "127.0.0.1");
  testPool = app.get(Database);
  testApp = app;
  if (flashSecrets) {
    const close=app.close.bind(app);
    app.close=async()=>{try {await close();} finally {
      if (dirname(resolve(flashSecrets))!==resolve(tmpdir())||!basename(flashSecrets).startsWith("pulperia-panel-flash-"))throw Error("Unexpected fixture secrets path");
      await rm(flashSecrets,{recursive:true,force:true});
    }};
  }
  return app;
}

export async function prepareFlashAdminPlayers() {
  assertTestMail();
  const database=(await testPool.query("SELECT current_database() AS name")).rows[0].name;
  if(process.env.PANEL_FLASH_BROWSER_TEST!=="1"||database!=="pulperia_panel_browser_flash_test")throw Error("Flash admin fixture requires its isolated test database");
  const {UsersService}=require("./dist/modules/users/users.service.js");
  const {SessionService}=require("./dist/modules/auth/session.service.js");
  const users=testApp.get(UsersService),sessions=testApp.get(SessionService);
  const suffix=randomUUID().slice(0,6);
  async function account(name,email) {
    const userId=await users.google({sub:randomUUID(),email,name});
    const profile=await users.profile(userId,{username:name,avatarId:"paisano"});
    return {userId,username:profile.username,displayName:profile.displayName,token:(await sessions.create(userId)).accessToken};
  }
  const admin=await account("FlashAdmin_"+suffix,"soporte@lapulperia.cloud");
  const players=[];
  for(const prefix of ["FlashUno_","FlashDos_","FlashTres_"])players.push(await account(prefix+suffix,prefix+suffix+"@example.test"));
  return {
    admin,players,
    async revoke() {await testPool.query("UPDATE identity.users SET role='user' WHERE id=$1",[admin.userId]);},
    async auditCount() {return Number((await testPool.query("SELECT count(*) AS n FROM gaming.flash_settings_history")).rows[0].n);},
  };
}

export async function prepareFlashHistoryFixture() {
  assertTestMail();
  const {createFlashHistoryFixture}=await import("./flash-history-fixture.mjs");
  return createFlashHistoryFixture(testApp,testPool,backend);
}


let portalCreatorFixture;
export async function preparePortalCreatorFixture(adminId) {
  if(portalCreatorFixture)return portalCreatorFixture;
  assertTestMail();
  const {UsersService}=require('./dist/modules/users/users.service.js');
  const {SessionService}=require('./dist/modules/auth/session.service.js');
  const {ReferralsService}=require('./dist/modules/referrals/referrals.service.js');
  const {passwordHash}=require('./dist/modules/auth/password.js');
  const users=testApp.get(UsersService),refs=testApp.get(ReferralsService),suffix=randomUUID().slice(0,6);
  async function account(name){
    const id=await users.google({sub:randomUUID(),email:name+suffix+'@example.test',name});
    await users.profile(id,{username:name+suffix,avatarId:'paisano'});
    return {id,token:(await testApp.get(SessionService).create(id)).accessToken};
  }
  const owner=await account('TrucoGold'),players=[await account('GoldUno'),await account('GoldDos'),await account('GoldTres')],outsider=await account('Ajeno');
  const portal=await createTestFreeMatchPortalAccount(owner.id,adminId),password='AdministradorGold123!';
  await testPool.query('UPDATE identity.referral_portal_accounts SET password_hash=$2,activated_at=now() WHERE id=$1',[portal.id,await passwordHash(password)]);
  await testPool.query("UPDATE identity.referral_codes SET alias=NULL WHERE lower(alias)='trucogold'");
  await testPool.query("UPDATE identity.referral_codes SET alias='TrucoGold' WHERE code=$1",[portal.code]);
  portal.alias='TrucoGold';
  await testPool.query('UPDATE identity.users SET referral_prompt_resolved_at=now() WHERE id=ANY($1::uuid[])',[[...players.map(p=>p.id),outsider.id]]);
  for(const player of players)await testPool.query('INSERT INTO identity.referrals(referred_id,code) VALUES($1,$2)',[player.id,portal.code]);
  await testPool.query('UPDATE economy.wallets SET balance=0 WHERE user_id=ANY($1::uuid[])',[players.map(p=>p.id)]);
  return portalCreatorFixture={account:portal,password,players,outsider,async author(id){return (await testPool.query('SELECT assigned_portal_account_id FROM gaming.rooms WHERE id=$1',[id])).rows[0].assigned_portal_account_id;}};
}

// This fixture is guarded before creating any account or synthetic ARS ledger row.
// It is never callable against development, testing-public or production databases.
export async function prepareReferralRankingReleaseFixture({ funded = false } = {}) {
  assertTestMail();
  const actual = (await testPool.query("SELECT current_database() AS name")).rows[0].name;
  if (actual !== "pulperia_panel_browser_referral_release_test") throw Error("Ranking release fixture requires its dedicated isolated database");
  const { CONFIG } = require("./dist/config.js");
  const { UsersService } = require("./dist/modules/users/users.service.js");
  const { SessionService } = require("./dist/modules/auth/session.service.js");
  const { ReferralsService } = require("./dist/modules/referrals/referrals.service.js");
  const { PortalAuthService } = require("./dist/modules/referral-portal/portal-auth.service.js");
  const { passwordHash } = require("./dist/modules/auth/password.js");
  const { FiatCrypto } = require("./dist/modules/fiat/fiat-crypto.js");
  const { CresiumClient } = require("./dist/modules/cresium/cresium.module.js");
  const { randomBytes } = await import("node:crypto");
  Object.assign(testApp.get(CONFIG), { FIAT_DEPOSITS_ENABLED:funded?"1":"0",FIAT_WITHDRAWALS_ENABLED:"0",FIAT_DEPOSIT_PILOT:"0",CRESIUM_COMPANY_ID:"42",CRESIUM_ENVIRONMENT:"sandbox",liveCresiumTesting:false,liveCresiumProduction:false });
  const crypto = testApp.get(FiatCrypto); crypto.key = randomBytes(32);
  testApp.get(CresiumClient).request = async () => { throw Error("No external banking requests are allowed in this fixture"); };
  await testPool.query("UPDATE economy_fiat.game_settings SET enabled=$1,commission_bps=1000,min_entry_minor=100000",[funded]);
  const users=testApp.get(UsersService),sessions=testApp.get(SessionService),referrals=testApp.get(ReferralsService),portalAuth=testApp.get(PortalAuthService);
  const suffix=randomUUID().replaceAll("-","").slice(0,8);
  async function account(name,email=`${randomUUID()}@example.test`) {
    const id=await users.google({sub:randomUUID(),email,name});
    const profile=await users.profile(id,{username:name.replaceAll(" ","")+suffix,avatarId:"paisano"});
    await testPool.query("UPDATE identity.users SET referral_prompt_resolved_at=now() WHERE id=$1",[id]);
    return {id,name:profile.displayName,username:profile.username,token:(await sessions.create(id)).accessToken};
  }
  const admin=await account("RankingSoporte","soporte@lapulperia.cloud");
  let {rows:[codeOwner]}=await testPool.query("SELECT code,owner_id FROM identity.referral_codes WHERE lower(alias)='trucogold'");
  if(!codeOwner){
    const owner=await account("GoldOwner");
    const {code}=await referrals.createCode(owner.id); await referrals.setAlias(owner.id,"trucogold");
    codeOwner={code,owner_id:owner.id};
  }
  let {rows:[parent]}=await testPool.query("SELECT id,email FROM identity.referral_portal_accounts WHERE code=$1 AND role='admin'",[codeOwner.code]);
  if(!parent)parent=await portalAuth.invite(admin.id,randomUUID(),{code:codeOwner.code,email:`ranking-admin-${suffix}@example.test`,premium:true,commissionBps:250});
  const password="RankingPortalSoloPruebas123!";
  await testPool.query("UPDATE identity.referral_portal_accounts SET password_hash=$2,activated_at=now(),revoked_at=NULL,failed_attempts=0,locked_until=NULL WHERE id=$1",[parent.id,await passwordHash(password)]);
  await testPool.query("UPDATE identity.referral_partners SET enabled=true,commission_bps=250 WHERE code=$1",[codeOwner.code]);
  const players=[await account("GoldUno"),await account("GoldDos"),await account("GoldTres")],outsider=await account("Ajeno");
  for(const player of players)await referrals.link(player.id,codeOwner.code);
  if(!funded){
    // Keep the canonical signup bonus, then model it spent before the measured game.
    // The fixture stays balanced and proves free play with zero available PLAY_CHIP.
    const {WalletService}=require("./dist/modules/wallet/wallet.service.js");
    const wallet=testApp.get(WalletService);
    await testPool.transaction(async tx=>{
      for(const player of players){
        const balance=await wallet.lockBalance(tx,player.id);
        if(balance>0)await wallet.purchase(tx,player.id,balance,"free-ranking-fixture:"+randomUUID());
      }
    });
  }
  if(funded){
    const fundedIds=players.map(player=>player.id);
    await prepareReferralRankingReleaseProfiles(fundedIds);
    await creditReferralRankingReleasePlayers(fundedIds);
  }
  return {admin,parent:{...parent,password},players,outsider,code:codeOwner.code,alias:"trucogold"};
}

export async function referralRankingReleaseState(roomId) {
  assertTestMail();
  if((await testPool.query("SELECT current_database() AS name")).rows[0].name!=="pulperia_panel_browser_referral_release_test")throw Error("Wrong ranking fixture database");
  const {rows:[room]}=await testPool.query("SELECT id,match_id,status,player_count,rules_variant,target,flor,currency,entry_fee,referral_ranking_code,commission_bps,assigned_portal_account_id,assigned_win_points,assigned_loss_points,(SELECT m.created_at FROM gaming.matches m WHERE m.id=r.match_id) AS match_started_at FROM gaming.rooms r WHERE r.id=$1",[roomId]);
  const {rows:entries}=await testPool.query("SELECT user_id,stake_minor FROM economy_fiat.match_entries WHERE match_id=$1 ORDER BY seat",[room?.match_id??null]);
  const {rows:premium}=await testPool.query("SELECT code,commission_bps FROM economy_fiat.referral_match_seats WHERE match_id=$1 ORDER BY user_id",[room?.match_id??null]);
  const {rows:credits}=await testPool.query("SELECT code,bps,amount_minor FROM economy_fiat.referral_commissions WHERE match_id=$1",[room?.match_id??null]);
  const {rows:members}=await testPool.query("SELECT user_id,seat,ready FROM gaming.members WHERE room_id=$1 ORDER BY seat",[roomId]);
  return {room,entries,premium,credits,members};
}

async function assertReferralRankingReleaseDatabase() {
  assertTestMail();
  if((await testPool.query("SELECT current_database() AS name")).rows[0].name!=="pulperia_panel_browser_referral_release_test")throw Error("Wrong ranking fixture database");
}

export async function prepareReferralRankingReleaseProfiles(userIds) {
  await assertReferralRankingReleaseDatabase();
  const { FiatCrypto }=require("./dist/modules/fiat/fiat-crypto.js");
  const crypto=testApp.get(FiatCrypto);
  const bank={type:"CBU",value:"0000000000000000000001",uuid:"20000000001"};
  for(const id of userIds){
    await testPool.query("INSERT INTO identity.personas(user_id,details_ciphertext) VALUES($1,'isolated-ranking-fixture-only')",[id]);
    await testPool.query("INSERT INTO economy_fiat.withdrawal_destinations(user_id,account_fingerprint,account_ciphertext,id) VALUES($1,$2,$3,$4)",[id,crypto.accountFingerprint(bank.value),crypto.encrypt(JSON.stringify(bank),"origin:"+id),randomUUID()]);
  }
}

export async function creditReferralRankingReleasePlayers(userIds) {
  await assertReferralRankingReleaseDatabase();
  for(const id of userIds){
    const order=randomUUID(),deposit=randomUUID(),amount=1000000;
    await testPool.query("INSERT INTO economy_fiat.deposit_orders(id,user_id,request_id,company_id,amount_minor,alias) VALUES($1,$2,$3,'42',$4,$5)",[order,id,randomUUID(),amount,"fixture-"+order]);
    await testPool.query("INSERT INTO economy_fiat.deposit_transactions(id,order_id,company_id,provider_transaction_id,gross_minor,net_minor) VALUES($1,$2,'42',$3,$4,$4)",[deposit,order,randomUUID(),amount]);
    await testPool.query("INSERT INTO economy_fiat.journal_entries(deposit_id,user_id,amount_minor) VALUES($1,$2,$3)",[deposit,id,amount]);
  }
}

export async function inspectReferralRankingReleasePlayers(userIds) {
  await assertReferralRankingReleaseDatabase();
  const {fiatBalances}=require("./dist/modules/fiat/fiat-balances.js");
  const result=[];
  for(const id of userIds){
    const {rows:[counts]}=await testPool.query(`SELECT
      (SELECT count(*)::int FROM gaming.matches WHERE $1::uuid=ANY(players)) AS matches,
      (SELECT count(*)::int FROM identity.personas WHERE user_id=$1) AS personas,
      (SELECT count(*)::int FROM economy_fiat.withdrawal_destinations WHERE user_id=$1) AS destinations,
      (SELECT count(*)::int FROM economy_fiat.deposit_orders WHERE user_id=$1) AS deposits,
      (SELECT count(*)::int FROM economy_fiat.deposit_transactions d JOIN economy_fiat.deposit_orders o ON o.id=d.order_id WHERE o.user_id=$1) AS depositTransactions,
      (SELECT count(*)::int FROM economy_fiat.journal_entries WHERE user_id=$1) AS journals,
      (SELECT count(*)::int FROM economy_fiat.match_entries WHERE user_id=$1) AS entries,
      (SELECT count(*)::int FROM economy_fiat.match_settlements WHERE user_id=$1) AS settlements,
      (SELECT count(*)::int FROM economy_fiat.withdrawals WHERE user_id=$1) AS withdrawals,
      (SELECT count(*)::int FROM economy_fiat.referral_commissions WHERE owner_id=$1) AS commissions,
      (SELECT balance FROM economy.wallets WHERE user_id=$1) AS "walletBalance",
      (SELECT count(*)::int FROM economy.movements WHERE user_id=$1) AS "walletMovements",
      (SELECT COALESCE(sum(amount),0)::text FROM economy.movements WHERE user_id=$1) AS "walletMovementSum"`,[id]);
    const balance=await fiatBalances(testPool,id,["42","sandbox"]);
    result.push({...counts,balanceMinor:balance.balance_minor,availableMinor:balance.available_balance_minor});
  }
  return result;
}

export async function expireReferralRankingReleaseInvitation(roomId) {
  await assertReferralRankingReleaseDatabase();
  const result=await testPool.query("UPDATE gaming.rooms SET expires_at=now()-interval '1 second' WHERE id=$1 AND referral_ranking_code IS NOT NULL AND match_id IS NULL",[roomId]);
  if(result.rowCount!==1)throw Error("Expected one isolated unstarted ranking invitation");
}

export async function cancelReferralRankingReleaseMatch(matchId) {
  await assertReferralRankingReleaseDatabase();
  const {MatchesService}=require("./dist/modules/matches/matches.service.js");
  await testPool.transaction(tx=>testApp.get(MatchesService).cancelTournamentMatch(tx,matchId));
}

export async function prepareLegacyReferralRankingReleaseInvitation(accountId, key) {
  await assertReferralRankingReleaseDatabase();
  const {Receipts}=require("./dist/modules/online/online.module.js");
  const {rows:[authority]}=await testPool.query("SELECT a.code,c.owner_id FROM identity.referral_portal_accounts a JOIN identity.referral_codes c ON c.code=a.code WHERE a.id=$1 AND a.role='admin' AND a.revoked_at IS NULL",[accountId]);
  if(!authority)throw Error("Expected active isolated portal administrator");
  return testPool.transaction(tx=>testApp.get(Receipts).run(tx,"room:open-referral-ranking:"+accountId,authority.owner_id,key,{target:15,flor:false},async()=>{
    const roomId=randomUUID();
    const {rows:[room]}=await tx.query(`INSERT INTO gaming.rooms(id,creator_id,target,flor,entry_fee,currency,commission_bps,visibility,expires_at,assigned_by,assigned_win_points,assigned_loss_points,assigned_portal_account_id,referral_join_code,referral_ranking_code)
      VALUES($1,$2,15,false,100000,'ARS',1000,'private',now()+interval '24 hours',$2,2,1,$3,$4,$4) RETURNING expires_at AS "expiresAt"`,[roomId,authority.owner_id,accountId,authority.code]);
    return {roomId,path:"/invitacion/"+roomId,...room,rankingCurrency:"ARS",entryFee:100000,referralCode:authority.code,commissionBps:1000};
  }));
}
