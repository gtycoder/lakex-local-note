import { describe, expect, it } from "vitest";
import { AI_MODEL_OVERRIDE_MAX_LENGTH, parseModelOverride } from "./aiModel.js";

/**
 * 模型请求级覆盖（261231 第三轮 AI 写作模型选择）纯解析护栏：
 * 只认字符串 model；trim 后空 / 超长 / 控制字符一律忽略（不抛错）；不传 = 不覆盖。
 */
describe("parseModelOverride（模型请求级覆盖）", () => {
  it("合法模型名：trim 后返回原值（保留斜杠 / 冒号 / 点等模型命名）", () => {
    expect(parseModelOverride({ model: "deepseek-v4-pro" })).toBe("deepseek-v4-pro");
    expect(parseModelOverride({ model: "  openai/gpt-4o  " })).toBe("openai/gpt-4o");
    expect(parseModelOverride({ model: "qwen-max" })).toBe("qwen-max");
    expect(parseModelOverride({ thinking: "disabled", model: "deepseek-chat" })).toBe("deepseek-chat");
  });

  it("不传 / 非对象 / 空串 / 非字符串 / 控制字符 / 超长 ⇒ undefined（忽略覆盖）", () => {
    for (const bad of [undefined, null, "model", 42, [], {}, { model: 1 }, { model: null }, { model: "" }, { model: "   " }, { model: "a\nb" }, { model: "a\u0000b" }]) {
      expect(parseModelOverride(bad), "坏输入应视为不覆盖：" + JSON.stringify(bad)).toBeUndefined();
    }
    expect(parseModelOverride({ model: "x".repeat(AI_MODEL_OVERRIDE_MAX_LENGTH) })).toBe("x".repeat(AI_MODEL_OVERRIDE_MAX_LENGTH));
    expect(parseModelOverride({ model: "x".repeat(AI_MODEL_OVERRIDE_MAX_LENGTH + 1) })).toBeUndefined();
  });
});
