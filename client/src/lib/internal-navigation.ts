export function isExternalAppUrl(url: string): boolean {
  if (/^(mailto:|tel:|sms:|data:|blob:)/i.test(url)) return true;
  try {
    const parsed = new URL(url, window.location.origin);
    return parsed.origin !== window.location.origin;
  } catch {
    return false;
  }
}
