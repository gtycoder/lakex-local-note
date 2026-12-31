/**
 * 日记空态的写作提示（261231 D2）：**静态离线、当日轮换、绝不自动写进正文**。
 *
 * 只做文案轮换（纯函数，按日期键稳定取一条）；不读正文、不请求网络、不建文档、不改存储。
 * 措辞保持克制、具体，不用模板腔 / 感叹号堆叠；不出现中点分隔符（界面文案红线）。
 */
export const DIARY_WRITING_PROMPTS = [
  "今天有没有哪一刻，让你停下来多看了一眼？",
  "最近反复想起的一件小事是什么？",
  "如果给今天起个标题，会是什么？",
  "今天最想记住的一个细节。",
  "今天有没有一句想对自己说的话？",
  "今天完成了什么，哪怕很小。",
  "今天有什么和昨天不一样？",
  "今天和谁说了什么，让你现在还想着？",
] as const;

/** 当日提示：同一天永远同一条（日期键数字取模），非法日期回落第一条。 */
export function diaryPromptForDate(dateKey: string): string {
  const digits = dateKey.replace(/\D/g, "");
  const seed = digits ? Number(digits) : 0;
  const index = Number.isFinite(seed) ? Math.abs(seed) % DIARY_WRITING_PROMPTS.length : 0;
  return DIARY_WRITING_PROMPTS[index];
}
