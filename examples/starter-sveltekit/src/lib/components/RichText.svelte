<script lang="ts" generics="TEntry extends { id: string }, TComponent extends RichTextComponentData">
/**
 * Rich text (docs/RICH-TEXT.md) from `richTextTree` of `@tessera-cms/client`: the same elements
 * and safety rules as its HTML renderer, as data. Assets come as figures; embedded entries
 * and components are drawn by the `entry` and `component` snippets.
 */
import type { RichTextComponentData, RichTextTreeNode } from "@tessera-cms/client";
import type { Snippet } from "svelte";
import RichText from "./RichText.svelte";

let {
  nodes,
  entry,
  component,
}: {
  nodes: RichTextTreeNode<TEntry, TComponent>[];
  entry?: Snippet<[TEntry]>;
  component?: Snippet<[TComponent, boolean]>;
} = $props();
</script>

{#each nodes as node, index (index)}
  {#if node.kind === "text"}
    {node.text}
  {:else if node.kind === "element"}
    {#if node.children.length > 0}
      <svelte:element this={node.tag} {...node.attrs}>
        <RichText nodes={node.children} {entry} {component} />
      </svelte:element>
    {:else}
      <svelte:element this={node.tag} {...node.attrs} />
    {/if}
  {:else if node.kind === "entry"}
    {@render entry?.(node.entry)}
  {:else}
    {@render component?.(node.item, node.inline)}
  {/if}
{/each}
