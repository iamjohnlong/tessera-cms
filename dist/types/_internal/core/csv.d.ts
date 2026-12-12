/** One CSV cell: formula-escaped, then quoted when it holds a quote, comma or line break. */
export declare function csvCell(value: string | number): string;
/** Undoes `csvCell`'s formula escape on a parsed cell. */
export declare function unescapeCsvFormula(cell: string): string;
