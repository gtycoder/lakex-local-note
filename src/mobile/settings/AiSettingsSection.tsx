import { useState } from "react";
import { Group, Field, Block, Switch, TextField, Item } from "../ui/settingsPrimitives";
import { PickerSheet } from "../ui/PickerSheet";
import { bridge } from "../bridge";
import { saveAiEnabled } from "../ai/aiSettings";
import { refreshSettings as refreshAiChatSettings } from "../ai/aiChatStore";
import { transferMobileAiHistory } from "../ai/aiHistoryActions";
import { toastActionError } from "../lib/actionError";
import { clearAllConversations } from "../ai/aiChatStore";
import { confirmMobile } from "../ui/ConfirmDialog";
import { AI_PROVIDERS, AI_REASONING_EFFORTS, AI_THINKING_MODES } from "../../core/aiProviders";
import type { useAiSettingsForm } from "./useAiSettingsForm";

/**
 * AI 助手设置（移动端）。
 *
 * 261113 用户点单：顺序按桌面 AiSection 走 —— 服务（供应商 → 接口地址）→ 凭据（API Key，清除紧跟其后）
 * → 模型与参数（模型 → 思考强度 → 思考模式 → 温度）→ 连通性（保存/测试 → AI 助手开关）→ 本机历史。
 * 261114 用户点单：**与桌面一样先选服务供应商**（同一份 core/aiProviders 目录；思考参数只在该家支持时出现，
 * 与桌面「仅 supportsReasoning/supportsThinking 才显示」同口径；温度在思考模式开启时隐藏，同桌面）。
 * 行语义仍按 261102 3b：内容输入类一律 Field（标签在上、控件占满下一行）；选择器用 Item + PickerSheet。
 */
export function AiSettingsSection({ form }: { form: ReturnType<typeof useAiSettingsForm> }) {
  const {
    aiEnabled, setAiEnabled, aiMeta, setAiMeta, aiForm, setAiForm, aiMsg, setAiMsg, aiVerified,
    aiProviderId, switchProvider, activeProviderDef, aiModels, aiModelsBusy, fetchAiModels,
    saveAiSettingsForm, testAiConnection,
  } = form;
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyMessage, setHistoryMessage] = useState("");
  const transferHistory = async (action: "import" | "export") => {
    setHistoryBusy(true);
    setHistoryMessage("");
    try {
      setHistoryMessage(await transferMobileAiHistory(action) ?? "");
    } catch (error) {
      toastActionError(action === "import" ? "导入对话历史" : "导出对话历史", error);
    } finally {
      setHistoryBusy(false);
    }
  };
  const supportsThinking = activeProviderDef?.supportsThinking === true;
  const showTemperature = !supportsThinking || aiForm.thinking !== "enabled";
  return (
            <Group>
              {/* 服务：供应商 → 接口地址（桌面 AiSection 的「服务」段同序） */}
              <Item itemId="ai-provider" name="供应商" desc="选择 AI 服务商；切换后会恢复该服务商的默认接口与模型。">
                <PickerSheet
                  label="供应商"
                  value={aiProviderId}
                  options={AI_PROVIDERS.map((provider) => ({ value: provider.id, label: provider.label }))}
                  onChange={(value) => switchProvider(value)}
                />
              </Item>
              <Field itemId="ai-base-url" name="接口地址" desc={"留空使用服务商默认地址；也可填写兼容接口地址。"}>
                <TextField label="接口地址" value={aiForm.baseUrl} placeholder={activeProviderDef?.defaultBaseUrl ?? "https://api.deepseek.com/v1"} onSave={(v) => setAiForm((form) => ({ ...form, baseUrl: v }))} />
              </Field>
              {/* 凭据：Key 与「清除」紧邻（与桌面 AiSection 的凭据段同构） */}
              <Field itemId="ai-api-key" name="API Key" desc="仅保存在本机，不参与同步；留空沿用已保存密钥。">
                <TextField label="API Key" type="password" value={aiForm.apiKey} placeholder={aiMeta?.hasKey ? aiMeta.keyTail + "（留空＝不改）" : "sk-…"} onSave={(v) => setAiForm((form) => ({ ...form, apiKey: v }))} />
              </Field>
              <Block itemId="ai-key-clear" name="清除 API Key" desc={aiMeta?.hasKey ? "已配置（" + aiMeta.keyTail + "）；清除后需重新填写。" : "尚未配置，无需清除。"}>
                <div className="ai-settings__actions">
                  <button type="button" className="mb-btn mb-btn--secondary mb-btn--danger-text" disabled={!aiMeta?.hasKey} onClick={() => {
                    void confirmMobile({ title: "清除 API Key？", body: "清除后 AI 将无法联网，直到重新填写。", confirmText: "清除", danger: true })
                      .then(async (ok) => {
                        if (!ok) return;
                        try {
                          await bridge.aiSaveSettings({ apiKey: "" });
                          const settings = await bridge.aiGetSettings();
                          setAiMeta(settings);
                          setAiMsg("已清除 API Key");
                        } catch (error) { setAiMsg("清除失败：" + (error as Error).message); }
                      });
                  }}>清除 API Key</button>
                </div>
              </Block>
              {/* 模型与参数（思考强度 / 思考模式只在该家支持时出现；温度在思考模式开启时隐藏） */}
              <Field itemId="ai-model" name="模型" desc="可手动填写，也可从服务商获取（需先填写 API Key）。">
                <TextField label="模型" value={aiForm.model} placeholder={activeProviderDef?.defaultModel || "模型名"} onSave={(v) => setAiForm((form) => ({ ...form, model: v }))} />
                <div className="ai-settings__actions">
                  <button type="button" className="mb-btn mb-btn--outlined" disabled={aiModelsBusy} onClick={() => void fetchAiModels()}>
                    {aiModelsBusy ? "获取中…" : "获取模型列表"}
                  </button>
                  {aiModels && aiModels.length > 0 && (
                    <PickerSheet
                      label="从列表选模型"
                      value={aiForm.model}
                      options={aiModels.map((model) => ({ value: model, label: model }))}
                      onChange={(value) => setAiForm((form) => ({ ...form, model: value }))}
                    />
                  )}
                </div>
              </Field>
              {activeProviderDef?.supportsReasoning && (
                <Item itemId="ai-reasoning" name="思考强度" desc="越高思考越深入，耗时越长。">
                  <PickerSheet
                    label="思考强度"
                    value={aiForm.reasoningEffort || (activeProviderDef.defaultReasoningEffort ?? "high")}
                    options={AI_REASONING_EFFORTS.map((effort) => ({ value: effort, label: effort }))}
                    onChange={(value) => setAiForm((form) => ({ ...form, reasoningEffort: value }))}
                  />
                </Item>
              )}
              {supportsThinking && (
                <Item itemId="ai-thinking" name="思考模式" desc="开启后温度不生效；关闭可减少等待与用量。">
                  <PickerSheet
                    label="思考模式"
                    value={aiForm.thinking === "disabled" ? "disabled" : "enabled"}
                    options={AI_THINKING_MODES.map((mode) => ({ value: mode, label: mode === "enabled" ? "开启" : "关闭" }))}
                    onChange={(value) => setAiForm((form) => ({ ...form, thinking: value }))}
                  />
                </Item>
              )}
              {showTemperature && (
                <Field itemId="ai-temperature" name="温度">
                  <TextField label="温度" value={aiForm.temperature} placeholder="0.7" onSave={(v) => setAiForm((form) => ({ ...form, temperature: v }))} />
                </Field>
              )}
              {/* 连通性 */}
              <Block itemId="ai-actions" name="保存与连通性">
                <div className="ai-settings__actions">
                  <button type="button" className="mb-btn mb-btn--primary" onClick={() => void saveAiSettingsForm()}>保存</button>
                  <button type="button" className="mb-btn mb-btn--secondary" onClick={() => void testAiConnection()}>测试连通性</button>
                </div>
                {aiMsg && <div className="mb-form__desc">{aiMsg}</div>}
              </Block>
              {/* 261029 用户点单：AI 必须先配置好接口/模型/Key 才能开启 ⇒ 开关放在配置区下方（原在 Group 最上面）。 */}
              <Switch
                itemId="ai-enabled"
                name="AI 助手"
                desc={aiVerified
                  ? "配置并测试通过后才能开启。"
                  : aiEnabled
                    ? "配置未通过测试；修改后需重新测试才能启用。"
                    : "完成配置并通过「测试连通性」后才能开启。"}
                checked={aiEnabled}
                onChange={(checked) => {
                  // 261029 FIX-M：不再禁灰；未验证时点击开启只给提示、保持关闭（实质仍是「测试通过才能开」）。
                  if (checked && !aiVerified) {
                    setAiMsg("先填好供应商、接口、模型与 API Key，点「测试连通性」通过后才能开启 AI。");
                    return;
                  }
                  saveAiEnabled(checked);
                  setAiEnabled(checked);
                  // 261217：开关即时同步到已挂载的 AI 页 store（旧实现要重启 App 才生效）。
                  refreshAiChatSettings();
                  setAiMsg("");
                }}
              />
              <Block itemId="ai-history" name="对话历史" desc="支持导入 DeepSeek 导出的会话。使用 V3 ZIP 在设备之间迁移对话历史。">
                <div className="ai-settings__actions">
                  <button type="button" className="mb-btn mb-btn--secondary" disabled={historyBusy}
                    onClick={() => void transferHistory("import")}>导入对话历史</button>
                  <button type="button" className="mb-btn mb-btn--secondary" disabled={historyBusy}
                    onClick={() => void transferHistory("export")}>导出对话历史</button>
                  <button type="button" className="mb-btn mb-btn--secondary mb-btn--danger-text" disabled={historyBusy} onClick={() => {
                    void confirmMobile({ title: "清空全部历史对话？", body: "只影响本机保存的 AI 对话，不影响笔记与同步。", confirmText: "清空", danger: true })
                      .then((ok) => {
                        if (ok) void clearAllConversations().then(() => setHistoryMessage("已清空本机保存的 AI 历史对话"))
                          .catch((error) => toastActionError("清空对话", error));
                      });
                  }}>清空全部对话</button>
                </div>
                {historyMessage && <div className="mb-form__desc" role="status">{historyMessage}</div>}
              </Block>
            </Group>
  );
}
