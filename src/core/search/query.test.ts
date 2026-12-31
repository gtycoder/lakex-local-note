import Database from "better-sqlite3";
import { afterAll, describe, expect, it } from "vitest";
import { buildMatchExpression, buildPhraseMatchExpression, escapeLike } from "./query.js";
import { segmentToIndexText } from "./segment.js";

describe("buildMatchExpression", () => {
  it("单字 → 单短语", () => {
    expect(buildMatchExpression("编")).toBe('"编"');
  });
  it("多字连续 → 一个空格分隔短语（要求相邻）", () => {
    expect(buildMatchExpression("编辑器")).toBe('"编 辑 器"');
  });
  it("多词 → 多个短语 AND", () => {
    expect(buildMatchExpression("编辑 器")).toBe('"编 辑" "器"');
  });
  it("中英混合", () => {
    expect(buildMatchExpression("Lake编辑器")).toBe('"Lake 编 辑 器"');
  });
  it("单个拉丁词 → 前缀 *（Lak 命中 Lake）；单字符不前缀", () => {
    expect(buildMatchExpression("Lake")).toBe("Lake*");
    expect(buildMatchExpression("lak")).toBe("lak*");
    expect(buildMatchExpression("L")).toBe('"L"');
  });
  it("纯数字词也前缀", () => {
    expect(buildMatchExpression("2024")).toBe("2024*");
  });
  it("标点被当分隔符，不产生裸引号", () => {
    expect(buildMatchExpression('a"b')).toBe('"a b"');
    expect(buildMatchExpression('" OR "')).toBe('"OR"');
  });
  it("FTS5 保留字（大小写不敏感）不加前缀 *，改走引号短语", () => {
    // 旧的 `AND*` / `OR*` / `NOT*` 会被 FTS5 当操作符 ⇒ sqlite 报 near "AND": syntax error
    expect(buildMatchExpression("AND")).toBe('"AND"');
    expect(buildMatchExpression("OR")).toBe('"OR"');
    expect(buildMatchExpression("NOT")).toBe('"NOT"');
    expect(buildMatchExpression("NEAR")).toBe('"NEAR"');
    expect(buildMatchExpression("and")).toBe('"and"');
  });
  it("空/纯空白/纯符号 → null", () => {
    expect(buildMatchExpression("")).toBeNull();
    expect(buildMatchExpression("   ")).toBeNull();
    expect(buildMatchExpression("%_*")).toBeNull();
  });
});

describe("buildMatchExpression 在真实 FTS5 上可执行", () => {
  // 与生产同款分词器（unicode61）；用 better-sqlite3 直接跑一条 MATCH，钉住「生成器产出 = sqlite 能解析」
  const db = new Database(":memory:");
  db.exec("CREATE VIRTUAL TABLE notes_fts USING fts5(body, tokenize='unicode61');");
  db.prepare("INSERT INTO notes_fts(body) VALUES (?)").run("Lake editor and or not near the lake");
  afterAll(() => db.close());
  const matchCount = (query: string): number => {
    const expression = buildMatchExpression(query);
    if (!expression) return 0;
    return (db.prepare("SELECT count(*) AS n FROM notes_fts WHERE notes_fts MATCH ?").get(expression) as { n: number }).n;
  };

  it("AND / OR / NOT / NEAR（含小写）不再让 sqlite 报 syntax error", () => {
    for (const word of ["AND", "OR", "NOT", "NEAR", "and", "or", "not", "near"]) {
      expect(() => matchCount(word)).not.toThrow();
    }
    expect(() => matchCount("Lake AND editor")).not.toThrow();
    expect(() => matchCount("NOT Lake")).not.toThrow();
  });

  it("保留字按字面词命中，普通拉丁词仍走前缀", () => {
    expect(matchCount("AND")).toBe(1);
    expect(matchCount("OR")).toBe(1);
    expect(matchCount("NOT")).toBe(1);
    expect(matchCount("NEAR")).toBe(1);
    expect(matchCount("Lak")).toBe(1); // Lake* 前缀命中
    expect(matchCount("zzz")).toBe(0);
  });
});

describe("escapeLike", () => {
  it("转义 % _ 反斜杠", () => {
    expect(escapeLike("50%_x\\y")).toBe("50\\%\\_x\\\\y");
  });
});

describe("buildPhraseMatchExpression（Q6b 整条短语匹配，不按空白拆词 AND）", () => {
  it("多词不拆 AND：整条查询只产出一个引号短语", () => {
    expect(buildPhraseMatchExpression("alpha beta")).toBe('"alpha beta"');
    expect(buildPhraseMatchExpression("  alpha   beta  ")).toBe('"alpha beta"');
  });

  it("中文多字 / 中英混合仍是一条相邻短语", () => {
    expect(buildPhraseMatchExpression("编辑器")).toBe('"编 辑 器"');
    expect(buildPhraseMatchExpression("Lake 编辑器")).toBe('"Lake 编 辑 器"');
  });

  it("单个拉丁/数字词沿用前缀（Lak 命中 Lake）；单字符与 FTS5 保留字走引号短语", () => {
    expect(buildPhraseMatchExpression("Lak")).toBe("Lak*");
    expect(buildPhraseMatchExpression("2024")).toBe("2024*");
    expect(buildPhraseMatchExpression("L")).toBe('"L"');
    expect(buildPhraseMatchExpression("AND")).toBe('"AND"');
    expect(buildPhraseMatchExpression("not")).toBe('"not"');
  });

  it("引号 / 保留字 / 特殊字符安全（无裸操作符 / 裸引号）；空白与纯符号 → null", () => {
    expect(buildPhraseMatchExpression('a"b')).toBe('"a b"');
    expect(buildPhraseMatchExpression('" OR "')).toBe('"OR"');
    expect(buildPhraseMatchExpression("alpha AND beta")).toBe('"alpha AND beta"');
    expect(buildPhraseMatchExpression("   ")).toBeNull();
    expect(buildPhraseMatchExpression("%_*\"")).toBeNull();
  });
});

describe("buildPhraseMatchExpression 在真实 FTS5 上可执行（短语 ≠ 多词 AND）", () => {
  const db = new Database(":memory:");
  db.exec("CREATE VIRTUAL TABLE notes_fts USING fts5(body, tokenize='unicode61');");
  for (const body of ["alpha beta gamma", "gamma beta alpha", "alpha xx beta", "Lake 编辑器很好", "and or not near"]) {
    // 与生产索引一致：写入前按共享分词器切分（中文单字 + 拉丁整词），查询端同一函数。
    db.prepare("INSERT INTO notes_fts(body) VALUES (?)").run(segmentToIndexText(body));
  }
  afterAll(() => db.close());
  const count = (query: string): number => {
    const expression = buildPhraseMatchExpression(query);
    if (!expression) return 0;
    return (db.prepare("SELECT count(*) AS n FROM notes_fts WHERE notes_fts MATCH ?").get(expression) as { n: number }).n;
  };

  it("只命中相邻短语；不做 alpha AND beta 的拆词匹配", () => {
    expect(count("alpha beta")).toBe(1); // 仅 alpha beta gamma（alpha xx beta 不算）
    expect(count("beta alpha")).toBe(1); // 仅 gamma beta alpha
    expect(count("alpha gamma")).toBe(0);
    expect(count("Lake 编辑器")).toBe(1);
  });

  it("保留字 / 引号 / 特殊字符 / 纯符号都不抛 syntax error", () => {
    for (const query of ["AND", "OR", "NOT", "NEAR", 'a"b', '" OR "', "alpha AND beta", "%_*", "   "]) {
      expect(() => count(query)).not.toThrow();
    }
    expect(count("and or")).toBe(1); // 相邻字面短语命中 and or not near
  });
});
