// ---------------------------------------------------------------------------
// The other way to make a sticker: keep the whole photo and give it a shape.
// All three shapes are 1:1, cut from the middle of the photo, so switching
// between them only changes the corners and never the proportions. They are
// drawn with the canvas path API, so their edges come out antialiased and the
// rest of the pipeline can treat the result as an ordinary mask.
// ---------------------------------------------------------------------------

export const SHAPES = ["round", "circle", "square"];

export function shapeMask(w, h, kind = "round") {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#FFFFFF";

  const side = Math.min(w, h);
  const x = Math.round((w - side) / 2);
  const y = Math.round((h - side) / 2);

  if (kind === "circle") {
    ctx.beginPath();
    ctx.arc(x + side / 2, y + side / 2, side / 2, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === "square") {
    ctx.fillRect(x, y, side, side);
  } else {
    const r = Math.round(side * 0.14);
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, side, side, r);
    else {
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + side, y, x + side, y + side, r);
      ctx.arcTo(x + side, y + side, x, y + side, r);
      ctx.arcTo(x, y + side, x, y, r);
      ctx.arcTo(x, y, x + side, y, r);
      ctx.closePath();
    }
    ctx.fill();
  }

  const d = ctx.getImageData(0, 0, w, h).data;
  const mask = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) mask[i] = d[i * 4 + 3] / 255;
  return mask;
}

// A quarter turn clockwise of the photo and of whatever mask goes with it, so
// turning a picture does not mean working the model out again.
export function rotate90(image, w, h, mask) {
  const c = document.createElement("canvas");
  c.width = h; c.height = w;
  const ctx = c.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.translate(h, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(image, 0, 0, w, h);

  let turned = null;
  if (mask) {
    turned = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const row = y * w, col = h - 1 - y;
      for (let x = 0; x < w; x++) turned[x * h + col] = mask[row + x];
    }
  }
  return { image: c, width: h, height: w, mask: turned };
}
