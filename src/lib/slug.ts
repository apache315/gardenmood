const MAX_LENGTH = 60;

export function slugify(text: string): string {
  const slug = text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’‘`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_LENGTH)
    .replace(/-+$/g, '');
  return slug || 'post';
}

export function makeSlug(text: string, now: Date): string {
  return `${slugify(text)}-${now.getTime().toString(36).slice(-4)}`;
}
