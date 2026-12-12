import { useQuery } from "@tanstack/solid-query";
import { convexQuery } from "@tessera-cms/convex-solid";
import type { FunctionReturnType } from "convex/server";
import type { Accessor } from "solid-js";
import { api } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";

/**
 * Taxonomy terms in the Studio (MOD-07, docs/TAXONOMIES.md): the backend lists a taxonomy's
 * terms flat (`taxonomies.terms`); the editor, pickers, cells and filters build the tree here.
 */

export type Term = FunctionReturnType<typeof api.taxonomies.terms>[number];

/** A term in its tree: its children in order, and how deep it sits (roots are 0). */
export interface TermNode {
  term: Term;
  children: TermNode[];
  depth: number;
  /** Ancestor term ids, root first. */
  ancestorIds: string[];
}

export interface TermTree {
  roots: TermNode[];
  byId: Record<string, TermNode>;
}

export function buildTermTree(terms: readonly Term[]): TermTree {
  const byId: Record<string, TermNode> = {};
  for (const term of terms) byId[term.id] = { term, children: [], depth: 0, ancestorIds: [] };
  const roots: TermNode[] = [];
  for (const node of Object.values(byId)) {
    const parent = node.term.parentId === null ? undefined : byId[node.term.parentId];
    (parent ? parent.children : roots).push(node);
  }
  const place = (nodes: TermNode[], depth: number, ancestorIds: string[]) => {
    nodes.sort((a, b) => a.term.position - b.term.position);
    for (const node of nodes) {
      node.depth = depth;
      node.ancestorIds = ancestorIds;
      place(node.children, depth + 1, [...ancestorIds, node.term.id]);
    }
  };
  place(roots, 0, []);
  return { roots, byId };
}

/** A term's name in `locale`: its translation, else its name. */
export const termName = (term: Term, locale: string): string => term.names?.[locale] ?? term.name;

/** "Guides › Setup": the names from the top of the tree down to the term. */
export function termPathText(tree: TermTree, termId: string, locale: string): string {
  const node = tree.byId[termId];
  if (!node) return termId;
  return [...node.ancestorIds, termId]
    .map((id) => {
      const term = tree.byId[id]?.term;
      return term ? termName(term, locale) : id;
    })
    .join(" › ");
}

/** The terms of a taxonomy as a tree, live; undefined while loading or without a taxonomy. */
export function useTermTree(
  taxonomyId: Accessor<string | undefined>,
): Accessor<TermTree | undefined> {
  const workspace = useWorkspace();
  const terms = useQuery(() => {
    const id = taxonomyId();
    return convexQuery(
      api.taxonomies.terms,
      id ? { environmentId: workspace().environment._id, taxonomyId: id } : "skip",
    );
  });
  return () => (terms.isSuccess ? buildTermTree(terms.data) : undefined);
}
