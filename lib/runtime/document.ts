export type RuntimeSource = { html: string; css: string; js: string };

export function createRuntimeDocument(source: RuntimeSource): string {
  const css = source.css.replace(/<\\/style/gi, "<\\\\/style");
  const js = source.js.replace(/<\\/script/gi, "<\\\\/script");
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body>${source.html}<script>${js}</script></body></html>`;
}
