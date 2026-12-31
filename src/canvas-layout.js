export function getCanvasWorldBounds(context, width, height) {
  const matrix = context.getTransform();
  const determinant = matrix.a * matrix.d - matrix.b * matrix.c;
  if (!determinant) throw new RangeError("Canvas transform must be invertible.");

  const corners = [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ].map(([x, y]) => {
    const screenX = x - matrix.e;
    const screenY = y - matrix.f;
    return [
      (matrix.d * screenX - matrix.c * screenY) / determinant,
      (matrix.a * screenY - matrix.b * screenX) / determinant,
    ];
  });
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const right = Math.max(...xs);
  const bottom = Math.max(...ys);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function getCoverRect(sourceWidth, sourceHeight, bounds) {
  if (sourceWidth <= 0 || sourceHeight <= 0 || bounds.width <= 0 || bounds.height <= 0) {
    throw new RangeError("Source and target dimensions must be greater than zero.");
  }

  const scale = Math.max(bounds.width / sourceWidth, bounds.height / sourceHeight);
  const width = sourceWidth * scale;
  const height = sourceHeight * scale;
  return {
    x: bounds.x + (bounds.width - width) / 2,
    y: bounds.y + (bounds.height - height) / 2,
    width,
    height,
  };
}
