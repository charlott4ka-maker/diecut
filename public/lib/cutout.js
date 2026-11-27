// ---------------------------------------------------------------------------
// Background removal in the browser: U^2-Net (the small u2netp, 4.5 MB) run by
// onnxruntime-web on the CPU. Nothing leaves the phone and nothing costs money
// per image, which is the whole point of doing it here instead of on a server.
// ---------------------------------------------------------------------------

const SIZE = 320;                       // the resolution u2netp was trained at
const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

let sessionPromise = null;

export function loadModel(onProgress) {
  if (sessionPromise) return sessionPromise;
  sessionPromise = (async () => {
    const ort = window.ort;
    ort.env.wasm.wasmPaths = "/vendor/";
    ort.env.wasm.numThreads = 1;        // no cross-origin isolation, so no workers
    ort.env.wasm.proxy = false;
    ort.env.logLevel = "error";

    // Fetched by hand so the UI can show real progress on a 4.5 MB download.
    const res = await fetch("/model/u2netp.onnx");
    if (!res.ok) throw new Error("model_http_" + res.status);
    const total = Number(res.headers.get("content-length") || 0);
    const reader = res.body.getReader();
    const chunks = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      if (onProgress) onProgress(total ? got / total : 0);
    }
    const bytes = new Uint8Array(got);
    let at = 0;
    for (const c of chunks) { bytes.set(c, at); at += c.length; }

    return ort.InferenceSession.create(bytes, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
  })();
  return sessionPromise;
}

// The transparency a picture already carries, as a mask, or null when it is
// opaque. A sticker or a cut-out PNG is already the answer, so there is no
// point asking the model and no way its guess would be better.
export function ownAlpha(image, srcW, srcH, minShare = 0.02) {
  const c = document.createElement("canvas");
  c.width = srcW; c.height = srcH;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(image, 0, 0);
  const d = ctx.getImageData(0, 0, srcW, srcH).data;
  const n = srcW * srcH;
  let clear = 0;
  const mask = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = d[i * 4 + 3];
    mask[i] = a / 255;
    if (a < 250) clear++;
  }
  return clear / n >= minShare ? mask : null;
}

// Returns a Float32Array of srcW*srcH alpha values in 0..1.
export async function cutout(image, srcW, srcH) {
  const session = await loadModel();

  const small = document.createElement("canvas");
  small.width = SIZE; small.height = SIZE;
  const sctx = small.getContext("2d", { willReadFrequently: true });
  sctx.imageSmoothingQuality = "high";
  // On white, not on the canvas default of transparent black: a picture that
  // carries its own transparency would otherwise reach the model as a subject
  // sitting on black, and black is exactly what it reads as foreground.
  sctx.fillStyle = "#FFFFFF";
  sctx.fillRect(0, 0, SIZE, SIZE);
  sctx.drawImage(image, 0, 0, srcW, srcH, 0, 0, SIZE, SIZE);
  const rgba = sctx.getImageData(0, 0, SIZE, SIZE).data;

  const input = new Float32Array(3 * SIZE * SIZE);
  const plane = SIZE * SIZE;
  for (let i = 0; i < plane; i++) {
    input[i] = (rgba[i * 4] / 255 - MEAN[0]) / STD[0];
    input[plane + i] = (rgba[i * 4 + 1] / 255 - MEAN[1]) / STD[1];
    input[2 * plane + i] = (rgba[i * 4 + 2] / 255 - MEAN[2]) / STD[2];
  }

  const ort = window.ort;
  const tensor = new ort.Tensor("float32", input, [1, 3, SIZE, SIZE]);
  const result = await session.run({ [session.inputNames[0]]: tensor });
  const raw = result[session.outputNames[0]].data;

  // u2net's output is unbounded, so it is min/max normalised, as in rembg.
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < plane; i++) { const v = raw[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
  const span = hi - lo || 1;
  const mask = new Float32Array(plane);
  for (let i = 0; i < plane; i++) mask[i] = (raw[i] - lo) / span;

  return upscale(mask, SIZE, SIZE, srcW, srcH);
}

// Bilinear resize of a single channel.
export function upscale(src, sw, sh, dw, dh) {
  const out = new Float32Array(dw * dh);
  const fx = sw / dw, fy = sh / dh;
  for (let y = 0; y < dh; y++) {
    const sy = Math.min(sh - 1, Math.max(0, (y + 0.5) * fy - 0.5));
    const y0 = Math.floor(sy), y1 = Math.min(sh - 1, y0 + 1), wy = sy - y0;
    for (let x = 0; x < dw; x++) {
      const sx = Math.min(sw - 1, Math.max(0, (x + 0.5) * fx - 0.5));
      const x0 = Math.floor(sx), x1 = Math.min(sw - 1, x0 + 1), wx = sx - x0;
      const a = src[y0 * sw + x0], b = src[y0 * sw + x1];
      const c = src[y1 * sw + x0], d = src[y1 * sw + x1];
      out[y * dw + x] = (a * (1 - wx) + b * wx) * (1 - wy) + (c * (1 - wx) + d * wx) * wy;
    }
  }
  return out;
}
