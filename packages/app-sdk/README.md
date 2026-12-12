# @tessera-cms/app-sdk

Build apps for the [Tessera](https://github.com/iamjohnlong/tessera-cms) Studio. An app is a web page the Studio loads in a sandboxed iframe at a field, sidebar, page or dashboard location; this SDK speaks the Studio's postMessage protocol for it. It has no dependencies; React (`@tessera-cms/app-sdk/react`) and Solid (`@tessera-cms/app-sdk/solid`) bindings are optional peer dependencies.

## Install

```sh
npm install @tessera-cms/app-sdk
```

Or without a bundler: `<script src="https://unpkg.com/@tessera-cms/app-sdk/dist/tessera-app-sdk.js"></script>`, then `await TesseraApp.connect()`.

## Usage

```ts
import { connect } from "@tessera-cms/app-sdk";

const sdk = await connect(); // handshakes with the Studio; rejects with TIMEOUT outside it
sdk.autoResize(); // keeps the frame as tall as the page

// Field locations
sdk.field?.value();
await sdk.field?.setValue(4); // the editor autosaves the draft
sdk.on("field.value", ({ value }) => render(value));
```

## Documentation

https://github.com/iamjohnlong/tessera-cms/tree/main/docs

## License

MIT
