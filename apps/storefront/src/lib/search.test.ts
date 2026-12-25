import { describe, expect, it } from "vitest";
import { buildSearchIndexEntry, rankSearchMatches, searchPriority } from "@/lib/search";
import { expandQueryWithSynonyms } from "@/lib/data/search-management";

const catalog = [
  { title: "Καμινέτο Υγραερίου Ασφαλείας", sku: "00089", categories: ["Καμινέτα", "Υγραέριο"] },
  { title: "Λάστιχο Υγραερίου Ιταλίας", sku: "00046", categories: ["Λάστιχο Υγραερίου", "Υγραέριο"] },
  { title: "Λάστιχο Ποτίσματος Σπιράλ Σετ 10m", sku: "00101", categories: ["Λάστιχα Ποτίσματος", "Κήπος"] },
  { title: "Γλαστροθήκη Καθιστή Στρογγυλή", sku: "00110", categories: ["Γλαστροθήκες", "Κήπος"] },
  { title: "Καλάθι Απλύτων Λευκό Πλαστικό", sku: "00091", categories: ["Καλάθια Απλύτων", "Μπάνιο"] },
  { title: "Σετ Κάδος Πεντάλ 6lt & Πιγκάλ Μαύρο", sku: "00095", categories: ["Κάδοι", "Μπάνιο"] },
];
const entries = catalog.map((p) => {
  const entry = buildSearchIndexEntry({ title: p.title, skus: [p.sku], categoryNames: p.categories });
  return { entry, item: p.sku, tieBreak: entry.normalizedTitle };
});
const synonyms = [["γκαζάκι", "καμινέτο"], ["βάση γλάστρας", "γλαστροθήκη"]];
const search = (q: string) => rankSearchMatches(expandQueryWithSynonyms(q, synonyms), entries);

describe("search", () => {
  it("finds the words in any order and inflection", () => {
    expect(search("λάστιχο για υγραέριο")).toEqual(["00046"]);
    expect(search("υγραερίου καμινέτα")).toEqual(["00089"]);
    expect(search("λευκό καλάθι")).toEqual(["00091"]);
    expect(search("μαύρος κάδος")).toEqual(["00095"]);
  });

  it("uses the categories above the product", () => {
    expect(search("κήπος").sort()).toEqual(["00101", "00110"]);
    expect(search("κάδος μπάνιου")).toEqual(["00095"]);
  });

  it("does not turn a word into another one", () => {
    expect(rankSearchMatches("γκαζάκι", entries)).toEqual([]);
    expect(search("κατσαρόλα")).toEqual([]);
  });

  it("still forgives a typo, but only when nothing really matches", () => {
    expect(search("καμηνέτο")).toEqual(["00089"]);
    expect(search("λαστηχο ποτισματος")).toEqual(["00101"]);
    expect(search("00089")).toEqual(["00089"]);
    expect(search("00088")).toEqual([]);
  });

  it("understands Greeklish", () => {
    expect(search("kamineto")).toEqual(["00089"]);
    expect(search("lastixo ygraeriou")).toEqual(["00046"]);
    expect(search("mpanio").sort()).toEqual(["00091", "00095"]);
    expect(search("banio").sort()).toEqual(["00091", "00095"]);
  });

  it("applies synonyms inside a longer query and in the plural", () => {
    expect(search("γκαζάκια ασφαλείας")).toEqual(["00089"]);
    expect(search("βάση γλάστρας στρογγυλή")).toEqual(["00110"]);
  });

  it("still suggests while a word is half typed", () => {
    expect(search("γλαστ")).toEqual(["00110"]);
    expect(search("λάστιχο υγρ")).toEqual(["00046"]);
  });

  it("lists the product itself before its spare parts", () => {
    const make = (title: string, categoryNames: string[], priority: number) => {
      const entry = buildSearchIndexEntry({ title, skus: [], categoryNames });
      return { entry, item: title, tieBreak: entry.normalizedTitle, priority };
    };
    const list = [
      make("Κεφαλή Μάτι Καμινέτου", ["Ανταλλακτικά Συσκευών", "Υγραέριο"], 0),
      make("Καμινέτο Μεταλλικό", ["Καμινέτα Υγραερίου", "Υγραέριο"], 5),
      make("Κεφαλή Πετρογκάζ", ["Ανταλλακτικά Συσκευών", "Υγραέριο"], 0),
      make("Οικιακό Πετρογκάζ", ["Κουζινάκια Πετρογκάζ Οικιακά", "Υγραέριο"], 5),
    ];
    expect(rankSearchMatches("καμινέτα", list)).toEqual(["Καμινέτο Μεταλλικό", "Κεφαλή Μάτι Καμινέτου"]);
    expect(rankSearchMatches("πετρογκάζ", list)).toEqual(["Οικιακό Πετρογκάζ", "Κεφαλή Πετρογκάζ"]);
  });

  it("puts what is on the shelf and the best sellers first among equal matches", () => {
    const item = (title: string, stock: number, isAvailable: boolean, rank?: number) => {
      const entry = buildSearchIndexEntry({ title, skus: [], categoryNames: [] });
      const priority = searchPriority({ isAvailable, variants: [{ inventoryQuantity: stock }] }, rank);
      return { entry, item: title, tieBreak: entry.normalizedTitle, priority };
    };
    const list = [
      item("Καμινέτο Α", 0, false, 0),
      item("Καμινέτο Β", 0, true, 1),
      item("Καμινέτο Γ", 3, true),
      item("Καμινέτο Δ", 3, true, 2),
      item("Κεφαλή Καμινέτου", 9, true, 3),
    ];
    expect(rankSearchMatches("καμινέτο", list)).toEqual([
      "Καμινέτο Δ",
      "Καμινέτο Γ",
      "Καμινέτο Β",
      "Καμινέτο Α",
      "Κεφαλή Καμινέτου",
    ]);
  });
});
