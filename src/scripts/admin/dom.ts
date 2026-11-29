/** Required element lookup: the page markup is static, so a miss is a bug. */
export function must<T extends Element>(selector: string, root: ParentNode = document): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Admin markup is missing ${selector}`);
  return el;
}
