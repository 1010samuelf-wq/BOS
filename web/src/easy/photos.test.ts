import { describe, expect, it } from "vitest";

import type { InboxPhoto, Product } from "../api/types";
import { ALL, NO_PHOTO, isFull, matchList, nextPhoto, withoutPhoto } from "./photos";

const photo = (id: number) => ({ id, url: `/p/${id}.jpg`, position: 0 });
const product = (id: number, name: string, category: string | null, photos = 0): Product => ({
  id, name, price: "10.00", category, active: true, show_on_menu: true,
  photos: Array.from({ length: photos }, (_, i) => photo(id * 100 + i)),
  photo_url: photos ? `/p/${id * 100}.jpg` : null,
});
const inbox = (id: number): InboxPhoto => ({
  id, url: `/i/${id}.jpg`, filename: null, uploaded_by: 1, uploaded_by_name: "Owner", uploaded_at: "2026-11-29T10:00:00Z",
});

const catalog = [
  product(1, "Challah", "Bread", 1),
  product(2, "Babka", "Bread"),
  product(3, "Lemon Cake", "Cakes"),
  product(4, "Cake 10", "Cakes", 2),
  product(5, "Cake 9", "Cakes", 8),
];

describe("which products a photo can go on", () => {
  it("offers the ones with no photo first, by name", () => {
    expect(matchList(catalog, ALL, "").map((p) => p.name)).toEqual(["Babka", "Lemon Cake", "Cake 9", "Cake 10", "Challah"]);
  });

  it("can show only the ones still without a photo", () => {
    expect(matchList(catalog, NO_PHOTO, "").map((p) => p.name)).toEqual(["Babka", "Lemon Cake"]);
    expect(withoutPhoto(catalog)).toBe(2);
  });

  it("filters by category and by what's typed", () => {
    expect(matchList(catalog, "Bread", "").map((p) => p.name)).toEqual(["Babka", "Challah"]);
    expect(matchList(catalog, ALL, "lemon").map((p) => p.name)).toEqual(["Lemon Cake"]);
  });

  it("knows a full gallery", () => {
    expect(isFull(catalog[4])).toBe(true);
    expect(isFull(catalog[3])).toBe(false);
  });
});

describe("the next photo", () => {
  const photos = [inbox(1), inbox(2), inbox(3)];
  it("moves on to the one after, or back to the one before at the end", () => {
    expect(nextPhoto(photos, 1)?.id).toBe(2);
    expect(nextPhoto(photos, 2)?.id).toBe(3);
    expect(nextPhoto(photos, 3)?.id).toBe(2);
  });

  it("says when the inbox is empty", () => {
    expect(nextPhoto([inbox(7)], 7)).toBeNull();
  });
});
