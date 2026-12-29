/**
 * @id q3cc.lx-manager
 * @name 落雪音源管理器
 * @version 1.2.1
 * @author q3cc
 * @description 点「配置」开启星海、幻音、溯音。搜索页可按「源名：平台」选择。点「管理音源」导入 LX 文件或链接。
 * @homepage https://github.com/q3cc/SPlayer-Plugins
 * @updateUrl https://raw.githubusercontent.com/q3cc/SPlayer-Plugins/main/plugins/q3cc.lx-manager.js
 * @changelog 取址失败时显示音源、平台和原因，在「配置」保留最近失败记录。改善首次加载和音质回退，减少连续跳曲时的重复提示。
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
    const failures = new Map();
    const resolved = new Map();
    const notices = new Map();
    let current;
    let playing = false;
    // 曲目快照可能迟于点播。仅在其他曲目正在播放时抑制预载提示
    splayer.player?.on?.("playStateChange", ({ state }) => {
      playing = state === "playing";
    });
    splayer.player?.on?.("trackChange", ({ track }) => {
      const origin = track?.plugin;
      current =
        origin && origin.pluginId === splayer.pluginId
          ? { source: origin.source, id: origin.musicInfo?.id }
          : null;
    });
    for (const preset of presets) {
      for (const key of Object.keys(preset.profiles)) {
        routes.set(preset.key + "." + key, { preset, key });
      }
    }

    /** 只向界面和日志传递固定的故障说明，不回显第三方响应、密钥或链接 */
    function reason(error, fallback = "未取得播放地址，请稍后重试或更换音源") {
      const message = String(error?.message ?? error ?? "");
      if (/缺少联网权限|没有联网权限/.test(message))
        return "请开启插件联网权限";
      if (/not allowed on the configured scope|不支持此链接协议/i.test(message))
        return "客户端不允许访问该地址";
      if (/完整性/.test(message)) return "脚本完整性校验失败";
      if (/初始化|声明与预置/.test(message)) return "音源初始化失败";
      if (/已关闭/.test(message)) return "音源已关闭";
      const status = message.match(
        /(?:HTTP\s*|状态\s*|失败\()([45]\d{2})\b/i,
      )?.[1];
      if (status === "401" || status === "403")
        return "服务拒绝访问（HTTP " + status + "）";
      if (status === "429") return "请求过于频繁（HTTP 429）";
      if (status) return "服务返回 HTTP " + status;
      if (/timeout|timed out|超时|AbortError/i.test(message)) return "请求超时";
      if (
        /令牌|api\s*key|鉴权|未授权|未登录|无权限|会员|forbidden|denied/i.test(
          message,
        )
      )
        return "音源授权失败或访问受限";
      if (/dns|无法解析域名|nodename nor servname|no such host/i.test(message))
        return "无法解析服务域名";
      if (
        /网络|network|offline|failed to fetch|load failed|error sending request|连接失败/i.test(
          message,
        )
      )
        return "网络连接失败";
      if (/缺少.*[Ii][Dd]|没ID|曲目标识/.test(message)) return "缺少曲目标识";
      if (/所有音质尝试均失败/.test(message)) return "各档音质均未取得播放地址";
      if (
        /(音质|品质|码率).{0,6}(不可用|不支持|不存在)|不支持.{0,6}(音质|品质|码率)/.test(
          message,
        )
      )
        return "所选音质不可用";
      if (/响应格式/.test(message)) return "音源响应格式异常";
      if (/地址无效/.test(message)) return "音源返回的地址无效";
      return fallback;
    }

    /** 更新现有开关的说明，无需添加权限或接管播放器队列 */
    function settings() {
      splayer.register({
        sourceManager: "lx",
        events: ["trackChange", "playStateChange"],
        settings: presets.map((preset) => ({
          type: "switch",
          key: preset.key,
          default: false,
          label: preset.name + " · " + preset.version,
          description:
            Object.keys(preset.profiles)
              .map((key) => platforms[key].label)
              .join(" / ") +
            "。开启后可搜索，首次播放会下载、校验并运行第三方脚本。" +
            (resolved.has(preset.key)
              ? " 最近返回地址 " + resolved.get(preset.key) + "。"
              : "") +
            (failures.has(preset.key)
              ? " 最近失败 " + failures.get(preset.key)
              : ""),
        })),
      });
    }

    /** 手机端提示只有一行，完整说明保留在配置里 */
    function brief(detail) {
      if (detail.startsWith("脚本下载失败"))
        return detail.includes("完整性") ? "脚本校验失败" : "脚本下载失败";
      if (detail.includes("HTTP 429")) return "限流 HTTP 429";
      const denied = detail.match(/HTTP (401|403)/);
      if (denied) return "拒绝访问 " + denied[1];
      return detail.split("，")[0];
    }

    /** 只保留每个预置源最近一次失败，普通平台交由宿主决定是否提示 */
    function report(session, key, cause, explicit) {
      const { preset } = session;
      const label = preset.name + "：" + platforms[key].label;
      const detail =
        cause instanceof SourceError ? cause.message : reason(cause);
      const message = label + " · " + detail;
      const now = new Date();
      const time = now.toTimeString().slice(0, 8);
      failures.set(
        preset.key,
        time + " · " + platforms[key].label + " · " + detail,
      );
      settings();
      splayer.log?.warn?.(message);
      if (explicit) {
        const id = preset.key + "." + key;
        const previous = notices.get(id);
        if (
          previous?.message !== message ||
          now.getTime() - previous.at >= 6000
        ) {
          notices.set(id, { message, at: now.getTime() });
          // 宿主只保留一条提示，等单曲失败的通用提示发出后再显示具体原因
          setTimeout(() => {
            if (
              live.get(preset.key) === session &&
              notices.get(id)?.message === message
            )
              void splayer
                .notify?.(label + " · " + brief(detail))
                ?.catch(() => {});
          }, 180);
        }
      }
      return new Error(message);
    }

    /** 播放由宿主负责，返回地址不代表已经播放 */
    function recordUrl(session, key) {
      const time = new Date().toTimeString().slice(0, 8);
      resolved.set(session.preset.key, time + " · " + platforms[key].label);
      settings();
    }

    /** 仅可携带插件自行生成的说明 */
    class SourceError extends Error {}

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
      if (enabled) live.set(preset.key, { preset, cooldown: new Map() });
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
      const urls = [
        "https://raw.githubusercontent.com/pdone/lx-music-source/" +
          revision +
          "/" +
          path,
        "https://api.github.com/repos/pdone/lx-music-source/contents/" +
          path +
          "?ref=" +
          revision,
      ];
      let failure;
      for (const [index, address] of urls.entries()) {
        ensure(session);
        try {
          const response = await splayer.request(address, {
            timeout: 4500,
            ...(index && {
              headers: { Accept: "application/vnd.github.raw+json" },
            }),
          });
          ensure(session);
          if (response.status !== 200)
            throw new Error("HTTP " + response.status);
          if (!valid(response.body)) throw new Error("脚本完整性校验失败");
          // 只缓存已验证的脚本，写入慢或空间不足不应阻塞首次播放
          void splayer.storage.set(cacheKey, response.body).catch(() => {});
          return response.body;
        } catch (error) {
          ensure(session);
          failure = reason(error, "无法连接脚本仓库");
          if (failure === "请开启插件联网权限") break;
        }
      }
      throw new SourceError("脚本下载失败 · " + failure);
    }

    /** 为每个固定版本维护独立 LX 回调表。初始化阶段的探测、IP 查询和更新通知均不外发 */
    async function prepare(session, worker) {
      session.code ??= loadCode(session).catch((error) => {
        session.code = null;
        if (error instanceof SourceError) throw error;
        throw new SourceError("音源初始化失败");
      });
      const code = await session.code;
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
          const job = worker.active;
          const reject = (message) => {
            queueMicrotask(() => callback(new Error(message)));
            return () => {};
          };
          if (initializing || !job || live.get(session.preset.key) !== session)
            return reject("来源未运行");
          if (Date.now() >= job.end) return reject("请求超时");
          const origin = new URL(url).origin;
          // 尊重服务端限流，冷却期间不重复请求同一服务
          if (session.cooldown.get(origin) > Date.now()) {
            job.network = reason("HTTP 429");
            return reject("HTTP 429");
          }
          return base.request(url, opts, (err, response, body) => {
            if (worker.active !== job) return;
            if (live.get(session.preset.key) !== session)
              return callback(new Error("音源已关闭"));
            const status = response?.statusCode;
            if (status === 429) {
              const retry = response.headers?.["retry-after"];
              const now = Date.now();
              const until = /^\d+$/.test(retry)
                ? now + Number(retry) * 1000
                : Date.parse(retry);
              session.cooldown.set(
                origin,
                Number.isFinite(until) && until > now ? until : now + 15000,
              );
            }
            // 部分脚本会把真实的 HTTP 失败归为音质不可用
            job.network = err
              ? reason(err, "网络连接失败")
              : status >= 400
                ? reason("HTTP " + status)
                : null;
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
      // 等启动探测结束，避免首播复用失败的探测请求
      await new Promise((done) => setTimeout(done, 0));
      initializing = false;
      ensure(session);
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

    /** 剔除脚本响应中无效的占位地址，不改动签名参数 */
    function playbackUrl(result) {
      const raw = typeof result === "string" ? result : result?.url;
      const url = typeof raw === "string" ? raw.trim() : "";
      if (/^https?:\/\/[^\s/]/i.test(url)) {
        try {
          const parsed = new URL(url);
          if (
            !parsed.username &&
            !parsed.password &&
            !/^(?:null|undefined)$/i.test(parsed.hostname)
          )
            return url;
        } catch {
          // 由插件给出统一提示，不将原地址带入报错
        }
      }
      throw new SourceError("音源返回的地址无效");
    }

    /** 幻音只拼接地址，先检查固定域名是否可达，不携带曲目信息或下载音频 */
    async function checkEndpoint(session, url) {
      if (
        session.preset.key !== "huanyin" ||
        new URL(url).origin !== "https://music-dl.sayqz.com"
      )
        return;
      if (!session.probe || session.probe.expires <= Date.now()) {
        const reachable = splayer
          .request("https://music-dl.sayqz.com/robots.txt", {
            timeout: 2500,
            headers: { Range: "bytes=0-0" },
          })
          .then(
            () => true,
            (error) => {
              const detail = reason(error);
              if (detail === "请开启插件联网权限")
                throw new SourceError(detail);
              // 超时或路径被拒绝不能证明播放域名失效
              return detail !== "网络连接失败" && detail !== "无法解析服务域名";
            },
          );
        session.probe = { reachable, expires: Date.now() + 30000 };
      }
      if (!(await session.probe.reachable))
        throw new SourceError("无法连接播放服务，请稍后重试或更换音源");
    }

    /** 仅在音源明确表示音质不可用时，向同一音源请求一次较低的档位 */
    async function resolveOne(session, key, quality, musicInfo, worker, job) {
      ensure(session);
      const profile = session.preset.profiles[key];
      const index = qualityOrder.indexOf(quality);
      const levels = qualityOrder
        .slice(index < 0 ? 2 : index)
        .filter((q) => profile[q]);
      if (!levels.length) throw new Error("音源不支持所选音质");
      if (!musicInfo?.id && !musicInfo?.songmid && !musicInfo?.hash)
        throw new Error("缺少曲目标识");
      if (!worker.handler) {
        try {
          worker.handler = await prepare(session, worker);
        } catch (error) {
          if (error instanceof SourceError) throw error;
          throw new SourceError("音源初始化失败");
        }
      }
      let level = levels[0];
      const fallback = levels.slice(1).find((q) => q === "hq" || q === "lq");
      for (;;) {
        ensure(session);
        if (worker.active !== job || Date.now() >= job.end)
          throw new Error("请求超时");
        job.network = null;
        try {
          const result = await worker.handler({
            action: "musicUrl",
            source: key,
            info: { type: profile[level], musicInfo },
          });
          ensure(session);
          const url = playbackUrl(result);
          if (worker.active !== job) throw new Error("请求超时");
          await checkEndpoint(session, url);
          ensure(session);
          return { url, quality: level };
        } catch (error) {
          ensure(session);
          if (error instanceof SourceError) throw error;
          const detail = job.network || reason(error);
          if (detail !== "所选音质不可用" || !fallback || level === fallback) {
            throw new SourceError(detail);
          }
          level = fallback;
        }
      }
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
      let failure;
      for (const [i, session] of sessions.entries()) {
        const remaining = Math.floor(
          (end - Date.now()) / (sessions.length - i),
        );
        if (remaining <= 0) break;
        if (!session) throw new Error("音源已关闭，请重新选择");
        const job = { end: Date.now() + remaining };
        // 预载和点播可以重叠，每次只借给一个请求使用，避免迟到的回调串到下一首
        const worker = session.idle ?? {};
        session.idle = null;
        worker.active = job;
        let timer;
        try {
          const result = await Promise.race([
            resolveOne(session, key, quality, musicInfo, worker, job),
            new Promise((_, reject) => {
              timer = setTimeout(() => {
                worker.expired = true;
                reject(new Error("音源请求超时"));
              }, remaining);
            }),
          ]);
          ensure(session);
          recordUrl(session, key);
          return result;
        } catch (error) {
          if (live.get(session.preset.key) !== session) {
            if (route) throw new Error("音源已关闭，请重新选择");
            continue;
          }
          const foreground =
            !playing ||
            (current?.source === source && current.id === musicInfo?.id);
          failure = report(session, key, error, route && foreground);
        } finally {
          clearTimeout(timer);
          worker.active = null;
          if (worker.handler && !worker.expired) session.idle ??= worker;
        }
      }
      throw failure ?? new Error("没有可用的落雪音源");
    }

    splayer.on("musicSearch", search);
    splayer.on("musicUrl", resolve);
    settings();
    for (const preset of presets) {
      if (splayer.getSetting(preset.key) === true)
        live.set(preset.key, { preset, cooldown: new Map() });
      splayer.onSettingChange(preset.key, (value) =>
        change(preset, value === true),
      );
    }
    refresh();
  }
)();
