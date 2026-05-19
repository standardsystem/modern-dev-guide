# PostgreSQL のバキューム機構 ― COBOL エンジニアのための解説

> **対象読者**: COBOL / VSAM / ISAM の世界で長く開発・運用してきたエンジニア。
> RDB の経験は浅く、「なぜ PostgreSQL は定期的に VACUUM が必要なのか」を腑に落ちる形で理解したい方。
>
> **本書のスタンス**: 「PostgreSQL は追記型(append-only)で書く」という設計思想を出発点に、
> VACUUM が何を回収しているのかを物理レイアウトのレベルまで踏み込んで説明します。

---

## 目次

1. [はじめに — COBOL の常識を一旦リセットする](#1-はじめに--cobol-の常識を一旦リセットする)
2. [VSAM/ISAM と PostgreSQL の更新方式の決定的な違い](#2-vsamisam-と-postgresql-の更新方式の決定的な違い)
3. [PostgreSQL の物理ストレージ構造](#3-postgresql-の物理ストレージ構造)
4. [タプルヘッダー — MVCC を支えるメタ情報](#4-タプルヘッダー--mvcc-を支えるメタ情報)
5. [UPDATE / DELETE で物理的に何が起きるか](#5-update--delete-で物理的に何が起きるか)
6. [なぜ追記型なのか — MVCC の本質](#6-なぜ追記型なのか--mvcc-の本質)
7. [追記型の代償 — 放置すると何が壊れるか](#7-追記型の代償--放置すると何が壊れるか)
8. [VACUUM の仕事 — 何を、どう回収するか](#8-vacuum-の仕事--何をどう回収するか)
9. [VACUUM と VACUUM FULL の違い](#9-vacuum-と-vacuum-full-の違い)
10. [autovacuum — 自動運転の仕組み](#10-autovacuum--自動運転の仕組み)
11. [XID 周回防止と FREEZE — 最重要の隠しタスク](#11-xid-周回防止と-freeze--最重要の隠しタスク)
12. [運用 Tips とトラブルシュート](#12-運用-tips-とトラブルシュート)
13. [まとめ — COBOL の言葉で振り返る](#13-まとめ--cobol-の言葉で振り返る)

---

## 1. はじめに — COBOL の常識を一旦リセットする

COBOL の世界、特に VSAM / ISAM のような索引付きファイルでは、レコード更新は次のようなイメージです。

```mermaid
flowchart TB
  A["KEY=00100  NAME='田中'  AGE=30"]
  B["KEY=00100  NAME='田中'  AGE=31<br/>※ AGE だけ書き換わる"]
  A -- "REWRITE（同じ場所を上書き）" --> B
```

**1 レコード = ディスク上の 1 つの物理位置** が原則です。
REWRITE すれば、同じシリンダー / トラック / ブロックの同じオフセットを書き換える。
DELETE すれば、その領域は再利用待ちか、論理削除フラグが立ちます。
ファイルが断片化したら REORG(再編成)で物理的に詰め直す。

これが当然の世界観です。

**PostgreSQL はこの常識が通用しません。**

PostgreSQL は **「行を更新しても、その行が置かれていた物理位置は一切変更しない」** という設計です。
代わりに、新しいバージョンの行をファイルの空き領域に **追記** し、古い行は「もう使わない」マークを付けてそのまま残します。
DELETE も同様で、物理的にはレコードは消えません。

この古いバージョンの「残骸」が、放置するとどんどん溜まる。
それを回収するのが **VACUUM** です。

> COBOL 風に言えば、「REWRITE / DELETE のたびに、毎回 INSERT 相当の動きをしているのが PostgreSQL。
> その後始末を VACUUM がやっている」ということです。

---

## 2. VSAM/ISAM と PostgreSQL の更新方式の決定的な違い

### 2.1 VSAM/ISAM の場合(原位置更新 = in-place update)

```mermaid
flowchart TB
  subgraph BEFORE["更新前"]
    direction LR
    R1B["Rec#1<br/>KEY=100<br/>NAME=田中"]
    R2B["Rec#2<br/>KEY=200<br/>NAME=佐藤"]
    R3B["Rec#3<br/>KEY=300<br/>NAME=鈴木"]
  end
  subgraph AFTER["Rec#2 を UPDATE 後（同じ場所を書き換え）"]
    direction LR
    R1A["Rec#1<br/>KEY=100<br/>NAME=田中"]
    R2A["Rec#2<br/>KEY=200<br/>NAME=佐藤一郎"]
    R3A["Rec#3<br/>KEY=300<br/>NAME=鈴木"]
  end
  BEFORE -- "REWRITE" --> AFTER
```

ポイント:
- レコードの物理位置は変わらない。
- インデックス(索引)が指すアドレスも変わらないので、索引の張り替えは原則不要。
- ただし可変長の場合、収まらなくなるとオーバーフロー領域に追い出される(これが ISAM の悩み)。

### 2.2 PostgreSQL の場合(追記型 = append-only に近い)

```mermaid
flowchart TB
  subgraph BEFORE["更新前"]
    direction LR
    TA["Tuple A<br/>id=100<br/>name=田中"]
    TB["Tuple B<br/>id=200<br/>name=佐藤"]
    TC["Tuple C<br/>id=300<br/>name=鈴木"]
    FREE["（空き）"]
  end
  subgraph AFTER["UPDATE id=200 SET name='佐藤一郎' 後"]
    direction LR
    TA2["Tuple A<br/>id=100<br/>name=田中"]
    TB2["Tuple B'<br/>id=200, name=佐藤<br/>★ dead 扱い"]
    TC2["Tuple C<br/>id=300<br/>name=鈴木"]
    TB3["Tuple B''<br/>id=200, name=佐藤一郎<br/>★ 現行版"]
  end
  BEFORE -- "新版を末尾に追記" --> AFTER
```

ポイント:
- 古い Tuple B は **そのまま残る**。ただし「もう有効ではない」というマーク(後述の `xmax`)が付く。
- 新しいバージョン Tuple B'' はファイル末尾(または別の空きページ)に追記される。
- インデックスは新旧両方を指す可能性がある(状況による)。
- 古いバージョンを物理的に消す処理は、**後でまとめて VACUUM がやる**。

| 観点 | VSAM/ISAM | PostgreSQL |
|---|---|---|
| UPDATE の動作 | 原位置書き換え | 新版を別位置に追記、旧版に削除マーク |
| DELETE の動作 | 領域回収 or 論理削除フラグ | 削除マークのみ、物理データは残る |
| 古いデータの掃除 | 不要(REORG は断片化対策) | **VACUUM が必須** |
| 並行読み取り中の更新 | ロックや競合になりがち | 旧版を読ませる(MVCC)ので無待機 |

この最後の行が、PostgreSQL がわざわざ追記型を選んでいる **本当の理由** です。
次節以降で物理構造に踏み込みます。

---

## 3. PostgreSQL の物理ストレージ構造

PostgreSQL のテーブルは、ディスク上では **複数のファイル(セグメント)** に分かれて保存されます。
1 つのテーブルは 1GB ごとに分割され、`<OID>`, `<OID>.1`, `<OID>.2`, ... というファイル名になります。

各ファイルは **ページ(別名ブロック)** という固定長(デフォルト 8KB)の単位に分割されています。
このページが、ディスク I/O とバッファプールの最小単位です。

### 3.1 ファイル → ページ → タプル の階層

テーブル `employees` のデータファイルは、固定長 8KB のページが連なったものです。

```mermaid
flowchart LR
  subgraph FILE["base/16384/24589（テーブル employees のデータファイル）"]
    direction LR
    P0["Page 0<br/>(8KB)"]
    P1["Page 1<br/>(8KB)"]
    P2["Page 2<br/>(8KB)"]
    P3["Page 3<br/>(8KB)"]
    P4["Page 4<br/>(8KB)"]
    P5["Page 5<br/>(8KB)"]
    PN["..."]
  end
```

1 ページの中身を拡大すると、ヘッダー・Line Pointer 配列・空き領域・タプル本体の 4 セクションに分かれます。

```mermaid
flowchart TB
  HDR["PageHeader (24 bytes)<br/>pd_lsn / pd_checksum / pd_lower / pd_upper / ..."]
  LP["Line Pointer 配列（タプルへのポインタ）<br/>[LP1→][LP2→][LP3→][LP4→] ......"]
  FREE["free space — 空き領域<br/>※ pd_lower 〜 pd_upper の間"]
  T4["Tuple 4"]
  T3["Tuple 3"]
  T2["Tuple 2"]
  T1["Tuple 1"]
  HDR --> LP
  LP -- "↓ pd_lower（伸びる）" --> FREE
  FREE -- "↑ pd_upper（伸びる）" --> T4
  T4 --> T3 --> T2 --> T1
```

**ページ後半は後ろから前へタプルが積まれる**、というのが PostgreSQL のページ内レイアウトの特徴です。

### 3.2 Line Pointer(行ポインタ)という間接層

ここが COBOL エンジニアにとって最初の引っかかりポイントです。
**タプルは Line Pointer を介して間接参照される** という仕組みになっています。

- ページ先頭側に Line Pointer の配列が並んでいる。
- 各 Line Pointer は「このページ内のどのオフセットに、何バイトのタプルが置かれているか」を示す。
- タプル本体はページの後ろから前に向かって積まれる。

```mermaid
flowchart LR
  LP1["LP1"]
  LP2["LP2"]
  LP3["LP3"]
  T1["Tuple 1<br/>KEY=100, NAME=田中, ..."]
  T2["Tuple 2<br/>KEY=200, NAME=佐藤, ..."]
  T3["Tuple 3<br/>KEY=300, NAME=鈴木, ..."]
  LP1 --> T1
  LP2 --> T2
  LP3 --> T3
```

なぜこんな間接層があるのか? — **タプル本体の場所が変わっても、Line Pointer の番号は変えないため** です。
インデックスが指すのは「(ページ番号, Line Pointer 番号)」の組(これを **CTID** といいます)。
ページ内でタプルが詰め直されても、Line Pointer の番号が同じであれば、インデックスを張り直す必要がない。

VSAM の RBA(Relative Byte Address)と少し似ていますが、それより一段抽象化されているとイメージしてください。

### 3.3 CTID = タプルの物理アドレス

```mermaid
flowchart LR
  CTID["CTID = (ページ番号, Line Pointer 番号)"]
  EX["例: (0, 3)"]
  RES["ファイルの 0 ページ目の<br/>Line Pointer 配列 3 番目が<br/>指すタプル"]
  CTID --> EX --> RES
```

`SELECT ctid, * FROM employees;` とすると、実際にこの値が見えます。COBOL でいう ARID(Address Record ID)に近い概念です。

---

## 4. タプルヘッダー — MVCC を支えるメタ情報

各タプルには、本体データの前に **23 バイトのヘッダー** が付きます。
このヘッダーが、追記型 + MVCC を実現する「司令塔」です。

```mermaid
flowchart TB
  subgraph TUPLE["Tuple"]
    direction TB
    subgraph HDR["ヘッダー（HeapTupleHeader, 23 bytes 以上）"]
      direction TB
      F1["t_xmin     : このタプルを作った XID"]
      F2["t_xmax     : 削除/更新した XID（0 = 有効）"]
      F3["t_cid      : コマンド ID"]
      F4["t_ctid     : 自分の CTID または次バージョンの CTID"]
      F5["t_infomask : 各種フラグ（NULL ビットマップ含む）"]
    end
    subgraph DATA["ユーザーデータ（各カラムの値）"]
      direction TB
      D1["id=200, name='佐藤', dept='営業', ..."]
    end
  end
```

### 4.1 重要な 3 フィールド

| フィールド | 役割 | COBOL 的にイメージするなら |
|---|---|---|
| `t_xmin` | このバージョンを作ったトランザクションの番号 | 「作成日時」相当(履歴管理) |
| `t_xmax` | このバージョンを無効にしたトランザクションの番号(0 なら現行) | 「失効日時」相当 |
| `t_ctid` | 同じ論理行の **次のバージョン** へのポインタ(なければ自分自身) | 「次バージョンへの矢印」 |

### 4.2 XID(トランザクション ID)とは

PostgreSQL のすべての更新トランザクションには、32 ビットの連番(XID)が振られます。
1, 2, 3, ... と増えていき、UPDATE / INSERT / DELETE のたびにタプルに刻印されます。

ここがポイント:
- あるトランザクション T が始まったとき、`T が始まる前にコミット済みのトランザクション` のデータだけが見える。
- これを判定するために `xmin` / `xmax` を使う。

可視判定のロジックは概念的に次のようなフローです。

```mermaid
flowchart TB
  START(["visible_to(T, tuple X)"])
  C1{"X.xmin が<br/>T 開始時点でコミット済?"}
  C2{"X.xmax == 0<br/>または<br/>X.xmax が T 開始時点で未コミット?"}
  YES["return True<br/>（見える）"]
  NO1["return False<br/>（まだコミットされていない別バージョン）"]
  NO2["return False<br/>（既に他で無効化された旧バージョン）"]
  START --> C1
  C1 -- yes --> C2
  C1 -- no --> NO1
  C2 -- yes --> YES
  C2 -- no --> NO2
```

これが MVCC(Multi-Version Concurrency Control = 多版型同時実行制御)の核です。

---

## 5. UPDATE / DELETE で物理的に何が起きるか

ここからが本題です。実際にデータを書き換えると、ディスク上で何が起きるかを追います。

### 5.1 初期状態

社員テーブルに 3 行入っている状態を考えます。

```mermaid
flowchart TB
  subgraph LPS["Line Pointers"]
    direction LR
    LP1["LP1"]
    LP2["LP2"]
    LP3["LP3"]
  end
  T1["Tuple 1<br/>xmin=100  xmax=0（有効）<br/>id=1, name=田中"]
  T2["Tuple 2<br/>xmin=100  xmax=0<br/>id=2, name=佐藤"]
  T3["Tuple 3<br/>xmin=100  xmax=0<br/>id=3, name=鈴木"]
  LP1 --> T1
  LP2 --> T2
  LP3 --> T3
```

(全部 XID=100 のトランザクションで INSERT したという想定)

### 5.2 UPDATE を実行

```sql
   BEGIN; -- 新しい XID=150 が割り振られる
   UPDATE employees SET name='佐藤一郎' WHERE id=2;
   COMMIT;
```

物理的にはこうなります:

```mermaid
flowchart TB
  subgraph LPS["Line Pointers（LP4 が新規追加）"]
    direction LR
    LP1["LP1"]
    LP2["LP2"]
    LP3["LP3"]
    LP4["LP4"]
  end
  T1["Tuple 1<br/>xmin=100  xmax=0<br/>id=1, name=田中"]
  T2["Tuple 2（旧版）<br/>xmin=100<br/>★ xmax=150（XID=150 で無効化）<br/>★ ctid → (0,4)<br/>id=2, name=佐藤"]
  T3["Tuple 3<br/>xmin=100  xmax=0<br/>id=3, name=鈴木"]
  T4["Tuple 4（新版・追記）<br/>★ xmin=150（XID=150 が作成）<br/>xmax=0<br/>id=2, name=佐藤一郎"]
  LP1 --> T1
  LP2 --> T2
  LP3 --> T3
  LP4 --> T4
  T2 -. "次バージョン" .-> T4
```

注目点:

1. **古いタプル(Tuple 2)はそのまま残っている**。ただし `xmax=150` がセットされ、「150 以降のトランザクションから見ると無効」になる。
2. **新しいタプル(Tuple 4)が追記された**。これが現行版。
3. 旧タプルの `ctid` が新タプル(0,4)を指している。これにより、旧版を読んでしまったトランザクションも、必要なら新版にたどり着ける。

### 5.3 DELETE を実行

```sql
   BEGIN; -- XID=200
   DELETE FROM employees WHERE id=3;
   COMMIT;
```

```mermaid
flowchart LR
  LP3["LP3<br/>（そのまま）"]
  T3["Tuple 3<br/>xmin=100<br/>★ xmax=200（XID=200 で削除マーク）<br/>id=3, name=鈴木<br/>※ データはまだ物理的に残っている"]
  LP3 --> T3
```

DELETE は **ヘッダーの xmax を書き換えるだけ**。実データはディスクに残ります。

### 5.4 「dead tuple」とは

ここまでで作られた、こんなタプルを **dead tuple(デッドタプル)** と呼びます:

- `xmax` が 0 でない、かつ
- その `xmax` のトランザクションが既にコミット済み、かつ
- もはやどのアクティブトランザクションからも参照されない

dead tuple は、もう誰にも見えない「ゴミ」です。**これを回収するのが VACUUM の主な仕事** です。

### 5.5 HOT update — インデックスを節約する特例

PostgreSQL には HOT(Heap-Only Tuple)update という最適化があります。
**更新したカラムがインデックスに含まれていない** かつ **同じページに新版が収まる** とき、インデックスを張り替えずに済む仕組みです。

```mermaid
flowchart TB
  subgraph NORMAL["通常の UPDATE — インデックスにも (0,4) を追加"]
    direction LR
    IDX1["インデックス"]
    OLD1["Tuple 旧<br/>← LP2"]
    NEW1["Tuple 新<br/>← LP4"]
    IDX1 --> OLD1
    OLD1 -- "ctid" --> NEW1
    IDX1 -. "(0,4) も追加" .-> NEW1
  end
  subgraph HOT["HOT UPDATE — インデックスは触らない"]
    direction LR
    IDX2["インデックス"]
    OLD2["Tuple 旧<br/>← LP2"]
    NEW2["Tuple 新<br/>← LP4"]
    IDX2 --> OLD2
    OLD2 -- "HOT チェーンを辿る" --> NEW2
  end
```

HOT が効くとインデックスの膨張も抑えられ、VACUUM の負担も軽くなります。実運用上はとても重要な最適化です。

---

## 6. なぜ追記型なのか — MVCC の本質

ここで一度立ち止まって、「なぜわざわざ古いデータを残すのか」を整理します。

### 6.1 並行読み取りを止めない

VSAM の世界でも、業務によっては「読んでいる最中に他のジョブが更新したら、どう見えるか」が悩みの種でした。
ロックで囲むと待ちが発生し、囲まないと読み取り中に値が変わって整合性が崩れる。

PostgreSQL は **古いバージョンを残しておく** ことで、これを解決しています。

```mermaid
sequenceDiagram
  autonumber
  participant T1 as T1（SELECT 長時間）
  participant DB as PostgreSQL
  participant T2 as T2（UPDATE）
  Note over T1: 10:00 開始<br/>XID=300
  T1->>DB: SELECT ...（長時間実行）
  Note over T2: 10:05<br/>XID=301
  T2->>DB: UPDATE → 新版を追記、旧版に xmax=301
  Note over T1: 10:30 まだ SELECT 継続中
  DB-->>T1: 旧版を返す<br/>（xmin ≤ 300 かつ xmax = 0 or > 300）
  DB-->>T2: 新版が現行版
  Note over T1,T2: 読み手も書き手も互いをブロックしない
```

これが「読み手は書き手をブロックせず、書き手は読み手をブロックしない」と言われる所以です。

### 6.2 ロールバックも安い

UPDATE をロールバックしたい場合、PostgreSQL は「新版の `xmin` のトランザクションがコミットされなかった」と記録するだけで済みます。
旧版は元々残っているので、自動的にそれが現行版に戻ります。**REDO/UNDO ログの巻き戻しが不要** という大きなメリットがあります。

(Oracle などの UNDO セグメント方式と対照的です。)

### 6.3 代償 — ゴミが溜まる

ただし、当然代償があります:

- 古いバージョン(dead tuple)はずっと残るので、放っておくとファイルが肥大化する。
- インデックスも、新版・旧版の両方を指すエントリで膨れる(HOT が効かない場合)。
- XID は 32 bit なので、いずれ周回する → 周回前に古いタプルを「凍結(freeze)」しないとデータが見えなくなる。

これらをまとめて面倒見るのが、繰り返しになりますが **VACUUM** です。

---

## 7. 追記型の代償 — 放置すると何が壊れるか

### 7.1 テーブル肥大化(Table Bloat)

最も分かりやすい症状です。1 行を 1 万回 UPDATE すると、dead tuple が 1 万個積み上がり、テーブルサイズはどんどん増えます。

```mermaid
flowchart LR
  D1["Tuple1<br/>dead"]
  D2["Tuple2<br/>dead"]
  D3["Tuple3<br/>dead"]
  DOTS["..."]
  D99["Tuple99<br/>dead"]
  A["Tuple100<br/>★ alive（現行版）"]
  D1 --- D2 --- D3 --- DOTS --- D99 --- A
```

論理行数は 1 行なのに、物理サイズは 100 行分。
行数の割にテーブルが巨大、という現象は、ほぼこの bloat が原因です。

### 7.2 インデックス肥大化(Index Bloat)

HOT update が効かない UPDATE では、インデックスにも旧版・新版の両方のエントリが残ります。
インデックスからは「指したタプルが dead だった」ということが分かっても、すぐにインデックスエントリを消しに行くわけではありません。

```mermaid
flowchart LR
  subgraph IDX["B-Tree インデックス（name 列）"]
    direction TB
    E1["'佐藤'     → (0,2)  ← 旧版を指す"]
    E2["'佐藤一郎' → (0,4)  ← 新版を指す"]
    E3["'田中'     → (0,1)"]
    E4["'鈴木'     → (0,3)"]
  end
  NOTE["'佐藤' のエントリは (0,2) が dead でも自動では消えない<br/>VACUUM がインデックスを走査して回収する"]
  IDX -.-> NOTE
```

### 7.3 性能劣化

bloat の直接的な悪影響:

- 同じデータを読むのに、より多くのページを読まされる(I/O 増大)。
- バッファプール(共有メモリ)に dead tuple が乗ってしまい、効率低下。
- インデックスの段数が増えて、ルックアップが遅くなる。

### 7.4 XID 周回アラウンド(Transaction ID Wraparound)

これが **一番怖い問題** です。

- XID は 32 bit = 約 42 億の連番。
- ただし PostgreSQL は「ある XID とある XID のどちらが新しいか」を比較するために、有効範囲を **約 20 億** に制限している(モジュロ演算)。
- もし XID が周回して、過去のタプルの `xmin` より新しいはずの XID が「過去のもの」に見えるようになると…

```mermaid
flowchart TB
  subgraph BEFORE["周回前"]
    B1["現在 XID = 1,999,999,900"]
    B2["Tuple X: xmin=100<br/>→ 「過去」と判定<br/>→ 見える ✓"]
    B1 --> B2
  end
  subgraph AFTER["周回後（現在 XID > 2,100,000,000）"]
    A1["現在 XID = 2,100,000,000+"]
    A2["Tuple X: xmin=100<br/>→ 「2 億も未来」と判定<br/>→ 見えない ✗"]
    A3["過去のデータが論理的に突然消える！"]
    A1 --> A2 --> A3
  end
  BEFORE -- "XID 周回が起きると…" --> AFTER
```

これを防ぐために、PostgreSQL は **古いタプルを定期的に「凍結(FREEZE)」** します。
凍結とは、`xmin` を特殊な「無限の過去」マークに書き換える処理です。
これも VACUUM の重要な仕事の一つで、autovacuum_freeze_max_age を超えると **強制的に anti-wraparound VACUUM** が走ります。

これを止めると、PostgreSQL は最終的に **書き込みを拒否してシャットダウン** します。データを壊さないための自衛機能です。

> **COBOL 的に例えると**: ファイルのレコードに付けたタイムスタンプが、システムの時計の桁あふれで「未来の日付」になってしまい、有効・無効の判定が逆転する、というイメージです。

---

## 8. VACUUM の仕事 — 何を、どう回収するか

ここまでで「VACUUM が何のためにあるか」は明確になりました。
本節では VACUUM が **具体的に何を、どの順序でやるか** を見ます。

### 8.1 VACUUM の処理フロー(通常 VACUUM)

```mermaid
flowchart TB
  S1["① テーブルの各ページを順に走査<br/>（Visibility Map で skip 可能なページは飛ばす）"]
  S2["② ページ内の各タプルを判定<br/>・alive（現行版）→ 何もしない<br/>・dead（誰にも見えない）→ 回収対象としてリストに記録<br/>・必要なら FREEZE（xmin を凍結マークに更新）"]
  S3["③ インデックスを走査<br/>dead タプルを指していたエントリを削除"]
  S4["④ もう一度ヒープを走査<br/>dead タプルの Line Pointer を LP_UNUSED に変更し、<br/>タプル本体の領域を解放（ページ内空き領域として戻す）"]
  S5["⑤ Free Space Map と Visibility Map を更新<br/>・FSM: このページの空きバイト数を記録<br/>・VM: このページに dead/不可視タプルがないかを記録"]
  S6["⑥ テーブル末尾の完全空きページがあれば切り詰め（truncate）"]
  S1 --> S2 --> S3 --> S4 --> S5 --> S6
```

### 8.2 ページレベルで何が変わるか — VACUUM 前後の比較

**VACUUM 前**:

```mermaid
flowchart TB
  subgraph LPS["Line Pointers"]
    direction LR
    LP1["LP1"]
    LP2["LP2"]
    LP3["LP3"]
    LP4["LP4"]
    LP5["LP5"]
  end
  T1["Tuple 1（alive）<br/>xmin=100  xmax=0<br/>id=1, name=田中"]
  T2["Tuple 2（dead）← 古い佐藤<br/>xmin=100  xmax=150<br/>id=2, name=佐藤"]
  T3["Tuple 3（dead）← 削除済み鈴木<br/>xmin=100  xmax=200<br/>id=3, name=鈴木"]
  T4["Tuple 4（alive）← 新しい佐藤一郎<br/>xmin=150  xmax=0<br/>id=2, name=佐藤一郎"]
  T5["Tuple 5（alive）<br/>xmin=180  xmax=0<br/>id=4, name=高橋"]
  LP1 --> T1
  LP2 --> T2
  LP3 --> T3
  LP4 --> T4
  LP5 --> T5
```

**VACUUM 後**:

```mermaid
flowchart TB
  subgraph LPS["Line Pointers"]
    direction LR
    LP1["LP1"]
    LP2["LP2<br/>UNUSED"]
    LP3["LP3<br/>UNUSED"]
    LP4["LP4"]
    LP5["LP5"]
  end
  T1["Tuple 1（alive）<br/>id=1, name=田中"]
  FREE["空き領域（再利用可能）<br/>※ 旧 Tuple2, Tuple3 の領域が戻った<br/>FSM にこの空きサイズが記録される"]
  T4["Tuple 4（alive）<br/>id=2, name=佐藤一郎"]
  T5["Tuple 5（alive）<br/>id=4, name=高橋"]
  LP1 --> T1
  LP4 --> T4
  LP5 --> T5
```

ポイント:
- **タプルの物理位置は動かない**(VACUUM では)。
- Line Pointer は `LP_UNUSED` 状態になり、後で他のタプルに再利用される。
- 空き領域は FSM(Free Space Map)に登録され、次の INSERT/UPDATE がここを再利用する。
- **ファイル自体は縮まない**。だから「VACUUM したのにディスク使用量が減らない」と感じることがある。

### 8.3 Visibility Map と Free Space Map

VACUUM の効率と、その後の性能に効くのが、この 2 つのマップです。

```mermaid
flowchart LR
  MAIN["メインファイル<br/>Page 0..N<br/>（実際のデータ）"]
  VM["_vm（Visibility Map）<br/>1 bit / page"]
  FSM["_fsm（Free Space Map）<br/>1 byte / page"]
  MAIN -.-> VM
  MAIN -.-> FSM
```

- **Visibility Map (VM)**: 各ページについて「全タプルが全トランザクションから可視」かを 1 bit で記録。
  - 次の VACUUM はこの bit が立っているページを skip できる。
  - Index Only Scan(インデックスだけ見れば済むスキャン)もこの情報を使う。
- **Free Space Map (FSM)**: 各ページの空きバイト数を記録。
  - INSERT/UPDATE 時に「どこに入れられるか」を高速に決められる。

VACUUM がこれらを最新化することで、後続のクエリ性能と次回の VACUUM 効率の両方が向上します。

---

## 9. VACUUM と VACUUM FULL の違い

ここは混乱しやすいので独立した節にします。**性質が大きく違います**。

### 9.1 通常 VACUUM(オンライン)

```mermaid
flowchart TB
  subgraph BEFORE["VACUUM 前"]
    direction LR
    P0B["Page 0<br/>a d d"]
    P1B["Page 1<br/>d a d"]
    P2B["Page 2<br/>a a a"]
    P3B["Page 3<br/>d d a"]
  end
  subgraph AFTER["VACUUM 後（サイズ不変、空きを再利用可能化）"]
    direction LR
    P0A["Page 0<br/>a _ _"]
    P1A["Page 1<br/>_ a _"]
    P2A["Page 2<br/>a a a"]
    P3A["Page 3<br/>_ _ a"]
  end
  BEFORE --> AFTER
  LEGEND["凡例: a = alive, d = dead, _ = 空き（再利用可能）"]
```

- **テーブルをロックしない**(共有ロックのみ)。並行 SELECT / INSERT / UPDATE / DELETE は止まらない。
- ページ内に空き領域を作るが、ファイルサイズは原則縮まない。
- 末尾の完全空きページだけは truncate される(タイミングは厳しい条件付き)。
- 日常運用では **これだけで十分**。普段はこれを autovacuum に任せる。

### 9.2 VACUUM FULL(オフライン相当)

```mermaid
flowchart LR
  subgraph OLD["元のテーブル"]
    direction LR
    OP0["Page 0<br/>a d d"]
    OP1["Page 1<br/>d a d"]
    OP2["Page 2<br/>a a a"]
  end
  subgraph NEW["新しいテーブル（裏で構築）"]
    direction LR
    NP0["NewPage 0<br/>a a a a"]
    NP1["NewPage 1<br/>a a"]
  end
  SWAP["元ファイルを差し替え<br/>旧ファイルは削除<br/>インデックスも作り直し"]
  OLD -- "alive だけ詰め直す" --> NEW
  NEW --> SWAP
```

- テーブル全体を **新しいファイルに書き直す**。alive タプルだけを順に詰め直す。
- **AccessExclusiveLock(完全排他ロック)** がかかる。実行中は SELECT すらブロックされる。
- インデックスも作り直す。ディスクは一時的に 2 倍消費する。
- **本当にディスクが縮む**。
- 業務時間中の実行は不可。メンテナンス窓で実施するもの。

VSAM/ISAM の REORG(再編成)に最も近いのが、この VACUUM FULL です。

### 9.3 使い分けの目安

| 状況 | 適切な処置 |
|---|---|
| 毎日の運用 | autovacuum に任せる(=通常 VACUUM) |
| 一度だけ大量 DELETE した | 手動 VACUUM(ANALYZE 込みで) |
| 長年運用してテーブルが極端に bloat | メンテ窓で VACUUM FULL、または `pg_repack` |
| 緊急にディスクを空けたい | VACUUM FULL(ただし停止時間を確保) |

> **補足**: 商用運用では `pg_repack` という拡張機能を使うのが定石です。
> VACUUM FULL と同じくテーブルを再構築しますが、ほぼロックフリーで実行できます。

---

## 10. autovacuum — 自動運転の仕組み

PostgreSQL は標準で **autovacuum** という常駐プロセスを動かしており、上記の VACUUM を自動的に発火させます。
COBOL でいえば「夜間 REORG バッチが、必要に応じて昼間も自動で勝手に走る」イメージです。

### 10.1 起動条件(ざっくり)

各テーブルについて、次の条件を満たすと autovacuum がそのテーブルに対して VACUUM を走らせます。

```mermaid
flowchart LR
  COND["dead tuple 数<br/>＞<br/>autovacuum_vacuum_threshold<br/>＋<br/>autovacuum_vacuum_scale_factor × 全行数"]
  TRIG(["autovacuum 起動"])
  DEF["デフォルト:<br/>threshold = 50<br/>scale_factor = 0.2（= 20%）<br/>→ 行数の 20% が dead で起動"]
  COND -- "条件成立" --> TRIG
  COND -. "パラメータ" .- DEF
```

ANALYZE(統計情報更新)用にも同様のトリガーがあります(`autovacuum_analyze_*`)。

### 10.2 アーキテクチャ

```mermaid
flowchart TB
  LAUNCHER["autovacuum launcher<br/>（常駐、1 分ごとに巡回）"]
  W1["autovacuum worker<br/>テーブル A"]
  W2["autovacuum worker<br/>テーブル B"]
  W3["autovacuum worker<br/>テーブル C"]
  LAUNCHER -- "起動が必要なテーブルを発見" --> W1
  LAUNCHER --> W2
  LAUNCHER --> W3
  NOTE["並列ワーカーで複数テーブルを同時に VACUUM<br/>同時実行数は autovacuum_max_workers（デフォルト 3）"]
  W3 -.-> NOTE
```

### 10.3 主要パラメータ

| パラメータ | 意味 | デフォルト |
|---|---|---|
| `autovacuum` | autovacuum を有効化 | on |
| `autovacuum_max_workers` | 同時ワーカー数 | 3 |
| `autovacuum_naptime` | ランチャーが巡回する間隔 | 1 min |
| `autovacuum_vacuum_threshold` | VACUUM 起動の dead 数しきい値 | 50 |
| `autovacuum_vacuum_scale_factor` | VACUUM 起動の dead 比率 | 0.2 |
| `autovacuum_vacuum_cost_limit` | I/O コストの上限(これを超えると休む) | -1 (=200 を使用) |
| `autovacuum_vacuum_cost_delay` | コスト上限到達時の休止時間 | 2ms (v12+) |
| `autovacuum_freeze_max_age` | 凍結を強制する XID 経過量 | 200,000,000 |

### 10.4 業務時間中に走って大丈夫?

autovacuum は **意図的にゆっくり走る** ように設計されています。
`vacuum_cost_*` パラメータで「ある程度ページを読んだら少し休む」を繰り返すので、業務クエリへの影響は最小化されます。
ただし、大量更新が短時間に集中すると autovacuum が追いつかず、bloat が膨れ続けることもあります(後述)。

---

## 11. XID 周回防止と FREEZE — 最重要の隠しタスク

7.4 節で軽く触れた XID 周回問題を、もう少し深く見ます。

### 11.1 FREEZE とは何か

通常のタプルの `xmin` には実際の XID(例: 12345)が入っていますが、十分古くなったタプルについては、それを **FrozenTransactionId(=2、特別な値)** に書き換えます。これが FREEZE です。

```mermaid
flowchart TB
  subgraph BEFORE["FREEZE 前"]
    B["Tuple<br/>xmin = 12345（実 XID）<br/>xmax = 0"]
  end
  subgraph AFTER["FREEZE 後（VACUUM の一機能）"]
    A["Tuple<br/>★ xmin = Frozen（特殊マーク = 無限の過去）<br/>xmax = 0"]
  end
  BEFORE -- "VACUUM の FREEZE 処理" --> AFTER
```

凍結されたタプルは、XID がどれだけ周回しても「常に過去にコミット済み」と判定されるので、見え方が変わることがありません。

### 11.2 強制 anti-wraparound VACUUM

autovacuum_freeze_max_age(デフォルト 2 億)を超えると、autovacuum は通常の条件を無視して **そのテーブルに対して強制的に VACUUM(FREEZE 込み)** を実行します。

```mermaid
flowchart LR
  Z1["通常運用ゾーン<br/>0 〜 2 億 XID"]
  Z2["警告ゾーン<br/>2 億 〜 5 億 XID<br/>autovacuum_freeze_max_age 到達<br/>↓<br/>強制 anti-wraparound VACUUM"]
  Z3["危険ゾーン<br/>5 億 XID 〜<br/>緊急 VACUUM<br/>↓<br/>DB 停止リスク"]
  Z1 --> Z2 --> Z3
```

危険ゾーンに達すると、PostgreSQL は **新規書き込みを拒否してシャットダウン** し、シングルユーザーモードでの修復が必要になります。これは絶対に避けたい事態です。

### 11.3 監視ポイント

```sql
   -- 各データベースの「凍結まであと何 XID 残っているか」を確認
   SELECT datname, age(datfrozenxid)
   FROM pg_database
   ORDER BY age(datfrozenxid) DESC;
```

`age(datfrozenxid)` が autovacuum_freeze_max_age に近づいてきたら、autovacuum が追いつくか要確認です。

---

## 12. 運用 Tips とトラブルシュート

### 12.1 状態確認の基本コマンド

```sql
   -- テーブルごとの最終 VACUUM 時刻と dead タプル数
   SELECT
     schemaname,
     relname,
     n_live_tup,          -- 推定 alive 行数
     n_dead_tup,          -- 推定 dead 行数
     last_vacuum,
     last_autovacuum,
     last_analyze,
     last_autoanalyze
   FROM pg_stat_user_tables
   ORDER BY n_dead_tup DESC
   LIMIT 20;
```

```sql
   -- bloat を簡易確認(物理サイズ vs 行数)
   SELECT
     relname,
     pg_size_pretty(pg_relation_size(oid)) AS table_size,
     reltuples
   FROM pg_class
   WHERE relkind = 'r'
   ORDER BY pg_relation_size(oid) DESC;
```

### 12.2 よくあるトラブル

**(1) autovacuum が動いているのに dead が減らない**

→ **長時間トランザクション** が動いている可能性が高い。
古いトランザクションが残っていると、VACUUM は「まだ誰かが見ているかもしれない」と判断し、dead タプルを回収できません。

```sql
   -- 古いトランザクションを探す
   SELECT
     pid, usename, state,
     now() - xact_start AS xact_age,
     query
   FROM pg_stat_activity
   WHERE xact_start IS NOT NULL
   ORDER BY xact_start ASC;
```

数時間放置されたアイドルトランザクション(`idle in transaction`)が見つかったら、それが犯人です。

**(2) VACUUM が遅い / 終わらない**

→ `vacuum_cost_*` 設定で意図的にゆっくり走っている。
緊急であれば手動で `VACUUM (VERBOSE) tablename;` を流すか、`autovacuum_vacuum_cost_delay` を一時的に下げる。

**(3) ディスクが減らない**

→ 通常 VACUUM ではファイルは縮まないのが正常。
本当に減らしたいなら `VACUUM FULL` か `pg_repack`、もしくは bloat が出にくいデータ設計(後述)を検討する。

**(4) anti-wraparound VACUUM が走り始めて他の VACUUM が止まる**

→ ある特定のテーブルが FREEZE を要求している。autovacuum の優先順位が変わり、他のテーブルへの VACUUM が後回しになる。
事前に余裕を持って FREEZE が回るよう、`autovacuum_freeze_max_age` の監視を続けるか、定期的に手動 `VACUUM FREEZE` を計画する。

### 12.3 bloat を出にくくする設計指針

| 観点 | 推奨 |
|---|---|
| 更新頻度の高い列 | できるだけインデックスを張らない(HOT を効かせる) |
| ホットスポット | パーティション化で分散させる |
| 巨大な追記専用テーブル | INSERT only ならそもそも bloat しないので素直 |
| 大量 DELETE する設計 | パーティションを切って DROP / DETACH で対応(VACUUM 不要) |

特に最後の点が COBOL エンジニアにとって意外なポイントです。
「毎月末に古いデータを削除する」業務なら、**DELETE せずにパーティションごと切り捨てる** のが PostgreSQL 流の正解です。
ジョブ感覚で言えば「ファイル世代を捨てる」のと同じで、VACUUM の負担をゼロにできます。

### 12.4 手動 VACUUM の実行例

```sql
   -- 通常 VACUUM(進捗を表示)
   VACUUM (VERBOSE, ANALYZE) employees;

   -- 並列 VACUUM(v13+, インデックスを並列処理)
   VACUUM (PARALLEL 4) large_table;

   -- 強制 FREEZE
   VACUUM (FREEZE, VERBOSE) employees;

   -- フル再構築(注意:排他ロック)
   VACUUM FULL employees;
```

---

## 13. まとめ — COBOL の言葉で振り返る

最後に、本書のキーポイントを COBOL/VSAM の言葉で並べ直します。

| PostgreSQL | COBOL/VSAM での近い概念 | 補足 |
|---|---|---|
| ページ(8KB) | ブロック / CI(Control Interval) | ディスク I/O の単位 |
| タプル | レコード | 行 1 つ |
| Line Pointer | スロットへの間接ポインタ | 物理位置を抽象化 |
| CTID | RBA に近い物理アドレス | (ページ番号, ポインタ番号) |
| xmin / xmax | レコードの「有効期間」を示す独自タイムスタンプ | XID で世代管理 |
| 追記型 UPDATE | DELETE + INSERT を同じトランザクションで | 原位置書き換えではない |
| dead tuple | 論理削除済みレコード | xmax 付き、まだ物理的に残存 |
| VACUUM | 領域解放(REORG の軽量版) | ファイルは縮まない、空き領域を再利用化 |
| VACUUM FULL / pg_repack | REORG(再編成) | ファイルが縮む、排他ロック必要 |
| autovacuum | 自動 REORG ジョブ | 常駐、業務時間中も動く |
| FREEZE | 「もう古い」マークの付け直し | XID 周回防止のため必須 |
| FSM / VM | 空きブロック管理表に相当 | INSERT 配置の高速化と VACUUM 最適化 |

### 押さえておくべきこと

1. **PostgreSQL の UPDATE は実質「新版を追記 + 旧版に削除印」**。原位置更新ではない。
2. その副産物として **dead tuple が必ず溜まる**。これを回収するのが VACUUM。
3. **通常 VACUUM ではファイルは縮まない**。空きを再利用可能にするだけ。縮めたいなら VACUUM FULL か pg_repack。
4. **autovacuum が肝**。設定が緩いと bloat が蓄積する。dead tuple 数と長時間トランザクションを監視する。
5. **XID 周回は事業継続の話**。anti-wraparound VACUUM をブロックしないこと。
6. **VSAM の REORG 感覚を一度忘れる**。PostgreSQL では「常に少しずつ掃除し続ける」が基本姿勢。

VACUUM は「PostgreSQL の癖」ではなく、「追記型 + MVCC を採用したことの必然」です。
その必然性が腑に落ちれば、運用設計も自然と見えてきます。

---

## 付録:用語集

| 用語 | 説明 |
|---|---|
| MVCC | Multi-Version Concurrency Control。多版型同時実行制御 |
| XID | Transaction ID。32 bit 連番のトランザクション識別子 |
| CTID | タプルの物理位置 `(ページ番号, Line Pointer 番号)` |
| HOT | Heap-Only Tuple。インデックスを更新せずに済む UPDATE 最適化 |
| FSM | Free Space Map。各ページの空き領域サイズ管理 |
| VM | Visibility Map。各ページが全可視かを示す bit map |
| FREEZE | xmin を「無限の過去」マークに書き換える処理 |
| anti-wraparound VACUUM | XID 周回防止のための強制 VACUUM |
| bloat | dead タプルやインデックスエントリで肥大化した状態 |
| pg_repack | テーブルをロックフリーで再構築する拡張機能 |
