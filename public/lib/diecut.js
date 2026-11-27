// ---------------------------------------------------------------------------
// Turns a photo plus an alpha mask into a die-cut sticker: the subject, a white
// rim of even thickness around it, and a soft shadow under the rim.
//
// The rim comes from an exact Euclidean distance transform of the silhouette,
// not from stamping the shape at offsets: distances are real distances, so the
// rim keeps the same thickness everywhere and corners come out round.
// ---------------------------------------------------------------------------

const INF = 1e20;

// 1D squared distance transform of a sampled function (Felzenszwalb &
// Huttenlocher, 2012). d, v and z are scratch buffers owned by the caller.
function pass1d(f, n, d, v, z) {
  let k = 0;
  v[0] = 0; z[0] = -INF; z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++; v[k] = q; z[k] = s; z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dq = q - v[k];
    d[q] = dq * dq + f[v[k]];
  }
}

// Distance in pixels from every pixel to the nearest pixel where inside[i] is
// truthy. Pixels inside the shape get 0.
export function distanceField(inside, w, h) {
  const f = new Float64Array(Math.max(w, h));
  const d = new Float64Array(Math.max(w, h));
  const v = new Int32Array(Math.max(w, h));
  const z = new Float64Array(Math.max(w, h) + 1);
  const grid = new Float64Array(w * h);

  for (let i = 0; i < w * h; i++) grid[i] = inside[i] ? 0 : INF;

  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = grid[y * w + x];
    pass1d(f, h, d, v, z);
    for (let y = 0; y < h; y++) grid[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) f[x] = grid[row + x];
    pass1d(f, w, d, v, z);
    for (let x = 0; x < w; x++) grid[row + x] = d[x];
  }

  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = Math.sqrt(grid[i]);
  return out;
}

// A pixel on the soft edge of the mask is half transparent but still carries
// the colour it had in the photo, background and all. Laid over the white rim
// that shows up as a dark seam around the subject. Pushing the subject's own
// colour outward past the edge removes it: the alpha ramp is untouched, so the
// edge stays soft, but what it blends is the subject rather than the backdrop.
function bleedColour(img, w, h, passes = 5) {
  const d = img.data;
  let known = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) known[i] = d[i * 4 + 3] >= 250 ? 1 : 0;

  for (let p = 0; p < passes; p++) {
    const next = known.slice();
    let filled = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (known[i]) continue;
        let r = 0, g = 0, b = 0, n = 0;
        if (x > 0 && known[i - 1]) { const o = (i - 1) * 4; r += d[o]; g += d[o + 1]; b += d[o + 2]; n++; }
        if (x < w - 1 && known[i + 1]) { const o = (i + 1) * 4; r += d[o]; g += d[o + 1]; b += d[o + 2]; n++; }
        if (y > 0 && known[i - w]) { const o = (i - w) * 4; r += d[o]; g += d[o + 1]; b += d[o + 2]; n++; }
        if (y < h - 1 && known[i + w]) { const o = (i + w) * 4; r += d[o]; g += d[o + 1]; b += d[o + 2]; n++; }
        if (!n) continue;
        const o = i * 4;
        d[o] = (r / n) | 0; d[o + 1] = (g / n) | 0; d[o + 2] = (b / n) | 0;
        next[i] = 1; filled++;
      }
    }
    known = next;
    if (!filled) break;
  }
}

// Where the mask stops counting as the subject. Measured on a round sticker
// whose true radius with its rim is 322px, the fitted radius and the deviation
// from a circle went 326 / 3.01px at 0.35-0.65, 324 / 1.58px at 0.5-0.8, and
// 322 / 1.02px at 0.7-0.95.
//
// Cutting as high as 0.7 looked best on that sticker and was wrong: on a dim
// photograph the model is less sure across a jumper or a table top, and those
// patches dropped out as holes in the middle of the person. The two mistakes
// are not equal, a hole in somebody is far worse than a few pixels of a drop
// shadow, so the cut sits at the safer end and the holes are filled besides.
const ALPHA_LO = 0.5, ALPHA_HI = 0.8;

const smoothstep = (lo, hi, v) => {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

// Cutting high keeps a sticker's drop shadow out of the subject, but inside
// the subject it punches holes wherever the model is less sure: the texture of
// a jumper, a patch of shadow, a reflection on a table. A hole is a gap that
// the outside cannot reach, so flood filling the outside from the border finds
// them all, and whatever the flood never reached belongs to the subject.
function fillHoles(alpha, w, h, t = 0.5) {
  const outside = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let top = 0;
  const push = (i) => { if (!outside[i] && alpha[i] < t) { outside[i] = 1; stack[top++] = i; } };

  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }

  while (top > 0) {
    const i = stack[--top];
    const x = i % w, y = (i / w) | 0;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (y > 0) push(i - w);
    if (y < h - 1) push(i + w);
  }

  let filled = 0;
  for (let i = 0; i < w * h; i++) {
    if (alpha[i] < t && !outside[i]) { alpha[i] = 1; filled++; }
  }
  return filled;
}

const canvas2d = (w, h) => {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
};

// Smallest rectangle holding every pixel whose mask value clears `t`.
function bbox(mask, w, h, t = 0.4) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (mask[row + x] >= t) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

export const STICKER_SIZE = 512;

// image:  an ImageBitmap / HTMLImageElement / canvas of the source photo.
// mask:   Float32Array of width*height values in 0..1, same size as the source.
// rim:    rim thickness as a share of the 512px sticker (0.03 is ~15px).
// rimColor: the rim's colour as [r, g, b]; white by default.
// text / textPos: a caption drawn over the sticker, "bottom" or "top".
// shadow: false drops the shadow, and with it the margin it needed, so the
//         subject itself comes out bigger inside the same 512px.
export function makeSticker(image, mask, srcW, srcH, opts = {}) {
  const rimShare = opts.rim ?? 0.022;
  const wantShadow = opts.shadow !== false;
  const [rimR, rimG, rimB] = opts.rimColor || [255, 255, 255];

  // The cut is decided once, so the crop and the drawn alpha agree. A mask that
  // is already exact, a drawn shape or a picture's own transparency, is taken
  // as it is: steepening it would only chew at edges that are already right.
  const alpha = new Float32Array(srcW * srcH);
  if (opts.raw) {
    for (let i = 0; i < alpha.length; i++) alpha[i] = Math.min(1, Math.max(0, mask[i]));
  } else {
    for (let i = 0; i < alpha.length; i++) alpha[i] = smoothstep(ALPHA_LO, ALPHA_HI, mask[i]);
    fillHoles(alpha, srcW, srcH);
  }

  const box = bbox(alpha, srcW, srcH, 0.5);
  if (!box) throw new Error("empty_mask");

  // The subject, cut out at source resolution, so the scaling below is a
  // downscale and stays sharp.
  const cut = canvas2d(box.w, box.h);
  const cctx = cut.getContext("2d", { willReadFrequently: true });
  cctx.drawImage(image, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
  const cutData = cctx.getImageData(0, 0, box.w, box.h);
  for (let y = 0; y < box.h; y++) {
    for (let x = 0; x < box.w; x++) {
      const m = alpha[(y + box.y) * srcW + (x + box.x)];
      const o = (y * box.w + x) * 4;
      // Multiplied by whatever transparency the photo already had. A PNG or a
      // sticker arrives with transparent pixels whose colour is black, and the
      // mask runs a little wider than the subject, so overwriting the alpha
      // outright ringed the subject in opaque black.
      cutData.data[o + 3] = Math.round(m * cutData.data[o + 3]);
    }
  }
  bleedColour(cutData, box.w, box.h);
  cctx.putImageData(cutData, 0, 0);

  const S = STICKER_SIZE;
  const rimPx = rimShare > 0 ? Math.max(6, Math.round(S * rimShare)) : 0;
  const shadowPx = wantShadow ? Math.round((rimPx || 10) * 1.5) : 0;
  const dy = wantShadow ? Math.round((rimPx || 10) * 0.55) : 0;
  const pad = rimPx + shadowPx + dy + 2;

  const scale = (S - 2 * pad) / Math.max(box.w, box.h);
  let outW = Math.round(box.w * scale) + 2 * pad;
  let outH = Math.round(box.h * scale) + 2 * pad;
  // Telegram wants one side to be exactly 512, the other 512 or less.
  if (outW >= outH) { outH = Math.min(S, Math.round(outH * (S / outW))); outW = S; }
  else { outW = Math.min(S, Math.round(outW * (S / outH))); outH = S; }

  const out = canvas2d(outW, outH);
  const ctx = out.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";

  const dw = outW - 2 * pad, dh = outH - 2 * pad;
  const subject = canvas2d(outW, outH);
  const sctx = subject.getContext("2d", { willReadFrequently: true });
  sctx.imageSmoothingQuality = "high";
  sctx.drawImage(cut, 0, 0, box.w, box.h, pad, pad, dw, dh);

  // Binary silhouette of the scaled subject, then its distance field.
  const sData = sctx.getImageData(0, 0, outW, outH).data;
  const inside = new Uint8Array(outW * outH);
  for (let i = 0, n = outW * outH; i < n; i++) inside[i] = sData[i * 4 + 3] >= 128 ? 1 : 0;
  const dist = distanceField(inside, outW, outH);

  // Rim and shadow, written straight into one RGBA buffer. The shadow reads the
  // same distance field a few pixels higher up, which drops it below the rim.
  const base = ctx.createImageData(outW, outH);
  const px = base.data;
  const shadowMax = wantShadow ? 0.42 : 0;   // reads on a light chat background without going muddy
  for (let y = 0; y < outH; y++) {
    const row = y * outW;
    const sRow = Math.max(0, y - dy) * outW;
    for (let x = 0; x < outW; x++) {
      const i = row + x;
      const rimA = Math.min(1, Math.max(0, rimPx + 0.5 - dist[i]));
      let shA = 0;
      if (shadowMax > 0 && rimA < 1) {
        const ds = dist[sRow + x];
        const t = Math.min(1, Math.max(0, (rimPx + shadowPx - ds) / shadowPx));
        shA = t * t * shadowMax * (1 - rimA);
      }
      const a = rimA + shA;
      if (a <= 0) continue;
      const o = i * 4;
      const k = rimA / a;                // the shadow is black, so only the rim adds colour
      px[o] = Math.round(rimR * k);
      px[o + 1] = Math.round(rimG * k);
      px[o + 2] = Math.round(rimB * k);
      px[o + 3] = Math.round(Math.min(1, a) * 255);
    }
  }
  ctx.putImageData(base, 0, 0);
  ctx.drawImage(subject, 0, 0);

  if (opts.text) drawCaption(ctx, outW, outH, opts.text, opts.textPos || "bottom");

  // placed: how the source crop sits on the sticker, so a tap on the preview
  // can be mapped back to a pixel of the original photo.
  return { canvas: out, width: outW, height: outH, placed: { box, pad, dw, dh } };
}

// A caption over the sticker, in the shape stickers have always used: heavy
// white letters with a dark outline, so they hold up over a photograph. The
// size is found by trying and shrinking, and it wraps onto a second line
// rather than running off the edge.
function drawCaption(ctx, w, h, raw, pos) {
  const text = String(raw).trim().slice(0, 60);
  if (!text) return;

  const side = Math.round(w * 0.06);
  const maxW = w - side * 2;
  const font = (px) => `700 ${px}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif`;

  // Largest size at which the caption fits, on one line or two.
  let size = Math.round(h * 0.17), lines = [text];
  for (; size > 10; size -= 1) {
    ctx.font = font(size);
    if (ctx.measureText(text).width <= maxW) { lines = [text]; break; }
    const words = text.split(/\s+/);
    if (words.length > 1) {
      let best = null;
      for (let i = 1; i < words.length; i++) {
        const a = words.slice(0, i).join(" "), b = words.slice(i).join(" ");
        const wide = Math.max(ctx.measureText(a).width, ctx.measureText(b).width);
        if (wide <= maxW && (!best || wide < best.wide)) best = { a, b, wide };
      }
      if (best) { lines = [best.a, best.b]; break; }
    }
  }

  ctx.font = font(size);
  ctx.textAlign = "center";
  ctx.textBaseline = pos === "top" ? "top" : "alphabetic";
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(3, Math.round(size * 0.2));
  ctx.strokeStyle = "#101216";
  ctx.fillStyle = "#FFFFFF";

  const step = Math.round(size * 1.08);
  const edge = Math.round(h * 0.045);
  // From the top of the letters going down, or from the last baseline going up,
  // so the stroke never touches the edge of the sticker either way.
  let y = pos === "top" ? edge : h - edge - (lines.length - 1) * step;
  for (const line of lines) {
    ctx.strokeText(line, w / 2, y, maxW);
    ctx.fillText(line, w / 2, y, maxW);
    y += step;
  }
}

// Encodes the sticker, preferring WebP and falling back to PNG where the
// browser cannot encode WebP. Telegram accepts both, up to 512 KB.
export async function encodeSticker(canvas, limit = 480 * 1024) {
  const tryType = async (type, q) =>
    new Promise((resolve) => canvas.toBlob((b) => resolve(b && b.type === type ? b : null), type, q));

  for (const q of [0.92, 0.85, 0.75, 0.6]) {
    const b = await tryType("image/webp", q);
    if (b && b.size <= limit) return b;
    if (b && q === 0.6) return b;
  }
  const png = await tryType("image/png");
  if (png) return png;
  throw new Error("encode_failed");
}
