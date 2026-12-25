#!/usr/bin/env node
/** 261225：v2.1.8/v2.1.9 发版时 npm version 改了 package.json 但 release commit 漏 add，
 * tag 内 package.json 还是 2.1.7 ⇒ electron-builder 版本号不对失败。这个门禁在打包前抓出来。 */
import { readFileSync } from 'node:fs';
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const expected = String(process.env.EXPECTED_TAG || '').trim().replace(/^refs\/tags\//, '').replace(/^v/, '');
const lockRoot = lock.packages?.['']?.version;
const bad = [];
if (pkg.version !== lock.version) bad.push(`package-lock version ${lock.version} != package.json ${pkg.version}`);
if (lockRoot !== pkg.version) bad.push(`package-lock root ${lockRoot} != package.json ${pkg.version}`);
if (expected && pkg.version !== expected) bad.push(`tag v${expected} != package.json ${pkg.version}`);
if (bad.length) { console.error('release version check failed: ' + bad.join('; ')); process.exit(1); }
console.log(`release version ok: v${pkg.version}${expected ? ' (tag matches)' : ''}`);
