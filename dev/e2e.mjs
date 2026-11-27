// End to end check of the editor in a real browser: picks a photo, waits for
// the cutout, and reports the size of every rim setting. Telegram is not
// involved, so it only covers everything up to "Add to my stickers".
//
//   npm i -D playwright && npx playwright install chromium
//   node dev/server.js &
//   node dev/e2e.mjs path/to/photo.jpg
import { chromium } from "playwright";

const photo = process.argv[2];
if (!photo) { console.error("usage: node dev/e2e.mjs <photo>"); process.exit(1); }

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));

await page.goto(process.env.URL || "http://localhost:3000", { waitUntil: "domcontentloaded" });
await page.waitForSelector("#s-start:not([hidden])");
await page.screenshot({ path: "e2e-start.png" });

const t0 = Date.now();
await page.setInputFiles("#file", photo);
await page.waitForSelector("#s-result:not([hidden])", { timeout: 180000 });
await page.screenshot({ path: "e2e-result.png" });

const sizes = await page.evaluate(async () => {
  const { encodeSticker } = await import("/lib/diecut.js");
  const out = {};
  for (const rim of [0, 0.022, 0.034, 0.05]) {
    const s = window.__probe(rim);
    const b = await encodeSticker(s.canvas);
    out[rim] = { type: b.type, kb: Math.round(b.size / 1024), size: `${s.width}x${s.height}` };
  }
  return out;
});

const unauth = await page.evaluate(() =>
  fetch("/api/sticker", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).then((r) => r.status));

console.log(JSON.stringify({ totalMs: Date.now() - t0, sizes, unauthShouldBe401: unauth, errors }, null, 2));
await browser.close();

// Every sticker must have one side of exactly 512 px, or Telegram rejects it.
for (const [rim, v] of Object.entries(sizes)) {
  const [w, h] = v.size.split("x").map(Number);
  if (Math.max(w, h) !== 512) { console.error("bad size for rim " + rim + ": " + v.size); process.exit(1); }
  if (v.kb > 512) { console.error("too big for rim " + rim + ": " + v.kb + " KB"); process.exit(1); }
}
if (unauth !== 401) { console.error("unauthenticated POST was not rejected"); process.exit(1); }
if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
console.log("ok");
