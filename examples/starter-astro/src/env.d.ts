declare namespace App {
  interface Locals {
    /** The visit's preview token (src/middleware.ts), or null on the published site. */
    preview: string | null;
  }
}
