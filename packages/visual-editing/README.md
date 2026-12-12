# @tessera-cms/visual-editing

Click-to-edit for [Tessera](https://github.com/iamjohnlong/tessera-cms) previews: content source maps hidden in text (stega, in Vercel's format), the hover overlay that opens the matching field in the Studio, and the bridge between the preview and the Studio.

## Install

```sh
npm install @tessera-cms/visual-editing
```

## Usage

In preview mode only, read content with stega (`@tessera-cms/client` with `stega: true`), then:

```ts
import { enableVisualEditing } from "@tessera-cms/visual-editing";
import { clean } from "@tessera-cms/visual-editing/stega";

const overlay = enableVisualEditing(); // overlay.disable() when leaving preview mode
clean(post.title); // the text without its source map, for comparisons and attributes
```

Without a bundler, the script tag starts by itself (`window.TesseraVisualEditing` holds the API):

```html
<script src="https://unpkg.com/@tessera-cms/visual-editing/dist/tessera-visual-editing.js"
        data-studio-origin="https://studio.example.com"></script>
```

## Documentation

https://github.com/iamjohnlong/tessera-cms/tree/main/docs

## License

MIT
