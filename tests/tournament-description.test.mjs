import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { createServer } from "vite";

const server = await createServer({
  configFile: false,
  appType: "custom",
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
after(() => server.close());
const { TournamentDescription } = await server.ssrLoadModule(
  "/src/components/TournamentDescription.tsx",
);
async function render(description) {
  const stream = await renderToReadableStream(
    createElement(TournamentDescription, { description }),
  );
  await stream.allReady;
  return (await new Response(stream).text()).replaceAll("<!-- -->", "");
}

test("respeta texto simple, líneas y Markdown sin alterar el título de la página", async () => {
  assert.equal(await render("   "), "");
  assert.match(await render("Sin flor\n30 tantos"), /Sin flor\n30 tantos/);
  assert.match(await render("Sin flor  \n30 tantos"), /Sin flor\n30 tantos/);
  const html = await render("# La copa\n\n- **Premio**\n- *Entrada* 🪙");
  assert.match(html, /<h3>La copa<\/h3>/);
  assert.match(html, /<ul>[\s\S]*<li><strong>Premio<\/strong><\/li>/);
  assert.match(html, /<li><em>Entrada<\/em> 🪙<\/li>/);
});

test("separa los renglones del anuncio pegado sin mover el emoji final", async () => {
  const html = await render("🏆 **Copa** 🪙 Entrada: 5.000. 💰 Premio: 40.000. ¡Jugá! 🃏");
  assert.equal(html.match(/class="emoji-line"/g)?.length, 3);
  assert.match(html, /🏆 <strong>Copa<\/strong>/);
  assert.match(html, /💰 Premio: 40.000\.<\/p>/);
  assert.match(html, /<p>¡Jugá! 🃏<\/p>/);
  assert.match(await render("🏆 \\*\\*Copa\\*\\*"), /<strong>Copa<\/strong>/);
});

test("el anuncio no genera HTML activo, enlaces ni cargas externas", async () => {
  const html = await render(
    '<img src=x onerror="alert(1)">\n\n[Premio](javascript:alert) ![Texto](https://example.org/img.png) <https://example.org>',
  );
  assert.doesNotMatch(html, /<(?:a|img|script|iframe|link)\b/i);
  assert.match(html, /&lt;img/);
  assert.match(html, /Premio/);
  assert.match(html, /Texto/);
});
