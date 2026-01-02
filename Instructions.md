# **開発指示書: Cloudflare Workers向け oEmbedプロキシ (Iframely-Lite)**

## **1\. プロジェクト概要**

Node.jsベースのIframelyをCloudflare Workers向けに軽量化して移植します。  
依存ライブラリを最小限に抑え、Edge環境で動作するように以下の2つのコンポーネントを作成します。

1. **Build Script (Node.js):** oEmbedプロバイダー定義を変換するスクリプト。  
2. **Worker Script (Cloudflare Workers):** リクエストを処理するWorkerスクリプト。

## **2\. 環境要件**

* **Runtime:** Cloudflare Workers  
* **Language:** TypeScript  
* **HTML Parsing:** Cloudflare Native HTMLRewriter (必須)  
* **Restrictions:** cheerio, jsdom, iconv 等の重いライブラリは使用禁止。

## **3\. コンポーネント詳細**

### **A. Build Script (scripts/build-providers.ts)**

**目的:** providers.json を読み込み、Worker用の静的TypeScriptファイル(src/generated-providers.ts)を生成する。

入力: providers.json (パスは適宜調整)  
出力: src/generated-providers.ts  
**処理:**

1. providers.json を読み込む。  
2. 各エントリについて:  
   * templates 配列内の正規表現文字列をチェック。  
   * 認証が必要なプロバイダー(Facebook, Instagramなど)は除外設定可能にする。  
3. TypeScriptファイルとして出力:  
   * export const providers \= \[...\] の形式。  
   * 正規表現は文字列ではなく new RegExp(...) 形式またはリテラルで出力されるようにする(Worker起動時のオーバーヘッド削減のため、可能な限りリテラルが望ましいが、文字列からの動的生成でも可とする)。

### **B. Worker Script (src/index.ts)**

**エンドポイント:** GET /oembed?url={target\_url}

**処理フロー:**

1. **Static Discovery (優先):**  
   * src/generated-providers.ts のリストを使用。  
   * target\_url が templates (正規表現) にマッチするか確認。  
   * **マッチ:**  
     * endpoint URLを構築 (プレースホルダー置換: {1}, {url}, {format}=json)。  
     * Endpointへ fetch。  
     * 結果のJSONをクライアントへ返す。  
   * **非マッチ:** 次のステップへ。  
2. **Generic Fallback (汎用解析):**  
   * target\_url へ fetch (User-Agent等を適切に設定)。  
   * HTMLRewriter でレスポンスをストリーム解析。  
   * **抽出対象:**  
     * \<link rel="alternate" type="application/json+oembed"\> (Discovery URL)  
     * OpenGraph (og:title, og:image, og:description, og:video 等)  
     * Twitter Cards (twitter:title, twitter:image 等)  
     * Basic Meta (title, description)  
   * **Discovery URL発見時:** そのURLへ fetch し結果を返す。  
   * **未発見時:** 抽出したメタデータから oEmbed互換JSONを作成して返す。

**JSONレスポンス形式 (Fallback時):**

{  
  "type": "link",  
  "version": "1.0",  
  "title": "...",  
  "author\_name": "...",  
  "provider\_name": "...",  
  "thumbnail\_url": "...",  
  "width": null,  
  "height": null  
}

## **4\. サンプルコード (参考)**

### **HTMLRewriter Handler**

class MetaHandler {  
  constructor(public metadata: any) {}  
  element(element: Element) {  
    const prop \= element.getAttribute('property') || element.getAttribute('name');  
    const content \= element.getAttribute('content');  
    if (prop && content) {  
        // プロパティ名に応じたマッピング処理  
        if (prop \=== 'og:title') this.metadata.title \= content;  
        // ... 他のプロパティ  
    }  
  }  
}

## **5\. 出力ファイル構成**

以下のファイル群を作成してください。

* package.json  
* tsconfig.json  
* wrangler.toml  
* scripts/build-providers.ts  
* src/index.ts  
* src/utils.ts (URL正規化、マッチングロジック等)