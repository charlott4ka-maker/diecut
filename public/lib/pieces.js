// ---------------------------------------------------------------------------
// The cutout model marks everything it finds salient, which on a busy photo is
// the subject plus whatever stood next to it: a reflection, a second object, a
// patch of background. Splitting the mask into connected pieces lets us drop
// the small ones outright and lets the person tap the rest away.
// ---------------------------------------------------------------------------

// Labels every pixel above the threshold with the id of its connected piece
// (4-connected). Label 0 means "outside the mask"; pieces start at 1.
export function findPieces(mask, w, h, t = 0.5) {
  const labels = new Int32Array(w * h);
  const sizes = [0];
  const stack = new Int32Array(w * h);

  for (let start = 0; start < w * h; start++) {
    if (labels[start] !== 0 || mask[start] < t) continue;
    const id = sizes.length;
    let size = 0;
    let top = 0;
    stack[top++] = start;
    labels[start] = id;

    while (top > 0) {
      const i = stack[--top];
      size++;
      const x = i % w, y = (i / w) | 0;
      if (x > 0 && labels[i - 1] === 0 && mask[i - 1] >= t) { labels[i - 1] = id; stack[top++] = i - 1; }
      if (x < w - 1 && labels[i + 1] === 0 && mask[i + 1] >= t) { labels[i + 1] = id; stack[top++] = i + 1; }
      if (y > 0 && labels[i - w] === 0 && mask[i - w] >= t) { labels[i - w] = id; stack[top++] = i - w; }
      if (y < h - 1 && labels[i + w] === 0 && mask[i + w] >= t) { labels[i + w] = id; stack[top++] = i + w; }
    }
    sizes.push(size);
  }
  return { labels, sizes };
}

// Pieces worth dropping without asking: anything much smaller than the biggest
// one is noise rather than a thing the person meant to keep.
export function tinyPieces(sizes, share = 0.1) {
  let biggest = 0;
  for (let i = 1; i < sizes.length; i++) if (sizes[i] > biggest) biggest = sizes[i];
  const drop = new Set();
  for (let i = 1; i < sizes.length; i++) if (sizes[i] < biggest * share) drop.add(i);
  return drop;
}

// The mask with the dropped pieces erased. The original is left alone, so a
// piece can come back.
export function maskWithout(mask, labels, dropped) {
  if (!dropped.size) return mask;
  const out = new Float32Array(mask.length);
  for (let i = 0; i < mask.length; i++) out[i] = dropped.has(labels[i]) ? 0 : mask[i];
  return out;
}

// How many pieces survive, so the UI only mentions tapping when there is
// something to tap.
export function keptCount(sizes, dropped) {
  let n = 0;
  for (let i = 1; i < sizes.length; i++) if (!dropped.has(i)) n++;
  return n;
}
