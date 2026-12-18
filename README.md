# dtab Desk AI

Huawei dtab Compact d-02H（Android 5.1.1）を卓上スマートAIディスプレイにするための、単一ページWebアプリです。

公開URL: https://hato2170.github.io/dtab-desk-ai/

## テーマ

右上の切替ボタンで、2つのテーマをワンタップで切り替えられます。選択は `localStorage` に保存されます。

- **インテリア（デフォルト）**: Apple StandBy風のダークで落ち着いたデザイン。大きな時計、茅ヶ崎市の天気、ミニ音楽プレイヤー、下部の波形バー。
- **相棒**: やさしい丸い白い目と笑顔の相棒キャラクターが中央にいる、あたたかいデザイン。瞬きや、話しかけたときの嬉しそうなアニメーション付き。

## 主な機能

- **時計・日付**: 24時間表示の大きな時計（HH:MM＋秒）、日付・曜日。
- **茅ヶ崎の天気**: Open-Meteo APIから取得。現在気温、天気アイコン、最高・最低気温、降水確率を表示。30分ごとに自動更新し、直前のデータをキャッシュします。旧Android端末で直接取得に失敗したときは、`mokori.onrender.com` / `mokori-media.onrender.com` の `/api/weather` 中継 → wttr.in → 気象庁（神奈川県）の順で自動フォールバックします。すべて失敗したときは、どの取得先がどんな理由（通信エラー(0)・HTTP 5xx・タイムアウト等）で失敗したかをカード内に小さく表示します。
- **音楽プレイヤー**: 2つのモードを切り替えて再生できます。
  - **作業用BGM（内蔵Lo-Fi）**: Web Audio APIで合成する4曲のLo-Fi/アンビエントBGM。再生・一時停止、前の曲・次の曲、進行バー、曲名表示。外部音源やAPIキーは不要です。
  - **曲・アーティスト検索（本物の曲）**: 音楽カードの🔍ボタンで検索画面をひらき、アーティスト名・曲名で検索してジャケット画像つきの一覧から選んで再生できます。検索は `mokori.onrender.com` / `mokori-media.onrender.com` の `/api/music/search`（CORS `*`）を使い、使えないときは iTunes Search API にフォールバックします。再生は、まず `mokori-media.onrender.com` の `/api/music/full` でフル尺の音源を解決し、`/api/music/fullfile`（Range配信の mp3/mp4）で1曲まるごと再生。見つからない・失敗したときは iTunes の30秒プレビューに自動で切り替わります。検索画面の下から作業用BGMにもいつでも戻れます。
- **音声AIアシスタント**:
  - 下部の波形ピルをタップすると聞き取りモードに。`webkitSpeechRecognition`（`ja-JP`）が使える端末では音声入力、非対応端末でもテキスト入力欄が開きます。
  - 返答は画面中央付近の半透明カードに表示し、`window.speechSynthesis`（`ja-JP`）で読み上げます（設定でオン・オフ可能）。
  - 時刻・日付・天気・タイマー・音楽操作・テーマ切替・明るさ・全画面・雑談は、キーなしでもローカル処理で即座に返します。
  - 「STUTSかけて」「Kaneee流して」のように言うと、曲を自動検索してそのまま再生を始めます。
  - 設定（歯車）からGemini APIキーを入力すると、オープンな質問もGemini APIで直接回答します。キーはブラウザの `localStorage` にのみ保存され、コードや公開ページには含まれません。
  - Gemini APIキーを入力していない場合の無料AI会話は、`app.js` の `FREE_AI_URL` に設定した中継サーバー（Cloudflare Workers AI の無料枠を使う `https://dtab-gemini-proxy.hato-admin2026.workers.dev/api/chat`、APIキー不要）へ自動で送ります。
- **全画面・夜間減光**: 右上のボタンで全画面表示と夜間減光を切り替えられます。状態は `localStorage` に保存されます。

## ローカルコマンドの例

- 「今何時」「今日は何日」
- 「天気は」「今日は寒い？」
- 「3分タイマー」「タイマーを止めて」「残り何分」
- 「音楽かけて」「音楽止めて」「次の曲」「前の曲」「作業用BGMかけて」
- 「STUTSかけて」「Kaneee流して」（曲・アーティスト検索から自動再生）
- 「今の曲」「何の曲」
- 「かわいくして」「インテリアにして」
- 「暗くして」「明るくして」「全画面にして」
- 「ありがとう」「疲れた」「暇だよ」などの雑談

## Android 5.1.1 互換について

- JavaScriptは完全なES5構文（`var` / `function` / `XMLHttpRequest`）で記述しています。
- CSSは古いWebKitでも崩れにくいよう、flexboxの `-webkit-` 接頭辞や絶対配置を併用しています。
- 音声認識・音声合成・Web Audio APIは端末のChrome/WebViewの対応状況に依存します。音声認識が使えない場合もテキスト入力で質問できます。

## プライバシー

- APIキーや個人情報はリポジトリに含まれていません。
- 外部通信は、Open-Meteo とmokoriの天気中継・wttr.in・気象庁（天気、予備含む）、曲の検索・再生時の `mokori.onrender.com` / `mokori-media.onrender.com`、iTunes Search API と Apple の画像・試聴配信（`mzstatic.com` / `audio-ssl.itunes.apple.com`）、およびGemini API（設定キー直接）またはCloudflare Workers AIの中継（`dtab-gemini-proxy.hato-admin2026.workers.dev`、無料会話）に対して行われます。
- GeminiのAPIキーなど秘密情報はリポジトリや公開ページには含めません（中継サーバーの環境変数のみ）。無料会話の中継（Cloudflare Workers AI）はキー不要で動きます。
