# @tessera-cms/visual-editing

Click-to-edit for [Tessera](https://github.com/iamjohnlong/tessera-cms) previews: content source maps hidden in text (stega, in Vercel's format), the hover overlay that opens the matching field in the Studio, and the bridge between the preview and the Studio.

## Install

Install from Tessera's GitHub repository at a version tag:

```sh
pnpm add git+ssh://git@github.com/iamjohnlong/tessera-cms.git#visual-editing-v0.1.0
bun add git+ssh://git@github.com/iamjohnlong/tessera-cms.git#visual-editing-v0.1.0
```

If the repository is public, `pnpm add github:iamjohnlong/tessera-cms#visual-editing-v0.1.0` works too. Access to the private repository, upgrading and CI are in [Installing the packages](https://github.com/iamjohnlong/tessera-cms/blob/main/docs/INSTALLING.md).

## Usage

In preview mode only, read content with stega (`@tessera-cms/client` with `stega: true`), then:

```ts
import { enableVisualEditing } from "@tessera-cms/visual-editing";
import { clean } from "@tessera-cms/visual-editing/stega";

const overlay = enableVisualEditing(); // overlay.disable() when leaving preview mode
clean(post.title); // the text without its source map, for comparisons and attributes
```

Without a bundler, serve `dist/tessera-visual-editing.js` from your site ([script files](https://github.com/iamjohnlong/tessera-cms/blob/main/docs/INSTALLING.md#script-files)). The script starts by itself (`window.TesseraVisualEditing` holds the API):

```html
<script src="/tessera-visual-editing.js" data-studio-origin="https://studio.example.com"></script>
```

## Documentation

https://github.com/iamjohnlong/tessera-cms/tree/main/docs

## License

MIT
