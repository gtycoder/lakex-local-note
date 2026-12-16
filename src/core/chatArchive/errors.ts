const messages = {
  backupIncomplete: "对话归档损坏或不完整",
  backupInvalidVersion: "仅支持 DeepSeek V3 对话归档",
  backupNewerVersion: "此归档版本较新，当前应用仅支持 DeepSeek V3",
  backupInvalidJson: "对话归档中的 JSON 无法读取",
  backupInvalidBranches: "对话归档的消息分支无效",
  backupInvalidFiles: "对话归档的图片引用无效",
  backupUnrecognized: "请选择 DeepSeek V3 对话 ZIP",
};

export class BackupError extends Error {
  constructor(readonly key: keyof typeof messages) {
    super(messages[key]);
    this.name = "BackupError";
  }
}

export function fail(key: keyof typeof messages): never {
  throw new BackupError(key);
}
