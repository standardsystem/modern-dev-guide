# 1. Git とは何者か

> **この章のゴール**:
> - 「Git は差分ではなく **スナップショット** を保存している」を腹落ちさせる
> - `.git/` の中に何があるかを見て、Git を魔法ではなく **ファイルベースの DB** として捉える
> - SHA-1 ハッシュが「中身そのものをアドレスにする」という発想を理解する

---

## 1.1 集中型 VCS と何が違うか

### 集中型（SVN / CVS）の世界観

```mermaid
flowchart TB
  subgraph S["中央サーバ"]
    DB[(リポジトリ<br/>履歴フル)]
  end
  W1[作業コピー A<br/>※差分しか持たない]
  W2[作業コピー B]
  DB <-- checkout / commit --> W1
  DB <-- checkout / commit --> W2
```

- サーバが落ちると **何もできない**（log も diff も）
- コミット = 即サーバ反映 = 全員に影響
- ブランチを切るのが重い → 切らずに頑張る文化になりがち

### Git（分散型）の世界観

```mermaid
flowchart TB
  subgraph A["開発者 A のマシン"]
    LA[(.git/<br/>完全な履歴)]
    WA[作業ファイル]
    LA <--> WA
  end
  subgraph B["開発者 B のマシン"]
    LB[(.git/<br/>完全な履歴)]
    WB[作業ファイル]
    LB <--> WB
  end
  subgraph O["origin（共有用の Git リポジトリ）"]
    LO[(.git/<br/>完全な履歴)]
  end
  LA <-. push / fetch .-> LO
  LB <-. push / fetch .-> LO
```

- 全員が **完全なリポジトリ** を持つ
- コミットはローカルに記録 → 必要なときだけ `push`
- ブランチが軽い（後述: ただのテキストファイル 1 個）

---

## 1.2 Git は「差分」ではなく「スナップショット」を保存する

ここがメインフレーム / SVN 経験者にとって最大の発想転換ポイントです。

### 直感（よくある誤解）

「コミットとは、前のバージョンとの **差分（パッチ）** を保存することだろう」

### 実際の Git

「コミットとは、その時点の **ファイル全部のスナップショット** を保存することだ」

```mermaid
flowchart LR
  subgraph Wrong["誤解（差分チェーン）"]
    direction LR
    V1[初期]
    V2[+追加3行<br/>-削除1行]
    V3[+追加2行]
    V1 --> V2 --> V3
  end
  subgraph Right["実態（スナップショット）"]
    direction LR
    S1[v1<br/>file.txt 全体]
    S2[v2<br/>file.txt 全体<br/>image.png 全体]
    S3[v3<br/>file.txt 全体<br/>image.png 全体]
    S1 --> S2 --> S3
  end
```

**でもストレージが爆発しないの？** という疑問が出るはずです。
答えは「ファイル内容を **SHA-1 ハッシュをキーにして共有** するから」。

```mermaid
flowchart LR
  subgraph C1["コミット v1"]
    T1[tree: a1b2c3]
  end
  subgraph C2["コミット v2"]
    T2[tree: d4e5f6]
  end
  subgraph C3["コミット v3"]
    T3[tree: g7h8i9]
  end
  subgraph OBJ["オブジェクトDB"]
    BA["blob ABC（file.txt v1 の中身）"]
    BB["blob DEF（file.txt v2 の中身）"]
    BC["blob XYZ（image.png の中身）"]
  end
  T1 --> BA
  T2 --> BB
  T2 --> BC
  T3 --> BB
  T3 --> BC
```

`v2` と `v3` で `file.txt` も `image.png` も中身が同じなら、blob は **1 つを使い回す**。
これが「ファイル全部を毎回保存しても、ディスクが爆発しない」理由です。

---

## 1.3 `.git/` の中身を見る

実際にリポジトリを作って覗いてみましょう。

```powershell
$ mkdir myrepo
$ cd myrepo
$ git init
$ ls .git
```

中身はこうなっています。

```
.git/
├── HEAD              ← 現在のブランチへのポインタ
├── config            ← このリポジトリの設定
├── description       ← (GitWeb用、普段見ない)
├── hooks/            ← フック（pre-commit など）
├── info/             ← exclude などの補助情報
├── objects/          ← ★ オブジェクトDB（コミット/ツリー/blob）
└── refs/             ← ★ ブランチ・タグ（コミットへのポインタ）
    ├── heads/        ← ローカルブランチ
    └── tags/         ← タグ
```

主役は **`objects/`** と **`refs/`** の 2 つだけです。

### 図にすると

```mermaid
flowchart TB
  HEAD["HEAD<br/>(中身: 'ref: refs/heads/main')"]
  subgraph REFS["refs/heads/"]
    MAIN["main<br/>(中身: コミットID)"]
    DEV["develop<br/>(中身: コミットID)"]
  end
  subgraph OBJ["objects/"]
    direction LR
    CO["コミット<br/>オブジェクト"]
    TR["tree<br/>オブジェクト"]
    BL["blob<br/>オブジェクト"]
    CO --> TR
    TR --> BL
  end
  HEAD --> MAIN
  MAIN --> CO
  DEV --> CO
```

- `HEAD` は「今どのブランチにいるか」を指す **テキストファイル 1 個**
- `refs/heads/main` は **コミット ID（SHA-1）を 1 行書いただけのテキストファイル**
- `objects/` はコミット / ツリー / blob を SHA-1 ハッシュをキーにして保存する DB

---

## 1.4 4 つのオブジェクト型

`objects/` に保存されるものは 4 種類しかありません。

| 型 | 役割 | 例えるなら |
|---|---|---|
| **blob** | ファイルの中身 | PDS の 1 メンバの「内容そのもの」 |
| **tree** | ディレクトリ構造（blob と tree の一覧） | PDS のメンバ一覧 |
| **commit** | 「いつ・誰が・どの tree を・どの親から」 | 世代の見出しカード |
| **tag** | コミットへの注釈付き名前 | リリース名（タグ管理表） |

```mermaid
flowchart TB
  C["commit<br/>tree: 5b1d3...<br/>parent: e7a92...<br/>author: kato<br/>message: 初版"]
  T["tree<br/>blob 8a3c... README.md<br/>tree fa7d... src/<br/>blob 91bb... LICENSE"]
  T2["tree (src/)<br/>blob c1de... main.go<br/>blob b2ef... util.go"]
  B1[blob: README.md の中身]
  B2[blob: LICENSE の中身]
  B3[blob: main.go の中身]
  B4[blob: util.go の中身]
  C --> T
  T --> B1
  T --> B2
  T --> T2
  T2 --> B3
  T2 --> B4
```

コミット 1 つは「**メッセージ + tree への参照 + 親コミットへの参照**」だけを持つ、非常に薄い構造です。
**「リポジトリの状態」はすべて tree が持っている** のがポイント。

---

## 1.5 SHA-1 ハッシュがアドレス

すべてのオブジェクトは「**中身から計算した SHA-1 ハッシュ**」をファイル名にして保存されます。

```powershell
$ echo "hello git" | git hash-object --stdin
8d0e41234f24b6da002d962a26c2495ea16a425f
```

この値はあらゆる Git リポジトリで **必ず同じ** になります。中身が同じなら同じハッシュ。
これを **Content-Addressable Storage（CAS）** と呼びます。

```mermaid
flowchart LR
  CONTENT["ファイル内容<br/>「hello git」"]
  HASH["SHA-1<br/>8d0e4123...425f"]
  FILE["objects/8d/0e4123...425f<br/>(zlib圧縮)"]
  CONTENT -->|"hash-object"| HASH
  HASH -->|"先頭2文字でディレクトリ分割"| FILE
```

これがもたらす嬉しい性質:

1. **同じ内容のファイルは自動的に 1 つに集約される**（前述の重複排除）
2. **改ざんが即座にバレる** — 1 ビットでも変わればハッシュが変わる
3. **コミットは「自分の親 + tree の SHA」を含むので、コミット ID も内容で決まる**
   → コミット ID 1 つで、その時点の **歴史全体** が一意に特定される

これは **Merkle Tree**（ブロックチェーンと同じ構造）です。

```mermaid
flowchart TB
  C3["commit C3<br/>SHA: ccc..."]
  C2["commit C2<br/>SHA: bbb..."]
  C1["commit C1<br/>SHA: aaa..."]
  C3 -- parent --> C2
  C2 -- parent --> C1
  T3[tree T3] --> B1[blob X]
  T3 --> B2[blob Y]
  C3 --> T3
  T2[tree T2] --> B1
  C2 --> T2
  T1[tree T1]
  C1 --> T1
```

> C3 の中身を 1 ビットでも変えると、C3 の SHA が変わる。
> もし誰かが過去のコミット C1 を改ざんしたら、C2 の `parent` の値が指す先と実際の SHA がズレ、
> 連鎖的に C2 も C3 も再計算が必要になり、**改ざんが即座にバレる**。

---

## 1.6 メインフレーマー向けの対比表

| メインフレーム / PDS / GDG | Git |
|---|---|
| `PROD.LIB(MEMBER1)` のメンバ実体 | blob |
| PDS の「メンバ一覧（ディレクトリ）」 | tree |
| GDG の世代見出し `LIB(+1)` の登録 | commit |
| `LIB(0)` `LIB(-1)` …の世代ポインタ | branch / HEAD |
| `IEBCOPY` でメンバをコピー | `git cherry-pick` |
| バックアップテープのリストア | `git clone` で他マシンからコピー |
| RACF のオーナー情報 | コミットの author / committer |

GDG は「直近 N 世代だけ」を保持しますが、Git は **全世代を永遠に保持** します。
古いオブジェクトは到達可能でなくなれば `git gc` で削除されますが、これは「ガベージコレクション」の話で、設計上は無限世代です。

---

## 1.7 手を動かして確かめる

```powershell
$ mkdir hello-git
$ cd hello-git
$ git init

# ファイルを1つ作る
$ "hello" | Out-File -Encoding utf8 -NoNewline a.txt

# add → commit
$ git add a.txt
$ git commit -m "first"

# .git の中を覗く
$ ls .git/objects
$ git cat-file -p HEAD       # コミットの中身が見える
$ git cat-file -p HEAD^{tree}  # tree の中身が見える
```

`git cat-file -p` でオブジェクトを「展開して」表示できます。
コミットの中身を見ると、`tree <hash>` と `author` ぐらいしか書かれていないことが確認できるはずです。
**この素朴さこそが Git の本質** です。

---

## まとめ

- Git は分散型 — 全員が完全な履歴を持つ
- Git はスナップショット型 — 差分ではなくファイルツリー全体を保存
- 内容の重複は SHA-1 ハッシュをキーにして自動排除
- `.git/` の主役は `objects/`（CAS）と `refs/`（ポインタ）の 2 つだけ
- コミットは「メッセージ + tree + 親」を持つ薄いオブジェクト

次章では、`add` と `commit` の間に挟まる **3 つの作業領域** を見ていきます。

→ [2. 3 つの作業領域](02-three-trees.md)
