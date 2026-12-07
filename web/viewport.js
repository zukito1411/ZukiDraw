export function rotatePoint(x, y, angle) {
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  return {x: x * cosine - y * sine, y: x * sine + y * cosine};
}

export function angleDelta(angle, base) {
  const difference = angle - base;
  return Math.atan2(Math.sin(difference), Math.cos(difference));
}

export function anchoredPan(pan, initial, current, scale, turn) {
  const offset = rotatePoint(initial.x - pan.x, initial.y - pan.y, turn);
  return {x: current.x - offset.x * scale, y: current.y - offset.y * scale};
}

export function documentPoint(point, pan, angle, scale, width, height) {
  const offset = rotatePoint(point.x - pan.x, point.y - pan.y, -angle);
  return [width / 2 + offset.x / scale, height / 2 + offset.y / scale];
}
