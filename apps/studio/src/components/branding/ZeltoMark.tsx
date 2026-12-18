/**
 * Zelto's mark (brand/logo.svg): a Z split into two halves, navy and teal. The navy half turns
 * light in the dark theme so the mark reads on both; `onDark` keeps it light for a surface that is
 * dark in either theme.
 */
export function ZeltoMark(props: { class: string; onDark?: boolean }) {
  return (
    <svg viewBox="0 0 247 247" aria-hidden="true" class={`shrink-0 ${props.class}`}>
      <path
        class={props.onDark ? "fill-[#f8fafc]" : "fill-[#0f172a] dark:fill-[#f8fafc]"}
        d="M58 0H226L0 226V145L87 58H0Z"
      />
      <path fill="#14b8a6" d="M189 247H21L247 21V102L160 189H247Z" />
    </svg>
  );
}
