import { useQuery } from "@tanstack/solid-query";
import { convexQuery } from "@tessera-cms/convex-solid";
import { SelectField } from "@tessera-cms/ui";
import { Loading } from "solid-js";
import { t } from "~/i18n";
import { api } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";

/**
 * Which environment a new API token reads: this one, or an alias it follows through promotions
 * (ENV-02). The value is the alias name, or "" for this environment.
 */
export function TokenAliasField(props: { value: string; onValueChange: (value: string) => void }) {
  const workspace = useWorkspace();
  const overview = useQuery(() =>
    convexQuery(api.environments.overview, { projectId: workspace().project._id }),
  );
  return (
    <Loading>
      <SelectField
        label={t("common.environment")}
        description={t("tokenAliasField.aTokenThatFollowsAnAlias")}
        options={[
          {
            value: "",
            label: `${workspace().environment.displayName} (${workspace().environment.apiId})`,
          },
          ...(overview.data?.aliases ?? []).map((alias) => ({
            value: alias.name,
            label: t("tokenAliasField.followTheAliasNow", {
              name: alias.name,
              environment: alias.environment,
            }),
          })),
        ]}
        value={props.value}
        onValueChange={(value) => props.onValueChange(value ?? "")}
      />
    </Loading>
  );
}
