import { describe, expect, it } from "vitest";
import { excerptOf, parseBody, postDate, readingMinutes } from "./blog";

describe("post body", () => {
  it("splits paragraphs, headings and cafe cards", () => {
    const body = "We spent two days\nworking from cafes.\n\n## 1. Sonny's\nUpstairs is quiet.\n[cafe: sonnys]\n\n[cafe: Kapehan-sa-Corrales]\nLast line.";
    expect(parseBody(body)).toEqual([
      { type: "p", text: "We spent two days working from cafes." },
      { type: "h2", text: "1. Sonny's" },
      { type: "p", text: "Upstairs is quiet." },
      { type: "cafe", slug: "sonnys" },
      { type: "cafe", slug: "kapehan-sa-corrales" },
      { type: "p", text: "Last line." },
    ]);
  });
  it("keeps a cafe tag inside a sentence as text", () => {
    expect(parseBody("Try [cafe: litos] today")).toEqual([{ type: "p", text: "Try [cafe: litos] today" }]);
  });
});

describe("post details", () => {
  it("uses the excerpt, or the first words of the text", () => {
    expect(excerptOf({ excerpt: " Short. ", body: "x" })).toBe("Short.");
    expect(excerptOf({ excerpt: null, body: "## Heading\nFirst words here.\n[cafe: a]" })).toBe("First words here.");
    expect(excerptOf({ excerpt: "", body: "word ".repeat(60) }, 20)).toBe("word word word…");
  });
  it("reading time and dates", () => {
    expect(readingMinutes("a")).toBe(1);
    expect(readingMinutes("word ".repeat(1000))).toBe(5);
    expect(postDate("2026-12-06T09:00:00+08:00")).toBe("6 Dec 2026");
  });
});
