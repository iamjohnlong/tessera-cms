import { IconButton } from "@tessera-cms/ui";
import { toast } from "@ui-sdk/solid/toast";
import { createMemo, For } from "solid-js";
import { t } from "~/i18n";
import { type Align, type Block, type Inline, parseMarkdown } from "~/lib/markdown";

/** A Copilot reply's Markdown, rendered as elements; `~/lib/markdown` decides what it may show. */
export function Markdown(props: { source: string }) {
  const blocks = createMemo(() => parseMarkdown(props.source));
  return (
    <div class="w-full min-w-0 space-y-3 text-sm leading-relaxed break-words text-ink">
      <Blocks blocks={blocks()} />
    </div>
  );
}

function Blocks(props: { blocks: Block[] }) {
  return <For each={props.blocks}>{(block) => <BlockView block={block} />}</For>;
}

function Inlines(props: { nodes: Inline[] }) {
  return <For each={props.nodes}>{(node) => <InlineView node={node} />}</For>;
}

const ALIGN: Record<NonNullable<Align>, string> = {
  left: "text-start",
  center: "text-center",
  right: "text-end",
};
const alignOf = (align: Align[], column: number) => ALIGN[align[column] ?? "left"];

// Parsed blocks are immutable and `For` remounts a block when the reply changes, so each view
// reads its block once.
function BlockView(props: { block: Block }) {
  const block = props.block;
  switch (block.kind) {
    case "paragraph":
      return (
        <p>
          <Inlines nodes={block.children} />
        </p>
      );
    case "heading":
      // The prompt asks for ### headings, so those are the main ones in a reply.
      return block.depth <= 3 ? (
        <h3 class="pt-1 text-[15px] leading-snug font-semibold">
          <Inlines nodes={block.children} />
        </h3>
      ) : (
        <h4 class="pt-0.5 font-semibold">
          <Inlines nodes={block.children} />
        </h4>
      );
    case "code":
      return <CodeBlock lang={block.lang} text={block.text} />;
    case "list": {
      const items = (
        <For each={block.items}>
          {(item) =>
            item.checked === null ? (
              <li class="space-y-1.5 ps-1">
                <Blocks blocks={item.children} />
              </li>
            ) : (
              <li class="-ms-5 flex list-none gap-2">
                <input
                  type="checkbox"
                  checked={item.checked}
                  disabled
                  class="mt-[0.3125rem] size-3.5 shrink-0 accent-brand"
                />
                <div class="min-w-0 flex-1 space-y-1.5">
                  <Blocks blocks={item.children} />
                </div>
              </li>
            )
          }
        </For>
      );
      const spacing = block.loose ? "space-y-2" : "space-y-1";
      return block.ordered ? (
        <ol start={block.start} class={`list-decimal ps-5 marker:text-muted ${spacing}`}>
          {items}
        </ol>
      ) : (
        <ul class={`list-disc ps-5 marker:text-muted ${spacing}`}>{items}</ul>
      );
    }
    case "quote":
      return (
        <blockquote class="space-y-2 border-s-2 border-line ps-3 text-muted">
          <Blocks blocks={block.children} />
        </blockquote>
      );
    case "table":
      return (
        <div class="overflow-x-auto rounded-lg border border-line">
          <table class="w-full border-collapse text-xs">
            <thead class="bg-canvas">
              <tr>
                <For each={block.header}>
                  {(cell, column) => (
                    <th
                      class={`px-2.5 py-1.5 font-semibold whitespace-nowrap ${alignOf(block.align, column())}`}
                    >
                      <Inlines nodes={cell} />
                    </th>
                  )}
                </For>
              </tr>
            </thead>
            <tbody>
              <For each={block.rows}>
                {(row) => (
                  <tr class="border-t border-line">
                    <For each={row}>
                      {(cell, column) => (
                        <td class={`px-2.5 py-1.5 align-top ${alignOf(block.align, column())}`}>
                          <Inlines nodes={cell} />
                        </td>
                      )}
                    </For>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      );
    case "rule":
      return <hr class="border-line" />;
  }
}

function InlineView(props: { node: Inline }) {
  const node = props.node;
  switch (node.kind) {
    case "text":
      return <>{node.text}</>;
    case "strong":
      return (
        <strong class="font-semibold">
          <Inlines nodes={node.children} />
        </strong>
      );
    case "em":
      return (
        <em>
          <Inlines nodes={node.children} />
        </em>
      );
    case "del":
      return (
        <del class="text-muted">
          <Inlines nodes={node.children} />
        </del>
      );
    case "code":
      return <code>{node.text}</code>;
    case "link":
      return (
        <a
          href={node.href}
          target="_blank"
          rel="noopener noreferrer"
          title={node.href}
          class="font-medium text-brand underline decoration-brand/40 underline-offset-2 hover:decoration-brand"
        >
          <Inlines nodes={node.children} />
        </a>
      );
    case "break":
      return <br />;
  }
}

function CodeBlock(props: { lang: string; text: string }) {
  return (
    <div class="overflow-hidden rounded-lg border border-line bg-canvas">
      <div class="flex h-8 items-center justify-between border-b border-line ps-3 pe-1">
        <span class="font-mono text-[11px] text-muted">{props.lang}</span>
        <IconButton
          icon="copy"
          label={t("copilot.copyCode")}
          variant="ghost"
          size="sm"
          onClick={() => {
            void navigator.clipboard.writeText(props.text);
            toast(t("copilot.codeCopied"));
          }}
        />
      </div>
      {/* ui-sdk styles every <code> as an inline chip; a block's code drops that. */}
      <pre class="overflow-x-auto px-3 py-2.5 leading-relaxed">
        <code class="bg-transparent p-0 text-xs">{props.text}</code>
      </pre>
    </div>
  );
}
