import type { FaqItem } from "@/lib/types";

/**
 * Reads the question/answer pairs out of a content page written as the
 * «Συχνές Ερωτήσεις» page is: each question is a `### ` heading and its
 * answer is the text up to the next heading (`##` section titles are only
 * grouping and are skipped). Used for the /faq page's FAQPage structured
 * data, so the markup always lists exactly the questions the owner wrote and
 * follows any edit made in Admin → Content → Σελίδες.
 *
 * `toPlainText` turns the answer's markdown (links, bold) into plain text;
 * it is passed in so this file stays free of component imports.
 */
export function faqFromBody(body: string | null, toPlainText: (md: string) => string): FaqItem[] {
  if (!body) return [];
  const items: FaqItem[] = [];
  let question: string | null = null;
  let answer: string[] = [];

  const flush = () => {
    const text = question ? toPlainText(answer.join("\n")).trim() : "";
    if (question && text) items.push({ question, answer: text });
    question = null;
    answer = [];
  };

  for (const line of body.replace(/\r\n?/g, "\n").split("\n")) {
    const heading = /^(#{2,3})\s+(.+?)\s*$/.exec(line.trim());
    if (heading) {
      flush();
      if (heading[1] === "###") question = heading[2];
      continue;
    }
    if (question) answer.push(line);
  }
  flush();
  return items;
}
