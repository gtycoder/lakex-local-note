/** 261217：长按图标「AI 提问」+ AI 动态刷新接线护栏（源码级，防重新接线漏）。 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), "utf8");
const APP = read("../MobileApp.tsx");
const HOME = read("../home/HomePage.tsx");
const FORM = read("../settings/useAiSettingsForm.ts");
const SECTION = read("../settings/AiSettingsSection.tsx");
const STORE = read("./aiChatStore.ts");
const AI_PAGE = read("./MobileAiPage.tsx");

describe("AI 快捷入口接线（261217）", () => {
  it("MobileApp 订阅 AI 深链；未配置/未开启 ⇒ 提示并直达设置 AI 助手；已配置 ⇒ 切 AI 并新建对话", () => {
    expect(APP).toContain("subscribeAiShortcut(openAiShortcut)");
    expect(APP).toContain("loadAiEnabled()");
    expect(APP).toContain("bridge.aiGetSettings()");
    expect(APP).toContain("settingsInitialView");
    expect(APP).toContain("setPendingAiNewChat(true)");
    expect(APP).toContain("pendingAiNewChat={pendingAiNewChat}");
    expect(HOME).toContain("aiActions.current?.newChat()");
    expect(HOME).toContain("pendingAiNewChat");
  });
  it("懒加载竞态：必须等 AI 页 onReady 才消费待办；不能只看 aiMounted 就把 pending 清掉", () => {
    expect(HOME).toContain("onReady={handleAiReady}");
    expect(HOME).toContain("!aiMounted || !aiReady || !aiActions.current");
    expect(HOME).toContain("const handleAiReady = useCallback(() => setAiReady(true), [])");
    expect(AI_PAGE).toContain("onReady?: () => void");
    expect(AI_PAGE).toContain("useEffect(() => { onReady?.(); }, [onReady]);");
  });
  it("配置保存 / 开关切换 ⇒ refreshSettings 立即刷新 aiChatStore（enabled + settings）", () => {
    expect(STORE).toMatch(/export function refreshSettings\(\): void \{[\s\S]{0,200}set\(\{ enabled: loadAiEnabled\(\) \}\)/);
    expect(FORM).toContain("refreshAiChatSettings()");
    expect(SECTION).toContain("refreshAiChatSettings()");
  });
});