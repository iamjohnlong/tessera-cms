# Studio interface languages

The Studio's own interface (menus, buttons, messages, dates) ships in English, German, Spanish and Arabic. This is separate from content localization ([LOCALIZATION.md](./LOCALIZATION.md)): a project's locales decide what languages its _content_ has; the interface language is each person's own choice.

## For people using the Studio

- **Account → Language** lists the shipped languages plus "Browser language". The choice is stored with your account, so it follows you to other browsers, and in this browser so it applies before the page paints.
- Without a choice the Studio uses the first of the browser's languages it ships, and English otherwise.
- Arabic runs right to left: the sidebar, drawers, menus and directional icons mirror.
- Dates, times, numbers, lists and relative times follow the language (and the browser's region for it, e.g. `de-AT`). Arabic keeps Western digits, as entry data and the API show them.
- Names you gave things are never translated: projects, models, fields, stages, locales, custom roles, tags and content.

What is still English in every language: text the server writes (health-check labels, audit-log and notification summaries, schema-lint and publish-problem sentences, starter template names). Error toasts show a translated message for the error's code; the server's more specific English sentence is used only when a code has no message.

## For developers

Everything lives in `apps/studio/src/i18n/`.

| File                         | What it is                                                           |
| ---------------------------- | -------------------------------------------------------------------- |
| `locales/en.ts`              | The source messages. Its keys are the `MessageKey` type.             |
| `locales/<code>.ts`          | One file per language, typed `Messages`, loaded on demand.           |
| `locales/GLOSSARY.<code>.md` | The terms and tone a language uses.                                  |
| `languages.ts`               | The shipped languages: name, direction, `Intl` locale.               |
| `index.ts`                   | `t`, `tDynamic`, `setLanguage`, and the date/number/list formatters. |
| `format.ts`                  | The message syntax (parser and formatter).                           |
| `Trans.tsx`                  | `<Trans>` for messages that contain markup.                          |
| `lint.ts`                    | The scanner behind the hardcoded-text test.                          |

### Adding or changing text

1. Add the message to `locales/en.ts`. Keys are `<area>.<camelCaseSummary>`; the area is the file's name (`entryEditor.saveDraft`), `common.*` for text shared by several screens, `ui.*` for text the component kit renders.
2. Use it: `t("entryEditor.saveDraft")`, or `t("contentList.count", { count })`.
3. Add the same key to every other locale file. `pnpm --filter @tessera-cms/studio test` fails until each language has it, with the same placeholders and tags.

Rules that keep this working:

- `t()` reads the current language when it is called. Never call it at module scope: a module-level label must be a function or a getter (`get label() { return t("…") }`). Switching language remounts the app, so components need no extra reactivity.
- Write whole sentences. Never build a sentence by joining translated pieces; word order differs per language. Use placeholders, plurals and tags instead.
- For user-visible attributes too: `label`, `title`, `description`, `placeholder`, `aria-label`, `alt`.
- Dates and numbers go through `formatDate`, `formatDateTime`, `formatTime`, `formatRelative`, `formatNumber`, `formatList` or `dateFormatter(options)`, never `toLocaleString()` with no locale.
- Error toasts go through `lib/errors.ts`, which maps `ConvexError` codes to `error.*` and validation issue codes to `issue.*`.
- Text that depends on an id known only at runtime (permissions, agent presets, activity actions) uses `tDynamic(prefix, id, fallback, values)`, which falls back when a key does not exist.
- Layout uses logical properties so Arabic mirrors: `ms-`/`me-`, `ps-`/`pe-`, `start-`/`end-`, `text-start`/`text-end`, `border-s`/`border-e`, `rounded-s`/`rounded-e`, and `side="start" | "end"` on drawers and sidebars. Icons that point (arrows, chevrons) come from `@tessera-cms/ui` and flip by themselves.

### Message syntax

An ICU subset:

| Syntax                                             | Meaning                                                                                                                               |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `{name}`                                           | A value.                                                                                                                              |
| `{count, number}`                                  | A number in the language's format.                                                                                                    |
| `{count, plural, one {# entry} other {# entries}}` | Plural forms by the language's rules (`zero`, `one`, `two`, `few`, `many`, `other`, and `=0` style exact matches). `#` is the number. |
| `{kind, select, publish {…} other {…}}`            | Pick by a string value.                                                                                                               |
| `<link>text</link>`                                | Markup, filled in with `<Trans message="…" tags={{ link: (children) => <a …>{children}</a> }} />`.                                    |
| `'{'`, `''`                                        | A literal brace, a literal apostrophe.                                                                                                |

A translation may reorder placeholders and tags and use different plural categories, but must use the same set of names as English.

### Text that must stay as it is

The hardcoded-text test (`src/i18n/hardcoded.test.ts`) fails when a component renders a literal sentence or label. Code, URLs, API names and brand names are recognized and allowed. For the rare literal it misjudges, put `i18n-ignore` in a comment on that line or the line above, with the reason:

```tsx
{
  /* i18n-ignore: an HTTP header name */
}
<code>Authorization: Bearer …</code>;
```

### Adding a language

1. Add it to `LANGUAGES` in `languages.ts` (its own name, `dir`, default `Intl` locale) and to `BUNDLES` in `index.ts`.
2. Copy `locales/en.ts` to `locales/<code>.ts`, change the export to `const <code>: Messages = {…}; export default <code>;` and translate every value.
3. Write `locales/GLOSSARY.<code>.md` first: the tone (formal or informal), how buttons and confirmations are phrased, and one translation per product term (entry, draft, publish, stage, locale, model, field, asset, release, workflow, environment). Keep API names, HTTP headers, code and CLI commands untranslated.
4. Add the file to `LOCALES` in `locales.test.ts` and run the tests.

`@tessera-cms/ui` has no messages of its own: the Studio hands it its strings and locale with `configureUi` when the language loads, so another app using the kit can do the same.

### Tests

`pnpm --filter @tessera-cms/studio test` runs:

- `locales.test.ts`: the formatter; every language has exactly English's keys; each message parses and uses English's placeholders and tags; every key is used somewhere in the source.
- `hardcoded.test.ts`: no user-visible literal text in `apps/studio/src` outside the locale files.
