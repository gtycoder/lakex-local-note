/**
 * 主日志文件名（**单一来源**）：`userData/logs/<LOG_FILE_NAME>`，轮转上一份为 `<LOG_OLD_FILE_NAME>`。
 *
 * 为什么单独一个模块：logger（electron-log 落盘）、数据目录「打开日志」、日志查看 IPC、启动恢复页
 * 各自拼路径，历史上曾分叉成 `lakex-local-notes.log`（实际写入）与 `lakex-local-note-electron.log`
 * （展示/恢复页），导致恢复页给的日志路径不存在。改文件名只改这里。
 */
export const LOG_FILE_NAME = "lakex-local-note-electron.log";
export const LOG_OLD_FILE_NAME = LOG_FILE_NAME.replace(/\.log$/, ".old.log");
