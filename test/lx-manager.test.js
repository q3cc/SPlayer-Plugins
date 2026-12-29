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
  notify,
  lxRequest,
  clock = setTimeout,
  code = script,
} = {}) {
  const sources = {},
    handlers = {},
    listeners = {},
    settings = [],
    messages = [],
    warnings = [],
    events = {},
    data = new Map();
  let manager;
  const api = {
    features,
    locale,
    pluginId: "q3cc.lx-manager",
    log: { warn: (message) => warnings.push(message) },
    notify: notify ?? (async (message) => messages.push(message)),
    player: {
      on: (kind, handler) => {
        events[kind] = handler;
      },
    },
    register(args) {
      Object.assign(sources, args.sources);
      if (args.settings) settings.splice(0, settings.length, ...args.settings);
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
      URL,
      setTimeout: clock,
      clearTimeout,
      queueMicrotask,
      lx: {
        EVENT_NAMES: { request: "request", inited: "inited" },
        env: "mobile",
        version: "2.0.0",
        request: lxRequest,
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
    messages,
    warnings,
    events,
    toggle: (key, value) => listeners[key](value),
    sources,
    labels,
    data,
  };
}
/** 等待宿主通用提示之后的插件通知 */
async function waitForNotice(app) {
  for (let i = 0; !app.messages.length && i < 100; i++) {
    await new Promise((done) => setTimeout(done, 10));
  }
  assert.ok(app.messages.length, "没有收到失败原因");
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
      assert.match(url, /\/huanyin\/latest\.js(?:\?ref=[a-f0-9]{40})?$/);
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
  assert.equal(calls, 2);
  await waitForNotice(app);
  assert.match(app.messages[0], /^幻音：NCM · 脚本校验失败$/);
  assert.match(app.settings[1].description, /最近失败 .*NCM.*完整性/);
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

/** 只给测试沙箱装入本地回调，验证管理器如何处理不同的 LX 响应 */
function fixtureApp(callback, { probe, ...options } = {}) {
  const fixture =
    'const {on,send,request} = globalThis.lx; const entry = {actions:["musicUrl"], qualitys:["128k","320k","flac","flac24bit"]};' +
    'on("request", ' +
    callback +
    ');send("inited",{sources:{wy:entry,tx:entry}});';
  return setup({
    code: script.replace(/4a811292[0-9a-f]{56}/, digest(fixture)),
    initial: { huanyin: true },
    request: async (url, options) =>
      url.startsWith("https://raw.githubusercontent.com/")
        ? { status: 200, body: fixture }
        : probe(url, options),
    ...options,
  });
}

/** 模拟宿主关联的插件曲目 */
function selected(id, source = "huanyin.tx") {
  return {
    track: {
      plugin: { pluginId: "q3cc.lx-manager", source, musicInfo: { id } },
    },
  };
}

test("当前曲目失败后延迟通知并保留最近原因，合并重复提示，不泄漏原始响应", async () => {
  const app = fixtureApp(
    '() => { throw new Error("后端接口状态403: https://example.invalid/?token=secret"); }',
  );
  const args = { source: "huanyin.tx", musicInfo: { id: "one" } };
  app.events.trackChange(selected("one"));
  const expected = "幻音：QM · 服务拒绝访问（HTTP 403）";
  for (let i = 0; i < 2; i++) {
    await assert.rejects(app.handlers.musicUrl(args), { message: expected });
    if (i === 0) assert.deepEqual(app.messages, []);
    await waitForNotice(app);
    assert.deepEqual(app.messages, ["幻音：QM · 拒绝访问 403"]);
  }
  assert.equal(app.settings.length, 3);
  assert.match(
    app.settings[1].description,
    /最近失败 \d\d:\d\d:\d\d · QM · 服务拒绝访问/,
  );
  assert.equal(app.warnings.length, 2);
  assert(
    !JSON.stringify([app.messages, app.warnings, app.settings]).includes(
      "secret",
    ),
  );
  assert.deepEqual(app.labels(), ["幻音：NCM", "幻音：QM"]);
});

test("预载与普通平台自动回退仅记录原因，切到相同曲目时仍可提示", async () => {
  const app = fixtureApp('() => { throw Error("network offline") }');
  const query = (source) =>
    app.handlers.musicUrl({ source, musicInfo: { id: "next" } });
  app.events.trackChange(selected("now"));
  app.events.playStateChange({ state: "playing" });
  await assert.rejects(query("huanyin.tx"), /网络连接失败/);
  await assert.rejects(query("tx"), /网络连接失败/);
  await new Promise((done) => setTimeout(done, 250));
  assert.deepEqual(app.messages, []);
  assert.equal(app.warnings.length, 2);
  app.events.trackChange(selected("next"));
  await assert.rejects(query("huanyin.tx"), /网络连接失败/);
  await waitForNotice(app);
  assert.deepEqual(app.messages, ["幻音：QM · 网络连接失败"]);
});

test("脚本漏掉 HTTP 状态时仍能提示限流，拒绝通知权限也不遮盖取址错误", async () => {
  let requests = 0;
  const app = fixtureApp(
    '() => new Promise((_,reject)=>request("https://example.invalid",{},()=>reject(Error("所有音质尝试均失败"))))',
    {
      lxRequest: (_url, _options, callback) => {
        requests++;
        callback(null, { statusCode: 429 });
      },
      notify: async () => {
        throw Error("插件缺少权限");
      },
    },
  );
  await assert.rejects(
    app.handlers.musicUrl({ source: "huanyin.wy", musicInfo: { id: "one" } }),
    /幻音：NCM · 请求过于频繁（HTTP 429）/,
  );
  assert.equal(requests, 1);
  assert.match(app.settings[1].description, /HTTP 429/);
});

test("只对明确不可用的音质回退一次，保留签名参数且不改变平台", async () => {
  const app = fixtureApp(
    '({source,info})=>{ if(info.type !== "320k")throw Error("所选音质不可用");return {url:" https://example.invalid/"+source+"/"+info.musicInfo.id+"?x=A%2fb&x=+ "} }',
  );
  const data = await app.handlers.musicUrl({
    source: "huanyin.tx",
    quality: "hi-res",
    musicInfo: { id: "same" },
  });
  assert.equal(data.quality, "hq");
  assert.equal(data.url, "https://example.invalid/tx/same?x=A%2fb&x=+");
  assert.deepEqual(app.messages, []);
});

test("空地址、异常协议和带账号的地址在交给播放器前提示", async () => {
  const app = fixtureApp("({info}) => info.musicInfo.url");
  for (const url of [
    "",
    "https://",
    "file:///tmp/test",
    "https://user:secret@example.invalid/",
    "https://undefined/path",
  ]) {
    await assert.rejects(
      app.handlers.musicUrl({
        source: "huanyin.tx",
        musicInfo: { id: "one", url },
      }),
      /幻音：QM · 音源返回的地址无效/,
    );
  }
  await waitForNotice(app);
  assert.equal(app.messages.length, 1);
  assert(!JSON.stringify(app.warnings).includes("secret"));
});

test("超时后忽略迟到的结果，插件可继续处理下一首", async () => {
  let finish;
  const app = fixtureApp(
    '({info})=>info.musicInfo.id==="ok"?"https://example.invalid/ok":new Promise((resolve)=>request("https://example.invalid",{},()=>resolve("https://example.invalid/late")))',
    {
      clock: (callback, ms) => setTimeout(callback, ms > 1000 ? 60 : ms),
      lxRequest: (_url, _options, callback) => {
        finish = callback;
      },
    },
  );
  const play = (id) =>
    app.handlers.musicUrl({ source: "huanyin.wy", musicInfo: { id } });
  await assert.rejects(play("late"), /请求超时/);
  finish(null, { statusCode: 200 });
  assert.equal((await play("ok")).url, "https://example.invalid/ok");
  await waitForNotice(app);
  assert.deepEqual(app.messages, ["幻音：NCM · 请求超时"]);
});

test("停用音源后旧请求不弹提示，也不覆盖新会话的记录", async () => {
  let finish;
  const app = fixtureApp(
    '()=>new Promise((_,reject)=>request("https://example.invalid",{},()=>reject(Error("network offline"))))',
    {
      lxRequest: (_url, _options, callback) => {
        finish = callback;
      },
    },
  );
  const pending = app.handlers.musicUrl({
    source: "huanyin.tx",
    musicInfo: { id: "closed" },
  });
  for (let i = 0; !finish && i < 200; i++)
    await new Promise((done) => setTimeout(done, 2));
  assert.ok(finish, "应已发送测试请求");
  app.toggle("huanyin", false);
  app.toggle("huanyin", true);
  finish(new Error("offline"));
  await assert.rejects(pending, /已关闭/);
  assert.deepEqual(app.messages, []);
  assert.deepEqual(app.warnings, []);
  assert(!app.settings[1].description.includes("最近失败"));
});

test("幻音只检查固定播放域名，连续失败复用结果，不传歌曲和账号", async () => {
  const urls = [];
  const app = fixtureApp(
    '()=>"https://music-dl.sayqz.com/api/?id=test-private"',
    {
      probe: async (url) => {
        urls.push(url);
        throw new Error("error sending request for url");
      },
    },
  );
  for (const source of ["huanyin.tx", "huanyin.wy"]) {
    await assert.rejects(
      app.handlers.musicUrl({ source, musicInfo: { id: "one" } }),
      /无法连接播放服务/,
    );
  }
  assert.deepEqual(urls, ["https://music-dl.sayqz.com/robots.txt"]);
  assert(
    !JSON.stringify([app.messages, app.settings]).includes("test-private"),
  );
});

test("检测路径返回 404 仍交由播放器打开，配置区分返回地址和播放成功", async () => {
  const app = fixtureApp(
    '({info})=>{if(info.musicInfo.id==="bad")throw Error("HTTP 403");return "https://music-dl.sayqz.com/api/?id=sensitive"}',
    {
      probe: async () => ({ status: 404, body: "" }),
    },
  );
  const query = (id) =>
    app.handlers.musicUrl({ source: "huanyin.wy", musicInfo: { id } });
  await assert.rejects(query("bad"), /403/);
  assert.equal(
    (await query("ok")).url,
    "https://music-dl.sayqz.com/api/?id=sensitive",
  );
  assert.match(
    app.settings[1].description,
    /最近返回地址 .*NCM.*最近失败 .*403/,
  );
  assert.doesNotMatch(app.settings[1].description, /sensitive|播放成功/);
});

test("同一服务限流后不立即重复请求，其他服务不受影响", async () => {
  const requests = [];
  const app = fixtureApp(
    '({info})=>new Promise((_,reject)=>request(info.musicInfo.url,{},()=>reject(Error("所有音质尝试均失败"))))',
    {
      lxRequest: (url, _, cb) => {
        requests.push(url);
        cb(null, {
          statusCode: url.includes("other") ? 404 : 429,
          headers: { "retry-after": "10" },
        });
      },
    },
  );
  const query = (url) =>
    app.handlers.musicUrl({
      source: "huanyin.wy",
      musicInfo: { id: "1", url },
    });
  await assert.rejects(query("https://service.invalid/a"), /429/);
  await assert.rejects(query("https://service.invalid/b"), /429/);
  await assert.rejects(query("https://other.invalid/c"), /404/);
  assert.deepEqual(requests, [
    "https://service.invalid/a",
    "https://other.invalid/c",
  ]);
});

test("预载与点播同时失败时只提示当前曲目的状态码", async () => {
  const app = fixtureApp(
    '({info})=>new Promise((_,reject)=>request("https://example.invalid/"+info.musicInfo.id,{},()=>reject(Error("获取失败"))))',
    {
      lxRequest: (url, _, cb) => {
        const now = url.endsWith("/now");
        setTimeout(
          () => cb(null, { statusCode: now ? 403 : 404 }),
          now ? 25 : 5,
        );
      },
    },
  );
  app.events.trackChange(selected("now"));
  app.events.playStateChange({ state: "playing" });
  const query = (id) =>
    app.handlers.musicUrl({ source: "huanyin.tx", musicInfo: { id } });
  await Promise.all([
    assert.rejects(query("now"), /403/),
    assert.rejects(query("preload"), /404/),
  ]);
  await waitForNotice(app);
  assert.deepEqual(app.messages, ["幻音：QM · 拒绝访问 403"]);
});

test("尚无当前曲目快照时，点播失败也要提示", async () => {
  const app = fixtureApp('()=>{throw new Error("HTTP 404")}');
  app.events.trackChange({ track: null });
  app.events.playStateChange({ state: "paused" });
  await assert.rejects(
    app.handlers.musicUrl({ source: "huanyin.wy", musicInfo: { id: "one" } }),
    /HTTP 404/,
  );
  await waitForNotice(app);
  assert.deepEqual(app.messages, ["幻音：NCM · 服务返回 HTTP 404"]);
});
