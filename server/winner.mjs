export function wins(candidate, current) {
  if (!current || candidate.updatedAt !== current.updatedAt) return !current || candidate.updatedAt > current.updatedAt
  if (!!candidate.deletedAt !== !!current.deletedAt) return !!candidate.deletedAt
  const canonical = entity => JSON.stringify(entity, Object.keys(entity).sort())
  return canonical(candidate) > canonical(current)
}
