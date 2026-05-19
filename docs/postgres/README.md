# PostgreSQL 入門 — 図で理解する追記型 RDB

> **対象読者**:
> - VSAM / ISAM / 順編成ファイルなど、**原位置更新（in-place update）の世界** で長く開発・運用してきた方
> - RDB（特に PostgreSQL）の経験は浅く、「`UPDATE` するだけなのに、なぜ `VACUUM` が必要なのか？」が腑に落ちていない方
> - `autovacuum` が走っているのは知っているが、内部で何を回収しているのか曖昧な方
>
> **本書のスタンス**:
> 「PostgreSQL は **追記型（append-only に近い）** で書き、古い版は **後から掃除する**」
> という設計思想を出発点に、`UPDATE` / `DELETE` 時にファイル上で何が起きているのかを
> **物理レイアウト（ページ・タプル・Line Pointer）** のレベルまで踏み込んで説明します。
>
> VSAM の REWRITE や GDG の世代管理と **対比** することで、
> 「MVCC とは何か」「VACUUM は何をしているか」をメインフレーム経験者の言葉で腑に落とします。

---

## 章構成

| # | タイトル | 主な内容 |
|---|---|---|
| 1 | [VACUUM と MVCC の本質](01-vacuum-and-mvcc.md) | 追記型ストレージ、タプルヘッダー（xmin/xmax）、dead tuple、VACUUM / VACUUM FULL、autovacuum、XID 周回防止 |

今後、以下のテーマを順次追加予定です（章番号は仮）。

| # | 予定テーマ | 想定内容 |
|---|---|---|
| 2 | トランザクションと分離レベル | MVCC を踏まえた READ COMMITTED / REPEATABLE READ / SERIALIZABLE の挙動 |
| 3 | インデックスの内部構造 | B-tree、HOT update、インデックス bloat |
| 4 | WAL とリカバリ | 先行書き込みログ、チェックポイント、PITR |
| 5 | 実行計画と統計情報 | `EXPLAIN ANALYZE` の読み方、`ANALYZE` の役割 |

---

## 全体像（先に一望する）

PostgreSQL の「行を更新する」という操作は、ファイル上で見ると次のように進みます。

```mermaid
flowchart LR
  subgraph CLIENT["クライアント"]
    SQL["UPDATE t SET name='佐藤一郎'<br/>WHERE id=200"]
  end
  subgraph HEAP["テーブル本体（ヒープ）<br/>8KB ページの列"]
    direction TB
    OLD["旧タプル<br/>xmin=100<br/>xmax=∞ → 150"]
    NEW["新タプル<br/>xmin=150<br/>xmax=∞"]
    OLD -. 旧版は残したまま .-> NEW
  end
  subgraph CLEAN["後始末（非同期）"]
    AV["autovacuum"]
    VAC["VACUUM"]
    AV --> VAC
  end
  SQL -- "新しい行を追記" --> NEW
  SQL -- "旧行に削除印（xmax）" --> OLD
  VAC -- "dead tuple を回収<br/>空き領域として再利用可能化" --> HEAP
```

ポイントは 3 つだけです。

- `UPDATE` は **原位置更新ではなく、新版を追記 + 旧版に削除印**。
- 旧版（dead tuple）は **すぐには物理的に消えない**。
- それを後から回収するのが **VACUUM**（自動なら autovacuum）。

---

## VSAM / メインフレーム時代との対比

| VSAM / ISAM / COBOL | PostgreSQL |
|---|---|
| ブロック / CI（Control Interval） | ページ（8KB） |
| レコード | タプル（行 1 つ） |
| RBA（相対バイトアドレス） | CTID = `(ページ番号, Line Pointer 番号)` |
| REWRITE で原位置更新 | UPDATE は「追記 + 旧版に削除印」 |
| DELETE = 論理削除フラグ or 即時除去 | DELETE = 旧タプルに `xmax` を書くだけ |
| REORG（再編成）でファイルを詰め直す | VACUUM FULL / pg_repack でテーブルを再構築 |
| 月次など計画的な REORG ジョブ | autovacuum が **常時少しずつ** 掃除 |
| GDG（世代データ群）で N 世代を保持 | MVCC で **トランザクションごとに見える版** が異なる |

VSAM の世界では「**REORG しないとパフォーマンスが落ちる**」のと同じ感覚で、
PostgreSQL では「**VACUUM が回らないと bloat が溜まる**」と理解すれば、運用イメージが繋がります。

ただし PostgreSQL は **計画的な大規模 REORG ではなく、常駐の autovacuum による継続的な掃除** が基本姿勢である、という点が運用設計上の大きな違いです。

---

## 教材内のコマンド表記

```powershell
$ psql -U postgres -d mydb       # シェルのコマンド
=# SELECT * FROM pg_stat_activity;  # psql 内部のコマンド
```

- `$` はシェル（PowerShell / bash 共通）のプロンプト記号です。
- `=#` は psql のプロンプト記号です。実際に打ち込むのはプロンプトの後ろの部分のみです。
- Windows の PowerShell でも、`psql` がインストールされていれば同じコマンドが動きます。

---

## 読み進め方

1. **まず 1 章** を通読して、「PostgreSQL の UPDATE は原位置更新ではない」を腑に落とす
2. 章内の **「物理ストレージ構造」「タプルヘッダー」** の節で **xmin / xmax / CTID** を覚える
3. **VACUUM / VACUUM FULL / autovacuum** の節を読み、運用上のメンテナンス対象が何かを掴む
4. **XID 周回防止と FREEZE** の節は、長期運用 DB の事業継続に直結するので必ず一度は目を通す

各節には COBOL / VSAM との **対比コラム** が散りばめてあります。
「自分の知っている世界では何に相当するのか？」を意識しながら読み進めてください。
