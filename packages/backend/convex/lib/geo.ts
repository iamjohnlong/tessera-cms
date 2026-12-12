import { GeospatialIndex } from "@convex-dev/geospatial";
import { type FieldDef, GEO_INDEXABLE_TYPES } from "@tessera-cms/core";
import { components } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * Geo queries on location fields (FT-11, docs/GEO.md). The points of filterable location fields
 * live in the Geospatial component (S2 cells over Convex indexes), one per document and field
 * (a list gives one per item), filtered to the document's (environment, model, stage, locale,
 * field). `geoPoints` remembers each point's key, so a reindex removes what a document had.
 * lib/entryStore.ts keeps them with the document's other index rows; lib/contentQuery.ts asks
 * them for `_distance_lt` and `_within` filters.
 */

/** A point as the API takes it (Hygraph's `LocationInput`). */
export interface GeoPoint {
  latitude: number;
  longitude: number;
}

/** A bounding box: its edges in degrees; west > east crosses the antimeridian. */
export interface GeoBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

/** The key's last part is the item's position in a list field; the first, the entry id. */
type GeoFilters = { scope: string };
let index: GeospatialIndex<string, GeoFilters> | null = null;

/**
 * The component's client, made on first use: its constructor reads an environment variable,
 * which Convex doesn't allow while it evaluates the schema (which imports this module).
 */
function geoIndex(): GeospatialIndex<string, GeoFilters> {
  index ??= new GeospatialIndex<string, GeoFilters>(components.geospatial);
  return index;
}

/** Earth's mean radius as S2 (and so the component) measures distances with. */
const EARTH_RADIUS_METERS = 6_371_010;

/** The filter value a point is indexed under. */
function scopeOf(
  environmentId: Id<"environments">,
  modelId: string,
  stage: string,
  locale: string,
  fieldId: string,
): string {
  return `${environmentId}|${modelId}|${stage}|${locale}|${fieldId}`;
}

/** The points a stored location value holds (`{ lat, lng }`, or a list of them). */
export function locationPoints(value: unknown): { lat: number; lng: number }[] {
  const items = Array.isArray(value) ? value : [value];
  return items.filter(
    (item): item is { lat: number; lng: number } =>
      typeof item === "object" &&
      item !== null &&
      "lat" in item &&
      "lng" in item &&
      typeof item.lat === "number" &&
      typeof item.lng === "number",
  );
}

/** Great-circle distance in meters (haversine on S2's sphere). */
export function distanceMeters(a: { lat: number; lng: number }, b: GeoPoint): number {
  const toRadians = Math.PI / 180;
  const dLat = (b.latitude - a.lat) * toRadians;
  const dLng = (b.longitude - a.lng) * toRadians;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * toRadians) * Math.cos(b.latitude * toRadians) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function isInBounds(point: { lat: number; lng: number }, bounds: GeoBounds): boolean {
  if (point.lat < bounds.south || point.lat > bounds.north) return false;
  return bounds.west <= bounds.east
    ? point.lng >= bounds.west && point.lng <= bounds.east
    : point.lng >= bounds.west || point.lng <= bounds.east;
}

const isLatitude = (value: unknown): value is number =>
  typeof value === "number" && value >= -90 && value <= 90;
const isLongitude = (value: unknown): value is number =>
  typeof value === "number" && value >= -180 && value <= 180;

/** `{ latitude, longitude }`, or why not. */
export function parsePoint(value: unknown, name: string): GeoPoint | { error: string } {
  if (
    typeof value === "object" &&
    value !== null &&
    "latitude" in value &&
    "longitude" in value &&
    isLatitude(value.latitude) &&
    isLongitude(value.longitude)
  ) {
    return { latitude: value.latitude, longitude: value.longitude };
  }
  return { error: `${name} takes { latitude (-90 to 90), longitude (-180 to 180) }` };
}

/** A `_distance_lt` filter's value: `{ from: { latitude, longitude }, meters }`. */
export function parseDistanceFilter(
  value: unknown,
  name: string,
): { from: GeoPoint; meters: number } | { error: string } {
  if (typeof value !== "object" || value === null || !("from" in value) || !("meters" in value)) {
    return { error: `${name} takes { from: { latitude, longitude }, meters }` };
  }
  const from = parsePoint(value.from, `${name}.from`);
  if ("error" in from) return from;
  if (typeof value.meters !== "number" || !(value.meters >= 0)) {
    return { error: `${name}.meters is a distance in meters, 0 or more` };
  }
  return { from, meters: value.meters };
}

/** A `_within` filter's value: `{ north, south, east, west }`. */
export function parseBounds(value: unknown, name: string): GeoBounds | { error: string } {
  if (
    typeof value === "object" &&
    value !== null &&
    "north" in value &&
    "south" in value &&
    "east" in value &&
    "west" in value &&
    isLatitude(value.north) &&
    isLatitude(value.south) &&
    isLongitude(value.east) &&
    isLongitude(value.west) &&
    value.south <= value.north
  ) {
    return { north: value.north, south: value.south, east: value.east, west: value.west };
  }
  return {
    error: `${name} takes { north, south (latitudes, south <= north), east, west (longitudes) }`,
  };
}

type DocumentRef = Pick<
  Doc<"entryDocuments">,
  "environmentId" | "modelId" | "entryId" | "stage" | "locale"
>;

/** Puts `value`'s points (a filterable location field's) in the geo index for `doc`. */
export async function insertGeoPoints(
  ctx: MutationCtx,
  doc: DocumentRef,
  field: FieldDef,
  value: unknown,
): Promise<void> {
  if (!field.filterable || !GEO_INDEXABLE_TYPES[field.type]) return;
  const scope = scopeOf(doc.environmentId, doc.modelId, doc.stage, doc.locale, field.id);
  for (const [position, point] of locationPoints(value).entries()) {
    const key = `${doc.entryId}|${doc.stage}|${doc.locale}|${field.id}|${position}`;
    await geoIndex().insert(ctx, key, { latitude: point.lat, longitude: point.lng }, { scope });
    await ctx.db.insert("geoPoints", {
      environmentId: doc.environmentId,
      entryId: doc.entryId,
      stage: doc.stage,
      locale: doc.locale,
      fieldId: field.id,
      key,
    });
  }
}

/** Removes `doc`'s points from the geo index: all of them, or `fieldId`'s. */
export async function clearGeoPoints(
  ctx: MutationCtx,
  doc: Pick<DocumentRef, "entryId" | "stage" | "locale">,
  fieldId?: string,
): Promise<void> {
  const rows = await ctx.db
    .query("geoPoints")
    .withIndex("by_entry", (q) =>
      q.eq("entryId", doc.entryId).eq("stage", doc.stage).eq("locale", doc.locale),
    )
    .collect();
  for (const row of rows) {
    if (fieldId !== undefined && row.fieldId !== fieldId) continue;
    await geoIndex().remove(ctx, row.key);
    await ctx.db.delete(row._id);
  }
}

/** A geo filter's candidates: entry ids, nearest first for a distance filter. */
export async function geoEntryIds(
  ctx: QueryCtx,
  args: {
    environmentId: Id<"environments">;
    modelId: string;
    stage: string;
    locales: readonly string[];
    field: FieldDef;
    filter: { from: GeoPoint; meters: number } | { bounds: GeoBounds };
    /** At most this many points are read per locale. */
    limit: number;
  },
): Promise<string[]> {
  const ids = new Set<string>();
  for (const locale of args.locales) {
    const scope = scopeOf(args.environmentId, args.modelId, args.stage, locale, args.field.id);
    const keys =
      "from" in args.filter
        ? (
            await geoIndex().nearest(ctx, {
              point: args.filter.from,
              limit: args.limit,
              maxDistance: args.filter.meters,
              filter: (q) => q.eq("scope", scope),
            })
          ).map((hit) => hit.key)
        : (
            await geoIndex().query(ctx, {
              shape: { type: "rectangle", rectangle: args.filter.bounds },
              filter: (q) => q.eq("scope", scope),
              limit: args.limit,
            })
          ).results.map((hit) => hit.key);
    for (const key of keys) ids.add(key.slice(0, key.indexOf("|")));
  }
  return [...ids];
}
