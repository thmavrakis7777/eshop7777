import { describe, expect, it } from "vitest";
import { faqFromBody } from "./faq-from-body";
// Same link/bold stripping as RichBody's richBodyToPlainText (which can't be
// imported here: it pulls next/link into the test).
const richBodyToPlainText = (md: string) =>
  md.replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1").replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\s+/g, " ").trim();

describe("faqFromBody", () => {
  it("pairs each ### question with the text below it and skips ## sections", () => {
    const body =
      "## Παραγγελίες\r\n\r\n### Πώς κάνω παραγγελία;\r\n\r\nΠροσθέστε τα στο [καλάθι](/kalathi).\r\n\r\n" +
      "### Μπορώ τηλεφωνικά;\r\n\r\nΝαι, στο **2811 751814**.\r\n\r\n## Πληρωμή\r\n\r\n### Πώς πληρώνω;\r\n\r\nΜε αντικαταβολή.";
    expect(faqFromBody(body, richBodyToPlainText)).toEqual([
      { question: "Πώς κάνω παραγγελία;", answer: "Προσθέστε τα στο καλάθι." },
      { question: "Μπορώ τηλεφωνικά;", answer: "Ναι, στο 2811 751814." },
      { question: "Πώς πληρώνω;", answer: "Με αντικαταβολή." },
    ]);
  });

  it("drops a question with no answer and text outside any question", () => {
    const body = "Εισαγωγή.\n\n### Κενή;\n\n## Ενότητα\n\nΚείμενο ενότητας.";
    expect(faqFromBody(body, richBodyToPlainText)).toEqual([]);
  });

  it("returns nothing for an empty page", () => {
    expect(faqFromBody(null, richBodyToPlainText)).toEqual([]);
  });
});
