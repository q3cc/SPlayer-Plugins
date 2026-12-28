/**
 * @id q3cc.lx-manager
 * @name 落雪音源管理器
 * @version 1.2.0
 * @author q3cc
 * @description 点「配置」开启星海、幻音、溯音。搜索页可按「源名：平台」选择。点「管理音源」导入 LX 文件或链接。
 * @homepage https://github.com/q3cc/SPlayer-Plugins
 * @updateUrl https://raw.githubusercontent.com/q3cc/SPlayer-Plugins/main/plugins/q3cc.lx-manager.js
 * @changelog 新增插件搜索。三个预置开关移至「配置」，默认关闭。使用曲库搜索和下载已校验脚本需要联网权限。
 * @type control
 * @apiLevel 5
 * @grant ui network
 */
(
  () => {
    "use strict";
    if (!splayer.features?.lxManager) {
      throw new Error("请更新到支持落雪音源管理的 q3cc 移动版 SPlayer Next");
    }
    const qualityOrder = ["hi-res", "lossless", "hq", "sq", "lq"];
    const labels = {
      "hi-res": "24-bit",
      lossless: splayer.locale?.startsWith("zh") ? "无损" : "Lossless",
      hq: "320k",
      sq: "192k",
      lq: "128k",
    };

    /** 仅分析宿主提供的匿名能力，按实际支持的音质从高到低排列 */
    function inspect({ state, network, sources }) {
      if (state === "disabled") return { status: "disabled", details: "" };
      if (state === "error") return { status: "error", details: "" };
      if (state !== "ready") return { status: "loading", details: "" };
      const lines = [];
      let known = false;
      for (const source of sources) {
        if (!["wy", "tx", "kg"].includes(source.key)) continue;
        known = true;
        const available = qualityOrder.filter((level) =>
          source.qualities.includes(level),
        );
        if (available.length) {
          lines.push(
            source.label +
              " · " +
              available.map((key) => labels[key]).join(" / "),
          );
        }
      }
      let status = "compatible";
      if (!network) status = "blocked";
      else if (!known) status = "unsupported";
      else if (!lines.length) status = "noQuality";
      else if (lines.length < sources.length) status = "partial";
      return { status, details: lines.join("\n") };
    }

    splayer.on("inspectSources", async ({ items }) => items.map(inspect));

    const revision = "d078706ccc26956d9141044c6e5195ba8e833958";
    const platforms = {
      wy: { id: "netease", label: "NCM" },
      tx: { id: "qqmusic", label: "QM" },
      kg: { id: "kugou", label: "KG" },
    };
    const basic = { lq: "128k", hq: "320k", lossless: "flac" };
    const high = { ...basic, "hi-res": "hires" };
    const lossless24 = { ...basic, "hi-res": "flac24bit" };
    const presets = [
      {
        key: "xinghai",
        name: "星海",
        version: "v3.2.23",
        profiles: { wy: high, tx: { ...high, sq: "192k" }, kg: high },
        sha256:
          "32354bd9c539e15c96cf3c3bbeff862ea446b17097eb40730ed0a14b3f400cee",
      },
      {
        key: "huanyin",
        name: "幻音",
        version: "v3",
        profiles: { wy: lossless24, tx: lossless24 },
        sha256:
          "4a81129240ecae3ebf6b42f28c73e2d37bbcb6fccac9a73a401d90cdd36bee5f",
      },
      {
        key: "suyin",
        name: "溯音",
        version: "v1",
        profiles: { wy: basic, tx: high },
        sha256:
          "d10c9c28823b5c2ce4e3fef3b25b8ff16d2d165bd0883e2b866900ef7c0dc0ee",
      },
    ];
    const live = new Map();
    const routes = new Map();
    for (const preset of presets) {
      for (const key of Object.keys(preset.profiles)) {
        routes.set(preset.key + "." + key, { preset, key });
      }
    }

    /** 宿主按来源键合并注册信息，停用时显式清空动作以移除旧选项 */
    function refresh() {
      const sources = {};
      for (const [id, { preset, key }] of routes) {
        const enabled = live.has(preset.key);
        sources[id] = {
          name: preset.name + "：" + platforms[key].label,
          actions: enabled ? ["musicSearch", "musicUrl"] : [],
          qualities: enabled ? Object.keys(preset.profiles[key]) : [],
        };
      }
      // 常规平台页沿用宿主的插件优先级，独立搜索只路由到用户选中的组合
      for (const [key, platform] of Object.entries(platforms)) {
        const active = presets.filter(
          (item) => live.has(item.key) && item.profiles[key],
        );
        sources[key] = {
          name: platform.label,
          actions: active.length ? ["musicUrl"] : [],
          qualities: qualityOrder.filter((q) =>
            active.some((item) => item.profiles[key][q]),
          ),
        };
      }
      splayer.register({ sources });
    }

    /** 标识每次独立启用的生命周期，旧请求即使稍后返回也不得被新实例使用 */
    function change(preset, enabled) {
      if (live.has(preset.key) === enabled) return;
      if (enabled) live.set(preset.key, { preset, loading: null });
      else live.delete(preset.key);
      refresh();
    }

    /** 在跨线程请求前后检查音源是否仍由用户启用 */
    function ensure(session) {
      if (!session || live.get(session.preset.key) !== session)
        throw new Error("音源已关闭，请重新选择");
    }

    /** 只传递 LX 所需的曲目字段，不将平台响应、用户信息或登录态交给脚本 */
    function candidate(track, key) {
      const id = String(track.id ?? "");
      const album = track.album?.name ?? "";
      const albumId = String(track.album?.id ?? "");
      const cover = typeof track.cover === "string" ? track.cover : undefined;
      const durationMs = Number.isFinite(track.duration)
        ? Math.max(0, track.duration)
        : 0;
      const seconds = Math.round(durationMs / 1000);
      const interval = [Math.floor(seconds / 60), seconds % 60]
        .map((n) => String(n).padStart(2, "0"))
        .join(":");
      const identifiers =
        key === "kg"
          ? { hash: id }
          : key === "tx"
            ? { strMediaMid: track.mediaId || id }
            : {};
      return {
        id,
        songmid: id,
        songId: id,
        source: key,
        name: track.title,
        singer: (track.artists || []).map((artist) => artist.name).join("/"),
        durationMs,
        interval,
        album,
        albumName: album,
        albumId,
        cover,
        img: cover ?? null,
        ...identifiers,
        meta: {
          songId: id,
          albumName: album,
          albumId,
          picUrl: cover ?? null,
          ...identifiers,
        },
      };
    }

    /** 通过宿主搜索指定平台元数据，不会为搜索请求加载外部脚本或请求音频 */
    async function search({ source, keyword, page = 1, limit = 20 }) {
      const route = routes.get(source);
      if (!route) throw new Error("不支持的搜索来源");
      const { preset, key } = route;
      const session = live.get(preset.key);
      ensure(session);
      const platform = platforms[key].id;
      const result = await splayer.music.searchOnline({
        platform,
        query: keyword,
        page,
        limit,
      });
      ensure(session);
      if (result.platform !== platform || !Array.isArray(result.tracks))
        throw new Error("平台曲库返回异常");
      const list = result.tracks
        .filter(
          (track) => track?.source === platform && track.id && track.title,
        )
        .slice(0, limit)
        .map((track) => candidate(track, key));
      return {
        list,
        total: result.total,
        hasMore: page < 100 && list.length > 0 && result.hasMore === true,
      };
    }

    /** 仅接受固定提交、固定摘要的三个预置脚本，已缓存的文件也要重新校验 */
    async function loadCode(session) {
      const { preset } = session;
      const cacheKey = "preset." + preset.key;
      const valid = (code) =>
        typeof code === "string" &&
        code.length <= 128 * 1024 &&
        splayer.utils.crypto.sha256(code) === preset.sha256;
      const cached = await splayer.storage.get(cacheKey).catch(() => null);
      ensure(session);
      if (valid(cached)) return cached;
      const path = preset.key + "/latest.js";
      let response;
      try {
        response = await splayer.request(
          "https://raw.githubusercontent.com/pdone/lx-music-source/" +
            revision +
            "/" +
            path,
          { timeout: 5000 },
        );
        if (response.status !== 200) throw new Error("不可用");
      } catch {
        ensure(session);
        response = await splayer.request(
          "https://api.github.com/repos/pdone/lx-music-source/contents/" +
            path +
            "?ref=" +
            revision,
          {
            headers: { Accept: "application/vnd.github.raw+json" },
            timeout: 5000,
          },
        );
      }
      ensure(session);
      if (response.status !== 200 || !valid(response.body))
        throw new Error(preset.name + " 下载或完整性检查失败");
      await splayer.storage.set(cacheKey, response.body).catch(() => {});
      ensure(session);
      return response.body;
    }

    /** 为每个固定版本维护独立 LX 回调表。初始化阶段的探测、IP 查询和更新通知均不外发 */
    async function prepare(session) {
      const code = await loadCode(session);
      ensure(session);
      const base = globalThis.lx;
      const events = base.EVENT_NAMES;
      let handler, capabilities;
      let initializing = true;
      const api = {
        EVENT_NAMES: events,
        env: base.env,
        version: base.version,
        utils: base.utils,
        on(event, callback) {
          if (event === events.request && typeof callback === "function")
            handler = callback;
          return Promise.resolve();
        },
        send(event, data) {
          if (event === events.inited && data?.status !== false)
            capabilities = data?.sources;
          return Promise.resolve();
        },
        request(url, opts, callback) {
          if (initializing || live.get(session.preset.key) !== session) {
            queueMicrotask(() => callback(new Error("来源未运行")));
            return () => {};
          }
          return base.request(url, opts, (err, response, body) => {
            if (live.get(session.preset.key) !== session)
              return callback(new Error("音源已关闭"));
            callback(err, response, body);
          });
        },
      };
      const scope = { lx: api };
      const silent = () => {};
      const log = {
        log: silent,
        info: silent,
        debug: silent,
        warn: silent,
        error: silent,
      };
      // 只加载 loadCode 已核对 SHA-256 的预置脚本。用户导入的文件仍由宿主单独处理。
      const start = new Function(
        "globalThis",
        "window",
        "self",
        "lx",
        "splayer",
        "console",
        "Buffer",
        "setTimeout",
        "clearTimeout",
        code,
      );
      start.call(
        scope,
        scope,
        scope,
        scope,
        api,
        undefined,
        log,
        Buffer,
        setTimeout,
        clearTimeout,
      );
      initializing = false;
      if (!handler || !capabilities) throw new Error("音源未完成初始化");
      for (const [key, profile] of Object.entries(session.preset.profiles)) {
        const item = capabilities[key];
        const qs = item?.qualitys ?? item?.qualities;
        if (
          !item?.actions?.includes("musicUrl") ||
          !Array.isArray(qs) ||
          !Object.values(profile).every((q) => qs.includes(q))
        )
          throw new Error("音源声明与预置版本不一致");
      }
      return handler;
    }

    /** 不在不同源之间替换曲目标识，音质只向下匹配到对应脚本实际声明的档位 */
    async function resolveOne(session, key, quality, musicInfo) {
      ensure(session);
      const profile = session.preset.profiles[key];
      const index = qualityOrder.indexOf(quality);
      const level = qualityOrder
        .slice(index < 0 ? 2 : index)
        .find((q) => profile[q]);
      if (!level) throw new Error("音源不支持所选音质");
      if (!session.loading)
        session.loading = prepare(session).catch((error) => {
          session.loading = null;
          throw error;
        });
      const handler = await session.loading;
      ensure(session);
      const data = await handler({
        action: "musicUrl",
        source: key,
        info: { type: profile[level], musicInfo },
      });
      ensure(session);
      const url = typeof data === "string" ? data : data?.url;
      if (typeof url !== "string" || !/^https?:\/\//i.test(url))
        throw new Error("音源返回的地址无效");
      return { url, quality: level };
    }

    /** 保留宿主超时余量，单一来源异常时不让整个管理器被终止 */
    async function resolve({ source, quality, musicInfo }) {
      const route = routes.get(source);
      const key = route?.key ?? source;
      if (!Object.hasOwn(platforms, key)) throw new Error("不支持的播放来源");
      const choices = route
        ? [route.preset]
        : presets.filter(
            (preset) => live.has(preset.key) && preset.profiles[key],
          );
      const sessions = choices.map((item) => live.get(item.key));
      const end = Date.now() + 17000;
      for (const session of sessions) {
        const remaining = end - Date.now();
        if (remaining <= 0) break;
        let timer;
        try {
          return await Promise.race([
            resolveOne(session, key, quality, musicInfo),
            new Promise((_, reject) => {
              timer = setTimeout(
                () => reject(new Error("音源请求超时")),
                remaining,
              );
            }),
          ]);
        } catch (error) {
          if (route) throw error;
        } finally {
          clearTimeout(timer);
        }
      }
      throw new Error("没有可用的落雪音源");
    }

    splayer.on("musicSearch", search);
    splayer.on("musicUrl", resolve);
    splayer.register({
      sourceManager: "lx",
      settings: presets.map((preset) => ({
        type: "switch",
        key: preset.key,
        default: false,
        label: preset.name + " · " + preset.version,
        description:
          Object.keys(preset.profiles)
            .map((key) => platforms[key].label)
            .join(" / ") +
          "。开启后可搜索，首次播放会下载、校验并运行第三方脚本。",
      })),
    });
    for (const preset of presets) {
      if (splayer.getSetting(preset.key) === true)
        live.set(preset.key, { preset, loading: null });
      splayer.onSettingChange(preset.key, (value) =>
        change(preset, value === true),
      );
    }
    refresh();
  }
)();
