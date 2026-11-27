import { tg, tgUpload } from "./telegram.js";

// ---------------------------------------------------------------------------
// One sticker pack per user, owned by the user, created and filled by the bot.
// Telegram itself is the database: the pack name is derived from the user id,
// so there is nothing to store on our side.
// ---------------------------------------------------------------------------

const MAX_PER_PACK = 120;   // Telegram's limit for a regular sticker set
const MAX_PACKS = 10;

let cachedUsername = null;
export async function botUsername() {
  if (cachedUsername) return cachedUsername;
  const me = await tg("getMe", {});
  if (!me?.ok) throw new Error("getMe failed: " + (me?.description || ""));
  cachedUsername = me.result.username;
  return cachedUsername;
}

// index 0 -> d123_by_bot, index 1 -> d123x2_by_bot, ...
export const packName = (userId, index, username) =>
  `d${userId}${index ? "x" + (index + 1) : ""}_by_${username}`;

const TITLE = {
  uk: (n, i) => `Наклейки${n ? " " + n : ""}${i ? " " + (i + 1) : ""}`,
  ru: (n, i) => `Наклейки${n ? " " + n : ""}${i ? " " + (i + 1) : ""}`,
  en: (n, i) => `${n ? n + "'s " : ""}diecut${i ? " " + (i + 1) : ""}`,
};

const notFound = (r) => /not found|STICKERSET_INVALID|STICKERSET_NOT_MODIFIED/i.test(r?.description || "");

// Adds one static sticker to the user's pack, creating the pack when needed.
// Returns { name, link, created, count }.
export async function addSticker({ userId, userName, lang = "en", image, png = false, emoji }) {
  const username = await botUsername();
  const emojiList = [emoji || "⭐"];

  const up = await tgUpload("uploadStickerFile",
    { user_id: userId, sticker_format: "static" },
    { field: "sticker", data: image, type: png ? "image/png" : "image/webp", name: png ? "sticker.png" : "sticker.webp" });
  if (!up?.ok) throw new Error("upload failed: " + (up?.description || ""));
  const fileId = up.result.file_id;

  for (let i = 0; i < MAX_PACKS; i++) {
    const name = packName(userId, i, username);
    const set = await tg("getStickerSet", { name });

    if (!set?.ok) {
      if (!notFound(set)) throw new Error("getStickerSet failed: " + (set?.description || ""));
      const title = (TITLE[lang] || TITLE.en)(userName, i).slice(0, 64);
      const made = await tg("createNewStickerSet", {
        user_id: userId, name, title,
        stickers: [{ sticker: fileId, format: "static", emoji_list: emojiList }],
      });
      if (!made?.ok) throw new Error("createNewStickerSet failed: " + (made?.description || ""));
      return { name, link: `https://t.me/addstickers/${name}`, created: true, count: 1 };
    }

    const count = (set.result.stickers || []).length;
    if (count >= MAX_PER_PACK) continue;

    const added = await tg("addStickerToSet", {
      user_id: userId, name,
      sticker: { sticker: fileId, format: "static", emoji_list: emojiList },
    });
    if (!added?.ok) throw new Error("addStickerToSet failed: " + (added?.description || ""));
    return { name, link: `https://t.me/addstickers/${name}`, created: false, count: count + 1 };
  }
  throw new Error("all packs full");
}

// How many stickers the user has so far, and where they live.
export async function packInfo(userId) {
  const username = await botUsername();
  let total = 0, last = null;
  for (let i = 0; i < MAX_PACKS; i++) {
    const name = packName(userId, i, username);
    const set = await tg("getStickerSet", { name });
    if (!set?.ok) break;
    total += (set.result.stickers || []).length;
    last = name;
  }
  return { total, link: last ? `https://t.me/addstickers/${last}` : null };
}
