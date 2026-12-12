import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { Button, Icon } from "@tessera-cms/ui";
import { toast } from "@ui-sdk/solid/toast";
import { Loading } from "solid-js";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

/** Stars an entry for the signed-in member; starred entries lead the command menu. */
export function FavoriteButton(props: { entryId: Id<"entries"> }) {
  const workspace = useWorkspace();
  const favorites = useQuery(() =>
    convexQuery(api.favorites.list, { environmentId: workspace().environment._id }),
  );
  const toggle = useConvexMutation(api.favorites.toggle);
  const starred = () => favorites.data.includes(props.entryId);
  return (
    <Loading
      fallback={
        <Button variant="ghost" data-icon-only="" disabled aria-label={t("favoriteButton.star")}>
          <Icon name="star" class="size-4" />
        </Button>
      }
    >
      <Button
        variant="ghost"
        data-icon-only=""
        aria-pressed={starred() ? "true" : "false"}
        aria-label={
          starred() ? t("favoriteButton.unstarThisEntry") : t("favoriteButton.starThisEntry")
        }
        title={starred() ? t("favoriteButton.starredItShowsFirstInThe") : t("favoriteButton.star")}
        onClick={() =>
          void toggle({ entryId: props.entryId }).catch((error) =>
            toast(t("favoriteButton.couldntStarTheEntry"), {
              description: toAppError(error).message,
            }),
          )
        }
      >
        <Icon
          name="star"
          filled={starred()}
          class={`size-4 ${starred() ? "text-amber-500" : ""}`}
        />
      </Button>
    </Loading>
  );
}
