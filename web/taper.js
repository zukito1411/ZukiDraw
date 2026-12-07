export const MAX_TAPER = 512;

export function taperOptions({taperStart, taperEnd, tipWidth}, scale = 1) {
  return (taperStart || taperEnd) && tipWidth !== 100 ?
    {start: taperStart * scale, end: taperEnd * scale, tip: tipWidth} : undefined;
}

export function taperMetrics(points, taper) {
  if (!taper || points.length < 2 || (!taper.start && !taper.end) || taper.tip === 100) return null;
  const distances = new Float64Array(points.length);
  for (let index = 1; index < points.length; index++) {
    const [x, y] = points[index];
    const [previousX, previousY] = points[index - 1];
    distances[index] = distances[index - 1] + Math.hypot(x - previousX, y - previousY);
  }
  const length = distances.at(-1);
  if (!length) return null;

  // Short flicks taper smoothly from both ends without reducing their center weight.
  const overlap = Math.max(1, (taper.start + taper.end) / length);
  const start = taper.start / overlap;
  const end = taper.end / overlap;
  const tip = taper.tip / 100;
  return {
    distances, length, start, end,
    weight(distance) {
      const ratio = Math.max(0, Math.min(1, start ? distance / start : 1, end ? (length - distance) / end : 1));
      const curve = ratio * ratio * (3 - 2 * ratio);
      return tip + (1 - tip) * curve;
    }
  };
}
