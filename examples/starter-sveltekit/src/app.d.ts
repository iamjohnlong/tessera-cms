declare global {
  namespace App {
    interface Locals {
      /** The visit's preview token (src/hooks.server.ts), or null on the published site. */
      preview: string | null;
    }
    interface PageData {
      /** From the layout: the preview token, for live updates and source marks. */
      preview: string | null;
      /** From a page's `load`: the document title and meta description. */
      title?: string | null;
      description?: string | null;
    }
  }
}

export {};
