# Assets

The asset library holds an environment's files: images, videos, audio and documents. This page covers how to organise them, see where they're used, replace files, keep files private, and the AI helpers. Uploading, image transforms and focal points for crops are covered in [CONTENT-API.md](./CONTENT-API.md).

## Organising the library (AST-04)

### Folders

- Each environment has a folder tree. An asset sits in one folder or in the root ("Unfiled").
- Folders nest up to 8 levels deep, and names are unique among siblings (case-insensitive).
- In the Studio's sidebar:
  - **+** creates a folder inside the selected one, or at the top level.
  - The **⋯** menu renames, adds a subfolder, moves a folder to the top level, or deletes it.
  - Drag assets onto a folder to move them. When you drag a ticked asset, every ticked asset moves with it. Drag a folder onto another to nest it.
  - "All assets" shows everything, and "Unfiled" shows files outside folders.
- Deleting a folder never deletes files: its files and subfolders move up one level. The API refuses to delete a non-empty folder unless you pass `moveContentsUp`.
- Uploads go into the folder you're viewing.
- Folders aren't copied when an environment is cloned: cloned assets land in the root.

### Tags

- Tags are free-form, and an asset can have up to 32.
- Tags are stored in lower case with single spaces, so "Blue Sky" becomes "blue sky".
- The tag field suggests the library's existing tags as you type, and offers to add new ones.
- The toolbar's **Tags** filter lists every tag with its count and shows assets that have _any_ of the ticked tags.
- Text search also matches tags.
- In bulk, tick assets, then use **Tags → Add tags…** or **Remove tags…**.

### Saved searches

- **Saved** stores the current filters under a name: folder, tags, type, search text and upload dates.
- A saved search is either personal or shared with the project. Sharing needs the _Change drafts_ permission (`content:update`).
- You can delete your own saved searches, and shared ones if you can change drafts.

### Bulk actions

Tick assets with their checkbox. The list view also has a "select all shown" box. A bar then offers:

- **Move to** a folder;
- adding or removing **Tags**;
- **Suggest tags** with AI (see below);
- **Delete**.

## Where an asset is used

An asset's details show **Used in**: every entry whose asset fields hold it, inside components too, at any depth. Each row shows:

- the field path (for example `SEO › OG image`);
- the stages that use it (Draft, Published, …);
- the locales, for localized fields.

Rich text can't hold assets itself; it embeds entries. So **Used in** also lists entries that embed one of those entries in rich text, because the asset appears wherever that embed is shown. Entries you aren't allowed to read are counted but not named.

Usage is tracked in the `assetUsages` table. Every content write rebuilds it, together with the entry's other index rows. If a deployment has content from before usage tracking, fill it in once:

```bash
npx convex run assetUsages:backfill
```

## Replacing a file

**Replace file** in an asset's details uploads a new file into the same asset. The asset keeps:

- its id;
- its stable URL;
- its folder, tags, alt texts and titles;
- every entry that uses it.

Size, hash, dimensions, preview and dominant color follow the new file. A computed focal point is recalculated, while one you chose yourself is kept.

- The new file must be the same kind as the old one (an image for an image), so entries' allowed file types still fit.
- The previous file is kept as history: the latest 10 per asset. URLs already handed out keep working until caches refresh.
- The change feed records the replacement as an asset `update`, which also purges CDN caches.
- The `asset.replace` webhook event fires with the new and previous file's SHA-256 (hex) and the previous file name ([WEBHOOKS.md](./WEBHOOKS.md)).

## Asset URLs, private assets and signed URLs (AST-05)

### Public assets (the default)

The API gives each public asset a **stable URL**:

```
{CONVEX_SITE_URL}/assets/{assetId}/{fileName}
```

It answers with a redirect to the current file, `Cache-Control: public, max-age=300` and `Surrogate-Key: a:{assetId}`. Because the URL doesn't depend on the stored file, it survives replacements.

### Private assets

Set **Visibility** in an asset's details. Changing visibility needs the _Publish_ permission (`content:publish`).

| Visibility              | Who gets the file                                                                                                                                                      |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public                  | Anyone with the stable URL.                                                                                                                                            |
| Private                 | Only expiring signed URLs, given to API tokens and Studio members. Tokenless (public) reads never see the asset.                                                       |
| Private until published | Private while only drafts use it, and public once an entry in any stage other than DRAFT uses it. This keeps launch images out of sight until the launch is published. |

How private assets appear in the APIs:

- **Tokenless reads** (public access): GraphQL asset fields resolve to `null`, and REST `populate` gives `null`. The `asset`/`assets` queries don't exist without a token. REST without `populate` still returns the asset's id, but never its file or details.
- **Token reads**: `url` is a signed URL, and `private` is `true`.

A signed URL looks like this:

```
{CONVEX_SITE_URL}/assets/signed/{assetId}/{fileName}?exp={unix seconds}&sig={signature}
```

- The signature is HMAC-SHA256 over the asset id, the expiry and the transform. A changed id, expiry or transform fails with `403`.
- The key is the deployment variable `TESSERA_ASSET_URL_SECRET` (at least 32 characters). Without it, a random key is generated and stored the first time an asset is made private.
- URLs stay valid for 15 minutes, rounded up to the minute. `TESSERA_ASSET_URL_TTL_SECONDS` changes this, from 60 seconds to 7 days.
- The route streams the file with `Cache-Control: private, no-store`. Convex storage has no expiring URLs, so a private file is never redirected to its permanent storage URL.
- The stable URL of a private asset answers `404`.
- In the Studio, **Copy signed link** creates a fresh link and tells you when it stops working. `assets.createSignedUrl` does the same for any member.

**Image transforms.** For a private image, `url(transform: …)` is also a signed `/assets/signed/…` URL, carrying the transform in its `t` parameter. When it's opened, the route checks the signature and redirects to imgproxy. imgproxy then fetches the original through a signed URL that lives two minutes, so the transform stops working once that source expires. If imgproxy reaches the deployment under another name, set `IMGPROXY_SITE_SOURCE_URL` to that origin.

**Caches.** Every signed URL contains `/assets/signed/`, and no public URL does. The content API uses `containsSignedAssetUrl` (lib/assetUrls.ts) to send responses that embed one as private instead of publicly cacheable.

The management export (`tessera export`) hands out the same URLs: stable ones, and signed ones for private assets. It never uses raw storage URLs.

## AI features (AST-06)

All AI features use the deployment's model (see AI Assist). Nothing they produce is saved until you accept it.

- **Alt text**: **Suggest alt text** in an asset's details. This feature already existed.
- **Tags**:
  - **Suggest tags** in an asset's details looks at the image and offers tags, preferring the library's existing ones. Click a tag to add it, or **Add all**.
  - In bulk, **Suggest tags** looks at each ticked image in turn and shows the suggestions per asset. Untick what doesn't fit, then **Apply tags**.
  - These suggestions work on JPEG, PNG, GIF and WebP images up to 5 MB. The brand kit applies.
- **Focal point (smart crop)**:
  - **On upload**, the Studio computes a suggested focal point from a 64-pixel-wide copy of the image. Each pixel scores its local contrast plus how far its color is from the image's average. The point is the center of the top 5% of scores, weighted by score squared.
  - Flat images get no point.
  - A suggested point is drawn dashed and marked as suggested. It is only ever set when there is no focal point you chose. Clicking the image sets your own, and from then on replacing the file keeps it.
  - Files added by URL import or the management API don't get a computed point.
  - **Suggest focal point** asks the vision model for the main subject's center and sets it.

## API summary

- **GraphQL `Asset`**:
  - new fields `folder` (path such as `Marketing/Banners`, or null), `tags` and `private`;
  - `url` follows the rules above;
  - `assets(where: { folder: "Marketing/Banners", tags_contains_some: ["hero"] })` filters the library. Use `folder: ""` for the root.
- **REST `populate`**: assets gain `folder`, `tags` and `private`.
- **Studio functions**:
  - `assets.list` takes `folderId` (or `"root"`), `tags`, `from` and `to`;
  - `assets.update` takes `folderId`, `tags` and `visibility`;
  - also `assets.moveMany`, `tagMany`, `removeMany`, `replaceFile` and `createSignedUrl`;
  - `assetFolders.*`, `assetTags.*`, `assetSearches.*`, `assetUsages.usage`, `assetAi.suggestTags` and `assetAi.suggestFocalPoint`.
