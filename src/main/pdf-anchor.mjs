import { colors } from '../shared/colors.mjs';

export function validAnchor(document, draft) {
  const { page, color, quote, rects } = draft ?? {};
  return Boolean(document && Number.isSafeInteger(page) && page >= 1 && page <= document.page_count &&
    Object.hasOwn(colors, color) && typeof quote === 'string' && quote.trim() && quote.length <= 24000 &&
    Array.isArray(rects) && rects.length && rects.length <= 3000 &&
    rects.every((rect) => Array.isArray(rect) && rect.length === 4 &&
      rect.every((value) => Number.isFinite(value) && Math.abs(value) <= 1e8) &&
      rect[0] < rect[2] && rect[1] < rect[3]));
}
