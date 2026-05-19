# 4. ブランチとマージ

> **この章のゴール**:
> - 「ブランチ = コミットへのポインタ 1 個」を腑に落とす
> - Fast-forward マージと 3-way マージの違いを理解する
> - コンフリクトが起きる仕組みと解決手順を把握する

---

## 4.1 ブランチの正体

Subversion や PDS の感覚では、ブランチと言うと「**ファイル群のコピー**」を想像するかもしれません。
Git のブランチは違います。

> **ブランチとは、`.git/refs/heads/<名前>` というテキストファイル 1 個**
> 中身は **コミット ID 1 行だけ**。

```powershell
$ cat .git/refs/heads/main
abc123def4567890...
```

```mermaid
flowchart LR
  MAIN["refs/heads/main<br/>(中身: abc123...)"]
  FEAT["refs/heads/feature<br/>(中身: abc123...)"]
  HEAD["HEAD<br/>(中身: 'ref: refs/heads/feature')"]
  C1[C1] --> nothing[ ]
  C2[C2] --> C1
  C3[C3] --> C2
  MAIN -. 指す .-> C3
  FEAT -. 指す .-> C3
  HEAD -. 指す .-> FEAT
```

つまり **ブランチを 100 本切ってもファイルは 1 文字も増えない**。
ポインタ 100 個増えるだけです。これが Git のブランチが「軽い」と言われる理由。

> **PDS の感覚で言えば**: 「メンバ実体は 1 つだけ。世代番号（カード）を増やしているだけ」。
> その上で、世代番号がコミット ID を指していて、ブランチ名は「どの世代番号を最新と見なすか」のラベル。

### `HEAD` がブランチを指し、ブランチがコミットを指す

```mermaid
flowchart LR
  HEAD --> FEATURE --> C3
  MAIN --> C3
```

ブランチを切り替える（`git switch feature`）と、`HEAD` の中身が `ref: refs/heads/feature` に書き換わるだけです。
コミットの実体は微塵も動きません。

---

## 4.2 ブランチを作る・切り替える

```powershell
# 現在のコミットからブランチを作って切り替える
$ git switch -c feature           # (Git 2.23+ の新しいコマンド)
$ git checkout -b feature         # (旧コマンド、今でも動く)

# 既存ブランチへ切り替え
$ git switch main
$ git checkout main

# ブランチ一覧
$ git branch
$ git branch -v                   # 各ブランチの先頭コミットも見る
$ git branch -a                   # リモート追跡ブランチも含めて見る

# ブランチを削除
$ git branch -d feature           # マージ済みなら削除
$ git branch -D feature           # 強制削除（未マージでも）
```

> Git 2.23 以降は **`git switch`（ブランチ操作）/ `git restore`（ファイル復元）** が推奨。
> `git checkout` は両方を兼ねていて混乱の元だったので分割された経緯があります。

---

## 4.3 コミットすると「ブランチが進む」

ブランチがポインタなら、コミットしたら何が起きるか?

### コミット前

```mermaid
flowchart RL
  C1 --> nothing[ ]
  C2 --> C1
  C3 --> C2
  MAIN[main] -.-> C3
  FEAT[feature] -.-> C3
  HEAD -.-> FEAT
```

### feature ブランチで commit した直後

```mermaid
flowchart RL
  C1 --> nothing[ ]
  C2 --> C1
  C3 --> C2
  C4["C4<br/>(新コミット)"] --> C3
  MAIN[main] -.-> C3
  FEAT[feature] -.-> C4
  HEAD -.-> FEAT
```

ポイント:

1. 新しいコミット C4 が作られた
2. **`HEAD` が指していたブランチ（feature）が C4 を指すように更新**
3. `main` は微動だにしない

> ブランチを「箱」だと思っていると説明がつかない動きですが、
> 「**HEAD が指すポインタを更新する**」と考えれば自然です。

---

## 4.4 Fast-forward マージ — 一直線の場合

main から feature を切って、main 側に新しいコミットが **無い** 状態でマージするケース。

### 開始時

```mermaid
flowchart RL
  C1 --> nothing[ ]
  C2 --> C1
  C3 --> C2
  C4 --> C3
  C5 --> C4
  MAIN[main] -.-> C2
  FEAT[feature] -.-> C5
```

### `git switch main; git merge feature` の結果

```mermaid
flowchart RL
  C1 --> nothing[ ]
  C2 --> C1
  C3 --> C2
  C4 --> C3
  C5 --> C4
  MAIN[main] -.-> C5
  FEAT[feature] -.-> C5
```

**main ポインタが feature と同じ位置に「早送り」されただけ**。新しいコミットは作られていません。
これが **Fast-forward (FF) マージ** です。

履歴は綺麗な一直線になりますが、「feature を統合した」という痕跡が残らないのが好みが分かれるところ。

### FF を抑制したい

```powershell
$ git merge --no-ff feature
```

これを使うと、必ずマージコミットを作るようになります。

---

## 4.5 3-way マージ — 分岐がある場合

main 側にも feature 側にもコミットが加わっている状況:

### 開始時

```mermaid
flowchart RL
  C1 --> nothing[ ]
  C2 --> C1
  C3["C3<br/>(main側)"] --> C2
  F1["F1<br/>(feature側)"] --> C2
  F2 --> F1
  MAIN[main] -.-> C3
  FEAT[feature] -.-> F2
```

共通祖先（merge base）は `C2`。

### `git switch main; git merge feature` の結果

```mermaid
flowchart RL
  C1 --> nothing[ ]
  C2 --> C1
  C3 --> C2
  F1 --> C2
  F2 --> F1
  M["M<br/>マージコミット"]
  M --> C3
  M --> F2
  MAIN[main] -.-> M
  FEAT[feature] -.-> F2
```

「3-way」の **3** が何を指しているかと言うと:

1. 共通祖先 `C2`
2. main 側の最新 `C3`
3. feature 側の最新 `F2`

の **3 つの tree を見比べて** 自動的に統合できる部分は統合し、できない部分はコンフリクトとして報告する、という仕組みです。

```mermaid
flowchart LR
  BASE[C2 の tree<br/>共通祖先]
  OURS[C3 の tree<br/>ours]
  THEIRS[F2 の tree<br/>theirs]
  MERGED[マージ結果の tree]
  BASE --> ALG{3-way<br/>マージ}
  OURS --> ALG
  THEIRS --> ALG
  ALG --> MERGED
```

---

## 4.6 マージのアルゴリズム（ファイル単位の判定）

各ファイルについて、Git は次の表で判断します:

| BASE | OURS | THEIRS | 結果 |
|---|---|---|---|
| A | A | A | A（変更なし） |
| A | B | A | B（自分だけ変えた） |
| A | A | B | B（相手だけ変えた） |
| A | B | C | **コンフリクト** |
| A | 削除 | A | 削除 |
| A | B | 削除 | **コンフリクト**（消すか直すか決められない） |

「両方が同じ場所を別の内容に変えた」ときに **コンフリクト** が発生します。

---

## 4.7 コンフリクトの解決

コンフリクトすると、ファイルにマーカーが入ります。

```
<<<<<<< HEAD (ours)
こちらの変更内容
=======
向こうの変更内容
>>>>>>> feature (theirs)
```

```mermaid
flowchart TB
  CONFLICT["コンフリクトしたファイル"]
  E1[エディタで開く]
  E2[マーカーを消し、正しい内容に書き換える]
  E3["git add &lt;file&gt;<br/>（解決を宣言）"]
  E4["git commit<br/>（マージコミットを完成させる）"]
  CONFLICT --> E1 --> E2 --> E3 --> E4
```

途中で気が変わって「やっぱりやめる」場合:

```powershell
$ git merge --abort
```

これでマージ前の状態に戻ります。

### 便利なツール

```powershell
$ git status                       # コンフリクトしてるファイル一覧
$ git diff                         # 差分を表示
$ git mergetool                    # 3 ペインの GUI ツールで解決
$ git checkout --ours <file>       # 自分の版を採用
$ git checkout --theirs <file>     # 相手の版を採用
```

---

## 4.8 マージ戦略の選び方（プロジェクト方針）

代表的な 3 つのスタイル:

```mermaid
flowchart TB
  subgraph A["A. Merge commit（--no-ff）"]
    direction LR
    A1[C1]-->A2[C2]-->A3[C3]
    A2-->AF1[F1]-->AF2[F2]-->A4[M]
    A3-->A4
  end
  subgraph B["B. Fast-forward only"]
    direction LR
    B1[C1]-->B2[C2]-->B3[F1]-->B4[F2]
  end
  subgraph C["C. Squash merge"]
    direction LR
    C1[C1]-->C2[C2]-->C3["S<br/>(F1+F2 圧縮)"]
  end
```

| 戦略 | 利点 | 欠点 |
|---|---|---|
| Merge commit | feature の歴史が残る、マージ単位で revert しやすい | 履歴が複雑になる |
| Fast-forward only | 一直線で読みやすい | feature 単位の境界が消える |
| Squash | feature の中の作業ログを隠蔽できる、1 PR = 1 コミット | レビュー後の細部が失われる |

**プロジェクト全体で 1 つを選んで揃える** のが最重要。混在すると履歴が読みにくくなります。

---

## 4.9 よくある誤解とトラブル

### 誤解 1: 「ブランチを切るとファイルがコピーされる」

→ コピーされません。ポインタが 1 個増えるだけ。
コミットされていない作業ファイルは、切り替え時に **WT 上で書き換わる** だけです。

### 誤解 2: 「マージしたらブランチが消える」

→ 消えません。マージは **main を進めるだけ**。feature ブランチのポインタは残ります。
不要なら `git branch -d feature` で **ポインタを削除** します（コミット自体は残る）。

### トラブル: 「ブランチを切り替えようとしたら拒否された」

```
error: Your local changes to the following files would be overwritten by checkout:
```

→ 未コミットの変更があり、それを上書きしてしまうから止められた状態です。
対応:

- `git stash`（仮置き場に退避） → 切り替え → `git stash pop`
- もしくは一旦コミットしてから切り替える

### トラブル: 「detached HEAD」

```powershell
$ git checkout abc1234
Note: switching to 'abc1234'.
You are in 'detached HEAD' state.
```

→ HEAD がブランチではなく **コミット直接** を指している状態。
ここでコミットしても、どのブランチも指さないので **後で迷子になる** ことがあります。
作業を続けたければ `git switch -c temp` でブランチを作ってください。

```mermaid
flowchart LR
  subgraph Normal["通常"]
    HEAD1[HEAD] --> MAIN1[main] --> C1A[abc123]
  end
  subgraph Detached["detached HEAD"]
    HEAD2[HEAD] --> C2A[abc123]
    MAIN2[main] --> C2A
  end
```

---

## 4.10 手を動かして確かめる

```powershell
$ git init branch-play
$ cd branch-play
$ "a" | Out-File -Encoding utf8 -NoNewline f.txt; git add .; git commit -m "C1"
$ "b" | Out-File -Encoding utf8 -NoNewline f.txt; git add .; git commit -m "C2"

# 分岐させる
$ git switch -c feature
$ "feat" | Out-File -Encoding utf8 -NoNewline f.txt; git add .; git commit -m "F1"
$ git switch main
$ "main" | Out-File -Encoding utf8 -NoNewline f.txt; git add .; git commit -m "C3"

# マージ → コンフリクト
$ git merge feature
# CONFLICT が表示される
$ Get-Content f.txt   # マーカー入りの中身を見る
# 手で編集して保存
$ git add f.txt
$ git commit          # マージコミットができる

$ git log --oneline --graph --all
```

---

## まとめ

- ブランチは **コミットを指すテキストファイル 1 個**
- コミットすると「HEAD が指すブランチ」が進む
- 一直線なら Fast-forward、分岐していれば 3-way マージ
- コンフリクトは「両方が同じ場所を別の内容に変えた」ときのみ発生
- 戦略（merge / FF-only / squash）はプロジェクト全体で揃える

次章では、リモートリポジトリと **チーム開発のフロー** を見ます。

→ [5. リモートとチーム開発](05-remote-and-collaboration.md)
