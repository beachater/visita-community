import { describe, expect, it } from "vitest";
import { cafeSlugsIn, searchSnippet, slugify } from "./blog";

describe("blog editor helpers", () => {
  it("makes slugs and search snippets", () => {
    expect(slugify("The best cafés in CDO!")).toBe("the-best-cafes-in-cdo");
    expect(searchSnippet("## Heading\nSome text [cafe: sonnys] here.")).toBe("Heading Some text here.");
    expect(searchSnippet("word ".repeat(60), 20).endsWith("…")).toBe(true);
  });
  it("finds the cafe cards a post drops in, in order, once each", () => {
    expect(cafeSlugsIn("Intro\n[cafe: sonnys]\n\nMore [cafe: inline] text\n [cafe: Litos] \r\n[cafe: sonnys]")).toEqual(["sonnys", "litos"]);
  });
});
