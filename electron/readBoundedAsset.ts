import fs from "node:fs";

/** 分配和读取都计入预算，完整读取时多读一个字节识别 stat 之后的增长。 */
export function readBoundedAsset(file: string, limit: number, prefix = false): { bytes: Buffer; size: number } | null {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || (!prefix && stat.size > limit)) return null;
    const size = Math.min(stat.size, limit);
    const buffer = Buffer.allocUnsafe(size + (prefix ? 0 : 1));
    let read = 0;
    while (read < buffer.length) {
      const count = fs.readSync(fd, buffer, { offset: read, length: buffer.length - read, position: read });
      if (count === 0) break;
      read += count;
    }
    if (!prefix && read !== stat.size) return null;
    return { bytes: buffer.subarray(0, read), size: stat.size };
  } finally {
    fs.closeSync(fd);
  }
}
