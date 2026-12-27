/** 261227：内置三套按需皮肤的静态护栏（只许外观属性、必须作用域化、不改几何）。 */
import { readFileSync } from "node:fs";
import path from "node:path";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const SKINS = ["paper", "night", "proof"] as const;
const ENDS = ["desktop", "mobile"] as const;
const ALLOWED = new Set([
  "accent-color", "backdrop-filter", "-webkit-backdrop-filter", "background", "background-color", "background-image",
  "border-bottom-color", "border-bottom-left-radius", "border-bottom-right-radius", "border-color", "border-left-color",
  "border-radius", "border-right-color", "border-top-color", "border-top-left-radius", "border-top-right-radius",
  "box-shadow", "caret-color", "color", "color-scheme", "fill", "outline-color",
]);

describe("内置皮肤样式资产护栏", () => {
  for (const end of ENDS) for (const id of SKINS) {
    it(`${end}/${id}.css：全部选择器按 data-skin 作用域化且只含外观属性`, () => {
      const file = path.join(ROOT, "public/skins", end, id + ".css");
      const css = readFileSync(file, "utf8");
      const root = postcss.parse(css);
      const scope = `html[data-skin="${id}"][data-theme]`;
      const badSelectors: string[] = [];
      const badProps: string[] = [];
      const badImportant: string[] = [];
      root.walkRules((rule) => {
        if (!rule.selectors.every((sel) => sel.trim().startsWith(scope))) badSelectors.push(rule.selector);
        rule.walkDecls((decl) => {
          if (!decl.prop.startsWith("--") && !ALLOWED.has(decl.prop)) badProps.push(`${rule.selector} { ${decl.prop} }`);
          if (decl.important && !/^--lakex-editor-background-(primary|foreground)$/.test(decl.prop)) badImportant.push(`${rule.selector} { ${decl.prop} }`);
        });
      });
      expect(badSelectors).toEqual([]);
      expect(badProps).toEqual([]);
      expect(badImportant).toEqual([]);
      if (end === "desktop") {
        expect(css).toContain("@layer vendor, legacy, tokens, kit, shell, feature, overlay, skins, a11y;");
        expect(css).toContain("@layer skins {");
      } else {
        expect(css).not.toContain("@layer skins");
      }
    });
  }
});
