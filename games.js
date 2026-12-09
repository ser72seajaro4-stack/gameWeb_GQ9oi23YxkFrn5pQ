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
      "description": "時計は見ない、氷を見る。残り時間は一切出ず、グラスの氷が溶けきったら勉強おしまい。スマホを触れば10秒で氷が割れる、ちょっと厳しい3Dタイマー。",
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
      "description": "筒を振って、2027年の運だめし。出てくる札は百人一首ふうの全7777種。年越しのあいさつに、とっておきの一枚を添えよう。",
      "releaseAt": "2027-01-01T00:01:00+09:00",
      "urlEnc": "Z2FtZXMveW9yaW1pY2hpLTIwMjcv",
      "category": "季節",
      "emoji": "⛩️",
      "cover": "covers/yorimichi-2027.jpg",
      "color": "#17151d"
    },
    {
      "id": "vege-link-app",
      "titleParts": ["ベジリンク"],
      "title": "ベジリンク",
      "description": "なぞってつなげて、野菜を一気に消す気持ちよさ！世界の野菜175種を集めるうちに、栄養も旬も自然と覚えてしまう。3Dガチャとフレンドの直売所で、畑をにぎやかにしよう。",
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
      "description": "走りながらIT試験対策。正解のゲートをくぐるたびにITQがぐんぐん伸びる。迫るバグをかわして、どこまで伸ばせる？ITパスポートから応用情報まで552問。",
      "url": "games/nobishiro-run/",
      "category": "クイズ",
      "emoji": "🏃",
      "cover": "covers/nobishiro-run.jpg?v=3",
      "color": "#0f5c4a"
    },
    {
      "id": "cake-split",
      "titleParts": ["= CaKe.C"],
      "title": "= CaKe.C",
      "description": "その一切れ、本当に同じ大きさ？ナイフ一本で、チーズケーキを目分量でぴったり等分。ズレは100点満点で容赦なく採点される。",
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
      "description": "つり革なしで、降りる駅まで立ち続けろ。発車、急ブレーキ、カーブの揺れに足だけで耐える電車バランスゲーム。山手線・中央線・京王線の3路線。",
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
      "description": "山盛りの小銭を、ひたすら仕分けて数える。6か国の硬貨が入り混じるカルトンを、どこまで速く正確に片づけられるか。レジ締めの気持ちよさを、ゲームで。",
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
      "description": "「あの人なら、これを1位にするはず」。7つの選択肢から、主役の本音のベスト3を当てるパーティーゲーム。当てるたびにアイスが積み上がる。2〜8人で遊べて、意外な一面が見えてくる。",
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
      "description": "10:00ちょうど、争奪戦スタート。日時・席種・枚数を間違えずに、決済まで最速で駆け抜けろ。鳴り出す電話や通知のじゃまに負けず、狙いのチケットを手に入れられるか。",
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
      "description": "「定時退社」も「半額シール」も、豪華な3D演出で引けば★5。ありふれた日常を集める召喚ガチャ。16種のガチャで全558種の図鑑を埋めよう。石はミニゲームで無料で集まる。",
      "url": "games/seisho-shokan/",
      "category": "ガチャ",
      "emoji": "🔮",
      "cover": "covers/seisho-shokan.jpg",
      "color": "#14112e"
    },
    {
      "id": "color-ball",
      "titleParts": ["カラボ", "ストライク"],
      "title": "カラボストライク",
      "description": "銃口がそれた一瞬が勝負。背を向けて逃げ出す強盗に、防犯カラーボールを投げつけろ。早すぎれば撃たれ、遅すぎれば逃げられる。フェイントを見抜け。",
      "url": "games/color-ball/",
      "category": "アクション",
      "emoji": "🔴",
      "cover": "covers/color-ball.jpg",
      "color": "#c0392b"
    },
    {
      "id": "minesweeper",
      "titleParts": [
        "マイン",
        "スイーパー"
      ],
      "title": "マインスイーパー",
      "description": "数字だけを手がかりに、地雷のありかを読み切れ。最初の1マスは必ず安全。初級から30×16の上級まで、ベストタイムの更新に挑もう。",
      "url": "games/minesweeper/",
      "category": "パズル",
      "emoji": "💣",
      "cover": "covers/minesweeper.jpg",
      "color": "#2b3a4c"
    },
    {
      "id": "hakoiri",
      "titleParts": ["はこむす"],
      "title": "はこむす",
      "description": "大きな「娘」を、せまい箱から出口へ逃がせ。駒をすべらせるだけなのに、なかなか出られない昔ながらの難問パズル。何手で解けるか、自己ベストに挑もう。",
      "url": "games/hakoiri/",
      "category": "パズル",
      "emoji": "🏯",
      "cover": "covers/hakoiri.jpg",
      "color": "#7b5134"
    },
    {
      "id": "hit-and-blow",
      "titleParts": ["Hit＆Blow", "＆Skills"],
      "title": "Hit＆Blow＆Skills",
      "description": "4桁の暗号を、CPUより先に解き明かせ。ヒットとブローだけを頼りに推理する頭脳戦。位置を入れ替える、数字を変える、桁を固定する。3枚のスキルカードで相手の推理を崩せ。",
      "url": "games/hit-and-blow/",
      "category": "推理",
      "emoji": "🔢",
      "cover": "covers/hit-and-blow.jpg",
      "color": "#0b1030"
    },
    {
      "id": "lumina-jewels",
      "titleParts": [
        "Lumina ",
        "Jewels"
      ],
      "title": "Lumina Jewels",
      "description": "宝石をそっと移して、色をそろえるだけ。星空の音楽と光につつまれる、癒やしのカラーソートパズル。疲れた夜に、ひと瓶ずつ。",
      "url": "games/lumina-jewels/",
      "category": "パズル",
      "emoji": "💎",
      "cover": "covers/lumina-jewels.jpg",
      "color": "#0c1226"
    }
  ]
};
