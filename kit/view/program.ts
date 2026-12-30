// Helpers for a view drawn with WebGL 2.

/** Draws on a canvas in 3D; an error for the user where the browser cannot. */
export function webgl(canvas: HTMLCanvasElement): WebGL2RenderingContext {
  const gl = canvas.getContext("webgl2", { antialias: true });
  if (!gl)
    throw new Error("This browser cannot show 3D (WebGL 2 is missing). Saving files still works.");
  return gl;
}

/** Compiles two shaders into a program; `places` fixes the numbers of its attributes. */
export function program(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
  places: readonly string[] = [],
): WebGLProgram {
  const made = gl.createProgram();
  const shaders = (
    [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const
  ).map(([kind, text]) => {
    const shader = gl.createShader(kind);
    if (!shader) throw new Error("no shader");
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(made, shader);
    return shader;
  });
  places.forEach((name, i) => {
    gl.bindAttribLocation(made, i, name);
  });
  gl.linkProgram(made);
  if (!gl.getProgramParameter(made, gl.LINK_STATUS) && !gl.isContextLost())
    throw new Error(
      [gl.getProgramInfoLog(made), ...shaders.map((s) => gl.getShaderInfoLog(s))]
        .filter(Boolean)
        .join("\n") || "the shaders do not link",
    );
  // The program keeps them for as long as it needs them.
  for (const shader of shaders) gl.deleteShader(shader);
  return made;
}

/**
 * The system can take the graphics card away, after sleep for example. The browser
 * gives it back only to a page that asks for it; everything on it is gone then, and
 * `again` has to make and draw it anew.
 */
export function survivesLoss(canvas: HTMLCanvasElement, again: () => void): void {
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
  });
  canvas.addEventListener("webglcontextrestored", again);
}
