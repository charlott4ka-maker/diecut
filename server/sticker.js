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

// Every pack this user owns through the bot. Names are handed out in order,
// so the scan stops after two misses in a row rather than asking ten times.
export async function listPacks(userId) {
  const username = await botUsername();
  const packs = [];
  let misses = 0;
  for (let i = 0; i < MAX_PACKS && misses < 2; i++) {
    const name = packName(userId, i, username);
    const set = await tg("getStickerSet", { name });
    if (!set?.ok) { misses++; continue; }
    misses = 0;
    const list = set.result.stickers || [];
    packs.push({
      name, title: set.result.title, count: list.length,
      full: list.length >= MAX_PER_PACK,
      link: `https://t.me/addstickers/${name}`,
    });
  }
  return packs;
}

// The short name of a pack is public and global, so it is checked against the
// pattern this user's packs are named with. Nobody adds to anyone else's.
export async function ownsPack(userId, name) {
  const username = await botUsername();
  for (let i = 0; i < MAX_PACKS; i++) if (packName(userId, i, username) === name) return true;
  return false;
}

// Adds one static sticker to the user's pack, creating the pack when needed.
// Returns { name, link, created, count, duplicate, fileId }.
//
// Telegram does not mind two stickers sharing an emoji, but it quietly ignores
// a file the pack already holds: addStickerToSet answers ok and nothing is
// added. The set is read back afterwards so that case can be told apart and
// named, instead of showing a success that did not happen.
export async function addSticker({ userId, userName, lang = "en", image, png = false, emoji, target = null }) {
  const username = await botUsername();
  const emojiList = [emoji || "⭐"];

  const up = await tgUpload("uploadStickerFile",
    { user_id: userId, sticker_format: "static" },
    { field: "sticker", data: image, type: png ? "image/png" : "image/webp", name: png ? "sticker.png" : "sticker.webp" });
  if (!up?.ok) throw new Error("upload failed: " + (up?.description || ""));
  const fileId = up.result.file_id;

  // Where it goes: a pack the person picked, a new one they named, or simply
  // the first of theirs with room left.
  let only = null, newTitle = null;
  if (target?.name) {
    if (!(await ownsPack(userId, target.name))) throw new Error("not your pack");
    only = target.name;
  } else if (target?.title) {
    newTitle = String(target.title).trim().slice(0, 64);
  }

  for (let i = 0; i < MAX_PACKS; i++) {
    const name = packName(userId, i, username);
    if (only && name !== only) continue;
    const set = await tg("getStickerSet", { name });

    if (!set?.ok) {
      if (!notFound(set)) throw new Error("getStickerSet failed: " + (set?.description || ""));
      if (only) throw new Error("pack is gone");
      const title = (newTitle || (TITLE[lang] || TITLE.en)(userName, i)).slice(0, 64);
      const made = await tg("createNewStickerSet", {
        user_id: userId, name, title,
        stickers: [{ sticker: fileId, format: "static", emoji_list: emojiList }],
      });
      if (!made?.ok) throw new Error("createNewStickerSet failed: " + (made?.description || ""));
      const fresh = await tg("getStickerSet", { name });
      const list = fresh?.result?.stickers || [];
      return {
        name, title, link: `https://t.me/addstickers/${name}`, created: true,
        count: list.length || 1, duplicate: false,
        fileId: list.length ? list[list.length - 1].file_id : null,
      };
    }

    const count = (set.result.stickers || []).length;
    if (count >= MAX_PER_PACK) {
      if (only) throw new Error("pack is full");
      continue;
    }
    // A new pack was asked for, so walk past the ones that already exist.
    if (newTitle) continue;

    const added = await tg("addStickerToSet", {
      user_id: userId, name,
      sticker: { sticker: fileId, format: "static", emoji_list: emojiList },
    });
    if (!added?.ok) throw new Error("addStickerToSet failed: " + (added?.description || ""));

    const after = await tg("getStickerSet", { name });
    const list = after?.result?.stickers || [];
    return {
      name, title: set.result.title, link: `https://t.me/addstickers/${name}`, created: false,
      count: list.length || count + 1,
      duplicate: list.length === count,
      fileId: list.length ? list[list.length - 1].file_id : null,
    };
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
