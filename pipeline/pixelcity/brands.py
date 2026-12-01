"""The chain brands the map knows: 麦当劳, 星巴克 and their kind, as OpenStreetMap gives them to us.

Which brands count is said here, in one table for every city: the display name, how the map may call it
(the map writes 麦当劳, McDonald's, 麦当劳(南京西路店) and, once in a while, only the branch's own name), what
the shop is (the label the search shows), and how its signboard is painted — a board colour, an accent
colour and the brand's own number (the bake writes all three into the tile's BRND section; the page
paints the brand's pixel logo, from its atlas, over the board with them).

OpenStreetMap's China coverage of these is real but partial — about a third to a half of the shops there
are (counted on the Zhejiang extract, 2026-11): enough to show where a brand is, not enough to find every
one. The licence-clean way to more of them is to add them to the map, not to take them from a commercial
POI service.

A match is by substring on the brand or the name tag (品牌:wikidata is welcome but the map rarely has it),
so the table's aliases must not be strings that appear in other names: "星巴克" rather than "Star", and
nothing that is a plain word of the language.
"""
import re

# id: (display, aliases, category, colour, accent, mark). The category is the search's label (what names.py
# shows); colour and accent are palette names (the board and the mark on it); mark is the brand's number.
TABLE = {
    "mcd":        ("麦当劳", ("麦当劳", "McDonald's", "麦咖啡", "McCafé", "マクドナルド", "マックハウス"), "快餐店", "brand_red", "brand_gold", "arches"),
    "kfc":        ("肯德基", ("肯德基", "KFC", "K Pro", "柏赛奥", "ケンタッキーフライドチキン", "ケンタッキー"), "快餐店", "brand_red", "panel_white", "diag"),
    "pizza_hut":  ("必胜客", ("必胜客", "Pizza Hut", "ピザハット"), "快餐店", "brand_red", "panel_white", "disc"),
    "burger_king": ("汉堡王", ("汉堡王", "Burger King", "バーガーキング"), "快餐店", "brand_orange", "brand_red", "band"),
    "tastien":    ("塔斯汀", ("塔斯汀", "塔斯汀中国汉堡"), "快餐店", "brand_gold", "brand_red", "band"),
    "starbucks":  ("星巴克", ("星巴克", "Starbucks", "星巴克甄选", "スターバックスコーヒー", "スターバックス", "スタバ"), "咖啡馆", "brand_green", "panel_white", "disc"),
    "luckin":     ("瑞幸咖啡", ("瑞幸", "瑞幸咖啡", "Luckin", "luckin"), "咖啡馆", "brand_navy", "panel_white", "disc"),
    "cotti":      ("库迪咖啡", ("库迪", "库迪咖啡", "COTTI", "Cotti"), "咖啡馆", "brand_red", "panel_white", "disc"),
    "heytea":     ("喜茶", ("喜茶", "喜茶·茶坊", "HEYTEA"), "茶饮店", "panel_white", "window_dark", "disc"),
    "nayuki":     ("奈雪的茶", ("奈雪", "奈雪的茶", "NAIXUE"), "茶饮店", "panel_white", "brand_red", "disc"),
    "mixue":      ("蜜雪冰城", ("蜜雪冰城", "蜜雪", "MIXUE"), "茶饮店", "brand_red", "panel_white", "ring"),
    "chabaidao":  ("茶百道", ("茶百道", "ChaPanda", "ChaBaiDao"), "茶饮店", "brand_orange", "panel_white", "band"),
    "chagee":     ("霸王茶姬", ("霸王茶姬", "CHAGEE"), "茶饮店", "glass_teal", "panel_white", "disc"),
    "haidilao":   ("海底捞", ("海底捞", "Hi 捞", "Haidilao"), "餐馆", "brand_red", "brand_gold", "band"),
    "familymart": ("全家", ("全家", "FamilyMart", "全家便利", "FamiMart", "ファミリーマート", "ファミマ"), "便利店", "brand_blue", "panel_white", "band"),
    "seven_eleven": ("7-11", ("7-11", "711", "7-Eleven", "柒拾壹", "七一一", "セブン-イレブン", "セブン‐イレブン", "セブン－イレブン", "セブンイレブン"), "便利店", "brand_orange", "brand_green", "stripes"),
    "lawson":     ("罗森", ("罗森", "Lawson", "LAWSON", "ローソン", "ローソンストア100", "ナチュラルローソン"), "便利店", "brand_blue", "panel_white", "ring"),
    "hema":       ("盒马", ("盒马", "盒马鲜生", "盒马邻里", "Freshippo"), "超市", "brand_blue", "panel_white", "disc"),
    "sam":        ("山姆会员店", ("山姆", "山姆会员店", "Sam's Club", "沃尔玛山姆"), "超市", "glass_teal", "panel_white", "band"),
    "walmart":    ("沃尔玛", ("沃尔玛", "Walmart", "WAL-MART"), "超市", "brand_blue", "brand_gold", "disc"),
    "rtmart":     ("大润发", ("大润发", "RT-MART", "rt-mart"), "超市", "brand_orange", "panel_white", "band"),
    "uniqlo":     ("优衣库", ("优衣库", "UNIQLO", "优衣库(UNIQLO)", "ユニクロ"), "服装店", "brand_red", "panel_white", "band"),
    "miniso":     ("名创优品", ("名创优品", "MINISO"), "杂货店", "brand_red", "panel_white", "disc"),
    # 快餐与地方连锁
    "wallace":    ("华莱士", ("华莱士", "Wallace"), "快餐店", "brand_red", "brand_gold", "band"),
    "dicos":      ("德克士", ("德克士", "Dicos", "DICOS"), "快餐店", "brand_orange", "brand_red", "band"),
    "laoxiangji": ("老乡鸡", ("老乡鸡", "Laoxiangji"), "快餐店", "brand_gold", "brand_red", "band"),
    "cunji":      ("乡村基", ("乡村基", "Cunji"), "快餐店", "brand_red", "panel_white", "band"),
    "xibei":      ("西贝莜面村", ("西贝莜面村", "西贝", "XIBEI"), "餐馆", "brand_red", "panel_white", "band"),
    "taier":      ("太二酸菜鱼", ("太二酸菜鱼", "太二"), "餐馆", "tile_dark", "brand_gold", "band"),
    "greentea":   ("绿茶餐厅", ("绿茶餐厅", "Green Tea Restaurant"), "餐馆", "brand_green", "panel_white", "disc"),
    "waipojia":   ("外婆家", ("外婆家", "外婆人家"), "餐馆", "brand_orange", "panel_white", "disc"),
    "xinbailu":   ("新白鹿", ("新白鹿", "新白鹿餐厅"), "餐馆", "brand_red", "panel_white", "disc"),
    "zhiweiguan": ("知味观", ("知味观", "知味观·味庄"), "餐馆", "brand_red", "brand_gold", "band"),
    "louwailou":  ("楼外楼", ("楼外楼",), "餐馆", "brand_navy", "brand_gold", "band"),
    "xiaoyang":   ("小杨生煎", ("小杨生煎",), "餐馆", "brand_red", "panel_white", "disc"),
    "shendacheng": ("沈大成", ("沈大成",), "餐馆", "brand_red", "brand_gold", "band"),
    "gongdelin":  ("功德林", ("功德林",), "餐馆", "brand_green", "panel_white", "band"),
    # 茶饮与咖啡
    "guming":     ("古茗", ("古茗", "GOODME", "Guming"), "茶饮店", "brand_red", "panel_white", "disc"),
    "auntea":     ("沪上阿姨", ("沪上阿姨", "沪上", "Auntea Jenny"), "茶饮店", "brand_navy", "brand_red", "disc"),
    "shuyi":      ("书亦烧仙草", ("书亦", "SHUYI", "书亦烧仙草"), "茶饮店", "brand_red", "brand_gold", "band"),
    "yihetang":   ("益禾堂", ("益禾堂", "YIHETANG"), "茶饮店", "brand_green", "panel_white", "disc"),
    "manner":     ("Manner", ("Manner", "MANNER COFFEE"), "咖啡馆", "brand_blue", "panel_white", "band"),
    # 便利与商超
    "bianlifeng": ("便利蜂", ("便利蜂", "便利蜂便利店"), "便利店", "brand_red", "brand_gold", "band"),
    "yonghui":    ("永辉超市", ("永辉", "Yonghui", "永辉超市"), "超市", "brand_green", "brand_red", "band"),
    "vanguard":   ("华润万家", ("华润万家", "万家MART", "CR Vanguard"), "超市", "brand_red", "panel_white", "band"),
    "lianhua":    ("联华", ("联华", "联华超市", "Lianhua"), "超市", "brand_blue", "brand_red", "band"),
    "wumart":     ("物美", ("物美", "Wumart"), "超市", "brand_green", "brand_red", "band"),
    # 药房
    "laobaixing": ("老百姓大药房", ("老百姓大药房", "老百姓", "LBX Pharmacy"), "药店", "brand_green", "panel_white", "cross"),
    "daxinlin":   ("大参林", ("大参林", "Daxinlin"), "药店", "brand_blue", "panel_white", "cross"),
    "yifeng":     ("益丰药房", ("益丰药房", "益丰"), "药店", "brand_blue", "brand_green", "cross"),
    # 银行
    "icbc":       ("工商银行", ("工商银行", "中国工商银行", "ICBC"), "银行", "brand_red", "brand_gold", "band"),
    "ccb":        ("建设银行", ("建设银行", "中国建设银行", "CCB"), "银行", "brand_blue", "panel_white", "band"),
    "abc":        ("农业银行", ("农业银行", "中国农业银行"), "银行", "brand_green", "brand_gold", "band"),
    "boc":        ("中国银行", ("中国银行", "Bank of China", "BOC"), "银行", "brand_red", "panel_white", "band"),
    "bocom":      ("交通银行", ("交通银行", "Bank of Communications"), "银行", "brand_navy", "panel_white", "band"),
    "psbc":       ("邮储银行", ("邮储银行", "邮政储蓄", "Postal Savings Bank"), "银行", "brand_green", "panel_white", "band"),
    "cmb":        ("招商银行", ("招商银行", "China Merchants Bank"), "银行", "brand_red", "panel_white", "band"),
    # 酒店
    "hanting":    ("汉庭", ("汉庭", "Hanting", "汉庭酒店"), "酒店", "brand_gold", "tile_dark", "band"),
    "quanji":     ("全季", ("全季", "JI Hotel", "全季酒店"), "酒店", "tile_brown", "panel_white", "band"),
    "homeinn":    ("如家", ("如家", "Home Inn", "如家酒店"), "酒店", "brand_orange", "panel_white", "band"),
    "atour":      ("亚朵", ("亚朵", "Atour", "亚朵酒店"), "酒店", "brick_red", "panel_white", "band"),
    "jinjiang":   ("锦江之星", ("锦江之星", "Jinjiang Inn", "锦江都城"), "酒店", "brand_blue", "brand_gold", "band"),
    # 通信营业厅
    "chinamobile": ("中国移动", ("中国移动", "China Mobile"), "通信营业厅", "brand_blue", "panel_white", "disc"),
    "chinaunicom": ("中国联通", ("中国联通", "China Unicom", "联通"), "通信营业厅", "brand_red", "panel_white", "disc"),
    "chinatelecom": ("中国电信", ("中国电信", "China Telecom", "电信"), "通信营业厅", "brand_blue", "brand_red", "disc"),
    # 影院书店
    "wandafilm":  ("万达影城", ("万达影城", "万达电影", "Wanda Cinema"), "影院", "brand_red", "brand_gold", "band"),
    "cgv":        ("CGV影城", ("CGV",), "影院", "brand_red", "panel_white", "disc"),
    "xinhua":     ("新华书店", ("新华书店", "新华文轩", "Xinhua Bookstore"), "书店", "brand_red", "panel_white", "band"),
    "sisyphe":    ("西西弗书店", ("西西弗", "Sisyphe"), "书店", "brick_red", "brand_gold", "band"),
    # 数码与快递
    "huawei":     ("华为", ("华为", "HUAWEI", "Huawei"), "数码", "brand_red", "panel_white", "band"),
    "xiaomi":     ("小米", ("小米", "Xiaomi", "小米之家"), "数码", "brand_orange", "panel_white", "disc"),
    "apple":      ("Apple", ("Apple Store", "苹果授权专营", "苹果官方"), "数码", "panel_white", "tile_dark", "disc"),
    "honor":      ("荣耀", ("荣耀", "HONOR"), "数码", "brand_navy", "panel_white", "disc"),
    "oppo":       ("OPPO", ("OPPO", "oppo"), "数码", "brand_green", "panel_white", "disc"),
    "vivo":       ("vivo", ("vivo", "VIVO"), "数码", "brand_blue", "panel_white", "disc"),
    "sf":         ("顺丰", ("顺丰", "SF Express", "顺丰速运"), "快递", "tile_dark", "brand_red", "band"),
    "cainiao":    ("菜鸟", ("菜鸟", "Cainiao", "菜鸟驿站"), "快递", "brand_blue", "panel_white", "disc"),
    "jd":         ("京东", ("京东", "JD", "京东便利店"), "快递", "brand_red", "panel_white", "band"),
    # 汽车与运动
    "tesla":      ("特斯拉", ("特斯拉", "Tesla"), "汽车门店", "brand_red", "panel_white", "disc"),
    "nio":        ("蔚来", ("蔚来", "NIO House", "NIO Space"), "汽车门店", "brand_navy", "brand_gold", "disc"),
    "xpeng":      ("小鹏", ("小鹏", "XPeng", "Xpeng"), "汽车门店", "brand_green", "panel_white", "disc"),
    "liauto":     ("理想汽车", ("理想汽车", "Li Auto"), "汽车门店", "brand_gold", "panel_white", "disc"),
    "byd":        ("比亚迪", ("比亚迪", "BYD"), "汽车门店", "brand_red", "panel_white", "band"),
    "lining":     ("李宁", ("李宁", "LI-NING", "LI NING"), "运动服饰", "brand_red", "panel_white", "band"),
    "anta":       ("安踏", ("安踏", "ANTA"), "运动服饰", "brand_red", "panel_white", "band"),
    "bosideng":   ("波司登", ("波司登", "Bosideng"), "服装店", "brand_navy", "panel_white", "band"),
    # 熟食与烘焙
    "zhouheiya":  ("周黑鸭", ("周黑鸭", "ZhouHeiYa"), "熟食店", "brand_orange", "tile_dark", "band"),
    "juewei":     ("绝味", ("绝味", "JUEWEI", "绝味鸭脖"), "熟食店", "brand_red", "brand_gold", "band"),
    "babi":       ("巴比馒头", ("巴比", "巴比馒头", "BABI"), "快餐店", "brand_gold", "brand_red", "band"),
    "holiland":   ("好利来", ("好利来", "Holiland"), "烘焙店", "brand_red", "panel_white", "band"),
    "luxihe":     ("泸溪河", ("泸溪河", "泸溪河桃酥"), "烘焙店", "brand_navy", "brand_gold", "band"),
    "baosifu":    ("鲍师傅", ("鲍师傅",), "烘焙店", "brand_blue", "brand_gold", "band"),
    "parisbaguette": ("巴黎贝甜", ("巴黎贝甜", "Paris Baguette"), "烘焙店", "brand_blue", "brand_green", "band"),
    # 不是连锁，是汀岸芷兰轩 11# 楼顶那块大牌（scene.bake 往 osm.brands 里注入一个点）：借同一套招牌机制
    # 画。它下面的都是 2026-12 给东京、纽约加的：新品牌只能往后追加（tile 里的序号是表的下标，往前插
    # 会把老城的牌子挂错），ultraman 之前的序号因此不能再动。
    "ultraman":   ("奥特曼", ("奥特曼", "Ultraman"), "景点", "window_dark", "metal_pale", "figure"),
    # 东京：便利店与牛饭（OSM 的名字是日文，别名列在 alias 里；display 用中文，搜索用它找）
    "doutor":     ("罗多伦咖啡", ("ドトールコーヒーショップ", "ドトールコーヒー", "ドトール"), "咖啡馆", "brand_blue", "panel_white", "band"),
    "tullys":     ("塔利咖啡", ("タリーズコーヒー", "タリーズ"), "咖啡馆", "brand_red", "panel_white", "band"),
    "komeda":     ("客美多咖啡", ("コメダ珈琲店", "コメダ珈琲", "コメダ"), "咖啡馆", "brand_navy", "panel_white", "band"),
    "blue_bottle": ("蓝瓶咖啡", ("Blue Bottle Coffee", "ブルーボトルコーヒー", "ブルーボトル"), "咖啡馆", "panel_white", "brand_navy", "band"),
    "yoshinoya":  ("吉野家", ("吉野家", "よしのや"), "快餐店", "brand_orange", "panel_white", "band"),
    "sukiya":     ("食其家", ("すき家", "すきや"), "快餐店", "brand_gold", "brand_red", "band"),
    "matsuya":    ("松屋", ("松屋", "松屋フーズ"), "快餐店", "brand_blue", "brand_gold", "band"),
    "marugame":   ("丸龟制面", ("丸亀製麺", "丸亀製麺"), "快餐店", "brand_orange", "tile_dark", "band"),
    "saizeriya":  ("萨莉亚", ("サイゼリヤ", "さいぜりや"), "餐馆", "brand_red", "panel_white", "band"),
    "gusto":      ("云雀餐厅", ("ガスト", "すかいらーく", "夢庵"), "餐馆", "brand_green", "panel_white", "band"),
    "gyukaku":    ("牛角", ("牛角", "焼肉"), "餐馆", "tile_dark", "brand_red", "band"),
    "tenya":      ("天丼てんや", ("天丼てんや", "てんや"), "快餐店", "brand_orange", "panel_white", "band"),
    "nakau":      ("奈可屋", ("なか卯",), "快餐店", "brand_orange", "brand_red", "band"),
    "ministop":   ("迷你岛", ("ミニストップ",), "便利店", "brand_orange", "panel_white", "band"),
    "mybasket":   ("永旺我的篮", ("まいばすけっと",), "便利店", "brand_orange", "panel_white", "band"),
    "aeon":       ("永旺", ("イオン", "AEON", "マックスバリュ", "MaxValu", "ザ・ビッグ"), "超市", "brand_red", "panel_white", "band"),
    "life":       ("Life超市", ("ライフ",), "超市", "brand_red", "brand_gold", "band"),
    "donki":      ("唐吉诃德", ("ドン・キホーテ", "MEGAドン・キホーテ", "ドンキ"), "杂货店", "brand_gold", "brand_red", "band"),
    "muji":       ("无印良品", ("無印良品", "MUJI", "MUJI無印良品"), "杂货店", "tile_brown", "panel_white", "band"),
    "gu":         ("极优", ("GU",), "服装店", "brand_orange", "tile_dark", "band"),
    "nitori":     ("宜得利", ("ニトリ", "NITORI"), "杂货店", "brand_blue", "panel_white", "band"),
    "yodobashi":  ("友都八喜", ("ヨドバシカメラ",), "数码", "brand_gold", "tile_dark", "band"),
    "biccamera":  ("必客家美乐", ("ビックカメラ",), "数码", "brand_gold", "panel_white", "band"),
    "bookoff":    ("BOOKOFF", ("ブックオフ", "BOOKOFF"), "书店", "brand_green", "panel_white", "band"),
    "matsukiyo":  ("松本清", ("マツモトキヨシ", "松本清", "マツキヨ"), "药店", "brand_gold", "panel_white", "band"),
    "tsuruha":    ("鹤羽药妆", ("ツルハ",), "药店", "brand_blue", "panel_white", "band"),
    "welcia":     ("维尔西亚", ("ウエルシア",), "药店", "brand_green", "panel_white", "band"),
    "mufg":       ("三菱UFJ银行", ("三菱UFJ銀行", "MUFG", "三菱ＵＦＪ銀行"), "银行", "brand_red", "panel_white", "band"),
    "smbc":       ("三井住友银行", ("三井住友銀行", "SMBC"), "银行", "brand_green", "panel_white", "band"),
    "mizuho":     ("瑞穗银行", ("みずほ銀行", "みずほ", "MIZUHO"), "银行", "brand_blue", "panel_white", "band"),
    "yucho":      ("日本邮储", ("ゆうちょ銀行",), "银行", "brand_gold", "brand_red", "band"),
    "toyoko":     ("东横INN", ("東横イン",), "酒店", "brand_green", "panel_white", "band"),
    "apa":        ("APA酒店", ("APAホテル", "アパホテル"), "酒店", "tile_dark", "panel_white", "band"),
    # 纽约：药房、银行与快餐（名字是英文；Dunkin 的撇号两种写法都在）
    "dunkin":     ("唐恩都乐", ("Dunkin'", "Dunkin Donuts", "Dunkin’"), "快餐店", "brand_orange", "panel_white", "band"),
    "subway":     ("赛百味", ("Subway", "SUBWAY"), "快餐店", "brand_green", "panel_white", "band"),
    "chickfila":  ("福乐鸡", ("Chick-fil-A", "Chick-fil‑A"), "快餐店", "brand_red", "panel_white", "band"),
    "wendys":     ("温迪汉堡", ("Wendy's", "Wendy’s"), "快餐店", "brand_red", "panel_white", "band"),
    "popeyes":    ("博派斯", ("Popeyes",), "快餐店", "brand_orange", "brand_red", "band"),
    "shake_shack": ("Shake Shack", ("Shake Shack",), "快餐店", "glass_teal", "panel_white", "band"),
    "chipotle":   ("奇波雷", ("Chipotle",), "餐馆", "tile_brown", "panel_white", "band"),
    "sweetgreen": ("甜绿沙拉", ("sweetgreen",), "餐馆", "brand_green", "panel_white", "band"),
    "pret":       ("Pret", ("Pret A Manger", "Pret"), "咖啡馆", "brand_red", "panel_white", "band"),
    "tim_hortons": ("提姆霍顿", ("Tim Hortons",), "咖啡馆", "brand_red", "brand_gold", "band"),
    "cvs":        ("CVS药店", ("CVS", "CVS Pharmacy"), "药店", "brand_red", "panel_white", "band"),
    "walgreens":  ("沃尔格林", ("Walgreens", "Walgreen"), "药店", "brand_blue", "panel_white", "band"),
    "duane_reade": ("杜安里德", ("Duane Reade",), "药店", "brand_navy", "panel_white", "band"),
    "chase":      ("大通银行", ("Chase", "JPMorgan Chase"), "银行", "brand_navy", "panel_white", "band"),
    "bank_of_america": ("美国银行", ("Bank of America", "BofA"), "银行", "brand_red", "panel_white", "band"),
    "citibank":   ("花旗银行", ("Citibank", "CITIBANK", "Citi"), "银行", "brand_blue", "panel_white", "band"),
    "td_bank":    ("道明银行", ("TD Bank",), "银行", "brand_green", "panel_white", "band"),
    "whole_foods": ("全食超市", ("Whole Foods Market", "Whole Foods"), "超市", "brand_green", "panel_white", "band"),
    "trader_joes": ("Trader Joe's", ("Trader Joe's", "Trader Joe’s"), "超市", "brand_red", "panel_white", "band"),
    "target":     ("塔吉特", ("Target",), "超市", "brand_red", "panel_white", "band"),
    "keyfood":    ("Key Food", ("Key Food",), "超市", "brand_red", "brand_gold", "band"),
    "best_buy":   ("百思买", ("Best Buy",), "数码", "brand_gold", "panel_white", "band"),
    "t_mobile":   ("T-Mobile", ("T-Mobile", "T‑Mobile"), "通信营业厅", "brand_red", "panel_white", "band"),
    "verizon":    ("威瑞森", ("Verizon",), "通信营业厅", "brand_red", "tile_dark", "band"),
    "att":        ("AT&T", ("AT&T", "AT&T Store"), "通信营业厅", "brand_blue", "panel_white", "band"),
    "usps":       ("美国邮政", ("USPS", "United States Postal Service"), "快递", "brand_blue", "panel_white", "band"),
    "ups":        ("联合包裹", ("UPS", "UPS Store"), "快递", "tile_brown", "brand_gold", "band"),
    "fedex":      ("联邦快递", ("FedEx", "FedEx Office"), "快递", "brand_navy", "brand_orange", "band"),
    "h_and_m":    ("H&M", ("H&M",), "服装店", "brand_red", "panel_white", "band"),
    "zara":       ("ZARA", ("ZARA", "Zara"), "服装店", "tile_dark", "panel_white", "band"),
    "macys":      ("梅西百货", ("Macy's", "Macy’s"), "服装店", "brand_red", "panel_white", "band"),
    "sephora":    ("丝芙兰", ("Sephora",), "杂货店", "tile_dark", "panel_white", "band"),
}

def mark(brand_id):
    """The brand's own number, its place in the table's order: what the tile's BRND section stores, and
    what the page's atlas of pictures (app/src/landmarks/brandmarks.js, same order) is laid out by."""
    return list(TABLE).index(brand_id)

# the shop tags a brand may be written on: a brand named on another tag (a school canteen's operator) is
# not a shop of ours
SHOP_KEYS = ("shop", "amenity", "tourism")
SHOP_VALUES = {"fast_food", "restaurant", "cafe", "ice_cream", "coffee", "tea", "bakery", "convenience",
               "bank", "atm", "pharmacy", "hotel", "motel", "guest_house", "hostel",
               "supermarket", "department_store", "clothes", "shoes", "variety_store", "wholesale",
               "mobile_phone", "electronics", "furniture", "mall", "deli", "bread", "pastry", "chocolate"}

# a store name that says nothing by itself: a bare number or code, or a part's label ("A座", "3层")
JUNK_NAME = re.compile(r"^[\dA-Za-z#\-–—]+$|^[一二三四五六七八九十零百\d]+(号|号楼|幢|栋|座|层|期|区)$")


def meaningful(name):
    """Whether a store's own name is worth keeping instead of the brand's: not a bare number or a part's label."""
    return bool(name) and not JUNK_NAME.match(name)


def display(brand_id):
    return TABLE[brand_id][0]


def category(brand_id):
    return TABLE[brand_id][2]


def colour(brand_id):
    return TABLE[brand_id][3]


def accent(brand_id):
    return TABLE[brand_id][4]



def of(tags):
    """-> (id, matched name) when the tags name a shop of one of the table's brands."""
    if not any(tags.get(key) in SHOP_VALUES for key in SHOP_KEYS):
        return None
    for what in (tags.get("brand"), tags.get("name")):
        if not what:
            continue
        for brand_id in TABLE:
            for alias in TABLE[brand_id][1]:
                if alias in what:
                    return brand_id, what
    return None
