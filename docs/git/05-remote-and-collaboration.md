# 5. リモートとチーム開発

> **この章のゴール**:
> - `origin` の正体と「リモート追跡ブランチ」を理解する
> - `fetch` / `pull` / `push` で何が動くかを図で押さえる
> - Pull Request ベースの開発フローを通しで把握する

---

## 5.1 リモートとは何か

Git において **リモート** とは、単に **別の場所にあるリポジトリへの URL に名前を付けたもの** です。
特別な存在ではありません。

```powershell
$ git remote -v
origin  git@github.com:org/project.git (fetch)
origin  git@github.com:org/project.git (push)
```

`origin` は単なる慣習的な名前。複数のリモートを持つこともできます:

```powershell
$ git remote add upstream git@github.com:upstream-org/project.git
$ git remote add backup   git@gitlab.internal/project.git
```

```mermaid
flowchart LR
  L[ローカル<br/>.git/]
  O[(origin)]
  U[(upstream)]
  B[(backup)]
  L <-- fetch/push --> O
  L <-- fetch/push --> U
  L -- push only --> B
```

---

## 5.2 ブランチには 3 種類ある

ここを混同するとリモート関連の挙動が分からなくなります。

```mermaid
flowchart TB
  subgraph Remote["origin（リモートサーバ）"]
    R1["refs/heads/main<br/>(リモート上の本物)"]
    R2["refs/heads/feature"]
  end
  subgraph Local["ローカル"]
    L1["refs/heads/main<br/>(ローカルブランチ)"]
    L2["refs/heads/feature"]
    T1["refs/remotes/origin/main<br/>(リモート追跡ブランチ)"]
    T2["refs/remotes/origin/feature"]
  end
  R1 -. fetch .-> T1
  R2 -. fetch .-> T2
  T1 -. 紐づけ<br/>(tracking) .- L1
  T2 -. 紐づけ .- L2
```

| 種類 | パス | 性質 |
|---|---|---|
| **ローカルブランチ** | `.git/refs/heads/main` | 自分が編集する。コミットで進む |
| **リモート追跡ブランチ** | `.git/refs/remotes/origin/main` | `fetch` でのみ更新される、**読み取り専用のスナップショット** |
| **リモート上のブランチ** | サーバ側の `refs/heads/main` | 他人が `push` で更新する |

**「`origin/main` は自分のローカルにある、`origin` の状態のキャッシュ」** と覚えてください。
リアルタイム同期ではなく、`fetch` した瞬間に固まったスナップショットです。

---

## 5.3 `git fetch` — リモートの状態を取りに行く

```powershell
$ git fetch origin
```

何が起きるか:

```mermaid
sequenceDiagram
  participant L as ローカル
  participant N as ネットワーク
  participant O as origin

  L->>O: 自分の origin/* の状態を伝える
  O-->>L: 差分のオブジェクト（commit / tree / blob）を送ってくる
  L->>L: .git/objects に追加
  L->>L: refs/remotes/origin/* を更新
  Note over L: ローカルブランチ（refs/heads/*）は更新されない！
```

ポイント:

- 取ってくるだけ。**作業ファイル（WT）には触らない**
- 更新されるのは **リモート追跡ブランチ** だけ。`main`（ローカル）はそのまま

```mermaid
flowchart LR
  subgraph Before["fetch 前"]
    LM1[main] --> C1[C1]
    TM1[origin/main] --> C1
  end
  subgraph After["fetch 後（リモートが進んでいた場合）"]
    LM2[main] --> C2[C1]
    TM2[origin/main] --> C3[C2新]
    C3 --> C2
  end
```

`origin/main` だけ進み、`main` は取り残されます。これを **「ローカル main が 1 コミット遅れている」状態** と言います。

---

## 5.4 `git merge origin/main` でローカルを進める

`fetch` で取ってきたものをローカル main に取り込むには、通常のマージを使います。

```powershell
$ git switch main
$ git merge origin/main
```

```mermaid
flowchart LR
  subgraph Before
    A[main] --> X[C1]
    B[origin/main] --> Y[C2]
    Y --> X
  end
  subgraph After["FF マージで"]
    A2[main] --> Y2[C2]
    B2[origin/main] --> Y2
  end
```

ローカル main の変更が無ければ Fast-forward、あれば 3-way マージになります（普通のマージと同じ）。

---

## 5.5 `git pull` = `fetch` + `merge`（または rebase）

```powershell
$ git pull origin main
# 内部的には:
$ git fetch origin
$ git merge origin/main
```

```mermaid
flowchart LR
  PULL[git pull] --> F[git fetch]
  PULL --> M[git merge / rebase]
```

設定で動作を変えられます:

```powershell
$ git config pull.rebase false   # merge（デフォルト）
$ git config pull.rebase true    # rebase で取り込む
$ git config pull.ff only        # FF できなければ失敗 ←推奨されることが多い
```

> **`pull.ff = only` を推奨する理由**: 「気付かないうちにマージコミットが量産される」事故を防げる。
> 自分の変更があるときは明示的に merge か rebase を選ぶ運用にする。

---

## 5.6 `git push` — リモートへ送る

```powershell
$ git push origin main
```

何が起きるか:

```mermaid
sequenceDiagram
  participant L as ローカル
  participant O as origin

  L->>O: 「自分の main は xxx を指している。受け取れる?」
  O->>O: 「自分の main は yyy を指している。yyy は xxx の祖先か?」
  alt 祖先である（FF 可能）
    O->>L: OK
    L->>O: 差分オブジェクトを送る
    O->>O: refs/heads/main を xxx に更新
    O-->>L: 成功
  else 祖先でない
    O-->>L: rejected (non-fast-forward)
  end
```

```mermaid
flowchart LR
  subgraph Pushable["push できる"]
    A[origin/main] --> X[C1]
    LA[local main] --> Y[C2]
    Y --> X
  end
  subgraph Rejected["push できない（祖先関係なし）"]
    A2[origin/main] --> X2[C1]
    X2 --> Z2[Cs]
    LA2[local main] --> Y2[C2]
    Y2 --> X2
  end
```

「**自分が知らない更新がリモートにある**」と Git は怒ります。

### 対応手順

```powershell
$ git fetch origin
$ git merge origin/main      # or git rebase origin/main
# 必要ならコンフリクト解決
$ git push origin main
```

> **重要**: 「拒否されたから `--force` で押し込もう」は **共有ブランチでは絶対 NG**。
> 他人のコミットを上書き消去する事故になります。詳細は次章。

---

## 5.7 リモートとブランチの紐づけ（tracking）

ローカルブランチを「どのリモートブランチと組にするか」の設定を **upstream** と呼びます。

```powershell
# 初回 push 時に紐づける
$ git push -u origin feature

# 後から紐づける
$ git branch --set-upstream-to=origin/feature feature

# 確認
$ git branch -vv
```

紐づけ済みなら、引数なしで動かせます:

```powershell
$ git push     # = git push origin feature
$ git pull     # = git pull origin feature
$ git status   # 「main is ahead of origin/main by 2 commits」が出る
```

---

## 5.8 Pull Request ベースのチーム開発フロー（典型）

GitHub / GitLab / Bitbucket で広く使われる流れ:

```mermaid
sequenceDiagram
  autonumber
  participant Dev as 自分
  participant LR as ローカルrepo
  participant Origin as origin (GitHub)
  participant Rev as レビュワー

  Dev->>LR: git switch -c feature/login
  Dev->>LR: コードを書く / commit を重ねる
  Dev->>Origin: git push -u origin feature/login
  Dev->>Origin: Pull Request 作成
  Origin->>Rev: 通知
  Rev->>Origin: レビュー / コメント
  Dev->>LR: 指摘修正 / commit
  Dev->>Origin: git push
  Rev->>Origin: Approve
  Origin->>Origin: main にマージ（Squash / Merge / Rebase）
  Dev->>LR: git switch main
  Dev->>LR: git pull
  Dev->>LR: git branch -d feature/login（不要ブランチ削除）
```

ブランチ寿命 = **PR 寿命**。マージしたら捨てる。これが基本リズム。

---

## 5.9 `clone` と初期設定

新規プロジェクトに参加するときの流れ:

```powershell
$ git clone git@github.com:org/project.git
$ cd project

# 初回設定（リポジトリ単位）
$ git config user.name "Kazuyuki Kato"
$ git config user.email "kazuyuki.kato@standardsystem.co.jp"

# pull の挙動を固定
$ git config pull.ff only
```

`clone` は実質「**全 objects と全 refs をコピー + origin を設定 + main をチェックアウト**」をまとめてやってくれるショートカットです。

```mermaid
flowchart LR
  GH[(GitHub)]
  L[(ローカル.git/)]
  W[作業ファイル]
  GH -- "git clone" --> L
  L --> W
  L -- "origin = GitHub の URL を記録" --> L
```

---

## 5.10 リモート関連コマンドまとめ

| コマンド | 用途 |
|---|---|
| `git remote -v` | リモート一覧 |
| `git remote add <name> <url>` | リモート追加 |
| `git remote remove <name>` | リモート削除 |
| `git fetch [<remote>]` | リモート状態を取りに行く（WT 不変） |
| `git fetch --prune` | 削除済みリモートブランチをローカル追跡から消す |
| `git pull` | fetch + merge（または rebase） |
| `git push` | ローカル → リモートへ反映 |
| `git push -u origin <branch>` | upstream を設定しつつ push |
| `git push --delete origin <branch>` | リモートブランチを削除 |
| `git branch -vv` | upstream の紐づけと差分を確認 |
| `git ls-remote` | リモートの ref 一覧を直接見る |

---

## 5.11 手を動かして確かめる（GitHub なしでローカルにリモートを作る）

GitHub アカウントが無くてもリモートの挙動は確認できます。

```powershell
# サーバ役を作る（bare リポジトリ）
$ git init --bare C:\tmp\fake-origin.git

# クライアント側を作る
$ git init C:\tmp\worker
$ cd C:\tmp\worker
$ git remote add origin C:\tmp\fake-origin.git

# 1コミットしてプッシュ
$ "hi" | Out-File -Encoding utf8 -NoNewline a.txt
$ git add .; git commit -m "init"
$ git push -u origin main

# 別ディレクトリにクローン
$ cd C:\tmp
$ git clone C:\tmp\fake-origin.git worker2
$ cd worker2
$ git log --oneline
```

`--bare` リポジトリは「作業ツリーを持たない、サーバ用のリポジトリ」です。
GitHub のリポジトリも内部的にはこれと同じ構造です。

---

## まとめ

- リモートはただの URL のニックネーム。`origin` も特別ではない
- ブランチには 3 種類: ローカル / リモート追跡 / リモート上の本物
- `fetch` はリモート追跡ブランチだけを更新する（WT 不変）
- `pull` = `fetch` + `merge`。`pull.ff = only` を推奨
- `push` は祖先関係が成立するときだけ通る。共有ブランチに `--force` は厳禁

次章では、履歴を **書き換える** 操作（rebase / cherry-pick）と、その危険性を扱います。

→ [6. リベースと履歴の書き換え](06-rebase-and-rewriting.md)
