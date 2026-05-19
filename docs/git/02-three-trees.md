# 2. 3 つの作業領域 — Working Tree / Index / HEAD

> **この章のゴール**:
> - `git add` と `git commit` が **どこからどこへ** ファイルを動かしているかを完全に把握する
> - `Index`（= ステージングエリア）の正体を理解する
> - `git status` の出力を読み解けるようになる

---

## 2.1 まず全体図

Git の作業は **3 つの領域** の間でデータが行き来する、という構造です。

```mermaid
flowchart LR
  WT["Working Tree<br/>(編集中のファイル)"]
  IDX["Index / Staging<br/>(.git/index)"]
  HEAD["HEAD<br/>(最新コミットの tree)"]

  WT -- "git add" --> IDX
  IDX -- "git commit" --> HEAD
  HEAD -- "git checkout / restore" --> WT
  HEAD -- "git reset" --> IDX
  IDX -- "git restore --staged" --> WT
```

矢印を全部覚える必要はありません。**「左から右が記録、右から左が取り戻し」** とざっくり把握すれば OK です。

---

## 2.2 それぞれの正体

### Working Tree（作業ツリー）

エディタで開いて編集する、ふつうのファイル群。`.git/` の外にある。

```mermaid
flowchart TB
  subgraph FS["ファイルシステム"]
    A[README.md]
    B[src/main.go]
    C[.gitignore]
  end
```

ここでファイルを書き換えても、Git からすると **まだ何も起きていない** 状態です。

### Index（インデックス / ステージングエリア）

`.git/index` という **1 つのバイナリファイル**。
「次のコミットに含める予定のスナップショット」を保持しています。

```mermaid
flowchart TB
  subgraph IDX[".git/index"]
    L1[README.md  ← blob hash, mtime, mode]
    L2[src/main.go ← blob hash, mtime, mode]
    L3[.gitignore  ← blob hash, mtime, mode]
  end
```

中身はファイル一覧 + 各ファイルの「**現在ステージ中の blob ハッシュ**」+ メタ情報。
**「次にコミットすると、この内容がそのまま tree になる」** と覚えてください。

### HEAD

`.git/HEAD` というテキストファイル 1 行。

```
ref: refs/heads/main
```

これは **「今 main ブランチにいて、main は最新コミット abc123 を指している」** という間接参照です。

```mermaid
flowchart LR
  HEAD["HEAD<br/>'ref: refs/heads/main'"]
  MAIN["refs/heads/main<br/>'abc123...'"]
  COMMIT["commit abc123<br/>tree: ttt...<br/>parent: ..."]
  TREE["tree ttt<br/>README.md ...<br/>src/ ..."]
  HEAD --> MAIN --> COMMIT --> TREE
```

「HEAD」と言うとき、文脈で次の 3 つを指し分けています:

1. `.git/HEAD` ファイルそのもの
2. その先のブランチ（例: main）
3. さらにその先のコミット

---

## 2.3 `git add` が何をしているか

ファイルを編集したら、Git は何を見ているのでしょうか。

### 編集前の状態

```mermaid
flowchart LR
  subgraph WT["Working Tree"]
    W["README.md<br/>'hello'"]
  end
  subgraph IDX["Index"]
    I["README.md → blob 8d0e4..."]
  end
  subgraph H["HEAD のコミット"]
    HC["README.md → blob 8d0e4..."]
  end
  W -. ハッシュ一致 .- I
  I -. ハッシュ一致 .- HC
```

3 つの領域すべてで `README.md` の内容が一致しています。`git status` は「nothing to commit」と言います。

### Working Tree だけ編集した状態

```mermaid
flowchart LR
  subgraph WT["Working Tree"]
    W["README.md<br/>'hello world'"]
  end
  subgraph IDX["Index"]
    I["README.md → blob 8d0e4..."]
  end
  subgraph H["HEAD のコミット"]
    HC["README.md → blob 8d0e4..."]
  end
  W -. ★不一致.- I
  I -. 一致 .- HC
```

`git status` の出力:

```
Changes not staged for commit:
  modified:   README.md
```

「変更されているがステージされていない」= **WT と Index が違う**、という意味です。

### `git add README.md` した直後

```mermaid
flowchart LR
  subgraph WT["Working Tree"]
    W["README.md<br/>'hello world'"]
  end
  subgraph IDX["Index"]
    I["README.md → blob 7c5a9..."]
  end
  subgraph H["HEAD のコミット"]
    HC["README.md → blob 8d0e4..."]
  end
  subgraph OBJ["objects/ に新規追加"]
    NEW["blob 7c5a9...<br/>'hello world'"]
  end
  W -. 一致 .- I
  I -. ★不一致 .- HC
```

ポイント:

1. `git add` は **新しい blob を `objects/` に書き込む**（中身そのものを CAS に保存）
2. **`index` を書き換える** — `README.md` の参照先を新しい blob ハッシュに更新
3. **Working Tree は何も変わらない**

`git status` の出力:

```
Changes to be committed:
  modified:   README.md
```

「コミット予定の変更」= **Index と HEAD が違う**、という意味です。

---

## 2.4 `git commit` が何をしているか

`git commit -m "msg"` で Git がやることは決まりきっています。

```mermaid
sequenceDiagram
  participant U as ユーザー
  participant I as Index
  participant O as .git/objects
  participant R as refs/heads/main
  participant H as .git/HEAD

  U->>I: git commit -m "msg"
  I->>O: Index の内容から tree オブジェクトを作る
  O-->>I: tree SHA = ttt...
  I->>O: commit オブジェクトを作る<br/>(tree=ttt, parent=旧main, msg)
  O-->>I: commit SHA = ccc...
  I->>R: refs/heads/main を ccc... に更新
  Note over H: HEAD は main を指すまま
```

つまり commit とは:

1. **Index の内容そのまま** を tree オブジェクトとして保存
2. その tree を指す **commit オブジェクト** を作成（メッセージ・親・author 等を添える）
3. **現在のブランチ（HEAD が指す ref）を新しいコミットに更新**

これだけです。

### コミット後の状態

```mermaid
flowchart LR
  subgraph WT["Working Tree"]
    W["README.md<br/>'hello world'"]
  end
  subgraph IDX["Index"]
    I["README.md → blob 7c5a9..."]
  end
  subgraph H["新HEAD のコミット"]
    HC["README.md → blob 7c5a9..."]
  end
  W -. 一致 .- I
  I -. 一致 .- HC
```

3 つともピタリ揃った状態に戻り、`git status` は再び「clean」になります。

---

## 2.5 `git status` の読み方

Git が見せる状態は実は「**3 つの領域のどことどこが違うか**」をテキスト化したものです。

```mermaid
flowchart TB
  WT["Working Tree"]
  IDX["Index"]
  HEAD["HEAD"]
  WT --"WT と Index の差"--> X1[【Changes not staged】]
  IDX --"Index と HEAD の差"--> X2[【Changes to be committed】]
  WT --"Index/HEAD 両方に無い"--> X3[【Untracked files】]
```

| 表示 | 意味 |
|---|---|
| `Changes to be committed` | Index ≠ HEAD（add 済み、未 commit） |
| `Changes not staged for commit` | WT ≠ Index（編集済み、未 add） |
| `Untracked files` | WT にあるが Index にも HEAD にも無い |

3 つの領域を頭にイメージしながら読むと、突然 `git status` の出力が「**この 3 領域のどこが揃っていないか**」のレポートに見えてきます。

---

## 2.6 よく使うコマンド一覧（領域別）

```mermaid
flowchart LR
  WT[Working Tree]
  IDX[Index]
  HEAD[HEAD]

  WT -->|"git add &lt;file&gt;"| IDX
  IDX -->|"git commit"| HEAD
  IDX -->|"git restore --staged &lt;file&gt;"| WT
  HEAD -->|"git restore &lt;file&gt;"| WT
  HEAD -->|"git reset HEAD &lt;file&gt;"| IDX
  HEAD -->|"git checkout &lt;commit&gt; -- &lt;file&gt;"| WT
```

| やりたいこと | コマンド |
|---|---|
| 全変更をステージ | `git add -A` |
| 特定ファイルだけステージ | `git add path/to/file` |
| ステージを取り消す（WT は残す） | `git restore --staged <file>` |
| 編集を破棄して HEAD に戻す | `git restore <file>` |
| 2 領域を一気に揃える（破壊的） | `git checkout HEAD -- <file>` |
| 何が違うかを見る（WT vs Index） | `git diff` |
| 何が違うかを見る（Index vs HEAD） | `git diff --staged` |
| 全部見る（WT vs HEAD） | `git diff HEAD` |

> **教訓**: `git diff` だけ打って「変更が出てこない」と慌てるのは、Index にステージ済みだからです。
> `git diff --staged` を見ましょう。

---

## 2.7 手を動かして確かめる

```powershell
$ mkdir three-trees
$ cd three-trees
$ git init

# 編集
$ "v1" | Out-File -Encoding utf8 -NoNewline a.txt

# 3領域の状態を確認
$ git status                 # → Untracked

$ git add a.txt
$ git status                 # → Changes to be committed
$ git ls-files --stage       # ← Index の中身を直接見る

$ git commit -m "v1"

# 再編集
$ "v2" | Out-File -Encoding utf8 -NoNewline a.txt
$ git diff                   # WT vs Index
$ git diff --staged          # Index vs HEAD (まだ何も出ない)
$ git add a.txt
$ git diff                   # 出ない (WT == Index)
$ git diff --staged          # 出る (Index != HEAD)
```

`git ls-files --stage` で Index の中身を直接見られるのは、デバッグ時にとても役立ちます。

---

## まとめ

- Git の作業は **3 つの領域** の同期作業
- `git add` は WT → Index、`git commit` は Index → HEAD
- Index は `.git/index` という **1 つのバイナリファイル**
- HEAD は **ファイル 1 行のポインタ**
- `git status` は「どの 2 領域が揃っていないか」のレポート

次章では、コミットが連なってできる **履歴グラフ（DAG）** を見ていきます。

→ [3. コミットと履歴グラフ](03-commits-and-history.md)
