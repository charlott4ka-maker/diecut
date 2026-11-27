// Puts the bot's public texts where they can be reviewed and changed with the
// rest of the copy, instead of only living inside BotFather.
//
//   BOT_TOKEN=... node dev/configure-bot.mjs
//
// Behind an HTTPS proxy add NODE_USE_ENV_PROXY=1: Node's built-in fetch does
// not read HTTPS_PROXY on its own and fails with a bare "fetch failed".
//
// Safe to re-run: every call overwrites the stored value.

const TOKEN = process.env.BOT_TOKEN;
if (!TOKEN) { console.error("BOT_TOKEN is not set"); process.exit(1); }

// "" is the fallback shown to every language without its own text.
const NAME = {
  "": "Sticker Maker | Photo to Sticker | Diecut",
  ru: "Стикеры из фото | Наклейки | Sticker Maker",
  uk: "Стікери з фото | Наліпки | Sticker Maker",
};

const SHORT = {
  "": "I turn photos into stickers: background out, white outline, soft shadow. Straight into your own pack.",
  ru: "Делаю стикеры из фото: вырезаю фон, добавляю белую обводку и мягкую тень. Готовая наклейка сразу в твоём паке.",
  uk: "Роблю стікери з фото: вирізаю тло, додаю білу обводку і м'яку тінь. Готова наліпка одразу у твоєму паку.",
};

const DESC = {
  "": "Send me a photo and I will turn it into a sticker: background cut out, white outline, soft shadow.\n\n"
    + "The sticker goes straight into your own pack, so you can send it in any chat right away. You pick the outline, the shadow and the emoji.\n\n"
    + "The background is cut out on your phone, so the photo never leaves it.",
  ru: "Пришли фото, и я сделаю из него стикер: вырежу фон, добавлю белую обводку и мягкую тень.\n\n"
    + "Наклейка сразу ляжет в твой личный пак, и её можно слать в любой чат. Обводку, тень и эмодзи выбираешь сам.\n\n"
    + "Фон вырезается прямо в твоём телефоне, фото никуда не уходит.",
  uk: "Надішли фото, і я зроблю з нього стікер: виріжу тло, додам білу обводку і м'яку тінь.\n\n"
    + "Наліпка одразу ляже у твій власний пак, і її можна надсилати в будь-який чат. Обводку, тінь та емодзі обираєш сам.\n\n"
    + "Тло вирізається просто у твоєму телефоні, фото нікуди не йде.",
};

const CMDS = {
  "": [["start", "Open the editor"], ["pack", "My sticker pack"]],
  ru: [["start", "Открыть редактор"], ["pack", "Мой пак наклеек"]],
  uk: [["start", "Відкрити редактор"], ["pack", "Мій пак наліпок"]],
};

// The egress path drops a connection now and then, so every call retries.
async function call(method, payload) {
  let last;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(30000),
      });
      return await r.json();
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
  }
  return { ok: false, description: String(last) };
}

const lang = (c) => (c ? { language_code: c } : {});
let failed = 0;

for (const [code, v] of Object.entries(NAME)) {
  if (v.length > 64) { console.error(`name ${code}: too long`); failed++; continue; }
  const r = await call("setMyName", { name: v, ...lang(code) });
  console.log(`setMyName        ${(code || "default").padEnd(8)} ${v.length.toString().padStart(3)}  ${r.ok ? "ok" : "FAILED " + r.description}`);
  if (!r.ok) failed++;
}
for (const [code, v] of Object.entries(SHORT)) {
  if (v.length > 120) { console.error(`short ${code}: ${v.length} > 120`); failed++; continue; }
  const r = await call("setMyShortDescription", { short_description: v, ...lang(code) });
  console.log(`setMyShortDesc   ${(code || "default").padEnd(8)} ${v.length.toString().padStart(3)}  ${r.ok ? "ok" : "FAILED " + r.description}`);
  if (!r.ok) failed++;
}
for (const [code, v] of Object.entries(DESC)) {
  if (v.length > 512) { console.error(`description ${code}: ${v.length} > 512`); failed++; continue; }
  const r = await call("setMyDescription", { description: v, ...lang(code) });
  console.log(`setMyDescription ${(code || "default").padEnd(8)} ${v.length.toString().padStart(3)}  ${r.ok ? "ok" : "FAILED " + r.description}`);
  if (!r.ok) failed++;
}
for (const [code, v] of Object.entries(CMDS)) {
  const commands = v.map(([command, description]) => ({ command, description }));
  const r = await call("setMyCommands", { commands, ...lang(code) });
  console.log(`setMyCommands    ${(code || "default").padEnd(8)}      ${r.ok ? "ok" : "FAILED " + r.description}`);
  if (!r.ok) failed++;
}

process.exit(failed ? 1 : 0);
