/**
 * 自定义皮肤包 v1（.lakex-skin.json）—— 纯声明式 JSON 的校验 + 受限 CSS 编译。
 *
 * 安全边界（261227）：
 *   · 不执行 JS、不联网：格式里没有脚本字段；css 只能是受支持属性白名单内的声明；
 *   · 拒绝 @ 规则（@import/@media/…）、url()/image-set()/expression()/javascript:/behavior/-moz-binding、
 *     反斜杠转义、!important、任意几何/版式属性（display/position/padding/margin/font-size/width/height/…）；
 *   · tokens 只允许 ALLOWED_SKIN_TOKENS 里的 CSS 自定义属性；颜色/圆角/阴影值按类型严格校验；
 *   · css 选择器只允许本页局部选择器，编译时统一加上 `html[data-custom-skin="<id>"][data-theme]` 前缀；
 *   · 校验通过后编译为静态 CSS 文本（compileSkinPackCss），运行时只注入 <style>，不再拼接不可信输入。
 */
import { isLakeThemeId, isSkinPackId, type LakeThemeId, type SkinPackId } from "./themes";

export const SKIN_PACK_FORMAT = "lakex-skin";
export const SKIN_PACK_VERSION = 1;
/** 单个皮肤包 JSON / .lakex-skin.json 文件大小上限（UTF-8 字节）。 */
export const SKIN_PACK_MAX_BYTES = 24 * 1024;
export const SKIN_PACK_MAX_NAME = 40;
export const SKIN_PACK_MAX_TOKENS = 64;
export const SKIN_PACK_MAX_CSS_CHARS = 12 * 1024;
/** 本机最多同时安装的自定义皮肤包数量上限。 */
export const SKIN_PACK_MAX_INSTALLED = 24;
/** 批量备份/迁移的皮肤包合集格式（version 1；packs 内仍是原有单包 v1，格式完全兼容）。 */
export const SKIN_PACK_BUNDLE_FORMAT = "lakex-skin-bundle";
export const SKIN_PACK_BUNDLE_VERSION = 1;
export const SKIN_PACK_BUNDLE_MAX_PACKS = SKIN_PACK_MAX_INSTALLED;
/** 合集 UTF-8 字节上限：24 套单包上限 + JSON 封装余量。 */
export const SKIN_PACK_BUNDLE_MAX_BYTES = 640 * 1024;

export type SkinPackTokenKind = "color" | "radius" | "shadow";
export interface SkinPackPreview { bg: string; panel: string; accent: string; text: string; }
export interface SkinPackV1 {
  format: typeof SKIN_PACK_FORMAT;
  version: typeof SKIN_PACK_VERSION;
  id: SkinPackId;
  name: string;
  base: LakeThemeId;
  preview: SkinPackPreview;
  tokens: Record<string, string>;
  /** 可选受限 CSS：局部选择器，只允许视觉属性（安装时自动加皮肤作用域）。 */
  css?: string;
}
export interface SkinPackBundleV1 {
  format: typeof SKIN_PACK_BUNDLE_FORMAT;
  version: typeof SKIN_PACK_BUNDLE_VERSION;
  packs: SkinPackV1[];
}
export type SkinPackValidationResult = { ok: true; pack: SkinPackV1 } | { ok: false; errors: string[] };
export type SkinPackBundleValidationResult = { ok: true; packs: SkinPackV1[] } | { ok: false; errors: string[] };

/** 允许皮肤包覆盖的 CSS 自定义属性（颜色 / 圆角 / 阴影；两端共用，含移动端几何令牌）。 */
export const ALLOWED_SKIN_TOKENS: Readonly<Record<string, SkinPackTokenKind>> = Object.freeze({
  // 表面
  "--lake-bg-window": "color", "--lake-bg-panel": "color", "--lake-bg-canvas": "color", "--lake-bg-block": "color",
  "--lake-bg-raised": "color", "--lake-bg-sunken": "color", "--lake-bg-subtle": "color", "--lake-bg-hover": "color",
  "--lake-bg-press": "color", "--lake-bg-selected": "color", "--lake-bg-selected-hover": "color", "--lake-bg-launch": "color",
  "--lake-quick-tag-bg": "color", "--lake-scrim": "color",
  // 文字
  "--lake-text-1": "color", "--lake-text-2": "color", "--lake-text-3": "color", "--lake-text-4": "color",
  "--lake-text-on-accent": "color", "--lake-fg-selected": "color",
  // 边线
  "--lake-border-1": "color", "--lake-border-2": "color", "--lake-border-strong": "color",
  // 主色 / 焦点 / 状态
  "--lake-accent": "color", "--lake-accent-ink": "color", "--lake-accent-ink-hover": "color", "--lake-accent-ink-press": "color",
  "--lake-accent-tint": "color", "--lake-accent-text": "color", "--lake-focus-halo": "color",
  "--lake-status-ok": "color", "--lake-status-ok-soft": "color", "--lake-status-pending": "color", "--lake-status-pending-soft": "color",
  "--lake-status-error": "color", "--lake-status-error-soft": "color", "--lake-status-sync": "color", "--lake-status-sync-soft": "color",
  "--lake-cloud-upload": "color", "--lake-cloud-download": "color", "--lake-rating-star": "color",
  "--lake-scrollbar-thumb": "color", "--lake-scrollbar-thumb-hover": "color",
  // 圆角（--lake-radius-* / --lake-ctl-rad* 两端；--mb-radius* 移动端）
  "--lake-radius-2xs": "radius", "--lake-radius-xs": "radius", "--lake-radius-sm": "radius", "--lake-radius-md": "radius",
  "--lake-radius-card": "radius", "--lake-radius-lg": "radius", "--lake-radius-xl": "radius", "--lake-radius-pill": "radius",
  "--lake-ctl-rad": "radius", "--lake-ctl-rad-sm": "radius", "--mb-radius": "radius", "--mb-radius-card": "radius", "--mb-radius-sm": "radius",
  // 阴影
  "--lake-shadow-card": "shadow", "--lake-shadow-popover": "shadow", "--lake-shadow-dialog": "shadow", "--lake-shadow-knob": "shadow",
});

/** 受限 css 允许声明的属性：颜色 / 表面 / 边线颜色 / 圆角 / 阴影 / 焦点轮廓 / 状态视觉。 */
const COLOR_PROPS = new Set([
  "color", "border-color", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color",
  "outline-color", "caret-color", "accent-color", "fill", "stroke", "text-decoration-color", "text-emphasis-color",
  "column-rule-color", "-webkit-text-fill-color",
]);
const BACKGROUND_COLOR_PROPS = new Set(["background-color"]);
const BACKGROUND_PROPS = new Set(["background", "background-image"]);
const SHADOW_PROPS = new Set(["box-shadow", "text-shadow"]);
const RADIUS_PROPS = new Set([
  "border-radius", "border-top-left-radius", "border-top-right-radius", "border-bottom-left-radius", "border-bottom-right-radius",
]);
const SIMPLE_PROPS = new Set(["outline", "outline-offset", "color-scheme", "scrollbar-color"]);
const ALLOWED_CSS_PROPS = new Set([...COLOR_PROPS, ...BACKGROUND_COLOR_PROPS, ...BACKGROUND_PROPS, ...SHADOW_PROPS, ...RADIUS_PROPS, ...SIMPLE_PROPS]);
const SAFE_BG_FUNCTIONS = new Set([
  "linear-gradient", "radial-gradient", "conic-gradient", "repeating-linear-gradient", "repeating-radial-gradient",
  "repeating-conic-gradient", "rgb", "rgba", "hsl", "hsla", "var",
]);
const HEX_COLOR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const FUNC_COLOR = /^(?:rgb|rgba|hsl|hsla)\([0-9a-z.%+\-/,\s]+\)$/i;
const RADIUS_LENGTH = /^(?:0|(?:\d{1,3}(?:\.\d+)?|\.\d+)(?:px|rem|em)|(?:100|[1-9]?\d(?:\.\d+)?|\.\d+)%)$/i;
const SHADOW_LENGTH = /^(?:0|-?(?:\d{1,3}(?:\.\d+)?|\.\d+)(?:px|rem|em))$/i;
const SELECTOR_CHARS = /^[A-Za-z0-9_\-.#*:\[\]="'~>+(),\s]+$/;
const UNSAFE_VALUE = /[@\\<>{};!`"'$]|url\s*\(|expression\s*\(|javascript:|vbscript:|behavior\s*:|moz-binding|image-set\s*\(|element\s*\(|cross-fade\s*\(|attr\s*\(|env\s*\(/i;

/** 颜色字面量（hex 3/4/6/8 位、rgb/rgba/hsl/hsla、transparent）。 */
export function isValidSkinColor(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const v = value.trim();
  return HEX_COLOR.test(v) || FUNC_COLOR.test(v) || /^transparent$/i.test(v);
}

function isConcreteColor(value: unknown): value is string {
  return isValidSkinColor(value) && !/^transparent$/i.test(String(value).trim());
}
function balanced(input: string, open = "(", close = ")"): boolean {
  let depth = 0;
  for (const ch of input) {
    if (ch === open) depth += 1;
    else if (ch === close) { depth -= 1; if (depth < 0) return false; }
  }
  return depth === 0;
}

function splitTopLevel(input: string, separator: string): string[] {
  const out: string[] = [];
  let buf = "";
  let paren = 0;
  let bracket = 0;
  let quote = "";
  for (const ch of input) {
    if (quote) { buf += ch; if (ch === quote) quote = ""; continue; }
    if (/["']/.test(ch)) { quote = ch; buf += ch; continue; }
    if (ch === "(") paren += 1;
    else if (ch === ")") paren -= 1;
    else if (ch === "[") bracket += 1;
    else if (ch === "]") bracket -= 1;
    if (ch === separator && paren === 0 && bracket === 0) { out.push(buf); buf = ""; continue; }
    buf += ch;
  }
  out.push(buf);
  return out;
}

function splitSpacesTopLevel(input: string): string[] {
  const out: string[] = [];
  let buf = "";
  let paren = 0;
  for (const ch of input) {
    if (ch === "(") paren += 1;
    else if (ch === ")") paren -= 1;
    if (/\s/.test(ch) && paren === 0) { if (buf) { out.push(buf); buf = ""; } continue; }
    buf += ch;
  }
  if (buf) out.push(buf);
  return out;
}

function varToken(value: string): string | null {
  const match = /^var\(\s*(--[a-z0-9-]+)\s*\)$/.exec(value);
  return match ? match[1] : null;
}

function validateColorRef(value: string): string | null {
  const v = value.trim();
  if (isValidSkinColor(v)) return null;
  if (/^(?:currentcolor|inherit|initial|unset)$/i.test(v)) return null;
  const token = varToken(v);
  if (token && ALLOWED_SKIN_TOKENS[token] === "color") return null;
  return "颜色值必须是 hex/rgb()/rgba()/hsl()/hsla()/transparent 或允许的颜色令牌 var(--lake-...)";
}

function validateRadiusValue(value: string): string | null {
  const v = value.trim();
  if (!v || v.length > 80) return "圆角值不能为空且不能超过 80 字符";
  const token = varToken(v);
  if (token) return ALLOWED_SKIN_TOKENS[token] === "radius" ? null : `${token} 不是圆角令牌`;
  if (!/^[0-9a-z.%/\s+-]+$/i.test(v)) return "圆角值包含不允许的字符";
  const parts = v.split(/\s+/);
  if (parts.length > 9) return "圆角值过长";
  let slash = 0;
  for (const part of parts) {
    if (part === "/") { slash += 1; if (slash > 1) return "圆角值最多包含一个 /"; continue; }
    if (!RADIUS_LENGTH.test(part)) return `非法圆角长度：${part}（只允许 0–999px、rem/em 或 0–50%）`;
    if (/px$/i.test(part) && parseFloat(part) > 999) return "圆角 px 上限为 999";
    if (/(?:em|rem)$/i.test(part) && parseFloat(part) > 62) return "圆角 rem/em 上限为 62";
    if (/%$/.test(part) && parseFloat(part) > 50) return "圆角百分比上限为 50%";
  }
  return slash > 0 && parts.length < 3 ? "圆角斜杠两侧都需要长度" : null;
}

function validateShadowLayer(layer: string): string | null {
  const trimmed = layer.trim();
  const token = varToken(trimmed);
  if (token) return ALLOWED_SKIN_TOKENS[token] === "shadow" ? null : `${token} 不是阴影令牌`;
  if (trimmed.length > 240) return "阴影层过长";
  const parts = splitSpacesTopLevel(trimmed);
  let lengths = 0;
  let colors = 0;
  let insetSeen = false;
  for (const part of parts) {
    if (/^inset$/i.test(part)) { if (insetSeen || lengths > 0 || colors > 0) return "inset 位置不合法"; insetSeen = true; continue; }
    if (SHADOW_LENGTH.test(part)) {
      lengths += 1;
      if (lengths > 4) return "阴影长度最多 4 个";
      if (/(?:px|em|rem)$/i.test(part) && Math.abs(parseFloat(part)) > 999) return "阴影长度过大";
      continue;
    }
    if (validateColorRef(part) === null && colors === 0) { colors += 1; continue; }
    return `阴影层包含不允许的片段：${part}`;
  }
  if (lengths < 2) return "阴影至少需要 2 个长度";
  if (colors !== 1) return "阴影层必须且只能包含 1 个颜色";
  return null;
}

function validateShadowValue(value: string): string | null {
  const v = value.trim();
  if (!v || v.length > 400) return "阴影值不能为空且不能超过 400 字符";
  if (/^(?:none|inherit|initial|unset)$/i.test(v)) return null;
  if (UNSAFE_VALUE.test(v)) return "阴影值包含不允许的字符或函数";
  const layers = splitTopLevel(v, ",");
  if (layers.length > 6) return "阴影最多 6 层";
  for (const layer of layers) {
    const problem = validateShadowLayer(layer);
    if (problem) return problem;
  }
  return null;
}

function validateBackgroundValue(value: string): string | null {
  const v = value.trim();
  if (!v || v.length > 400) return "背景值不能为空且不能超过 400 字符";
  if (/^(?:none|inherit|initial|unset|transparent|currentcolor)$/i.test(v)) return null;
  if (UNSAFE_VALUE.test(v)) return "背景值不允许 url()/image-set()/expression()/引号/分号等";
  if (!/^[A-Za-z0-9#%.,()\s/+-]+$/.test(v)) return "背景值包含不允许的字符";
  if (!balanced(v)) return "背景值括号不匹配";
  for (const match of v.matchAll(/([A-Za-z-]+)\s*\(/g)) {
    const fn = match[1].toLowerCase();
    if (!SAFE_BG_FUNCTIONS.has(fn)) return `背景值不允许函数 ${fn}()`;
  }
  for (const match of v.matchAll(/var\(\s*(--[a-z0-9-]+)\s*\)/g)) {
    if (ALLOWED_SKIN_TOKENS[match[1]] !== "color") return `背景值不能引用非颜色令牌 ${match[1]}`;
  }
  if (/var\(/i.test(v.replace(/var\(\s*--[a-z0-9-]+\s*\)/gi, ""))) return "var() 只允许单令牌引用（不允许回退值）";
  return null;
}

function validateOutlineValue(value: string): string | null {
  const v = value.trim();
  if (!v || v.length > 120) return "outline 值不能为空且不能超过 120 字符";
  if (/^(?:none|inherit|initial|unset)$/i.test(v)) return null;
  if (UNSAFE_VALUE.test(v)) return "outline 值包含不允许的字符或函数";
  const tokens = v.split(/\s+/);
  if (tokens.length > 4) return "outline 值过长";
  let styles = 0;
  let widths = 0;
  let colors = 0;
  for (const token of tokens) {
    if (/^(?:solid|dashed|dotted|double|auto)$/i.test(token)) { styles += 1; continue; }
    if (/^(?:0|(?:\d{1,2}(?:\.\d+)?|\.\d+)px)$/i.test(token) && parseFloat(token) <= 8) { widths += 1; continue; }
    if (validateColorRef(token) === null) { colors += 1; continue; }
    return "outline 仅允许 0–8px 宽度、solid/dashed/dotted/double 与颜色/颜色令牌";
  }
  if (styles > 1 || widths > 1 || colors > 1) return "outline 每类值只能出现一次";
  return null;
}

function validateOutlineOffset(value: string): string | null {
  const v = value.trim();
  if (/^0$/.test(v)) return null;
  if (!/^-?(?:\d{1,2}(?:\.\d+)?|\.\d+)px$/i.test(v)) return "outline-offset 只允许 -8px–8px";
  return Math.abs(parseFloat(v)) > 8 ? "outline-offset 只允许 -8px–8px" : null;
}

function validateScrollbarColor(value: string): string | null {
  const v = value.trim();
  if (/^auto$/i.test(v)) return null;
  const parts = v.split(/\s+/);
  if (parts.length !== 2) return "scrollbar-color 需要两个颜色（或 auto）";
  return validateColorRef(parts[0]) ?? validateColorRef(parts[1]);
}

function validateDeclarationValue(prop: string, value: string): string | null {
  const v = value.trim();
  if (!v) return `${prop} 的值不能为空`;
  if (v.length > 400) return `${prop} 的值过长`;
  if (/!/.test(v)) return "不允许 !important";
  if (UNSAFE_VALUE.test(v)) return `${prop} 的值包含脚本/外链/转义等不被允许的内容`;
  if (COLOR_PROPS.has(prop)) return validateColorRef(v);
  if (BACKGROUND_COLOR_PROPS.has(prop)) return validateColorRef(v);
  if (BACKGROUND_PROPS.has(prop)) return validateBackgroundValue(v);
  if (SHADOW_PROPS.has(prop)) return validateShadowValue(v);
  if (RADIUS_PROPS.has(prop)) return validateRadiusValue(v);
  if (prop === "outline") return validateOutlineValue(v);
  if (prop === "outline-offset") return validateOutlineOffset(v);
  if (prop === "color-scheme") return /^(?:normal|light|dark|light dark|dark light)$/i.test(v) ? null : "color-scheme 只允许 normal/light/dark/light dark";
  if (prop === "scrollbar-color") return validateScrollbarColor(v);
  return `${prop} 不在允许的视觉属性白名单内`;
}

function validateSelector(selector: string): string | null {
  if (!selector) return "选择器不能为空";
  if (selector.length > 160) return "选择器过长";
  if (!SELECTOR_CHARS.test(selector)) return `选择器包含不允许的字符：${selector.slice(0, 60)}`;
  if (/^[>+~]/.test(selector)) return `选择器不能以组合器开头：${selector.slice(0, 60)}`;
  if (/:root\b/i.test(selector)) return "不支持 :root 选择器（样式已自动限定在皮肤作用域）";
  if (!balanced(selector) || !balanced(selector, "[", "]")) return "选择器括号不匹配";
  return null;
}

function stripCssComments(css: string): string | null {
  let out = "";
  let i = 0;
  while (i < css.length) {
    if (css[i] === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      if (end < 0) return null;
      i = end + 2;
      out += " ";
    } else {
      out += css[i];
      i += 1;
    }
  }
  return out;
}

interface RestrictedRule { selectors: string[]; declarations: Array<{ prop: string; value: string }>; }

function parseRestrictedCss(css: string): { rules: RestrictedRule[]; errors: string[] } {
  const errors: string[] = [];
  const rules: RestrictedRule[] = [];
  if (css.length > SKIN_PACK_MAX_CSS_CHARS) return { rules, errors: [`css 超过 ${SKIN_PACK_MAX_CSS_CHARS} 字符上限`] };
  const cleaned = stripCssComments(css);
  if (cleaned === null) return { rules, errors: ["css 注释未闭合"] };
  if (cleaned.includes("@")) return { rules, errors: ["css 不允许 @ 规则（如 @import/@media）"] };
  if (cleaned.includes("\\")) return { rules, errors: ["css 不允许反斜杠转义"] };
  if (/<\/style|<script/i.test(cleaned)) return { rules, errors: ["css 不允许标签/脚本内容"] };
  let i = 0;
  while (i < cleaned.length) {
    while (i < cleaned.length && /\s/.test(cleaned[i])) i += 1;
    if (i >= cleaned.length) break;
    const open = cleaned.indexOf("{", i);
    if (open < 0) { errors.push("css 规则缺少 { ... } 块"); break; }
    const selectorText = cleaned.slice(i, open).trim();
    const close = cleaned.indexOf("}", open + 1);
    if (close < 0) { errors.push("css 规则缺少闭合 }"); break; }
    const body = cleaned.slice(open + 1, close);
    if (body.includes("{")) { errors.push("css 不支持嵌套规则或 @ 块"); i = close + 1; continue; }
    if (!selectorText || selectorText.includes("}")) { errors.push("css 选择器为空或不合法"); i = close + 1; continue; }
    const selectors = splitTopLevel(selectorText, ",").map((s) => s.trim());
    if (selectors.some((s) => !s)) errors.push("css 选择器列表中存在空项");
    for (const selector of selectors) {
      const problem = validateSelector(selector);
      if (problem) errors.push(problem);
    }
    const declarations: Array<{ prop: string; value: string }> = [];
    for (const raw of body.split(";")) {
      const item = raw.trim();
      if (!item) continue;
      const colon = item.indexOf(":");
      if (colon <= 0) { errors.push(`css 声明缺少冒号：${item.slice(0, 40)}`); continue; }
      const prop = item.slice(0, colon).trim().toLowerCase();
      const value = item.slice(colon + 1).trim();
      if (prop.startsWith("--") || !ALLOWED_CSS_PROPS.has(prop)) {
        errors.push(`css 属性不允许：${prop}（只允许颜色/表面/边线颜色/圆角/阴影/轮廓等视觉属性）`);
        continue;
      }
      const problem = validateDeclarationValue(prop, value);
      if (problem) { errors.push(problem); continue; }
      declarations.push({ prop, value });
    }
    if (selectors.length > 0 && selectors.every(Boolean)) rules.push({ selectors, declarations });
    i = close + 1;
  }
  if (rules.length > 200) errors.push("css 规则数量过多（上限 200）");
  return { rules, errors };
}
function validateTokenValue(name: string, kind: SkinPackTokenKind, value: unknown): string | null {
  if (typeof value !== "string") return `tokens.${name} 必须是字符串`;
  const v = value.trim();
  if (!v || v.length > 400) return `tokens.${name} 不能为空且不能超过 400 字符`;
  if (UNSAFE_VALUE.test(v)) return `tokens.${name} 包含不允许的字符或函数`;
  if (kind === "color") {
    if (!isValidSkinColor(v)) return `tokens.${name} 必须是 hex/rgb()/rgba()/hsl()/hsla()/transparent 颜色`;
    return null;
  }
  if (kind === "radius") return validateRadiusValue(v);
  return validateShadowValue(v);
}

/** 校验任意输入（已 JSON.parse 或 JS 对象）是否为合法白名单 v1 皮肤包。 */
export function validateSkinPack(input: unknown): SkinPackValidationResult {
  const errors: string[] = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, errors: ["皮肤包必须是一个 JSON 对象"] };
  const obj = input as Record<string, unknown>;
  const allowedTop = new Set(["format", "version", "id", "name", "base", "preview", "tokens", "css"]);
  for (const key of Object.keys(obj)) if (!allowedTop.has(key)) errors.push(`未知字段：${key}`);
  if (obj.format !== SKIN_PACK_FORMAT) errors.push(`format 必须是 "${SKIN_PACK_FORMAT}"`);
  if (obj.version !== SKIN_PACK_VERSION) errors.push(`version 只支持 ${SKIN_PACK_VERSION}（当前 ${String(obj.version)}）`);
  if (typeof obj.id !== "string" || !isSkinPackId(obj.id)) {
    errors.push("id 必须是 3–32 位小写 slug（a-z、0-9、连字符，字母开头），且不能与内置皮肤 id 冲突");
  }
  let name = "";
  if (typeof obj.name !== "string") errors.push("name 必须是字符串");
  else {
    name = obj.name.trim();
    if (!name || name.length > SKIN_PACK_MAX_NAME || /[\u0000-\u001f\u007f]/.test(name)) errors.push(`name 必须是 1–${SKIN_PACK_MAX_NAME} 个字符的纯文本（不含控制字符）`);
  }
  let base: LakeThemeId = "light";
  if (!isLakeThemeId(obj.base)) errors.push("base 必须是 7 套内置皮肤 id 之一（light/dark/warm/chat/paper/night/proof）");
  else base = obj.base;

  let preview: SkinPackPreview = { bg: "", panel: "", accent: "", text: "" };
  if (!obj.preview || typeof obj.preview !== "object" || Array.isArray(obj.preview)) {
    errors.push("preview 必须是含 bg/panel/accent/text 的对象");
  } else {
    const p = obj.preview as Record<string, unknown>;
    const keys = ["bg", "panel", "accent", "text"] as const;
    for (const key of Object.keys(p)) if (!(keys as readonly string[]).includes(key)) errors.push(`preview 未知字段：${key}`);
    const out: SkinPackPreview = { bg: "", panel: "", accent: "", text: "" };
    for (const key of keys) {
      if (!isConcreteColor(p[key])) errors.push(`preview.${key} 必须是合法的不透明颜色值`);
      else out[key] = String(p[key]).trim();
    }
    preview = out;
  }

  const tokens: Record<string, string> = {};
  if (!obj.tokens || typeof obj.tokens !== "object" || Array.isArray(obj.tokens)) {
    errors.push("tokens 必须是对象（CSS 自定义属性 → 值）");
  } else {
    const entries = Object.entries(obj.tokens as Record<string, unknown>);
    if (entries.length > SKIN_PACK_MAX_TOKENS) errors.push(`tokens 最多 ${SKIN_PACK_MAX_TOKENS} 项`);
    for (const [key, value] of entries) {
      const kind = ALLOWED_SKIN_TOKENS[key];
      if (!kind) { errors.push(`tokens.${key} 不在允许的皮肤令牌白名单内`); continue; }
      const problem = validateTokenValue(key, kind, value);
      if (problem) { errors.push(problem); continue; }
      tokens[key] = String(value).trim();
    }
  }

  let css: string | undefined;
  let cssRules = 0;
  if (obj.css !== undefined) {
    if (typeof obj.css !== "string") errors.push("css 必须是字符串");
    else {
      const trimmed = obj.css.trim();
      if (trimmed) {
        const parsed = parseRestrictedCss(trimmed);
        errors.push(...parsed.errors);
        css = trimmed;
        cssRules = parsed.rules.length;
      }
    }
  }
  if (!errors.length && Object.keys(tokens).length === 0 && cssRules === 0) {
    errors.push("至少需要一个 tokens 覆盖或有效 css 规则（否则与 base 内置皮肤完全相同）");
  }
  if (errors.length) return { ok: false, errors: [...new Set(errors)] };
  const pack: SkinPackV1 = {
    format: SKIN_PACK_FORMAT, version: SKIN_PACK_VERSION, id: obj.id as SkinPackId, name, base, preview, tokens,
  };
  if (css) pack.css = css;
  return { ok: true, pack };
}

/** 解析并校验 JSON 文本（先按 UTF-8 字节数限制大小）。 */
export function parseSkinPackJson(text: string): SkinPackValidationResult {
  if (typeof text !== "string") return { ok: false, errors: ["皮肤包内容必须是 JSON 文本"] };
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > SKIN_PACK_MAX_BYTES) return { ok: false, errors: [`皮肤包文件过大（${bytes} 字节，上限 ${SKIN_PACK_MAX_BYTES} 字节）`] };
  if (!text.trim()) return { ok: false, errors: ["皮肤包内容为空"] };
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return { ok: false, errors: ["不是合法的 JSON 文件"] }; }
  return validateSkinPack(parsed);
}

/**
 * 校验皮肤包合集（批量导入）。先校验全部单包，任意一包失败则整体失败、不返回任何可安装项。
 * 重复 id 与单包安装语义一致：后出现的覆盖先出现的（并移到安装顺序末尾）；不阻止与已安装包同 id 的覆盖。
 */
export function validateSkinPackBundle(input: unknown): SkinPackBundleValidationResult {
  const errors: string[] = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, errors: ["皮肤包合集必须是一个 JSON 对象"] };
  }
  const obj = input as Record<string, unknown>;
  const allowedTop = new Set(["format", "version", "packs"]);
  for (const key of Object.keys(obj)) if (!allowedTop.has(key)) errors.push(`合集未知字段：${key}`);
  if (obj.format !== SKIN_PACK_BUNDLE_FORMAT) errors.push(`format 必须是 "${SKIN_PACK_BUNDLE_FORMAT}"`);
  if (obj.version !== SKIN_PACK_BUNDLE_VERSION) errors.push(`version 只支持 ${SKIN_PACK_BUNDLE_VERSION}（当前 ${String(obj.version)}）`);

  let packs: SkinPackV1[] = [];
  if (!Array.isArray(obj.packs)) {
    errors.push("packs 必须是皮肤包数组");
  } else if (obj.packs.length === 0) {
    errors.push("packs 至少包含 1 套皮肤包");
  } else if (obj.packs.length > SKIN_PACK_BUNDLE_MAX_PACKS) {
    errors.push(`packs 最多包含 ${SKIN_PACK_BUNDLE_MAX_PACKS} 套皮肤包（当前 ${obj.packs.length} 套）`);
  } else {
    const byId = new Map<string, SkinPackV1>();
    obj.packs.forEach((item, index) => {
      const result = validateSkinPack(item);
      if (!result.ok) {
        errors.push(...result.errors.map((error) => `第 ${index + 1} 套：${error}`));
        return;
      }
      if (byId.has(result.pack.id)) byId.delete(result.pack.id);
      byId.set(result.pack.id, result.pack);
    });
    if (errors.length === 0) packs = [...byId.values()];
  }
  if (errors.length > 0) return { ok: false, errors: [...new Set(errors)] };
  return { ok: true, packs };
}

/** 解析并校验皮肤包合集 JSON 文本（按合集大小上限先行拒绝）。 */
export function parseSkinPackBundleJson(text: string): SkinPackBundleValidationResult {
  if (typeof text !== "string") return { ok: false, errors: ["皮肤包合集内容必须是 JSON 文本"] };
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > SKIN_PACK_BUNDLE_MAX_BYTES) return { ok: false, errors: [`皮肤包合集文件过大（${bytes} 字节，上限 ${SKIN_PACK_BUNDLE_MAX_BYTES} 字节）`] };
  if (!text.trim()) return { ok: false, errors: ["皮肤包合集内容为空"] };
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return { ok: false, errors: ["皮肤包合集不是合法的 JSON"] }; }
  return validateSkinPackBundle(parsed);
}

/** 将单包 v1 列表序列化为合集 JSON（仅导出本机已安装的单包原样内容）。 */
export function serializeSkinPackBundle(packs: readonly SkinPackV1[]): string {
  const bundle: SkinPackBundleV1 = { format: SKIN_PACK_BUNDLE_FORMAT, version: SKIN_PACK_BUNDLE_VERSION, packs: [...packs] };
  return JSON.stringify(bundle, null, 2) + "\n";
}

/** 将已校验的皮肤包编译为作用域 CSS（未包 @layer；桌面端由 skinStyles 包 @layer skins，移动端直接注入）。 */
export function compileSkinPackCss(pack: SkinPackV1): string {
  const scope = `html[data-custom-skin="${pack.id}"][data-theme]`;
  const blocks: string[] = [];
  const entries = Object.entries(pack.tokens);
  if (entries.length > 0) {
    blocks.push(`${scope} {\n${entries.map(([name, value]) => `  ${name}: ${value};`).join("\n")}\n}`);
  }
  if (pack.css) {
    const parsed = parseRestrictedCss(pack.css);
    if (parsed.errors.length > 0) throw new Error(parsed.errors[0]);
    for (const rule of parsed.rules) {
      const selectors = rule.selectors.map((selector) => `${scope} ${selector}`).join(",\n");
      blocks.push(`${selectors} {\n${rule.declarations.map((d) => `  ${d.prop}: ${d.value};`).join("\n")}\n}`);
    }
  }
  return blocks.join("\n") + "\n";
}

/** 主色上的可读文字色（设计器保存到 --lake-text-on-accent，也用于对比度评估）。 */
export function readableInk(color: string): string {
  const match = /^#(?:([0-9a-f]{3})|([0-9a-f]{6}))$/i.exec(color.trim());
  if (!match) return "#ffffff";
  const raw = match[1] ? [...match[1]].map((c) => c + c).join("") : match[2];
  const linear = [0, 2, 4].map((i) => {
    const c = parseInt(raw.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  return luminance > 0.45 ? "#111111" : "#ffffff";
}

export interface SkinPackDesignInput {
  id: string;
  name: string;
  base: string;
  accent: string;
  canvas: string;
  surface: string;
  text: string;
  controlRadius: number | string;
  cardRadius: number | string;
}

/** 表单设计器 → v1 皮肤包对象（未校验；由 installSkinPackObject/validateSkinPack 校验后安装）。 */
export function skinPackFromDesign(input: SkinPackDesignInput): unknown {
  const px = (value: number | string): string => (typeof value === "number" && Number.isFinite(value) ? `${Math.round(value * 100) / 100}px` : String(value));
  const accent = input.accent.trim();
  return {
    format: SKIN_PACK_FORMAT,
    version: SKIN_PACK_VERSION,
    id: input.id.trim(),
    name: input.name.trim(),
    base: input.base,
    preview: { bg: input.canvas.trim(), panel: input.surface.trim(), accent, text: input.text.trim() },
    tokens: {
      "--lake-accent": accent, "--lake-accent-ink": accent, "--lake-accent-ink-hover": accent,
      "--lake-accent-ink-press": accent, "--lake-accent-text": accent, "--lake-text-on-accent": readableInk(accent),
      "--lake-bg-canvas": input.canvas.trim(), "--lake-bg-panel": input.surface.trim(),
      "--lake-bg-raised": input.surface.trim(), "--lake-bg-window": input.canvas.trim(),
      "--lake-text-1": input.text.trim(),
      "--lake-ctl-rad": px(input.controlRadius), "--lake-ctl-rad-sm": px(input.controlRadius),
      "--lake-radius-sm": px(input.controlRadius), "--lake-radius-md": px(input.cardRadius),
      "--lake-radius-card": px(input.cardRadius), "--lake-radius-lg": px(input.cardRadius),
      "--mb-radius": px(input.controlRadius), "--mb-radius-sm": px(input.controlRadius), "--mb-radius-card": px(input.cardRadius),
    },
  };
}
