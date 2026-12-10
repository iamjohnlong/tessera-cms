import {
  type GraphQLFieldConfigArgumentMap,
  GraphQLFloat,
  GraphQLInputObjectType,
  GraphQLNonNull,
} from "graphql";

/**
 * The GraphQL types of geo queries on location fields (FT-11, lib/geo.ts, docs/GEO.md):
 * Hygraph's `LocationInput` (for `distance(from:)`), and Tessera's distance and area filters and
 * distance order, which Hygraph doesn't have.
 */

const float = new GraphQLNonNull(GraphQLFloat);

export const LocationInputType = new GraphQLInputObjectType({
  name: "LocationInput",
  description: "A point on Earth.",
  fields: { latitude: { type: float }, longitude: { type: float } },
});

export const LocationDistanceInputType = new GraphQLInputObjectType({
  name: "LocationDistanceInput",
  description: "Points less than `meters` from `from`.",
  fields: { from: { type: new GraphQLNonNull(LocationInputType) }, meters: { type: float } },
});

export const LocationBoundsInputType = new GraphQLInputObjectType({
  name: "LocationBoundsInput",
  description:
    "A box between two latitudes and two longitudes; `west` greater than `east` crosses the antimeridian.",
  fields: {
    north: { type: float },
    south: { type: float },
    east: { type: float },
    west: { type: float },
  },
});

/** The `distanceFrom` argument of list queries and connections. */
export const distanceFromArgs: GraphQLFieldConfigArgumentMap = {
  distanceFrom: {
    type: LocationInputType,
    description:
      "Where `<field>_distance_ASC` and `_DESC` measure from; defaults to the `from` of that field's `_distance_lt` filter.",
  },
};
