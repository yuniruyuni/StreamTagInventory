import { initTRPC, TRPCError } from "@trpc/server";
import { traced } from "@/infra/tracing";
import type { Context } from "@/usecases/context";

const t = initTRPC.context<Context>().create();

export const router = t.router;

/**
 * 手続きごとに計測する。ここが presentation 層の境目。
 *
 * 認証の要否に関わらず掛けたいので、両方の procedure の土台にする。
 * 載せるのは手続きの名前と種別だけで、入力は載せない。
 */
const measured = t.procedure.use(({ path, type, next }) =>
  traced(`trpc.${path}`, () => next(), { "rpc.type": type }),
);
export const publicProcedure = measured;

/**
 * 認証済 procedure。`ctx.user` を non-nullable に narrow して下流に渡す。
 * 未認証は `TRPCError(UNAUTHORIZED)` で 401。
 *
 * jwt-auth middleware (ADR 0007) が `Authorization: Bearer <id_token>` を
 * 検証して user を ctx に乗せていれば認証済。検証失敗 / header 無し =
 * `ctx.user` は undefined のままなので、ここで弾く。
 */
export const protectedProcedure = measured.use(({ ctx, next }) => {
  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED" });
  }
  return next({
    ctx: {
      ...ctx,
      user: ctx.user,
    },
  });
});
