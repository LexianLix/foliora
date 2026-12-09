export function normalizedRect(x0, y0, x1, y1) {
  return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
}

export function captureRect(viewport, paper, rect) {
  const left = Math.max(rect.left, paper.left);
  const top = Math.max(rect.top, paper.top);
  const right = Math.min(rect.right, paper.right);
  const bottom = Math.min(rect.bottom, paper.bottom);
  if (right - left < 0.2 || bottom - top < 0.2) return null;

  return normalizedRect(
    ...viewport.convertToPdfPoint(left - paper.left, top - paper.top),
    ...viewport.convertToPdfPoint(right - paper.left, bottom - paper.top),
  );
}

export function projectRect(viewport, [x0, y0, x1, y1]) {
  return normalizedRect(
    ...viewport.convertToViewportPoint(x0, y0), ...viewport.convertToViewportPoint(x1, y1),
  );
}
