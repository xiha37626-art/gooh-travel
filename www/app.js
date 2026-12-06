/* 旅行行程规划 - 单页应用逻辑（纯前端，localStorage 持久化） */
'use strict';

var LS_KEY = 'gooh-travel-v1';
var CAT_ICON = { '景点': '🏞️', '美食': '🍜', '交通': '🚄', '住宿': '🏨', '其他': '📌', '门票': '🎫', '购物': '🛍️', '餐饮': '🍜' };
var PACK_GROUPS = ['证件', '衣物', '电子', '洗漱', '其他'];
var PACK_PRESET = {
  '证件': ['身份证/护照', '机票/车票', '钱包/银行卡', '学生证/优惠证件'],
  '衣物': ['换洗衣物', '外套', '舒适的鞋', '睡衣', '雨具/雨伞'],
  '电子': ['手机充电器', '充电宝', '耳机', '相机'],
  '洗漱': ['牙刷牙膏', '洗面奶', '防晒霜', '纸巾/湿巾'],
  '其他': ['水杯', '常用药品', '零食', '行李牌']
};
var COVER_COLORS = ['#ff7a45', '#3b82f6', '#2fbf71', '#8b5cf6', '#ec4899', '#f59e0b'];
var COVER_EMOJI = ['✈️', '🚄', '🏖️', '🏔️', '🏯', '🌆'];

/* ---------- 城市库（内置约 30 城，无联网） ---------- */
/* 景点格式：[名称, 纬度, 经度, 类型, 建议游玩小时, 一句话简介] */
var CITY_DB = {
  '北京': { lat: 39.9042, lng: 116.4074, days: 3, spots: [
    ['故宫', 39.9163, 116.3972, '景点', 4, '明清皇家宫殿，提前预约'],
    ['天安门广场', 39.9055, 116.3976, '景点', 1, '看升旗要早起'],
    ['颐和园', 39.9999, 116.2755, '景点', 3, '皇家园林，昆明湖泛舟'],
    ['八达岭长城', 40.3592, 116.0206, '景点', 4, '不到长城非好汉'],
    ['天坛', 39.8822, 116.4066, '景点', 2, '祈年殿拍照'],
    ['南锣鼓巷', 39.9360, 116.4031, '景点', 2, '最文艺的胡同'],
    ['景山公园', 39.9259, 116.3915, '景点', 1.5, '登高俯瞰故宫全景'],
    ['雍和宫', 39.9475, 116.4190, '景点', 1.5, '香火很旺的藏传佛教寺院']
  ] },
  '上海': { lat: 31.2304, lng: 121.4737, days: 3, spots: [
    ['外滩', 31.2396, 121.4907, '景点', 2, '万国建筑群，夜景最美'],
    ['东方明珠', 31.2397, 121.4997, '景点', 2, '登高看黄浦江'],
    ['南京路步行街', 31.2357, 121.4807, '景点', 2, '中华商业第一街'],
    ['豫园', 31.2272, 121.4923, '景点', 2, '江南园林，九曲桥'],
    ['田子坊', 31.2084, 121.4683, '景点', 2, '石库门创意街区'],
    ['上海迪士尼乐园', 31.1443, 121.6575, '景点', 8, '建议玩一整天'],
    ['武康路', 31.1970, 121.4368, '景点', 1.5, '网红马路，梧桐树影'],
    ['上海博物馆', 31.2287, 121.4803, '景点', 2, '免费，记得提前预约']
  ] },
  '广州': { lat: 23.1291, lng: 113.2644, days: 2, spots: [
    ['广州塔', 23.1061, 113.3247, '景点', 2, '小蛮腰，登高看珠江'],
    ['沙面岛', 23.1096, 113.2670, '景点', 2, '欧陆风情建筑群'],
    ['陈家祠', 23.1282, 113.2498, '景点', 1.5, '岭南建筑艺术'],
    ['珠江夜游', 23.1100, 113.2900, '景点', 2, '夜游珠江看两岸灯火'],
    ['上下九步行街', 23.1190, 113.2500, '景点', 2, '老广州骑楼街'],
    ['白云山', 23.1820, 113.2930, '景点', 3, '登高望广州城'],
    ['广东省博物馆', 23.1130, 113.3260, '景点', 2, '免费，提前预约']
  ] },
  '深圳': { lat: 22.5431, lng: 114.0577, days: 2, spots: [
    ['世界之窗', 22.5346, 113.9736, '景点', 4, '世界名胜微缩景观'],
    ['深圳湾公园', 22.4860, 113.9530, '景点', 2, '海滨栈道看日落'],
    ['大梅沙海滨公园', 22.5956, 114.3120, '景点', 3, '深圳最美海滩'],
    ['欢乐谷', 22.5470, 113.9800, '景点', 5, '机动游戏玩一天'],
    ['平安金融中心云际观光层', 22.5360, 114.0500, '景点', 1.5, '116层云端观景'],
    ['甘坑古镇', 22.6400, 114.1180, '景点', 2, '客家古镇，夜色很美'],
    ['深圳博物馆', 22.5470, 114.0600, '景点', 2, '看深圳改革开放史']
  ] },
  '成都': { lat: 30.5728, lng: 104.0668, days: 3, spots: [
    ['宽窄巷子', 30.6730, 104.0550, '景点', 2, '老成都风貌'],
    ['大熊猫繁育研究基地', 30.7380, 104.1460, '景点', 3, '早上去熊猫最活跃'],
    ['武侯祠', 30.6460, 104.0470, '景点', 2, '三国文化'],
    ['锦里', 30.6450, 104.0450, '景点', 2, '古街小吃'],
    ['杜甫草堂', 30.6600, 104.0250, '景点', 2, '诗圣故居'],
    ['春熙路', 30.6580, 104.0730, '景点', 2, '逛街打卡'],
    ['都江堰', 30.9960, 103.6250, '景点', 3, '水利工程奇观'],
    ['青城山', 30.9050, 103.5660, '景点', 3, '道教名山，幽静避暑']
  ] },
  '重庆': { lat: 29.5630, lng: 106.5516, days: 3, spots: [
    ['解放碑', 29.5550, 106.5750, '景点', 1.5, '重庆地标，先打卡再逛街'],
    ['洪崖洞', 29.5620, 106.5790, '景点', 2, '白天看江景，晚上看夜景'],
    ['长江索道', 29.5530, 106.5790, '交通', 1, '横渡长江，单程约20元'],
    ['磁器口古镇', 29.5800, 106.4400, '景点', 2, '老街慢慢逛'],
    ['李子坝轻轨穿楼', 29.5580, 106.5300, '景点', 1, '观景平台拍照'],
    ['八一路好吃街', 29.5560, 106.5760, '美食', 1.5, '小面、酸辣粉都尝尝'],
    ['南山一棵树观景台', 29.5450, 106.5850, '景点', 2, '俯瞰重庆夜景'],
    ['鹅岭二厂', 29.5540, 106.5400, '景点', 2, '文创园，电影取景地']
  ] },
  '西安': { lat: 34.3416, lng: 108.9398, days: 3, spots: [
    ['兵马俑', 34.3840, 109.2780, '景点', 3, '世界第八大奇迹'],
    ['大雁塔', 34.2190, 108.9590, '景点', 2, '大慈恩寺'],
    ['西安城墙', 34.2600, 108.9400, '景点', 2, '可以骑单车绕一圈'],
    ['回民街', 34.2650, 108.9500, '美食', 2, '羊肉泡馍、肉夹馍'],
    ['华清池', 34.3650, 109.2100, '景点', 2, '杨贵妃沐浴处'],
    ['陕西历史博物馆', 34.2250, 108.9500, '景点', 2, '免费，提前预约'],
    ['大唐不夜城', 34.2150, 108.9600, '景点', 2, '夜景必看'],
    ['钟鼓楼', 34.2630, 108.9470, '景点', 1, '登楼看古城']
  ] },
  '杭州': { lat: 30.2741, lng: 120.1551, days: 2, spots: [
    ['西湖断桥', 30.2580, 120.1520, '景点', 1.5, '白娘子传说'],
    ['灵隐寺', 30.2420, 120.1000, '景点', 2, '济公出家地'],
    ['雷峰塔', 30.2320, 120.1500, '景点', 1.5, '登塔看西湖夜色'],
    ['龙井村', 30.2300, 120.1100, '景点', 2, '茶园风光'],
    ['西溪湿地', 30.2700, 120.0600, '景点', 3, '电影《非诚勿扰》取景地'],
    ['河坊街', 30.2400, 120.1650, '景点', 2, '老街小吃'],
    ['千岛湖', 29.6000, 119.0200, '景点', 5, '湖光山色，建议一日游']
  ] },
  '南京': { lat: 32.0603, lng: 118.7969, days: 2, spots: [
    ['中山陵', 32.0600, 118.8500, '景点', 2, '登392级台阶'],
    ['夫子庙', 32.0220, 118.7900, '景点', 2, '秦淮河夜色'],
    ['南京博物院', 32.0450, 118.8200, '景点', 3, '一院六馆，免费预约'],
    ['玄武湖', 32.0700, 118.8000, '景点', 2, '湖边散步'],
    ['总统府', 32.0450, 118.8000, '景点', 2, '民国建筑群'],
    ['老门东', 32.0200, 118.7850, '景点', 2, '明城墙下的老街'],
    ['鸡鸣寺', 32.0600, 118.8000, '景点', 1, '樱花季最美']
  ] },
  '武汉': { lat: 30.5928, lng: 114.3055, days: 2, spots: [
    ['黄鹤楼', 30.5450, 114.2950, '景点', 2, '昔人已乘黄鹤去'],
    ['武汉长江大桥', 30.5500, 114.2850, '景点', 1, '万里长江第一桥'],
    ['东湖', 30.5500, 114.4000, '景点', 3, '湖光山色，骑行绿道'],
    ['户部巷', 30.5500, 114.3000, '美食', 2, '热干面、豆皮'],
    ['湖北省博物馆', 30.5350, 114.3450, '景点', 2, '曾侯乙编钟'],
    ['昙华林', 30.5450, 114.3100, '景点', 1.5, '文艺小街'],
    ['江汉路步行街', 30.5800, 114.2850, '景点', 2, '百年商业街']
  ] },
  '长沙': { lat: 28.1941, lng: 112.9823, days: 2, spots: [
    ['橘子洲', 28.1900, 112.9600, '景点', 2, '青年毛泽东雕像'],
    ['岳麓山', 28.1900, 112.9400, '景点', 3, '登高望湘江'],
    ['湖南省博物馆', 28.2200, 112.9900, '景点', 2, '马王堆辛追夫人'],
    ['太平街', 28.1950, 112.9750, '景点', 2, '老街小吃'],
    ['坡子街', 28.1950, 112.9700, '美食', 2, '火宫殿臭豆腐'],
    ['世界之窗', 28.2400, 113.0200, '景点', 4, '微缩世界景观'],
    ['天心阁', 28.1850, 112.9800, '景点', 1.5, '长沙古城标志']
  ] },
  '昆明': { lat: 25.0389, lng: 102.7183, days: 2, spots: [
    ['滇池', 24.9500, 102.6700, '景点', 2, '高原明珠，喂红嘴鸥'],
    ['石林', 24.8200, 103.3200, '景点', 3, '喀斯特奇观'],
    ['翠湖公园', 25.0500, 102.7000, '景点', 1.5, '市中心绿肺'],
    ['云南民族村', 24.9600, 102.6600, '景点', 3, '25个民族村寨'],
    ['西山森林公园', 24.9500, 102.6200, '景点', 3, '登高望滇池'],
    ['金马碧鸡坊', 25.0400, 102.7100, '景点', 1, '昆明地标'],
    ['大观公园', 25.0300, 102.6800, '景点', 1.5, '天下第一长联']
  ] },
  '大理': { lat: 25.6065, lng: 100.2676, days: 2, spots: [
    ['大理古城', 25.7000, 100.1600, '景点', 2, '洋人街、复兴路'],
    ['洱海', 25.7500, 100.2200, '景点', 3, '租电动车环洱海'],
    ['崇圣寺三塔', 25.7100, 100.1400, '景点', 1.5, '大理地标'],
    ['喜洲古镇', 25.8500, 100.1300, '景点', 2, '白族民居'],
    ['苍山', 25.6700, 100.1200, '景点', 3, '索道登高望洱海'],
    ['双廊古镇', 25.9000, 100.1800, '景点', 2, '洱海边的古镇'],
    ['小普陀', 25.8000, 100.2400, '景点', 1, '洱海小岛']
  ] },
  '丽江': { lat: 26.8721, lng: 100.2206, days: 2, spots: [
    ['丽江古城', 26.8700, 100.2300, '景点', 2, '四方街、大水车'],
    ['玉龙雪山', 27.1000, 100.2500, '景点', 4, '冰川公园大索道'],
    ['泸沽湖', 27.7000, 100.8000, '景点', 5, '高原湖泊，建议住一晚'],
    ['束河古镇', 26.9200, 100.2000, '景点', 2, '比大研古镇安静'],
    ['黑龙潭', 26.8900, 100.2300, '景点', 1, '拍玉龙雪山倒影'],
    ['拉市海', 26.9500, 100.1300, '景点', 2, '骑马划船'],
    ['木府', 26.8700, 100.2300, '景点', 1.5, '纳西王府']
  ] },
  '厦门': { lat: 24.4798, lng: 118.0819, days: 2, spots: [
    ['鼓浪屿', 24.4500, 118.0600, '景点', 4, '坐船上岛，万国建筑'],
    ['曾厝垵', 24.4400, 118.0800, '景点', 2, '文艺渔村'],
    ['厦门大学', 24.4400, 118.0900, '景点', 2, '中国最美大学，需预约'],
    ['南普陀寺', 24.4400, 118.0900, '景点', 1.5, '闽南佛教圣地'],
    ['环岛路', 24.4600, 118.1000, '景点', 2, '骑行看海'],
    ['沙坡尾', 24.4500, 118.0700, '景点', 1.5, '文艺小店聚集'],
    ['云水谣', 24.5000, 117.6000, '景点', 3, '土楼古道，建议一日游']
  ] },
  '青岛': { lat: 36.0671, lng: 120.3826, days: 2, spots: [
    ['栈桥', 36.0600, 120.3200, '景点', 1, '青岛地标'],
    ['八大关', 36.0500, 120.3400, '景点', 2, '万国建筑博览'],
    ['崂山', 36.2000, 120.6000, '景点', 4, '海上第一名山'],
    ['五四广场', 36.0600, 120.3800, '景点', 1.5, '五月的风雕塑'],
    ['青岛啤酒博物馆', 36.0700, 120.3400, '景点', 2, '百年啤酒文化'],
    ['信号山公园', 36.0600, 120.3300, '景点', 1, '登高看红瓦绿树'],
    ['金沙滩', 35.9500, 120.2500, '景点', 2, '亚洲最美沙滩之一']
  ] },
  '天津': { lat: 39.0842, lng: 117.2010, days: 2, spots: [
    ['五大道', 39.1100, 117.2000, '景点', 2, '洋楼建筑群'],
    ['天津之眼', 39.1000, 117.1800, '景点', 1.5, '摩天轮看海河'],
    ['意式风情街', 39.1300, 117.2000, '景点', 2, '马可波罗广场'],
    ['古文化街', 39.1400, 117.2000, '景点', 2, '天津老街，泥人张'],
    ['海河夜游', 39.1200, 117.1900, '景点', 1.5, '夜游海河看桥'],
    ['瓷房子', 39.1200, 117.1900, '景点', 1, '瓷器装饰的洋楼'],
    ['国家海洋博物馆', 39.0500, 117.7000, '景点', 3, '国内最大海洋博物馆']
  ] },
  '苏州': { lat: 31.2990, lng: 120.5853, days: 2, spots: [
    ['拙政园', 31.3200, 120.6200, '景点', 2, '中国四大名园'],
    ['平江路', 31.3200, 120.6300, '景点', 2, '老街小巷，评弹'],
    ['山塘街', 31.3200, 120.5800, '景点', 2, '七里山塘到虎丘'],
    ['虎丘', 31.3300, 120.5700, '景点', 2, '吴中第一名胜'],
    ['周庄', 31.1100, 120.8400, '景点', 3, '中国第一水乡'],
    ['苏州博物馆', 31.3200, 120.6200, '景点', 2, '贝聿铭设计，免费预约'],
    ['金鸡湖', 31.3100, 120.7000, '景点', 2, '湖边散步看东方之门']
  ] },
  '香港': { lat: 22.3193, lng: 114.1694, days: 3, permit: true, spots: [
    ['维多利亚港', 22.2940, 114.1717, '景点', 2, '幻彩咏香江灯光秀'],
    ['太平山顶', 22.2711, 114.1501, '景点', 3, '俯瞰维港夜景'],
    ['香港迪士尼乐园', 22.3130, 114.0414, '景点', 8, '建议玩一整天'],
    ['海洋公园', 22.2463, 114.1710, '景点', 5, '海洋动物+机动游戏'],
    ['旺角', 22.3191, 114.1694, '景点', 2, '逛街扫货'],
    ['尖沙咀星光大道', 22.2938, 114.1745, '景点', 1.5, '维港海滨长廊'],
    ['大屿山天坛大佛', 22.2487, 113.9050, '景点', 3, '昂坪360缆车上山'],
    ['兰桂坊', 22.2808, 114.1557, '美食', 2, '酒吧街夜生活']
  ] },
  '澳门': { lat: 22.1987, lng: 113.5439, days: 2, permit: true, spots: [
    ['大三巴牌坊', 22.1974, 113.5409, '景点', 1, '澳门地标'],
    ['威尼斯人', 22.1480, 113.5660, '景点', 3, '贡多拉船+购物'],
    ['澳门塔', 22.1966, 113.5385, '景点', 2, '蹦极和观光层'],
    ['官也街', 22.1510, 113.5564, '美食', 2, '葡式蛋挞、猪扒包'],
    ['路环岛', 22.1260, 113.5690, '景点', 2, '安德鲁蛋挞发源地'],
    ['玫瑰堂', 22.1945, 113.5403, '景点', 1, '巴洛克风格教堂'],
    ['渔人码头', 22.1920, 113.5490, '景点', 1.5, '仿罗马斗兽场建筑']
  ] },
  '三亚': { lat: 18.2528, lng: 109.5119, days: 3, spots: [
    ['亚龙湾', 18.2300, 109.6200, '景点', 3, '天下第一湾'],
    ['蜈支洲岛', 18.3100, 109.7600, '景点', 4, '潜水胜地'],
    ['南山文化旅游区', 18.3000, 109.2100, '景点', 3, '108米海上观音'],
    ['天涯海角', 18.3000, 109.3500, '景点', 2, '天涯海角石刻'],
    ['鹿回头', 18.2500, 109.5100, '景点', 1.5, '看三亚湾日落'],
    ['大东海', 18.2300, 109.5200, '景点', 2, '免费海滩'],
    ['椰梦长廊', 18.2600, 109.5000, '景点', 1.5, '海边椰林大道']
  ] },
  '哈尔滨': { lat: 45.8038, lng: 126.5350, days: 2, spots: [
    ['冰雪大世界', 45.8000, 126.5200, '景点', 4, '冬季必去，冰雕王国'],
    ['中央大街', 45.7700, 126.6100, '景点', 2, '百年欧式建筑街'],
    ['圣索菲亚教堂', 45.7700, 126.6200, '景点', 1.5, '拜占庭风格教堂'],
    ['太阳岛', 45.7900, 126.6000, '景点', 3, '雪博会举办地'],
    ['松花江索道', 45.7800, 126.6100, '景点', 1, '横渡松花江'],
    ['果戈里大街', 45.7600, 126.6300, '景点', 1.5, '俄式风情街'],
    ['龙塔', 45.7500, 126.6700, '景点', 2, '亚洲第一钢塔']
  ] },
  '沈阳': { lat: 41.8057, lng: 123.4315, days: 2, spots: [
    ['沈阳故宫', 41.8000, 123.4500, '景点', 2, '清代早期皇宫'],
    ['北陵公园', 41.8300, 123.4200, '景点', 2, '皇太极陵寝'],
    ['九一八历史博物馆', 41.8300, 123.4600, '景点', 2, '勿忘国耻'],
    ['中街', 41.8000, 123.4500, '景点', 2, '中国第一条商业步行街'],
    ['张氏帅府', 41.7900, 123.4500, '景点', 1.5, '张作霖张学良故居'],
    ['棋盘山', 41.9000, 123.6000, '景点', 3, '登山看湖'],
    ['辽宁省博物馆', 41.7900, 123.4200, '景点', 2, '免费，辽代文物']
  ] },
  '济南': { lat: 36.6512, lng: 117.1201, days: 2, spots: [
    ['趵突泉', 36.6600, 117.0200, '景点', 1.5, '天下第一泉'],
    ['大明湖', 36.6700, 117.0300, '景点', 2, '湖光山色'],
    ['千佛山', 36.6400, 117.0300, '景点', 2, '登高望济南'],
    ['黑虎泉', 36.6600, 117.0300, '景点', 1, '泉水最猛'],
    ['宽厚里', 36.6600, 117.0100, '景点', 2, '老街美食'],
    ['泉城广场', 36.6600, 117.0200, '景点', 1, '音乐喷泉'],
    ['灵岩寺', 36.3600, 116.9800, '景点', 3, '千年古刹']
  ] },
  '郑州': { lat: 34.7466, lng: 113.6254, days: 2, spots: [
    ['少林寺', 34.5000, 112.9500, '景点', 4, '天下第一名刹'],
    ['河南博物院', 34.7800, 113.6700, '景点', 2, '免费，贾湖骨笛'],
    ['黄河风景名胜区', 34.8200, 113.5500, '景点', 2, '炎黄二帝巨塑'],
    ['二七纪念塔', 34.7500, 113.6300, '景点', 1, '郑州地标'],
    ['郑州方特', 34.7500, 113.7000, '景点', 5, '主题乐园玩一天'],
    ['城隍庙', 34.7500, 113.6400, '景点', 1.5, '老街小吃'],
    ['嵩山', 34.4800, 113.0500, '景点', 4, '五岳之中岳']
  ] },
  '福州': { lat: 26.0745, lng: 119.2965, days: 2, spots: [
    ['三坊七巷', 26.0800, 119.3000, '景点', 2, '明清古建筑群'],
    ['鼓山', 26.0600, 119.3500, '景点', 3, '登山看涌泉寺'],
    ['西湖公园', 26.0900, 119.2900, '景点', 1.5, '市中心湖泊'],
    ['福州国家森林公园', 26.1300, 119.2800, '景点', 2, '天然氧吧'],
    ['烟台山', 26.0600, 119.2800, '景点', 2, '近代外交建筑群'],
    ['上下杭', 26.0600, 119.3100, '景点', 2, '双杭老街'],
    ['云顶', 25.9500, 119.2500, '景点', 4, '高山草甸云海']
  ] },
  '南昌': { lat: 28.6829, lng: 115.8582, days: 2, spots: [
    ['滕王阁', 28.6800, 115.8600, '景点', 2, '落霞与孤鹜齐飞'],
    ['八一起义纪念馆', 28.6800, 115.8700, '景点', 1.5, '红色圣地'],
    ['秋水广场', 28.6800, 115.8600, '景点', 1, '赣江边音乐喷泉'],
    ['梅岭', 28.7900, 115.7500, '景点', 3, '登山避暑'],
    ['江西省博物馆', 28.6900, 115.8700, '景点', 2, '免费，海昏侯文物'],
    ['南昌之星摩天轮', 28.6600, 115.8500, '景点', 1, '赣江边摩天轮'],
    ['凤凰沟', 28.6000, 115.9000, '景点', 2, '樱花茶园']
  ] },
  '贵阳': { lat: 26.6470, lng: 106.6302, days: 2, spots: [
    ['黔灵山公园', 26.6000, 106.6800, '景点', 2, '看猴子、登弘福寺'],
    ['甲秀楼', 26.5700, 106.7100, '景点', 1, '贵阳地标'],
    ['青岩古镇', 26.3300, 106.6900, '景点', 3, '明清古镇，状元蹄'],
    ['花溪公园', 26.4300, 106.6600, '景点', 2, '十里河滩'],
    ['天河潭', 26.5000, 106.5500, '景点', 2, '喀斯特水洞'],
    ['筑城广场', 26.5800, 106.7000, '景点', 1, '喷泉广场'],
    ['贵州省博物馆', 26.6200, 106.6500, '景点', 2, '免费，夜郎文化']
  ] },
  '兰州': { lat: 36.0611, lng: 103.8343, days: 2, spots: [
    ['黄河铁桥', 36.0600, 103.8300, '景点', 1, '天下黄河第一桥'],
    ['白塔山公园', 36.0700, 103.8300, '景点', 2, '登高看兰州'],
    ['甘肃省博物馆', 36.0800, 103.8200, '景点', 2, '铜奔马、彩陶'],
    ['五泉山', 36.0500, 103.8300, '景点', 2, '五眼名泉'],
    ['正宁路夜市', 36.0600, 103.8400, '美食', 2, '烤羊肉、牛奶鸡蛋醪糟'],
    ['水车博览园', 36.0600, 103.8400, '景点', 1, '黄河水车'],
    ['兴隆山', 36.0500, 103.9000, '景点', 3, '陇上名山']
  ] },
  '乌鲁木齐': { lat: 43.8256, lng: 87.6168, days: 2, spots: [
    ['天山天池', 43.9000, 88.1000, '景点', 4, '高山湖泊'],
    ['红山公园', 43.8300, 87.6200, '景点', 1.5, '登高看乌鲁木齐'],
    ['新疆博物馆', 43.8200, 87.5800, '景点', 2, '楼兰美女干尸'],
    ['国际大巴扎', 43.8000, 87.6200, '景点', 2, '维吾尔风情市集'],
    ['南山牧场', 43.7000, 87.3000, '景点', 3, '草原风光'],
    ['盐湖', 43.9000, 87.9000, '景点', 2, '天空之镜'],
    ['水磨沟公园', 43.8400, 87.6400, '景点', 1.5, '城市绿肺']
  ] }
};
var CITY_NAMES = Object.keys(CITY_DB);

/* ---------- 地理 / 路线工具（本地计算，全部为估算） ---------- */
function cityInfo(name) { return CITY_DB[name] || null; }
function suggestedDays(name) { var c = cityInfo(name); return c ? c.days : 2; }
function cityNeedsPermit(name) { var c = cityInfo(name); return !!(c && c.permit); }
function haversineKm(lat1, lng1, lat2, lng2) {
  var R = 6371, dLat = (lat2 - lat1) * Math.PI / 180, dLng = (lng2 - lng1) * Math.PI / 180;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.sqrt(a));
}
/* 最近邻贪心：从出发城市（或第一个城市）出发，每次去最近的下一个城市 */
function smartSortCities(names, originName) {
  var known = names.filter(function (n) { return !!cityInfo(n); });
  var unknown = names.filter(function (n) { return !cityInfo(n); });
  var ordered = [], totalKm = 0, cur = cityInfo(originName) || null;
  var remaining = known.slice();
  while (remaining.length) {
    var best = null, bestD = Infinity;
    remaining.forEach(function (n) {
      var c = cityInfo(n);
      var d = cur ? haversineKm(cur.lat, cur.lng, c.lat, c.lng) : 0;
      if (d < bestD) { bestD = d; best = n; }
    });
    if (cur) totalKm += bestD;
    ordered.push(best);
    cur = cityInfo(best);
    remaining.splice(remaining.indexOf(best), 1);
  }
  return { order: ordered.concat(unknown), totalKm: Math.round(totalKm) };
}
/* 同城两点之间：地铁按 30km/h + 换乘 10 分钟，打车/开车按 35km/h 估算 */
function transitEstimate(lat1, lng1, lat2, lng2) {
  var km = haversineKm(lat1, lng1, lat2, lng2);
  var metro = Math.round(km / 30 * 60 + 10);
  var taxi = Math.round(km / 35 * 60);
  return { km: km, metro: metro, taxi: taxi, text: '约' + km.toFixed(1) + '公里 · 地铁约' + metro + '分钟 / 打车约' + taxi + '分钟（估算）' };
}
/* 城市之间：300 公里内建议高铁（250km/h），300 公里以上建议飞机（800km/h + 2 小时机场耗时） */
function interCityEstimate(a, b) {
  var km = haversineKm(a.lat, a.lng, b.lat, b.lng);
  if (km <= 300) return { km: km, mode: '高铁', hours: (km / 250).toFixed(1) };
  return { km: km, mode: '飞机', hours: (km / 800 + 2).toFixed(1) };
}
function genericSpots(name) {
  return [
    [name + '地标', 0, 0, '景点', 2, '先去最出名的地标'],
    [name + '老街', 0, 0, '景点', 2, '慢慢逛'],
    [name + '博物馆', 0, 0, '景点', 2, '了解当地历史'],
    ['当地特色美食街', 0, 0, '美食', 1.5, '问问本地人推荐'],
    [name + '夜市', 0, 0, '美食', 2, '夜市觅食']
  ];
}

/* ---------- 数据层 ---------- */
function normalizeTrip(t) {
  if (!t) return t;
  t.stops = t.stops || []; t.expenses = t.expenses || []; t.packing = t.packing || [];
  if (!t.cities || !t.cities.length) {
    /* 兼容老数据：只有 destination 字符串的单城市行程 */
    t.cities = [{ name: t.dest || '未知', days: null }];
  }
  if (t.origin === undefined) t.origin = '';
  return t;
}
function loadStore() {
  try {
    var raw = localStorage.getItem(LS_KEY);
    if (raw) {
      var d = JSON.parse(raw);
      if (d && Array.isArray(d.trips)) {
        d.trips.forEach(normalizeTrip);
        return d;
      }
    }
  } catch (e) { /* 忽略损坏数据 */ }
  return { trips: [] };
}
function saveStore() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(store)); } catch (e) { toast('保存失败：存储空间不足'); }
}
var store = loadStore();
saveStore(); /* 把迁移后的老数据写回 */
function uid() { return 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function getTrip(id) {
  var t = store.trips.find(function (x) { return x.id === id; }) || null;
  return t ? normalizeTrip(t) : null;
}

/* ---------- 多城市行程模型 ---------- */
function tripCityList(t) {
  return (t.cities || []).map(function (c) {
    return { name: c.name, days: (c.days && +c.days > 0) ? +c.days : suggestedDays(c.name) };
  });
}
function tripDest(t) { return tripCityList(t).map(function (c) { return c.name; }).join(' → '); }
function tripHasPermit(t) { return tripCityList(t).some(function (c) { return cityNeedsPermit(c.name); }); }
/* 每天属于哪个城市：在本城市第几天、共几天 */
function dayCityMap(t) {
  var days = dayList(t), cities = tripCityList(t), map = {}, idx = 0;
  cities.forEach(function (c, ci) {
    for (var i = 0; i < c.days; i++) {
      if (idx < days.length) {
        map[days[idx]] = { name: c.name, dayInCity: i + 1, cityIndex: ci, cityDays: c.days };
        idx++;
      }
    }
  });
  while (idx < days.length) {
    var last = cities[cities.length - 1] || { name: t.dest || '未知', days: 1 };
    map[days[idx]] = { name: last.name, dayInCity: last.days + (idx - tripCityList(t).reduce(function (s, x) { return s + x.days; }, 0)) + 1, cityIndex: cities.length - 1, cityDays: last.days };
    idx++;
  }
  return map;
}

/* ---------- 日期工具 ---------- */
function parseDate(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
function fmtDate(d) {
  var y = d.getFullYear(), m = d.getMonth() + 1, day = d.getDate();
  return y + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
}
function dayLabel(dateStr) {
  var d = parseDate(dateStr);
  var week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
  return (d.getMonth() + 1) + '月' + d.getDate() + '日 · ' + week;
}
function dayList(trip) {
  var out = [], cur = parseDate(trip.start), end = parseDate(trip.end);
  if (end < cur) end = cur;
  while (cur <= end) { out.push(fmtDate(cur)); cur = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + 1); }
  return out;
}
function tripDays(trip) { return dayList(trip).length; }
function money(n) { return '¥' + (Math.round(n * 100) / 100).toLocaleString('zh-CN'); }

/* ---------- 通用 UI ---------- */
var $ = function (id) { return document.getElementById(id); };
var toastTimer = null;
function toast(msg) {
  var el = $('toast'); el.textContent = msg; el.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.style.display = 'none'; }, 2200);
}
function openSheet(id) { $(id).classList.add('open'); }
function closeSheet(id) { $(id).classList.remove('open'); }
document.querySelectorAll('.sheet').forEach(function (sh) {
  sh.addEventListener('click', function (e) { if (e.target === sh) sh.classList.remove('open'); });
});
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

/* ---------- 状态 ---------- */
var state = { tripId: null, tab: 'plan', day: null, editStopId: null, orderParsed: [], noteParsed: [] };

/* ---------- 旅行列表 ---------- */
function renderTrips() {
  var list = $('trip-list');
  $('trip-empty').style.display = store.trips.length ? 'none' : 'block';
  list.innerHTML = store.trips.map(function (t) {
    var days = dayList(t);
    var stops = (t.stops || []).length;
    var total = (t.expenses || []).reduce(function (s, e) { return s + (+e.amount || 0); }, 0);
    var emoji = COVER_EMOJI[t.cover % COVER_EMOJI.length];
    var cities = tripCityList(t);
    var permitTag = tripHasPermit(t) ? ' <span class="permit-tag">🛂 需港澳通行证</span>' : '';
    return '<div class="trip-card" data-id="' + t.id + '">' +
      '<div class="trip-cover" style="background:' + esc(t.color) + '">' + emoji + '</div>' +
      '<div class="trip-info"><h3>' + esc(tripDest(t)) + '</h3>' +
      '<p>' + esc(t.start) + ' → ' + esc(t.end) + ' · ' + days.length + '天 · ' + t.people + '人' +
      (cities.length > 1 ? ' · ' + cities.length + '个城市' : '') + permitTag + '</p>' +
      '<p><span class="count">' + stops + ' 个行程点</span> · 已记账 ' + money(total) + '</p></div>' +
      '<button class="trip-del" data-del="' + t.id + '" title="删除">🗑️</button></div>';
  }).join('');
  list.querySelectorAll('.trip-card').forEach(function (card) {
    card.addEventListener('click', function (e) {
      if (e.target.closest('[data-del]')) return;
      openTrip(card.getAttribute('data-id'));
    });
  });
  list.querySelectorAll('[data-del]').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var t = getTrip(btn.getAttribute('data-del'));
      if (t && confirm('确定删除「' + tripDest(t) + '」这趟旅行吗？行程、记账和行李都会一起删除。')) {
        store.trips = store.trips.filter(function (x) { return x.id !== t.id; });
        saveStore(); renderTrips(); toast('已删除');
      }
    });
  });
}

var pickedColor = COVER_COLORS[0];
function renderSwatches() {
  $('f-colors').innerHTML = COVER_COLORS.map(function (c) {
    return '<div class="swatch' + (c === pickedColor ? ' on' : '') + '" data-c="' + c + '" style="background:' + c + '"></div>';
  }).join('');
  $('f-colors').querySelectorAll('.swatch').forEach(function (s) {
    s.addEventListener('click', function () { pickedColor = s.getAttribute('data-c'); renderSwatches(); });
  });
}

/* ---------- 新建旅行：多城市编辑器 ---------- */
var formCities = [{ name: '', days: '' }];
function renderCityRows() {
  var box = $('f-city-list');
  box.innerHTML = formCities.map(function (c, i) {
    var sug = c.name && cityInfo(c.name) ? '建议' + cityInfo(c.name).days + '天' : '';
    return '<div class="city-row">' +
      '<input class="city-name" data-i="' + i + '" list="city-datalist" placeholder="城市，如 北京" maxlength="20" value="' + esc(c.name) + '">' +
      '<input class="city-days" data-i="' + i + '" type="number" min="1" max="30" inputmode="numeric" placeholder="天数' + (sug ? '（' + sug + '）' : '') + '" value="' + esc(c.days) + '">' +
      '<button class="mini-btn city-del" data-i="' + i + '" title="删除该城市" type="button">✕</button></div>';
  }).join('');
  box.querySelectorAll('.city-name').forEach(function (inp) {
    inp.addEventListener('change', function () {
      formCities[+inp.getAttribute('data-i')].name = inp.value.trim();
      renderCityRows(); updateTripDates(); renderPermitHint();
    });
  });
  box.querySelectorAll('.city-days').forEach(function (inp) {
    inp.addEventListener('change', function () {
      formCities[+inp.getAttribute('data-i')].days = inp.value.trim();
      updateTripDates();
    });
  });
  box.querySelectorAll('.city-del').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (formCities.length <= 1) { toast('至少保留一个城市'); return; }
      formCities.splice(+btn.getAttribute('data-i'), 1);
      renderCityRows(); updateTripDates(); renderPermitHint();
    });
  });
}
function formTotalDays() {
  return formCities.reduce(function (s, c) {
    return s + ((c.days && +c.days > 0) ? +c.days : suggestedDays(c.name));
  }, 0);
}
function updateTripDates() {
  var start = $('f-start').value; if (!start) return;
  var total = formTotalDays();
  if (total > 0) {
    var d = parseDate(start);
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + total - 1);
    $('f-end').value = fmtDate(d);
  }
}
function renderPermitHint() {
  var has = formCities.some(function (c) { return cityNeedsPermit(c.name); });
  $('f-permit-hint').style.display = has ? 'block' : 'none';
}
function smartSortForm() {
  var names = formCities.map(function (c) { return c.name; }).filter(Boolean);
  if (names.length < 2) { toast('至少填两个城市才能排序'); return; }
  var origin = ($('f-origin').value || '').trim();
  var res = smartSortCities(names, origin);
  var byName = {};
  formCities.forEach(function (c) { byName[c.name] = c; });
  formCities = res.order.map(function (n) { return byName[n] || { name: n, days: '' }; });
  renderCityRows();
  $('sort-result').textContent = '建议顺序：' + res.order.join(' → ') + '，全程直线距离约 ' + res.totalKm + ' 公里（估算）';
  $('sort-result').style.display = 'block';
  toast('已按距离排好顺序');
}
function openNewTrip() {
  var today = fmtDate(new Date());
  var tmr = new Date(); tmr.setDate(tmr.getDate() + 2);
  $('f-origin').value = '';
  formCities = [{ name: '', days: '' }];
  renderCityRows();
  $('sort-result').style.display = 'none';
  $('f-permit-hint').style.display = 'none';
  $('f-start').value = today; $('f-end').value = fmtDate(tmr);
  $('f-people').value = 2; pickedColor = COVER_COLORS[0]; renderSwatches();
  openSheet('sheet-trip');
}
function saveTrip() {
  var cities = formCities.filter(function (c) { return c.name; })
    .map(function (c) { return { name: c.name, days: (c.days && +c.days > 0) ? +c.days : null }; });
  var start = $('f-start').value, end = $('f-end').value;
  var people = Math.max(1, parseInt($('f-people').value, 10) || 1);
  if (!cities.length) { toast('请至少添加一个城市'); return; }
  if (!start || !end) { toast('请选择出发和返回日期'); return; }
  if (end < start) { toast('返回日期不能早于出发日期'); return; }
  var dest = cities.map(function (c) { return c.name; }).join(' → ');
  var trip = {
    id: uid(), dest: dest, cities: cities, origin: ($('f-origin').value || '').trim(),
    start: start, end: end, people: people,
    color: pickedColor, cover: Math.floor(Math.random() * COVER_EMOJI.length),
    stops: [], expenses: [], packing: []
  };
  store.trips.unshift(trip);
  saveStore(); closeSheet('sheet-trip'); renderTrips();
  toast('旅行已创建');
  openTrip(trip.id);
}

/* ---------- 多城市规划页（独立视图） ---------- */
var planner = null;
function resetPlanner() {
  planner = {
    origin: '', start: fmtDate(new Date()), people: 2,
    cities: [],          /* [{name, days}]，days 为 null 表示用建议天数 */
    picked: {},          /* 城市名 -> 已选景点名数组（null = 默认全选） */
    sorted: null
  };
}
function plannerCityList() {
  return planner.cities.map(function (c) {
    return { name: c.name, days: (c.days && +c.days > 0) ? +c.days : suggestedDays(c.name) };
  });
}
function plannerTotalDays() {
  return plannerCityList().reduce(function (s, c) { return s + c.days; }, 0);
}
function plannerEndDate() {
  var total = plannerTotalDays();
  if (!planner.start || total <= 0) return '';
  var d = parseDate(planner.start);
  return fmtDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + total - 1));
}
function openPlanner() {
  resetPlanner();
  $('pl-origin').value = '';
  $('pl-start').value = planner.start;
  $('pl-people').value = 2;
  $('pl-city-search').value = '';
  $('pl-sort-result').style.display = 'none';
  $('pl-permit').style.display = 'none';
  showView('view-planner');
  renderPlanner();
}
function renderPlanner() {
  if (!planner) return;
  /* 顶部汇总 */
  $('pl-total').value = plannerTotalDays() + ' 天' + (plannerTotalDays() ? ' · ' + planner.start + ' → ' + plannerEndDate() : '');
  /* 城市 chips（带搜索过滤） */
  var q = ($('pl-city-search').value || '').trim();
  var names = CITY_NAMES.filter(function (n) { return !q || n.indexOf(q) > -1; });
  $('pl-city-chips').innerHTML = names.map(function (n) {
    var added = planner.cities.some(function (c) { return c.name === n; });
    return '<button class="chip' + (added ? ' on' : '') + '" data-chip="' + esc(n) + '" type="button">' + (added ? '✓ ' : '＋ ') + esc(n) + '</button>';
  }).join('') || '<p class="hint">没有找到这个城市，试试换个关键词。</p>';
  $('pl-city-chips').querySelectorAll('[data-chip]').forEach(function (b) {
    b.addEventListener('click', function () { togglePlannerCity(b.getAttribute('data-chip')); });
  });
  /* 城市卡片：天数步进 + 立刻显示推荐地点 */
  var box = $('pl-city-cards');
  if (!planner.cities.length) {
    box.innerHTML = '<div class="empty" style="padding:24px 12px"><span class="big">🏙️</span>还没选城市<br>点上面的城市加入行程（建议 3~4 个）</div>';
  } else {
    box.innerHTML = planner.cities.map(function (c, i) {
      var info = cityInfo(c.name);
      var days = (c.days && +c.days > 0) ? +c.days : suggestedDays(c.name);
      var spots = info ? info.spots : genericSpots(c.name);
      var picked = planner.picked[c.name];
      var spotHtml = spots.map(function (sp) {
        var on = !picked || picked.indexOf(sp[0]) > -1;
        return '<div class="spot-row">' +
          '<div class="spot-info"><b>' + esc(sp[0]) + '</b> <span class="tag">' + esc(sp[3]) + '</span>' +
          '<p>' + esc(sp[5]) + ' · 建议游玩约' + sp[4] + '小时</p></div>' +
          '<button class="spot-toggle' + (on ? ' on' : '') + '" data-city="' + esc(c.name) + '" data-spot="' + esc(sp[0]) + '" type="button">' + (on ? '✓ 已选' : '＋ 加入') + '</button></div>';
      }).join('');
      return '<div class="plan-city">' +
        '<div class="pc-head"><div class="pc-name"><b>' + esc(c.name) + '</b><span>建议 ' + suggestedDays(c.name) + ' 天' + (cityNeedsPermit(c.name) ? ' · 🛂 需港澳通行证' : '') + '</span></div>' +
        '<div class="stepper"><button data-dec="' + i + '" type="button">−</button><span>' + days + ' 天</span><button data-inc="' + i + '" type="button">＋</button></div>' +
        '<button class="mini-btn pc-del" data-del="' + i + '" type="button" title="移除该城市">✕</button></div>' +
        '<div class="pc-spots">' + spotHtml + '</div></div>';
    }).join('');
    box.querySelectorAll('[data-dec]').forEach(function (b) {
      b.addEventListener('click', function () {
        var c = planner.cities[+b.getAttribute('data-dec')];
        var d = (c.days && +c.days > 0) ? +c.days : suggestedDays(c.name);
        c.days = Math.max(1, d - 1); planner.sorted = null; renderPlanner();
      });
    });
    box.querySelectorAll('[data-inc]').forEach(function (b) {
      b.addEventListener('click', function () {
        var c = planner.cities[+b.getAttribute('data-inc')];
        var d = (c.days && +c.days > 0) ? +c.days : suggestedDays(c.name);
        c.days = Math.min(30, d + 1); planner.sorted = null; renderPlanner();
      });
    });
    box.querySelectorAll('[data-del]').forEach(function (b) {
      b.addEventListener('click', function () {
        planner.cities.splice(+b.getAttribute('data-del'), 1);
        planner.sorted = null; renderPlanner();
      });
    });
    box.querySelectorAll('.spot-toggle').forEach(function (b) {
      b.addEventListener('click', function () {
        togglePlannerSpot(b.getAttribute('data-city'), b.getAttribute('data-spot'));
      });
    });
  }
  /* 证件提醒 */
  $('pl-permit').style.display = planner.cities.some(function (c) { return cityNeedsPermit(c.name); }) ? 'block' : 'none';
}
function togglePlannerCity(name) {
  var i = planner.cities.findIndex(function (c) { return c.name === name; });
  if (i > -1) { planner.cities.splice(i, 1); delete planner.picked[name]; }
  else {
    planner.cities.push({ name: name, days: null });
    planner.picked[name] = null; /* 默认全选 */
  }
  planner.sorted = null; renderPlanner();
}
function togglePlannerSpot(city, spot) {
  var info = cityInfo(city);
  var all = (info ? info.spots : genericSpots(city)).map(function (sp) { return sp[0]; });
  var picked = planner.picked[city];
  if (!picked) picked = all.slice();
  var i = picked.indexOf(spot);
  if (i > -1) picked.splice(i, 1); else picked.push(spot);
  planner.picked[city] = picked;
  renderPlanner();
}
function plannerSort() {
  var names = planner.cities.map(function (c) { return c.name; });
  if (names.length < 2) { toast('至少选两个城市才能排序'); return; }
  var res = smartSortCities(names, (planner.origin || '').trim());
  var byName = {};
  planner.cities.forEach(function (c) { byName[c.name] = c; });
  planner.cities = res.order.map(function (n) { return byName[n] || { name: n, days: null }; });
  planner.sorted = res;
  renderPlanner();
  $('pl-sort-result').textContent = '建议顺序：' + res.order.join(' → ') + '，全程直线距离约 ' + res.totalKm + ' 公里（估算）';
  $('pl-sort-result').style.display = 'block';
  toast('已按距离排好顺序');
}
function plannerGenerate() {
  if (!planner.cities.length) { toast('请先选至少一个城市'); return; }
  if (!planner.start) { toast('请选择出发日期'); return; }
  var cities = plannerCityList().map(function (c) { return { name: c.name, days: c.days }; });
  var spotPick = {};
  Object.keys(planner.picked).forEach(function (city) {
    if (planner.picked[city]) spotPick[city] = planner.picked[city];
  });
  var trip = {
    id: uid(), dest: cities.map(function (c) { return c.name; }).join(' → '),
    cities: cities, origin: (planner.origin || '').trim(),
    start: planner.start, end: plannerEndDate(),
    people: Math.max(1, parseInt(planner.people, 10) || 1),
    color: COVER_COLORS[Math.floor(Math.random() * COVER_COLORS.length)],
    cover: Math.floor(Math.random() * COVER_EMOJI.length),
    stops: [], expenses: [], packing: [], spotPick: spotPick
  };
  store.trips.unshift(trip);
  saveStore();
  state.tripId = trip.id; state.day = dayList(trip)[0];
  aiGenerate({ pace: $('pl-pace').value, pref: $('pl-pref').value });
}

/* ---------- 旅行详情 ---------- */
function openTrip(id) {
  var t = getTrip(id); if (!t) return;
  state.tripId = id; state.tab = 'plan';
  state.day = dayList(t)[0];
  showView('view-detail');
  renderDetail();
}
function showView(id) {
  document.querySelectorAll('.view').forEach(function (v) { v.classList.remove('active'); });
  $(id).classList.add('active');
  $('nav-trips').classList.toggle('on', id === 'view-trips');
  $('nav-planner').classList.toggle('on', id === 'view-planner');
  $('nav-new').classList.toggle('on', id === 'view-detail');
  /* 本 App 的滚动容器是 body（html/body 高度 100% + overflow-x hidden），
     只调 window.scrollTo 在部分机型上不生效，三处都复位才稳 */
  window.scrollTo(0, 0);
  document.body.scrollTop = 0;
  document.documentElement.scrollTop = 0;
}
var PERMIT_TEXT = '行程包含香港 / 澳门，内地居民需持有效《往来港澳通行证》及有效签注，身份证不能代替。请提前在户口所在地出入境管理部门办理，并确认签注在有效期内。';
function renderDetail() {
  var t = getTrip(state.tripId); if (!t) { showView('view-trips'); return; }
  var days = dayList(t);
  if (!state.day || days.indexOf(state.day) === -1) state.day = days[0];
  var total = (t.expenses || []).reduce(function (s, e) { return s + (+e.amount || 0); }, 0);
  var stops = (t.stops || []).length;
  var done = (t.packing || []).filter(function (p) { return p.done; }).length;
  var cities = tripCityList(t);
  var permitHtml = tripHasPermit(t)
    ? '<div class="permit-banner">🛂 <b>证件提醒</b>：' + PERMIT_TEXT + '</div>' : '';
  $('trip-head').innerHTML =
    '<h2>' + esc(tripDest(t)) + '</h2>' +
    '<p>' + esc(t.start) + ' → ' + esc(t.end) + ' · ' + days.length + '天 · ' + t.people + '人' +
    (cities.length > 1 ? ' · ' + cities.length + '个城市' : '') +
    (t.origin ? ' · 从' + esc(t.origin) + '出发' : '') + '</p>' +
    permitHtml +
    '<div class="stat-row">' +
    '<div class="stat"><b>' + stops + '</b><span>行程点</span></div>' +
    '<div class="stat"><b>' + money(total) + '</b><span>已花费</span></div>' +
    '<div class="stat"><b>' + done + '/' + (t.packing || []).length + '</b><span>行李已备</span></div>' +
    '</div>';
  document.querySelectorAll('.tabs .tab').forEach(function (b) {
    b.classList.toggle('on', b.getAttribute('data-tab') === state.tab);
  });
  ['plan', 'expense', 'packing', 'tools'].forEach(function (k) {
    $('tab-' + k).style.display = state.tab === k ? 'block' : 'none';
  });
  if (state.tab === 'plan') renderPlan(t, days);
  if (state.tab === 'expense') renderExpense(t);
  if (state.tab === 'packing') renderPacking(t);
  if (state.tab === 'tools') renderTools(t, days);
}
function switchTab(tab) { state.tab = tab; renderDetail(); }

/* ---------- 行程页签 ---------- */
function renderPlan(t, days) {
  $('day-tabs').innerHTML = days.map(function (d, i) {
    return '<button class="day-tab' + (d === state.day ? ' on' : '') + '" data-day="' + d + '">D' + (i + 1) + ' ' + dayLabel(d) + '</button>';
  }).join('');
  $('day-tabs').querySelectorAll('.day-tab').forEach(function (b) {
    b.addEventListener('click', function () { state.day = b.getAttribute('data-day'); renderDetail(); });
  });
  var dc = dayCityMap(t)[state.day];
  var dayCityHtml = dc
    ? '<div class="day-city">📍 ' + esc(dc.name) + ' · 在本城市第 ' + dc.dayInCity + ' 天 / 共 ' + dc.cityDays + ' 天</div>'
    : '';
  var stops = (t.stops || []).filter(function (s) { return s.date === state.day; })
    .sort(function (a, b) { return (a.time || '').localeCompare(b.time || ''); });
  $('plan-empty').style.display = stops.length ? 'none' : 'block';
  /* 每天只属于一个城市，dayCity 横条已经标明城市，不再逐条重复城市 chip */
  var html = '';
  stops.forEach(function (s) {
    if (s.seg) {
      var icon = (s.note || '').indexOf('飞机') > -1 ? '✈️' : '🚄';
      html += '<div class="stop seg">' +
        '<span class="time">' + esc(s.time || '') + '</span>' +
        '<h4>' + icon + ' ' + esc(s.place) + '</h4>' +
        (s.note ? '<div class="note">' + esc(s.note) + '</div>' : '') +
        '<div class="meta"><span class="tag">交通</span>' +
        '<span class="stop-actions">' +
        '<button class="mini-btn" data-edit="' + s.id + '">✏️</button>' +
        '<button class="mini-btn" data-delstop="' + s.id + '">🗑️</button>' +
        '</span></div></div>';
    } else {
      html += '<div class="stop">' +
        '<span class="time">' + esc(s.time || '') + '</span>' +
        '<h4>' + (CAT_ICON[s.cat] || '📌') + ' ' + esc(s.place) + '</h4>' +
        (s.note ? '<div class="note">' + esc(s.note) + '</div>' : '') +
        '<div class="meta"><span class="tag">' + esc(s.cat) + '</span>' +
        (s.no ? '<span class="train-no">' + esc(s.no) + '</span>' : '') +
        '<span class="stop-actions">' +
        '<button class="mini-btn" data-edit="' + s.id + '">✏️</button>' +
        '<button class="mini-btn" data-delstop="' + s.id + '">🗑️</button>' +
        '</span></div></div>';
    }
    if (s.transit) {
      html += '<div class="transit-line">🚇 到下一站 ' + esc(s.transit) + '</div>';
    }
  });
  /* 当天所属城市的推荐地点：没排进今天的，点一下直接加进今天 */
  var recHtml = '';
  if (dc) {
    var rInfo = cityInfo(dc.name);
    var rSpots = rInfo ? rInfo.spots : genericSpots(dc.name);
    var inDay = stops.map(function (s) { return s.place; });
    var missing = rSpots.filter(function (sp) { return inDay.indexOf(sp[0]) === -1; });
    if (missing.length) {
      recHtml = '<div class="day-recs"><h4>📍 ' + esc(dc.name) + ' 推荐 · 点一下加进今天</h4>' +
        missing.map(function (sp) {
          return '<div class="spot-row"><div class="spot-info"><b>' + esc(sp[0]) + '</b> <span class="tag">' + esc(sp[3]) + '</span>' +
            '<p>' + esc(sp[5]) + ' · 建议游玩约' + sp[4] + '小时</p></div>' +
            '<button class="spot-toggle" data-addspot="' + esc(sp[0]) + '" data-addcat="' + esc(sp[3]) + '" data-addnote="' + esc(sp[5] + '（建议游玩约' + sp[4] + '小时）') + '" type="button">＋ 加入</button></div>';
        }).join('') + '</div>';
    }
  }
  $('timeline').innerHTML = dayCityHtml + html + recHtml;
  $('timeline').querySelectorAll('[data-addspot]').forEach(function (b) {
    b.addEventListener('click', function () {
      var lastTime = '09:00';
      if (stops.length) {
        var lt = stops[stops.length - 1].time || '09:00';
        var parts = lt.split(':');
        var h = Math.min(21, (+parts[0] || 9) + 2);
        lastTime = (h < 10 ? '0' + h : '' + h) + ':' + (parts[1] || '00');
      }
      var dc2 = dayCityMap(t)[state.day];
      t.stops = t.stops || [];
      t.stops.push({
        id: uid(), date: state.day, time: lastTime,
        place: b.getAttribute('data-addspot'), cat: b.getAttribute('data-addcat') || '景点',
        no: '', note: b.getAttribute('data-addnote') || '',
        city: dc2 ? dc2.name : ''
      });
      saveStore(); renderDetail(); toast('已加入今天的行程');
    });
  });
  $('timeline').querySelectorAll('[data-edit]').forEach(function (b) {
    b.addEventListener('click', function () { openStopSheet(b.getAttribute('data-edit')); });
  });
  $('timeline').querySelectorAll('[data-delstop]').forEach(function (b) {
    b.addEventListener('click', function () {
      t.stops = t.stops.filter(function (s) { return s.id !== b.getAttribute('data-delstop'); });
      saveStore(); renderDetail(); toast('已删除');
    });
  });
}
function openStopSheet(editId) {
  var t = getTrip(state.tripId); if (!t) return;
  state.editStopId = editId || null;
  if (editId) {
    var s = (t.stops || []).find(function (x) { return x.id === editId; });
    if (!s) return;
    $('stop-sheet-title').textContent = '编辑地点';
    $('s-time').value = s.time || '09:00'; $('s-cat').value = s.cat;
    $('s-place').value = s.place; $('s-no').value = s.no || ''; $('s-note').value = s.note || '';
  } else {
    $('stop-sheet-title').textContent = '添加地点';
    $('s-time').value = '09:00'; $('s-cat').value = '景点';
    $('s-place').value = ''; $('s-no').value = ''; $('s-note').value = '';
  }
  openSheet('sheet-stop');
}
function saveStop() {
  var t = getTrip(state.tripId); if (!t) return;
  var place = $('s-place').value.trim();
  if (!place) { toast('请填写地点名称'); return; }
  var dc = dayCityMap(t)[state.day];
  var data = {
    time: $('s-time').value || '09:00',
    cat: $('s-cat').value,
    place: place,
    no: $('s-no').value.trim().toUpperCase(),
    note: $('s-note').value.trim(),
    city: dc ? dc.name : ''
  };
  if (state.editStopId) {
    var s = (t.stops || []).find(function (x) { return x.id === state.editStopId; });
    if (s) Object.assign(s, data);
  } else {
    t.stops = t.stops || [];
    t.stops.push(Object.assign({ id: uid(), date: state.day }, data));
  }
  saveStore(); closeSheet('sheet-stop'); renderDetail(); toast('已保存');
}

/* ---------- 记账页签 ---------- */
function renderExpense(t) {
  var list = t.expenses || [];
  var total = list.reduce(function (s, e) { return s + (+e.amount || 0); }, 0);
  var days = Math.max(1, tripDays(t));
  $('expense-total').innerHTML =
    '<div class="big">' + money(total) + '</div>' +
    '<p>人均 ' + money(total / Math.max(1, t.people)) + ' · 日均 ' + money(total / days) + ' · 共 ' + list.length + ' 笔</p>';
  var cats = {};
  list.forEach(function (e) { cats[e.cat] = (cats[e.cat] || 0) + (+e.amount || 0); });
  var order = Object.keys(cats).sort(function (a, b) { return cats[b] - cats[a]; });
  $('expense-breakdown').innerHTML = total > 0
    ? order.map(function (c) {
        var pct = Math.round(cats[c] / total * 100);
        return '<div class="row"><span>' + (CAT_ICON[c] || '📌') + ' ' + esc(c) + '</span><span><b>' + money(cats[c]) + '</b> · ' + pct + '%</span></div>' +
          '<div class="bar"><i style="width:' + pct + '%"></i></div>';
      }).join('')
    : '<p style="color:var(--muted);font-size:13px">还没有分类数据</p>';
  $('expense-empty').style.display = list.length ? 'none' : 'block';
  $('expense-list').innerHTML = list.slice().reverse().map(function (e) {
    return '<div class="expense-row"><span class="cat">' + (CAT_ICON[e.cat] || '📌') + '</span>' +
      '<div class="info"><b>' + esc(e.note || e.cat) + '</b><span>' + esc(e.cat) + ' · ' + esc(e.payer || '我') + '付款 · ' + esc(e.date || '') + '</span></div>' +
      '<span class="amount">' + money(+e.amount || 0) + '</span>' +
      '<button class="mini-btn" data-delexp="' + e.id + '">🗑️</button></div>';
  }).join('');
  $('expense-list').querySelectorAll('[data-delexp]').forEach(function (b) {
    b.addEventListener('click', function () {
      t.expenses = t.expenses.filter(function (e) { return e.id !== b.getAttribute('data-delexp'); });
      saveStore(); renderDetail(); toast('已删除');
    });
  });
}
function saveExpense() {
  var t = getTrip(state.tripId); if (!t) return;
  var amount = parseFloat($('e-amount').value);
  if (!amount || amount <= 0) { toast('请填写正确的金额'); return; }
  t.expenses = t.expenses || [];
  t.expenses.push({
    id: uid(), amount: amount, cat: $('e-cat').value,
    payer: $('e-payer').value.trim() || '我',
    note: $('e-note').value.trim(),
    date: fmtDate(new Date())
  });
  saveStore(); closeSheet('sheet-expense'); renderDetail(); toast('已记账 ' + money(amount));
}

/* ---------- 行李页签 ---------- */
function renderPacking(t) {
  var list = t.packing || [];
  var done = list.filter(function (p) { return p.done; }).length;
  var pct = list.length ? Math.round(done / list.length * 100) : 0;
  $('pack-progress').innerHTML = '已准备 <b>' + done + '/' + list.length + '</b> 件' + (list.length ? ' · ' + pct + '%' : '') +
    '<div class="pack-bar"><i style="width:' + pct + '%"></i></div>';
  if (!list.length) {
    $('pack-list').innerHTML = '<div class="empty"><span class="big">🎒</span>行李清单是空的<br>点“一键加入常用清单”快速生成</div>';
    return;
  }
  $('pack-list').innerHTML = PACK_GROUPS.map(function (g) {
    var items = list.map(function (p, i) { return { p: p, i: i }; }).filter(function (x) { return x.p.group === g; });
    if (!items.length) return '';
    return '<div class="pack-group"><h4>' + esc(g) + '（' + items.filter(function (x) { return x.p.done; }).length + '/' + items.length + '）</h4>' +
      items.map(function (x) {
        return '<label class="pack-item' + (x.p.done ? ' done' : '') + '">' +
          '<input type="checkbox" data-pack="' + x.p.id + '"' + (x.p.done ? ' checked' : '') + '>' +
          '<span>' + esc(x.p.name) + '</span></label>';
      }).join('') + '</div>';
  }).join('');
  $('pack-list').querySelectorAll('[data-pack]').forEach(function (cb) {
    cb.addEventListener('change', function () {
      var item = list.find(function (p) { return p.id === cb.getAttribute('data-pack'); });
      if (item) { item.done = cb.checked; saveStore(); renderDetail(); }
    });
  });
}
function addPackPreset() {
  var t = getTrip(state.tripId); if (!t) return;
  t.packing = t.packing || [];
  var have = {};
  t.packing.forEach(function (p) { have[p.group + '|' + p.name] = true; });
  var added = 0;
  PACK_GROUPS.forEach(function (g) {
    PACK_PRESET[g].forEach(function (name) {
      if (!have[g + '|' + name]) { t.packing.push({ id: uid(), name: name, group: g, done: false }); added++; }
    });
  });
  saveStore(); renderDetail();
  toast(added ? '已加入 ' + added + ' 件常用物品' : '常用清单里的物品都已经有了');
}
function savePackItem() {
  var t = getTrip(state.tripId); if (!t) return;
  var name = $('p-name').value.trim();
  if (!name) { toast('请填写物品名称'); return; }
  t.packing = t.packing || [];
  t.packing.push({ id: uid(), name: name, group: $('p-group').value, done: false });
  saveStore(); closeSheet('sheet-pack'); renderDetail(); toast('已加入行李清单');
}

/* ---------- 每天选点：按距离聚类 ---------- */
var FAR_FROM_CENTER_KM = 50;  /* 距市中心 50 公里以上算远郊大景点 */
var DAY_MAX_LEG_KM = 40;      /* 同一天内相邻景点直线距离上限 */
function spotCenterKm(sp, center) {
  if (!sp[1] || !sp[2] || !center) return 0;
  return haversineKm(center.lat, center.lng, sp[1], sp[2]);
}
function spotKm(a, b) {
  if (!a[1] || !a[2] || !b[1] || !b[2]) return 0;
  return haversineKm(a[1], a[2], b[1], b[2]);
}
/* 每天按距离聚类选点：
   - 远郊大景点（距市中心 ≥50 公里）尽量排在行程后段，单独占一天，只搭配 40 公里内的点；
   - 市内日以第一个未用点为锚，最近邻贪心取点，腿长超 40 公里就停；
   - 点用完一轮后允许重复。 */
function clusterDaySpots(spots, used, center, daysLeft) {
  var near = [], far = [];
  spots.forEach(function (sp) {
    (spotCenterKm(sp, center) >= FAR_FROM_CENTER_KM ? far : near).push(sp);
  });
  var unused = function (arr) { return arr.filter(function (sp) { return !used.has(sp); }); };
  var unNear = unused(near), unFar = unused(far);
  if (!unNear.length && !unFar.length) { used.clear(); unNear = near.slice(); unFar = far.slice(); }
  var day = [];
  var pickFar = unFar.length > 0 && (daysLeft <= unFar.length || !unNear.length);
  if (pickFar) {
    var anchor = unFar[0];
    day.push(anchor); used.add(anchor);
    while (day.length < 4) {
      var last = day[day.length - 1];
      var cands = spots.filter(function (sp) { return !used.has(sp) && spotKm(last, sp) <= DAY_MAX_LEG_KM; });
      if (!cands.length) break;
      cands.sort(function (a, b) { return spotKm(last, a) - spotKm(last, b); });
      var nx = cands[0]; day.push(nx); used.add(nx);
    }
    return day;
  }
  var start = unNear[0] || unFar[0];
  if (!start) return day;
  day.push(start); used.add(start);
  while (day.length < 4) {
    var last2 = day[day.length - 1];
    var cands2 = spots.filter(function (sp) { return !used.has(sp) && spotCenterKm(sp, center) < FAR_FROM_CENTER_KM; });
    if (!cands2.length) break;
    cands2.sort(function (a, b) { return spotKm(last2, a) - spotKm(last2, b); });
    if (spotKm(last2, cands2[0]) > DAY_MAX_LEG_KM) break;
    var nx2 = cands2[0]; day.push(nx2); used.add(nx2);
  }
  return day;
}

/* ---------- AI 生成行程（本地模板，无服务器） ---------- */
function aiGenerate(opts) {
  var t = getTrip(state.tripId); if (!t) return;
  var days = dayList(t);
  if ((t.stops || []).length && !confirm('已有 ' + t.stops.length + ' 个行程点，生成将清空并替换全部行程，确定吗？')) return;
  var pace = (opts && opts.pace) || $('ai-pace').value;
  var pref = (opts && opts.pref) || $('ai-pref').value;
  var cities = tripCityList(t);
  var TIMES = ['09:00', '11:00', '13:30', '16:00'];
  var stops = [];
  var dayIdx = 0;
  cities.forEach(function (c, ci) {
    var info = cityInfo(c.name);
    var spots = info ? info.spots.slice() : genericSpots(c.name);
    /* 多城市规划页挑过地点：只用挑中的推荐地点（没挑过则全用） */
    if (t.spotPick && t.spotPick[c.name]) {
      var pickNames = t.spotPick[c.name];
      var pickedSpots = spots.filter(function (sp) { return pickNames.indexOf(sp[0]) > -1; });
      if (pickedSpots.length) spots = pickedSpots;
    }
    var usedSpots = new Set();
    for (var d = 0; d < c.days; d++) {
      if (dayIdx >= days.length) break;
      var date = days[dayIdx];
      /* 每天按距离聚类取点：最近邻贪心，远郊大景点单独占一天 */
      var daySpots = clusterDaySpots(spots, usedSpots, info, c.days - d);
      var items = daySpots.map(function (sp, i) {
        return {
          id: uid(), date: date, time: TIMES[i] || '17:00', place: sp[0], cat: sp[3], no: '',
          note: sp[5] + '（建议游玩约' + sp[4] + '小时）', city: c.name, lat: sp[1], lng: sp[2]
        };
      });
      if (pace === 'relaxed') items = items.slice(0, 3);
      if (pace === 'fast') items.push({ id: uid(), date: date, time: '19:30', place: c.name + '夜市 / 夜游', cat: '其他', no: '', note: '特种兵加场', city: c.name });
      if (pref === 'sight') {
        var foodSeen = false;
        items = items.filter(function (it) {
          if (it.cat !== '美食') return true;
          if (foodSeen) return false; foodSeen = true; return true;
        });
      }
      if (pref === 'food') {
        var sightSeen = false;
        items = items.filter(function (it) {
          if (it.cat !== '景点') return true;
          if (sightSeen) return false; sightSeen = true; return true;
        });
      }
      /* 同一天内相邻景点之间：地铁 / 打车用时（估算） */
      items.forEach(function (it, i) {
        if (i < items.length - 1 && it.lat && items[i + 1].lat) {
          it.transit = transitEstimate(it.lat, it.lng, items[i + 1].lat, items[i + 1].lng).text;
        }
        stops.push(it);
      });
      /* 城市之间：在本城市最后一天傍晚插入交通段 */
      if (ci < cities.length - 1 && d === c.days - 1) {
        var next = cityInfo(cities[ci + 1].name);
        var note;
        if (info && next) {
          var e = interCityEstimate(info, next);
          note = e.mode + '约' + e.hours + '小时（估算，直线距离约' + Math.round(e.km) + '公里）';
        } else {
          note = '出发去下一站，提前查好班次（估算）';
        }
        stops.push({
          id: uid(), date: date, time: '17:30', place: c.name + ' → ' + cities[ci + 1].name,
          cat: '交通', no: '', note: note, city: c.name, seg: true
        });
      }
      dayIdx++;
    }
  });
  t.stops = stops;
  saveStore();
  state.day = days[0]; state.tab = 'plan';
  showView('view-detail');
  renderDetail();
  toast('已生成 ' + stops.length + ' 个行程点（本地模板，可逐条修改）');
}

/* ---------- 导入订单（正则解析） ---------- */
var CN_NUM = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };
function parseOrderText(text) {
  var items = [];
  var lines = text.split(/\n+/).map(function (l) { return l.trim(); }).filter(Boolean);
  lines.forEach(function (line) {
    var train = line.match(/\b([DGCKTZ]\d{1,4})\b/);
    var flight = line.match(/\b([A-Z]{2}\d{3,4})\b/);
    var no = train ? train[1] : (flight ? flight[1] : '');
    var times = line.match(/(\d{1,2})[:：](\d{2})/g) || [];
    var time = times.length ? times[0].replace('：', ':') : '';
    var route = line.match(/([\u4e00-\u9fa5]{2,8}?)\s*(?:→|->|到|—)\s*([\u4e00-\u9fa5]{2,8}?)(?:\s|[，,。；;]|$)/);
    var from = route ? route[1].replace(/站$/, '') : '';
    var to = route ? route[2].replace(/站$/, '') : '';
    if (!no && !route) return;
    var place = from && to ? from + ' → ' + to : (no ? no + '次列车' : '行程');
    items.push({
      time: time || '08:00',
      place: place,
      cat: '交通',
      no: no,
      note: line.length > 40 ? line.slice(0, 40) + '…' : line,
      checked: true
    });
  });
  return items;
}
function renderOrderPreview() {
  var box = $('order-preview');
  if (!state.orderParsed.length) { box.innerHTML = ''; $('btn-order-add').style.display = 'none'; return; }
  box.innerHTML = '<h3>识别结果（勾选要加入的）</h3>' + state.orderParsed.map(function (it, i) {
    return '<label class="preview-item"><input type="checkbox" data-op="' + i + '"' + (it.checked ? ' checked' : '') + '>' +
      '<span class="pinfo"><b>' + esc(it.time) + ' · ' + esc(it.place) + '</b>' +
      (it.no ? ' <span class="train-no">' + esc(it.no) + '</span>' : '') +
      '<br><span style="color:var(--muted);font-size:12px">' + esc(it.note) + '</span></span></label>';
  }).join('');
  box.querySelectorAll('[data-op]').forEach(function (cb) {
    cb.addEventListener('change', function () { state.orderParsed[+cb.getAttribute('data-op')].checked = cb.checked; });
  });
  $('btn-order-add').style.display = 'block';
}
function addOrderItems() {
  var t = getTrip(state.tripId); if (!t) return;
  var day = $('order-day').value;
  var picked = state.orderParsed.filter(function (it) { return it.checked; });
  if (!picked.length) { toast('请先勾选要加入的条目'); return; }
  var dc = dayCityMap(t)[day];
  t.stops = t.stops || [];
  picked.forEach(function (it) {
    t.stops.push({ id: uid(), date: day, time: it.time, place: it.place, cat: '交通', no: it.no, note: it.note, city: dc ? dc.name : '' });
  });
  saveStore();
  state.orderParsed = []; $('order-text').value = ''; renderOrderPreview();
  state.day = day; state.tab = 'plan'; renderDetail();
  toast('已加入 ' + picked.length + ' 条行程');
}

/* ---------- 笔记转行程 ---------- */
function cnToNum(s) {
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  if (s === '十') return 10;
  var n = 0;
  if (s.indexOf('十') > -1) {
    var parts = s.split('十');
    n = (parts[0] ? CN_NUM[parts[0]] : 1) * 10 + (parts[1] ? CN_NUM[parts[1]] : 0);
  } else { n = CN_NUM[s] || 1; }
  return n;
}
function guessCat(name) {
  if (/吃|餐|火锅|小吃|早茶|美食|面|饺|包子|烧烤|餐厅|食堂/.test(name)) return '美食';
  if (/站|机场|出发|返程|车|机|索道/.test(name)) return '交通';
  if (/酒店|民宿|青旅/.test(name)) return '住宿';
  return '景点';
}
function parseNoteText(text) {
  var items = [];
  var markers = [];
  var re = /第\s*([一二三四五六七八九十\d]+)\s*天/g, m;
  while ((m = re.exec(text)) !== null) markers.push({ day: cnToNum(m[1]), index: m.index, end: m.index + m[0].length });
  var segments = [];
  if (!markers.length) { segments.push({ day: 1, text: text }); }
  else {
    markers.forEach(function (mk, i) {
      var end = i + 1 < markers.length ? markers[i + 1].index : text.length;
      segments.push({ day: mk.day, text: text.slice(mk.end, end) });
    });
  }
  var times = ['09:00', '11:00', '13:00', '15:00', '17:00', '19:00', '21:00'];
  segments.forEach(function (seg) {
    var names = seg.text.split(/[、，,；;\n\/。！!]+/).map(function (s) { return s.trim(); })
      .filter(function (s) { return s.length >= 2 && s.length <= 12 && !/^(第.*天|出发|集合|自由活动)$/.test(s); });
    names.forEach(function (name, i) {
      items.push({ day: seg.day, time: times[i % times.length], place: name, cat: guessCat(name), no: '', note: '来自笔记', checked: true });
    });
  });
  return items;
}
function renderNotePreview() {
  var box = $('note-preview');
  if (!state.noteParsed.length) { box.innerHTML = ''; $('btn-note-add').style.display = 'none'; return; }
  box.innerHTML = '<h3>提取结果（勾选要加入的）</h3>' + state.noteParsed.map(function (it, i) {
    return '<label class="preview-item"><input type="checkbox" data-np="' + i + '"' + (it.checked ? ' checked' : '') + '>' +
      '<span class="pinfo"><b>D' + it.day + ' ' + esc(it.time) + ' · ' + esc(it.place) + '</b> <span class="tag">' + esc(it.cat) + '</span></span></label>';
  }).join('');
  box.querySelectorAll('[data-np]').forEach(function (cb) {
    cb.addEventListener('change', function () { state.noteParsed[+cb.getAttribute('data-np')].checked = cb.checked; });
  });
  $('btn-note-add').style.display = 'block';
}
function addNoteItems() {
  var t = getTrip(state.tripId); if (!t) return;
  var days = dayList(t);
  var picked = state.noteParsed.filter(function (it) { return it.checked; });
  if (!picked.length) { toast('请先勾选要加入的条目'); return; }
  t.stops = t.stops || [];
  picked.forEach(function (it) {
    var date = days[Math.min(Math.max(it.day - 1, 0), days.length - 1)];
    var dc = dayCityMap(t)[date];
    t.stops.push({ id: uid(), date: date, time: it.time, place: it.place, cat: it.cat, no: '', note: it.note, city: dc ? dc.name : '' });
  });
  saveStore();
  state.noteParsed = []; $('note-text').value = ''; renderNotePreview();
  state.tab = 'plan'; renderDetail();
  toast('已加入 ' + picked.length + ' 条行程');
}
function renderTools(t, days) {
  $('order-day').innerHTML = days.map(function (d, i) {
    return '<option value="' + d + '">D' + (i + 1) + ' ' + dayLabel(d) + '</option>';
  }).join('');
}

/* ---------- 事件绑定 ---------- */
function bind() {
  $('city-datalist').innerHTML = CITY_NAMES.map(function (n) { return '<option value="' + esc(n) + '">'; }).join('');

  $('btn-new-trip').addEventListener('click', openNewTrip);
  $('btn-new-trip-2').addEventListener('click', openNewTrip);
  $('nav-trips').addEventListener('click', function () { state.tripId = null; showView('view-trips'); renderTrips(); });
  $('nav-new').addEventListener('click', openNewTrip);

  /* 多城市规划页 */
  $('btn-open-planner').addEventListener('click', openPlanner);
  $('nav-planner').addEventListener('click', openPlanner);
  $('btn-planner-back').addEventListener('click', function () { showView('view-trips'); renderTrips(); });
  $('pl-origin').addEventListener('change', function () { if (planner) planner.origin = $('pl-origin').value.trim(); });
  $('pl-start').addEventListener('change', function () { if (planner) { planner.start = $('pl-start').value; renderPlanner(); } });
  $('pl-people').addEventListener('change', function () { if (planner) planner.people = $('pl-people').value; });
  $('pl-city-search').addEventListener('input', renderPlanner);
  $('btn-pl-sort').addEventListener('click', plannerSort);
  $('btn-pl-generate').addEventListener('click', plannerGenerate);

  $('btn-trip-cancel').addEventListener('click', function () { closeSheet('sheet-trip'); });
  $('btn-trip-save').addEventListener('click', saveTrip);
  $('btn-add-city').addEventListener('click', function () {
    formCities.push({ name: '', days: '' });
    renderCityRows();
  });
  $('btn-smart-sort').addEventListener('click', smartSortForm);
  $('f-start').addEventListener('change', updateTripDates);

  document.querySelectorAll('.tabs .tab').forEach(function (b) {
    b.addEventListener('click', function () { switchTab(b.getAttribute('data-tab')); });
  });

  $('btn-add-stop').addEventListener('click', function () { openStopSheet(null); });
  $('btn-stop-cancel').addEventListener('click', function () { closeSheet('sheet-stop'); });
  $('btn-stop-save').addEventListener('click', saveStop);

  $('btn-add-expense').addEventListener('click', function () {
    $('e-amount').value = ''; $('e-cat').value = '餐饮';
    $('e-payer').value = '我'; $('e-note').value = '';
    openSheet('sheet-expense');
  });
  $('btn-expense-cancel').addEventListener('click', function () { closeSheet('sheet-expense'); });
  $('btn-expense-save').addEventListener('click', saveExpense);

  $('btn-pack-preset').addEventListener('click', addPackPreset);
  $('btn-pack-add').addEventListener('click', function () { $('p-name').value = ''; openSheet('sheet-pack'); });
  $('btn-pack-cancel').addEventListener('click', function () { closeSheet('sheet-pack'); });
  $('btn-pack-save').addEventListener('click', savePackItem);

  $('btn-ai-generate').addEventListener('click', aiGenerate);

  $('btn-order-parse').addEventListener('click', function () {
    var text = $('order-text').value.trim();
    if (!text) { toast('请先粘贴订单文字'); return; }
    state.orderParsed = parseOrderText(text);
    if (!state.orderParsed.length) { toast('没有识别到车次、航班或城市，换一段更完整的订单文字试试'); return; }
    renderOrderPreview();
    toast('识别到 ' + state.orderParsed.length + ' 条');
  });
  $('btn-order-add').addEventListener('click', addOrderItems);

  $('btn-note-parse').addEventListener('click', function () {
    var text = $('note-text').value.trim();
    if (!text) { toast('请先粘贴笔记文字'); return; }
    state.noteParsed = parseNoteText(text);
    if (!state.noteParsed.length) { toast('没有提取到地点，试试用“第1天：地点1、地点2”这样的格式'); return; }
    renderNotePreview();
    toast('提取到 ' + state.noteParsed.length + ' 个地点');
  });
  $('btn-note-add').addEventListener('click', addNoteItems);
}

/* ---------- 启动 ---------- */
bind();
renderTrips();
