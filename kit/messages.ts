// What the parts of the kit say to the user, by the file that says it. All of it is
// translated in words/, beside the words that the page of every program has.
export const MESSAGES = {
  stl: ["This is not an STL file, or it is damaged."],
  zip: ["This file is damaged or of another kind."],
  text: [
    "Lines, for small text",
    "Rounded (Nunito)",
    "Plain (Inter)",
    "Narrow (Oswald)",
    "With serifs (Roboto Slab)",
    "Handwriting (Caveat)",
    "Stencil (Saira Stencil One)",
  ],
  program: ["This browser cannot show 3D (WebGL 2 is missing). Saving files still works."],
  pictures: ["This file is no picture the browser can read."],
  files: ["This file holds no design of this program."],
  saved: [
    "This file holds no design of this program.",
    "This file needs a newer version of this program.",
  ],
  desk: ["This was too much for the browser. A smaller or coarser print may work."],
} as const;
