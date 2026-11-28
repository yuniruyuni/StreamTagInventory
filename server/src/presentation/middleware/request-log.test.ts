import { beforeEach, describe, expect, test } from "bun:test";
import { SpanKind, SpanStatusCode } from "@opentelemetry/api";
import { memorySpans } from "@test/helpers/tracing";
import { Hono } from "hono";
import type { ILogger } from "../../infra/logger/types";
import { requestLog } from "./request-log";

function collector() {
  const lines: string[] = [];
  const logger: ILogger = {
    debug: () => {},
    info: (m: string) => lines.push(m),
    warn: (m: string) => lines.push(m),
    error: (m: string) => lines.push(`ERROR ${m}`),
    child: () => logger,
  };
  return { lines, logger };
}

function appWith(logger: ILogger) {
  const app = new Hono();
  app.use(requestLog(logger));
  app.get("/health", (c) => c.text("ok"));
  app.get("/api/x", (c) => c.text("ok"));
  app.get("/api/boom", (c) => c.text("no", 500));
  app.get("/api/bad", (c) => c.text("no", 400));
  return app;
}

describe("要求ログ", () => {
  test("経路と状態と所要時間が残る", async () => {
    const { lines, logger } = collector();
    await appWith(logger).request("/api/x");
    expect(lines[0]).toMatch(/method=GET/);
    expect(lines[0]).toMatch(/path=\/api\/x/);
    expect(lines[0]).toMatch(/status=200/);
    expect(lines[0]).toMatch(/ms=\d+/);
  });

  // 健康確認は 3 秒ごとに 2 系へ来る。残すと本物の記録が埋もれる。
  test("健康確認は残さない", async () => {
    const { lines, logger } = collector();
    await appWith(logger).request("/health");
    expect(lines).toEqual([]);
  });

  // 4xx は呼ぶ側の誤りで、こちらの異常ではない。error にすると本物が埋もれる。
  test("5xx だけを error にする", async () => {
    const { lines, logger } = collector();
    const app = appWith(logger);
    await app.request("/api/bad");
    await app.request("/api/boom");
    expect(lines[0]).not.toMatch(/^ERROR/);
    expect(lines[1]).toMatch(/^ERROR/);
  });

  // 問い合わせ文字列には資格情報が載ることがある。そのまま残すと配ってしまう。
  test("問い合わせ文字列は残さない", async () => {
    const { lines, logger } = collector();
    await appWith(logger).request("/api/x?token=secret-value");
    expect(lines[0]).not.toContain("secret-value");
  });
  // パスの一部がそのまま資格情報になっている経路がある (共有 URL)。実際の
  // 値を書くと、ログを読める相手に共有先を配ってしまう。当たった型だけ残す。
  test("経路に埋め込まれた値は残さない", async () => {
    const { lines, logger } = collector();
    const app = new Hono();
    app.use(requestLog(logger));
    app.get("/s/:id", (c) => c.text("ok"));
    await app.request("/s/SECRET-SHARE-KEY");
    expect(lines[0]).not.toContain("SECRET-SHARE-KEY");
    expect(lines[0]).toContain("path=/s/:id");
  });

  // 型だけにすると tRPC が /api/trpc/* に潰れ、どの手続きが遅いのかが
  // 分からなくなる。ここは手続きの名前しか入らないので残す。
  test("tRPC は手続きの名前まで残す", async () => {
    const { lines, logger } = collector();
    const app = new Hono();
    app.use(requestLog(logger));
    app.all("/api/trpc/*", (c) => c.text("ok"));
    await app.request("/api/trpc/templates.sync");
    expect(lines[0]).toContain("path=/api/trpc/templates.sync");
  });
});

// yuniview は SERVER スパンを要求として数える。張られていないと、要求数も
// 遅さも失敗率も 0 に見える。
describe("要求のスパン", () => {
  const spans = memorySpans();
  beforeEach(() => spans.reset());

  test("要求ごとに SERVER スパンが 1 つでき、方法・経路・状態が載る", async () => {
    const { lines, logger } = collector();
    await appWith(logger).request("/api/x");

    const finished = spans.getFinishedSpans();
    expect(finished).toHaveLength(1);
    const [span] = finished;
    expect(span.kind).toBe(SpanKind.SERVER);
    expect(span.name).toBe("GET /api/x");
    expect(span.attributes).toEqual({
      "http.request.method": "GET",
      "http.route": "/api/x",
      "http.response.status_code": 200,
    });
    expect(span.status.code).toBe(SpanStatusCode.UNSET);
    // ログとトレースが同じ id で繋がること。
    expect(lines[0]).toContain(`trace_id=${span.spanContext().traceId}`);
  });

  // 4xx は呼ぶ側の誤り。失敗にすると、こちらの異常が埋もれる。
  test("5xx だけを失敗にする", async () => {
    const { logger } = collector();
    const app = appWith(logger);
    await app.request("/api/bad");
    await app.request("/api/boom");
    const [bad, boom] = spans.getFinishedSpans();
    expect(bad.attributes["http.response.status_code"]).toBe(400);
    expect(bad.status.code).toBe(SpanStatusCode.UNSET);
    expect(boom.attributes["http.response.status_code"]).toBe(500);
    expect(boom.status.code).toBe(SpanStatusCode.ERROR);
  });

  // 問い合わせ文字列・経路の値・Cookie・Authorization には資格情報が載る。
  // スパンは保存され、ログより広く読まれる。どれも載せないこと。
  test("資格情報になりうる値はスパンに載せない", async () => {
    const { logger } = collector();
    const app = new Hono();
    app.use(requestLog(logger));
    app.get("/s/:id", (c) => c.text("ok"));
    await app.request("/s/SECRET-SHARE-KEY?token=SECRET-QUERY", {
      headers: {
        Authorization: "Bearer SECRET-BEARER",
        Cookie: "session=SECRET-COOKIE",
      },
    });

    const [span] = spans.getFinishedSpans();
    expect(span.name).toBe("GET /s/:id");
    expect(span.attributes["http.route"]).toBe("/s/:id");
    const dumped = JSON.stringify({
      name: span.name,
      attributes: span.attributes,
      events: span.events,
    });
    expect(dumped).not.toContain("SECRET");
  });

  test("健康確認にはスパンを張らない", async () => {
    const { logger } = collector();
    await appWith(logger).request("/health");
    expect(spans.getFinishedSpans()).toHaveLength(0);
  });
});
