# Mermaid → PNG ビルドツール

`docs/**/images/*.mmd` を一括で PNG に変換します。

## 前提

- Node.js 20 以上
- pnpm 10 以上
- 初回実行時、`@mermaid-js/mermaid-cli` が裏で Chromium をダウンロードします（数百 MB）。社内プロキシ環境では事前に環境変数 `PUPPETEER_DOWNLOAD_BASE_URL` 等の設定が必要な場合があります。

## 使い方

```powershell
cd tools/mermaid
pnpm install
pnpm run build
```

`docs/` 以下を再帰探索し、`*.mmd` を見つけたら同じディレクトリに `*.png` を出力します。

## 個別変換

```powershell
pnpm exec mmdc -i path/to/diagram.mmd -o path/to/diagram.png -t neutral -b white --scale 2
```

## 備考

- GitHub / VSCode は Markdown 内の Mermaid を直接レンダリングするため、**PNG 化は必須ではありません**。
  社内 Wiki 等、Mermaid を解釈できないビューワーで配布する時のために用意しています。
- 教材本文では、Mermaid のコードブロックを正としつつ、必要に応じて `![](images/foo.png)` で PNG を併載する運用です。
