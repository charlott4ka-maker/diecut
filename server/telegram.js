import crypto from "crypto";

// ---------------------------------------------------------------------------
// Thin Telegram Bot API client plus the two signature schemes we rely on:
// Mini App initData (Telegram signs it, we verify) and our own file-id
// signature (we sign it, we verify), which lets the editor open a photo the
// bot received without a database and without exposing the bot token.
// ---------------------------------------------------------------------------

export const TOKEN = process.env.BOT_TOKEN || "";
const API = (method) => `https://api.telegram.org/bot${TOKEN}/${method}`;

export async function tg(method, body) {
  const r = await fetch(API(method), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  return r.json().catch(() => ({ ok: false, description: "bad_json" }));
}

// Multipart call, used for uploadStickerFile (the only method here that sends
// real bytes rather than a file_id).
export async function tgUpload(method, fields, file) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, String(v));
  if (file) fd.set(file.field, new Blob([file.data], { type: file.type }), file.name);
  const r = await fetch(API(method), { method: "POST", body: fd, signal: AbortSignal.timeout(30000) });
  return r.json().catch(() => ({ ok: false, description: "bad_json" }));
}

// Public URL of this deployment: explicit PUBLIC_URL, else Vercel's domain.
export function publicUrl() {
  const u = process.env.PUBLIC_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL : "");
  return u.replace(/\/+$/, "");
}

export const webhookSecret = () => crypto.createHash("sha256").update("diecut-webhook:" + TOKEN).digest("hex").slice(0, 48);

// Registers the webhook on a cold start, so deploying is all it takes.
let webhookDone = false;
export async function ensureWebhook() {
  if (webhookDone || !TOKEN) return;
  webhookDone = true;
  const base = publicUrl();
  if (!base) return;
  const url = base + "/api/tg";
  try {
    const info = await tg("getWebhookInfo", {});
    if (info?.result?.url === url) return;
    const r = await tg("setWebhook", { url, secret_token: webhookSecret(), allowed_updates: ["message"] });
    console.log("setWebhook", url, r?.ok);
    // The button next to the input field opens the editor. This is the
    // fallback for every language; /start sets a translated one per chat.
    await setMenuButton(null, "Sticker");
  } catch (e) { console.error("setWebhook failed", e.message); }
}

// Telegram takes one menu button label per chat, with no translations of its
// own, so it is set per chat once we know the person's language.
export async function setMenuButton(chatId, text) {
  const base = publicUrl();
  if (!base) return;
  return tg("setChatMenuButton", {
    ...(chatId ? { chat_id: chatId } : {}),
    menu_button: { type: "web_app", text, web_app: { url: base + "/" } },
  });
}

// --- Mini App initData -----------------------------------------------------

// Verify initData per Telegram's algorithm and return the user, or null.
// maxAgeSec guards against a replayed initData from an old session.
//
// The data-check-string is "all received fields except hash", so the
// "signature" field Telegram adds for third-party Ed25519 validation counts
// too. Dropping it was a real bug: every request from a current Telegram
// client failed the check. The hash is still compared against the variant
// without it, since only Telegram can produce either one.
export function verifyInitData(initData, maxAgeSec = 86400) {
  try {
    if (!initData || !TOKEN) return null;
    const params = new URLSearchParams(initData);
    const hash = params.get("hash");
    if (!hash) return null;
    params.delete("hash");

    const secret = crypto.createHmac("sha256", "WebAppData").update(TOKEN).digest();
    const check = (entries) => {
      const data = entries.sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join("\n");
      const calc = crypto.createHmac("sha256", secret).update(data).digest("hex");
      return calc.length === hash.length && crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(hash));
    };
    const all = [...params.entries()];
    if (!check(all) && !check(all.filter(([k]) => k !== "signature"))) return null;

    const authDate = Number(params.get("auth_date") || 0);
    if (!authDate || Date.now() / 1000 - authDate > maxAgeSec) return null;
    const user = JSON.parse(params.get("user") || "{}");
    if (!user.id) return null;
    return { id: Number(user.id), name: user.first_name || "", lang: lang(user.language_code) };
  } catch { return null; }
}

export const lang = (code) => {
  const c = String(code || "").toLowerCase();
  return c.startsWith("uk") ? "uk" : c.startsWith("ru") ? "ru" : "en";
};

// --- Signed file ids -------------------------------------------------------
// The bot puts "<file_id>.<sig>" in the Mini App URL; /api/photo only serves a
// file id that carries our signature, so nobody can read arbitrary files by
// guessing ids.

const fileSig = (fileId) => crypto.createHmac("sha256", TOKEN).update("diecut-file:" + fileId).digest("base64url").slice(0, 16);
export const signFileId = (fileId) => `${fileId}.${fileSig(fileId)}`;
export function unsignFileId(signed) {
  const i = String(signed || "").lastIndexOf(".");
  if (i < 1) return null;
  const id = signed.slice(0, i), sig = signed.slice(i + 1);
  const want = fileSig(id);
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  return id;
}
