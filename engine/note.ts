// What the engine has to say. The page translates the text and puts the values in.

export interface Note {
  /** With {0}, {1} … for the values. */
  text: string;
  values: (string | number)[];
}

export const note = (text: string, ...values: (string | number)[]): Note => ({ text, values });
