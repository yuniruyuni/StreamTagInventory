# CLAUDE.md

## Project Overview

StreamTagInventory — Twitch 配信者向けのカテゴリ・タグ管理ツール。テンプレートを事前作成し、ワンクリックで配信設定を適用できる。

## Tech Stack

- **Runtime/Package Manager:** Bun (workspaces: client, server, e2e)
- **Frontend:** React 19 + TypeScript + Tailwind CSS v4
- **Backend:** Hono + tRPC + PostgreSQL
- **Linting/Formatting:** Biome (`biome.jsonc`)
- **Testing:** bun:test (unit), Playwright (e2e)
- **i18n:** i18next + react-i18next (ja/en)
- **DB Migration:** pgschema (declarative)
- **Deployment:** Docker (distroless) → GHCR → VPS (yunirun)

## Commands

```bash
bun run watch:run     # 開発サーバー起動（client bundle/tailwind + server --watch）
bun run build         # プロダクションビルド（client → static/, server → dist/server）
bun run check         # 全チェック並列実行（type + lint + test）
bun run check:type    # TypeScript 型チェック (全ワークスペース)
bun run check:lint    # Biome lint (全ワークスペース)
bun run check:test    # ユニットテスト (全ワークスペース)
bun run check:e2e     # Playwright e2e テスト
bun run fix:lint      # Biome auto-fix (全ワークスペース)
```

## Project Structure

```
├── package.json              # ワークスペースルート
├── biome.jsonc               # 共有 Biome 設定
├── docker-compose.yml        # ローカル開発（server + migration + postgres）
├── Dockerfile                # プロダクション（client build + server compile + distroless）
├── Dockerfile.migration      # pgschema migration
├── schema/
│   ├── main.sql              # pgschema エントリーポイント
│   └── tables/               # テーブル定義
│
├── client/                   # フロントエンド
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.tsx          # エントリーポイント
│       ├── index.css          # Tailwind @theme 定義
│       ├── components/        # 共有 UI コンポーネント
│       ├── api/               # Twitch API クライアント (SWR)
│       ├── model/             # ドメインモデル
│       ├── hooks/             # カスタムフック
│       ├── i18n/              # 翻訳設定 + locales
│       └── ...                # Feature ディレクトリ
│
├── server/                   # Hono + tRPC バックエンド
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts           # エントリーポイント
│       ├── context.ts         # コンテキスト構築
│       ├── infra/             # DB, Logger, Tracing (OpenTelemetry)
│       ├── models/common/     # ID, Fail, Result, Cursor
│       ├── repositories/      # データアクセス層
│       ├── usecases/          # ユースケースランナー
│       └── presentation/      # Hono app + tRPC routers
│
└── e2e/                      # Playwright テスト
    ├── package.json
    ├── playwright.config.ts
    ├── *.spec.ts
    ├── scenarios/
    ├── screens/
    └── mocks/
```

## Architecture Patterns

- **Bun ワークスペース**: `client/` + `server/` + `e2e/` のモノレポ
- **Hono サーバー**: API + 静的ファイル配信を単一サーバーで処理（Nginx 廃止）
- **クリーンアーキテクチャ** (server): models → repositories → usecases → presentation
- **能力マーカー**: `DbReadCtx` / `DbWriteCtx` / `ServiceCtx` でリポジトリメソッドのスコープ制御
- **Repository は標準メソッド + spec object**: `findByXxx` 等を生やさず `get(spec)` / `list(spec, cursor)` / `count(spec)` / `upsert(model)` / `delete(spec)` のみ。詳細は `docs/architecture.md`
- **共有 UI コンポーネント** (`client/src/components/`): Tailwind + CSS 変数によるカスタムデザインシステム
- **Feature ディレクトリ**: 各機能は `component.tsx` + `index.ts` + テスト + サブコンポーネントで構成
- **カスタムフック**: ビジネスロジックを `use*.ts` に抽出
- **状態管理**:
  - テンプレート本体と postTemplate は **Y.Doc (Yjs CRDT) + y-indexeddb ローカル永続化 + tRPC でサーバ同期** ([ADR 0004](./docs/adr/0004-local-first-sync-with-yjs.md))。`client/src/sync/` に templateDoc / TemplateDocProvider / TRpcSyncProvider / useTemplates / usePostTemplate
  - Twitch API レスポンスは SWR
  - 認証 (Twitch identity) は `TwitchAuthProvider` で React Context 配信、id_token を sessionStorage + Bearer ([ADR 0007](./docs/adr/0007-stateless-jwt-bearer-no-server-session.md))
  - `localStorage` は PR 7 以前の旧テンプレートの rollback 用に 30 日残置 (`Migration/` で自動移行 + `cleanupLegacyStorage` で起動時削除)
- **パスエイリアス**: `~/*` → `./src/*` (`client/tsconfig.json`)

**新規 Repository / Usecase / Model を追加する前に必ず [`docs/architecture.md`](./docs/architecture.md) を読むこと**。Spec パターン / 標準メソッド / Pagination / Usecase phase / Result-Fail の規約をまとめてある。

## Architecture Decision Records (ADR)

横断的な設計判断（複数の選択肢から片方を選んだ経緯、将来の作業を制約する取り決め）は [`docs/adr/`](./docs/adr/) に ADR として記録する。

- 判断基準・ステータス・ファイル命名・作成フローは [`docs/adr/README.md`](./docs/adr/README.md) を参照
- 雛形は [`docs/adr/template.md`](./docs/adr/template.md)
- **既存 ADR の本文は書き換えず、判断を覆すときは新 ADR を書いて旧 ADR の `superseded_by` を更新** する
- 実装前に関連 ADR がないか確認し、`docs/plans/` や `docs/architecture.md` からは該当 ADR へリンクを張る

## Theme Colors (`client/src/index.css`)

CSS 変数として定義。コンポーネントでは Tailwind クラス (`bg-surface`, `text-primary`, `border-border` 等) で参照する。
- `surface` / `surface-alt` / `surface-muted`: 背景色
- `primary` / `secondary` / `error`: アクセントカラー
- `on-surface` / `text-*` / `neutral-*`: テキスト・中立色
- `border` / `focus-ring`: ボーダー・フォーカス

## 認証フロー (ADR 0007)

stateless JWT Bearer 方式。サーバー側に session / nonce 表は持たない。

1. client 起動 → `TwitchAuthProvider` が sessionStorage に id_token / access_token が居るか確認
2. 未ログイン: `crypto.randomUUID` で nonce を生成して `sessionStorage.oauth_nonce` に保管、Twitch OIDC authorize URL (implicit hybrid, `response_type=token id_token`) を用意して Entrance に表示
3. Twitch → localhost/#access_token=...&id_token=... でコールバック。client は id_token の `nonce` claim を sessionStorage の保存値と照合 (mix-up 防止)、成功したら `twitch-id-token` / `twitch-auth` を sessionStorage に保管
4. tRPC link が全リクエストに `Authorization: Bearer <id_token>` を付与、server は毎回 `jose.jwtVerify` で署名 / iss / aud / exp を検証して `sub` を UserContext.id に乗せる (DB I/O なし)
5. id_token の `exp` 失効 → 次の `auth.me` が 401 → provider の Phase B で sessionStorage を掃除して Entrance へ戻る

関連 ADR:
- [ADR 0002](./docs/adr/0002-server-does-not-hold-twitch-tokens.md) — Twitch トークンを DB に保存しない
- [ADR 0006](./docs/adr/0006-session-token-via-bearer-header.md) — session token を Authorization: Bearer (0007 で supersede 済、形は継承)
- [ADR 0007](./docs/adr/0007-stateless-jwt-bearer-no-server-session.md) — サーバ session 撤去、id_token を直接 Bearer に

DB 表は `template_docs` (Y.Doc バイナリ、PK = Twitch user id) **1 枚のみ**。users 表も ADR 0007 で撤去。

## 環境変数

### Server (Cloud Run `cloudrun.yaml` / `cloudrun-job.yaml` / docker-compose)

| env | 意味 | source |
|---|---|---|
| `TWITCH_CLIENT_ID` | id_token の `aud` 検証用。公開値なので平文 value | cloudrun.yaml の env 直書き |
| `APP_BASE_URL` | server 側参照用の自身の base URL。現状未使用だが server code に残る | cloudrun.yaml の env 直書き |
| `PGHOST` / `PGPORT` | libpq。production は cloudflared sidecar 経由で `localhost:5432` | cloudrun*.yaml 直書き (空なら default) |
| `DB_USER` / `DB_NAME` | DB ロール / DB 名。現状 `stream_tag_inventory` 単一ユーザー | cloudrun*.yaml 直書き |
| `DB_PASSWORD` | DB パスワード。**末尾改行込みで格納されている** ため code 側で trim (後述) | Secret Manager (`stream-tag-inventory-db-password`) |
| `SKIP_DB_VERIFY` | `=1` で起動時 `SELECT 1` 検証を skip。e2e / docker smoke 用 | CI ワークフロー env |
| `OTEL_EXPORTER_OTLP_ENDPOINT` / `OTEL_EXPORTER_OTLP_INSECURE` / `OTEL_SERVICE_NAME` | トレースの送り先 (OTLP/gRPC)。本番は yunirun が `unix:///run/yuniview-otlp/http.sock` / `true` / `tags` を入れる。**ENDPOINT が無ければ計装ごと無効** (`server/src/infra/tracing/`)。要求ごとの SERVER スパンを yuniview が要求として数える | yunirun が注入 |

### Client (build-time 埋込)

`client/bin/build.ts` が `--define` で inline する allowlist キー。production deploy では `deploy.yml` が `build_args` で指定 (`.github/workflows/build-image.yml` 参照):

- `BUN_PUBLIC_TWITCH_CLIENT_ID`: authorize URL 構築用
- `BUN_PUBLIC_APP_BASE_URL`: redirect_uri 構築用 (production は `https://tags.yuniruyuni.net`)
- `NODE_ENV`: React の dev/prod 切替

**Dockerfile の ARG 同名 + build-arg 経由でしか production 値は入らない**。未指定だと `http://localhost:3000` が焼き込まれて Twitch redirect が壊れる。

## Cloudflare (production)

- **Cache Rule**: Cloudflare 側で `/api/*` Bypass を設定。origin の `Cache-Control: no-store` + `Vary: Authorization` が利かない場合 `api/*` が中間 CDN にキャッシュされ、他ユーザーに user 情報が混じる事故に繋がる
- **Insights beacon**: `static.cloudflareinsights.com/beacon.min.js` が Cloudflare プロキシで自動注入される。CSP の `scriptSrc` / `connectSrc` で許可済 (`server/src/presentation/index.ts`)
- **Access (DB Tunnel)**: Cloud Run → `db.yuniruyuni.net` は Cloudflare Access 経由のトンネル。cloudflared サイドカーが client ID / secret で認証。secret のみ Secret Manager (`cf-db-access-client-secret`)、client ID は GitHub Actions secret `CF_DB_ACCESS_CLIENT_ID` から deploy 時に埋め込む

## Testing

- **Unit**: `client/src/**/*.test.ts(x)` — Happy DOM + Testing Library + bun-bagel (fetch mock)
- **E2E**: `e2e/*.spec.ts` — Playwright (chromium)。スナップショットは gitignore 対象、CI で再生成
- **E2E セレクタ**: `.navbar`, `button.avatar`, `.dropdown-content`, `.card` 等の識別クラスを使用

## CI (.github/workflows/)

- `ci.yml`: test (type / lint / unit / build) → e2e → security (bun audit) → docker smoke → **deploy** (main への push のみ)
- `deploy-yunirun.yml`: `workflow_call` (+ 手動の `workflow_dispatch`)。build-image.yml で app / migration image を GHCR に push → opkssh (OIDC) で VPS に入り `yunirun deploy <sha>`
- `build-image.yml`: 再利用 workflow (GHCR push)
- `security.yml`: 週次の `bun audit` (schedule + workflow_dispatch)。デプロイには関与しない
- `vrt.yml`: Visual Regression Testing (easy-vrt)。deploy のゲートではない
- `schema-plan.yml`: PR 上で pgschema plan をコメント表示

デプロイは `push` では直接起動しない。`ci.yml` の test / e2e / security / docker が
すべて成功した main への push だけが `deploy-yunirun.yml` を呼ぶ。VPS 側
(`yuniruyuni.net` の `nixos/services/yunirun.nix`) は OIDC の `sub`
(`repo:yuniruyuni@85034901/StreamTagInventory@836372101:ref:refs/heads/main`) を
完全一致で照合するので、deploy job に `environment:` を付けてはいけない。
`pgschema/pgschema` は `Dockerfile.migration` / `schema-plan.yml` で digest pin している。

## Cloud Run デプロイの注意点 (旧構成。VPS 移行済みで参考情報)

今後の refactor で再発させてはいけない落とし穴。命名・環境変数・memory・パスワードの扱いを間違えるとデプロイが壊れる。

### 命名の一貫性

`deploy.yml` の `env.SERVICE_NAME` / `cloudrun.yaml` の `metadata.name` / `cloudrun-job.yaml` の `metadata.name` は 3 箇所で対応している必要がある。命名を変更する場合は 3 箇所同時に変更する。

- Service: `${SERVICE_NAME}` (= `stream-tag-inventory`)
- Migration Job: `${SERVICE_NAME}-migration` (= `stream-tag-inventory-migration`)

`deploy.yml` の `gcloud run jobs execute "${SERVICE_NAME}-migration"` で参照される名前と yaml の `metadata.name` が一致しないとデプロイが失敗する。

### memory の最低要件

Cloud Run **gen2 実行環境は合計 512Mi 以上の memory** が必須 (CPU always allocated の制約)。
`cloudrun-job.yaml` の migration container は明示的に `memory: "512Mi"` 以上を指定すること。`resources` ブロックを省略すると gen2 要件を満たさずにデプロイが失敗する。

### `PORT` 環境変数

`PORT` は **Cloud Run の予約環境変数** で、`containerPort` から自動注入される。`cloudrun.yaml` の `env` に `PORT` を追加してはいけない (起動失敗の原因)。
server 側は `process.env.PORT ?? 3000` で受け取るため、開発時は環境変数で上書き可能だが、本番 yaml では設定不要。

### DB 接続用の環境変数

server (`server/src/infra/db/index.ts`) / migration (`bin/migrate.sh`) は以下の env で接続情報を受け取る:

- `PGHOST` / `PGPORT`: libpq 標準。cloudflared サイドカー経由で `localhost:5432` を参照
- `DB_USER`: DB ロール名 (service = `stream_tag_inventory_app`, migration = `stream_tag_inventory`)
- `DB_NAME`: データベース名 (`stream_tag_inventory`)
- `DB_PASSWORD`: 下記のとおり owner / app user で secret を切り替える

### DB パスワードの使い分け

least privilege の原則に従い owner と app user を分離している ([ADR 0008](./docs/adr/0008-cloud-run-service-connects-as-dml-only-app-user.md)):

- **migration job** (`cloudrun-job.yaml`): `stream_tag_inventory` (owner, DDL 可) + `stream-tag-inventory-db-password`
- **service** (`cloudrun.yaml`): `stream_tag_inventory_app` (DML のみ) + `stream-tag-inventory-db-app-password`

DB 側の user 定義 / GRANT / パスワード set は本 repo では管理しておらず、**infra repo (`yuniruyuni.net`) の `nixos/services/postgresql.nix`** で宣言的に扱われる。`postgresql-app-credentials` systemd oneshot が activation 毎に両 user のパスワードを age secret から `ALTER USER` で反映し、app user には `SELECT/INSERT/UPDATE/DELETE ON ALL TABLES` + `ALTER DEFAULT PRIVILEGES` (将来の table/sequence 自動追従) を付与する。

**パスワード値の同期は手動運用**: age secret (NixOS 側の source of truth) と GCP Secret Manager (`stream-tag-inventory-db-password` / `stream-tag-inventory-db-app-password`) の値は自動同期されない。片方を rotate したらもう片方にも同値を put し直す必要がある。ズレると Cloud Run 起動時の `SELECT 1` で `FATAL: password authentication failed` になる。

### DB パスワード rotate 時の手順

age secret を rekey した場合の典型フロー:

1. infra repo 側で age secret を更新 → NixOS activation で `ALTER USER` 走行 (DB 側の値が変わる)
2. 同じ値を GCP Secret Manager に新 version として put: `printf '%s' '<new-pw>' | gcloud secrets versions add stream-tag-inventory-db-app-password --data-file=-` (末尾改行込みで揃えるか、末尾改行なしで put するかは既存値の shape に合わせる — 後述)
3. Cloud Run を re-deploy (service は起動時に最新 version を fetch)
4. Cloud Run logs で `Database ready` が出ることを確認

### DB_PASSWORD の末尾改行に注意

Secret Manager の `stream-tag-inventory-db-password` / `stream-tag-inventory-db-app-password` は **値の末尾に `\n` が含まれた形で格納** されている (33 bytes = 32 char + `\n`)。Cloud Run はそのまま env に注入するため、素の `PGPASSWORD` には改行が乗る。

- `pg` (Node) は改行を trim せず、認証で `"FATAL: password authentication failed"` になる
- 過去のデプロイが通っていたのは pgschema の Go client が内部で whitespace を trim していたため

対応: `server/src/infra/db/index.ts` および `bin/migrate.sh` の両方で、env から読んだ直後に `.replace(/[\r\n]+$/, "")` / `printf '%s'` で trim してから使う。secret 側を改行なしで再作成するのが根本だが、既存値を壊したくないため code 側で吸収する運用。

### cloudflared サイドカー

DB アクセスは Cloudflare Tunnel 経由で `db.yuniruyuni.net` へ接続する。`cloudrun.yaml` と `cloudrun-job.yaml` の **両方** に `cloudflared` サイドカーが必要。

認証情報の置き場所が 2 つに分かれている点に注意:

- `TUNNEL_SERVICE_TOKEN_SECRET` → Secret Manager の `cf-db-access-client-secret` を `secretKeyRef` で参照
- `TUNNEL_SERVICE_TOKEN_ID` → yaml には `CF_DB_ACCESS_CLIENT_ID_PLACEHOLDER` と書いておき、`deploy.yml` が GitHub Actions secret `CF_DB_ACCESS_CLIENT_ID` で `sed` 置換する

client ID は `CF-Access-Client-Id` ヘッダで送られる識別子で単体では認証に使えないため、Secret Manager の active version 課金 ($0.06/version/月) を避けてこちら側に置いている。public repo なので値そのものは commit しない。

### pgschema の declarative GRANT と role 宣言

table への `GRANT` と `ALTER DEFAULT PRIVILEGES` は `schema/tables/*.sql` 内に宣言することで pgschema が diff 管理する ([ADR 0009](./docs/adr/0009-declarative-per-table-grant-via-pgschema.md))。per-table GRANT を追加・削除・変更するとそのまま migration plan に乗る。

**制約**: pgschema の plan phase は embedded plan DB に desired state を一度流して validation するため、参照する role が plan DB に存在しないと `role does not exist` で fail する。

**対応**: `schema/tables/000_roles.sql` で role を宣言してから GRANT を書く。

```sql
-- schema/tables/000_roles.sql
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'stream_tag_inventory') THEN
    CREATE ROLE stream_tag_inventory;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'stream_tag_inventory_app') THEN
    CREATE ROLE stream_tag_inventory_app;
  END IF;
END
$$;
```

ポイント:

- PostgreSQL は `CREATE ROLE IF NOT EXISTS` を native にサポートしないため DO block で冪等化する。本番 migration の embedded plan DB は毎回 fresh なので裸でも動くが、unit test (`server/test/helpers/pgschema.ts`) は target DB 自身を `--plan-host` に指定するため、既存 role との衝突を避ける必要がある
- pgschema の dump scope は指定 schema (= public) 配下のオブジェクトに限定されるため、**この role 作成は plan DB でのみ意味を持ち target DB の diff plan には含まれない**
- target DB 側の role 定義・password・`GRANT CONNECT ON DATABASE` / `GRANT USAGE ON SCHEMA public` は **infra repo (`yuniruyuni.net/nixos/services/postgresql.nix`) が source of truth**。app repo の role 宣言は plan DB をダマすためだけの存在
- ファイル名の `000_` prefix は `\i tables/` の alphabetical ロード順で role 宣言が GRANT より先に走ることを保証するため

### schema 変更の migration 落とし穴

`schema/tables/` を declarative 編集して `pgschema` で反映する構造のため、**既存行がある状態で NOT NULL 列を追加すると migration が fail する**。具体的には:

- 新しい列を `NOT NULL` で追加 → 既存行の値を埋められず `ALTER TABLE ... ADD COLUMN ... NOT NULL` が ERROR
- 同様に型を互換性のない形に変える (TEXT → BYTEA など) も既存値で fail する可能性
- 列の型変更 (UUID ↔ TEXT 等) は pgschema が ALTER で差し替えようとしても既存値が cast できないと fail

対策 (先に検討すべき順):

1. **`DEFAULT` 付きで追加** — 安全かつ自動。値が意味を持たない時のみ使える (例: hash 列など "意味的に空" が許されない列には不向き)
2. **2 段階 migration** — PR を分けて NULL 許容で追加 → backfill → NOT NULL に変更
3. **`TRUNCATE <table>` / `DROP TABLE IF EXISTS` を deploy 前に実行** — ユーザーデータが失われてもよい段階 (pre-GA / session / nonce 等の ephemeral 表) でのみ許容。`bin/migrate.sh` の先頭に psql で書くのが定石。**deploy 成功後は即 revert** (残すと毎 deploy でデータが消える)

### 現スキーマ (ADR 0007 以降)

- `template_docs` — Y.Doc バイナリ。PK = `user_id TEXT` (Twitch user id 直接)
- それ以外の表は無し (ADR 0007 で `users` / `sessions` / `oidc_nonces` を撤去)

PR 4 時点の `sessions.token_hash NOT NULL` 追加では、production の `sessions` が空だったため migration が通った。同様の変更で行が既にある場合は上記のいずれかを選ぶこと。
