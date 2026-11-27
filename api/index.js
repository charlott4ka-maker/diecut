import { TOKEN, tg, ensureWebhook, webhookSecret, verifyInitData, unsignFileId } from "../server/telegram.js";
import { handleUpdate } from "../server/bot.js";
import { addSticker, packInfo, listPacks } from "../server/sticker.js";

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

// A rejected request wrote nothing to the logs before, so a failure in the
// wild was invisible. Every refusal now leaves one line.
function refuse(res, code, error, note) {
  console.error("refused", code, error, note || "");
  return json(res, code, { error });
}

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
      if (!u) return refuse(res, 401, "auth", "photo");
      const fileId = unsignFileId(url.searchParams.get("p") || "");
      if (!fileId) return refuse(res, 400, "file", "bad signature");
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
      if (!u) return refuse(res, 401, "auth", "pack");
      return json(res, 200, await packInfo(u.id));
    }

    // The packs this person owns, so the editor can offer a choice.
    if (route === "packs") {
      const u = user(req);
      if (!u) return refuse(res, 401, "auth", "packs");
      return json(res, 200, { packs: await listPacks(u.id) });
    }

    // --- Add the finished sticker to the user's pack ----------------------
    if (route === "sticker") {
      if (req.method !== "POST") return json(res, 405, { error: "method" });
      const u = user(req);
      if (!u) return refuse(res, 401, "auth", "sticker");
      const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
      const webp = Buffer.from(String(body.image || ""), "base64");
      if (webp.length < 100 || webp.length > MAX_STICKER_BYTES) return refuse(res, 400, "size", webp.length + " bytes");
      const isWebp = webp.toString("latin1", 0, 4) === "RIFF" && webp.toString("latin1", 8, 12) === "WEBP";
      const isPng = webp.toString("latin1", 1, 4) === "PNG";
      if (!isWebp && !isPng) return refuse(res, 400, "format", "neither webp nor png");

      // Either an existing pack of theirs, or a title for a new one.
      const target = body.pack ? { name: String(body.pack).slice(0, 64) }
        : body.title ? { title: String(body.title).slice(0, 64) }
        : null;
      const out = await addSticker({
        userId: u.id, userName: u.name, lang: u.lang,
        image: webp, png: isPng, emoji: String(body.emoji || "⭐").slice(0, 8), target,
      });

      // Send the sticker into the chat so it is one tap away right now. The
      // file id comes back with the add, so the set is not read a second time.
      if (out.fileId) await tg("sendSticker", { chat_id: u.id, sticker: out.fileId }).catch(() => {});
      return json(res, 200, out);
    }

    return json(res, 404, { error: "route" });
  } catch (e) {
    console.error("api", route, e);
    return json(res, 500, { error: "server", detail: String(e.message || e).slice(0, 200) });
  }
}
