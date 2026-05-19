# 7. 取り消し・復旧

> **この章のゴール**:
> - `reset` / `revert` / `restore` / `checkout` の違いを正しく把握する
> - **「やらかし」からの復旧手順** を持っておく
> - reflog を使いこなして「消えたコミット」を取り戻す

---

## 7.1 取り消しコマンドの全体マップ

「取り消したい」と一口に言っても、**何を、どこまで** 取り消したいかで使うコマンドが違います。

```mermaid
flowchart TB
  START{何を取り消す?}
  START -- "編集中のファイル" --> A[git restore]
  START -- "ステージ操作" --> B["git restore --staged"]
  START -- "直近のコミット<br/>(まだ push してない)" --> C["git reset / commit --amend"]
  START -- "公開済みのコミット" --> D[git revert]
  START -- "ブランチ操作の失敗" --> E[git reflog + reset]
```

判断基準は **「公開（push）してるかどうか」**。
公開後は「歴史を消す」ではなく「**打ち消すコミットを足す**」が原則です。

---

## 7.2 `git restore` — ファイル単位の取り消し

### 編集を破棄する

```powershell
$ git restore <file>
```

意味: **Index と同じ状態に WT を戻す**。
add 前の編集を捨てるとき。

```mermaid
flowchart LR
  IDX[Index<br/>'hello'] --> WT[WT<br/>'hello world ←捨てたい']
  IDX -- "git restore" --> WT2[WT<br/>'hello']
```

### ステージを取り消す（WT は残す）

```powershell
$ git restore --staged <file>
```

意味: **HEAD と同じ状態に Index を戻す**。WT はそのまま。
「add しちゃったけど、コミットには含めたくない」とき。

```mermaid
flowchart LR
  H[HEAD] --> IDX[Index<br/>'add 済み']
  H -- "git restore --staged" --> IDX2[Index<br/>HEAD と一致]
```

### 両方とも HEAD に戻す

```powershell
$ git restore --staged --worktree <file>
# あるいは
$ git checkout HEAD -- <file>
```

WT も Index も HEAD と一致させる、強い操作。

---

## 7.3 `git commit --amend` — 直前のコミットを修正

```powershell
$ git commit --amend                   # メッセージ編集
$ git commit --amend --no-edit         # 追加変更だけ取り込む
```

### 何が起きるか

```mermaid
flowchart LR
  subgraph Before
    HEAD1[main] --> Cold[C 旧]
  end
  subgraph After["amend 後"]
    HEAD2[main] --> Cnew["C'<br/>(新 SHA)"]
    Cold2["C 旧<br/>(到達不能)"]
  end
```

amend は内部的には **新コミットを作って HEAD を付け替えている** だけ。
古いコミットは消えたわけではなく、reflog からはまだ辿れます。

> **注意**: amend は rebase と同様、SHA が変わります。
> **共有済みコミットの amend は NG**。直前 commit でも push 後はやらない。

---

## 7.4 `git reset` の 3 モード

ここが Git で最も間違えやすいポイント。`reset` は **3 領域のどこまで戻すか** で 3 モードあります。

```mermaid
flowchart TB
  R[git reset] --> S[--soft]
  R --> M[--mixed<br/>デフォルト]
  R --> H[--hard]
  S -. HEAD だけ動かす .-> Sx[Index/WT 不変]
  M -. HEAD + Index .-> Mx[WT 不変]
  H -. HEAD + Index + WT .-> Hx[★破壊的]
```

| モード | HEAD | Index | WT |
|---|---|---|---|
| `--soft` | 戻す | 不変 | 不変 |
| `--mixed`（既定） | 戻す | 戻す | 不変 |
| `--hard` | 戻す | 戻す | **戻す（破壊）** |

### 具体的に何が起きるか

「直前のコミットを取り消したい」シナリオ:

```mermaid
flowchart RL
  C2["C2<br/>(取り消したい)"] --> C1
  HEAD[HEAD<br/>main] -.-> C2
```

**`git reset --soft HEAD~1`** の後:

```mermaid
flowchart LR
  subgraph WT["WT"]
    W[C2 の中身]
  end
  subgraph IDX["Index"]
    I[C2 の中身<br/>★ステージ済み]
  end
  subgraph H["HEAD"]
    HC[C1 の中身]
  end
```

→ C2 の変更が **ステージされた状態** で残る。「コミットだけやり直したい」ときに最適。

**`git reset --mixed HEAD~1`**（既定）の後:

```mermaid
flowchart LR
  subgraph WT["WT"]
    W[C2 の中身]
  end
  subgraph IDX["Index"]
    I[C1 の中身]
  end
  subgraph H["HEAD"]
    HC[C1 の中身]
  end
```

→ C2 の変更が **未ステージで** WT に残る。「ステージし直して別の単位で commit したい」ときに。

**`git reset --hard HEAD~1`** の後:

```mermaid
flowchart LR
  subgraph WT["WT"]
    W[C1 の中身]
  end
  subgraph IDX["Index"]
    I[C1 の中身]
  end
  subgraph H["HEAD"]
    HC[C1 の中身]
  end
```

→ **WT も C1 に巻き戻る**。C2 で追加した変更は WT からも消える。**未保存の作業は失われる**。

> **判断基準**:
> - メッセージだけ間違えた → `commit --amend`
> - 変更単位を分け直したい → `reset --soft` か `reset --mixed`
> - 完全になかったことに → `reset --hard`（要注意）

---

## 7.5 `git revert` — 公開済みコミットを「打ち消す」

`reset` は履歴を **書き換える** ので、公開済みの履歴では使えません（rebase と同じ問題）。
代わりに使うのが `revert`:

```powershell
$ git revert abc1234
```

これは **「abc1234 の変更を逆向きに適用した新コミット」** を作ります。

```mermaid
flowchart LR
  C1 --> _x[ ]
  C2["C2<br/>(バグ入り)"] --> C1
  C3 --> C2
  CR["C3_rev<br/>= C2 の逆"] --> C3
  HEAD[main] -.-> CR
```

歴史は **書き換えず、追記して打ち消し** ます。共有済みの履歴を「なかったこと」にできない代わりに、安全。

| reset | revert |
|---|---|
| 履歴を書き換える | 履歴を追記する |
| SHA が消える | SHA は残る |
| 共有後は NG | 共有後でも安全 |
| 「無かったことに」 | 「やり直しを記録」 |

---

## 7.6 reflog — 最後のセーフティネット

> **覚えておいてほしい一行**:
> 「コミットしてしまえば、その後何をやらかしても **90 日間は復旧可能**。」

Git は HEAD が動くたび（commit / checkout / reset / merge / rebase …）に、**移動先のコミット ID をログ** しています。
これが `reflog`:

```powershell
$ git reflog
abc1234 HEAD@{0}: reset: moving to HEAD~5
def5678 HEAD@{1}: commit: 重要な変更
xxx9012 HEAD@{2}: commit: その前の変更
yyy3456 HEAD@{3}: checkout: moving from main to feature
...
```

### 復旧

「`reset --hard` でコミットを 5 個吹き飛ばした!」

```powershell
$ git reflog
# 吹き飛ばす前の HEAD@{1} を発見
$ git reset --hard HEAD@{1}
# 復活
```

```mermaid
flowchart TB
  subgraph Step1["1. 直前の操作"]
    A[コミット 5 個ある]
    B[git reset --hard で 5 個吹き飛ばす]
    A --> B
  end
  subgraph Step2["2. 慌てて reflog"]
    R[git reflog で HEAD の履歴を見る]
    R --> F[「reset 前のコミットID」を見つける]
  end
  subgraph Step3["3. 復旧"]
    X[git reset --hard HEAD@{N}]
  end
  Step1 --> Step2 --> Step3
```

### reflog で見えるもの

- ローカルの HEAD と各ブランチの過去の位置（90 日デフォルト）
- ただし **`git push` 等のリモート操作は見えない**（あくまでローカルの履歴）

> **保証**: コミットしたデータは、reflog からも到達不能になるまで `objects/` に残ります。
> 90 日（厳密には `gc.reflogExpire`）を過ぎると `git gc` が消すまでが寿命。

---

## 7.7 ファイル単位での復旧

「特定のファイルだけ、過去の状態に戻したい」

```powershell
# HEAD（最新コミット）の状態に戻す
$ git restore <file>

# 特定コミットの状態に戻す
$ git restore --source=abc1234 <file>
$ git checkout abc1234 -- <file>   # 旧コマンド、同じこと

# 削除されたファイルを取り戻す
$ git log -- path/that/was/deleted    # 最後にあったコミットを探す
$ git checkout <commit>^ -- path/that/was/deleted
```

---

## 7.8 「やらかし → 復旧」 早見表

| やらかし | 復旧方法 |
|---|---|
| `add` を取り消したい | `git restore --staged <file>` |
| 編集を破棄したい | `git restore <file>` |
| 直前のコミットメッセージ修正 | `git commit --amend`（push 前のみ） |
| 直前のコミットを取り消し（変更は残す） | `git reset --soft HEAD~1` |
| 数コミットまとめてやり直したい | `git reset --soft HEAD~N` |
| `reset --hard` で消した変更を戻す | `git reflog` → `git reset --hard HEAD@{N}` |
| 公開済みコミットを打ち消したい | `git revert <commit>` |
| 削除したブランチを復活 | `git reflog` → ブランチ作成 `git switch -c <name> <sha>` |
| マージをやり直したい（未 push） | `git reset --hard ORIG_HEAD` |
| マージを取り消したい（push 済み） | `git revert -m 1 <merge_commit>` |
| `git clean -fd` で消した未追跡ファイル | **復旧できない**（Git に登録されていないので） |

最後の行が **唯一の例外**:

> **未追跡ファイル（untracked）は Git の管理外**。`git clean -fd` で消すと **reflog にも残らない**。
> 重要なファイルは早めに `git add` してコミットしましょう。

---

## 7.9 stash — 仮置き場

「今ブランチ切り替えたいけど、未コミットの変更がある」というとき:

```powershell
$ git stash                  # WT と Index を退避
$ git switch other-branch    # 別ブランチで作業
$ git switch -                # 戻る
$ git stash pop              # 退避を戻す
```

```mermaid
flowchart LR
  WT[WT/Index<br/>編集中] -- "git stash" --> STASH[(stash スタック)]
  WT2[clean な状態] -- "git switch" --> WT3[別ブランチ]
  STASH -- "git stash pop" --> WT4[編集中を復元]
```

| コマンド | 意味 |
|---|---|
| `git stash` | 退避（メッセージなし） |
| `git stash push -m "msg"` | 退避（メッセージ付き、推奨） |
| `git stash list` | 一覧 |
| `git stash show -p stash@{0}` | 中身を見る |
| `git stash pop` | 最新を戻して削除 |
| `git stash apply stash@{1}` | 指定を戻すが削除しない |
| `git stash drop stash@{0}` | 削除 |
| `git stash clear` | 全部消す |

> **注意**: stash は **untracked ファイルを退避しない** デフォルト挙動です。
> 必要なら `git stash -u` で untracked も含めましょう。

---

## 7.10 手を動かして確かめる（reflog 復旧体験）

```powershell
$ git init recover-play
$ cd recover-play
$ "v1" | Out-File -Encoding utf8 -NoNewline f.txt; git add .; git commit -m "C1"
$ "v2" | Out-File -Encoding utf8 -NoNewline f.txt; git add .; git commit -m "C2"
$ "v3" | Out-File -Encoding utf8 -NoNewline f.txt; git add .; git commit -m "C3"

# やらかす
$ git reset --hard HEAD~2     # C2, C3 を吹き飛ばす
$ Get-Content f.txt           # v1 に戻ってる
$ git log --oneline           # C1 しか見えない

# 救出
$ git reflog
# 例:
# zzz HEAD@{0}: reset: moving to HEAD~2
# yyy HEAD@{1}: commit: C3
# xxx HEAD@{2}: commit: C2
# www HEAD@{3}: commit: C1

$ git reset --hard HEAD@{1}
$ git log --oneline           # C3 まで戻ってる
```

---

## まとめ

- `restore` はファイル単位、`reset` はブランチ単位（範囲）の取り消し
- `reset` の 3 モード（soft / mixed / hard）の違いを理解する
- **共有後** の取り消しは `revert`（履歴を書き換えない）
- `reflog` が **90 日間のセーフティネット**
- ただし **untracked ファイルは復旧できない** ので注意

---

## おわりに

ここまでお疲れさまでした。

Git は最初は「コマンドだらけの呪文の塊」に見えますが、ここまで読み終えたあなたなら以下の地図が頭にあるはずです:

```mermaid
flowchart TB
  CORE[".git/objects<br/>(SHA-1 でアドレスされた<br/>blob / tree / commit の DB)"]
  REFS[".git/refs/heads/*<br/>(コミットを指すポインタ群)"]
  HEAD[".git/HEAD<br/>(今どのブランチか)"]
  INDEX[".git/index<br/>(次のコミット予定)"]
  WT[作業ファイル群]
  HEAD --> REFS --> CORE
  WT --"add"--> INDEX --"commit"--> CORE
  REFS -. "branch / merge / rebase で<br/>付け替えられる" .- CORE
```

ほぼ全てのコマンドは、この図のどこかを **読む・書く・付け替える** ことしかしていません。
迷ったらこの図に戻って「自分は今、どの矢印を動かしたいのか?」と自問してみてください。

困ったときは、まず `git status` と `git log --oneline --graph --all` と `git reflog`。
この 3 つで大抵の現在地は把握できます。

---

← [目次に戻る](README.md)
