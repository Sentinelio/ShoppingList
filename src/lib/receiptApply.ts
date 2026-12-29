// Persists a parsed receipt: creates the receipt row, updates or creates
// items for each included line, logs item_prices (so price history is
// populated with the ticket's store + price), and writes receipt_items
// linking everything for traceability.
//
// The apply is tolerant to per-line failures: each line is tried
// independently, failures are collected in the result, and the caller
// can decide whether to rollback (delete the receipt + newly-created
// items) or keep what succeeded.

import { shrinkPhoto } from "./photoUpload";
import { pb, IS_DEMO, type ParsedReceipt, type Receipt } from "./pocketbase";
import { addItem, updateItem, deleteItem } from "../hooks/useItems";
import { addItemPrice, deleteItemPrice } from "./itemData";

export interface ReviewedLine {
  include: boolean;
  raw_name: string;
  expanded_name: string | null;
  translations: Record<string, string>;
  category: string;
  brand: string | null;
  qty: number | null;
  unit: string | null;
  unit_price: number | null;
  total_price: number | null;
  discount: number;
  tax_category: string | null;
  confidence: string | null;
  // Which existing item (if any) this line applies to. null → create new.
  matched_item_id: string | null;
}

export interface LineOutcome {
  index: number;
  line: ReviewedLine;
  itemId: string | null;
  createdNew: boolean;
  /** The price row this line added (rollback deletes it). */
  priceId?: string;
  error: string | null;
}

export interface ApplyReceiptParams {
  listId: string;
  parsed: ParsedReceipt;
  reviewed: ReviewedLine[];
  // Stored in the receipt's `photo` file field.
  photoFile: File | null;
  userId: string;
  userName: string;
  onProgress?: (done: number, total: number) => void;
  concurrency?: number;
}

export interface ApplyReceiptResult {
  receipt: Receipt | null;
  outcomes: LineOutcome[];
  errors: LineOutcome[];
}

function formatSbError(err: unknown): string {
  if (!err) return "unknown";
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  if (typeof err === "object") {
    const e = err as Record<string, unknown>;
    const parts = [e.message, e.details, e.hint, e.code].filter(Boolean);
    if (parts.length > 0) return parts.join(" · ");
  }
  try { return JSON.stringify(err); } catch { return "unknown"; }
}

// Run an async mapper on an array with a concurrency limit.
async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const workers: Promise<void>[] = [];
  for (let w = 0; w < Math.max(1, limit); w++) {
    workers.push((async () => {
      while (true) {
        const i = cursor++;
        if (i >= items.length) return;
        results[i] = await fn(items[i], i);
      }
    })());
  }
  await Promise.all(workers);
  return results;
}

export async function applyReceipt(params: ApplyReceiptParams): Promise<ApplyReceiptResult> {
  if (IS_DEMO) {
    return { receipt: null, outcomes: [], errors: [] };
  }

  const {
    listId, parsed, reviewed, photoFile, userId, userName,
    onProgress, concurrency = 4,
  } = params;

  // Printed in the shop's local time, with no zone: sent as it is, the server
  // would take it for UTC and show it hours later.
  const printed = parsed.date ? new Date(parsed.date) : null;
  const boughtAt = printed && !Number.isNaN(printed.getTime()) ? printed.toISOString() : null;

  // 1. Create the receipt row.
  const form = new FormData();
  const fields: Record<string, string | number | null> = {
    list_id: listId,
    store: parsed.store,
    store_address: parsed.store_address,
    nip: parsed.nip,
    receipt_date: boughtAt,
    currency: parsed.currency,
    total: parsed.total,
    added_by: userId,
    added_by_name: userName,
  };
  for (const [k, v] of Object.entries(fields)) {
    if (v != null) form.append(k, String(v));
  }
  form.append("raw_json", JSON.stringify(parsed));
  if (photoFile) {
    // Kept only to look at later; the original was already read. The server
    // leaves the picture out if it can't accept it, never the receipt.
    try {
      form.append("photo", await shrinkPhoto(photoFile, 2000, 400 * 1024));
    } catch { /* unreadable here: the receipt goes without its picture */ }
  }

  let receipt: Receipt;
  try {
    receipt = await pb.collection("receipts").create<Receipt>(form);
  } catch (receiptErr) {
    throw new Error(`Receipt row insert failed: ${formatSbError(receiptErr)}`);
  }

  const store = parsed.store ?? "";
  const currency = parsed.currency ?? "EUR";
  const checkedAt = boughtAt ?? new Date().toISOString();

  const includedIndices = reviewed
    .map((r, i) => (r.include ? i : -1))
    .filter((i) => i >= 0);

  let done = 0;
  if (onProgress) onProgress(0, includedIndices.length);

  const outcomes = await mapLimit(includedIndices, concurrency, async (idx) => {
    const line = reviewed[idx];
    const outcome: LineOutcome = {
      index: idx,
      line,
      itemId: line.matched_item_id,
      createdNew: false,
      error: null,
    };

    try {
      let itemId = line.matched_item_id;

      if (!itemId) {
        const translations = { ...line.translations };
        const fallback = line.expanded_name || line.raw_name;
        if (!translations.en) translations.en = fallback;
        const original = translations.en;
        const created = await addItem({
          listId,
          original,
          translations,
          category: line.category || "other",
          qty: line.qty != null ? String(line.qty) : "",
          unit: line.unit ?? "",
          note: "",
          brand: line.brand ?? undefined,
          addedBy: userId,
          addedByName: userName,
        });
        itemId = created.id;
        outcome.createdNew = true;
      } else if (line.brand) {
        try { await updateItem(itemId, { brand: line.brand }); } catch { /* non-fatal */ }
      }

      outcome.itemId = itemId;

      // With the receipt's date from the start: the purchase log takes it.
      await updateItem(itemId, { checked: true, checked_at: checkedAt });

      if (line.unit_price != null || line.total_price != null) {
        // What was paid for all of it, and how much that is.
        const price = line.total_price ?? Math.round((line.unit_price ?? 0) * (line.qty ?? 1) * 100) / 100;
        try {
          const row = await addItemPrice({ itemId, store, price, currency, qty: line.qty, unit: line.unit, unitPrice: line.unit_price, boughtAt: checkedAt, addedBy: userId, addedByName: userName });
          outcome.priceId = row?.id;
        } catch (err) {
          console.warn("[applyReceipt] price insert failed", err);
        }
      }

      try {
        await pb.collection("receipt_items").create({
          receipt_id: receipt.id,
          matched_item_id: itemId,
          raw_name: line.raw_name,
          expanded_name: line.expanded_name,
          brand: line.brand,
          qty: line.qty,
          unit: line.unit,
          unit_price: line.unit_price,
          total_price: line.total_price,
          discount: line.discount,
          tax_category: line.tax_category,
          confidence: line.confidence,
        });
      } catch (err) {
        console.warn("[applyReceipt] receipt_items insert failed", err);
      }
    } catch (err) {
      outcome.error = formatSbError(err);
      console.error("[applyReceipt] line failed", idx, line.raw_name, err);
    } finally {
      done++;
      if (onProgress) onProgress(done, includedIndices.length);
    }
    return outcome;
  });

  const errors = outcomes.filter((o) => o.error);
  return { receipt, outcomes, errors };
}

// Best-effort rollback when the user aborts a partial import. Deletes the
// prices added, the newly-created items (unticked first, so the server also
// undoes their purchase: neither goes with the item) and the receipt row
// (which cascades receipt_items). Does NOT touch matched items — their brand / toggle
// / checked_at already existed and may have changed organically.
export async function rollbackReceipt(
  result: ApplyReceiptResult,
): Promise<void> {
  if (IS_DEMO || !result.receipt) return;

  const newItemIds = result.outcomes
    .filter((o) => o.createdNew && o.itemId)
    .map((o) => o.itemId as string);

  for (const o of result.outcomes) {
    if (!o.priceId) continue;
    try { await deleteItemPrice(o.priceId); } catch (err) { console.warn("[rollback] deleteItemPrice", err); }
  }
  for (const id of newItemIds) {
    try { await updateItem(id, { checked: false, checked_at: null }); } catch (err) { console.warn("[rollback] untick", err); }
    try { await deleteItem(id); } catch (err) { console.warn("[rollback] deleteItem", err); }
  }

  try {
    await pb.collection("receipts").delete(result.receipt.id);
  } catch (err) {
    console.warn("[rollback] delete receipt", err);
  }
}
