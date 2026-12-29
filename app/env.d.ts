/// <reference types="vite/client" />

/** The version of the program, put in by vite.config.ts. */
declare const VERSION: string;
/** The names of the AI's files, put in by vite.config.ts. */
declare const AI_FILES: Readonly<Record<"depth" | "encoder" | "decoder" | "runtime", string>>;
