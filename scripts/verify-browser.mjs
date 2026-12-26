import { createServer } from "vite";
import { resolve } from "node:path";
import { chromium, expect } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { startBrowserApi } from "./browser-mail-fixture.mjs";
import { verifyAdmin } from "./verify-admin.mjs";
import { verifyLoginLimit } from "./verify-login-limit.mjs";
import { configurePanelBrowserMode } from "./panel-browser-mode.mjs";

const backend = resolve(process.env.TRUCO_BACKEND_ROOT || "../truco-back");
configurePanelBrowserMode(process.argv[2],process.env);
// Builds the shared API unless the coordinating runner already verified this exact build.
if (process.env.PANEL_BROWSER_SKIP_BACKEND_BUILD !== "1") execFileSync(
  process.execPath,
  [
    resolve(backend,"node_modules/typescript/bin/tsc"),
    "-p",
    resolve(backend,"tsconfig.json"),
  ],
  { stdio: "inherit" },
);
const app = await startBrowserApi();
let vite, browser;
try {
  vite = await createServer({
    server: {
      host: "127.0.0.1",
      port: 5177,
      strictPort: true,
      hmr: false,
      proxy: {
        "/api": { target: "http://127.0.0.1:3004", changeOrigin: true },
      },
    },
  });
  await vite.listen();
  browser = await chromium.launch();
  if (process.argv[2] === "verify-flash-availability") {
    const {verifyFlashAvailability}=await import("./verify-flash-availability.mjs");
    await verifyFlashAvailability(browser,"http://127.0.0.1:5177");
  } else if (process.argv[2] === "verify-flash-history") {
    const {verifyFlashHistory}=await import("./verify-flash-history.mjs");
    await verifyFlashHistory(browser,"http://127.0.0.1:5177");
  } else if (process.argv[2] === "verify-flash-admin") {
    const { verifyFlashAdmin } = await import("./verify-flash-admin.mjs");
    await verifyFlashAdmin(browser,"http://127.0.0.1:5177");
  } else if (process.argv[2] === "verify-login-limit") {
    console.log(JSON.stringify(await verifyLoginLimit(browser, "http://127.0.0.1:5177"), null, 2));
  } else if (process.argv[2] === "verify-tournament-recurrence") {
    console.log(JSON.stringify(await verifyAdmin(browser, "http://127.0.0.1:5177", { recurrenceOnly: true }), null, 2));
  } else if (process.argv[2] === "verify-portal-creators") {
    console.log(JSON.stringify(await verifyAdmin(browser,"http://127.0.0.1:5177",{creatorsOnly:true}),null,2));
  } else if (process.argv[2] === "verify-free-matches") {
    console.log(JSON.stringify(await verifyAdmin(browser, "http://127.0.0.1:5177", {freeMatchesOnly:true}), null, 2));
  } else {
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:5177");
  await expect(
    page.getByRole("heading", { name: "Entrá a la administración" }),
  ).toBeVisible();
  const images = JSON.parse(await readFile("src/asset-manifest.json", "utf8"));
  const decoded = await page.evaluate(async (urls) => {
    return Promise.all(
      urls.map(async (url) => {
        const image = new Image();
        image.src = url;
        await image.decode();
        return {
          url: image.currentSrc,
          width: image.naturalWidth,
          height: image.naturalHeight,
        };
      }),
    );
  }, Object.values(images));
  assert.ok(
    decoded.every(
      (image) =>
        image.url.startsWith("https://lapulperia.cloud/media/") &&
        image.width > 0 &&
        image.height > 0,
    ),
  );
  assert.ok(
    await page
      .locator("img")
      .evaluateAll((images) =>
        images.every((image) =>
          image.src.startsWith("https://lapulperia.cloud/media/"),
        ),
      ),
  );
  assert.equal(
    await page.locator('link[rel="icon"]').getAttribute("href"),
    images["economia/moneda.png"],
  );
  await mkdir("docs/evidence/002-imagenes-remotas", { recursive: true });
  await writeFile(
    "docs/evidence/002-imagenes-remotas/browser-images.json",
    JSON.stringify(
      {
        checkedAt: new Date().toISOString(),
        status: "passed",
        source:
          "Imágenes reales de lapulperia.cloud, sin interceptación ni copias locales",
        decoded,
      },
      null,
      2,
    ),
  );
  await mkdir("docs/evidence/001-panel-administracion", { recursive: true });
  await page.screenshot({
    path: "docs/evidence/001-panel-administracion/login-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 320, height: 844 });
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
  if (
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  )
    throw new Error("Login desborda a 320 px");
  await page.screenshot({
    path: "docs/evidence/001-panel-administracion/login-mobile.png",
    fullPage: true,
  });
  await page.close();
  console.log(
    JSON.stringify(
      await verifyAdmin(browser, "http://127.0.0.1:5177"),
      null,
      2,
    ),
  );
  console.log(JSON.stringify(await verifyLoginLimit(browser, "http://127.0.0.1:5177"), null, 2));
  }
} finally {
  await browser?.close();
  await vite?.close();
  await app.close();
}
