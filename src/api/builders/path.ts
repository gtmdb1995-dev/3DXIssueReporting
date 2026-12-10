/**
 * DEVELOPER NOTE – fills `{param}` placeholders in an endpoint path, safely encoded.
 */
/** Fills `{param}` segments of a path template, URL-encoding every value. */
export function fillPath(template: string, params: Readonly<Record<string, string>>): string {
  const used = new Set<string>();
  const path = template.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (_m, name: string) => {
    const value = params[name];
    if (value === undefined || value === '') throw new Error(`missing path parameter "${name}"`);
    used.add(name);
    return encodeURIComponent(value);
  });
  for (const name of Object.keys(params)) {
    if (!used.has(name)) throw new Error(`unknown path parameter "${name}"`);
  }
  return path;
}
