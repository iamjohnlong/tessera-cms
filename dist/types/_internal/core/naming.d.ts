/**
 * A field apiId from a display name: "Published on" → "publishedOn". A leading acronym is
 * lowercased whole ("SEO title" → "seoTitle", "iOS app" → "iosApp", "XMLParser" → "xmlParser");
 * a word already in camelCase keeps its humps ("blogPost" → "blogPost").
 */
export declare function toFieldApiId(displayName: string): string;
/** A model apiId from a display name: "blog post" → "BlogPost". */
export declare function toModelApiId(displayName: string): string;
/** A naive English plural for the default plural apiId: Post → Posts, Category → Categories. */
export declare function pluralize(apiId: string): string;
/** A display name from an apiId: "publishedOn" → "Published on", "BlogPost" → "Blog post". */
export declare function humanizeApiId(apiId: string): string;
