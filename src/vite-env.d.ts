/// <reference types="vite/client" />
/// <reference types="koota/vite" />
/// <reference types="@webgpu/types" />

/** For each file of public/assets a mark that changes when the file does. See vite.config.ts. */
declare const __MARKS__: Record<string, string>;
