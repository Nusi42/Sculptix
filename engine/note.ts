// What the engine has to say. The page translates the text and puts the values in.

/** A length is said in the unit of the page. */
export type Value = string | number | { mm: number };
export interface Note {
  /** With {0}, {1} … for the values. */
  text: string;
  values: Value[];
}

export const note = (text: string, ...values: Value[]): Note => ({ text, values });
