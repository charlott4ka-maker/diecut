import { cutout, loadModel, ownAlpha } from "/lib/cutout.js";
import { makeSticker, encodeSticker } from "/lib/diecut.js";
import { findPieces, tinyPieces, maskWithout, keptCount } from "/lib/pieces.js";
import { shapeMask, rotate90 } from "/lib/shape.js";

// --- Telegram --------------------------------------------------------------
const tg = window.Telegram?.WebApp || null;
const initData = tg?.initData || "";

const COPY = {
  uk: {
    title: "Наклейка з фото", sub: "Виріжу тло, додам білу обводку і м'яку тінь.",
    pick: "Вибрати фото", loading: "Готую редактор", cutting: "Вирізаю фон",
    save: "Додати в наклейки", again: "Інше фото", more: "Ще наклейку",
    done: "Готово", doneSub: "Наклейка вже у твоєму паку.", openPack: "Відкрити пак",
    dupe: "Готово", dupeSub: "Така наклейка вже була в паку, нової не додав.",
    rim: ["Немає", "Тонка", "Середня", "Товста"],
    shadow: "Тінь", tapHint: "Торкнись зайвого шматка, щоб прибрати", reset: "Повернути все",
    errEmpty: "Не знайшов, що вирізати. Спробуй фото, де об'єкт видно чіткіше.",
    errSave: "Не вийшло додати наклейку. Спробуй ще раз.",
    errPhoto: "Не вдалося відкрити фото.",
    moreEmoji: "Показати все", allEmoji: "Емодзі",
    packRow: "Пак", packSheet: "Куди додати", packAuto: "Мій пак",
    packNew: "Назва нового паку", packCreate: "Створити пак", packNewSection: "Новий пак", packNewPrefix: "Новий",
    errPack: "Не вийшло додати в цей пак. Обери інший.",
    fix: "Прибрати зайве", textRow: "Текст", textSheet: "Текст", textNone: "Немає",
    textPlace: "Підпис на наліпці", textDone: "Готово", textClear: "Прибрати текст",
    pos: ["Знизу", "Зверху"], color: "Колір обводки",
    pickCut: "Прибрати тло", pickShape: "Залишити тло",
    shapes: ["Заокруглення", "Коло", "Квадрат"],
  },
  ru: {
    title: "Стикер из фото", sub: "Вырежу фон, добавлю белую обводку и мягкую тень.",
    pick: "Выбрать фото", loading: "Готовлю редактор", cutting: "Вырезаю фон",
    save: "Добавить в стикеры", again: "Другое фото", more: "Ещё стикер",
    done: "Готово", doneSub: "Стикер уже в твоём паке.", openPack: "Открыть пак",
    dupe: "Уже есть", dupeSub: "Такой стикер уже был в паке, новый не добавил.",
    rim: ["Нет", "Тонкая", "Средняя", "Толстая"],
    shadow: "Тень", tapHint: "Нажми на лишний кусок, чтобы убрать", reset: "Вернуть всё",
    errEmpty: "Не нашёл, что вырезать. Попробуй фото, где объект видно чётче.",
    errSave: "Не получилось добавить стикер. Попробуй ещё раз.",
    errPhoto: "Не удалось открыть фото.",
    moreEmoji: "Показать все", allEmoji: "Эмодзи",
    packRow: "Пак", packSheet: "Куда добавить", packAuto: "Мой пак",
    packNew: "Название нового пака", packCreate: "Создать пак", packNewSection: "Новый пак", packNewPrefix: "Новый",
    errPack: "Не получилось добавить в этот пак. Выбери другой.",
    fix: "Убрать лишнее", textRow: "Текст", textSheet: "Текст", textNone: "Нет",
    textPlace: "Подпись на стикере", textDone: "Готово", textClear: "Убрать текст",
    pos: ["Снизу", "Сверху"], color: "Цвет обводки",
    pickCut: "Убрать фон", pickShape: "Оставить фон",
    shapes: ["Скругление", "Круг", "Квадрат"],
  },
  en: {
    title: "Sticker from a photo", sub: "Background out, white outline, soft shadow.",
    pick: "Pick a photo", loading: "Getting the editor ready", cutting: "Cutting the background",
    save: "Add to my stickers", again: "Another photo", more: "One more",
    done: "Done", doneSub: "The sticker is in your pack.", openPack: "Open the pack",
    dupe: "Already there", dupeSub: "That sticker was already in the pack, so nothing was added.",
    rim: ["None", "Thin", "Medium", "Thick"],
    shadow: "Shadow", tapHint: "Tap any extra piece to remove it", reset: "Bring it all back",
    errEmpty: "Found nothing to cut out. Try a photo where the subject stands out.",
    errSave: "Could not add the sticker. Please try again.",
    errPhoto: "Could not open that photo.",
    moreEmoji: "Show all", allEmoji: "Emoji",
    packRow: "Pack", packSheet: "Where it goes", packAuto: "My pack",
    packNew: "Name for a new pack", packCreate: "Create the pack", packNewSection: "New pack", packNewPrefix: "New",
    errPack: "Could not add it to that pack. Pick another one.",
    fix: "Remove extras", textRow: "Text", textSheet: "Text", textNone: "None",
    textPlace: "Caption on the sticker", textDone: "Done", textClear: "Remove the text",
    pos: ["Bottom", "Top"], color: "Rim colour",
    pickCut: "Remove the background", pickShape: "Keep the background",
    shapes: ["Rounded", "Circle", "Square"],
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
let rim = 0.022;
let shadow = true;
let picking = false;                  // tapping the preview removes a piece
let caption = "";
let capPos = "bottom";

// White first: it is what a die-cut sticker has, and the rest are a choice.
const RIM_COLORS = [
  [255, 255, 255], [17, 19, 24], [255, 90, 31], [255, 59, 107],
  [43, 144, 255], [50, 215, 75], [255, 214, 10], [178, 107, 255],
];
let rimColor = RIM_COLORS[0];
let mode = "cut";                     // cut the subject out, or shape the whole photo
let shape = "round";

// --- state -----------------------------------------------------------------
let source = null;        // ImageBitmap of the photo, already size capped
let mask = null;          // Float32Array alpha, same size as source
let pieces = null;        // { labels, sizes } of the connected pieces of the mask
let dropped = new Set();  // pieces currently removed
let autoDropped = new Set();   // what the noise filter dropped on its own
let sticker = null;       // { canvas, width, height, placed }
let packLink = null;
let packs = [];                       // the packs this person already owns
let target = { mode: "auto" };        // auto | existing (name, title) | new (title)

// --- wiring ----------------------------------------------------------------
function applyCopy() {
  $("t-title").textContent = L.title;
  $("t-sub").textContent = L.sub;
  $("pick").textContent = L.pickCut;
  $("pick-shape").textContent = L.pickShape;
  $("save").textContent = L.save;
  $("again").textContent = L.again;
  $("more").textContent = L.more;
  $("done-title").textContent = L.done;
  $("done-sub").textContent = L.doneSub;
  $("open-pack").textContent = L.openPack;
  $("t-more-emoji").textContent = L.moreEmoji;
  $("sheet-title").textContent = L.allEmoji;
  $("t-shadow").textContent = L.shadow;
  $("t-pack-row").textContent = L.packRow;
  $("pack-sheet-title").textContent = L.packSheet;
  $("pack-name").placeholder = L.packNew;
  $("pack-create").textContent = L.packCreate;
  $("t-newpack").textContent = L.packNewSection;
  $("fix-text").textContent = L.fix;
  document.querySelectorAll("#shape-seg .seg").forEach((b, i) => { b.textContent = L.shapes[i]; });
  $("t-text-row").textContent = L.textRow;
  $("text-sheet-title").textContent = L.textSheet;
  $("text-input").placeholder = L.textPlace;
  $("text-done").textContent = L.textDone;
  $("text-clear").textContent = L.textClear;
  $("text-sheet").querySelectorAll("[data-pos]").forEach((b, i) => { b.textContent = L.pos[i]; });
  paintTextRow();
  paintPackRow();
  $("reset").textContent = L.reset;
  document.querySelectorAll("#rim-seg .seg").forEach((b, i) => { b.textContent = L.rim[i]; });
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

// --- which pack the sticker goes into -------------------------------------
const packLabel = () =>
  target.mode === "existing" ? target.title
  : target.mode === "new" ? `${L.packNewPrefix}: ${target.title}`
  : L.packAuto;

function buildColors() {
  const box = $("rim-colors");
  box.innerHTML = "";
  RIM_COLORS.forEach((c) => {
    const b = document.createElement("button");
    b.type = "button";
    b.title = `rgb(${c.join(",")})`;
    b.innerHTML = "<i></i>";
    b.querySelector("i").style.background = `rgb(${c.join(",")})`;
    if (c === rimColor) b.classList.add("is-on");
    b.addEventListener("click", () => {
      rimColor = c;
      box.querySelectorAll("button").forEach((x) => x.classList.remove("is-on"));
      b.classList.add("is-on");
      tap();
      draw();
    });
    box.appendChild(b);
  });
}

function paintTextRow() {
  $("text-value").textContent = caption || L.textNone;
}

function paintPackRow() { $("pack-value").textContent = packLabel(); }

function buildPackList() {
  const box = $("pack-list");
  box.innerHTML = "";
  for (const p of packs) {
    const b = document.createElement("button");
    b.type = "button";
    b.disabled = false;
    b.innerHTML = `<span class="name"></span><span class="count"></span>`;
    b.querySelector(".name").textContent = p.title;
    b.querySelector(".count").textContent = p.full ? "120 / 120" : String(p.count);
    if (p.full) b.classList.add("is-full");
    if (target.mode === "existing" && target.name === p.name) b.classList.add("is-on");
    b.addEventListener("click", () => {
      if (p.full) return;              // a full pack cannot take another sticker
      target = { mode: "existing", name: p.name, title: p.title };
      $("fix-text").textContent = L.fix;
  document.querySelectorAll("#shape-seg .seg").forEach((b, i) => { b.textContent = L.shapes[i]; });
  $("t-text-row").textContent = L.textRow;
  $("text-sheet-title").textContent = L.textSheet;
  $("text-input").placeholder = L.textPlace;
  $("text-done").textContent = L.textDone;
  $("text-clear").textContent = L.textClear;
  $("text-sheet").querySelectorAll("[data-pos]").forEach((b, i) => { b.textContent = L.pos[i]; });
  paintTextRow();
  paintPackRow();
      closePackSheet();
    });
    box.appendChild(b);
  }
}

async function openPackSheet() {
  tap();
  $("pack-sheet").hidden = false;
  try { tg?.BackButton?.show(); } catch {}
  try {
    const r = await fetch("/api/packs", { headers: { "X-Init-Data": initData } });
    if (r.ok) packs = (await r.json()).packs || [];
  } catch {}
  buildPackList();
}

function closePackSheet() {
  $("pack-sheet").hidden = true;
  try { tg?.BackButton?.hide(); } catch {}
}

function openTextSheet() {
  tap();
  $("text-input").value = caption;
  $("text-sheet").hidden = false;
  try { tg?.BackButton?.show(); } catch {}
  setTimeout(() => $("text-input").focus(), 50);
}
function closeTextSheet() {
  $("text-sheet").hidden = true;
  try { tg?.BackButton?.hide(); } catch {}
}
$("text-row").addEventListener("click", openTextSheet);
$("text-sheet").querySelectorAll("[data-close-text]").forEach((el) => el.addEventListener("click", closeTextSheet));
$("text-sheet").querySelectorAll("[data-pos]").forEach((b) => {
  b.addEventListener("click", () => {
    capPos = b.dataset.pos;
    $("text-sheet").querySelectorAll("[data-pos]").forEach((x) => x.classList.remove("is-on"));
    b.classList.add("is-on");
    tap();
    draw();
  });
});
$("text-done").addEventListener("click", () => {
  caption = $("text-input").value.trim();
  paintTextRow();
  closeTextSheet();
  draw();
});
$("text-clear").addEventListener("click", () => {
  caption = "";
  $("text-input").value = "";
  paintTextRow();
  closeTextSheet();
  draw();
});
$("text-input").addEventListener("input", () => {
  caption = $("text-input").value.trim();
  paintTextRow();
  draw();
});

// Removing a stray piece is a mode now, turned on by its own control, so a tap
// on the preview is never a surprise.
$("fix").addEventListener("click", () => {
  picking = !picking;
  $("fix").setAttribute("aria-pressed", String(picking));
  $("preview").parentElement.classList.toggle("is-picking", picking);
  tap();
});

// A quarter turn of the photo. The mask turns with it, so nothing has to be
// worked out again.
$("rotate").addEventListener("click", () => {
  if (!source || !mask) return;
  const turned = rotate90(source, source.width, source.height, mode === "shape" ? null : mask);
  source = turned.image;
  mask = mode === "shape" ? shapeMask(turned.width, turned.height, shape) : turned.mask;
  pieces = findPieces(mask, turned.width, turned.height, 0.08);
  autoDropped = mode === "shape" ? new Set() : tinyPieces(pieces.sizes);
  dropped = new Set(autoDropped);
  tap();
  draw();
});

$("pack-row").addEventListener("click", openPackSheet);
$("pack-sheet").querySelectorAll("[data-close-pack]").forEach((el) => el.addEventListener("click", closePackSheet));
$("pack-create").addEventListener("click", () => {
  const title = $("pack-name").value.trim();
  if (!title) { $("pack-name").focus(); return; }
  target = { mode: "new", title };
  $("pack-name").value = "";
  $("fix-text").textContent = L.fix;
  document.querySelectorAll("#shape-seg .seg").forEach((b, i) => { b.textContent = L.shapes[i]; });
  $("t-text-row").textContent = L.textRow;
  $("text-sheet-title").textContent = L.textSheet;
  $("text-input").placeholder = L.textPlace;
  $("text-done").textContent = L.textDone;
  $("text-clear").textContent = L.textClear;
  $("text-sheet").querySelectorAll("[data-pos]").forEach((b, i) => { b.textContent = L.pos[i]; });
  paintTextRow();
  paintPackRow();
  tap();
  closePackSheet();
});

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
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!$("sheet").hidden) closeSheet();
  if (!$("pack-sheet").hidden) closePackSheet();
  if (!$("text-sheet").hidden) closeTextSheet();
});
try { tg?.BackButton?.onClick(() => { closeSheet(); closePackSheet(); closeTextSheet(); }); } catch {}

document.querySelectorAll("#rim-seg .seg").forEach((b) => {
  b.addEventListener("click", () => {
    rim = Number(b.dataset.rim);
    document.querySelectorAll("#rim-seg .seg").forEach((x) => x.classList.remove("is-on"));
    b.classList.add("is-on");
    tap();
    draw();
  });
});

$("shadow").addEventListener("click", () => {
  shadow = !shadow;
  $("shadow").setAttribute("aria-pressed", String(shadow));
  tap();
  draw();
});

// A tap on the preview removes the piece under it, which is how an extra thing
// the cutout picked up next to the subject gets taken off.
$("preview").addEventListener("click", (e) => {
  if (!picking || !pieces || !sticker) return;
  const c = $("preview");
  const r = c.getBoundingClientRect();
  const cx = (e.clientX - r.left) * (c.width / r.width);
  const cy = (e.clientY - r.top) * (c.height / r.height);
  const { box, pad, dw, dh } = sticker.placed;
  const sx = Math.round(box.x + (cx - pad) * (box.w / dw));
  const sy = Math.round(box.y + (cy - pad) * (box.h / dh));
  if (sx < 0 || sy < 0 || sx >= source.width || sy >= source.height) return;
  const id = pieces.labels[sy * source.width + sx];
  if (!id || dropped.has(id)) return;
  if (keptCount(pieces.sizes, dropped) <= 1) return;   // never leave an empty sticker
  dropped.add(id);
  tap();
  draw();
});

$("reset").addEventListener("click", () => {
  dropped = new Set(autoDropped);
  tap();
  draw();
});

const choose = (m) => { mode = m; $("file").click(); };
$("pick").addEventListener("click", () => choose("cut"));
$("pick-shape").addEventListener("click", () => choose("shape"));
$("again").addEventListener("click", () => $("file").click());

document.querySelectorAll("#shape-seg .seg").forEach((b) => {
  b.addEventListener("click", () => {
    shape = b.dataset.shape;
    document.querySelectorAll("#shape-seg .seg").forEach((x) => x.classList.remove("is-on"));
    b.classList.add("is-on");
    tap();
    remask();
    draw();
  });
});

// In this mode the shape is the mask, so changing it rebuilds the mask.
function remask() {
  if (mode !== "shape" || !source) return;
  mask = shapeMask(source.width, source.height, shape);
  pieces = findPieces(mask, source.width, source.height, 0.08);
  autoDropped = new Set();
  dropped = new Set();
}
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

    // Shaping the whole photo needs no model at all; a picture that is already
    // cut out does not need one either.
    mask = mode === "shape"
      ? shapeMask(source.width, source.height, shape)
      : ownAlpha(source, source.width, source.height);
    if (!mask) {
      await loadModel((p) => working(L.loading, p * 0.9));
      working(L.cutting, 0.95);
      // Let the browser paint the progress bar before the CPU work begins.
      await new Promise((r) => setTimeout(r, 30));
      mask = await cutout(source, source.width, source.height);
    }
    // Labelled low, not at 0.5: a piece has to own its soft edge, or removing
    // it leaves the fringe behind as a ghost outline and keeps stretching the
    // crop around nothing.
    pieces = findPieces(mask, source.width, source.height, 0.08);
    autoDropped = tinyPieces(pieces.sizes); // specks go without being asked about
    dropped = new Set(autoDropped);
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
    const used = maskWithout(mask, pieces.labels, dropped);
    sticker = makeSticker(source, used, source.width, source.height,
      { rim, shadow, rimColor, text: caption, textPos: capPos, raw: mode === "shape" });
    for (const id of ["preview", "done-preview"]) {
      const c = $(id);
      c.width = sticker.width; c.height = sticker.height;
      c.getContext("2d").drawImage(sticker.canvas, 0, 0);
    }
    // The hint only earns its line while there is more than one piece to tap.
    const many = keptCount(pieces.sizes, dropped) > 1;
    const removedByHand = dropped.size > autoDropped.size;
    $("hint").hidden = !many && !removedByHand;
    $("fix").hidden = !many || mode === "shape";
    $("shape-seg").hidden = mode !== "shape";
    if (!many && picking) {
      picking = false;
      $("fix").setAttribute("aria-pressed", "false");
      $("preview").parentElement.classList.remove("is-picking");
    }
    $("reset").hidden = !removedByHand;
    // Colour only matters while there is a rim to colour.
    $("rim-colors").hidden = rim === 0;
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
      body: JSON.stringify({
        image: await toBase64(blob), emoji,
        ...(target.mode === "existing" ? { pack: target.name } : {}),
        ...(target.mode === "new" ? { title: target.title } : {}),
      }),
    });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error || "save");
    // Once it has gone somewhere, keep going there: a second sticker almost
    // always belongs with the first.
    target = { mode: "existing", name: out.name, title: out.title || packLabel() };
    packs = [];
    $("fix-text").textContent = L.fix;
  document.querySelectorAll("#shape-seg .seg").forEach((b, i) => { b.textContent = L.shapes[i]; });
  $("t-text-row").textContent = L.textRow;
  $("text-sheet-title").textContent = L.textSheet;
  $("text-input").placeholder = L.textPlace;
  $("text-done").textContent = L.textDone;
  $("text-clear").textContent = L.textClear;
  $("text-sheet").querySelectorAll("[data-pos]").forEach((b, i) => { b.textContent = L.pos[i]; });
  paintTextRow();
  paintPackRow();
    packLink = out.link;
    $("done-title").textContent = out.duplicate ? L.dupe : L.done;
    $("done-sub").textContent = out.duplicate ? L.dupeSub : L.doneSub;
    haptic(out.duplicate ? "warning" : "success");
    show("done");
  } catch (e) {
    console.error(e);
    haptic("error");
    toast(/pack/i.test(String(e.message)) ? L.errPack : L.errSave, true);
  } finally {
    btn.textContent = label;
  }
}

// Used by the end to end test to render every rim setting without clicking.
window.__src = () => source;
window.__mask = () => mask;
window.__probe = (r, sh = true) => makeSticker(source, maskWithout(mask, pieces.labels, dropped), source.width, source.height, { rim: r, shadow: sh, rimColor, text: caption, textPos: capPos });
window.__pieces = () => ({ sizes: [...pieces.sizes], dropped: [...dropped] });

// --- boot ------------------------------------------------------------------
applyCopy();
buildEmoji();
buildColors();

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
