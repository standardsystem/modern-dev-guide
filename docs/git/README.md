# Git 入門 — 図で理解する分散バージョン管理

> **対象読者**:
> - PDS/GEN 世代管理、CVS/SVN 等の集中型 VCS、または「フォルダごとコピーして日付付ける」式のバージョン管理をしてきた方
> - `git pull` / `git push` は打てるが、内部で何が起きているか曖昧な方
> - rebase や reset で何度かやらかしたことがある方
>
> **本書のスタンス**:
> 「Git は単に **コミットという名のスナップショット** をリンクでつないだ DAG（有向非巡回グラフ）にすぎない」
> という構造を出発点に、コマンドが何を書き換えているのかを **図と物理レイアウト** で説明します。
>
> 「branch とは何か？」を **ポインタ** のレベルから腑に落としていきます。

---

## 章構成

| # | タイトル | 主な内容 |
|---|---|---|
| 1 | [Git とは何者か](01-what-is-git.md) | 集中型 VCS との違い、`.git/` の中身、コンテンツアドレス可能ストレージ |
| 2 | [3 つの作業領域](02-three-trees.md) | Working Tree / Index(Staging) / HEAD と `add` / `commit` の動き |
| 3 | [コミットと履歴グラフ](03-commits-and-history.md) | コミットの構造、親リンク、DAG としての履歴 |
| 4 | [ブランチとマージ](04-branching-and-merging.md) | ブランチの正体（ポインタ）、Fast-forward / 3-way マージ |
| 5 | [リモートとチーム開発](05-remote-and-collaboration.md) | origin、fetch / pull / push、Pull Request の流れ |
| 6 | [リベースと履歴の書き換え](06-rebase-and-rewriting.md) | rebase / cherry-pick / squash、共有履歴の rebase 禁則 |
| 7 | [取り消し・復旧](07-undo-and-recovery.md) | reset / revert / restore / reflog の使い分け |

---

## 全体像（先に一望する）

Git の世界には登場人物が多いように見えますが、整理するとこれだけです。

```mermaid
flowchart LR
  subgraph WT["Working Tree（編集中のファイル）"]
    F[file.txt]
  end
  subgraph IDX["Index / Staging Area<br/>(.git/index)"]
    S[ステージされた変更]
  end
  subgraph REPO[".git/objects<br/>（オブジェクトDB）"]
    direction TB
    C1[コミット A]
    C2[コミット B]
    C3[コミット C]
    C1 --> C2 --> C3
  end
  subgraph REF[".git/refs<br/>（ブランチ名 → コミット）"]
    M[main → C3]
    H[HEAD → main]
  end
  WT -- "git add" --> IDX
  IDX -- "git commit" --> REPO
  REPO -- "ref 更新" --> REF
  REF -- "git checkout / switch" --> WT
```

これだけ覚えれば、あとはコマンドが **どの矢印を動かしているか** を追うだけです。

---

## 集中型 VCS とのアーキテクチャ比較

```mermaid
flowchart TB
  subgraph CENT["集中型（CVS / Subversion）"]
    direction TB
    SRV[(中央サーバ<br/>完全な履歴)]
    W1[開発者 A<br/>作業コピー<br/>※最新版のみ]
    W2[開発者 B<br/>作業コピー<br/>※最新版のみ]
    SRV -.checkout/commit.- W1
    SRV -.checkout/commit.- W2
  end
  subgraph DIST["分散型（Git）"]
    direction TB
    ORG[(origin<br/>※ただの共有リポジトリ)]
    L1[(開発者 A<br/>ローカル<br/>履歴フルコピー)]
    L2[(開発者 B<br/>ローカル<br/>履歴フルコピー)]
    L1 <-.fetch/push.-> ORG
    L2 <-.fetch/push.-> ORG
    L1 <-.直接やり取りも可.-> L2
  end
```

**ポイント**:

- 集中型はサーバが「唯一の真実」。手元には最新版しかない。
- 分散型は **全員のローカルに完全な履歴のコピー** がある。`origin` は「みんなが集まる場所」として運用上選ばれているだけで、技術的には特別な存在ではない。
- そのため Git は **オフラインで全機能が動く**（log / diff / commit / branch がローカル完結）。

---

## COBOL / メインフレーム時代の世代管理との対比

| メインフレーム / PDS | Git |
|---|---|
| データセット名 `PROD.LIB.SRC(MEMBER1)` | ファイルパス + ブランチ名 |
| GDG（世代データ群） `LIB(+1)` `LIB(0)` `LIB(-1)` | コミットの親子リンク（無限世代） |
| ライブラリ管理製品（Endevor / Changeman 等）の昇格 | ブランチ → PR → main へのマージ |
| メンバ単位の比較ツール | `git diff` |
| メンバの「取り戻し」 | `git revert` / `git restore` |
| 月次バックアップテープ | `git clone` した別マシン（みんなが持っている） |

GDG が「過去 N 世代を自動で保持」する発想に近いですが、Git は **すべての世代を永遠に保持し、ツリー全体を 1 つの単位** として扱います。

---

## 教材内のコマンド表記

```powershell
$ git status              # PowerShell / bash 共通の表記
```

`$` はプロンプト記号です。実際に打ち込むのは `$` の後ろの部分です。
Windows の PowerShell でも、Git for Windows をインストールしていれば同じコマンドが動きます。

---

## 図版ギャラリー（PNG）

Mermaid を解釈できないビューワー向けに、要所の図を PNG でも用意してあります。
すべての図のソース（`.mmd`）と PNG は [images/](images/) にあります。

| 図 | 章 | プレビュー |
|---|---|---|
| 3 つの作業領域 | [2 章](02-three-trees.md) | ![](images/overview-three-areas.png) |
| オブジェクト Merkle 構造 | [1 章](01-what-is-git.md) | ![](images/objects-merkle.png) |
| ブランチはポインタ | [4 章](04-branching-and-merging.md) | ![](images/branch-pointers.png) |
| reset の 3 モード | [7 章](07-undo-and-recovery.md) | ![](images/reset-modes.png) |

PNG を再生成するには:

```powershell
cd tools/mermaid
pnpm install     # 初回のみ（Chromium ダウンロード含む）
pnpm run build
```

---

## 読み進め方

1. **まず 1 章** を読んで「Git は何を保存しているのか」を掴む
2. **2〜3 章** で `add` / `commit` の動きを完全に理解する
3. **4 章** でブランチを「ポインタ」として捉え直す
4. その後は必要に応じて 5〜7 章を参照

各章には末尾に **「手を動かして確かめる」** セクションがあります。空のディレクトリで実際に `git init` から試してみてください。
