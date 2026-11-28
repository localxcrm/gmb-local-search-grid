// Vite/Vitest `?raw` imports, used by tests to load fixtures without Node APIs.
declare module '*?raw' {
  const content: string;
  export default content;
}
