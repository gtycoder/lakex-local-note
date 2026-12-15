import { createElement, lazy, type ComponentType, type CustomComponentPropsWithRef } from "react";

class ModuleLoadError extends Error {
  constructor(cause: unknown, readonly reset: () => void) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
  }
}

export function prepareModuleRetry(error: unknown): void {
  if (error instanceof ModuleLoadError) error.reset();
}

export function retryableLazy<T extends ComponentType<any>>(
  load: () => Promise<{ default: T }>,
  retryExport?: string,
): ComponentType<CustomComponentPropsWithRef<T>> {
  function create(previousError?: unknown) {
    const component = lazy(async () => {
      try {
        if (retryExport && previousError) {
          const { retryModuleRequest } = await import("./retryModuleRequest");
          return { default: await retryModuleRequest(previousError, retryExport) as T };
        }
        return await load();
      } catch (error) {
        throw new ModuleLoadError(error, () => {
          if (current === component) current = create(retryExport && error instanceof TypeError ? error : undefined);
        });
      }
    });
    return component;
  }
  let current = create();
  return props => createElement(current, props);
}

export function retryableModule<M, K extends Extract<keyof M, string>>(load: () => Promise<M>, name: K) {
  return retryableLazy(() => load().then(module => ({
    default: module[name] as Extract<M[K], ComponentType<any>>,
  })), name);
}
