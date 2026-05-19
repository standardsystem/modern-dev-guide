# modern-dev-guide

> **メインフレーマー & 初心者向け** のエンジニア学習素材を、図版多めで生成・蓄積していくプロジェクトです。
> PostgreSQL / Git をはじめ、各種言語・ツール・概念の解説資料を扱います。

---

## このプロジェクトの目的

本プロジェクトは、次の 2 種類の読者を主な対象とした **学習素材** を蓄積する場所です。

1. **メインフレーマー** — レガシー業務システム（COBOL / VSAM / メインフレーム JCL 等）に長く携わってきたエンジニアが、モダンな技術スタック（RDB、Git、コンテナ、クラウド、Web 技術…）に **腑に落ちる形で** 移行できるよう支援する
2. **初心者** — 該当領域に初めて触れる人が、ツールの「使い方」だけでなく **「なぜそうなっているのか」「内部で何が起きているのか」** を、図を頼りに最初から構造として理解できるようにする

そのため、すべての教材は **「なぜそうなっているのか」「何が起きているのか」を物理レベル・構造レベルから説明する** ことを共通の方針としています。

教材の特徴:

- **対比で説明する** — 既知の概念（COBOL/VSAM/JCL や、初心者にとっての日常的なファイル操作など）と対応付けて新しい概念を紹介する
- **図版を多用する** — テキストだけでなく、Mermaid 図や PNG で視覚的に理解できるようにする
- **物理レイアウトに踏み込む** — 「ブラックボックスではない」と感じてもらうことを重視する
- **日本語で書く** — 対象読者は日本のエンジニア（経験者・初学者を問わず）

---

## ディレクトリ構成

```
.
├── README.md                          ← このファイル
├── docs/                              ← 教材本体（Markdown）
│   ├── git/                           ← Git 教材
│   │   ├── README.md                  ← Git 教材の目次
│   │   ├── 01-what-is-git.md
│   │   ├── 02-three-trees.md
│   │   ├── 03-commits-and-history.md
│   │   ├── 04-branching-and-merging.md
│   │   ├── 05-remote-and-collaboration.md
│   │   ├── 06-rebase-and-rewriting.md
│   │   ├── 07-undo-and-recovery.md
│   │   └── images/                    ← 図版（Mermaid ソース + 生成 PNG）
│   │       ├── *.mmd                  ← Mermaid ソース
│   │       └── *.png                  ← 生成された画像
│   └── postgres/                      ← PostgreSQL 教材
│       ├── README.md                  ← PostgreSQL 教材の目次
│       └── 01-vacuum-and-mvcc.md
├── tools/                             ← 教材ビルド用ツール
│   └── mermaid/                       ← Mermaid → PNG 変換セット
│       ├── package.json
│       └── README.md
└── .claude/                           ← Claude Code 設定
```

---

## 教材一覧

| 教材 | 対象テーマ | 想定読者 |
|---|---|---|
| [Git 入門 — 図で理解する分散バージョン管理](docs/git/README.md) | Git / 分散バージョン管理 | 集中型 VCS や PDS/GEN 管理経験者、初学者 |
| [PostgreSQL 入門 — 図で理解する追記型 RDB](docs/postgres/README.md) | RDB / MVCC / VACUUM / 追記型ストレージ | VSAM/ISAM 経験者、RDB 初学者 |

順次追加予定。

---

## 技術スタック

Markdown ベースのドキュメントプロジェクトで、ビルドツールは最小限です。

| ツール | 用途 | 必須? |
|---|---|---|
| [Node.js](https://nodejs.org) (v20+) | Mermaid CLI 実行 | 図版を PNG にする時のみ |
| [pnpm](https://pnpm.io) | Node 依存管理 | 同上 |
| [mise](https://mise.jdx.dev) | ツールバージョン管理 | 任意 |

Markdown を **読むだけ** なら何もインストール不要です。GitHub / VSCode の Markdown プレビューで
Mermaid 図はそのままレンダリングされます。

### 図版の PNG 化（任意）

Mermaid 図を PNG にしたい場合は、`tools/mermaid/` で以下を実行します。

```powershell
cd tools/mermaid
pnpm install
pnpm run build       # docs/**/images/*.mmd → 同ディレクトリに *.png を出力
```

詳しくは [tools/mermaid/README.md](tools/mermaid/README.md) を参照。

### mise を使う場合

```toml
# mise.toml（プロジェクトルートに置く例）
[tools]
node = "20"
pnpm = "10"
```

```powershell
mise install
```

---

## 執筆ガイドライン

新しい教材を書くときの指針です。

1. **テーマごとに `docs/<topic>/` フォルダを作る** — Git は `docs/git/`、PostgreSQL は `docs/postgres/`
2. **フォルダ直下の `README.md` を目次にする** — 章構成・全体像・読み進め方をここに書く
3. **各章は `NN-<kebab-case>.md` で番号を付ける** — 例: `01-what-is-git.md`、`01-vacuum-and-mvcc.md`
4. **冒頭に「対象読者」と「本書のスタンス」を書く**
5. **章内も目次から始める** — Markdown のアンカーリンクで飛べるように
6. **対比で語る** — 「VSAM の REWRITE で言えば〜」「JCL の SYSPROC のように〜」「身近な例で言えば〜」
7. **図を惜しまない** — 概念図は Mermaid、コマンド出力例はコードブロックで
8. **物理に踏み込む** — 「内部では何が起きているのか」を必ず一度は説明する
9. **コマンド例は実行可能な形で** — シェルプロンプト記号 `$` を付け、コピペできるように

---

## ライセンス

社内利用を想定した教材です。社外公開する場合は別途相談してください。
