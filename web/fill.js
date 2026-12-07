export const MAX_FILL_RUNS = 750_000;

// A run uses a row-major start and a length. Runs can cross row boundaries
// inside the bounding box, which keeps large, flat fills small on disk.
export function traceFill(pixels, width, height, x, y, {tolerance, contiguous}) {
  const seed = y * width + x;
  const offset = seed * 4;
  const alpha = pixels[offset + 3];
  const red = pixels[offset] * alpha;
  const green = pixels[offset + 1] * alpha;
  const blue = pixels[offset + 2] * alpha;
  const threshold = Math.round(tolerance * 255 / 100);
  const rgbThreshold = threshold * 255;
  const visited = new Uint8Array(width * height);
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;

  function matches(index) {
    if (visited[index]) return false;
    const channel = index * 4;
    const opacity = pixels[channel + 3];
    return Math.abs(opacity - alpha) <= threshold &&
      Math.abs(pixels[channel] * opacity - red) <= rgbThreshold &&
      Math.abs(pixels[channel + 1] * opacity - green) <= rgbThreshold &&
      Math.abs(pixels[channel + 2] * opacity - blue) <= rgbThreshold;
  }

  function mark(row, start, end) {
    visited.fill(1, row * width + start, row * width + end + 1);
    left = Math.min(left, start);
    right = Math.max(right, end);
    top = Math.min(top, row);
    bottom = Math.max(bottom, row);
  }

  if (contiguous) {
    const stack = [];
    function scan(row, start, end) {
      const first = row * width;
      let column = start;
      while (column <= end) {
        if (!matches(first + column)) {
          column++;
          continue;
        }
        let lo = column;
        let hi = column;
        while (lo > 0 && matches(first + lo - 1)) lo--;
        while (hi < width - 1 && matches(first + hi + 1)) hi++;
        mark(row, lo, hi);
        stack.push(lo, hi, row);
        column = hi + 1;
      }
    }
    scan(y, x, x);
    while (stack.length) {
      const row = stack.pop();
      const hi = stack.pop();
      const lo = stack.pop();
      if (row > 0) scan(row - 1, lo, hi);
      if (row < height - 1) scan(row + 1, lo, hi);
    }
  } else {
    for (let row = 0; row < height; row++) {
      const first = row * width;
      let column = 0;
      while (column < width) {
        if (!matches(first + column)) {
          column++;
          continue;
        }
        const start = column++;
        while (column < width && matches(first + column)) column++;
        mark(row, start, column - 1);
      }
    }
  }

  const regionWidth = right - left + 1;
  const regionHeight = bottom - top + 1;
  const runs = [];
  let run = -1;
  let position = 0;
  for (let row = top; row <= bottom; row++) {
    for (let column = left; column <= right; column++, position++) {
      if (visited[row * width + column]) {
        if (run < 0) run = position;
      } else if (run >= 0) {
        runs.push(run, position - run);
        if (runs.length > MAX_FILL_RUNS * 2) throw new Error('This fill has too much detail. Try filling a smaller connected area.');
        run = -1;
      }
    }
  }
  if (run >= 0) runs.push(run, position - run);
  if (runs.length > MAX_FILL_RUNS * 2) throw new Error('This fill has too much detail. Try filling a smaller connected area.');
  return {x: left, y: top, width: regionWidth, height: regionHeight, runs};
}

export function paintFill(context, fill) {
  const {x, y, width, runs} = fill;
  context.save();
  context.globalAlpha = fill.opacity;
  context.fillStyle = fill.color;
  context.beginPath();
  for (let index = 0; index < runs.length; index += 2) {
    let offset = runs[index];
    let remaining = runs[index + 1];
    const column = offset % width;
    if (column || remaining < width) {
      const length = Math.min(remaining, width - column);
      context.rect(x + column, y + Math.floor(offset / width), length, 1);
      remaining -= length;
      offset += length;
    }
    const rows = Math.floor(remaining / width);
    if (rows) {
      context.rect(x, y + Math.floor(offset / width), width, rows);
      remaining -= rows * width;
      offset += rows * width;
    }
    if (remaining) context.rect(x, y + Math.floor(offset / width), remaining, 1);
  }
  context.fill();
  context.restore();
}
