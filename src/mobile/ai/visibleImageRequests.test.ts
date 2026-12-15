// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { loadVisibleImageRequests } from "./visibleImageRequests";

afterEach(() => vi.unstubAllGlobals());

it("50 个缩略图只调度视口附近的 3 个请求，离屏和关闭会撤销排队", () => {
  let publish: IntersectionObserverCallback = () => undefined;
  const disconnect = vi.fn();
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: IntersectionObserverCallback) { publish = callback; }
    observe() {}
    disconnect = disconnect;
  });
  const root = document.createElement("div");
  const images = Array.from({ length: 50 }, (_, index) => {
    const card = document.createElement("button");
    const image = document.createElement("img");
    image.dataset.previewSrc = `http://127.0.0.1/attachments/${index}.png?w=256`;
    card.append(image);
    root.append(card);
    return image;
  });
  const stop = loadVisibleImageRequests(root);
  const rect = new DOMRect();
  const show = (indices: number[], isIntersecting = true) => publish(indices.map(i => ({
    target: images[i].parentElement!,
    isIntersecting,
    intersectionRatio: isIntersecting ? 1 : 0,
    boundingClientRect: rect,
    intersectionRect: rect,
    rootBounds: rect,
    time: 0,
  })), {} as IntersectionObserver);

  show([0, 1, 2, 3, 4, 5]);
  expect(images.filter(image => image.hasAttribute("src"))).toEqual(images.slice(0, 3));
  show([3], false);
  images[0].dispatchEvent(new Event("load"));
  expect(images[3].hasAttribute("src")).toBe(false);
  expect(images[4].getAttribute("src")).toContain("?w=256");
  stop();
  expect(disconnect).toHaveBeenCalledOnce();
  images[1].dispatchEvent(new Event("load"));
  show([5, 30]);
  expect(images.some(image => image.hasAttribute("src"))).toBe(false);
});
