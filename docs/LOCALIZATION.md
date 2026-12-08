# Localization

Each environment has its own locales, set in **Settings → Locales**: a default locale and any number of others, each with an ordered list of fallbacks. A field marked **localized** in the schema holds a value per locale; the other fields are shared by every locale. When a locale has no value of its own for a localized field, readers (and the editor) get the value of the first fallback locale that has one.

## Editing a locale

The locale menu above an entry's fields switches the locale you edit. A localized field shows its locale beside its name; **Fallback** next to it means this locale has no value of its own yet and you're seeing a fallback locale's. Typing a value makes it this locale's own.

In a locale other than the default:

- **Copy from English** (beside a localized field, shown on hover) replaces the field's value with the default locale's. Rich text keeps its formatting.
- **⋯ → Fill empty fields from English** copies the default locale's values into every localized field this locale has no value of its own for. Fields you've typed into since the last save are left alone.

Copied values are saved as this locale's own by autosave.

In the default locale, values go the other way:

- **Copy to all locales** (beside a localized field, shown on hover) writes the field's value into the other locales' drafts.
- **⋯ → Copy all fields to every locale…** does the same for every localized field.

Both ask first. The dialog lists the target locales and what happens in each. You choose **Only fill empty values** (the default for the whole entry) or **Overwrite** (the default for one field); locales that would lose a value of their own are flagged. Fields without a default-locale value are skipped. Unsaved changes are saved first. The `localization.copyToLocales` mutation does the copying and needs `content:update`.

## Side by side

**Compare locale** (the columns button in the entry bar) shows another locale's values to the right of the fields, field by field, for reference. Choose the locale in the **Compare with** menu next to the locale menu. Shared fields say so instead of repeating their value; a value that comes from a fallback locale is marked **Fallback**. While comparing, the entry's side column is hidden so the two columns fit on a laptop screen. The choice stays in the URL (`?compare=de`), so it survives switching the edited locale and reloading.

## Publishing locales

**Publish** publishes every locale that has content. The arrow next to it offers **Publish all locales** and **Publish selected locales…**, which lists each locale with its status and publishes only the ones you check (locales with unpublished changes start checked). The entry's **⋯** menu has **Unpublish all locales** and **Unpublish selected locales…**.

Fields shared by every locale are published with any locale, and they stay published while any locale is. Unpublishing every published locale takes the entry out of PUBLISHED entirely.

The **Details** card lists each locale's status:

| Status         | Meaning                                                                                               |
| -------------- | ----------------------------------------------------------------------------------------------------- |
| Published      | Live, and the draft hasn't changed since it was published.                                            |
| Changed        | Live, but the draft differs: this locale's values, or the shared fields, which every publish carries. |
| Draft          | Has content that was never published.                                                                 |
| Not translated | The draft has no content in this locale.                                                              |

The Content API's `publish` and `unpublish` mutations take the same `locales` argument.

## AI translation

With an Anthropic key set up (see [AI](AI.md)), Tessera translates localized text fields (string, text, Markdown and rich text) from the default locale:

- **✦ AI → Translate from English** on a field, or **⋯ → Translate entry** for all of them.
- A review dialog shows each field's source next to the suggestion. **Accept** or **Reject** each one, then **Apply**; accepted translations go into the form and autosave saves them. Nothing changes until you apply.
- The source is the default locale's saved draft.
- Rich text is translated text node by text node, so headings, lists, links, marks, tables and embedded entries keep their structure. Code blocks and inline code aren't translated.
- Each field's description is passed to the model as its purpose, and its maximum length as a limit.
- Translating needs the `content:update` permission.

### Glossary and brand voice

**Settings → Locales → Glossary** holds, per environment:

- **Terms**: terms written in the default locale, each with the translation to use in each other locale. An empty translation leaves the choice to the model.
- **Keep as written**: product names and other terms that stay untranslated, one per line.

Each request sends the terms and kept terms that appear in the text being translated. Editing the glossary needs `settings:write`; everyone who can read content can see it.

The voice translations are written in comes from the [brand kit](./BRAND-KIT.md) (**Settings → Brand kit**), with the target locale's override applied: its voice, banned and preferred terms, and style rules. The brand voice used to live in the glossary; it moved to the brand kit, so there is one voice for every AI feature.

## Right-to-left locales

When the locale being edited is written right to left (Arabic `ar`, Hebrew `he`, Persian `fa`, Urdu `ur`, Pashto, Sindhi, Yiddish, Dhivehi, Central Kurdish and Uyghur, including regional variants like `ar-EG`), localized text fields and the rich text editor are right to left. Shared fields such as slugs and URLs, the labels and the toolbars stay left to right. Settings → Locales marks these locales **Right to left**.
