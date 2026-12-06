export function normalizeName(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function resolveFilter(filters, input) {
  const query = String(input ?? '').trim();
  if (!query) return { filter: null, matches: [] };

  const lower = query.toLowerCase();
  const exact =
    filters.find((entry) => entry.id.toLowerCase() === lower) ??
    filters.find((entry) => entry.name.toLowerCase() === lower) ??
    filters.find(
      (entry) =>
        normalizeName(entry.name) === normalizeName(lower) ||
        normalizeName(entry.id) === normalizeName(lower),
    );
  if (exact) return { filter: exact, matches: [exact] };

  const matches = filters.filter(
    (entry) => entry.id.toLowerCase().includes(lower) || entry.name.toLowerCase().includes(lower),
  );

  return { filter: matches.length === 1 ? matches[0] : null, matches };
}
