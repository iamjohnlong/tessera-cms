import type { FieldDef } from "@tessera-cms/core";
import { slugify } from "@tessera-cms/core";
import { isRecord } from "./guards";

/**
 * What an importer couldn't carry over, counted by kind: "Dropped an image in rich text (×12)".
 */
export class Warnings {
  private readonly counts = new Map<string, number>();

  add(message: string): void {
    this.counts.set(message, (this.counts.get(message) ?? 0) + 1);
  }

  list(): string[] {
    return [...this.counts].map(([message, count]) =>
      count > 1 ? `${message} (×${count})` : message,
    );
  }
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HEX_COLOR = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const SHORT_HEX_COLOR = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/;

/** A location from `{lat, lng}`, `{lat, lon}` or `{latitude, longitude}`, when in range. */
export function toLocation(value: unknown): { lat: number; lng: number } | undefined {
  if (!isRecord(value)) return undefined;
  const lat = value.lat ?? value.latitude;
  const lng = value.lng ?? value.lon ?? value.longitude;
  if (typeof lat !== "number" || typeof lng !== "number") return undefined;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return undefined;
  return { lat, lng };
}

/**
 * A source value in the shape a scalar field of `type` takes, or undefined when it can't be:
 * dates to `YYYY-MM-DD`, date-times to UTC ISO, slugs made valid, numbers parsed, and so on.
 * References, assets, enums, rich text and components are the importers' own business.
 */
export function coerceScalar(type: FieldDef["type"], value: unknown): unknown {
  if (value === null || value === undefined) return undefined;
  switch (type) {
    case "string":
    case "text":
    case "markdown":
      if (typeof value === "string") return value;
      if (typeof value === "number" || typeof value === "boolean") return String(value);
      return undefined;
    case "slug": {
      if (typeof value !== "string") return undefined;
      const slug = SLUG_PATTERN.test(value) ? value : slugify(value);
      return slug || undefined;
    }
    case "email":
      return typeof value === "string" && EMAIL_PATTERN.test(value.trim())
        ? value.trim()
        : undefined;
    case "url": {
      if (typeof value !== "string") return undefined;
      const candidate = value.startsWith("//") ? `https:${value}` : value.trim();
      try {
        const { protocol } = new URL(candidate);
        return protocol === "http:" || protocol === "https:" ? candidate : undefined;
      } catch {
        return undefined;
      }
    }
    case "color": {
      if (typeof value !== "string") return undefined;
      if (HEX_COLOR.test(value)) return value;
      const short = SHORT_HEX_COLOR.exec(value);
      return short
        ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`
        : undefined;
    }
    case "date": {
      if (typeof value !== "string" && typeof value !== "number") return undefined;
      if (typeof value === "string" && DATE_PATTERN.test(value)) return value;
      const time = typeof value === "number" ? value : Date.parse(value);
      return Number.isFinite(time) ? new Date(time).toISOString().slice(0, 10) : undefined;
    }
    case "datetime": {
      if (typeof value !== "string" && typeof value !== "number") return undefined;
      const time = typeof value === "number" ? value : Date.parse(value);
      return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
    }
    case "int":
    case "float": {
      const number = typeof value === "string" && value.trim() ? Number(value) : value;
      if (typeof number !== "number" || !Number.isFinite(number)) return undefined;
      return type === "int" ? Math.round(number) : number;
    }
    case "boolean":
      if (typeof value === "boolean") return value;
      if (value === "true" || value === 1 || value === "1") return true;
      if (value === "false" || value === 0 || value === "0") return false;
      return undefined;
    case "json":
      return jsonValue(value);
    case "location":
      return toLocation(value);
    default:
      return value;
  }
}

/**
 * A JSON value Convex can store: object keys starting with `_` or `$` (Sanity's `_key`, Mongo's
 * `$oid`) are dropped, as Convex doesn't allow them.
 */
export function jsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(jsonValue);
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !key.startsWith("_") && !key.startsWith("$"))
      .map(([key, item]) => [key, jsonValue(item)]),
  );
}
