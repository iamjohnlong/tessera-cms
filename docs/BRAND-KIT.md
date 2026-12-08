# Brand kit

The brand kit (WF-06) says how content should sound and read. AI features follow it when they write, and the entry editor checks people's writing against it as they type.

Each environment has its own brand kit, like its schema and glossary. Edit it in **Settings → Brand kit**; this needs `settings:write`. Everyone who can read content can see it, because the editor lints with it.

## What it holds

- **Voice and tone**, the **audience**, and lists of **do's** and **don'ts**.
- **Banned terms**: words never to use, each with an optional replacement and a reason. Banned terms are errors.
- **Preferred terms**: "use _sign in_, not _login_".
- **Style checks**:
  - the longest sentence, in words (0 for no limit);
  - headings in sentence case;
  - no exclamation marks;
  - the Oxford comma: always, never, or don't check;
  - US or UK spelling.
- **Names**: product names and proper nouns that keep their capitals in sentence-case headings.
- **Style rules**: anything else, in your own words.
- **Locale overrides**: extra voice, terms and rules for one locale, and checks that differ there (German capitalizes nouns, so turn sentence-case headings off for `de`). An override for a language (`de`) also covers its regions (`de-AT`); a region's own override wins.
- **Block publishing on banned terms**: off by default.

The **Preview** beside the form checks pasted text against the kit as you edit it, before you save. Turn on **Markdown** to check `#` headings and skip code.

## Checks in the editor

The checks are deterministic: the same text always gets the same issues, and no AI is involved.

- Terms match whole words in any capitalization, unless the term has **Match case** on. A multi-word term matches across any spacing. Replacements keep the capitalization of the text they replace ("Utilize" becomes "Use").
- Code is never checked: Markdown code, rich text code marks and code blocks.
- Text fields list their issues below the field. Rich text underlines them in place: wavy red for banned terms, wavy amber for other terms, spelling and punctuation, dotted amber under long sentences and headings. Hover an underline for the message.
- The **Brand** card in the entry's sidebar lists every issue, including those in components' fields. Click an issue to select its text, or **Fix** to apply the replacement. Fixes change the form like typing does, and autosave saves them.
- **Check with AI** (in the Brand card) reviews the entry against the voice, do's and don'ts, and free-text style rules, which the deterministic checks can't cover. It changes nothing: each suggestion shows the passage and its rewrite, to **Apply** or **Dismiss**. It needs `content:update` and an AI key (see [AI.md](./AI.md)).

The checks follow the locale being edited, with its override applied.

## Publishing

Brand issues never block publishing by default. With **Block publishing on banned terms** on, the server refuses to publish an entry whose published locales use a banned term. The editor then shows the error on the field, like any other publish validation. This applies to every way of publishing: the Studio, the content APIs, bulk actions, releases and schedules. Preferred terms and style checks stay warnings.

## AI follows it

AI Assist, AI translation, alt text suggestions and the Copilot (when it writes into entries' fields) put the brand kit in their instructions, resolved for the locale they write in. AI Assist also checks its suggestion against the kit and lists what it doesn't follow before you use it.

AI translation still uses the glossary in **Settings → Locales** for approved term translations; the voice it writes in is the brand kit's. See [LOCALIZATION.md](./LOCALIZATION.md).
