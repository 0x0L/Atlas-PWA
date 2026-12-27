export function ringsOf(geometry) {
  return geometry.type === "Polygon" ? geometry.coordinates : geometry.coordinates.flat();
}

export function edgeKey(start, end) {
  const a = start.join(","), b = end.join(",");
  if (a !== b) return a < b ? a + "/" + b : b + "/" + a;
}

// Match original Natural Earth segments in either direction, including
// enclave boundaries. A shared vertex alone does not imply a border.
export function sharedBorders(features, onBorder) {
  const owners = new Map(), borders = new Set();
  for (const { properties, geometry } of features) {
    const id = properties.ADM0_A3;
    for (const ring of ringsOf(geometry)) {
      for (let i = 1; i < ring.length; i++) {
        const key = edgeKey(ring[i - 1], ring[i]);
        if (!key) continue;
        const other = owners.get(key);
        if (!other) {
          owners.set(key, id);
        } else if (other !== id) {
          borders.add(key);
          onBorder?.(id, other, ring[i]);
        }
      }
    }
  }
  return borders;
}
