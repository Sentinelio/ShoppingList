import { pb, IS_DEMO, type Item } from "../lib/pocketbase";
import { keepNew } from "../lib/outbox";
import { demoAddItem, demoUpdateItem, demoDeleteItem } from "../lib/demoStore";

export interface AddItemParams {
  listId: string;
  original: string;
  translations: Record<string, string>;
  category: string;
  qty: string;
  unit: string;
  note: string;
  brand?: string;
  photo?: string | null;
  important?: boolean;
  addedBy: string;
  addedByName: string;
}

export async function addItem(params: AddItemParams): Promise<Item> {
  if (IS_DEMO) {
    return demoAddItem(params);
  }

  const row: Record<string, unknown> = {
    list_id: params.listId,
    original: params.original,
    translations: params.translations,
    category: params.category,
    qty: params.qty,
    unit: params.unit,
    note: params.note,
    added_by: params.addedBy,
    added_by_name: params.addedByName,
  };
  if (params.photo) row.photo = params.photo;
  if (params.important) row.important = params.important;
  if (params.brand) row.brand = params.brand;

  return pb.collection("items").create<Item>(row);
}

/** The same, waiting on this device when there is no connection. Its
 *  "added" line in the product's history goes with it. */
export async function addItemKept(params: AddItemParams): Promise<Item> {
  if (IS_DEMO) return demoAddItem(params);
  return keepNew({
    list_id: params.listId, original: params.original, translations: params.translations, category: params.category,
    qty: params.qty, unit: params.unit, note: params.note, brand: params.brand ?? "", photo: params.photo ?? null,
    important: !!params.important, unavailable: false, unavailable_at: null, added_by: params.addedBy, added_by_name: params.addedByName,
  });
}

export async function updateItem(
  itemId: string,
  updates: Partial<Pick<Item, "original" | "translations" | "category" | "qty" | "unit" | "note" | "photo" | "important" | "checked" | "brand" | "checked_at" | "unavailable" | "unavailable_at" | "substitute" | "substitute_tr" | "claimed_by" | "claimed_at">>,
): Promise<Item> {
  if (IS_DEMO) {
    const result = demoUpdateItem(itemId, updates);
    if (!result) throw new Error("Item not found");
    return result;
  }

  return pb.collection("items").update<Item>(itemId, updates);
}

export async function deleteItem(itemId: string): Promise<void> {
  if (IS_DEMO) {
    demoDeleteItem(itemId);
    return;
  }
  await pb.collection("items").delete(itemId);
}

