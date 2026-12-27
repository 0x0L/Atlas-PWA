import labels from "./map-labels.json" with { type: "json" };

export const neighbours = (country) => Object.keys(labels[country.id].borders);

// Work in screen pixels so text and spacing stay constant when zooming.
export function labelAnchor(country, target, view, scale, path) {
  const [left, top, width, height] = view;
  function project([lon, y]) {
    const x = lon + 360 * Math.round((left + width / 2 - lon) / 360);
    if (x >= left && x <= left + width && y >= top && y <= top + height)
      return [(x - left) / scale, (y - top) / scale];
  }
  const { at, borders } = labels[country.id];
  const [lon, lat] = country.capitalCoords;
  const centre = project(country.dot || at) || project([lon, -lat]);
  if (centre) return centre;

  // A large neighbour may only be visible along the shared border.
  const border = borders[target.id];
  if (!border || !project(border)) return;
  if (path?.isPointInFill) {
    for (const distance of [24, 12, 6]) {
      for (let angle = 0; angle < 2 * Math.PI; angle += Math.PI / 4) {
        const x = border[0] + distance * scale * Math.cos(angle);
        const y = border[1] + distance * scale * Math.sin(angle);
        const position = project([x, y]);
        if (position && path.isPointInFill(new DOMPoint(x, y))) return position;
      }
    }
  }
  return project(border);
}

export function placeLabel([x, y], width, height, bounds, occupied) {
  let best, shortest = Infinity;
  // Try the anchor first, then offset crowded names and draw a leader line.
  for (const dy of [0, -23, 23, -46, 46, -69, 69]) {
    for (const dx of [0, -width / 2 - 8, width / 2 + 8, -width - 10, width + 10]) {
      const cx = Math.max(width / 2 + 3, Math.min(bounds.width - width / 2 - 3, x + dx));
      const cy = Math.max(height / 2 + 3, Math.min(bounds.height - height / 2 - 3, y + dy));
      let distance = Math.hypot(cx - x, cy - y);
      if (distance >= shortest) continue;
      if (occupied.some((box) =>
        Math.abs(box.cx - cx) < (box.width + width) / 2 + 3 &&
        Math.abs(box.cy - cy) < (box.height + height) / 2 + 2
      )) continue;
      // Prefer a connector that won't disappear behind another label.
      for (let d = 8; d < distance; d += 6) {
        const px = x + (cx - x) * d / distance;
        const py = y + (cy - y) * d / distance;
        if (occupied.some((box) => Math.abs(box.cx - px) < box.width / 2 &&
            Math.abs(box.cy - py) < box.height / 2)) {
          distance += 80;
          break;
        }
      }
      if (distance >= shortest) continue;
      best = { cx, cy, width, height };
      shortest = distance;
    }
  }
  return best;
}
