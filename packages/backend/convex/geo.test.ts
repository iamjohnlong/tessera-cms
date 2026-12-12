import type { ModelDef } from "@tessera-cms/core";
import { describe, expect, it } from "vitest";
import { type Backend, changeSchema, field, newBackend, setupProject } from "../test/setup";
import { api } from "./_generated/api";

/** Store: a name and a filterable location; Route: a list of stops (filterable). */
const storeModel: ModelDef = {
  id: "mdl_store",
  apiId: "Store",
  pluralApiId: "Stores",
  displayName: "Store",
  kind: "model",
  titleFieldId: "fld_name",
  fields: [
    field({ id: "fld_name", apiId: "name", type: "string", filterable: true }),
    field({ id: "fld_where", apiId: "where", type: "location", filterable: true }),
    field({ id: "fld_spot", apiId: "spot", type: "location" }),
  ],
};
const routeModel: ModelDef = {
  id: "mdl_route",
  apiId: "Route",
  pluralApiId: "Routes",
  displayName: "Route",
  kind: "model",
  fields: [
    field({ id: "fld_label", apiId: "label", type: "string" }),
    field({ id: "fld_stops", apiId: "stops", type: "location", list: true, filterable: true }),
  ],
};

// Berlin Mitte, Potsdam (~27 km away), Hamburg (~255 km), New York.
const MITTE = { lat: 52.52, lng: 13.405 };
const POTSDAM = { lat: 52.3906, lng: 13.0645 };
const HAMBURG = { lat: 53.5511, lng: 9.9937 };
const NEW_YORK = { lat: 40.7128, lng: -74.006 };
const FROM_MITTE = { latitude: 52.52, longitude: 13.405 };

async function setupGeo(t: Backend) {
  const project = await setupProject(t);
  const { owner, environmentId } = project;
  await changeSchema(owner, environmentId, [
    { op: "createModel", model: storeModel },
    { op: "createModel", model: routeModel },
  ]);
  const store = async (name: string, where: unknown) => {
    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Store",
      data: { name, where },
    });
    await owner.mutation(api.entries.publish, { entryId });
    return entryId;
  };
  const { token } = await owner.mutation(api.apiTokens.create, {
    environmentId,
    name: "Site",
    permissions: ["content:read"],
    stages: ["PUBLISHED"],
  });
  const graphql = async (query: string, variables?: Record<string, unknown>) => {
    const response = await t.fetch("/graphql", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
    });
    return await response.json();
  };
  const rest = async (query: string) => {
    const response = await t.fetch(`/api/rest/v1/main/stores?${query}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    return { status: response.status, body: await response.json() };
  };
  return { ...project, store, graphql, rest };
}

const names = (body: { data: { stores: { name: string }[] } }) =>
  body.data.stores.map((item) => item.name);

describe("geo queries on location fields", () => {
  it("filters by radius and box, orders by distance, and reports distance(from:)", async () => {
    const t = newBackend();
    const { store, graphql } = await setupGeo(t);
    await store("Hamburg", HAMBURG);
    await store("Mitte", MITTE);
    await store("New York", NEW_YORK);
    await store("Potsdam", POTSDAM);
    await store("Nowhere", null);

    const near = await graphql(
      `query ($from: LocationInput!) {
        stores(where: { where_distance_lt: { from: $from, meters: 50000 } }, orderBy: where_distance_DESC) {
          name
          where { distance(from: $from) }
        }
      }`,
      { from: FROM_MITTE },
    );
    expect(names(near)).toEqual(["Potsdam", "Mitte"]);
    const [potsdam, mitte] = near.data.stores;
    expect(mitte.where.distance).toBe(0);
    expect(potsdam.where.distance).toBeGreaterThan(26_000);
    expect(potsdam.where.distance).toBeLessThan(29_000);

    const nearest = await graphql(
      `query ($from: LocationInput!) {
        stores(orderBy: where_distance_ASC, distanceFrom: $from, where: { name_in: ["Hamburg", "New York", "Potsdam", "Nowhere"] }) { name }
      }`,
      { from: FROM_MITTE },
    );
    // Entries without a location sort last.
    expect(names(nearest)).toEqual(["Potsdam", "Hamburg", "New York", "Nowhere"]);

    const box = await graphql(
      `{ stores(where: { where_within: { north: 54, south: 52.45, east: 14, west: 9 } }, orderBy: name_ASC) { name } }`,
    );
    expect(names(box)).toEqual(["Hamburg", "Mitte"]);

    // Combined with other filters: every candidate the geo index gives is checked again.
    const combined = await graphql(
      `{ stores(where: { name_starts_with: "P", where_distance_lt: { from: { latitude: 52.52, longitude: 13.405 }, meters: 300000 } }) { name } }`,
    );
    expect(names(combined)).toEqual(["Potsdam"]);

    const missingFrom = await graphql("{ stores(orderBy: where_distance_ASC) { name } }");
    expect(missingFrom.errors[0].message).toContain("distanceFrom");
    const badBox = await graphql(
      "{ stores(where: { where_within: { north: 10, south: 20, east: 1, west: 0 } }) { name } }",
    );
    expect(badBox.errors[0].message).toContain("south <= north");
  });

  it("has REST equivalents", async () => {
    const t = newBackend();
    const { store, rest } = await setupGeo(t);
    await store("Hamburg", HAMBURG);
    await store("Mitte", MITTE);
    await store("Potsdam", POTSDAM);
    const where = encodeURIComponent(
      JSON.stringify({ where_distance_lt: { from: FROM_MITTE, meters: 300_000 } }),
    );
    const ordered = await rest(`where=${where}&orderBy=where_distance_DESC`);
    expect(ordered.status).toBe(200);
    expect(ordered.body.data.map((item: { fields: { name: string } }) => item.fields.name)).toEqual(
      ["Hamburg", "Potsdam", "Mitte"],
    );
    const fromParam = await rest("orderBy=where_distance_ASC&distanceFrom=53.55,9.99");
    expect(
      fromParam.body.data.map((item: { fields: { name: string } }) => item.fields.name),
    ).toEqual(["Hamburg", "Potsdam", "Mitte"]);
    const bad = await rest("orderBy=where_distance_ASC&distanceFrom=north");
    expect(bad.status).toBe(400);
  });

  it("indexes list fields per point, and only filterable location fields", async () => {
    const t = newBackend();
    const { owner, environmentId, graphql } = await setupGeo(t);
    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Route",
      data: { label: "North", stops: [HAMBURG, NEW_YORK] },
    });
    await owner.mutation(api.entries.publish, { entryId });
    const result = await graphql(
      `{ routes(where: { stops_distance_lt: { from: { latitude: 40.71, longitude: -74 } , meters: 5000 } }) { label } }`,
    );
    expect(result.data.routes).toEqual([{ label: "North" }]);
    // `spot` isn't filterable: no geo filters, and no points indexed for it.
    const spot = await graphql(
      "{ stores(where: { spot_within: { north: 1, south: 0, east: 1, west: 0 } }) { name } }",
    );
    expect(spot.errors[0].message).toContain("spot_within");
    const points = await t.run((ctx) => ctx.db.query("geoPoints").collect());
    // Two points, in DRAFT and in PUBLISHED.
    expect(points.map((point) => point.fieldId)).toEqual(Array(4).fill("fld_stops"));
  });

  it("reindexes on edit, unpublish, delete and when filterable changes", async () => {
    const t = newBackend();
    const { owner, environmentId, store, graphql } = await setupGeo(t);
    const moving = await store("Moving", MITTE);
    const inBerlin = async () =>
      names(
        await graphql(
          `{ stores(where: { where_distance_lt: { from: { latitude: 52.52, longitude: 13.405 }, meters: 10000 } }) { name } }`,
        ),
      );
    expect(await inBerlin()).toEqual(["Moving"]);

    // A draft edit doesn't move the published point; publishing it does.
    await owner.mutation(api.entries.update, {
      entryId: moving,
      locale: "en",
      data: { where: HAMBURG },
    });
    expect(await inBerlin()).toEqual(["Moving"]);
    await owner.mutation(api.entries.publish, { entryId: moving });
    expect(await inBerlin()).toEqual([]);

    // Each document keeps one point per location: DRAFT and PUBLISHED.
    const rows = await t.run((ctx) => ctx.db.query("geoPoints").collect());
    expect(rows.map((row) => row.stage).sort()).toEqual(["DRAFT", "PUBLISHED"]);

    await owner.mutation(api.entries.unpublish, { entryId: moving });
    expect(await t.run((ctx) => ctx.db.query("geoPoints").collect())).toHaveLength(1);

    // Not filterable any more: its points go (maintenance.purgeFieldIndex).
    await changeSchema(owner, environmentId, [
      {
        op: "updateField",
        modelId: "mdl_store",
        fieldId: "fld_where",
        patch: { filterable: false },
      },
    ]);
    await t.finishAllScheduledFunctions(() => {});
    expect(await t.run((ctx) => ctx.db.query("geoPoints").collect())).toHaveLength(0);
    // Filterable again: they're backfilled (maintenance.reindexField).
    await changeSchema(owner, environmentId, [
      {
        op: "updateField",
        modelId: "mdl_store",
        fieldId: "fld_where",
        patch: { filterable: true },
      },
    ]);
    await t.finishAllScheduledFunctions(() => {});
    expect(await t.run((ctx) => ctx.db.query("geoPoints").collect())).toHaveLength(1);

    await owner.mutation(api.entries.remove, { entryId: moving });
    await t.finishAllScheduledFunctions(() => {});
    // Trash keeps the entry restorable, but its documents (and their points) leave the stages.
    expect(await t.run((ctx) => ctx.db.query("geoPoints").collect())).toHaveLength(0);
  });
});
