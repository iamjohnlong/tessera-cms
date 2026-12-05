export function Spinner(props: { label?: string }) {
  return (
    <div class="flex items-center justify-center gap-2 p-8 text-sm text-muted" role="status">
      <span class="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
      {props.label ?? "Loading…"}
    </div>
  );
}
