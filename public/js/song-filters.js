export function buildSongQuery(formData) {
  const query = new URLSearchParams(formData);
  for (const key of ["q", "artist", "tag"]) {
    const value = query.get(key)?.trim();
    if (value) query.set(key, value);
    else query.delete(key);
  }
  return query;
}
