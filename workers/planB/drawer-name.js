export function normalizeDrawerNameKey(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase("ja")
    .replace(/\s+/gu, "")
    .replace(/[ァ-ヶ]/gu, (character) =>
      String.fromCharCode(character.charCodeAt(0) - 0x60)
    );
}

// Reuse an existing official drawer label only when the spelling difference
// is deterministic. Semantic guesses remain for the extraction model/admin review.
export function resolveExistingDrawerName(candidate, existingRows) {
  const trimmed = typeof candidate === "string" ? candidate.trim() : "";
  if (!trimmed) return trimmed;

  const names = [...new Set((existingRows || [])
    .map((row) => typeof row?.drawer_name === "string" ? row.drawer_name.trim() : "")
    .filter(Boolean))];

  const exact = names.find((name) => name === trimmed);
  if (exact) return exact;

  const key = normalizeDrawerNameKey(trimmed);
  if (!key) return trimmed;
  const matches = names.filter((name) => normalizeDrawerNameKey(name) === key);
  return matches.length === 1 ? matches[0] : trimmed;
}
