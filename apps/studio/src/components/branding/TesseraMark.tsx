/**
 * Tessera's mark (brand/logo.svg): two isometric T's, navy and teal. The navy one turns light in
 * the dark theme so the mark reads on both; `onDark` keeps it light for a surface that is dark in
 * either theme.
 */
export function TesseraMark(props: { class: string; onDark?: boolean }) {
  return (
    <svg viewBox="0 0 487 510.3" aria-hidden="true" class={`shrink-0 ${props.class}`}>
      <path
        class={props.onDark ? "fill-[#f8fafc]" : "fill-[#0f172a] dark:fill-[#f8fafc]"}
        d="M243.5 0 358.2 66.2 228 141.4 228 510.3 113 443.9 113 211.9 0 277.1 0 140.6Z"
      />
      <path
        fill="#14b8a6"
        d="M389.2 84.1 487 140.6 487 277.1 374 211.9 374 443.9 259 510.3 259 159.3Z"
      />
    </svg>
  );
}
