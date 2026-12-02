import { describe, expect, it } from "vitest";

import type { Product } from "../api/types";
import { byNameAndSize, catalogView, matchesSearch, sizeParts } from "./catalogView";

const p = (id: number, name: string, category: string | null): Product =>
  ({ id, name, category, price: "1.00" }) as Product;

const catalog = [
  p(1, "rugelach", "Pastry"),
  p(2, "Chocolate Babka", "Bread"),
  p(3, "Challah", "Bread"),
  p(4, "Crème brûlée", null),
  p(5, "Birthday Cake", "Cakes"),
  p(6, "Apple Strudel", "Pastry"),
];

const names = (groups: ReturnType<typeof catalogView>) =>
  groups.map((g) => [g.category, g.products.map((x) => x.name)]);

describe("catalogView", () => {
  it("sorts A–Z ignoring case, as one list", () => {
    expect(names(catalogView(catalog, "", "name"))).toEqual([
      [null, ["Apple Strudel", "Birthday Cake", "Challah", "Chocolate Babka", "Crème brûlée", "rugelach"]],
    ]);
  });

  it("groups by category A–Z, uncategorised last, names A–Z inside", () => {
    expect(names(catalogView(catalog, "", "category"))).toEqual([
      ["Bread", ["Challah", "Chocolate Babka"]],
      ["Cakes", ["Birthday Cake"]],
      ["Pastry", ["Apple Strudel", "rugelach"]],
      [null, ["Crème brûlée"]],
    ]);
  });

  it("searches name and category, every word, any order, ignoring accents", () => {
    expect(matchesSearch(catalog[1], "babka choc")).toBe(true);
    expect(matchesSearch(catalog[3], "creme brulee")).toBe(true);
    expect(matchesSearch(catalog[0], "pastry")).toBe(true);
    expect(matchesSearch(catalog[0], "cake")).toBe(false);
    expect(names(catalogView(catalog, "  BREAD ", "category"))).toEqual([
      ["Bread", ["Challah", "Chocolate Babka"]],
    ]);
  });

  it("returns nothing when nothing matches, so the page can say so", () => {
    expect(catalogView(catalog, "pizza", "name")).toEqual([]);
    expect(catalogView(catalog, "pizza", "category")).toEqual([]);
  });
});

describe("sizes of one product", () => {
  it("takes the size out of the name however it's written", () => {
    expect(sizeParts('9" Classic Cheesecake')).toEqual(["classic cheesecake", 9]);
    expect(sizeParts("Round Carrot Cake (8 inch)")).toEqual(["round carrot cake", 8]);
    expect(sizeParts("10” Pareve Cheesecake")).toEqual(["pareve cheesecake", 10]);
    expect(sizeParts("Babka - Large")).toEqual(["babka", 3]);
    expect(sizeParts("6 Pack Cookies")).toEqual(["cookies", 6]);
    expect(sizeParts("Challah")).toEqual(["challah", 0]);
    expect(sizeParts("Mousse Glasses (4 Flavors)")[1]).toBe(0);
  });

  it("keeps sizes together, smallest first — the same order as the server", () => {
    const names = ['10" Classic Cheesecake', '8" Round Carrot Cake', "Babka - Large", '9" Classic Cheesecake',
      "Babka - Small", "Round Carrot Cake (10 inch)", "Challah"];
    expect([...names].map((name) => ({ name })).sort(byNameAndSize).map((p) => p.name)).toEqual([
      "Babka - Small", "Babka - Large", "Challah", '9" Classic Cheesecake', '10" Classic Cheesecake',
      '8" Round Carrot Cake', "Round Carrot Cake (10 inch)",
    ]);
  });
});
