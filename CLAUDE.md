# Sculptix: working rules

Turns pictures into reliefs to 3D print, in one HTML file. `engine/` turns a
picture and a design into heights, colours, solids and files and knows nothing
of the page; `app/` is the page. What is computed and how is described in
`docs/how-it-works.md`, what a user sees in `README.md`.

- **The AI files are the exception**: only the website loads them, from beside
  the page. `npm run models` fetches them once for the build.
- **The map is the other exception**: `app/map.ts` loads tiles, heights, roofs and places from
  the services named there, only after somebody opens it. Pictures are never sent.

The rules shared with sister programs:

@kit/docs/working-rules.md
