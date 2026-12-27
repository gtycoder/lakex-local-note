import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALLOWED_SKIN_TOKENS, SKIN_PACK_BUNDLE_FORMAT, SKIN_PACK_BUNDLE_MAX_BYTES, SKIN_PACK_BUNDLE_MAX_PACKS,
  SKIN_PACK_BUNDLE_VERSION, SKIN_PACK_MAX_BYTES, compileSkinPackCss, isValidSkinColor, parseSkinPackBundleJson,
  parseSkinPackJson, serializeSkinPackBundle, skinPackFromDesign, validateSkinPack, validateSkinPackBundle, type SkinPackV1,
} from "./skinPackSchema";
import { LAKE_THEMES, isSkinPackId, isThemeSelectableId } from "./themes";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const EXAMPLE_TEXT = readFileSync(path.join(ROOT, "docs/skins/amber-dusk.lakex-skin.json"), "utf8");
const example = (): Record<string, any> => JSON.parse(EXAMPLE_TEXT);
function errorsOf(mutator: (p: Record<string, any>) => void): string[] {
  const pack = example();
  mutator(pack);
  const result = validateSkinPack(pack);
  return result.ok ? [] : result.errors;
}

describe("皮肤包 v1 schema：合法输入", () => {
  it("docs 示例文件可解析并通过校验", () => {
    const result = parseSkinPackJson(EXAMPLE_TEXT);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.pack.id).toBe("amber-dusk");
      expect(result.pack.base).toBe("night");
      expect(result.pack.css).toContain("box-shadow");
    }
  });

  it("base 可以是 7 套内置之一；id 与内置不冲突", () => {
    for (const theme of LAKE_THEMES) {
      const pack = example();
      pack.base = theme.id;
      expect(validateSkinPack(pack).ok, theme.id).toBe(true);
      expect(isSkinPackId(theme.id)).toBe(false);
    }
    for (const id of ["light", "dark", "warm", "chat", "paper", "night", "proof"]) {
      expect(errorsOf((p) => { p.id = id; }).join("\n")).toContain("id 必须是");
    }
  });

  it("合法 slug / 选择器形状", () => {
    expect(isSkinPackId("amber-dusk")).toBe(true);
    expect(isSkinPackId("my-skin-2")).toBe(true);
    expect(isThemeSelectableId("amber-dusk")).toBe(true);
    for (const bad of ["ab", "A-skin", "-skin", "skin-", "skin_pack", "skin pack", "1skin", "a".repeat(33), "light", ""]) {
      expect(isSkinPackId(bad), bad).toBe(false);
    }
  });

  it("颜色值校验：hex/rgb/hsl/transparent 可用，url/var/关键字拒绝", () => {
    for (const ok of ["#abc", "#abcd", "#aabbcc", "#aabbccdd", "rgb(1, 2, 3)", "rgba(1 2 3 / 50%)", "hsl(220 30% 40%)", "transparent"]) {
      expect(isValidSkinColor(ok), ok).toBe(true);
    }
    for (const bad of ["red", "#12", "#12345", "url(https://example.com/a.png)", "var(--lake-accent)", "rgb(1,2,3);position:fixed", "expression(1)", ""]) {
      expect(isValidSkinColor(bad), bad).toBe(false);
    }
  });

  it("tokens 支持颜色/圆角/阴影三类白名单", () => {
    for (const [name, kind] of Object.entries(ALLOWED_SKIN_TOKENS)) {
      const pack = example();
      pack.tokens = { [name]: kind === "color" ? "#123456" : kind === "radius" ? "12px" : "0 2px 6px rgba(0,0,0,.2)" };
      expect(validateSkinPack(pack).ok, name + ":" + kind).toBe(true);
    }
  });

  it("仅 css 规则、无 tokens 也可成立", () => {
    const pack = example();
    pack.tokens = {};
    pack.css = ".ln-btn { background-color: #123456; border-radius: 8px; } .mb-empty { color: var(--lake-text-2); }";
    expect(validateSkinPack(pack).ok).toBe(true);
  });
});

describe("皮肤包 v1 schema：拒绝非法输入", () => {
  it("format / version / 顶层字段 / 空包", () => {
    expect(errorsOf((p) => { p.format = "other"; })[0]).toContain("format");
    expect(errorsOf((p) => { p.version = 2; })[0]).toContain("version");
    expect(errorsOf((p) => { p.script = "alert(1)"; }).join("")).toContain("未知字段：script");
    expect(errorsOf((p) => { p.tokens = {}; delete p.css; }).join("")).toContain("至少需要");
    const notObject = validateSkinPack("x");
    expect(notObject.ok).toBe(false);
  });

  it("id / name / base / preview 校验", () => {
    expect(errorsOf((p) => { p.id = "x"; }).join("")).toContain("id 必须是");
    expect(errorsOf((p) => { p.name = "   "; }).join("")).toContain("name");
    expect(errorsOf((p) => { p.name = "x".repeat(41); }).join("")).toContain("name");
    expect(errorsOf((p) => { p.name = "a\nb"; }).join("")).toContain("name");
    expect(errorsOf((p) => { p.base = "solarized"; }).join("")).toContain("base");
    expect(errorsOf((p) => { p.preview.bg = "url(x)"; }).join("")).toContain("preview.bg");
    expect(errorsOf((p) => { p.preview.extra = "#fff"; }).join("")).toContain("preview 未知字段");
    expect(errorsOf((p) => { delete p.preview.text; }).join("")).toContain("preview.text");
    expect(errorsOf((p) => { p.preview.bg = "transparent"; }).join("")).toContain("preview.bg");
  });

  it("tokens / preview 类型与值校验", () => {
    expect(errorsOf((p) => { p.tokens = []; }).join("")).toContain("tokens");
    expect(errorsOf((p) => { p.tokens["--lake-nope"] = "#fff"; }).join("")).toContain("白名单");
    expect(errorsOf((p) => { p.tokens["--lake-accent"] = "url(x)"; }).join("")).toContain("--lake-accent");
    expect(errorsOf((p) => { p.tokens["--lake-ctl-rad"] = "position:fixed"; }).join("")).toContain("圆角");
    expect(errorsOf((p) => { p.tokens["--lake-ctl-rad"] = "1000px"; }).join("")).toContain("圆角");
    expect(errorsOf((p) => { p.tokens["--lake-shadow-card"] = "0 2px 4px url(x)"; }).join("")).toContain("--lake-shadow-card");
    expect(errorsOf((p) => { p.tokens["--lake-text-1"] = 123; }).join("")).toContain("必须是字符串");
    expect(errorsOf((p) => { p.tokens = Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`--x-${i}`, "#fff"])); }).join("")).toContain("最多");
  });

  it("css 安全边界：拒绝外链/脚本/表达式/转义/!important/@ 规则", () => {
    const badCss = [
      "@import url(https://evil.example/x.css);",
      "@media (min-width: 1px) { .ln-btn { color: #fff; } }",
      ".ln-btn { background-image: url(https://evil.example/x.png); }",
      ".ln-btn { background-image: image-set(url(x.png) 1x); }",
      ".ln-btn { color: expression(alert(1)); }",
      ".ln-btn { behavior: url(x.htc); }",
      ".ln-btn { color: #fff !important; }",
      ".ln-btn { color: #fff; } .x { color: red; } \\65 xpression(1)",
      ":root { --lake-accent: #fff; }",
      ".ln-btn { --lake-accent: #fff; }",
      ".ln-btn { background-image: var(--lake-accent); filter: blur(2px); }",
      ".ln-btn { background: linear-gradient(#fff, #000); background-image: cross-fade(url(x), #fff); }",
      ".ln-btn { background: env(safe-area-inset-top); }",
      ".ln-btn { background-image: paint(evil); }",
      ".ln-btn { color: javascript:alert(1); }",
      ".ln-btn { box-shadow: 0 2px 4px rgba(0,0,0,.2); content: 'x'; }",
    ];
    for (const css of badCss) {
      const errors = errorsOf((p) => { p.css = css; });
      expect(errors.length, css).toBeGreaterThan(0);
    }
  });

  it("css 安全边界：拒绝任何会改版式/排版/动效的属性", () => {
    for (const prop of ["display: none", "position: fixed", "top: 0", "inset: 0", "width: 999px", "height: 0", "margin: 0", "padding: 0", "gap: 0", "font-size: 20px", "font-family: serif", "line-height: 1", "letter-spacing: 1px", "z-index: 9999", "transform: scale(2)", "transition: all 1s", "animation: spin 1s", "overflow: hidden", "pointer-events: none", "cursor: none"]) {
      const errors = errorsOf((p) => { p.css = `.ln-btn { ${prop}; }`; });
      expect(errors.length, prop).toBeGreaterThan(0);
    }
  });

  it("css 允许覆盖按钮/输入/菜单/标签/卡片/空态的视觉属性", () => {
    const pack = example();
    pack.css = [
      ".ln-btn, .mb-btn { background: var(--lake-bg-raised); background-color: #112233; background-image: linear-gradient(180deg, rgba(0,0,0,.2), transparent); color: #fff; border-color: var(--lake-accent); border-radius: 10px; box-shadow: 0 2px 8px rgba(0,0,0,.25); }",
      ".ln-btn:hover, .ln-btn:focus-visible { background-color: #223344; outline: 2px solid var(--lake-accent); outline-offset: 2px; }",
      ".ln-btn:disabled { color: #8899aa; }",
      ".ln-text-field, .mb-input { background-color: #101010; color: #fafafa; border-color: #333; caret-color: var(--lake-accent); accent-color: #ff8800; }",
      ".ln-text-field:focus, .mb-input:focus-within { box-shadow: 0 0 0 3px var(--lake-focus-halo); }",
      ".ln-menu__item:hover, .ln-menu__item.is-selected { background-color: #222; color: #fff; }",
      ".ln-chip, .mb-chip, .mb-tag { background-color: #333; color: #fff; border-color: #444; }",
      ".config-section, .mb-set-section { background-color: #121212; border-color: #333; box-shadow: 0 1px 4px rgba(0,0,0,.3); }",
      ".ln-empty, .mb-empty { color: var(--lake-text-3); background-color: transparent; }",
      ".ln-scroll { scrollbar-color: var(--lake-scrollbar-thumb) transparent; }",
    ].join("\n");
    const result = validateSkinPack(pack);
    expect(result.ok, result.ok ? "" : result.errors.join("; ")).toBe(true);
  });

  it("CSS 大小/规则数/未闭合与 selector 注入拒绝", () => {
    expect(errorsOf((p) => { p.css = ".ln-btn { color: #fff; }".repeat(2000); }).join("")).toContain("上限");
    expect(errorsOf((p) => { p.css = ".ln-btn { color: #fff;"; }).join("")).toContain("闭合");
    expect(errorsOf((p) => { p.css = ".ln-btn, { color: #fff; }"; }).join("")).toContain("空项");
    expect(errorsOf((p) => { p.css = ".ln-btn } body { color: #fff; }"; }).join("")).toContain("选择器");
    expect(errorsOf((p) => { p.css = ".ln-btn { color: #fff; } <script>alert(1)</script>"; }).join("")).toContain("标签");
  });
});

describe("编译与表单设计器", () => {
  it("compileSkinPackCss 统一加作用域，并剥掉注释", () => {
    const pack = example();
    pack.css = "/* comment */ .ln-btn, .mb-btn { color: var(--lake-text-1); border-radius: 6px; }";
    const parsed = validateSkinPack(pack);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const css = compileSkinPackCss(parsed.pack);
    expect(css).toContain("html[data-custom-skin=\"amber-dusk\"][data-theme] {");
    expect(css).toContain("--lake-bg-canvas: #1b1714;");
    expect(css).toContain("html[data-custom-skin=\"amber-dusk\"][data-theme] .ln-btn");
    expect(css).toContain("html[data-custom-skin=\"amber-dusk\"][data-theme] .mb-btn");
    expect(css).not.toContain("/*");
    expect(css).not.toContain("url(");
    const lines = css.split("\n").filter((line) => line.includes("{"));
    for (const line of lines) expect(line.trim().startsWith("html[data-custom-skin=\"amber-dusk\"][data-theme]")).toBe(true);
  });

  it("compileSkinPackCss 对未校验的非法 css 抛错", () => {
    const pack = example() as SkinPackV1;
    pack.css = ".ln-btn { position: fixed; }";
    expect(() => compileSkinPackCss(pack)).toThrow();
  });

  it("parseSkinPackJson 拒绝非法 JSON 与超过大小上限的文件", () => {
    expect(parseSkinPackJson("{").ok).toBe(false);
    expect(parseSkinPackJson("   ").ok).toBe(false);
    const huge = JSON.stringify({ ...example(), pad: "x".repeat(SKIN_PACK_MAX_BYTES) });
    const result = parseSkinPackJson(huge);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join("")).toContain("过大");
  });

  it("skinPackFromDesign 生成可校验的 v1 包，并按主色明暗选择按钮文字", () => {
    const base = { id: " my-skin ", name: " 我的皮肤 ", base: "dark", accent: "#e8b574", canvas: "#1b1714", surface: "#26201b", text: "#f3e9dc", controlRadius: 10, cardRadius: 14 };
    const built = validateSkinPack(skinPackFromDesign(base));
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.pack.id).toBe("my-skin");
      expect(built.pack.name).toBe("我的皮肤");
      expect(built.pack.preview).toEqual({ bg: "#1b1714", panel: "#26201b", accent: "#e8b574", text: "#f3e9dc" });
      expect(built.pack.tokens["--lake-text-on-accent"]).toBe("#111111");
      expect(built.pack.tokens["--lake-ctl-rad"]).toBe("10px");
      expect(built.pack.tokens["--lake-radius-card"]).toBe("14px");
      expect(built.pack.tokens["--mb-radius-card"]).toBe("14px");
      expect(compileSkinPackCss(built.pack)).toContain("--lake-bg-canvas: #1b1714;");
    }
    const lightBtn = validateSkinPack(skinPackFromDesign({ ...base, accent: "#5b6f96" }));
    expect(lightBtn.ok && lightBtn.pack.tokens["--lake-text-on-accent"]).toBe("#ffffff");
    const bad = validateSkinPack(skinPackFromDesign({ ...base, id: "light", accent: "url(x)" }));
    expect(bad.ok).toBe(false);
  });
});

describe("皮肤包合集 v1（批量备份/迁移）", () => {
  const second = (): Record<string, any> => ({ ...example(), id: "paper-mint", name: "纸白薄荷", base: "paper" });

  it("serialize/parse 合集：保留单包原样格式、顺序与全部字段", () => {
    const result = validateSkinPackBundle({ format: SKIN_PACK_BUNDLE_FORMAT, version: SKIN_PACK_BUNDLE_VERSION, packs: [example(), second()] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.packs.map((pack) => pack.id)).toEqual(["amber-dusk", "paper-mint"]);
    const text = serializeSkinPackBundle(result.packs);
    const parsed = parseSkinPackBundleJson(text);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.packs).toEqual(result.packs);
    const raw = JSON.parse(text);
    expect(raw.format).toBe("lakex-skin-bundle");
    expect(raw.version).toBe(1);
    expect(raw.packs[0]).toEqual(example());
  });

  it("重复 id 同单包语义：后者覆盖前者并移到末尾", () => {
    const updated = { ...example(), name: "琥珀暮色 改" };
    const bundle = { format: SKIN_PACK_BUNDLE_FORMAT, version: 1, packs: [updated, second(), example()] };
    const result = validateSkinPackBundle(bundle);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.packs.map((pack) => pack.id)).toEqual(["paper-mint", "amber-dusk"]);
    expect(result.packs[1].name).toBe("琥珀暮色");
  });

  it("拒绝错误格式/版本/未知字段/空 packs/超量/非数组", () => {
    const good = { format: SKIN_PACK_BUNDLE_FORMAT, version: 1, packs: [example()] };
    const errorsOfBundle = (bundle: unknown): string => {
      const result = validateSkinPackBundle(bundle);
      return result.ok ? "" : result.errors.join("\n");
    };
    expect(errorsOfBundle({ ...good, format: "lakex-skin" })).toContain("format");
    expect(errorsOfBundle({ ...good, version: 2 })).toContain("version");
    expect(errorsOfBundle({ ...good, extra: true })).toContain("合集未知字段：extra");
    expect(errorsOfBundle({ ...good, packs: [] })).toContain("至少包含 1 套");
    expect(errorsOfBundle({ ...good, packs: "nope" })).toContain("packs 必须是");
    expect(errorsOfBundle([])).toContain("必须是一个 JSON 对象");
    const tooMany = Array.from({ length: SKIN_PACK_BUNDLE_MAX_PACKS + 1 }, () => example());
    expect(errorsOfBundle({ ...good, packs: tooMany })).toContain(`最多包含 ${SKIN_PACK_BUNDLE_MAX_PACKS} 套`);
  });

  it("任意一包非法则整体失败并带序号；单包格式仍保持独立", () => {
    const bundle = { format: SKIN_PACK_BUNDLE_FORMAT, version: 1, packs: [example(), { ...second(), id: "light" }] };
    const result = validateSkinPackBundle(bundle);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join("\n")).toContain("第 2 套");
      expect(result.errors.join("\n")).toContain("id 必须是");
    }
    expect(parseSkinPackJson(serializeSkinPackBundle([example() as SkinPackV1])).ok).toBe(false);
    expect(parseSkinPackBundleJson(EXAMPLE_TEXT).ok).toBe(false);
  });

  it("parse 合集按字节上限拒绝；非法 JSON 与空内容有明确报错", () => {
    expect(parseSkinPackBundleJson("").ok).toBe(false);
    expect(parseSkinPackBundleJson("{").ok).toBe(false);
    const huge = JSON.stringify({ format: SKIN_PACK_BUNDLE_FORMAT, version: 1, packs: [example()], pad: "x".repeat(SKIN_PACK_BUNDLE_MAX_BYTES) });
    const result = parseSkinPackBundleJson(huge);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join("")).toContain("过大");
  });

  it("低对比度只是提示，不进入 schema 校验错误", () => {
    const lowContrast = example();
    lowContrast.preview = { bg: "#ffffff", panel: "#ffffff", accent: "#ffff00", text: "#dddddd" };
    expect(validateSkinPack(lowContrast).ok).toBe(true);
  });
});
