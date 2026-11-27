import { tg, publicUrl, signFileId, lang, setMenuButton } from "./telegram.js";
import { packInfo } from "./sticker.js";

// ---------------------------------------------------------------------------
// The chat side of the bot. It does almost nothing on purpose: every photo
// turns into one button that opens the editor, and the editor does the work.
// ---------------------------------------------------------------------------

const T = {
  uk: {
    hi: "Привіт! Надішли фото, і я зроблю з нього наклейку: виріжу тло, додам білу обводку і тінь.\n\nНаклейка одразу ляже у твій власний пак.",
    open: "Відкрити редактор",
    menu: "Наліпка",
    photo: "Готово, відкривай редактор 👇",
    help: "Надішли фото, і я зроблю з нього наклейку.",
    pack: "Мій пак",
  },
  ru: {
    hi: "Привет! Пришли фото, и я сделаю из него наклейку: вырежу фон, добавлю белую обводку и тень.\n\nНаклейка сразу ляжет в твой собственный пак.",
    open: "Открыть редактор",
    menu: "Стикер",
    photo: "Готово, открывай редактор 👇",
    help: "Пришли фото, и я сделаю из него наклейку.",
    pack: "Мой пак",
  },
  en: {
    hi: "Hi! Send me a photo and I'll turn it into a sticker: background cut out, white outline, soft shadow.\n\nIt goes straight into your own pack.",
    open: "Open the editor",
    menu: "Sticker",
    photo: "Done, open the editor 👇",
    help: "Send me a photo and I'll turn it into a sticker.",
    pack: "My pack",
  },
};

const editorButton = (text, signed) => ({
  inline_keyboard: [[{ text, web_app: { url: publicUrl() + (signed ? "/?p=" + encodeURIComponent(signed) : "/") } }]],
});

// Largest photo size that still fits comfortably in a 512px sticker.
const pickPhoto = (sizes) => (sizes || []).filter((p) => Math.max(p.width, p.height) <= 2000).pop() || (sizes || []).pop();

export async function handleUpdate(update) {
  const msg = update?.message;
  if (!msg || !msg.chat) return;
  const chatId = msg.chat.id;
  const t = T[lang(msg.from?.language_code)] || T.en;

  if (msg.photo?.length) {
    const p = pickPhoto(msg.photo);
    await tg("sendMessage", { chat_id: chatId, text: t.photo, reply_markup: editorButton(t.open, signFileId(p.file_id)) });
    return;
  }

  // A photo sent as a file keeps its full resolution, which is better for us.
  if (msg.document && /^image\/(jpeg|png|webp)$/.test(msg.document.mime_type || "") && (msg.document.file_size || 0) < 15_000_000) {
    await tg("sendMessage", { chat_id: chatId, text: t.photo, reply_markup: editorButton(t.open, signFileId(msg.document.file_id)) });
    return;
  }

  const text = (msg.text || "").trim();
  if (text.startsWith("/start") || text.startsWith("/pack")) {
    const keyboard = editorButton(t.open);
    // Someone who already has stickers gets a way back to the pack.
    const pack = await packInfo(msg.from?.id).catch(() => ({ total: 0 }));
    if (pack.link) keyboard.inline_keyboard.push([{ text: `${t.pack} (${pack.total})`, url: pack.link }]);
    await setMenuButton(chatId, t.menu).catch(() => {});
    await tg("sendMessage", { chat_id: chatId, text: t.hi, reply_markup: keyboard });
    return;
  }

  await tg("sendMessage", { chat_id: chatId, text: t.help, reply_markup: editorButton(t.open) });
}
