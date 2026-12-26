// Only the guarded page namespaces, never an auth endpoint (some start
// external redirects). Keep the target small enough for sealed cookies
// and the 1 KiB recovery form. Never decode and redirect a second time.
export function returnTo(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 512 || /[^!-~]|[\\#]|%(?![\da-f]{2})|%(?:0[\da-f]|1[\da-f]|7f)/i.test(value)) return null;
  if (new URLSearchParams({ returnTo: value }).toString().length > 800) return null;
  // Match the router's optional final slash, but redirect to the original URL.
  const path = value.split('?')[0]!.replace(/\/$/, '');
  if (path !== '/device' && !/^\/account(?:\/[\w.~-]+)*$/.test(path)) return null;
  if (path.split('/').some((part) => part === '.' || part === '..')) return null;
  return value;
}

export function withReturnTo(path: string, value: unknown): string {
  const target = returnTo(value);
  return target === null ? path : path + (path.includes('?') ? '&' : '?') + 'returnTo=' + encodeURIComponent(target);
}
