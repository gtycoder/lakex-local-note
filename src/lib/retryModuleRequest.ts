// Older WebViews keep failed imports in their module map until the URL changes.
let requestId = 0;

export async function retryModuleRequest(error: unknown, exportName: string): Promise<unknown> {
  const prefix = "Failed to fetch dynamically imported module: ";
  if (!(error instanceof TypeError) || !error.message.startsWith(prefix)) throw error;
  const url = new URL(error.message.slice(prefix.length), window.location.href);
  if (url.origin !== window.location.origin || !url.pathname.startsWith("/assets/") || !url.pathname.endsWith(".js")) {
    throw error;
  }
  url.searchParams.set("retry", String(++requestId));
  const module = await import(/* @vite-ignore */ url.href);
  if (!module[exportName]) throw error;
  return module[exportName];
}
