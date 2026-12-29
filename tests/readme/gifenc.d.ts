/** The part of `gifenc` (MIT, no types of its own) that the recorder uses. */
declare module "gifenc" {
  type Palette = number[][];
  interface Encoder {
    writeFrame(
      index: Uint8Array,
      width: number,
      height: number,
      options: {
        palette: Palette;
        delay: number;
        transparent: boolean;
        transparentIndex: number;
        dispose: number;
      },
    ): void;
    finish(): void;
    bytes(): Uint8Array;
  }
  const gifenc: {
    GIFEncoder: () => Encoder;
    quantize: (rgba: Uint8Array, colours: number, options: { format: "rgb565" }) => Palette;
    applyPalette: (rgba: Uint8Array, palette: Palette, format: "rgb565") => Uint8Array;
  };
  export default gifenc;
}
