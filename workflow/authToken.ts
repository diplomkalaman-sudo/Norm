// Only an application session lives in this tab. Provider API keys remain on the server.
const storageKey = 'syllabus-session:' + (import.meta.env.VITE_API_URL ?? 'local');

export function saveSessionToken(token: string | null) {
  try {
    if (token) sessionStorage.setItem(storageKey, token);
    else sessionStorage.removeItem(storageKey);
  } catch { /* Storage may be disabled by the browser. */ }
}

export function sessionHeaders(): Record<string, string> {
  try {
    const token = sessionStorage.getItem(storageKey);
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch { return {}; }
}
