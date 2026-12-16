const editors = new Map<string, () => Promise<void>>();
export function registerProfileEditor(id: string, flush: () => Promise<void>) {
  editors.set(id, flush);
  return () => { if (editors.get(id) === flush) editors.delete(id); };
}
export async function flushProfileEditors() {
  for (const flush of editors.values()) await flush();
}
