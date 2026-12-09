# AI

Tessera's AI features run on your own Anthropic key. From the repository root, run `pnpm ai:key` and paste the key when asked (it isn't shown or saved in your shell history). Or set it on the Convex deployment yourself:

```sh
npx convex env set ANTHROPIC_API_KEY sk-ant-…
# Optional: other models than the defaults (claude-sonnet-5-5 and claude-haiku-5-5)
npx convex env set TESSERA_AI_MODEL claude-opus-5-5
npx convex env set TESSERA_AI_FAST_MODEL claude-sonnet-5-5
```

Without a key, the Studio says AI isn't set up wherever you try it.

Every AI call is metered per project. Budgets, per-person allowances and rate limits are set under **Settings → AI**; see [USAGE.md](./USAGE.md).

## Copilot

**✦ Copilot** in a project's header opens a chat beside the page you're on. Each member has one conversation per environment; **New chat** starts over.

- **Schema.** Ask for models, fields or enumerations, or paste a JSON or CSV sample to model. The Copilot reads the schema and proposes a changeset. It never applies one: proposals wait under **Schema → Proposed changes** for someone who can change the schema, and the Copilot can only propose what the person asking could change.
- **From a URL or another CMS.** Give it a URL and it models what's there: a JSON feed or API response as a sample, a web page from its structured data (or from its headings and text when it has none). Paste an export from Contentful, Sanity, WordPress, Strapi, Payload or Hygraph (or give its URL) and it proposes the models it maps to. It only proposes the schema; content is imported with `tessera import` (see [IMPORT-EXPORT.md](./IMPORT-EXPORT.md)).
- **The page.** The Copilot can read and work the open page through ui-sdk's agent bridge (`snapshot`, `act`, `query`), for example to fill an entry's fields. Changes go through the same fields and checks as yours. Before it presses a button, or touches something marked for people (deleting an entry or a model), the Studio asks you. It never sees its own panel.

## AI Assist

**✦ AI** next to a text field offers: write it (when empty), improve, shorten, expand, fix spelling and grammar, SEO title and SEO description. The model sees the entry's other text fields and the field's description, keeps to its maximum length, and writes in the locale's language. You read the suggestion and choose **Use it**; nothing is saved until you save the entry.

In the asset library, **✦ Suggest alt text** looks at a JPEG, PNG, GIF or WebP image (up to 5 MB) and fills the alt text for the current locale, for you to edit and save.

## Brand kit

Every AI feature that writes content follows the environment's brand kit (**Settings → Brand kit**): AI Assist, alt text, AI translation, and the Copilot when it writes into entries' fields. The kit goes into the model's instructions with the overrides for the locale being written: voice and tone, audience, do's and don'ts, banned and preferred terms, style rules and checks. AI Assist also checks each suggestion against the kit's terms and checks, and lists what it doesn't follow before you use it. In the entry editor, **Check with AI** in the Brand card reviews the entry against the kit's voice and free-text rules. See [BRAND-KIT.md](./BRAND-KIT.md).
