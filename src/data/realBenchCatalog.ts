import type { Position } from '@/domain';

export interface RealBenchSeed {
  name: string;
  englishName: string;
  pos: Position;
  secPos?: Position;
  age: number;
  height: string;
  weightKg: number;
  ovr2k: number;
}

/**
 * 2026-27 赛季 30 支球队真实轮换/替补球员名录（数据参考 NBA 2K27 公开评分与开源花名册，仅供个人学习与娱乐）
 */
export const REAL_BENCH_CATALOG: Record<string, RealBenchSeed[]> = {
  "BOS": [
    {
      "name": "萨姆·豪瑟",
      "englishName": "Sam Hauser",
      "pos": "SF",
      "secPos": "PF",
      "age": 28,
      "height": "2.01m",
      "weightKg": 98,
      "ovr2k": 76
    },
    {
      "name": "卢卡·加尔扎",
      "englishName": "Luka Garza",
      "pos": "C",
      "secPos": "PF",
      "age": 27,
      "height": "2.08m",
      "weightKg": 110,
      "ovr2k": 75
    },
    {
      "name": "贝勒·沙伊尔曼",
      "englishName": "Baylor Scheierman",
      "pos": "SG",
      "secPos": "SF",
      "age": 25,
      "height": "1.98m",
      "weightKg": 93,
      "ovr2k": 75
    },
    {
      "name": "乌戈·冈萨雷斯",
      "englishName": "Hugo Gonzalez",
      "pos": "SF",
      "secPos": "PG",
      "age": 20,
      "height": "1.98m",
      "weightKg": 91,
      "ovr2k": 75
    },
    {
      "name": "迈克·康利",
      "englishName": "Mike Conley",
      "pos": "PG",
      "age": 38,
      "height": "1.85m",
      "weightKg": 79,
      "ovr2k": 75
    },
    {
      "name": "乔丹·沃尔什",
      "englishName": "Jordan Walsh",
      "pos": "PF",
      "secPos": "SF",
      "age": 22,
      "height": "1.98m",
      "weightKg": 93,
      "ovr2k": 74
    },
    {
      "name": "小罗恩·哈珀",
      "englishName": "Ron Harper Jr.",
      "pos": "SF",
      "secPos": "SG",
      "age": 26,
      "height": "1.96m",
      "weightKg": 106,
      "ovr2k": 71
    }
  ],
  "NYK": [
    {
      "name": "兰德里·沙梅特",
      "englishName": "Landry Shamet",
      "pos": "SG",
      "secPos": "SF",
      "age": 29,
      "height": "1.96m",
      "weightKg": 86,
      "ovr2k": 77
    },
    {
      "name": "何塞·阿尔瓦拉多",
      "englishName": "Jose Alvarado",
      "pos": "PG",
      "secPos": "SG",
      "age": 28,
      "height": "1.83m",
      "weightKg": 81,
      "ovr2k": 77
    },
    {
      "name": "乔丹·克拉克森",
      "englishName": "Jordan Clarkson",
      "pos": "SG",
      "secPos": "SF",
      "age": 34,
      "height": "1.96m",
      "weightKg": 88,
      "ovr2k": 76
    },
    {
      "name": "安德烈·德拉蒙德",
      "englishName": "Andre Drummond",
      "pos": "C",
      "age": 32,
      "height": "2.11m",
      "weightKg": 127,
      "ovr2k": 76
    },
    {
      "name": "泰勒·科莱克",
      "englishName": "Tyler Kolek",
      "pos": "PG",
      "secPos": "SG",
      "age": 25,
      "height": "1.88m",
      "weightKg": 88,
      "ovr2k": 73
    },
    {
      "name": "穆罕默德·迪亚瓦拉",
      "englishName": "Mohamed Diawara",
      "pos": "PF",
      "secPos": "C",
      "age": 21,
      "height": "2.06m",
      "weightKg": 102,
      "ovr2k": 72
    },
    {
      "name": "帕科姆·达迪耶",
      "englishName": "Pacome Dadiet",
      "pos": "SF",
      "secPos": "PF",
      "age": 20,
      "height": "2.06m",
      "weightKg": 95,
      "ovr2k": 70
    }
  ],
  "PHI": [
    {
      "name": "V.J.·埃奇库姆",
      "englishName": "V.J. Edgecombe",
      "pos": "SG",
      "secPos": "PG",
      "age": 20,
      "height": "1.93m",
      "weightKg": 82,
      "ovr2k": 82
    },
    {
      "name": "安芬尼·西蒙斯",
      "englishName": "Anfernee Simons",
      "pos": "SG",
      "secPos": "PG",
      "age": 27,
      "height": "1.91m",
      "weightKg": 91,
      "ovr2k": 79
    },
    {
      "name": "迪恩·韦德",
      "englishName": "Dean Wade",
      "pos": "PF",
      "secPos": "SF",
      "age": 29,
      "height": "2.06m",
      "weightKg": 103,
      "ovr2k": 76
    },
    {
      "name": "阿德姆·博纳",
      "englishName": "Adem Bona",
      "pos": "C",
      "age": 23,
      "height": "2.08m",
      "weightKg": 107,
      "ovr2k": 75
    },
    {
      "name": "肯塔维奥斯·考德威尔-波普",
      "englishName": "Kentavious Caldwell-Pope",
      "pos": "SG",
      "secPos": "SF",
      "age": 33,
      "height": "1.96m",
      "weightKg": 93,
      "ovr2k": 75
    },
    {
      "name": "贾斯汀·爱德华兹",
      "englishName": "Justin Edwards",
      "pos": "SF",
      "secPos": "PF",
      "age": 22,
      "height": "2.01m",
      "weightKg": 92,
      "ovr2k": 74
    },
    {
      "name": "多米尼克·巴洛",
      "englishName": "Dominick Barlow",
      "pos": "PF",
      "secPos": "C",
      "age": 23,
      "height": "2.06m",
      "weightKg": 98,
      "ovr2k": 74
    }
  ],
  "TOR": [
    {
      "name": "科林·默里-博伊尔斯",
      "englishName": "Collin Murray-Boyles",
      "pos": "C",
      "secPos": "PF",
      "age": 21,
      "height": "2.01m",
      "weightKg": 104,
      "ovr2k": 80
    },
    {
      "name": "贾马尔·希德",
      "englishName": "Jamal Shead",
      "pos": "PG",
      "secPos": "SG",
      "age": 23,
      "height": "1.85m",
      "weightKg": 91,
      "ovr2k": 76
    },
    {
      "name": "贾科贝·沃尔特",
      "englishName": "Ja'Kobe Walter",
      "pos": "SG",
      "secPos": "SF",
      "age": 21,
      "height": "1.93m",
      "weightKg": 82,
      "ovr2k": 76
    },
    {
      "name": "贾米森·巴特尔",
      "englishName": "Jamison Battle",
      "pos": "SF",
      "secPos": "PF",
      "age": 25,
      "height": "2.01m",
      "weightKg": 111,
      "ovr2k": 74
    },
    {
      "name": "凯尔·安德森",
      "englishName": "Kyle Anderson",
      "pos": "PF",
      "secPos": "C",
      "age": 32,
      "height": "2.03m",
      "weightKg": 104,
      "ovr2k": 73
    },
    {
      "name": "特雷斯·杰克逊-戴维斯",
      "englishName": "Trayce Jackson-Davis",
      "pos": "C",
      "secPos": "PF",
      "age": 26,
      "height": "2.06m",
      "weightKg": 111,
      "ovr2k": 71
    },
    {
      "name": "特雷·杰米森三世",
      "englishName": "Trey Jemison III",
      "pos": "C",
      "age": 26,
      "height": "2.08m",
      "weightKg": 118,
      "ovr2k": 71
    }
  ],
  "BKN": [
    {
      "name": "朱利叶斯·兰德尔",
      "englishName": "Julius Randle",
      "pos": "PF",
      "secPos": "C",
      "age": 31,
      "height": "2.06m",
      "weightKg": 113,
      "ovr2k": 82
    },
    {
      "name": "叶戈尔·德明",
      "englishName": "Egor Demin",
      "pos": "SG",
      "secPos": "PG",
      "age": 20,
      "height": "2.03m",
      "weightKg": 91,
      "ovr2k": 76
    },
    {
      "name": "诺兰·特劳雷",
      "englishName": "Nolan Traore",
      "pos": "PG",
      "secPos": "SG",
      "age": 20,
      "height": "1.91m",
      "weightKg": 79,
      "ovr2k": 76
    },
    {
      "name": "基恩·埃利斯",
      "englishName": "Keon Ellis",
      "pos": "SF",
      "secPos": "SG",
      "age": 26,
      "height": "1.93m",
      "weightKg": 79,
      "ovr2k": 76
    },
    {
      "name": "丹尼·沃尔夫",
      "englishName": "Danny Wolf",
      "pos": "PF",
      "secPos": "SF",
      "age": 22,
      "height": "2.11m",
      "weightKg": 116,
      "ovr2k": 75
    },
    {
      "name": "特伦斯·曼恩",
      "englishName": "Terance Mann",
      "pos": "SG",
      "secPos": "SF",
      "age": 29,
      "height": "1.98m",
      "weightKg": 98,
      "ovr2k": 74
    }
  ],
  "MIL": [
    {
      "name": "瑞安·罗林斯",
      "englishName": "Ryan Rollins",
      "pos": "PG",
      "secPos": "SG",
      "age": 23,
      "height": "1.91m",
      "weightKg": 82,
      "ovr2k": 80
    },
    {
      "name": "小凯文·波特",
      "englishName": "Kevin Porter Jr.",
      "pos": "PG",
      "secPos": "SG",
      "age": 26,
      "height": "1.93m",
      "weightKg": 92,
      "ovr2k": 79
    },
    {
      "name": "卡里斯·勒韦尔",
      "englishName": "Caris LeVert",
      "pos": "SF",
      "secPos": "SG",
      "age": 31,
      "height": "2.01m",
      "weightKg": 93,
      "ovr2k": 78
    },
    {
      "name": "奥斯曼·迪昂",
      "englishName": "Ousmane Dieng",
      "pos": "SF",
      "secPos": "PF",
      "age": 23,
      "height": "2.06m",
      "weightKg": 84,
      "ovr2k": 76
    },
    {
      "name": "小加里·特伦特",
      "englishName": "Gary Trent Jr.",
      "pos": "SG",
      "secPos": "SF",
      "age": 27,
      "height": "1.96m",
      "weightKg": 93,
      "ovr2k": 74
    },
    {
      "name": "A.J.·格林",
      "englishName": "A.J. Green",
      "pos": "SG",
      "secPos": "SF",
      "age": 26,
      "height": "1.93m",
      "weightKg": 86,
      "ovr2k": 74
    }
  ],
  "CLE": [
    {
      "name": "萨姆·梅里尔",
      "englishName": "Sam Merrill",
      "pos": "SG",
      "secPos": "SF",
      "age": 30,
      "height": "1.93m",
      "weightKg": 93,
      "ovr2k": 77
    },
    {
      "name": "杰隆·泰森",
      "englishName": "Jaylon Tyson",
      "pos": "SF",
      "secPos": "PF",
      "age": 23,
      "height": "1.98m",
      "weightKg": 98,
      "ovr2k": 76
    },
    {
      "name": "托马斯·布莱恩特",
      "englishName": "Thomas Bryant",
      "pos": "C",
      "age": 28,
      "height": "2.06m",
      "weightKg": 112,
      "ovr2k": 74
    },
    {
      "name": "马里奥·海佐尼亚",
      "englishName": "Mario Hezonja",
      "pos": "SF",
      "secPos": "PF",
      "age": 31,
      "height": "2.03m",
      "weightKg": 98,
      "ovr2k": 74
    },
    {
      "name": "克雷格·波特",
      "englishName": "Craig Porter Jr.",
      "pos": "PG",
      "age": 26,
      "height": "1.85m",
      "weightKg": 82,
      "ovr2k": 72
    },
    {
      "name": "奈昆·汤姆林",
      "englishName": "Nae'Qwan Tomlin",
      "pos": "PF",
      "secPos": "C",
      "age": 25,
      "height": "2.03m",
      "weightKg": 95,
      "ovr2k": 71
    },
    {
      "name": "泰雷斯·普罗克特",
      "englishName": "Tyrese Proctor",
      "pos": "SG",
      "secPos": "PG",
      "age": 22,
      "height": "1.93m",
      "weightKg": 84,
      "ovr2k": 71
    }
  ],
  "IND": [
    {
      "name": "T.J.·麦康奈尔",
      "englishName": "T.J. McConnell",
      "pos": "PG",
      "age": 34,
      "height": "1.85m",
      "weightKg": 86,
      "ovr2k": 79
    },
    {
      "name": "贾拉斯·沃克",
      "englishName": "Jarace Walker",
      "pos": "SF",
      "secPos": "PF",
      "age": 22,
      "height": "2.01m",
      "weightKg": 107,
      "ovr2k": 78
    },
    {
      "name": "杰伊·赫夫",
      "englishName": "Jay Huff",
      "pos": "C",
      "age": 27,
      "height": "2.16m",
      "weightKg": 109,
      "ovr2k": 75
    },
    {
      "name": "昆顿·杰克逊",
      "englishName": "Quenton Jackson",
      "pos": "SG",
      "secPos": "PG",
      "age": 27,
      "height": "1.93m",
      "weightKg": 78,
      "ovr2k": 73
    },
    {
      "name": "本·谢泼德",
      "englishName": "Ben Sheppard",
      "pos": "SG",
      "secPos": "SF",
      "age": 25,
      "height": "1.98m",
      "weightKg": 86,
      "ovr2k": 73
    },
    {
      "name": "科比·布朗",
      "englishName": "Kobe Brown",
      "pos": "PF",
      "secPos": "SF",
      "age": 26,
      "height": "2.01m",
      "weightKg": 113,
      "ovr2k": 73
    },
    {
      "name": "约翰尼·弗菲",
      "englishName": "Johnny Furphy",
      "pos": "SF",
      "secPos": "SG",
      "age": 21,
      "height": "2.03m",
      "weightKg": 91,
      "ovr2k": 72
    }
  ],
  "CHI": [
    {
      "name": "杰伦·史密斯",
      "englishName": "Jalen Smith",
      "pos": "C",
      "secPos": "PF",
      "age": 26,
      "height": "2.03m",
      "weightKg": 98,
      "ovr2k": 76
    },
    {
      "name": "扎克·科林斯",
      "englishName": "Zach Collins",
      "pos": "C",
      "age": 28,
      "height": "2.06m",
      "weightKg": 113,
      "ovr2k": 75
    },
    {
      "name": "艾萨克·奥科罗",
      "englishName": "Isaac Okoro",
      "pos": "SF",
      "secPos": "SG",
      "age": 25,
      "height": "1.93m",
      "weightKg": 102,
      "ovr2k": 75
    },
    {
      "name": "伦纳德·米勒",
      "englishName": "Leonard Miller",
      "pos": "PF",
      "secPos": "SF",
      "age": 22,
      "height": "2.08m",
      "weightKg": 100,
      "ovr2k": 74
    },
    {
      "name": "罗伯特·迪林厄姆",
      "englishName": "Robert Dillingham",
      "pos": "PG",
      "secPos": "SG",
      "age": 21,
      "height": "1.88m",
      "weightKg": 79,
      "ovr2k": 73
    },
    {
      "name": "诺阿·埃森格",
      "englishName": "Noa Essengue",
      "pos": "PF",
      "secPos": "SF",
      "age": 19,
      "height": "2.03m",
      "weightKg": 88,
      "ovr2k": 72
    }
  ],
  "DET": [
    {
      "name": "达尼斯·詹金斯",
      "englishName": "Daniss Jenkins",
      "pos": "PG",
      "secPos": "SG",
      "age": 24,
      "height": "1.93m",
      "weightKg": 75,
      "ovr2k": 79
    },
    {
      "name": "约翰·科林斯",
      "englishName": "John Collins",
      "pos": "PF",
      "secPos": "C",
      "age": 28,
      "height": "2.06m",
      "weightKg": 103,
      "ovr2k": 79
    },
    {
      "name": "以赛亚·乔",
      "englishName": "Isaiah Joe",
      "pos": "SG",
      "secPos": "PG",
      "age": 26,
      "height": "1.93m",
      "weightKg": 75,
      "ovr2k": 78
    },
    {
      "name": "保罗·里德",
      "englishName": "Paul Reed",
      "pos": "C",
      "secPos": "PF",
      "age": 27,
      "height": "2.06m",
      "weightKg": 95,
      "ovr2k": 77
    },
    {
      "name": "贾冯特·格林",
      "englishName": "Javonte Green",
      "pos": "SF",
      "secPos": "SG",
      "age": 32,
      "height": "1.96m",
      "weightKg": 93,
      "ovr2k": 75
    },
    {
      "name": "凯文·许尔特",
      "englishName": "Kevin Huerter",
      "pos": "SG",
      "secPos": "SF",
      "age": 27,
      "height": "1.98m",
      "weightKg": 90,
      "ovr2k": 75
    }
  ],
  "MIA": [
    {
      "name": "小蒂姆·哈达威",
      "englishName": "Tim Hardaway Jr.",
      "pos": "SG",
      "secPos": "SF",
      "age": 34,
      "height": "1.96m",
      "weightKg": 93,
      "ovr2k": 79
    },
    {
      "name": "佩莱·拉尔森",
      "englishName": "Pelle Larsson",
      "pos": "SF",
      "secPos": "SG",
      "age": 25,
      "height": "1.96m",
      "weightKg": 98,
      "ovr2k": 78
    },
    {
      "name": "克莱·汤普森",
      "englishName": "Klay Thompson",
      "pos": "SG",
      "secPos": "SF",
      "age": 36,
      "height": "1.96m",
      "weightKg": 100,
      "ovr2k": 76
    },
    {
      "name": "西莫内·丰泰基奥",
      "englishName": "Simone Fontecchio",
      "pos": "SF",
      "secPos": "PF",
      "age": 30,
      "height": "2.01m",
      "weightKg": 100,
      "ovr2k": 74
    },
    {
      "name": "德鲁·史密斯",
      "englishName": "Dru Smith",
      "pos": "PG",
      "secPos": "SG",
      "age": 28,
      "height": "1.88m",
      "weightKg": 91,
      "ovr2k": 73
    },
    {
      "name": "迈伦·加德纳",
      "englishName": "Myron Gardner",
      "pos": "SF",
      "secPos": "SG",
      "age": 25,
      "height": "1.96m",
      "weightKg": 102,
      "ovr2k": 72
    }
  ],
  "ORL": [
    {
      "name": "安东尼·布莱克",
      "englishName": "Anthony Black",
      "pos": "PG",
      "secPos": "SG",
      "age": 22,
      "height": "2.01m",
      "weightKg": 91,
      "ovr2k": 80
    },
    {
      "name": "尼古拉·武切维奇",
      "englishName": "Nikola Vucevic",
      "pos": "C",
      "age": 35,
      "height": "2.06m",
      "weightKg": 118,
      "ovr2k": 78
    },
    {
      "name": "特里斯坦·达席尔瓦",
      "englishName": "Tristan da Silva",
      "pos": "SF",
      "secPos": "PF",
      "age": 25,
      "height": "2.03m",
      "weightKg": 98,
      "ovr2k": 76
    },
    {
      "name": "戈加·比塔泽",
      "englishName": "Goga Bitadze",
      "pos": "C",
      "age": 26,
      "height": "2.11m",
      "weightKg": 113,
      "ovr2k": 74
    },
    {
      "name": "诺阿·彭达",
      "englishName": "Noah Penda",
      "pos": "PF",
      "secPos": "SF",
      "age": 21,
      "height": "2.01m",
      "weightKg": 98,
      "ovr2k": 73
    },
    {
      "name": "杰文·卡特",
      "englishName": "Jevon Carter",
      "pos": "PG",
      "secPos": "SG",
      "age": 30,
      "height": "1.83m",
      "weightKg": 91,
      "ovr2k": 73
    },
    {
      "name": "贾马尔·凯恩",
      "englishName": "Jamal Cain",
      "pos": "SF",
      "secPos": "PF",
      "age": 27,
      "height": "2.01m",
      "weightKg": 87,
      "ovr2k": 72
    }
  ],
  "ATL": [
    {
      "name": "C.J.·麦科勒姆",
      "englishName": "C.J. McCollum",
      "pos": "PG",
      "secPos": "SG",
      "age": 34,
      "height": "1.91m",
      "weightKg": 86,
      "ovr2k": 82
    },
    {
      "name": "吕冈茨·多尔特",
      "englishName": "Luguentz Dort",
      "pos": "SG",
      "secPos": "SF",
      "age": 27,
      "height": "1.93m",
      "weightKg": 100,
      "ovr2k": 78
    },
    {
      "name": "阿龙·维金斯",
      "englishName": "Aaron Wiggins",
      "pos": "SF",
      "secPos": "PF",
      "age": 27,
      "height": "1.96m",
      "weightKg": 86,
      "ovr2k": 76
    },
    {
      "name": "乔克·兰代尔",
      "englishName": "Jock Landale",
      "pos": "C",
      "age": 30,
      "height": "2.11m",
      "weightKg": 116,
      "ovr2k": 75
    },
    {
      "name": "德文·卡特",
      "englishName": "Devin Carter",
      "pos": "PG",
      "secPos": "SG",
      "age": 24,
      "height": "1.88m",
      "weightKg": 88,
      "ovr2k": 75
    },
    {
      "name": "巴迪·希尔德",
      "englishName": "Buddy Hield",
      "pos": "SG",
      "secPos": "SF",
      "age": 33,
      "height": "1.93m",
      "weightKg": 100,
      "ovr2k": 74
    },
    {
      "name": "阿萨·纽厄尔",
      "englishName": "Asa Newell",
      "pos": "PF",
      "secPos": "C",
      "age": 20,
      "height": "2.08m",
      "weightKg": 100,
      "ovr2k": 73
    }
  ],
  "CHA": [
    {
      "name": "孔·克努佩尔",
      "englishName": "Kon Knueppel",
      "pos": "SF",
      "secPos": "SG",
      "age": 20,
      "height": "1.98m",
      "weightKg": 98,
      "ovr2k": 82
    },
    {
      "name": "瑞安·卡尔克布伦纳",
      "englishName": "Ryan Kalkbrenner",
      "pos": "C",
      "age": 24,
      "height": "2.16m",
      "weightKg": 116,
      "ovr2k": 79
    },
    {
      "name": "穆萨·迪亚巴特",
      "englishName": "Moussa Diabate",
      "pos": "C",
      "secPos": "PF",
      "age": 24,
      "height": "2.08m",
      "weightKg": 95,
      "ovr2k": 79
    },
    {
      "name": "罗伊斯·奥尼尔",
      "englishName": "Royce O'Neale",
      "pos": "PF",
      "secPos": "SF",
      "age": 33,
      "height": "1.98m",
      "weightKg": 103,
      "ovr2k": 76
    },
    {
      "name": "丹尼斯·施罗德",
      "englishName": "Dennis Schroder",
      "pos": "PG",
      "secPos": "SG",
      "age": 32,
      "height": "1.85m",
      "weightKg": 79,
      "ovr2k": 76
    },
    {
      "name": "西昂·詹姆斯",
      "englishName": "Sion James",
      "pos": "SG",
      "secPos": "SF",
      "age": 24,
      "height": "1.96m",
      "weightKg": 100,
      "ovr2k": 74
    },
    {
      "name": "格兰特·威廉姆斯",
      "englishName": "Grant Williams",
      "pos": "PF",
      "secPos": "C",
      "age": 27,
      "height": "2.01m",
      "weightKg": 107,
      "ovr2k": 74
    }
  ],
  "WAS": [
    {
      "name": "基肖恩·乔治",
      "englishName": "Kyshawn George",
      "pos": "PF",
      "secPos": "SF",
      "age": 22,
      "height": "2.03m",
      "weightKg": 91,
      "ovr2k": 80
    },
    {
      "name": "特雷·约翰逊",
      "englishName": "Tre Johnson",
      "pos": "SG",
      "secPos": "PG",
      "age": 20,
      "height": "1.96m",
      "weightKg": 86,
      "ovr2k": 78
    },
    {
      "name": "威尔·莱利",
      "englishName": "Will Riley",
      "pos": "PF",
      "secPos": "SF",
      "age": 20,
      "height": "2.06m",
      "weightKg": 82,
      "ovr2k": 78
    },
    {
      "name": "德安德烈·艾顿",
      "englishName": "Deandre Ayton",
      "pos": "C",
      "age": 27,
      "height": "2.13m",
      "weightKg": 114,
      "ovr2k": 78
    },
    {
      "name": "贾斯汀·尚帕尼",
      "englishName": "Justin Champagnie",
      "pos": "PF",
      "secPos": "SF",
      "age": 25,
      "height": "1.98m",
      "weightKg": 93,
      "ovr2k": 76
    },
    {
      "name": "贾米尔·沃特金斯",
      "englishName": "Jamir Watkins",
      "pos": "SF",
      "secPos": "PF",
      "age": 24,
      "height": "1.98m",
      "weightKg": 95,
      "ovr2k": 73
    }
  ],
  "DEN": [
    {
      "name": "马文·巴格利三世",
      "englishName": "Marvin Bagley III",
      "pos": "C",
      "secPos": "PF",
      "age": 27,
      "height": "2.11m",
      "weightKg": 107,
      "ovr2k": 76
    },
    {
      "name": "朱利安·斯特劳瑟",
      "englishName": "Julian Strawther",
      "pos": "SF",
      "secPos": "SG",
      "age": 24,
      "height": "1.98m",
      "weightKg": 93,
      "ovr2k": 75
    },
    {
      "name": "斯潘塞·琼斯",
      "englishName": "Spencer Jones",
      "pos": "PF",
      "secPos": "SF",
      "age": 25,
      "height": "2.01m",
      "weightKg": 102,
      "ovr2k": 72
    },
    {
      "name": "K.J.·辛普森",
      "englishName": "K.J. Simpson",
      "pos": "PG",
      "age": 23,
      "height": "1.88m",
      "weightKg": 86,
      "ovr2k": 72
    },
    {
      "name": "朗尼·沃克四世",
      "englishName": "Lonnie Walker IV",
      "pos": "SG",
      "secPos": "SF",
      "age": 27,
      "height": "1.93m",
      "weightKg": 93,
      "ovr2k": 72
    },
    {
      "name": "齐克·纳吉",
      "englishName": "Zeke Nnaji",
      "pos": "C",
      "secPos": "PF",
      "age": 25,
      "height": "2.06m",
      "weightKg": 109,
      "ovr2k": 71
    },
    {
      "name": "达龙·霍姆斯",
      "englishName": "DaRon Holmes II",
      "pos": "C",
      "secPos": "PF",
      "age": 24,
      "height": "2.08m",
      "weightKg": 102,
      "ovr2k": 71
    }
  ],
  "MIN": [
    {
      "name": "阿约·多孙穆",
      "englishName": "Ayo Dosunmu",
      "pos": "SG",
      "secPos": "PG",
      "age": 26,
      "height": "1.93m",
      "weightKg": 91,
      "ovr2k": 81
    },
    {
      "name": "特伦斯·香农",
      "englishName": "Terrence Shannon Jr.",
      "pos": "SF",
      "secPos": "PF",
      "age": 26,
      "height": "1.98m",
      "weightKg": 98,
      "ovr2k": 75
    },
    {
      "name": "纳肖恩·海兰",
      "englishName": "Nah'Shon Hyland",
      "pos": "PG",
      "secPos": "SG",
      "age": 26,
      "height": "1.88m",
      "weightKg": 77,
      "ovr2k": 74
    },
    {
      "name": "特雷·莱尔斯",
      "englishName": "Trey Lyles",
      "pos": "PF",
      "secPos": "C",
      "age": 30,
      "height": "2.06m",
      "weightKg": 106,
      "ovr2k": 74
    },
    {
      "name": "乔纳森·库明加",
      "englishName": "Jonathan Kuminga",
      "pos": "PF",
      "secPos": "SF",
      "age": 23,
      "height": "2.01m",
      "weightKg": 102,
      "ovr2k": 73
    },
    {
      "name": "杰伦·克拉克",
      "englishName": "Jaylen Clark",
      "pos": "SG",
      "secPos": "SF",
      "age": 25,
      "height": "1.93m",
      "weightKg": 93,
      "ovr2k": 72
    },
    {
      "name": "若昂·贝林格",
      "englishName": "Joan Beringer",
      "pos": "C",
      "age": 19,
      "height": "2.11m",
      "weightKg": 92,
      "ovr2k": 72
    }
  ],
  "OKC": [
    {
      "name": "阿杰伊·米切尔",
      "englishName": "Ajay Mitchell",
      "pos": "PG",
      "secPos": "SG",
      "age": 24,
      "height": "1.93m",
      "weightKg": 86,
      "ovr2k": 82
    },
    {
      "name": "杰林·威廉姆斯",
      "englishName": "Jaylin Williams",
      "pos": "C",
      "age": 23,
      "height": "2.06m",
      "weightKg": 109,
      "ovr2k": 77
    },
    {
      "name": "肯里奇·威廉姆斯",
      "englishName": "Kenrich Williams",
      "pos": "PF",
      "secPos": "C",
      "age": 31,
      "height": "2.01m",
      "weightKg": 95,
      "ovr2k": 76
    },
    {
      "name": "阿代·马拉",
      "englishName": "Aday Mara",
      "pos": "C",
      "age": 21,
      "height": "2.21m",
      "weightKg": 116,
      "ovr2k": 73
    },
    {
      "name": "尼古拉·托皮奇",
      "englishName": "Nikola Topic",
      "pos": "PG",
      "secPos": "SG",
      "age": 20,
      "height": "1.98m",
      "weightKg": 91,
      "ovr2k": 72
    },
    {
      "name": "托马斯·索伯",
      "englishName": "Thomas Sorber",
      "pos": "C",
      "secPos": "PF",
      "age": 20,
      "height": "2.06m",
      "weightKg": 116,
      "ovr2k": 71
    },
    {
      "name": "贝内特·斯特茨",
      "englishName": "Bennett Stirtz",
      "pos": "PG",
      "secPos": "SG",
      "age": 22,
      "height": "1.93m",
      "weightKg": 86,
      "ovr2k": 70
    }
  ],
  "POR": [
    {
      "name": "达米安·利拉德",
      "englishName": "Damian Lillard",
      "pos": "PG",
      "age": 35,
      "height": "1.88m",
      "weightKg": 91,
      "ovr2k": 82
    },
    {
      "name": "斯库特·亨德森",
      "englishName": "Scoot Henderson",
      "pos": "PG",
      "secPos": "SG",
      "age": 22,
      "height": "1.91m",
      "weightKg": 94,
      "ovr2k": 79
    },
    {
      "name": "罗伯特·威廉姆斯三世",
      "englishName": "Robert Williams III",
      "pos": "C",
      "secPos": "PF",
      "age": 29,
      "height": "2.06m",
      "weightKg": 113,
      "ovr2k": 78
    },
    {
      "name": "维特·克雷伊奇",
      "englishName": "Vit Krejci",
      "pos": "SF",
      "secPos": "PG",
      "age": 26,
      "height": "2.03m",
      "weightKg": 88,
      "ovr2k": 74
    },
    {
      "name": "西迪·西索科",
      "englishName": "Sidy Cissoko",
      "pos": "SF",
      "secPos": "SG",
      "age": 22,
      "height": "1.98m",
      "weightKg": 100,
      "ovr2k": 73
    },
    {
      "name": "迈卡·波特",
      "englishName": "Micah Potter",
      "pos": "C",
      "secPos": "PF",
      "age": 28,
      "height": "2.06m",
      "weightKg": 112,
      "ovr2k": 72
    },
    {
      "name": "布兰登·卡尔森",
      "englishName": "Branden Carlson",
      "pos": "C",
      "age": 27,
      "height": "2.13m",
      "weightKg": 100,
      "ovr2k": 71
    }
  ],
  "UTA": [
    {
      "name": "以赛亚·科利尔",
      "englishName": "Isaiah Collier",
      "pos": "PG",
      "secPos": "SG",
      "age": 21,
      "height": "1.93m",
      "weightKg": 95,
      "ovr2k": 80
    },
    {
      "name": "布赖斯·森萨博",
      "englishName": "Brice Sensabaugh",
      "pos": "SF",
      "secPos": "SG",
      "age": 22,
      "height": "1.98m",
      "weightKg": 107,
      "ovr2k": 79
    },
    {
      "name": "艾斯·贝利",
      "englishName": "Ace Bailey",
      "pos": "SG",
      "secPos": "SF",
      "age": 19,
      "height": "2.06m",
      "weightKg": 91,
      "ovr2k": 79
    },
    {
      "name": "优素福·努尔基奇",
      "englishName": "Jusuf Nurkic",
      "pos": "C",
      "age": 31,
      "height": "2.11m",
      "weightKg": 132,
      "ovr2k": 76
    },
    {
      "name": "贾克森·海斯",
      "englishName": "Jaxson Hayes",
      "pos": "C",
      "secPos": "PF",
      "age": 26,
      "height": "2.13m",
      "weightKg": 100,
      "ovr2k": 76
    },
    {
      "name": "约什·奥科吉",
      "englishName": "Josh Okogie",
      "pos": "SG",
      "secPos": "SF",
      "age": 27,
      "height": "1.93m",
      "weightKg": 97,
      "ovr2k": 74
    },
    {
      "name": "斯维亚托斯拉夫·米哈伊柳克",
      "englishName": "Sviatoslav Mykhailiuk",
      "pos": "SG",
      "secPos": "SF",
      "age": 29,
      "height": "2.01m",
      "weightKg": 93,
      "ovr2k": 73
    }
  ],
  "GSW": [
    {
      "name": "吉·桑托斯",
      "englishName": "Gui Santos",
      "pos": "SF",
      "secPos": "PF",
      "age": 24,
      "height": "2.01m",
      "weightKg": 84,
      "ovr2k": 78
    },
    {
      "name": "艾尔·霍福德",
      "englishName": "Al Horford",
      "pos": "C",
      "secPos": "PF",
      "age": 39,
      "height": "2.03m",
      "weightKg": 109,
      "ovr2k": 77
    },
    {
      "name": "摩西·穆迪",
      "englishName": "Moses Moody",
      "pos": "SF",
      "secPos": "SG",
      "age": 24,
      "height": "1.96m",
      "weightKg": 96,
      "ovr2k": 76
    },
    {
      "name": "德安东尼·梅尔顿",
      "englishName": "De'Anthony Melton",
      "pos": "SG",
      "secPos": "PG",
      "age": 28,
      "height": "1.88m",
      "weightKg": 91,
      "ovr2k": 76
    },
    {
      "name": "布兰登·威廉姆斯",
      "englishName": "Brandon Williams",
      "pos": "PG",
      "secPos": "SG",
      "age": 26,
      "height": "1.85m",
      "weightKg": 86,
      "ovr2k": 76
    },
    {
      "name": "威尔·理查德",
      "englishName": "Will Richard",
      "pos": "SG",
      "secPos": "SF",
      "age": 23,
      "height": "1.91m",
      "weightKg": 93,
      "ovr2k": 74
    },
    {
      "name": "L.J.·克赖尔",
      "englishName": "L.J. Cryer",
      "pos": "PG",
      "age": 24,
      "height": "1.85m",
      "weightKg": 92,
      "ovr2k": 71
    }
  ],
  "LAC": [
    {
      "name": "八村塁",
      "englishName": "Rui Hachimura",
      "pos": "PF",
      "secPos": "SF",
      "age": 28,
      "height": "2.03m",
      "weightKg": 104,
      "ovr2k": 79
    },
    {
      "name": "小德里克·琼斯",
      "englishName": "Derrick Jones Jr.",
      "pos": "PF",
      "secPos": "SF",
      "age": 29,
      "height": "1.98m",
      "weightKg": 95,
      "ovr2k": 77
    },
    {
      "name": "克里斯·邓恩",
      "englishName": "Kris Dunn",
      "pos": "PG",
      "secPos": "SG",
      "age": 32,
      "height": "1.91m",
      "weightKg": 93,
      "ovr2k": 75
    },
    {
      "name": "基顿·瓦格勒",
      "englishName": "Keaton Wagler",
      "pos": "SG",
      "secPos": "PG",
      "age": 19,
      "height": "1.98m",
      "weightKg": 84,
      "ovr2k": 75
    },
    {
      "name": "乔丹·米勒",
      "englishName": "Jordan Miller",
      "pos": "SF",
      "secPos": "SG",
      "age": 26,
      "height": "1.96m",
      "weightKg": 88,
      "ovr2k": 74
    },
    {
      "name": "科比·桑德斯",
      "englishName": "Kobe Sanders",
      "pos": "PG",
      "secPos": "SF",
      "age": 24,
      "height": "2.03m",
      "weightKg": 94,
      "ovr2k": 74
    },
    {
      "name": "以赛亚·杰克逊",
      "englishName": "Isaiah Jackson",
      "pos": "C",
      "secPos": "PF",
      "age": 24,
      "height": "2.06m",
      "weightKg": 93,
      "ovr2k": 74
    }
  ],
  "LAL": [
    {
      "name": "昆廷·格兰姆斯",
      "englishName": "Quentin Grimes",
      "pos": "SG",
      "secPos": "SF",
      "age": 26,
      "height": "1.93m",
      "weightKg": 95,
      "ovr2k": 78
    },
    {
      "name": "贾里德·范德比尔特",
      "englishName": "Jarred Vanderbilt",
      "pos": "PF",
      "secPos": "C",
      "age": 27,
      "height": "2.03m",
      "weightKg": 97,
      "ovr2k": 76
    },
    {
      "name": "桑德罗·马穆凯拉什维利",
      "englishName": "Sandro Mamukelashvili",
      "pos": "PF",
      "secPos": "C",
      "age": 27,
      "height": "2.06m",
      "weightKg": 109,
      "ovr2k": 76
    },
    {
      "name": "齐亚尔·威廉姆斯",
      "englishName": "Ziaire Williams",
      "pos": "SF",
      "secPos": "SG",
      "age": 25,
      "height": "2.06m",
      "weightKg": 84,
      "ovr2k": 75
    },
    {
      "name": "道尔顿·克内克特",
      "englishName": "Dalton Knecht",
      "pos": "SF",
      "secPos": "SG",
      "age": 25,
      "height": "1.98m",
      "weightKg": 98,
      "ovr2k": 74
    },
    {
      "name": "杰登·哈迪",
      "englishName": "Jaden Hardy",
      "pos": "SG",
      "secPos": "PG",
      "age": 23,
      "height": "1.91m",
      "weightKg": 90,
      "ovr2k": 73
    },
    {
      "name": "卡梅隆·卡尔",
      "englishName": "Cameron Carr",
      "pos": "SG",
      "secPos": "SF",
      "age": 21,
      "height": "1.96m",
      "weightKg": 86,
      "ovr2k": 72
    }
  ],
  "PHX": [
    {
      "name": "科林·吉莱斯皮",
      "englishName": "Collin Gillespie",
      "pos": "PG",
      "age": 26,
      "height": "1.85m",
      "weightKg": 88,
      "ovr2k": 79
    },
    {
      "name": "马克·威廉姆斯",
      "englishName": "Mark Williams",
      "pos": "C",
      "age": 25,
      "height": "2.16m",
      "weightKg": 109,
      "ovr2k": 78
    },
    {
      "name": "乔丹·古德温",
      "englishName": "Jordan Goodwin",
      "pos": "PG",
      "secPos": "SG",
      "age": 27,
      "height": "1.91m",
      "weightKg": 98,
      "ovr2k": 75
    },
    {
      "name": "奥索·伊格达罗",
      "englishName": "Oso Ighodaro",
      "pos": "C",
      "secPos": "PF",
      "age": 23,
      "height": "2.11m",
      "weightKg": 107,
      "ovr2k": 75
    },
    {
      "name": "卢克·肯纳德",
      "englishName": "Luke Kennard",
      "pos": "SG",
      "secPos": "PG",
      "age": 29,
      "height": "1.96m",
      "weightKg": 93,
      "ovr2k": 75
    },
    {
      "name": "帕特·斯宾塞",
      "englishName": "Pat Spencer",
      "pos": "PG",
      "secPos": "SG",
      "age": 29,
      "height": "1.91m",
      "weightKg": 93,
      "ovr2k": 75
    },
    {
      "name": "瑞安·邓恩",
      "englishName": "Ryan Dunn",
      "pos": "PF",
      "secPos": "SF",
      "age": 23,
      "height": "2.01m",
      "weightKg": 98,
      "ovr2k": 74
    }
  ],
  "SAC": [
    {
      "name": "马克西姆·雷诺",
      "englishName": "Maxime Raynaud",
      "pos": "C",
      "age": 23,
      "height": "2.16m",
      "weightKg": 113,
      "ovr2k": 79
    },
    {
      "name": "本·西蒙斯",
      "englishName": "Ben Simmons",
      "pos": "PG",
      "secPos": "C",
      "age": 29,
      "height": "2.08m",
      "weightKg": 109,
      "ovr2k": 77
    },
    {
      "name": "普雷舍斯·阿丘瓦",
      "englishName": "Precious Achiuwa",
      "pos": "PF",
      "secPos": "C",
      "age": 26,
      "height": "2.03m",
      "weightKg": 102,
      "ovr2k": 76
    },
    {
      "name": "尼克·克利福德",
      "englishName": "Nique Clifford",
      "pos": "SF",
      "secPos": "SG",
      "age": 24,
      "height": "1.96m",
      "weightKg": 79,
      "ovr2k": 75
    },
    {
      "name": "迪伦·卡德维尔",
      "englishName": "Dylan Cardwell",
      "pos": "C",
      "secPos": "PF",
      "age": 24,
      "height": "2.08m",
      "weightKg": 116,
      "ovr2k": 74
    },
    {
      "name": "达昆·普洛登",
      "englishName": "Daeqwon Plowden",
      "pos": "SF",
      "secPos": "SG",
      "age": 27,
      "height": "1.93m",
      "weightKg": 98,
      "ovr2k": 71
    }
  ],
  "DAL": [
    {
      "name": "德雷克·莱夫利",
      "englishName": "Dereck Lively II",
      "pos": "C",
      "age": 22,
      "height": "2.16m",
      "weightKg": 104,
      "ovr2k": 79
    },
    {
      "name": "纳吉·马歇尔",
      "englishName": "Naji Marshall",
      "pos": "SF",
      "secPos": "PG",
      "age": 28,
      "height": "1.98m",
      "weightKg": 100,
      "ovr2k": 79
    },
    {
      "name": "桑蒂·阿尔达马",
      "englishName": "Santi Aldama",
      "pos": "PF",
      "secPos": "C",
      "age": 25,
      "height": "2.13m",
      "weightKg": 98,
      "ovr2k": 78
    },
    {
      "name": "马库斯·萨瑟",
      "englishName": "Marcus Sasser",
      "pos": "PG",
      "secPos": "SG",
      "age": 25,
      "height": "1.85m",
      "weightKg": 88,
      "ovr2k": 74
    },
    {
      "name": "莫雷兹·约翰逊",
      "englishName": "Morez Johnson Jr.",
      "pos": "PF",
      "secPos": "C",
      "age": 20,
      "height": "2.06m",
      "weightKg": 113,
      "ovr2k": 73
    },
    {
      "name": "凯莱布·马丁",
      "englishName": "Caleb Martin",
      "pos": "PF",
      "secPos": "SF",
      "age": 30,
      "height": "1.96m",
      "weightKg": 93,
      "ovr2k": 72
    },
    {
      "name": "穆萨·西塞",
      "englishName": "Moussa Cisse",
      "pos": "C",
      "age": 23,
      "height": "2.11m",
      "weightKg": 100,
      "ovr2k": 71
    }
  ],
  "HOU": [
    {
      "name": "马库斯·斯马特",
      "englishName": "Marcus Smart",
      "pos": "SF",
      "secPos": "SG",
      "age": 32,
      "height": "1.91m",
      "weightKg": 100,
      "ovr2k": 79
    },
    {
      "name": "塔里·伊森",
      "englishName": "Tari Eason",
      "pos": "SF",
      "secPos": "SG",
      "age": 25,
      "height": "2.03m",
      "weightKg": 98,
      "ovr2k": 78
    },
    {
      "name": "史蒂文·亚当斯",
      "englishName": "Steven Adams",
      "pos": "C",
      "age": 32,
      "height": "2.11m",
      "weightKg": 120,
      "ovr2k": 74
    },
    {
      "name": "博格丹·博格达诺维奇",
      "englishName": "Bogdan Bogdanovic",
      "pos": "SG",
      "secPos": "SF",
      "age": 33,
      "height": "1.96m",
      "weightKg": 102,
      "ovr2k": 73
    },
    {
      "name": "杰肖恩·泰特",
      "englishName": "Jae'Sean Tate",
      "pos": "SF",
      "secPos": "PF",
      "age": 30,
      "height": "1.93m",
      "weightKg": 104,
      "ovr2k": 72
    },
    {
      "name": "奥斯卡·齐布韦",
      "englishName": "Oscar Tshiebwe",
      "pos": "C",
      "secPos": "PF",
      "age": 26,
      "height": "2.03m",
      "weightKg": 116,
      "ovr2k": 71
    },
    {
      "name": "朱利安·菲利普斯",
      "englishName": "Julian Phillips",
      "pos": "SF",
      "secPos": "PF",
      "age": 22,
      "height": "1.98m",
      "weightKg": 90,
      "ovr2k": 71
    }
  ],
  "MEM": [
    {
      "name": "塞德里克·科沃德",
      "englishName": "Cedric Coward",
      "pos": "SG",
      "secPos": "SF",
      "age": 22,
      "height": "1.96m",
      "weightKg": 93,
      "ovr2k": 80
    },
    {
      "name": "泰·杰罗姆",
      "englishName": "Ty Jerome",
      "pos": "PG",
      "secPos": "SG",
      "age": 28,
      "height": "1.96m",
      "weightKg": 88,
      "ovr2k": 80
    },
    {
      "name": "G.G.·杰克逊",
      "englishName": "G.G. Jackson",
      "pos": "PF",
      "secPos": "SF",
      "age": 21,
      "height": "2.06m",
      "weightKg": 95,
      "ovr2k": 77
    },
    {
      "name": "以赛亚·斯图尔特",
      "englishName": "Isaiah Stewart",
      "pos": "C",
      "secPos": "PF",
      "age": 25,
      "height": "2.03m",
      "weightKg": 113,
      "ovr2k": 77
    },
    {
      "name": "卡姆·斯宾塞",
      "englishName": "Cam Spencer",
      "pos": "SG",
      "secPos": "PG",
      "age": 26,
      "height": "1.91m",
      "weightKg": 93,
      "ovr2k": 76
    },
    {
      "name": "小斯科蒂·皮蓬",
      "englishName": "Scotty Pippen Jr.",
      "pos": "PG",
      "secPos": "SG",
      "age": 25,
      "height": "1.85m",
      "weightKg": 77,
      "ovr2k": 75
    },
    {
      "name": "奥利维耶-马克桑斯·普罗斯珀",
      "englishName": "Olivier-Maxence Prosper",
      "pos": "C",
      "secPos": "PF",
      "age": 23,
      "height": "2.01m",
      "weightKg": 104,
      "ovr2k": 75
    }
  ],
  "NOP": [
    {
      "name": "萨迪克·贝",
      "englishName": "Saddiq Bey",
      "pos": "SF",
      "secPos": "PF",
      "age": 27,
      "height": "2.03m",
      "weightKg": 98,
      "ovr2k": 80
    },
    {
      "name": "杰里迈亚·费尔斯",
      "englishName": "Jeremiah Fears",
      "pos": "PG",
      "secPos": "SG",
      "age": 19,
      "height": "1.91m",
      "weightKg": 86,
      "ovr2k": 79
    },
    {
      "name": "德里克·奎因",
      "englishName": "Derik Queen",
      "pos": "PF",
      "secPos": "C",
      "age": 21,
      "height": "2.06m",
      "weightKg": 113,
      "ovr2k": 79
    },
    {
      "name": "乔丹·普尔",
      "englishName": "Jordan Poole",
      "pos": "SG",
      "secPos": "PG",
      "age": 27,
      "height": "1.93m",
      "weightKg": 88,
      "ovr2k": 74
    },
    {
      "name": "卡洛·马特科维奇",
      "englishName": "Karlo Matkovic",
      "pos": "PF",
      "secPos": "C",
      "age": 25,
      "height": "2.08m",
      "weightKg": 105,
      "ovr2k": 74
    },
    {
      "name": "德安德烈·乔丹",
      "englishName": "DeAndre Jordan",
      "pos": "C",
      "age": 37,
      "height": "2.11m",
      "weightKg": 120,
      "ovr2k": 74
    },
    {
      "name": "布莱斯·麦高恩斯",
      "englishName": "Bryce McGowens",
      "pos": "SF",
      "secPos": "SG",
      "age": 23,
      "height": "1.98m",
      "weightKg": 86,
      "ovr2k": 73
    }
  ],
  "SAS": [
    {
      "name": "迪伦·哈珀",
      "englishName": "Dylan Harper",
      "pos": "PG",
      "secPos": "SG",
      "age": 20,
      "height": "1.96m",
      "weightKg": 98,
      "ovr2k": 82
    },
    {
      "name": "托拜厄斯·哈里斯",
      "englishName": "Tobias Harris",
      "pos": "PF",
      "secPos": "SF",
      "age": 33,
      "height": "2.03m",
      "weightKg": 103,
      "ovr2k": 81
    },
    {
      "name": "凯尔登·约翰逊",
      "englishName": "Keldon Johnson",
      "pos": "SG",
      "secPos": "SF",
      "age": 26,
      "height": "1.98m",
      "weightKg": 100,
      "ovr2k": 79
    },
    {
      "name": "哈里森·巴恩斯",
      "englishName": "Harrison Barnes",
      "pos": "PF",
      "secPos": "SF",
      "age": 34,
      "height": "2.01m",
      "weightKg": 134,
      "ovr2k": 76
    },
    {
      "name": "卢克·科内特",
      "englishName": "Luke Kornet",
      "pos": "C",
      "age": 30,
      "height": "2.16m",
      "weightKg": 113,
      "ovr2k": 76
    },
    {
      "name": "卡特·布莱恩特",
      "englishName": "Carter Bryant",
      "pos": "SF",
      "secPos": "PF",
      "age": 20,
      "height": "1.98m",
      "weightKg": 100,
      "ovr2k": 76
    }
  ]
};
