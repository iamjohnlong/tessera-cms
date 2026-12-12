import { Button, DateField, Icon } from "@tessera-cms/ui";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/solid/popover";
import { Show } from "solid-js";
import { t } from "~/i18n";
import type { LibraryFilters } from "./filters";

/** The toolbar's upload date filter: assets uploaded between two days, either end open. */
export function DateFilter(props: { filters: LibraryFilters }) {
  const label = () => {
    const from = props.filters.from();
    const to = props.filters.to();
    if (from && to) return `${from} – ${to}`;
    if (from) return t("dateFilter.since", { from });
    if (to) return t("dateFilter.until", { to });
    return t("common.uploaded");
  };
  const active = () => props.filters.from() !== null || props.filters.to() !== null;
  return (
    <Popover>
      <PopoverTrigger
        data-size="sm"
        class={`shrink-0 ${active() ? "border-brand/40 text-brand" : ""}`}
        aria-label={
          active()
            ? t("dateFilter.uploaded", { label: label() })
            : t("dateFilter.filterByUploadDate")
        }
      >
        <Icon name="calendar" />
        <span>{label()}</span>
      </PopoverTrigger>
      <PopoverContent class="w-64 gap-3 p-3">
        <PopoverTitle class="text-xs font-semibold tracking-wide text-muted uppercase">
          {t("common.uploaded")}
        </PopoverTitle>
        <DateField
          label={t("dateFilter.from")}
          value={props.filters.from()}
          onValueChange={props.filters.setFrom}
        />
        <DateField
          label={t("dateFilter.to")}
          value={props.filters.to()}
          onValueChange={props.filters.setTo}
        />
        <Show when={active()}>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              props.filters.setFrom(null);
              props.filters.setTo(null);
            }}
          >
            {t("common.anyTime")}
          </Button>
        </Show>
      </PopoverContent>
    </Popover>
  );
}
