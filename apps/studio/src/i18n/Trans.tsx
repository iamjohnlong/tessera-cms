import type { JSX } from "@solidjs/web";
import { parseMessage, renderNodes } from "./format";
import { locale, type MessageKey, messageSource } from "./index";

/**
 * A message with elements in it. Its tags (`<b>…</b>`) are wrapped by `tags`, and its values may
 * be elements too:
 *
 *   <Trans message="trash.kept" values={{ days: 30 }} tags={{ b: (text) => <b>{text}</b> }} />
 */
export function Trans(props: {
  message: MessageKey;
  values?: Record<string, JSX.Element>;
  tags?: Record<string, (children: JSX.Element) => JSX.Element>;
}) {
  const pieces = () =>
    renderNodes<JSX.Element>(
      parseMessage(messageSource(props.message)),
      locale(),
      props.values ?? {},
      {
        text: (text) => text,
        value: (_name, value) => value as JSX.Element,
        tag: (name, children) => [props.tags?.[name]?.(children) ?? children],
      },
    );
  return <>{pieces()}</>;
}
