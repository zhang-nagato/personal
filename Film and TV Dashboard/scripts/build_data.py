#!/usr/bin/env python3
"""
Convert user's local Douban CSV (flim_tv_database/film_archive.csv) and
Japanese Director Lineage Excel (flim_tv_database/日本导演谱系完整梳理.xlsx)
into clean JSON data files + classic JS preload bundle for zero-backend & file:// usage.
"""

import csv
import json
import os
import re
import zipfile
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CSV_PATH = os.path.join(ROOT, "flim_tv_database", "film_archive.csv")
XLSX_PATH = os.path.join(ROOT, "flim_tv_database", "日本导演谱系完整梳理.xlsx")
DATA_DIR = os.path.join(ROOT, "data")

COUNTRY_TO_ISO = {
    "中国大陆": "CN", "中国": "CN", "中国香港": "HK", "香港": "HK",
    "中国台湾": "TW", "台湾": "TW", "中国澳门": "MO", "澳门": "MO",
    "日本": "JP", "韩国": "KR", "朝鲜": "KP", "美国": "US", "英国": "GB",
    "法国": "FR", "德国": "DE", "西德": "DE", "东德": "DE",
    "意大利": "IT", "西班牙": "ES", "苏联": "RU", "俄罗斯": "RU",
    "加拿大": "CA", "澳大利亚": "AU", "新西兰": "NZ",
    "瑞典": "SE", "丹麦": "DK", "挪威": "NO", "芬兰": "FI", "冰岛": "IS",
    "瑞士": "CH", "奥地利": "AT", "比利时": "BE", "荷兰": "NL", "卢森堡": "LU",
    "爱尔兰": "IE", "葡萄牙": "PT", "希腊": "GR", "波兰": "PL",
    "捷克": "CZ", "捷克斯洛伐克": "CZ", "斯洛伐克": "SK", "匈牙利": "HU",
    "罗马尼亚": "RO", "保加利亚": "BG", "乌克兰": "UA", "白俄罗斯": "BY",
    "塞尔维亚": "RS", "克罗地亚": "HR", "波黑": "BA", "斯洛文尼亚": "SI",
    "南斯拉夫": "RS", "阿尔巴尼亚": "AL", "爱沙尼亚": "EE", "拉脱维亚": "LV",
    "立陶宛": "LT", "格鲁吉亚": "GE", "亚美尼亚": "AM", "阿塞拜疆": "AZ",
    "哈萨克斯坦": "KZ", "乌兹别克斯坦": "UZ", "吉尔吉斯斯坦": "KG",
    "伊朗": "IR", "伊拉克": "IQ", "土耳其": "TR", "以色列": "IL",
    "巴勒斯坦": "PS", "黎巴嫩": "LB", "叙利亚": "SY", "约旦": "JO",
    "沙特阿拉伯": "SA", "阿联酋": "AE", "卡塔尔": "QA", "埃及": "EG",
    "摩洛哥": "MA", "突尼斯": "TN", "阿尔及利亚": "DZ", "南非": "ZA",
    "尼日利亚": "NG", "肯尼亚": "KE", "埃塞俄比亚": "ET", "塞内加尔": "SN",
    "马里": "ML", "印度": "IN", "巴基斯坦": "PK", "孟加拉国": "BD",
    "斯里兰卡": "LK", "尼泊尔": "NP", "不丹": "BT", "泰国": "TH",
    "越南": "VN", "新加坡": "SG", "马来西亚": "MY", "印度尼西亚": "ID",
    "印尼": "ID", "菲律宾": "PH", "缅甸": "MM", "柬埔寨": "KH",
    "老挝": "LA", "蒙古": "MN", "墨西哥": "MX", "巴西": "BR",
    "阿根廷": "AR", "智利": "CL", "哥伦比亚": "CO", "秘鲁": "PE",
    "委内瑞拉": "VE", "乌拉圭": "UY", "古巴": "CU", "多米尼加": "DO",
    "巴拿马": "PA", "哥斯达黎加": "CR", "危地马拉": "GT", "厄瓜多尔": "EC",
    "玻利维亚": "BO", "巴拉圭": "PY", "牙买加": "JM", "海地": "HT",
    "波多黎各": "PR", "马耳他": "MT", "塞浦路斯": "CY", "列支敦士登": "LI",
    "摩纳哥": "MC", "安道尔": "AD", "北马其顿": "MK", "黑山": "ME",
    "科索沃": "XK", "摩尔多瓦": "MD", "阿富汗": "AF", "也门": "YE",
    "阿曼": "OM", "巴林": "BH", "科威特": "KW", "加纳": "GH",
    "喀麦隆": "CM", "刚果": "CG", "坦桑尼亚": "TZ", "乌干达": "UG",
    "津巴布韦": "ZW", "苏丹": "SD", "毛里塔尼亚": "MR", "布基纳法索": "BF",
    "科特迪瓦": "CI", "卢旺达": "RW", "纳米比亚": "NA", "马达加斯加": "MG",
    "英属维尔京群岛": "VG", "开曼群岛": "KY", "萨尔瓦多": "SV", "尼加拉瓜": "NI",
    "洪都拉斯": "HN", "特立尼达和多巴哥": "TT", "巴哈马": "BS"
}

GENRES = {
    "剧情", "喜剧", "动作", "爱情", "科幻", "动画", "悬疑", "惊悚", "恐怖",
    "犯罪", "同性", "音乐", "歌舞", "传记", "历史", "战争", "西部", "奇幻",
    "冒险", "灾难", "武侠", "古装", "运动", "戏曲", "情色", "纪录片", "短片",
    "儿童", "家庭", "脱口秀", "真人秀", "黑色电影", "荒诞", "鬼怪", "舞台艺术",
    "新闻", "成人", "实验"
}

STATUS_MAP = {
    "看过": "watched",
    "在看": "watching",
    "想看": "watchlist",
    "重刷": "rewatch"
}

# Verified canonical metadata enrichment (movement / cinematographer / imdb / tmdb)
# for iconic films that already appear in the user's real archive so charts have
# rich verified cinematographer & rating-comparison data immediately on first paint
# even before live TMDB hydration finishes.
CANONICAL_ENRICH = {
    "1292656": {"imdb_id": "tt0056801", "cinematographer": "Gianni Di Venanzo", "movement": "意大利现代主义", "tmdb_rating": 8.2}, # 八部半
    "1292287": {"imdb_id": "tt0079944", "cinematographer": "Alexander Knyazhinsky", "movement": "诗电影", "tmdb_rating": 8.2}, # 潜行者
    "1293764": {"imdb_id": "tt0060176", "cinematographer": "Carlo Di Palma", "movement": "意大利现代主义", "tmdb_rating": 7.4}, # 放大
    "1292328": {"imdb_id": "tt0053472", "cinematographer": "Raoul Coutard", "movement": "法国新浪潮", "tmdb_rating": 7.6}, # 精疲力尽
    "1292056": {"imdb_id": "tt0053198", "cinematographer": "Henri Decaë", "movement": "法国新浪潮", "tmdb_rating": 8.1}, # 四百击
    "1300966": {"imdb_id": "tt0062229", "cinematographer": "Henri Decaë", "movement": "法国黑色电影", "tmdb_rating": 7.9}, # 独行杀手
    "1293156": {"imdb_id": "tt0053976", "cinematographer": "Sven Nykvist", "movement": "北欧作者电影", "tmdb_rating": 7.9}, # 处女泉
    "1291999": {"imdb_id": "tt0109424", "cinematographer": "Christopher Doyle", "movement": "香港新浪潮", "tmdb_rating": 8.0}, # 重庆森林
    "1292214": {"imdb_id": "tt0114814", "cinematographer": "Newton Thomas Sigel", "movement": "新黑色电影", "tmdb_rating": 8.2}, # 非常嫌疑犯
    "10760030": {"imdb_id": "tt2358891", "cinematographer": "Luca Bigazzi", "movement": "当代欧洲作者电影", "tmdb_rating": 7.5}, # 绝美之城
    "1303465": {"imdb_id": "tt0111845", "cinematographer": "Hossein Jafarian", "movement": "伊朗新电影", "tmdb_rating": 7.5}, # 橄榄树下的情人
    "5995338": {"imdb_id": "tt1843287", "cinematographer": "Katsumi Yanagijima", "movement": "伊朗新电影", "tmdb_rating": 7.0}, # 如沐爱河
    "1306885": {"imdb_id": "tt0113725", "cinematographer": "Masao Nakabori", "movement": "当代日本作者电影", "tmdb_rating": 7.6}, # 幻之光
    "1302766": {"imdb_id": "tt0063198", "cinematographer": "Yasuhiro Yoshioka", "movement": "日本新浪潮", "tmdb_rating": 7.6}, # 绞死刑
    "1305444": {"imdb_id": "tt0363235", "cinematographer": "Takashi Sugimoto", "movement": "当代日本作者电影", "tmdb_rating": 6.8}, # 光明的未来
    "1297160": {"imdb_id": "tt0206097", "cinematographer": "Junichiro Hayashi", "movement": "当代日本作者电影", "tmdb_rating": 7.0}, # 生存执照
    "1306808": {"imdb_id": "tt0364385", "cinematographer": "Tokusho Kikumura", "movement": "J-Horror", "tmdb_rating": 6.7}, # 咒怨
    "1796995": {"imdb_id": "tt0809535", "cinematographer": "Katsumi Yanagijima", "movement": "松竹家庭调·当代", "tmdb_rating": 7.2}, # 摇摆
    "1547089": {"imdb_id": "tt0083091", "cinematographer": "Satoshi Itō", "movement": "实验·独立·朋克", "tmdb_rating": 6.8}, # 水手服与机关枪
    "1432699": {"imdb_id": "tt0468795", "cinematographer": "Ryuto Kondo", "movement": "当代日本独立电影", "tmdb_rating": 7.6}, # 琳达！琳达！琳达！
    "36490368": {"imdb_id": "tt28490044", "cinematographer": "Yoshio Kitagawa", "movement": "当代日本作者电影", "tmdb_rating": 7.0}, # 邪恶不存在
    "1293439": {"imdb_id": "tt0080798", "cinematographer": "Fred Schuler", "movement": "美国独立电影", "tmdb_rating": 7.1}, # 女煞葛洛莉
    "1292064": {"imdb_id": "tt0120382", "cinematographer": "Peter Biziou", "movement": "好莱坞作者电影", "tmdb_rating": 8.1}, # 楚门的世界
    "1292720": {"imdb_id": "tt0109830", "cinematographer": "Don Burgess", "movement": "好莱坞经典", "tmdb_rating": 8.5}, # 阿甘正传
    "1291546": {"imdb_id": "tt0106332", "cinematographer": "Gu Changwei", "movement": "中国第五代电影", "tmdb_rating": 8.1}, # 霸王别姬
    "1291552": {"imdb_id": "tt0167260", "cinematographer": "Andrew Lesnie", "movement": "史诗奇幻", "tmdb_rating": 8.5}, # 指环王3
    "1292224": {"imdb_id": "tt0073486", "cinematographer": "Haskell Wexler", "movement": "新好莱坞", "tmdb_rating": 8.4}, # 飞越疯人院
    "1291818": {"imdb_id": "tt0103659", "cinematographer": "Mark Lee Ping-Bin", "movement": "台湾新电影", "tmdb_rating": 8.0}, # 饮食男女
    "1292434": {"imdb_id": "tt0244316", "cinematographer": "Yang Wei-Han", "movement": "台湾新电影", "tmdb_rating": 8.0}, # 一一
    "1292208": {"imdb_id": "tt0071562", "cinematographer": "Gordon Willis", "movement": "新好莱坞", "tmdb_rating": 8.6}, # 教父2
    "1291841": {"imdb_id": "tt0068646", "cinematographer": "Gordon Willis", "movement": "新好莱坞", "tmdb_rating": 8.7}, # 教父
    "1292270": {"imdb_id": "tt0095765", "cinematographer": "Blasco Giurato", "movement": "意大利抒情现实主义", "tmdb_rating": 8.4}, # 天堂电影院
    "1291583": {"imdb_id": "tt0245429", "cinematographer": "Atsushi Okui", "movement": "日本动画一脉", "tmdb_rating": 8.5}, # 千与千寻
    "1302425": {"imdb_id": "tt0102926", "cinematographer": "Tak Fujimoto", "movement": "新黑色惊悚", "tmdb_rating": 8.3}, # 沉默的羔羊
    "1292220": {"imdb_id": "tt0112471", "cinematographer": "Lee Daniel", "movement": "美国独立电影", "tmdb_rating": 8.0}, # 爱在黎明破晓前
    "1291919": {"imdb_id": "tt0110912", "cinematographer": "Andrzej Sekula", "movement": "后现代独立电影", "tmdb_rating": 8.5}, # 低俗小说
    "1292063": {"imdb_id": "tt0118799", "cinematographer": "Tonino Delli Colli", "movement": "意大利悲喜剧", "tmdb_rating": 8.4}, # 美丽人生
    "1292722": {"imdb_id": "tt0120338", "cinematographer": "Russell Carpenter", "movement": "好莱坞史诗", "tmdb_rating": 7.9}, # 泰坦尼克号
    "1292213": {"imdb_id": "tt0112778", "cinematographer": "Christopher Doyle", "movement": "香港新浪潮", "tmdb_rating": 8.1}, # 大话西游
    "1291561": {"imdb_id": "tt0156887", "cinematographer": "Hisao Shirai", "movement": "日本动画一脉", "tmdb_rating": 8.3}, # 未麻的部屋
}

# Director -> Film Movement auto-inference for well-known auteurs
DIRECTOR_MOVEMENT_HINTS = {
    "让-吕克·戈达尔": "法国新浪潮", "弗朗索瓦·特吕弗": "法国新浪潮", "埃里克·侯麦": "法国新浪潮",
    "阿涅斯·瓦尔达": "法国左岸派", "阿伦·雷乃": "法国左岸派", "克劳德·夏布洛尔": "法国新浪潮",
    "雅克·里维特": "法国新浪潮", "路易·马勒": "法国新浪潮",
    "维托里奥·德西卡": "意大利新现实主义", "罗伯托·罗西里尼": "意大利新现实主义", "卢基诺·维斯康蒂": "意大利新现实主义",
    "费德里科·费里尼": "意大利现代主义", "米开朗基罗·安东尼奥尼": "意大利现代主义", "皮埃尔·保罗·帕索里尼": "意大利现代主义",
    "安德烈·塔可夫斯基": "诗电影", "谢尔盖·帕拉赞诺夫": "诗电影", "亚历山大·索科洛夫": "诗电影",
    "小津安二郎": "日本黄金时代·松竹家庭调", "成濑巳喜男": "日本黄金时代·松竹家庭调", "沟口健二": "日本黄金时代",
    "黑泽明": "日本黄金时代", "大岛渚": "日本新浪潮", "筱田正浩": "日本新浪潮", "吉田喜重": "日本新浪潮",
    "今村昌平": "日本新浪潮", "铃木清顺": "日本新浪潮", "敕使河原宏": "日本新浪潮", "增村保造": "日本新浪潮",
    "寺山修司": "实验·独立·朋克", "若松孝二": "实验·独立·朋克", "相米慎二": "实验·独立·朋克",
    "黑泽清": "当代日本作者电影", "是枝裕和": "当代日本作者电影", "滨口龙介": "当代日本作者电影",
    "青山真治": "当代日本作者电影", "冢本晋也": "赛博朋克·独立电影", "三宅唱": "当代日本作者电影",
    "西川美和": "当代日本作者电影", "山下敦弘": "当代日本独立电影", "北野武": "日本独立世代",
    "岩井俊二": "日本独立世代", "宫崎骏": "日本动画一脉", "高畑勋": "日本动画一脉",
    "今敏": "日本动画一脉", "押井守": "日本动画一脉", "庵野秀明": "日本动画一脉", "新海诚": "日本动画一脉",
    "王家卫": "香港新浪潮", "关锦鹏": "香港新浪潮", "许鞍华": "香港新浪潮", "杜琪峰": "香港黑色类型片",
    "杨德昌": "台湾新电影", "侯孝贤": "台湾新电影", "蔡明亮": "台湾新电影", "李安": "台湾新电影",
    "英格玛·伯格曼": "北欧作者电影", "卡尔·西奥多·德莱叶": "北欧作者电影", "拉斯·冯·提尔": "道格玛95",
    "阿巴斯·基亚罗斯塔米": "伊朗新电影", "阿斯哈·法哈蒂": "伊朗新电影", "贾法·帕纳西": "伊朗新电影",
    "让-皮埃尔·梅尔维尔": "法国黑色电影", "罗伯特·布列松": "法国现代主义",
    "大卫·林奇": "超现实作者电影", "斯坦利·库布里克": "现代主义作者电影",
    "阿尔弗雷德·希区柯克": "古典好莱坞悬疑", "比利·怀尔德": "古典好莱坞", "奥逊·威尔斯": "古典好莱坞",
    "约翰·卡萨韦蒂斯": "美国独立电影", "吉姆·贾木许": "美国独立电影", "保罗·托马斯·安德森": "美国当代作者电影",
    "马丁·斯科塞斯": "新好莱坞", "弗朗西斯·福特·科波拉": "新好莱坞", "罗伯特·奥特曼": "新好莱坞",
    "洪常秀": "韩国当代作者电影", "李沧东": "韩国新电影", "奉俊昊": "韩国新电影", "朴赞郁": "韩国新电影",
    "基耶斯洛夫斯基": "波兰道德焦虑电影", "克日什托夫·基耶斯洛夫斯基": "波兰道德焦虑电影",
    "佩德罗·阿莫多瓦": "西班牙后现代作者电影", "维姆·文德斯": "新德国电影", "赖纳·维尔纳·法斯宾德": "新德国电影",
    "沃纳·赫尔佐格": "新德国电影", "贝拉·塔尔": "慢电影", "阿彼察邦·韦拉斯哈古": "慢电影",
    "贾樟柯": "中国第六代电影", "毕赣": "中国当代作者电影"
}


def parse_douban_info(info, title_zh):
    parts = [p.strip() for p in info.split(" / ") if p.strip()]
    year = None
    countries = []
    country_indices = []
    runtime = None
    runtime_idx = -1
    genres = []

    for i, p in enumerate(parts):
        if year is None:
            m = re.match(r"^(\d{4})(?:-\d{2}(?:-\d{2})?)?(?:\(.*\))?$", p)
            if m:
                y = int(m.group(1))
                if 1888 <= y <= 2035:
                    year = y
        if p in COUNTRY_TO_ISO:
            iso = COUNTRY_TO_ISO[p]
            if iso not in countries:
                countries.append(iso)
            country_indices.append(i)
        if runtime is None:
            m = re.match(r"^(?:约)?(\d+)(?:-\d+)?\s*(?:分钟|分|min)(?:\(.*\))?$", p, re.I)
            if m:
                rt = int(m.group(1))
                if 1 <= rt <= 1200:
                    runtime = rt
                    runtime_idx = i
        if p in GENRES and p not in genres:
            genres.append(p)

    directors = []
    if country_indices:
        start = max(country_indices) + 1
        end = runtime_idx if runtime_idx > start else len(parts)
        for j in range(start, end):
            tok = parts[j]
            if re.search(r"\.(com|jp|net|org|co|uk|fr|de|it|cn|tw|hk|io|tv|film|movie|info|edu|gov|kr|be|ch|es|ru|ca|au)(/|$)", tok, re.I) or tok.startswith("http") or tok.startswith("www."):
                continue
            if re.match(r"^\d{4}(-\d{2})?(-\d{2})?(\(.*\))?$", tok):
                continue
            if re.match(r"^(?:约)?\d+(?:-\d+)?\s*(?:分钟|分|min)", tok, re.I):
                break
            if tok == title_zh or (len(title_zh) >= 2 and tok == title_zh.split(" ")[0]):
                break
            if tok in GENRES:
                break
            if tok.endswith("语") or tok in ("粤语", "汉语普通话", "国语", "无对白", "普通话"):
                break
            directors.append(tok)

    # Secondary fallback for year anywhere in info
    if year is None:
        m = re.search(r"\b(19\d{2}|20\d{2})\b", info)
        if m:
            year = int(m.group(1))

    return year, countries, ", ".join(directors[:3]), runtime, genres


def infer_movement(director_str, genres):
    if not director_str:
        return "黑色电影" if "黑色电影" in genres else ""
    for d in [x.strip() for x in director_str.split(",")]:
        if d in DIRECTOR_MOVEMENT_HINTS:
            return DIRECTOR_MOVEMENT_HINTS[d]
    if "黑色电影" in genres:
        return "黑色电影"
    return ""


def parse_csv_films():
    films = []
    with open(CSV_PATH, encoding="utf-8-sig") as f:
        for idx, row in enumerate(csv.DictReader(f)):
            douban_id = (row.get("豆瓣条目ID") or "").strip()
            title_zh = (row.get("片名") or "").strip()
            title_en = (row.get("原名/别名") or "").strip()
            douban_url = (row.get("豆瓣链接") or "").strip()
            cover = (row.get("封面链接") or "").strip()
            info = (row.get("影片信息") or "").strip()
            rating_raw = (row.get("我的评分(10分)") or "").strip()
            watch_date = (row.get("标记日期") or "").strip()
            tags_raw = (row.get("标签") or "").strip()
            review = (row.get("短评") or "").strip()
            status_raw = (row.get("状态") or "想看").strip()

            year, countries, director, runtime, genres = parse_douban_info(info, title_zh)
            status = STATUS_MAP.get(status_raw, "watchlist")
            my_rating = None
            if rating_raw:
                try:
                    my_rating = float(rating_raw)
                except ValueError:
                    my_rating = None

            tags = [t.strip() for t in re.split(r"[\s,，;；]+", tags_raw) if t.strip()]
            movement = infer_movement(director, genres)

            film = {
                "id": f"db_{douban_id}" if douban_id else f"film_{idx + 1}",
                "tmdb_id": None,
                "imdb_id": "",
                "douban_id": douban_id,
                "douban_url": douban_url or (f"https://movie.douban.com/subject/{douban_id}/" if douban_id else ""),
                "title_zh": title_zh,
                "title_en": title_en,
                "director": director,
                "cinematographer": "",
                "year": year,
                "runtime": runtime,
                "countries": countries,
                "genres": genres,
                "movement": movement,
                "tags": tags,
                "status": status,
                "watch_date": watch_date,
                "rewatch_count": 0,
                "my_rating": my_rating,
                "tmdb_rating": None,
                "poster_url": cover,
                "backdrop_url": "",
                "review": review,
                "location": "",
                "user_modified_fields": []
            }

            if douban_id in CANONICAL_ENRICH:
                enr = CANONICAL_ENRICH[douban_id]
                if "tmdb_id" in enr:
                    film["tmdb_id"] = enr["tmdb_id"]
                film["imdb_id"] = enr["imdb_id"]
                film["cinematographer"] = enr["cinematographer"]
                film["movement"] = enr["movement"]
                film["tmdb_rating"] = enr["tmdb_rating"]

            films.append(film)
    return films


def parse_rep_works(text):
    if not text:
        return []
    found = re.findall(r"《([^》]+)》", text)
    if found:
        return found
    return [t.strip() for t in re.split(r"[、,，/]", text) if t.strip()]


def parse_xlsx_lineage():
    ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    with zipfile.ZipFile(XLSX_PATH) as z:
        ss_root = ET.fromstring(z.read("xl/sharedStrings.xml"))
        strings = ["".join(si.itertext()) for si in ss_root.findall("m:si", ns)]

        def read_sheet(path):
            root = ET.fromstring(z.read(path))
            rows = []
            for row in root.findall(".//m:sheetData/m:row", ns):
                r_idx = int(row.attrib["r"])
                cells = {}
                for c in row.findall("m:c", ns):
                    col = re.match(r"[A-Z]+", c.attrib["r"]).group(0)
                    t = c.attrib.get("t")
                    v_el = c.find("m:v", ns)
                    val = ""
                    if v_el is not None and v_el.text is not None:
                        val = strings[int(v_el.text)] if t == "s" else v_el.text
                    elif t == "inlineStr":
                        val = "".join(c.itertext())
                    cells[col] = val.strip()
                rows.append((r_idx, cells))
            return rows

        s1 = read_sheet("xl/worksheets/sheet1.xml")
        s2 = read_sheet("xl/worksheets/sheet2.xml")

    eras = []
    threads = []
    in_threads = False
    for r_idx, cells in s1:
        if r_idx == 1:
            continue
        a = cells.get("A", "")
        b = cells.get("B", "")
        c = cells.get("C", "")
        if not a and not b and not c:
            continue
        if "三条核心传承主线" in a or "传承主线" in a:
            in_threads = True
            continue
        if in_threads:
            chain = [x.strip() for x in re.split(r"[→\->]+", b) if x.strip()]
            threads.append({
                "name": a,
                "chain_raw": b,
                "chain": chain,
                "theme": c
            })
        else:
            eras.append({
                "generation": a,
                "years": b,
                "representatives": [x.strip() for x in re.split(r"[、,，]", c) if x.strip()]
            })

    def col_to_num(col):
        n = 0
        for ch in col:
            n = n * 26 + (ord(ch) - ord("A") + 1)
        return n

    directors = []
    for r_idx, cells in s2[1:]:
        name = cells.get("A", "")
        if not name:
            continue
        filmography = []
        work_cols = sorted(
            [(col_to_num(k), v) for k, v in cells.items() if col_to_num(k) >= 8 and v],
            key=lambda x: x[0]
        )
        for _, raw_work in work_cols:
            m = re.match(r"^(.*?)\s*\((\d{4}\??)\)$", raw_work)
            if m:
                w_title = m.group(1).strip()
                w_year = m.group(2).replace("?", "")
            else:
                w_title = raw_work
                w_year = ""
            filmography.append({"title": w_title, "year": int(w_year) if w_year.isdigit() else None, "raw": raw_work})

        directors.append({
            "id": f"jp_dir_{r_idx - 1}",
            "name": name,
            "lifespan": cells.get("B", ""),
            "generation": cells.get("C", ""),
            "school": cells.get("D", ""),
            "lineage": cells.get("E", ""),
            "style": cells.get("F", ""),
            "masterpieces_raw": cells.get("G", ""),
            "masterpieces": parse_rep_works(cells.get("G", "")),
            "filmography": filmography
        })

    return {
        "source_file": "日本导演谱系完整梳理.xlsx",
        "eras": eras,
        "threads": threads,
        "directors": directors
    }


CLASSIC_SHOWCASE = [
    {
        "id": "classic_mirror",
        "tmdb_id": 1396,
        "imdb_id": "tt0072443",
        "douban_id": "1293768",
        "douban_url": "https://movie.douban.com/subject/1293768/",
        "title_zh": "镜子",
        "title_en": "Zerkalo / Mirror",
        "director": "安德烈·塔可夫斯基",
        "cinematographer": "Georgy Rerberg",
        "year": 1975,
        "runtime": 107,
        "countries": ["RU"],
        "genres": ["剧情", "传记"],
        "movement": "诗电影",
        "tags": ["时间雕刻", "意识流", "黑白与彩色"],
        "status": "watched",
        "watch_date": "2026-11-18",
        "rewatch_count": 2,
        "my_rating": 10,
        "tmdb_rating": 8.0,
        "poster_url": "",
        "backdrop_url": "",
        "review": "风吹过草地的瞬间，时间不再是线性的。塔可夫斯基将记忆、梦境、诗篇与历史新闻熔铸为纯粹的电影雕塑。",
        "location": "家庭投影 · 蓝光修复版",
        "user_modified_fields": ["my_rating", "review", "movement", "tags"]
    },
    {
        "id": "classic_8half",
        "tmdb_id": 422,
        "imdb_id": "tt0056801",
        "douban_id": "1292656",
        "douban_url": "https://movie.douban.com/subject/1292656/",
        "title_zh": "八部半",
        "title_en": "8½",
        "director": "费德里科·费里尼",
        "cinematographer": "Gianni Di Venanzo",
        "year": 1963,
        "runtime": 138,
        "countries": ["IT", "FR"],
        "genres": ["剧情", "奇幻"],
        "movement": "意大利现代主义",
        "tags": ["元电影", "梦境", "黑白摄影"],
        "status": "watched",
        "watch_date": "2026-10-08",
        "rewatch_count": 1,
        "my_rating": 9.5,
        "tmdb_rating": 8.2,
        "poster_url": "",
        "backdrop_url": "",
        "review": "关于创作焦虑最辉煌的狂欢节。尼诺·罗塔的配乐响起时，所有混乱的人生片段都在马戏团圆环中达成和解。",
        "location": "资料馆 35mm 放映",
        "user_modified_fields": ["my_rating", "review", "movement", "tags"]
    },
    {
        "id": "classic_itmfl",
        "tmdb_id": 843,
        "imdb_id": "tt0118694",
        "douban_id": "1291557",
        "douban_url": "https://movie.douban.com/subject/1291557/",
        "title_zh": "花样年华",
        "title_en": "In the Mood for Love",
        "director": "王家卫",
        "cinematographer": "Christopher Doyle, Mark Lee Ping-Bin",
        "year": 2000,
        "runtime": 98,
        "countries": ["HK", "FR"],
        "genres": ["剧情", "爱情"],
        "movement": "香港新浪潮",
        "tags": ["旗袍", "抽帧与慢镜", "克制"],
        "status": "watched",
        "watch_date": "2026-09-21",
        "rewatch_count": 3,
        "my_rating": 9.5,
        "tmdb_rating": 8.1,
        "poster_url": "",
        "backdrop_url": "",
        "review": "杜可风与李屏宾的镜头在潮湿窄巷和暖红烟雾间游走，所有未出口的情愫都留在吴哥窟的树洞里。",
        "location": "4K 修复重映",
        "user_modified_fields": ["my_rating", "review", "movement", "tags"]
    },
    {
        "id": "classic_bicycle",
        "tmdb_id": 5156,
        "imdb_id": "tt0040522",
        "douban_id": "1292444",
        "douban_url": "https://movie.douban.com/subject/1292444/",
        "title_zh": "偷自行车的人",
        "title_en": "Ladri di biciclette",
        "director": "维托里奥·德西卡",
        "cinematographer": "Carlo Montuori",
        "year": 1948,
        "runtime": 89,
        "countries": ["IT"],
        "genres": ["剧情"],
        "movement": "意大利新现实主义",
        "tags": ["战后罗马", "实景拍摄", "非职业演员"],
        "status": "watched",
        "watch_date": "2026-08-14",
        "rewatch_count": 0,
        "my_rating": 9.0,
        "tmdb_rating": 8.2,
        "poster_url": "",
        "backdrop_url": "",
        "review": "一把直指战后尊严脆弱性的解剖刀，结尾父子相牵融入人潮的背影令人久久不能平静。",
        "location": "家庭观影",
        "user_modified_fields": ["my_rating", "review", "movement", "tags"]
    },
    {
        "id": "classic_breathless",
        "tmdb_id": 269,
        "imdb_id": "tt0053472",
        "douban_id": "1292328",
        "douban_url": "https://movie.douban.com/subject/1292328/",
        "title_zh": "精疲力尽",
        "title_en": "À bout de souffle",
        "director": "让-吕克·戈达尔",
        "cinematographer": "Raoul Coutard",
        "year": 1960,
        "runtime": 90,
        "countries": ["FR"],
        "genres": ["剧情", "犯罪"],
        "movement": "法国新浪潮",
        "tags": ["跳切", "手持摄影", "巴黎街头"],
        "status": "watched",
        "watch_date": "2026-07-04",
        "rewatch_count": 1,
        "my_rating": 8.5,
        "tmdb_rating": 7.6,
        "poster_url": "",
        "backdrop_url": "",
        "review": "拉乌尔·库塔尔推着邮车拍出的香榭丽舍大街与桀骜不驯的跳切，彻底改写了现代电影语法。",
        "location": "家庭观影",
        "user_modified_fields": ["my_rating", "review", "movement", "tags"]
    },
    {
        "id": "classic_tokyo_story",
        "tmdb_id": 18148,
        "imdb_id": "tt0046438",
        "douban_id": "1291568",
        "douban_url": "https://movie.douban.com/subject/1291568/",
        "title_zh": "东京物语",
        "title_en": "Tokyo Story",
        "director": "小津安二郎",
        "cinematographer": "Yuharu Atsuta",
        "year": 1953,
        "runtime": 136,
        "countries": ["JP"],
        "genres": ["剧情", "家庭"],
        "movement": "日本黄金时代·松竹家庭调",
        "tags": ["低机位", "空镜", "日常神圣"],
        "status": "watched",
        "watch_date": "2026-06-19",
        "rewatch_count": 1,
        "my_rating": 9.5,
        "tmdb_rating": 8.2,
        "poster_url": "",
        "backdrop_url": "",
        "review": "厚田雄春的榻榻米低机位静止注视着家庭不可逆的离散，越克制，越令人心碎。",
        "location": "家庭观影",
        "user_modified_fields": ["my_rating", "review", "movement", "tags"]
    },
    {
        "id": "classic_persona",
        "tmdb_id": 797,
        "imdb_id": "tt0060827",
        "douban_id": "1293772",
        "douban_url": "https://movie.douban.com/subject/1293772/",
        "title_zh": "假面",
        "title_en": "Persona",
        "director": "英格玛·伯格曼",
        "cinematographer": "Sven Nykvist",
        "year": 1966,
        "runtime": 85,
        "countries": ["SE"],
        "genres": ["剧情", "悬疑"],
        "movement": "北欧作者电影",
        "tags": ["双生镜像", "胶片断裂", "心理室内剧"],
        "status": "watched",
        "watch_date": "2026-05-12",
        "rewatch_count": 0,
        "my_rating": 9.0,
        "tmdb_rating": 8.1,
        "poster_url": "",
        "backdrop_url": "",
        "review": "斯文·尼科维斯特用极简强光雕刻出两张逐渐融合的面孔，胶片燃烧那一刻仿佛直接穿透银幕。",
        "location": "家庭观影",
        "user_modified_fields": ["my_rating", "review", "movement", "tags"]
    },
    {
        "id": "classic_cure",
        "tmdb_id": 36095,
        "imdb_id": "tt0123948",
        "douban_id": "1306807",
        "douban_url": "https://movie.douban.com/subject/1306807/",
        "title_zh": "X圣治",
        "title_en": "Cure",
        "director": "黑泽清",
        "cinematographer": "Tokusho Kikumura",
        "year": 1997,
        "runtime": 111,
        "countries": ["JP"],
        "genres": ["犯罪", "恐怖", "悬疑"],
        "movement": "当代日本作者电影",
        "tags": ["催眠", "环境音", "冷峻惊悚"],
        "status": "watched",
        "watch_date": "2026-04-03",
        "rewatch_count": 1,
        "my_rating": 9.5,
        "tmdb_rating": 7.6,
        "poster_url": "",
        "backdrop_url": "",
        "review": "洗衣机轰鸣与打火机火苗之间，日常秩序被一点点抽空。黑泽清把最深的恐惧藏在最平淡的广角固定镜头里。",
        "location": "深夜独看",
        "user_modified_fields": ["my_rating", "review", "movement", "tags"]
    },
    {
        "id": "classic_close_up",
        "tmdb_id": 27098,
        "imdb_id": "tt0100234",
        "douban_id": "1301919",
        "douban_url": "https://movie.douban.com/subject/1301919/",
        "title_zh": "特写",
        "title_en": "Close-Up",
        "director": "阿巴斯·基亚罗斯塔米",
        "cinematographer": "Ali Reza Zarrindast",
        "year": 1990,
        "runtime": 98,
        "countries": ["IR"],
        "genres": ["剧情", "纪录片"],
        "movement": "伊朗新电影",
        "tags": ["虚实边界", "迷影", "伪纪录"],
        "status": "watchlist",
        "watch_date": "",
        "rewatch_count": 0,
        "my_rating": None,
        "tmdb_rating": 8.0,
        "poster_url": "",
        "backdrop_url": "",
        "review": "",
        "location": "",
        "user_modified_fields": ["movement", "tags"]
    },
    {
        "id": "classic_yi_yi",
        "tmdb_id": 25538,
        "imdb_id": "tt0244316",
        "douban_id": "1292434",
        "douban_url": "https://movie.douban.com/subject/1292434/",
        "title_zh": "一一",
        "title_en": "Yi Yi",
        "director": "杨德昌",
        "cinematographer": "Yang Wei-Han",
        "year": 2000,
        "runtime": 173,
        "countries": ["TW", "JP"],
        "genres": ["剧情", "家庭"],
        "movement": "台湾新电影",
        "tags": ["台北", "玻璃倒影", "人生三倍"],
        "status": "watched",
        "watch_date": "2026-02-19",
        "rewatch_count": 1,
        "my_rating": 9.5,
        "tmdb_rating": 8.0,
        "poster_url": "",
        "backdrop_url": "",
        "review": "洋洋只拍人的后脑勺，因为人们看不到自己背后的真相。电影发明以后，人类的生命至少延长了三倍。",
        "location": "家庭观影",
        "user_modified_fields": ["my_rating", "review", "movement", "tags"]
    },
    {
        "id": "classic_la_haine",
        "tmdb_id": 406,
        "imdb_id": "tt0113247",
        "douban_id": "1293770",
        "douban_url": "https://movie.douban.com/subject/1293770/",
        "title_zh": "怒火青春",
        "title_en": "La Haine",
        "director": "马修·卡索维茨",
        "cinematographer": "Pierre Aïm",
        "year": 1995,
        "runtime": 98,
        "countries": ["FR"],
        "genres": ["剧情", "犯罪"],
        "movement": "法国当代写实",
        "tags": ["黑白", "24小时", "巴黎郊区"],
        "status": "watchlist",
        "watch_date": "",
        "rewatch_count": 0,
        "my_rating": None,
        "tmdb_rating": 8.1,
        "poster_url": "",
        "backdrop_url": "",
        "review": "",
        "location": "",
        "user_modified_fields": ["movement", "tags"]
    },
    {
        "id": "classic_drive_my_car",
        "tmdb_id": 758866,
        "imdb_id": "tt14039582",
        "douban_id": "35235502",
        "douban_url": "https://movie.douban.com/subject/35235502/",
        "title_zh": "驾驶我的车",
        "title_en": "Drive My Car",
        "director": "滨口龙介",
        "cinematographer": "Hidetoshi Shinomiya",
        "year": 2021,
        "runtime": 179,
        "countries": ["JP"],
        "genres": ["剧情"],
        "movement": "当代日本作者电影",
        "tags": ["红色萨博", "契诃夫", "多语排练"],
        "status": "watched",
        "watch_date": "2026-01-15",
        "rewatch_count": 0,
        "my_rating": 7.5,
        "tmdb_rating": 7.5,
        "poster_url": "",
        "backdrop_url": "",
        "review": "克制的对话在广岛高架公路的夜色里缓慢发酵，四十分钟后才缓缓浮现的片头字幕极具仪式感。",
        "location": "家庭观影",
        "user_modified_fields": ["my_rating", "review", "movement", "tags"]
    }
]


def main():
    os.makedirs(DATA_DIR, exist_ok=True)
    films = parse_csv_films()
    lineage = parse_xlsx_lineage()

    films_path = os.path.join(DATA_DIR, "films.json")
    lineage_path = os.path.join(DATA_DIR, "japanese_lineage.json")
    bundle_path = os.path.join(DATA_DIR, "seed-bundle.js")

    with open(films_path, "w", encoding="utf-8") as f:
        json.dump(films, f, ensure_ascii=False, separators=(",", ":"))

    with open(lineage_path, "w", encoding="utf-8") as f:
        json.dump(lineage, f, ensure_ascii=False, separators=(",", ":"))

    # Write JS preload bundle for instant zero-CORS file:// & HTTP startup
    with open(bundle_path, "w", encoding="utf-8") as f:
        f.write("// Auto-generated from flim_tv_database/film_archive.csv & 日本导演谱系完整梳理.xlsx\n")
        f.write("window.__CINEVAULT_CLASSIC_SHOWCASE__ = ")
        json.dump(CLASSIC_SHOWCASE, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\nwindow.__CINEVAULT_USER_ARCHIVE__ = ")
        json.dump(films, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\nwindow.__CINEVAULT_JP_LINEAGE__ = ")
        json.dump(lineage, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")

    print(f"Generated {films_path}: {len(films)} films, {os.path.getsize(films_path):,} bytes")
    print(f"Generated {lineage_path}: {len(lineage['directors'])} directors, {os.path.getsize(lineage_path):,} bytes")
    print(f"Generated {bundle_path}: {os.path.getsize(bundle_path):,} bytes")

    watched = [x for x in films if x["status"] == "watched"]
    enriched = [x for x in films if x["tmdb_rating"] is not None]
    countries = set(c for x in watched for c in x["countries"])
    print(f"Watched: {len(watched)}, Watchlist: {sum(1 for x in films if x['status']=='watchlist')}, Countries covered (watched): {len(countries)}, Pre-enriched: {len(enriched)}")


if __name__ == "__main__":
    main()
