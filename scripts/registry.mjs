import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { strict as assert } from "node:assert";

const root = new URL("../", import.meta.url);
const plugins = new URL("plugins/", root);
const base = "https://raw.githubusercontent.com/q3cc/SPlayer-Plugins/main/plugins/";
const fields = ["id", "name", "author", "version", "description", "homepage", "updateUrl"];

/** 只读取元数据和文件字节，生成索引时不运行插件 */
function entry(file) {
  const bytes = readFileSync(new URL(file, plugins));
  assert(bytes.length <= 9_000_000, file + " 超过移动端安装大小限制");
  const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  assert.equal(source, bytes.toString("utf8"), file + " 必须使用无 BOM 的 UTF-8");
  const header = source.match(/^\/\*\*[\s\S]*?\*\//)?.[0];
  assert(header, file + " 缺少头部注释");
  const metadata = {};
  for (const field of fields) {
    const lines = [...header.matchAll(new RegExp("^\\s*\\*\\s*@" + field + "[ \\t]+(.+)$", "gm"))];
    assert.equal(lines.length, 1, file + " 请声明一次 @" + field);
    metadata[field] = lines[0][1].trim();
    assert(metadata[field], file + " 缺少 @" + field);
  }
  assert.match(metadata.id, /^q3cc\.[a-z0-9][a-z0-9._-]{0,58}$/);
  assert.match(metadata.version, /^\d{1,9}\.\d{1,9}\.\d{1,9}$/);
  assert(metadata.name.length <= 64 && metadata.author.length <= 64, file + " 名称或作者过长");
  assert(
    metadata.description.length <= 512 && metadata.homepage.length <= 1024,
    file + " 简介或主页过长",
  );
  assert.equal(file, metadata.id + ".js");
  assert.equal(metadata.updateUrl, base + file);
  assert.equal(new URL(metadata.homepage).protocol, "https:");
  return { ...metadata, sha256: createHash("sha256").update(bytes).digest("hex") };
}

const files = readdirSync(plugins, { withFileTypes: true })
  .filter((file) => file.isFile() && file.name.endsWith(".js"))
  .map((file) => file.name)
  .sort();
assert(files.length > 0 && files.length <= 128, "市场需要 1 至 128 个插件");
const registry = { schema: 1, name: "q3cc 个人源", count: files.length, plugins: files.map(entry) };
const json = JSON.stringify(registry, null, 2) + "\n";
const target = new URL("registry.json", root);
if (process.argv.includes("--check")) {
  assert.equal(readFileSync(target, "utf8"), json, "请先运行 node scripts/registry.mjs 更新索引");
} else {
  writeFileSync(target, json);
}
console.log("q3cc · " + files.length + " 个插件");
