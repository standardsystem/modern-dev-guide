# 3. コミットと履歴グラフ

> **この章のゴール**:
> - コミットが「親へのリンクを持つノード」であり、履歴全体は **DAG（有向非巡回グラフ）** であることを理解する
> - `git log` のさまざまな表示モードを使い分けられるようになる
> - マージコミットがなぜ「親が 2 つ」なのかを把握する

---

## 3.1 コミット 1 つの中身（おさらい）

```mermaid
flowchart LR
  C["commit<br/>tree: ttt...<br/>parent: ppp...<br/>author: kato &lt;...&gt;<br/>committer: kato &lt;...&gt;<br/>date: 2026-05-15T10:00<br/><br/>message: ログ機能を追加"]
```

コミットが保持しているのは **5 項目** だけ。

| フィールド | 内容 |
|---|---|
| `tree` | その時点のリポジトリ全体のスナップショット |
| `parent` | 親コミット（複数可・無しもあり） |
| `author` | 変更を書いた人・日時 |
| `committer` | 実際にコミット操作をした人・日時（rebase 時にズレる） |
| message | コミットメッセージ |

「親」が **複数になれる** のがポイントです。これがマージコミット。

---

## 3.2 一直線の履歴

最も単純な履歴です。

```mermaid
flowchart RL
  C1[C1<br/>初版]
  C2[C2<br/>機能A]
  C3[C3<br/>バグ修正]
  C4[C4<br/>機能B]
  C2 --> C1
  C3 --> C2
  C4 --> C3
  MAIN[main] -.指す.-> C4
  HEAD[HEAD] -.指す.-> MAIN
```

**矢印は「子 → 親」の方向** で書きます。これは Git の仕様で、各コミットは「自分の親」しか覚えていないからです。
`git log` で見ると新しい順に出てくるのは、最新コミットから親方向に辿っているからです。

> COBOL/GDG なら `LIB(0)` `LIB(-1)` `LIB(-2)` …と古い方向に番号が振られるのと同じ感覚です。

---

## 3.3 分岐がある履歴

ブランチを切って作業し、まだマージしていない状態:

```mermaid
gitGraph
  commit id: "C1"
  commit id: "C2"
  branch feature
  checkout feature
  commit id: "F1"
  commit id: "F2"
  checkout main
  commit id: "C3"
```

- main 側: `C1 → C2 → C3`
- feature 側: `C1 → C2 → F1 → F2`

両者の **共通祖先（merge base）** は `C2`。

---

## 3.4 マージコミット — 親が 2 つになる

feature を main にマージすると:

```mermaid
gitGraph
  commit id: "C1"
  commit id: "C2"
  branch feature
  checkout feature
  commit id: "F1"
  commit id: "F2"
  checkout main
  commit id: "C3"
  merge feature id: "M"
```

`M`（マージコミット）は **親を 2 つ持ちます**:

```mermaid
flowchart RL
  C1 --> nothing[ ]
  C2 --> C1
  C3 --> C2
  F1 --> C2
  F2 --> F1
  M["M<br/>マージコミット"]
  M -- "parent 1（main 側）" --> C3
  M -- "parent 2（feature 側）" --> F2
```

`M.tree` はマージ結果のスナップショット。`M` 自身に「差分」は入っておらず、あくまで **どの 2 系列を合流させたかの記録** です。

> マージコミットを **「歴史の Y 字路」** と覚えると分かりやすい。
> 2 本の系譜が合流して、その先は 1 本になる。

---

## 3.5 リポジトリ全体としては DAG

実際のプロジェクトでは複数ブランチ・複数マージが入り組みます。

```mermaid
gitGraph
  commit id: "C1"
  commit id: "C2"
  branch feature-a
  checkout feature-a
  commit id: "A1"
  commit id: "A2"
  checkout main
  branch feature-b
  checkout feature-b
  commit id: "B1"
  checkout main
  merge feature-a id: "M1"
  checkout feature-b
  commit id: "B2"
  checkout main
  commit id: "C3"
  merge feature-b id: "M2"
```

これでも本質は同じ。**全てのコミットが、必ず 1 つ以上の親をたどって最初のコミットに到達する DAG** です。

- **有向**（Directed） — 親方向のみ
- **非巡回**（Acyclic） — 自分自身の祖先になるコミットは存在しない（SHA で決まるので物理的に作れない）

これが「Git は履歴の DAG」と言われる所以です。

---

## 3.6 `git log` 各種

### 1. 基本

```powershell
$ git log
```

```
commit ccc... (HEAD -> main)
Author: kato <kato@example.com>
Date:   ...
    機能B

commit bbb...
Author: kato
    バグ修正
...
```

### 2. 1行ずつ + グラフ

```powershell
$ git log --oneline --graph --all --decorate
```

```
* ccc (HEAD -> main) 機能B
* bbb バグ修正
| * fff (feature) F2
| * eee F1
|/
* aaa 機能A
* iii 初版
```

ASCII アートですが、3.4 のマージ図と同じ構造を表しています。

| オプション | 意味 |
|---|---|
| `--oneline` | 1コミット1行に圧縮 |
| `--graph` | ASCII グラフを描く |
| `--all` | 全ブランチを表示 |
| `--decorate` | ブランチ名・タグを併記（最近の Git はデフォルト ON） |

### 3. ファイル指定

```powershell
$ git log -- path/to/file
$ git log -p -- path/to/file       # 差分付き
$ git log -L :funcName:file.go     # 特定関数の歴史
```

### 4. 作者・日付・メッセージで絞る

```powershell
$ git log --author="kato"
$ git log --since="2025-01-01" --until="2025-12-31"
$ git log --grep="バグ"           # コミットメッセージ
$ git log -S"functionFoo"          # その文字列を「追加・削除した」コミットを検索（pickaxe）
```

`-S` の pickaxe 検索は **「いつこの関数が消えたんだ…?」** を追うのに極めて強力です。

---

## 3.7 コミット ID の指定方法

Git は SHA-1 の **先頭数文字** だけでもコミットを特定できます（衝突しなければ）。
さらに「相対指定」も充実しています。

| 表記 | 意味 |
|---|---|
| `abc1234` | 完全 SHA の前方一致（最低 4 文字、衝突しなければ動く） |
| `HEAD` | 現在のコミット |
| `HEAD~1` | HEAD の **1 つ前**（親）。`HEAD~3` は 3 つ前 |
| `HEAD^` | HEAD の最初の親（`~1` と同じ） |
| `HEAD^2` | マージコミットの **2 つ目の親** |
| `HEAD@{2}` | reflog で 2 つ前の HEAD |
| `main..feature` | main にないが feature にあるコミット範囲 |
| `main...feature` | 両方にだけあるコミット（対称差） |

```mermaid
flowchart RL
  X[HEAD~2] --> Y[HEAD~1<br/>= HEAD^] --> Z[HEAD] --> N[ ]
```

```mermaid
flowchart RL
  P1[parent 1<br/>HEAD^1] --> M[マージコミット HEAD]
  P2[parent 2<br/>HEAD^2] --> M
```

> マージコミットで「main 側だけたどりたい」「feature 側だけたどりたい」を切り替えるのが `HEAD^1` / `HEAD^2`。

---

## 3.8 範囲指定 `A..B` と `A...B`

| 表記 | 意味（log の場合） |
|---|---|
| `A..B` | B から到達できるが A から到達できないコミット |
| `A...B` | どちらか一方からのみ到達できるコミット（対称差） |

```mermaid
flowchart LR
  C1 --> C2 --> C3
  C2 --> F1 --> F2
  A((A=C3)):::a
  B((B=F2)):::b
  classDef a fill:#fdd
  classDef b fill:#dfd
```

このとき:

- `C3..F2` → `{F1, F2}`（C3 から見て新しい部分）
- `F2..C3` → `{C3}`
- `C3...F2` → `{C3, F1, F2}`

**Pull Request の差分** は `main..feature`、つまり「main にないが feature にある分」です。

---

## 3.9 コミットメッセージの書き方（実務指針）

プロジェクトのルールに従うのが大前提ですが、広く使われている指針:

```
ログ機能を追加

ファイル名と関数名を含むログを stderr に出すようにした。
TRACE_FILE 環境変数を設定すると、そちらにも書き出す。

Refs: TICKET-1234
```

| 部位 | ルール |
|---|---|
| 1行目（subject） | 50 文字以内、本文と空行で区切る |
| 本文 | 「なぜ」を書く。「何を」はコードで分かる |
| 末尾 | チケット番号、関連 PR、Co-Authored-By など |

> COBOL/メインフレームのソース冒頭に書く「変更履歴コメント」がここに移動した、と捉えると馴染みやすい。

---

## 3.10 タグ — 重要コミットへの名札

リリース時など、特定コミットに名前を付けたいことがあります。

```powershell
$ git tag v1.0.0                # 軽量タグ
$ git tag -a v1.0.0 -m "初回リリース"  # 注釈付きタグ（推奨）
$ git push origin v1.0.0        # タグは明示的にプッシュ
```

```mermaid
flowchart RL
  C1 --> nothing[ ]
  C2 --> C1
  C3 --> C2
  C4 --> C3
  TAG[tag: v1.0.0] -.指す.-> C2
  MAIN[main] -.指す.-> C4
```

タグは「動かないブランチ」と思って差し支えありません。
ブランチが先頭を追って動くのに対し、**タグは打ったコミットに固定** されます。

---

## 3.11 手を動かして確かめる

```powershell
$ git init log-play
$ cd log-play
$ "a" | Out-File -Encoding utf8 -NoNewline f.txt; git add .; git commit -m "C1"
$ "b" | Out-File -Encoding utf8 -NoNewline f.txt; git add .; git commit -m "C2"

$ git checkout -b feature
$ "c" | Out-File -Encoding utf8 -NoNewline f.txt; git add .; git commit -m "F1"

$ git checkout main
$ "d" | Out-File -Encoding utf8 -NoNewline f.txt; git add .; git commit -m "C3"

$ git log --oneline --graph --all
* xxxx (HEAD -> main) C3
| * yyyy (feature) F1
|/
* zzzz C2
* wwww C1

$ git log main..feature       # feature だけにあるコミット
$ git log main...feature      # 両方の差分
```

---

## まとめ

- コミットは「メッセージ + tree + 親（複数可）」の薄いノード
- 履歴全体は **DAG**。サイクルは原理的に作れない
- マージコミットは親が 2 つ → Y 字路
- `git log --oneline --graph --all` を癖にすると履歴が読める
- 範囲指定 `A..B` と `A...B` の違いを押さえる

次章では、ブランチを「**コミットへのポインタ 1 個**」として捉え直し、`merge` の挙動を分解します。

→ [4. ブランチとマージ](04-branching-and-merging.md)
