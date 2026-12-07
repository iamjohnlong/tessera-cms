/** Words of a display name, accents stripped: "Blog Post's title" → ["Blog", "Post", "s", "title"]. */
function words(displayName: string): string[] {
  return displayName
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
}

const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/**
 * A field apiId from a display name: "Published on" → "publishedOn". A leading acronym is
 * lowercased whole ("SEO title" → "seoTitle", "iOS app" → "iosApp", "XMLParser" → "xmlParser");
 * a word already in camelCase keeps its humps ("blogPost" → "blogPost").
 */
export function toFieldApiId(displayName: string): string {
  const [first = "", ...rest] = words(displayName);
  const head = /^[a-z]?[A-Z][A-Z0-9]*$/.test(first)
    ? first.toLowerCase()
    : first.replace(/^[A-Z]+(?=[A-Z][a-z])|^[A-Z]/, (leading) => leading.toLowerCase());
  return head + rest.map(capitalize).join("");
}

/** A model apiId from a display name: "blog post" → "BlogPost". */
export function toModelApiId(displayName: string): string {
  return words(displayName).map(capitalize).join("");
}

/** A naive English plural for the default plural apiId: Post → Posts, Category → Categories. */
export function pluralize(apiId: string): string {
  if (/[^aeiou]y$/i.test(apiId)) return `${apiId.slice(0, -1)}ies`;
  if (/(s|x|z|ch|sh)$/i.test(apiId)) return `${apiId}es`;
  return `${apiId}s`;
}

/** A display name from an apiId: "publishedOn" → "Published on", "BlogPost" → "Blog post". */
export function humanizeApiId(apiId: string): string {
  const spaced = apiId
    .replace(/_+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .trim()
    .toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
