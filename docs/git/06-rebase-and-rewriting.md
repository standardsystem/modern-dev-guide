# 6. リベースと履歴の書き換え

> **この章のゴール**:
> - rebase が「**コミットを作り直す**」操作であることを理解する
> - merge と rebase の使い分けを判断できる
> - 「**共有済み履歴は rebase しない**」原則の理由を説明できる
> - cherry-pick / squash の典型用途を把握する

---

## 6.1 rebase が何をしているか

> **一行で言うと**: rebase は「自分のブランチのコミットを **別の親の上に作り直す**」。

### 開始時（merge と同じシナリオ）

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

ここで `feature` 上で `git rebase main` を実行すると…

### rebase 後

```mermaid
gitGraph
  commit id: "C1"
  commit id: "C2"
  commit id: "C3"
  branch feature
  checkout feature
  commit id: "F1'"
  commit id: "F2'"
```

**ポイント**:

- `F1` と `F2` は **消えた** わけではなく、**SHA の違う新コミット `F1'` `F2'` が作られた**
- feature の親が `C2` から `C3` に **付け替わった**
- 結果として feature は一直線で main の続きに見える

```mermaid
flowchart LR
  subgraph Before["Before"]
    BC1[C1]-->_b[ ]
    BC2[C2]-->BC1
    BC3[C3]-->BC2
    BF1[F1]-->BC2
    BF2[F2]-->BF1
  end
  subgraph After["After (rebase 後)"]
    AC1[C1]-->_a[ ]
    AC2[C2]-->AC1
    AC3[C3]-->AC2
    AF1["F1'"]-->AC3
    AF2["F2'"]-->AF1
  end
```

**SHA が変わるのが本質**。コミット ID は親 + tree + メッセージのハッシュなので、親が変われば必ず別物になる。
中身（tree）が同じでも別オブジェクトです。

---

## 6.2 merge と rebase の比較

同じ「main の最新を取り込む」目的でも、見た目と履歴がまったく違います。

```mermaid
flowchart TB
  subgraph M["merge で取り込んだ場合"]
    direction LR
    M1[C1]-->M2[C2]-->M3[C3]
    M2-->MF1[F1]-->MF2[F2]
    M3-->MM[M]
    MF2-->MM
  end
  subgraph R["rebase で取り込んだ場合"]
    direction LR
    R1[C1]-->R2[C2]-->R3[C3]-->RF1["F1'"]-->RF2["F2'"]
  end
```

| 観点 | merge | rebase |
|---|---|---|
| 履歴の形 | Y 字路ができる | 一直線 |
| 既存コミットの SHA | 不変 | **変わる** |
| コンフリクト解決 | 1 回で済む | コミット単位で複数回起きうる |
| 「いつ統合したか」 | 残る（マージコミット） | 残らない |
| トラブル時の追跡 | 容易（マージコミットを見れば分かる） | やや困難 |

**典型的な使い分け**:

| シーン | 推奨 |
|---|---|
| feature ブランチを main に合流させる（公開済み） | **merge** |
| 自分の作業ブランチに main の最新を取り込む（PR 出す前の整理） | **rebase** |
| 共有済みの main を書き換える | **絶対 NG** |

---

## 6.3 「共有済み履歴を rebase してはいけない」理由

main が既に他の人と共有された後で rebase すると、何が起きるか。

### 開始時（自分と同僚が同じ main を見ている）

```mermaid
flowchart LR
  subgraph Me["自分のローカル"]
    M1[main] --> C3[C3]
    C3 --> C2[C2] --> C1[C1]
  end
  subgraph Other["同僚のローカル"]
    O1[main] --> C3o[C3] --> C2o[C2] --> C1o[C1]
  end
  subgraph Origin["origin"]
    OR1[main] --> C3r[C3] --> C2r[C2] --> C1r[C1]
  end
```

### 自分が main を rebase して force push

```mermaid
flowchart LR
  subgraph Me["自分"]
    M1[main] --> C3p["C3'"]
    C3p --> C2p["C2'"] --> C1
  end
  subgraph Other["同僚"]
    O1[main] --> C3o[C3] --> C2o[C2] --> C1
  end
  subgraph Origin["origin（force-pushされた）"]
    OR1[main] --> C3r["C3'"] --> C2r["C2'"] --> C1
  end
```

**同僚にとっての災難**:

- 同僚の `main` は `C3`（旧）を指している
- 同僚が `git pull` すると…
  - `C3` も `C2` も origin に存在しなくなっている
  - その代わり `C3'` `C2'` が降ってくる
  - **同じ変更内容のコミットが SHA 違いで歴史上 2 つ存在することになる**
- マージしようとすると、同じ変更が二重に適用されてコンフリクトの嵐

```mermaid
flowchart LR
  subgraph Bad["同僚の pull 後（最悪のケース）"]
    Z[main] --> M["merge commit"]
    M --> C3p["C3'<br/>(origin から来た)"]
    M --> C3o["C3<br/>(自分の手元の旧版)"]
    C3p --> C2p["C2'"]
    C3o --> C2o["C2"]
    C2p --> C1
    C2o --> C1
  end
```

**鉄則**:

> **他人が見たかもしれない履歴は rebase しない**。
> = main / develop など共有ブランチは絶対 rebase しない。
> 自分専用のブランチ（push しても他人が触らない feature 等）は rebase OK。

---

## 6.4 interactive rebase — 履歴をきれいに整える

PR を出す前に「**コミット履歴を見栄え良く整える**」のが interactive rebase の主用途。

```powershell
$ git rebase -i HEAD~5
```

エディタが開いて、こんな画面が出ます:

```
pick a1b2c3 とりあえず実装
pick d4e5f6 typo修正
pick 7g8h9i レビュー指摘対応
pick j1k2l3 typo修正
pick m4n5o6 テスト追加

# Commands:
# p, pick = use commit
# r, reword = use commit, but edit the message
# e, edit = use commit, but stop for amending
# s, squash = use commit, but meld into previous commit
# f, fixup = like "squash", but discard this commit's message
# d, drop = remove commit
```

```mermaid
flowchart TB
  A[とりあえず実装]
  B[typo修正]
  C[レビュー指摘対応]
  D[typo修正]
  E[テスト追加]
  R{rebase -i で<br/>編集}
  A --> R
  B --> R
  C --> R
  D --> R
  E --> R
  R --> A2["pick: 実装"]
  R --> R2["fixup: typo →実装に統合"]
  R --> C2["pick: レビュー対応"]
  R --> R3["fixup: typo →レビュー対応に統合"]
  R --> E2["pick: テスト"]
```

書き換え後:

```
pick   a1b2c3 とりあえず実装
fixup  d4e5f6 typo修正
pick   7g8h9i レビュー指摘対応
fixup  j1k2l3 typo修正
pick   m4n5o6 テスト追加
```

保存して閉じると、5 コミットが 3 コミットに圧縮されます。**typo 修正のコミットがログから消える** ので PR レビューが楽。

> **使いどころ**: 自分のブランチを push する前 / PR レビュー前。
> **使うべきでない**: 既に共有された履歴。

---

## 6.5 cherry-pick — 特定コミットだけ持ってくる

「あの修正だけ別ブランチに適用したい」というケース。

```mermaid
flowchart TB
  subgraph Before
    direction LR
    M1[C1]-->M2[C2]-->M3[C3]
    M2-->F1[F1]-->F2[F2<br/>★これだけ欲しい]
  end
  subgraph After["main 上で git cherry-pick F2"]
    direction LR
    A1[C1]-->A2[C2]-->A3[C3]-->A4["F2'<br/>(コピー)"]
    A2-->AF1[F1]-->AF2[F2]
  end
```

`F2'` は `F2` の変更を **新しいコミットとして** main に適用したもの。SHA は当然違います。

```powershell
$ git cherry-pick abc1234
$ git cherry-pick abc1234..def5678   # 範囲指定
```

**典型用途**:

- リリースブランチに hotfix だけ取り込みたい
- 別の開発ラインで進んだ修正をこちらにも反映したい

---

## 6.6 ブランチ運用パターン

代表的なものを 2 つ紹介します。プロジェクト規模・リリースサイクルで選択してください。

### A. GitHub Flow（シンプル）

```mermaid
gitGraph
  commit id: "C1"
  commit id: "C2"
  branch feature-a
  commit id: "A1"
  commit id: "A2"
  checkout main
  merge feature-a
  branch feature-b
  commit id: "B1"
  checkout main
  merge feature-b
```

- main が常にデプロイ可能な状態
- feature ブランチ → PR → main
- リリースは main から直接
- 小規模・Web サービス向け

### B. Git Flow（重厚）

```mermaid
gitGraph
  commit id: "C1"
  branch develop
  commit id: "D1"
  branch feature/x
  commit id: "FX1"
  checkout develop
  merge feature/x
  branch release/1.0
  commit id: "RC1"
  checkout main
  merge release/1.0 tag: "v1.0"
  checkout develop
  merge release/1.0
```

- main: 本番リリース済みのコードのみ
- develop: 次期リリース開発中
- feature/*: 個別機能
- release/*: リリース準備（凍結期間）
- hotfix/*: 本番障害対応

- パッケージソフトウェア・規制業界向け
- 重厚だが、リリース凍結・複数版併行開発に強い

---

## 6.7 「safe force push」 — `--force-with-lease`

自分専用のブランチを rebase した後は force push が必要です。
このとき **生 `--force` を使わない** のがプロです。

```powershell
$ git push --force-with-lease origin feature/login
```

```mermaid
flowchart TB
  PUSH["git push --force-with-lease"]
  CHECK{"origin/feature の<br/>現在の値は<br/>自分の知ってる値?"}
  PUSH --> CHECK
  CHECK -- Yes --> OK[push 実行]
  CHECK -- No --> NG["拒否される<br/>(誰かが先に push してた)"]
```

`--force` が「無条件で上書き」なのに対し、`--force-with-lease` は「**自分の知らない更新があったら拒否**」してくれます。
事故防止のため、force push は常にこちらを使いましょう。

---

## 6.8 reflog がセーフティネット

rebase で失敗しても、慌てる必要はありません。Git は **すべての HEAD の動き** を記録しています。

```powershell
$ git reflog
abc1234 HEAD@{0}: rebase finished: returning to refs/heads/feature
def5678 HEAD@{1}: rebase: F2
xxx9012 HEAD@{2}: rebase: F1
yyy3456 HEAD@{3}: checkout: moving to feature
...
```

「rebase 前の状態に戻したい」なら:

```powershell
$ git reset --hard HEAD@{3}
```

reflog は **デフォルトで 90 日保持** されます。詳細は次章。

---

## 6.9 手を動かして確かめる

```powershell
$ git init rebase-play
$ cd rebase-play
$ "a" | Out-File -Encoding utf8 -NoNewline f.txt; git add .; git commit -m "C1"
$ "b" | Out-File -Encoding utf8 -NoNewline f.txt; git add .; git commit -m "C2"

# feature 分岐
$ git switch -c feature
$ "feat1" | Out-File -Encoding utf8 -NoNewline f.txt; git add .; git commit -m "F1"
$ "feat2" | Out-File -Encoding utf8 -NoNewline f.txt; git add .; git commit -m "F2"

# main を進める
$ git switch main
$ "main3" | Out-File -Encoding utf8 -NoNewline f.txt; git add .; git commit -m "C3"

# feature を rebase
$ git switch feature
$ git rebase main
# CONFLICT → 解決 → git add → git rebase --continue

$ git log --oneline --graph --all

# 失敗したら戻す
$ git reflog
$ git reset --hard HEAD@{N}    # rebase 前のエントリを指定
```

---

## まとめ

- rebase は **コミットを SHA ごと作り直す** 操作
- merge は履歴を残す、rebase は履歴を整える
- **共有済み履歴は rebase 厳禁**。自分専用のブランチだけにしておく
- force push は **`--force-with-lease`** で安全に
- 失敗しても reflog がある

次章では、もっと日常的な「**取り消し・復旧**」コマンドを整理します。

→ [7. 取り消し・復旧](07-undo-and-recovery.md)
