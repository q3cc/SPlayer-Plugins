import { readFileSync } from "node:fs";
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../plugins/q3cc.lx-manager.js", import.meta.url), "utf8");

/** 用最小宿主执行本仓库的管理器，不加载外部音源 */
function load(features, locale = "zh-CN") {
  let inspect;
  runInNewContext(
    script,
    {
      splayer: {
        features,
        locale,
        register(args) {
          assert.equal(args.sourceManager, "lx");
          assert.deepEqual(
            Array.from(args.lxPresets, (item) => item.key),
            ["xinghai", "huanyin", "suyin"],
          );
          for (const item of args.lxPresets) {
            assert.match(item.revision, /^[a-f0-9]{40}$/);
            assert.match(item.sha256, /^[a-f0-9]{64}$/);
            assert(item.platforms.includes("netease") && item.platforms.includes("qqmusic"));
            assert(!("url" in item || "enabled" in item));
          }
        },
        on(action, handler) {
          assert.equal(action, "inspectSources");
          inspect = handler;
        },
      },
    },
    { timeout: 1000 },
  );
  return inspect;
}

test("旧宿主明确提示升级", () => {
  assert.throws(() => load({}), /请更新/);
});

test("分辨多音源、音质、不可用的平台以及运行状态", async () => {
  const inspect = load({ lxManager: true });
  const ready = { state: "ready", network: true };
  const wy = { key: "wy", label: "NCM", qualities: ["hq", "lossless", "hq", "hi-res"] };
  const tx = { key: "tx", label: "QM", qualities: ["lq", "sq"] };
  const kg = { key: "kg", label: "KG", qualities: ["lossless"] };
  const other = { key: "other", qualities: ["lossless"] };
  const items = [
    { ...ready, sources: [wy, tx, kg] },
    { ...ready, sources: [wy, other] },
    { ...ready, sources: [other] },
    { ...ready, sources: [{ ...wy, qualities: [] }] },
    { ...ready, network: false, sources: [tx] },
    { state: "disabled" },
    { state: "error" },
    { state: "loading" },
  ];
  const result = await inspect({ items });
  assert.deepEqual(
    Array.from(result, (row) => row.status),
    [
      "compatible",
      "partial",
      "unsupported",
      "noQuality",
      "blocked",
      "disabled",
      "error",
      "loading",
    ],
  );
  assert.equal(result[0].details, "NCM · 24-bit / 无损 / 320k\nQM · 192k / 128k\nKG · 无损");
  assert.equal(result[1].details, "NCM · 24-bit / 无损 / 320k");
  const en = await load({ lxManager: true }, "en-US")({ items });
  assert.match(en[0].details, /Lossless/);
  assert.equal((await inspect({ items: [] })).length, 0);
});
