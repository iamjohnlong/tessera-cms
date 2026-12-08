import { Badge } from "@tessera/ui";
import type { FunctionReturnType } from "convex/server";
import { createSignal } from "solid-js";
import type { api, Id } from "~/lib/convex";

/** Scheduled publishing and releases: what the Studio shows of them, and how. */

export type AgendaItem = FunctionReturnType<typeof api.scheduling.agenda>[number];
export type ReleaseSummary = FunctionReturnType<typeof api.releases.list>[number];
export type ReleaseStatus = ReleaseSummary["status"];
export type ScheduleStatus = Extract<AgendaItem, { kind: "schedule" }>["status"];

/** The person's own time zone: times are entered and shown in it, and stored in UTC. */
export const localTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

const whenFormat = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

/** "Tue, Dec 9, 2:30 PM GMT+1": a scheduled time in the viewer's zone, with the zone. */
export const formatWhen = (time: number) => whenFormat.format(time);
/** "2:30 PM", for a day cell of the calendar. */
export const formatTime = (time: number) => timeFormat.format(time);

/** "Europe/Berlin (GMT+1)": the zone times are entered in. */
export function zoneLabel(): string {
  const offset = new Intl.DateTimeFormat(undefined, { timeZoneName: "shortOffset" })
    .formatToParts(Date.now())
    .find((part) => part.type === "timeZoneName")?.value;
  return offset ? `${localTimeZone} (${offset})` : localTimeZone;
}

type Tone = "neutral" | "success" | "info" | "warning" | "danger";

const SCHEDULE_STATUS: Record<ScheduleStatus, { label: string; tone: Tone }> = {
  pending: { label: "Scheduled", tone: "info" },
  done: { label: "Done", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

const RELEASE_STATUS: Record<ReleaseStatus, { label: string; tone: Tone }> = {
  open: { label: "Open", tone: "neutral" },
  scheduled: { label: "Scheduled", tone: "info" },
  running: { label: "Running", tone: "warning" },
  done: { label: "Done", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  partial: { label: "Partly failed", tone: "warning" },
};

export function ScheduleStatusBadge(props: { status: ScheduleStatus }) {
  return (
    <Badge tone={SCHEDULE_STATUS[props.status].tone}>{SCHEDULE_STATUS[props.status].label}</Badge>
  );
}

export function ReleaseStatusBadge(props: { status: ReleaseStatus }) {
  return (
    <Badge tone={RELEASE_STATUS[props.status].tone}>{RELEASE_STATUS[props.status].label}</Badge>
  );
}

/** Releases that can still take items and be run: not running, not done. */
export const EDITABLE_RELEASE: Record<ReleaseStatus, boolean> = {
  open: true,
  scheduled: true,
  running: false,
  done: false,
  failed: true,
  partial: true,
};

/** "Publish to Published" / "Unpublish from Published", with the chosen locales. */
export function describeAction(
  item: { action: "publish" | "unpublish"; stage: string; locales?: string[] | undefined },
  stageName: (apiId: string) => string,
): string {
  const verb =
    item.action === "publish"
      ? `Publish to ${stageName(item.stage)}`
      : `Unpublish from ${stageName(item.stage)}`;
  return item.locales ? `${verb} · ${item.locales.join(", ")}` : verb;
}

/**
 * Which publishing dialog an entry editor shows: the editor's ⋯ menu asks for one, the editor
 * mounts `EntryPublishingDialogs`, which opens it for its entry.
 */
export type PublishingRequest =
  | { entryId: Id<"entries">; kind: "schedule"; action: "publish" | "unpublish" }
  | { entryId: Id<"entries">; kind: "release" };

export const [publishingRequest, openEntryPublishing] = createSignal<PublishingRequest | null>(
  null,
);
