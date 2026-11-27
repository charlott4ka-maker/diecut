// ---------------------------------------------------------------------------
// The other way to make a sticker: keep the whole photo and give it a shape.
// The shapes are drawn with the canvas path API, so their edges come out
// antialiased for free and the rest of the pipeline can treat the result as an
// ordinary mask.
// ---------------------------------------------------------------------------

export const SHAPES = ["round", "circle", "square"];

export function shapeMask(w, h, kind = "round") {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#FFFFFF";

  if (kind === "circle") {
    // A circle, not an oval: the diameter is the shorter side of the photo.
    const r = Math.min(w, h) / 2;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === "square") {
    ctx.fillRect(0, 0, w, h);
  } else {
    const r = Math.round(Math.min(w, h) * 0.12);
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(0, 0, w, h, r);
    else {
      ctx.moveTo(r, 0);
      ctx.arcTo(w, 0, w, h, r);
      ctx.arcTo(w, h, 0, h, r);
      ctx.arcTo(0, h, 0, 0, r);
      ctx.arcTo(0, 0, w, 0, r);
      ctx.closePath();
    }
    ctx.fill();
  }

  const d = ctx.getImageData(0, 0, w, h).data;
  const mask = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) mask[i] = d[i * 4 + 3] / 255;
  return mask;
}
