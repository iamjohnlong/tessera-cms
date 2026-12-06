/**
 * Features that work but aren't ready to show by default. Each is off unless its `VITE_FLAG_*`
 * variable is `true` when the Studio is built or served, e.g. in `apps/studio/.env.local`.
 */
export const flags = {
  /** Editing field values in the entry table's cells. */
  tableCellEditing: import.meta.env.VITE_FLAG_TABLE_CELL_EDITING === "true",
};
