import { TOKEN, tg, ensureWebhook, webhookSecret, verifyInitData, unsignFileId } from "../server/telegram.js";
import { handleUpdate } from "../server/bot.js";
import { addSticker, packInfo } from "../server/sticker.js";

const MAX_STICKER_BYTES = 512 * 1024;   // Telegram's limit for a static sticker file

const json = (res, code, body) => {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
};

function readBody(req, limit = 2_000_000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) { reject(new Error("too_big")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

const user = (req) => verifyInitData(req.headers["x-init-data"] || "");

export default async function handler(req, res) {
  const url = new URL(req.url, "http://localhost");
  const route = url.pathname.replace(/^\/api\/?/, "").split("/")[0];

  try {
    // Any request but the webhook itself is a chance to register the webhook,
    // so a fresh deployment only needs one visit to /api/health.
    if (route !== "tg") await ensureWebhook();

    if (route === "health") return json(res, 200, { ok: true, bot: !!TOKEN });

    // --- Telegram webhook -------------------------------------------------
    if (route === "tg") {
      if (req.method !== "POST") return json(res, 405, { error: "method" });
      if (req.headers["x-telegram-bot-api-secret-token"] !== webhookSecret()) return json(res, 401, { error: "secret" });
      const update = JSON.parse((await readBody(req)).toString("utf8") || "{}");
      // Answer Telegram first; a slow reply makes it retry the update.
      json(res, 200, { ok: true });
      await handleUpdate(update).catch((e) => console.error("update", e));
      return;
    }

    // --- Photo the bot received, handed to the editor ---------------------
    if (route === "photo") {
      const u = user(req);
      if (!u) return json(res, 401, { error: "auth" });
      const fileId = unsignFileId(url.searchParams.get("p") || "");
      if (!fileId) return json(res, 400, { error: "file" });
      const f = await tg("getFile", { file_id: fileId });
      if (!f?.ok) return json(res, 404, { error: "file" });
      const r = await fetch(`https://api.telegram.org/file/bot${TOKEN}/${f.result.file_path}`, { signal: AbortSignal.timeout(20000) });
      if (!r.ok) return json(res, 502, { error: "fetch" });
      const buf = Buffer.from(await r.arrayBuffer());
      const ext = (f.result.file_path.split(".").pop() || "jpg").toLowerCase();
      res.statusCode = 200;
      res.setHeader("Content-Type", ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg");
      res.setHeader("Cache-Control", "private, max-age=600");
      return res.end(buf);
    }

    // --- How many stickers the user has -----------------------------------
    if (route === "pack") {
      const u = user(req);
      if (!u) return json(res, 401, { error: "auth" });
      return json(res, 200, await packInfo(u.id));
    }

    // --- Add the finished sticker to the user's pack ----------------------
    if (route === "sticker") {
      if (req.method !== "POST") return json(res, 405, { error: "method" });
      const u = user(req);
      if (!u) return json(res, 401, { error: "auth" });
      const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
      const webp = Buffer.from(String(body.image || ""), "base64");
      if (webp.length < 100 || webp.length > MAX_STICKER_BYTES) return json(res, 400, { error: "size" });
      const isWebp = webp.toString("latin1", 0, 4) === "RIFF" && webp.toString("latin1", 8, 12) === "WEBP";
      const isPng = webp.toString("latin1", 1, 4) === "PNG";
      if (!isWebp && !isPng) return json(res, 400, { error: "format" });

      const out = await addSticker({ userId: u.id, userName: u.name, lang: u.lang, image: webp, png: isPng, emoji: String(body.emoji || "⭐").slice(0, 8) });

      // Send the sticker into the chat so it is one tap away right now.
      await tg("sendSticker", { chat_id: u.id, sticker: (await lastFileId(out.name)) || undefined }).catch(() => {});
      return json(res, 200, out);
    }

    return json(res, 404, { error: "route" });
  } catch (e) {
    console.error("api", route, e);
    return json(res, 500, { error: "server", detail: String(e.message || e).slice(0, 200) });
  }
}

// file_id of the sticker we just added, so we can echo it into the chat.
async function lastFileId(name) {
  const set = await tg("getStickerSet", { name });
  const list = set?.result?.stickers || [];
  return list.length ? list[list.length - 1].file_id : null;
}
