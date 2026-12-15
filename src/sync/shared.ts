/**
 * Two-way sync between this device's IndexedDB (what the UI reads) and the
 * artifact's shared db (what everyone on the trip sees).
 *
 * - Every record is one shared document: <table>/<id>.
 * - Bill photos live in receipts/<expenseId> so expense lists stay small.
 * - Local writes are pushed after their transaction commits (Dexie hooks).
 * - Remote changes are applied inside transactions tagged as remote, so they
 *   are not pushed back.
 * - The first time a device connects, its existing data is uploaded (merged);
 *   after that the shared trip is the source of truth.
 */
import type { Table, Transaction } from "dexie";
import { db } from "../db/database";
import type { Expense } from "../types";
import { shrinkDataUrl } from "../utils/image";
import { claudeUse, type DbError, type DocSnap, type QuerySnap, type SharedDb } from "./claude";

export type SyncMode = "connecting" | "shared" | "readonly" | "local" | "offline";
export interface SyncState { mode: SyncMode; detail?: string }

const TABLES = ["trips", "participants", "expenses", "expenseSplits", "transfers", "exchangeRates", "places"] as const;
type TableName = (typeof TABLES)[number];
const RECEIPTS = "receipts";
const MERGED_FLAG = "roam-shared-merged-v1";

// ---------- status (tiny store for React) ----------
let state: SyncState = { mode: "connecting" };
const listeners = new Set<() => void>();
const messageListeners = new Set<(message: string, tone: "success" | "error") => void>();
function setState(next: SyncState) {
  if (next.mode === state.mode && next.detail === state.detail) return;
  state = next;
  listeners.forEach((fn) => fn());
}
export const syncStore = {
  get: () => state,
  subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
  onMessage: (fn: (message: string, tone: "success" | "error") => void) => { messageListeners.add(fn); return () => { messageListeners.delete(fn); }; },
};
const say = (message: string, tone: "success" | "error" = "error") => messageListeners.forEach((fn) => fn(message, tone));

// ---------- helpers ----------
let remote: SharedDb | null = null;
const table = (name: TableName) => (db as unknown as Record<TableName, Table<Record<string, unknown>, string>>)[name];
const keyOf = (name: TableName, row: Record<string, unknown>) => String(name === "places" ? row.key : row.id);
// doc ids allow letters, digits and _ - . ~ : @ + only
const docId = (key: string) => key.replace(/[^A-Za-z0-9_\-.~:@+]/g, (c) => (c === " " ? "+" : `~${c.charCodeAt(0).toString(16)}~`)).slice(0, 190) || "_";
const clean = (value: Record<string, unknown>) => JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
const isRemote = (trans: Transaction | undefined) => Boolean(trans && (trans as unknown as { __remote?: boolean }).__remote);

async function applyRemote(fn: () => Promise<void>) {
  await db.transaction("rw", TABLES.map((name) => table(name)), async (tx) => {
    (tx as unknown as { __remote: boolean }).__remote = true;
    await fn();
  });
}

const receiptSig = new Map<string, string>(); // expense id -> signature of the photo last synced
const sig = (data?: unknown) => (typeof data === "string" && data ? `${data.length}:${data.slice(-48)}` : "");

// Changes made on this device that the shared trip hasn't confirmed yet (survives reloads).
const DIRTY_KEY = "roam-unsynced-v1";
const dirty = new Set<string>((() => { try { return JSON.parse(localStorage.getItem(DIRTY_KEY) ?? "[]") as string[]; } catch { return []; } })());
const saveDirty = () => { try { localStorage.setItem(DIRTY_KEY, JSON.stringify([...dirty])); } catch { /* private mode */ } };
const markDirty = (path: string) => { dirty.add(path); saveDirty(); };
const markClean = (path: string) => { if (dirty.delete(path)) saveDirty(); };

// one write at a time per document
const chains = new Map<string, Promise<void>>();
function enqueue(path: string, op: () => Promise<void>) {
  markDirty(path);
  const run = (chains.get(path) ?? Promise.resolve()).then(() => withRetry(op)).then(() => markClean(path)).catch((error: DbError) => onWriteError(path, error));
  chains.set(path, run);
  return run;
}
async function withRetry(op: () => Promise<void>) {
  try {
    await op();
  } catch (error) {
    if ((error as DbError)?.code !== "unavailable") throw error;
    await new Promise((resolve) => setTimeout(resolve, 600 + Math.random() * 900));
    await op();
  }
}

let warnedReadonly = false;
let canWrite: boolean | null = null; // what the platform says about this viewer; null = not told
async function onWriteError(path: string, error: DbError) {
  const code = error?.code ?? "unavailable";
  if (code === "invalid_argument" && path.startsWith(`${RECEIPTS}/`)) { say("That bill photo is too large to share. It stays on this device only."); return; }
  if (code === "invalid_argument" && canWrite !== true && state.mode !== "readonly") {
    // Most likely: this person can view but not edit. Put back what the shared trip says.
    setState({ mode: "readonly", detail: "You can see this trip but not change it." });
    if (!warnedReadonly) {
      warnedReadonly = true;
      say("You can view this shared trip but not change it. Ask the trip owner to invite you as an Editor.");
    }
    await restore(path);
    return;
  }
  if (code === "invalid_argument") { await restore(path); return; }
  if (code === "quota_exceeded") { say("The shared trip is full. Delete some old trips or bill photos to make room."); return; }
  if (code === "resource_exhausted") { say("Saving too fast — your change will sync in a moment.", "error"); return; }
  say("A change couldn't reach the shared trip. It's saved on this device and will retry next time.");
}

async function restore(path: string) {
  markClean(path);
  if (!remote) return;
  const [collection, id] = path.split("/");
  if (collection === RECEIPTS) return;
  const name = collection as TableName;
  try {
    const snap = await remote.doc(path).get();
    await applyRemote(async () => {
      if (snap.exists) await table(name).put(snap.data() as Record<string, unknown>);
      else {
        const local = await table(name).toArray();
        const match = local.find((row) => docId(keyOf(name, row)) === id);
        if (match) await table(name).delete(keyOf(name, match));
      }
    });
  } catch { /* leave as is */ }
}

// ---------- push (local -> shared) ----------
let lastReadonlyNote = 0;
function undoForViewer(path: string) {
  if (Date.now() - lastReadonlyNote > 4000) { lastReadonlyNote = Date.now(); say("You can only view this shared trip, so that change was undone. Ask the owner to invite you as an Editor."); }
  void restore(path);
}
function pushRow(name: TableName, row: Record<string, unknown>) {
  if (!remote) return;
  const key = keyOf(name, row);
  if (state.mode === "readonly") { undoForViewer(`${name}/${docId(key)}`); return; }
  const body = { ...row };
  if (name === "expenses") {
    const photo = body.receipt_image as string | undefined;
    delete body.receipt_image;
    if (sig(photo) !== (receiptSig.get(key) ?? "")) pushReceipt(key, photo);
  }
  const path = `${name}/${docId(key)}`;
  void enqueue(path, () => remote!.doc(path).set(clean(body)));
}

function pushReceipt(expenseId: string, photo: string | undefined) {
  if (!remote) return;
  receiptSig.set(expenseId, sig(photo));
  const path = `${RECEIPTS}/${docId(expenseId)}`;
  if (!photo) { void enqueue(path, () => remote!.doc(path).delete()); return; }
  void enqueue(path, async () => {
    const data = await shrinkDataUrl(photo);
    if (data.length > 240_000) { say("That bill photo is too large to share. It stays on this device only."); return; }
    await remote!.doc(path).set({ expense_id: expenseId, data });
  });
}

function pushDelete(name: TableName, key: string) {
  if (!remote) return;
  if (state.mode === "readonly") { undoForViewer(`${name}/${docId(key)}`); return; }
  const path = `${name}/${docId(key)}`;
  void enqueue(path, () => remote!.doc(path).delete());
  if (name === "expenses" && receiptSig.get(key)) pushReceipt(key, undefined);
}

let hooksInstalled = false;
function installHooks() {
  if (hooksInstalled) return;
  hooksInstalled = true;
  for (const name of TABLES) {
    const t = table(name);
    t.hook("creating", function (_key, obj, trans) {
      if (isRemote(trans)) return;
      const row = { ...obj };
      trans.on("complete", () => pushRow(name, row));
    });
    t.hook("updating", function (mods, _key, obj, trans) {
      if (isRemote(trans)) return;
      const row: Record<string, unknown> = { ...obj };
      for (const [field, value] of Object.entries(mods)) {
        if (value === undefined) delete row[field]; else row[field] = value;
      }
      trans.on("complete", () => pushRow(name, row));
    });
    t.hook("deleting", function (key, _obj, trans) {
      if (isRemote(trans)) return;
      trans.on("complete", () => pushDelete(name, String(key)));
    });
  }
}

// ---------- pull (shared -> local) ----------
const pendingReceipts = new Map<string, string>();

async function putRemoteRows(name: TableName, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  if (name === "expenses") {
    const existing = await table("expenses").bulkGet(rows.map((row) => String(row.id))) as (Expense | undefined)[];
    rows = rows.map((row, index) => {
      const id = String(row.id);
      const photo = pendingReceipts.get(id) ?? existing[index]?.receipt_image;
      pendingReceipts.delete(id);
      return photo ? { ...row, receipt_image: photo } : row;
    });
  }
  await table(name).bulkPut(rows);
}

async function applyReceipt(expenseId: string, data: string | undefined) {
  receiptSig.set(expenseId, sig(data));
  const existing = await table("expenses").get(expenseId);
  if (!existing) { if (data) pendingReceipts.set(expenseId, data); return; }
  if ((existing.receipt_image ?? "") === (data ?? "")) return;
  await table("expenses").update(expenseId, { receipt_image: data });
}

const bodyOf = (snap: DocSnap) => snap.data() as Record<string, unknown>;

async function applyChanges(name: TableName | typeof RECEIPTS, snap: QuerySnap) {
  const changes = snap.docChanges();
  if (!changes.length) return;
  await applyRemote(async () => {
    if (name === RECEIPTS) {
      for (const change of changes) {
        const body = bodyOf(change.doc);
        const id = String(body?.expense_id ?? "");
        if (!id) continue;
        await applyReceipt(id, change.type === "removed" ? undefined : String(body.data ?? ""));
      }
      return;
    }
    const upserts = changes.filter((c) => c.type !== "removed").map((c) => bodyOf(c.doc)).filter(Boolean);
    await putRemoteRows(name, upserts);
    for (const change of changes.filter((c) => c.type === "removed")) {
      const body = bodyOf(change.doc);
      if (body) await table(name).delete(keyOf(name, body));
    }
  });
}

/** First full view from the shared trip: merge this device's data in once, then follow the shared trip. */
async function reconcile(first: Map<string, QuerySnap>) {
  const alreadyMerged = (() => { try { return localStorage.getItem(MERGED_FLAG) === "1"; } catch { return false; } })();
  const uploads: [TableName, Record<string, unknown>][] = [];
  const receiptUploads: [string, string][] = [];
  const receiptDocs = new Map<string, string>();
  for (const snap of first.get(RECEIPTS)!.docs) {
    const body = bodyOf(snap);
    if (body?.expense_id) receiptDocs.set(String(body.expense_id), String(body.data ?? ""));
  }

  await applyRemote(async () => {
    for (const name of TABLES) {
      const remoteRows = first.get(name)!.docs.map(bodyOf).filter(Boolean);
      const remoteKeys = new Set(remoteRows.map((row) => keyOf(name, row)));
      const localRows = await table(name).toArray();
      for (const row of localRows) {
        const key = keyOf(name, row);
        if (remoteKeys.has(key)) continue;
        const unsynced = dirty.has(`${name}/${docId(key)}`);
        if (alreadyMerged && !unsynced) await table(name).delete(key); // someone removed it from the shared trip
        else uploads.push([name, row]);
      }
      await putRemoteRows(name, remoteRows);
    }
    // bill photos
    const expenses = await table("expenses").toArray() as unknown as Expense[];
    for (const expense of expenses) {
      const shared = receiptDocs.get(expense.id);
      if (shared) { await applyReceipt(expense.id, shared); continue; }
      if (expense.receipt_image) {
        if (alreadyMerged && uploads.every(([n, r]) => !(n === "expenses" && r.id === expense.id))) await table("expenses").update(expense.id, { receipt_image: undefined });
        else receiptUploads.push([expense.id, expense.receipt_image]);
      }
    }
  });

  for (const [name, row] of uploads) pushRow(name, name === "expenses" ? { ...row, receipt_image: undefined } : row);
  for (const [id, photo] of receiptUploads) pushReceipt(id, photo);
  try { localStorage.setItem(MERGED_FLAG, "1"); } catch { /* private mode */ }
  if (uploads.length) say(`Shared ${uploads.filter(([n]) => n === "expenses").length} of your expenses with the group.`, "success");
}

// ---------- start ----------
let started: Promise<void> | undefined;
export function startSharedSync() {
  started ??= run();
  return started;
}

async function run() {
  const shared = await claudeUse<SharedDb>("db");
  if (!shared) { setState({ mode: "local" }); return; }
  remote = shared;
  const user = await claudeUse<{ can?: (name: string) => Promise<boolean | null> }>("user", 0);
  try { canWrite = (await user?.can?.("data.write")) ?? null; } catch { canWrite = null; }
  installHooks();
  setState(canWrite === false ? { mode: "readonly", detail: "You can see this trip but not change it." } : { mode: "connecting" });

  const names = [...TABLES, RECEIPTS] as const;
  const first = new Map<string, QuerySnap>();
  let reconciled = false;
  let queue = Promise.resolve();
  const slowTimer = window.setTimeout(() => { if (!reconciled) setState({ mode: "offline", detail: "Can't reach the shared trip yet. Showing what's on this device." }); }, 10_000);

  for (const name of names) {
    shared.collection(name).onSnapshot((snap) => {
      queue = queue.then(async () => {
        if (!reconciled) {
          if (snap.metadata.fromCache) return;
          first.set(name, snap);
          if (first.size < names.length) return;
          reconciled = true;
          window.clearTimeout(slowTimer);
          await reconcile(first);
          if (state.mode !== "readonly") setState({ mode: "shared" });
          else if (!warnedReadonly) { warnedReadonly = true; say("You're viewing a shared trip. Ask the owner to invite you as an Editor to add expenses."); }
          return;
        }
        await applyChanges(name, snap);
      }).catch((error) => console.error("sync apply failed", error));
    }, (error) => {
      console.error("shared trip listener stopped", name, error);
      if (error.code === "revoked") setState({ mode: "offline", detail: "Lost the connection to the shared trip. Reopen the app to reconnect." });
      else if (!reconciled) setState({ mode: "offline", detail: "Can't reach the shared trip. Showing what's on this device." });
    });
  }
}

/** Removes everything, on this device and in the shared trip. */
export async function clearEverywhere() {
  const keys = await Promise.all(TABLES.map(async (name) => [name, (await table(name).toArray()).map((row) => keyOf(name, row))] as const));
  await db.transaction("rw", TABLES.map((name) => table(name)), async () => {
    for (const name of TABLES) await table(name).clear();
  });
  for (const [name, list] of keys) for (const key of list) pushDelete(name, key);
}
