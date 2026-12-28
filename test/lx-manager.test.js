import { readFileSync } from "node:fs";
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";

const script = readFileSync(
  new URL("../plugins/q3cc.lx-manager.js", import.meta.url),
  "utf8",
);

const digest = (code) => createHash("sha256").update(code).digest("hex");

/** 在宿主的合并注册规则下执行本地管理器，所有网络请求均由测试传入 */
function setup({
  features = { lxManager: true },
  locale = "zh-CN",
  initial = {},
  request,
  searchOnline,
  code = script,
} = {}) {
  const sources = {},
    handlers = {},
    listeners = {},
    settings = [],
    data = new Map();
  let manager;
  const api = {
    features,
    locale,
    register(args) {
      Object.assign(sources, args.sources);
      if (args.settings) settings.push(...args.settings);
      if (args.sourceManager) manager = args.sourceManager;
    },
    on(action, handler) {
      handlers[action] = handler;
    },
    getSetting(key) {
      return initial[key];
    },
    onSettingChange(key, handler) {
      listeners[key] = handler;
    },
    request:
      request ??
      (async () => {
        throw new Error("禁止联网");
      }),
    music: { searchOnline },
    utils: { crypto: { sha256: digest } },
    storage: {
      get: async (key) => data.get(key),
      set: async (key, value) => data.set(key, value),
    },
  };
  runInNewContext(
    code,
    {
      splayer: api,
      Buffer,
      setTimeout,
      clearTimeout,
      queueMicrotask,
      lx: {
        EVENT_NAMES: { request: "request", inited: "inited" },
        env: "mobile",
        version: "2.0.0",
      },
    },
    { timeout: 1000 },
  );
  assert.equal(manager, "lx");
  const labels = () =>
    Object.values(sources)
      .filter((s) => s.actions.includes("musicSearch"))
      .map((s) => s.name);
  return {
    handlers,
    settings,
    toggle: (key, value) => listeners[key](value),
    sources,
    labels,
    data,
  };
}
function load(features, locale) {
  return setup({ features, locale }).handlers.inspectSources;
}

test("旧宿主明确提示升级", () => {
  assert.throws(() => load({}), /请更新/);
});

test("分辨多音源、音质、不可用的平台以及运行状态", async () => {
  const inspect = load({ lxManager: true });
  const ready = { state: "ready", network: true };
  const wy = {
    key: "wy",
    label: "NCM",
    qualities: ["hq", "lossless", "hq", "hi-res"],
  };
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
  assert.equal(
    result[0].details,
    "NCM · 24-bit / 无损 / 320k\nQM · 192k / 128k\nKG · 无损",
  );
  assert.equal(result[1].details, "NCM · 24-bit / 无损 / 320k");
  const en = await load({ lxManager: true }, "en-US")({ items });
  assert.match(en[0].details, /Lossless/);
  assert.equal((await inspect({ items: [] })).length, 0);
});

test("默认全关不联网，按源名：平台显示七种组合，不占用原生插件的搜索键", async () => {
  let requests = 0;
  const app = setup({
    request: async () => {
      requests++;
    },
  });
  assert.deepEqual(
    app.settings.map((x) => [x.key, x.type, x.default]),
    [
      ["xinghai", "switch", false],
      ["huanyin", "switch", false],
      ["suyin", "switch", false],
    ],
  );
  assert.deepEqual(app.labels(), []);
  await assert.rejects(
    app.handlers.musicSearch({ source: "xinghai.tx", keyword: "测试" }),
    /关闭/,
  );
  await assert.rejects(
    app.handlers.musicUrl({ source: "xinghai.tx", musicInfo: {} }),
    /关闭/,
  );
  for (const item of app.settings) app.toggle(item.key, true);
  assert.deepEqual(app.labels(), [
    "星海：NCM",
    "星海：QM",
    "星海：KG",
    "幻音：NCM",
    "幻音：QM",
    "溯音：NCM",
    "溯音：QM",
  ]);
  assert.deepEqual(Array.from(app.sources.tx.actions), ["musicUrl"]);
  app.toggle("xinghai", false);
  assert.deepEqual(app.labels(), [
    "幻音：NCM",
    "幻音：QM",
    "溯音：NCM",
    "溯音：QM",
  ]);
  assert.equal(app.sources.kg.actions.length, 0);
  assert.equal(requests, 0);
  assert.deepEqual(
    setup({ initial: { huanyin: true, xinghai: "true" } }).labels(),
    ["幻音：NCM", "幻音：QM"],
  );
});

test("调用宿主曲库并保留曲目标识和分页，搜索不下载脚本也不传递额外字段", async () => {
  const ids = { netease: "123", qqmusic: "qm-id", kugou: "a".repeat(32) };
  let requests = 0;
  const app = setup({
    initial: { xinghai: true },
    request: async () => {
      requests++;
    },
    searchOnline: async ({ platform, query, page, limit }) => {
      assert.equal(query, "测试曲目");
      assert.equal(page, 2);
      assert.equal(limit, 15);
      const item = {
        source: platform,
        id: ids[platform],
        mediaId: "qm-media",
        title: query,
        artists: [{ name: "A" }, { name: "B" }],
        duration: 202000,
        album: { id: "test", name: "测试专辑" },
        unrelated: "private",
      };
      return {
        platform,
        tracks: [item, { ...item, source: "local" }],
        total: 50,
        hasMore: true,
      };
    },
  });
  for (const [key, platform] of Object.entries({
    wy: "netease",
    tx: "qqmusic",
    kg: "kugou",
  })) {
    const response = await app.handlers.musicSearch({
      source: "xinghai." + key,
      keyword: "测试曲目",
      page: 2,
      limit: 15,
    });
    assert.equal(response.list.length, 1);
    assert.equal(response.total, 50);
    assert.equal(response.hasMore, true);
    const [track] = response.list;
    assert.equal(track.id, ids[platform]);
    assert.equal(track.songmid, track.id);
    assert.equal(track.source, key);
    assert.equal(track.singer, "A/B");
    assert.equal(track.interval, "03:22");
    assert.equal(track.albumId, "test");
    assert.equal(track.hash, key === "kg" ? ids.kugou : undefined);
    assert.equal(track.strMediaMid, key === "tx" ? "qm-media" : undefined);
    assert(!JSON.stringify(track).includes("private"));
  }
  await assert.rejects(app.handlers.musicSearch({ source: "tx" }), /不支持/);
  await assert.rejects(
    app.handlers.musicSearch({ source: "chksz.splayer-source" }),
    /不支持/,
  );
  assert.equal(requests, 0);
});

test("停用再打开也不接收上一轮搜索结果", async () => {
  let finish;
  const app = setup({
    initial: { suyin: true },
    searchOnline: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  const pending = app.handlers.musicSearch({
    source: "suyin.tx",
    keyword: "测试",
  });
  app.toggle("suyin", false);
  app.toggle("suyin", true);
  finish({ platform: "qqmusic", tracks: [] });
  await assert.rejects(pending, /关闭/);
});

test("破损脚本不运行，缓存重新校验，独立搜索不切到其他音源", async () => {
  const fixture = 'throw new Error("未通过校验仍被运行")';
  let calls = 0;
  const app = setup({
    initial: { huanyin: true, xinghai: true },
    request: async (url) => {
      assert.match(url, /\/huanyin\/latest\.js$/);
      calls++;
      return { status: 200, body: fixture };
    },
  });
  app.data.set("preset.huanyin", fixture);
  await assert.rejects(
    app.handlers.musicUrl({
      source: "huanyin.wy",
      quality: "hq",
      musicInfo: { id: "example" },
    }),
    /完整性/,
  );
  assert.equal(calls, 1);
});

test("本地样例验证首次加载、音质回落、独立开关与缓存复用", async () => {
  const fixture =
    'const {on,send}=globalThis.lx;on("request",({source,info})=>"https://example.invalid/"+source+"/"+info.type); const entry={actions:["musicUrl"],qualitys:["128k","320k","flac","flac24bit"]}; send("inited",{sources:{wy:entry,tx:entry}});';
  const code = script.replace(/4a811292[0-9a-f]{56}/, digest(fixture));
  let calls = 0;
  const app = setup({
    code,
    initial: { huanyin: true },
    request: async () => {
      calls++;
      return { status: 200, body: fixture };
    },
  });
  const query = (source, quality) =>
    app.handlers.musicUrl({ source, quality, musicInfo: { id: "example" } });
  const [a, b] = await Promise.all([
    query("huanyin.tx", "sq"),
    query("huanyin.wy", "hi-res"),
  ]);
  assert.equal(a.url, "https://example.invalid/tx/128k");
  assert.equal(a.quality, "lq");
  assert.equal(b.url, "https://example.invalid/wy/flac24bit");
  assert.equal(calls, 1);
  app.toggle("huanyin", false);
  await assert.rejects(query("huanyin.wy", "hq"), /关闭/);
  app.toggle("huanyin", true);
  assert.equal(
    (await query("wy", "lossless")).url,
    "https://example.invalid/wy/flac",
  );
  assert.equal(calls, 1);
});
