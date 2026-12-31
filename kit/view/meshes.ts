// Points and faces on the graphics card.

export interface Mesh {
  array: WebGLVertexArrayObject;
  buffers: WebGLBuffer[];
  /** How many corners are drawn. */
  count: number;
}

/**
 * Puts places on the card, x, y and z each, for the attribute with the number 0: give
 * `program` its name first. With an index the corners are drawn in its order. `ups` says
 * where the surface looks at each, for the attribute with the number 1, see `Ready`.
 */
export function upload(
  gl: WebGL2RenderingContext,
  places: Float32Array,
  index?: Uint32Array,
  ups?: Int16Array,
): Mesh {
  const array = gl.createVertexArray();
  gl.bindVertexArray(array);
  const buffers = [gl.createBuffer()];
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers[0] ?? null);
  gl.bufferData(gl.ARRAY_BUFFER, places, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  if (ups) {
    const buffer = gl.createBuffer();
    buffers.push(buffer);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, ups, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.SHORT, true, 0, 0);
  }
  if (index) {
    const buffer = gl.createBuffer();
    buffers.push(buffer);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
  }
  gl.bindVertexArray(null);
  return { array, buffers, count: index ? index.length : places.length / 3 };
}

/** Frees what `upload` took. */
export function discard(gl: WebGL2RenderingContext, mesh: Mesh): void {
  gl.deleteVertexArray(mesh.array);
  for (const buffer of mesh.buffers) gl.deleteBuffer(buffer);
}

/**
 * Makes the canvas as fine as it is shown, at most twice as fine as the page; undefined
 * when it is not shown at all, and nothing has to be drawn.
 */
export function fitted(canvas: HTMLCanvasElement): [width: number, height: number] | undefined {
  const fine = Math.min(2, devicePixelRatio);
  const width = Math.round(canvas.clientWidth * fine);
  const height = Math.round(canvas.clientHeight * fine);
  if (width === 0 || height === 0) return undefined;
  // Setting a size empties the canvas, even when it is the same.
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
  return [width, height];
}

/** An empty picture of that size; false when there is nothing to draw. */
export function cleared(gl: WebGL2RenderingContext, canvas: HTMLCanvasElement): boolean {
  const size = fitted(canvas);
  if (!size) return false;
  gl.viewport(0, 0, ...size);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  return true;
}
