// ゲーム一覧（index.html を直接開いても読み込めるように JavaScript で持つ）
// ゲームを追加するときは、この games 配列に追加してください。
// titleParts: 題名の改行してよい区切り（この区切りの間でしか改行しない）。長い題名は必ず入れる。
// releaseAt: 公開日時（日本時間）。この時刻まではサムネに「COMING SOON」を出し、遊べないようにする（url の代わりに urlEnc＝URLをBase64にしたものを入れる）。
// cover: 表紙画像（covers/ フォルダ、16:10 推奨）。ないときは color（テーマカラー）とタイトルの表紙になります。
window.PLAYROOM_GAMES = {
  "games": [
    {
      "id": "melt-study",
      "titleParts": ["MELT\u00a0", "STUDY"],
      "title": "MELT STUDY",
      "description": "氷が溶けきるまで勉強する、時間を一切表示しない3Dタイマー。製氷皿の8つの氷から1つ選ぶと、ロックグラスの中で静かに溶けていく。アプリを離れて10秒で氷が割れる。オルゴール・ローファイ・ピアノのBGM、勉強カレンダーのスタンプ、称号21種つき。",
      "url": "games/melt-study/",
      "category": "勉強",
      "emoji": "🧊",
      "cover": "covers/melt-study.jpg",
      "color": "#24170f"
    },
    {
      "id": "yorimichi-2027",
      "titleParts": ["初御籤", "2027"],
      "title": "初御籤2027",
      "description": "年越しのあいさつに添える、新年の初みくじ。筒を振って一本ひけば、百人一首ふうの札が出る。全7777種、裏面には願望・待人・学問などの運勢。2027年（丁未）の楽しみなイベント10件も季節ごとに紹介。",
      "releaseAt": "2027-01-01T00:01:00+09:00",
      "urlEnc": "Z2FtZXMveW9yaW1pY2hpLTIwMjcv",
      "category": "季節",
      "emoji": "⛩️",
      "cover": "covers/yorimichi-2027.jpg",
      "color": "#17151d"
    },
    {
      "id": "vege-link-app",
      "titleParts": ["ベジリンク", " アプリ版"],
      "title": "ベジリンク アプリ版",
      "description": "ベジリンクをUnityで作り直したアプリ版。スマホのブラウザでも全画面で遊べる。記録・ガチャ・直売所・ランキングはWeb版と共通（引き継ぎコードで行き来できる）。",
      "url": "games/vege-link-app/",
      "category": "パズル",
      "emoji": "🥕",
      "cover": "covers/vege-link.jpg?v=2",
      "color": "#3E8E41"
    },
    {
      "id": "nobishiro-run",
      "titleParts": ["ノビシロ・", "ラン"],
      "title": "ノビシロ・ラン",
      "description": "ITクイズに答えて走る、一人称のエンドレスランナー。正解のゲートをくぐってITQを伸ばし、6種類のバグをかわせ。ITパスポート・基本情報・応用情報の全範囲552問。",
      "url": "games/nobishiro-run/",
      "category": "クイズ",
      "emoji": "🏃",
      "cover": "covers/nobishiro-run.jpg?v=3",
      "color": "#0f5c4a"
    },
    {
      "id": "cake-split",
      "titleParts": ["ケーキ", "等分", "チャレンジ"],
      "title": "ケーキ等分チャレンジ",
      "description": "8種類のチーズケーキを、ナイフでぴったり公平に切り分けよう。指2本で直線カットも。ズレの少なさを100点満点で採点。",
      "url": "games/cake-split/",
      "category": "パズル",
      "emoji": "🧀",
      "cover": "covers/cake-split.jpg",
      "color": "#7a4a2a"
    },
    {
      "id": "train-Law",
      "titleParts": ["慣性に", "あらがえ"],
      "title": "慣性にあらがえ",
      "description": "つり革なしで、降りる駅まで立ち続けろ。発車・ブレーキ・カーブの慣性に耐える電車バランスゲーム。山手線・中央線・京王線の3路線、混雑した車内とリアルなアナウンス付き。",
      "url": "games/train-Law/",
      "category": "アクション",
      "emoji": "🚃",
      "cover": "covers/train-Law.jpg",
      "color": "#1B4D3E"
    },
    {
      "id": "coin-carton",
      "titleParts": ["カル整トン"],
      "title": "カル整トン",
      "description": "カルトンに山盛りの小銭を、仕分けトレーへひたすら仕分けて数えるタイムアタック。日本・アメリカ・ユーロ・イギリス・韓国・中国の6通貨。最後は金種表に枚数を書いて確定。",
      "url": "games/coin-carton/",
      "category": "パズル",
      "emoji": "🪙",
      "cover": "covers/coin-carton.jpg",
      "color": "#1E50A2"
    },
    {
      "id": "kokoro-banzuke",
      "titleParts": ["ココロ", "番付"],
      "title": "ココロ番付",
      "description": "あの人の1着・2着・3着を当てろ！7つの選択肢から主役の本音の着順を予想する、2〜8人のパーティーゲーム。当てた分だけアイスが積み上がる。カップル・家族・親友から飲み会・旅行先まで11ジャンル＋4軸の性格診断。",
      "url": "games/kokoro-banzuke/",
      "category": "パーティー",
      "emoji": "🍦",
      "cover": "covers/kokoro-banzuke.jpg",
      "color": "#ff6b6b"
    },
    {
      "id": "ticket-rush",
      "titleParts": ["チケット", "争奪戦"],
      "title": "チケット争奪戦",
      "description": "10:00の発売開始と同時に、覚えた条件どおりのチケットを買い切れ。コンサート・美術館・コラボカフェなどの先着チケットを、会員ログイン・日時・席種・枚数・決済・受取まで本物そっくりの手順で。電話・通知・広告の「じゃま」にも負けるな。",
      "url": "games/ticket-rush/",
      "category": "シミュレーション",
      "emoji": "🎫",
      "cover": "covers/ticket-rush.jpg",
      "color": "#1e4fb8"
    },
    {
      "id": "seisho-shokan",
      "titleParts": ["星晶", "召喚"],
      "title": "星晶召喚",
      "description": "ありふれた日常を、豪華な3D演出のガチャで引く。16種のガチャ・全558種の図鑑・ストーリー・交換所つき。召喚に使う星晶石はミニゲームで無料で集められる。",
      "url": "games/seisho-shokan/",
      "category": "ガチャ",
      "emoji": "🔮",
      "cover": "covers/seisho-shokan.jpg",
      "color": "#14112e"
    },
    {
      "id": "color-ball",
      "titleParts": ["防犯", "カラーボール・", "ストライク"],
      "title": "防犯カラーボール・ストライク",
      "description": "銃を向けられたコンビニ店員になって、強盗が背を向けて逃げ出した一瞬に防犯カラーボールを投げつけろ。フェイントに注意。練習・実践・エンドレスの3モードとランキングつき。",
      "url": "games/color-ball/",
      "category": "アクション",
      "emoji": "🔴",
      "cover": "covers/color-ball.jpg",
      "color": "#c0392b"
    }
  ]
};
