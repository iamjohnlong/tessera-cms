import type { FunctionReturnType } from "convex/server";
import { type Accessor, createContext, useContext } from "solid-js";
import type { api } from "./convex";

export type Workspace = FunctionReturnType<typeof api.projects.workspace>;

/** The open project, environment and schema; reading it suspends until the layout's query lands. */
export const WorkspaceContext = createContext<Accessor<Workspace>>();

export function useWorkspace(): Accessor<Workspace> {
  const workspace = useContext(WorkspaceContext);
  if (!workspace) throw new Error("useWorkspace must be used inside a project route");
  return workspace;
}
