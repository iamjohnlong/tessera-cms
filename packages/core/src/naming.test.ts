import { describe, expect, it } from "vitest";
import { toFieldApiId, toModelApiId } from "./naming";

describe("toFieldApiId", () => {
  it.each([
    ["Published on", "publishedOn"],
    ["SEO", "seo"],
    ["SEO Title", "seoTitle"],
    ["URL Slug", "urlSlug"],
    ["iOS App", "iosApp"],
    ["XMLParser", "xmlParser"],
    ["blogPost", "blogPost"],
    ["iPhone model", "iPhoneModel"],
    ["Meta SEO", "metaSEO"],
    ["Café crème", "cafeCreme"],
  ])("%s → %s", (displayName, apiId) => {
    expect(toFieldApiId(displayName)).toBe(apiId);
  });
});

describe("toModelApiId", () => {
  it.each([
    ["blog post", "BlogPost"],
    ["SEO", "SEO"],
    ["SEO Settings", "SEOSettings"],
  ])("%s → %s keeps acronyms in PascalCase", (displayName, apiId) => {
    expect(toModelApiId(displayName)).toBe(apiId);
  });
});
