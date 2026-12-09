export const studyLayouts = ['map-left', 'map-right', 'map-top', 'map-bottom', 'map-only', 'document-only'];

export function matchingPosition(location, source, anchors, pageCount) {
  const target = source === 'primary' ? 'reference' : 'primary';
  const coordinate = location.page + location.offset;
  const next = anchors.findIndex((anchor) => anchor[source] > coordinate);
  const before = next === -1 ? anchors.at(-1) : anchors[next - 1];
  const after = anchors[next];
  let mapped = coordinate;
  if (before && after) {
    const fraction = (coordinate - before[source]) / (after[source] - before[source]);
    mapped = before[target] + fraction * (after[target] - before[target]);
  } else if (before || after) {
    const anchor = before ?? after;
    mapped += anchor[target] - anchor[source];
  }
  mapped = Math.max(1, Math.min(pageCount + 0.9999, mapped));
  const page = Math.floor(mapped);
  return { page, offset: mapped - page };
}
