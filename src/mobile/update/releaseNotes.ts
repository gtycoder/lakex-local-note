export interface ReleaseNoteVersion {
  version: string;
  markdown: string;
}

const VERSION_HEADING = /^#\s+LakexLocalNote\s+v?(\d+\.\d+\.\d+)\s*$/;
const FENCE = /^ {0,3}(\x60{3,}|~{3,})/;

/** 保留原始 Markdown，只切分版本段供更新日志导航。 */
export function parseReleaseNotes(raw: string): ReleaseNoteVersion[] {
  const versions: ReleaseNoteVersion[] = [];
  let version: string | undefined;
  let fence: string | undefined;
  let lines: string[] = [];
  const flush = () => {
    if (version) versions.push({ version, markdown: lines.join("\n").trim() });
    lines = [];
  };
  for (const line of raw.split(/\r?\n/)) {
    const marker = FENCE.exec(line)?.[1];
    const heading = !fence && VERSION_HEADING.exec(line);
    if (heading) {
      flush();
      version = heading[1];
    } else if (version) {
      lines.push(line);
      if (marker && !fence) fence = marker;
      else if (marker && fence && marker.startsWith(fence) && !line.trim().slice(marker.length).trim()) fence = undefined;
    }
  }
  flush();
  return versions;
}
