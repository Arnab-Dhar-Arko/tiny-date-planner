/** Access to the Claude artifact runtime's capabilities (shared db, downloads). Absent when the app runs elsewhere. */
type ClaudeHost = { use: (name: string) => Promise<unknown> };

function host(): ClaudeHost | null {
  const candidate = (window as unknown as { claude?: ClaudeHost }).claude;
  return candidate && typeof candidate.use === "function" ? candidate : null;
}

/** Resolves the capability, or null when this view can't run it. Waits briefly for the runtime to appear. */
export async function claudeUse<T>(name: string, waitMs = 4000): Promise<T | null> {
  const started = Date.now();
  let h = host();
  while (!h && Date.now() - started < waitMs) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    h = host();
  }
  if (!h) return null;
  try {
    return ((await h.use(name)) as T) ?? null;
  } catch {
    return null;
  }
}

/* Minimal types for the parts of the db capability this app uses. */
export type DbError = { code: string; message: string };
export type DocSnap = { id: string; exists: boolean; data(): Record<string, unknown> | undefined; metadata: { fromCache: boolean; hasPendingWrites: boolean } };
export type QuerySnap = { docs: DocSnap[]; docChanges(): { type: "added" | "modified" | "removed"; doc: DocSnap }[]; metadata: { fromCache: boolean; hasPendingWrites: boolean } };
export type DocRef = { id: string; path: string; get(): Promise<DocSnap>; set(data: Record<string, unknown>): Promise<void>; delete(): Promise<void> };
export type CollectionRef = { doc(id?: string): DocRef; onSnapshot(next: (snap: QuerySnap) => void, error?: (e: DbError) => void): () => void };
export type SharedDb = { doc(path: string): DocRef; collection(path: string): CollectionRef };

export type Downloads = { save(request: { filename: string; data: string | Blob | ArrayBuffer | ArrayBufferView }): Promise<{ status: string }> };
