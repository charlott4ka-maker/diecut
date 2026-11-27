import { cutout, loadModel } from "/lib/cutout.js";
import { makeSticker, encodeSticker } from "/lib/diecut.js";

// --- Telegram --------------------------------------------------------------
const tg = window.Telegram?.WebApp || null;
const initData = tg?.initData || "";

const COPY = {
  uk: {
    title: "Наклейка з фото", sub: "Виріжу фон, додам білий кант і м'яку тінь.",
    pick: "Вибрати фото", loading: "Готую редактор", cutting: "Вирізаю фон",
    save: "Додати в наклейки", again: "Інше фото", more: "Ще наклейку",
    done: "Готово", doneSub: "Наклейка вже у твоєму паку.", openPack: "Відкрити пак",
    rim: ["Немає", "Тонкий", "Середній", "Товстий"],
    errEmpty: "Не знайшов, що вирізати. Спробуй фото, де об'єкт видно чіткіше.",
    errSave: "Не вийшло додати наклейку. Спробуй ще раз.",
    errPhoto: "Не вдалося відкрити фото.",
    moreEmoji: "Показати все", allEmoji: "Емодзі",
  },
  ru: {
    title: "Стикер из фото", sub: "Вырежу фон, добавлю белый кант и мягкую тень.",
    pick: "Выбрать фото", loading: "Готовлю редактор", cutting: "Вырезаю фон",
    save: "Добавить в стикеры", again: "Другое фото", more: "Ещё стикер",
    done: "Готово", doneSub: "Стикер уже в твоём паке.", openPack: "Открыть пак",
    rim: ["Нет", "Тонкий", "Средний", "Толстый"],
    errEmpty: "Не нашёл, что вырезать. Попробуй фото, где объект видно чётче.",
    errSave: "Не получилось добавить стикер. Попробуй ещё раз.",
    errPhoto: "Не удалось открыть фото.",
    moreEmoji: "Показать все", allEmoji: "Эмодзи",
  },
  en: {
    title: "Sticker from a photo", sub: "Background out, white die-cut rim, soft shadow.",
    pick: "Pick a photo", loading: "Getting the editor ready", cutting: "Cutting the background",
    save: "Add to my stickers", again: "Another photo", more: "One more",
    done: "Done", doneSub: "The sticker is in your pack.", openPack: "Open the pack",
    rim: ["None", "Thin", "Medium", "Thick"],
    errEmpty: "Found nothing to cut out. Try a photo where the subject stands out.",
    errSave: "Could not add the sticker. Please try again.",
    errPhoto: "Could not open that photo.",
    moreEmoji: "Show all", allEmoji: "Emoji",
  },
};
const code = (tg?.initDataUnsafe?.user?.language_code || navigator.language || "en").toLowerCase();
const L = COPY[code.startsWith("uk") ? "uk" : code.startsWith("ru") ? "ru" : "en"];

const haptic = (type) => { try { tg?.HapticFeedback?.notificationOccurred(type); } catch {} };
const tap = () => { try { tg?.HapticFeedback?.impactOccurred("light"); } catch {} };

// --- DOM -------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const screens = { start: $("s-start"), work: $("s-work"), result: $("s-result"), done: $("s-done") };
const show = (name) => { for (const [k, el] of Object.entries(screens)) el.hidden = k !== name; };

let toastTimer;
function toast(text, bad = false) {
  const box = $("toast");
  $("toast-text").textContent = text;
  box.classList.toggle("is-bad", bad);
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, 3200);
}

// Twelve on the screen, the rest one tap away in the sheet.
const EMOJI = ["⭐", "😍", "🔥", "😂", "🥰", "👍", "😎", "🎉", "❤️", "🙃", "🤯", "💀"];
const ALL_EMOJI = [
  "😀", "😁", "😂", "🤣", "😊", "😍", "🥰", "😘", "😗", "😎", "🤩", "🥳",
  "🤔", "🤨", "😐", "🙃", "😏", "😴", "🤤", "😪", "😭", "😤", "😡", "🤬",
  "🤯", "😱", "🥺", "😢", "😇", "🤗", "🤭", "🤫", "😬", "🙄", "😉", "😜",
  "🤪", "😝", "🤑", "🤠", "🥶", "🥵", "🤒", "🤕", "🤢", "🥴", "😈", "👻",
  "👍", "👎", "👌", "🤌", "✌️", "🤞", "🤟", "🤙", "👋", "🙌", "👏", "🙏",
  "💪", "👀", "💅", "🧠", "❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍",
  "💔", "💖", "💘", "💕", "✨", "⭐", "🌟", "💫", "⚡", "🔥", "❄️", "🌈",
  "🐶", "🐱", "🐻", "🐼", "🦊", "🐰", "🐸", "🦄", "🐥", "🐢", "🦋", "🐝",
  "🍕", "🍔", "🍟", "🍩", "🍪", "🎂", "🍓", "🍒", "🥑", "☕", "🍷", "🍾",
  "🎉", "🎁", "🎄", "🎃", "💀", "🏆", "🚀", "💡", "📷", "🎧", "💸", "💯",
];
let emoji = EMOJI[0];
let rim = 0.034;

// --- state -----------------------------------------------------------------
let source = null;        // ImageBitmap of the photo, already size capped
let mask = null;          // Float32Array alpha, same size as source
let sticker = null;       // { canvas, width, height }
let packLink = null;

// --- wiring ----------------------------------------------------------------
function applyCopy() {
  $("t-title").textContent = L.title;
  $("t-sub").textContent = L.sub;
  $("pick").textContent = L.pick;
  $("save").textContent = L.save;
  $("again").textContent = L.again;
  $("more").textContent = L.more;
  $("done-title").textContent = L.done;
  $("done-sub").textContent = L.doneSub;
  $("open-pack").textContent = L.openPack;
  $("t-more-emoji").textContent = L.moreEmoji;
  $("sheet-title").textContent = L.allEmoji;
  document.querySelectorAll(".seg").forEach((b, i) => { b.textContent = L.rim[i]; });
}

// The quick row is always twelve cells. An emoji picked in the sheet that is
// not one of the twelve takes the first cell, so the choice stays visible.
function buildEmoji() {
  const box = $("emoji");
  box.innerHTML = "";
  const quick = EMOJI.includes(emoji) ? EMOJI : [emoji, ...EMOJI.slice(0, EMOJI.length - 1)];
  for (const e of quick) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = e;
    if (e === emoji) b.classList.add("is-on");
    b.addEventListener("click", () => pickEmoji(e));
    box.appendChild(b);
  }
}

function pickEmoji(e) {
  emoji = e;
  buildEmoji();
  tap();
}

// --- all emoji, in a bottom sheet -----------------------------------------
function buildAllEmoji() {
  const box = $("all-emoji");
  box.innerHTML = "";
  for (const e of ALL_EMOJI) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = e;
    if (e === emoji) b.classList.add("is-on");
    b.addEventListener("click", () => { pickEmoji(e); closeSheet(); });
    box.appendChild(b);
  }
}

function openSheet() {
  buildAllEmoji();
  $("sheet").hidden = false;
  tap();
  // Telegram's own back control closes the sheet, as people expect on a phone.
  try { tg?.BackButton?.show(); } catch {}
}

function closeSheet() {
  $("sheet").hidden = true;
  try { tg?.BackButton?.hide(); } catch {}
}

$("more-emoji").addEventListener("click", openSheet);
$("sheet").querySelectorAll("[data-close]").forEach((el) => el.addEventListener("click", closeSheet));
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("sheet").hidden) closeSheet(); });
try { tg?.BackButton?.onClick(closeSheet); } catch {}

document.querySelectorAll(".seg").forEach((b) => {
  b.addEventListener("click", () => {
    rim = Number(b.dataset.rim);
    document.querySelectorAll(".seg").forEach((x) => x.classList.remove("is-on"));
    b.classList.add("is-on");
    tap();
    draw();
  });
});

$("pick").addEventListener("click", () => $("file").click());
$("again").addEventListener("click", () => $("file").click());
$("more").addEventListener("click", () => { show("start"); $("file").click(); });
$("file").addEventListener("change", (e) => {
  const f = e.target.files?.[0];
  e.target.value = "";
  if (f) start(f);
});
$("save").addEventListener("click", save);
$("open-pack").addEventListener("click", () => {
  if (!packLink) return;
  if (tg?.openTelegramLink) tg.openTelegramLink(packLink);
  else window.open(packLink, "_blank");
});

// --- pipeline --------------------------------------------------------------
const MAX_SIDE = 1400;    // enough detail for a 512px sticker, cheap to process

async function toBitmap(blob) {
  const bmp = await createImageBitmap(blob);
  const long = Math.max(bmp.width, bmp.height);
  if (long <= MAX_SIDE) return bmp;
  const k = MAX_SIDE / long;
  return createImageBitmap(bmp, { resizeWidth: Math.round(bmp.width * k), resizeHeight: Math.round(bmp.height * k), resizeQuality: "high" });
}

function working(text, progress) {
  $("work-text").textContent = text;
  $("bar-fill").style.width = Math.round((progress || 0) * 100) + "%";
  show("work");
}

async function start(blob) {
  try {
    working(L.loading, 0.02);
    source = await toBitmap(blob);
    await loadModel((p) => working(L.loading, p * 0.9));
    working(L.cutting, 0.95);
    // Let the browser paint the progress bar before the CPU work begins.
    await new Promise((r) => setTimeout(r, 30));
    mask = await cutout(source, source.width, source.height);
    draw();
    show("result");
    haptic("success");
  } catch (e) {
    console.error(e);
    toast(e.message === "empty_mask" ? L.errEmpty : L.errPhoto, true);
    show("start");
  }
}

function draw() {
  if (!source || !mask) return;
  try {
    sticker = makeSticker(source, mask, source.width, source.height, { rim });
    for (const id of ["preview", "done-preview"]) {
      const c = $(id);
      c.width = sticker.width; c.height = sticker.height;
      c.getContext("2d").drawImage(sticker.canvas, 0, 0);
    }
  } catch (e) {
    console.error(e);
    toast(L.errEmpty, true);
    show("start");
  }
}

const toBase64 = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(",")[1]);
  r.onerror = reject;
  r.readAsDataURL(blob);
});

async function save() {
  if (!sticker) return;
  const btn = $("save");
  const label = btn.textContent;
  btn.textContent = "…";
  try {
    const blob = await encodeSticker(sticker.canvas);
    const res = await fetch("/api/sticker", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Init-Data": initData },
      body: JSON.stringify({ image: await toBase64(blob), emoji }),
    });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error || "save");
    packLink = out.link;
    haptic("success");
    show("done");
  } catch (e) {
    console.error(e);
    haptic("error");
    toast(L.errSave, true);
  } finally {
    btn.textContent = label;
  }
}

// Used by the end to end test to render every rim setting without clicking.
window.__src = () => source;
window.__probe = (r) => makeSticker(source, mask, source.width, source.height, { rim: r });

// --- boot ------------------------------------------------------------------
applyCopy();
buildEmoji();

if (tg) {
  tg.ready();
  tg.expand();
  try { tg.setHeaderColor("#15181D"); tg.setBackgroundColor("#15181D"); } catch {}
}

// A photo the bot already received arrives as a signed id in the URL.
const signed = new URLSearchParams(location.search).get("p");
if (signed) {
  working(L.loading, 0.02);
  fetch("/api/photo?p=" + encodeURIComponent(signed), { headers: { "X-Init-Data": initData } })
    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error("photo"))))
    .then(start)
    .catch(() => { toast(L.errPhoto, true); show("start"); });
} else {
  show("start");
}

// Warm the model up while the user is still choosing a photo.
if (!signed) loadModel().catch(() => {});
