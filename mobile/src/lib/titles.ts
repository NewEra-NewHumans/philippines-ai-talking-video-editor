// 移动端移植：源自桌面版 src/lib/titles.ts（328 条标题库 + 16 种花字样式 + canvas 绘制，纯逻辑未改）。
/**
 * v0.7.0 功能4「标题库」核心模块。
 *
 * 参考菲律宾语宗教短视频标题花字的通用样式特征（多行粗描边字、
 * 关键词黄/红高亮、横幅/缎带底、云光/火焰/圣经装饰），但全部文案
 * 模板与绘制均为自创，不复制任何参考图原句或素材；装饰只用纯
 * canvas 图形绘制（无外部图片/字体素材），本地运行、零联网。
 *
 * 组成：
 * - TITLE_TYPES   7 种标题句式（疑问/数字/警告/应许/见证/命令/经文）
 * - TITLE_STYLES  花字样式模板（横幅/缎带/云光/火焰/圣经/光芒/简约）
 * - TITLE_LIBRARY 海量文案库：分类句式模板 × 主题词组合生成，
 *                 含 {topic} 占位句与完整句混合，可 searchTitles 搜索
 * - generateTitlesFromText 本地规则从转写文案生成候选标题（无 AI 调用）
 * - splitTitleLines / titleTokens 均衡断行与关键词高亮判定
 * - drawTitle     canvas 绘制装饰底 + 多行描边字 + 高亮词异色
 */

/* ---------------- 标题句式类型 ---------------- */

export type TitleType =
  | 'question' | 'number' | 'warning' | 'promise'
  | 'testimony' | 'command' | 'verse';

export interface TitleTypeInfo { id: TitleType; labelZh: string; labelEn: string; labelFil: string }

export const TITLE_TYPES: TitleTypeInfo[] = [
  { id: 'question', labelZh: '疑问式', labelEn: 'Question', labelFil: 'Tanong' },
  { id: 'number', labelZh: '数字式', labelEn: 'Number List', labelFil: 'Listahan ng Bilang' },
  { id: 'warning', labelZh: '警告式', labelEn: 'Warning', labelFil: 'Babala' },
  { id: 'promise', labelZh: '应许式', labelEn: 'Promise', labelFil: 'Pangako' },
  { id: 'testimony', labelZh: '见证式', labelEn: 'Testimony', labelFil: 'Patotoo' },
  { id: 'command', labelZh: '命令式', labelEn: 'Call to Action', labelFil: 'Panawagan' },
  { id: 'verse', labelZh: '经文式', labelEn: 'Verse', labelFil: 'Talata' },
];

const TITLE_TYPE_IDS = new Set<string>(TITLE_TYPES.map(t => t.id));

/* ---------------- 花字样式模板 ---------------- */

export type TitleDecoration =
  | 'banner' | 'ribbon' | 'cloud' | 'flame' | 'bible' | 'rays' | 'plain';

export interface TitleStyle {
  id: string;
  nameZh: string;
  nameEn: string;
  nameFil: string;
  category: string;
  decoration: TitleDecoration;
  textColor: string;
  highlightColor: string;
  accentColor: string;
  strokeColor: string;
  bannerColor: string;
  fontWeight: number;
}

export const TITLE_STYLES: TitleStyle[] = [
  { id: 'blue-banner-yellow', nameZh: '蓝横幅黄字', nameEn: 'Blue Banner Yellow', nameFil: 'Asul na Banner Dilaw', category: '横幅', decoration: 'banner', textColor: '#ffe600', highlightColor: '#ff3b30', accentColor: '#ffffff', strokeColor: '#0b2a5b', bannerColor: '#1565c0', fontWeight: 900 },
  { id: 'red-ribbon-white', nameZh: '红缎带白字', nameEn: 'Red Ribbon White', nameFil: 'Pulang Ribbon Puti', category: '缎带', decoration: 'ribbon', textColor: '#ffffff', highlightColor: '#ffe600', accentColor: '#ffd54f', strokeColor: '#7f0000', bannerColor: '#c62828', fontWeight: 900 },
  { id: 'cloud-gold', nameZh: '云光金字', nameEn: 'Cloud Light Gold', nameFil: 'Ulap Liwanag Ginto', category: '云光', decoration: 'cloud', textColor: '#ffffff', highlightColor: '#ffd700', accentColor: '#fff9c4', strokeColor: '#01579b', bannerColor: '#29b6f6', fontWeight: 900 },
  { id: 'flame-warning', nameZh: '火焰警示', nameEn: 'Flame Warning', nameFil: 'Apoy Babala', category: '火焰', decoration: 'flame', textColor: '#ffffff', highlightColor: '#ffe600', accentColor: '#ff9800', strokeColor: '#4a0000', bannerColor: '#b71c1c', fontWeight: 900 },
  { id: 'bible-solemn', nameZh: '圣经庄重', nameEn: 'Bible Solemn', nameFil: 'Bibliya Mataimtim', category: '圣经', decoration: 'bible', textColor: '#fffde7', highlightColor: '#ffd54f', accentColor: '#d7ccc8', strokeColor: '#3e2723', bannerColor: '#5d4037', fontWeight: 800 },
  { id: 'pink-card', nameZh: '粉色卡片', nameEn: 'Pink Card', nameFil: 'Pink na Card', category: '卡片', decoration: 'banner', textColor: '#880e4f', highlightColor: '#d81b60', accentColor: '#f48fb1', strokeColor: '#ffffff', bannerColor: '#fce4ec', fontWeight: 800 },
  { id: 'rays-glory', nameZh: '光芒荣耀', nameEn: 'Rays of Glory', nameFil: 'Sinag ng Kaluwalhatian', category: '光芒', decoration: 'rays', textColor: '#ffffff', highlightColor: '#ffe600', accentColor: '#fff59d', strokeColor: '#e65100', bannerColor: '#fb8c00', fontWeight: 900 },
  { id: 'purple-banner', nameZh: '紫横幅白字', nameEn: 'Purple Banner', nameFil: 'Lilang Banner', category: '横幅', decoration: 'banner', textColor: '#ffffff', highlightColor: '#ffeb3b', accentColor: '#ce93d8', strokeColor: '#311b92', bannerColor: '#6a1b9a', fontWeight: 900 },
  { id: 'green-ribbon', nameZh: '绿缎带黄字', nameEn: 'Green Ribbon', nameFil: 'Berdeng Ribbon', category: '缎带', decoration: 'ribbon', textColor: '#fffde7', highlightColor: '#ffee58', accentColor: '#a5d6a7', strokeColor: '#1b5e20', bannerColor: '#2e7d32', fontWeight: 900 },
  { id: 'plain-white-bold', nameZh: '简约白粗字', nameEn: 'Plain White Bold', nameFil: 'Simpleng Puti Bold', category: '简约', decoration: 'plain', textColor: '#ffffff', highlightColor: '#ffe600', accentColor: '#ff5252', strokeColor: '#000000', bannerColor: '#000000', fontWeight: 900 },
  { id: 'plain-yellow-black', nameZh: '黄字黑边', nameEn: 'Yellow Black Outline', nameFil: 'Dilaw Itim Outline', category: '简约', decoration: 'plain', textColor: '#ffe600', highlightColor: '#ff1744', accentColor: '#ffffff', strokeColor: '#000000', bannerColor: '#000000', fontWeight: 900 },
  { id: 'cloud-white', nameZh: '云光白字', nameEn: 'Cloud White', nameFil: 'Ulap Puti', category: '云光', decoration: 'cloud', textColor: '#ffffff', highlightColor: '#ffeb3b', accentColor: '#b3e5fc', strokeColor: '#0277bd', bannerColor: '#81d4fa', fontWeight: 900 },
  { id: 'flame-orange', nameZh: '火焰橙字', nameEn: 'Flame Orange', nameFil: 'Apoy Kahel', category: '火焰', decoration: 'flame', textColor: '#fff3e0', highlightColor: '#ffea00', accentColor: '#ff6d00', strokeColor: '#bf360c', bannerColor: '#e65100', fontWeight: 900 },
  { id: 'bible-gold', nameZh: '圣经金边', nameEn: 'Bible Gold Edge', nameFil: 'Bibliya Gintong Gilid', category: '圣经', decoration: 'bible', textColor: '#ffe082', highlightColor: '#ffffff', accentColor: '#ffca28', strokeColor: '#4e342e', bannerColor: '#4e342e', fontWeight: 800 },
  { id: 'pink-ribbon', nameZh: '粉缎带白字', nameEn: 'Pink Ribbon', nameFil: 'Pink na Ribbon', category: '缎带', decoration: 'ribbon', textColor: '#ffffff', highlightColor: '#fff176', accentColor: '#f8bbd0', strokeColor: '#880e4f', bannerColor: '#ec407a', fontWeight: 900 },
  { id: 'teal-banner', nameZh: '青横幅黄字', nameEn: 'Teal Banner Yellow', nameFil: 'Teal Banner Dilaw', category: '横幅', decoration: 'banner', textColor: '#ffff8d', highlightColor: '#ff5252', accentColor: '#80cbc4', strokeColor: '#004d40', bannerColor: '#00897b', fontWeight: 900 },
];

/* ---------------- 海量文案库（句式 × 主题词组合） ---------------- */

export interface TitleLibraryItem {
  id: string;
  text: string;
  category: string;
  type: TitleType;
}

interface CategoryDef {
  category: string;
  slug: string;
  /** 主题词（名词短语，可直接替换 {topic}） */
  topics: string[];
  /** 含 {topic} 占位的句式模板 */
  templates: { text: string; type: TitleType }[];
  /** 完整句（无占位，可直接使用） */
  complete: { text: string; type: TitleType }[];
}

// 全部自创菲律宾语（Tagalog）标题句式，不抄任何参考图原句。
const CATEGORY_DEFS: CategoryDef[] = [
  {
    category: '祷告', slug: 'prayer',
    topics: ['iyong pamilya', 'iyong kalusugan', 'iyong mga anak', 'iyong hanapbuhay', 'iyong kinabukasan', 'iyong puso'],
    templates: [
      { text: 'Paano Manalangin para sa {topic}?', type: 'question' },
      { text: '3 Paraan ng Panalangin para sa {topic}', type: 'number' },
      { text: 'Ipanalangin Mo ang {topic} Araw-araw!', type: 'command' },
      { text: 'Ang Diyos ay Nakikinig sa Panalangin para sa {topic}', type: 'promise' },
      { text: 'Huwag Tumigil sa Panalangin para sa {topic}', type: 'warning' },
    ],
    complete: [
      { text: 'Bakit Parang Hindi Sinagot ang Panalangin Mo?', type: 'question' },
      { text: '5 Minutong Panalangin sa Umaga', type: 'number' },
      { text: 'Manalangin Bago Ka Matulog Ngayong Gabi', type: 'command' },
      { text: 'Ang Panalangin ay Lakas ng Mananampalataya', type: 'promise' },
      { text: 'Paano Ako Natutong Manalangin nang Tapat', type: 'testimony' },
      { text: 'Huwag Manalangin nang Nagmamadali', type: 'warning' },
    ],
  },
  {
    category: '信心', slug: 'faith',
    topics: ['gitna ng pagsubok', 'panahon ng paghihintay', 'oras ng takot', 'araw ng panghihina', 'gitna ng bagyo', 'panahon ng kawalan'],
    templates: [
      { text: 'Paano Manatiling Matatag sa {topic}?', type: 'question' },
      { text: '4 na Paalala ng Pananampalataya sa {topic}', type: 'number' },
      { text: 'Huwag Mawalan ng Pag-asa sa {topic}', type: 'warning' },
      { text: 'Ang Diyos ay Kasama Mo sa {topic}', type: 'promise' },
      { text: 'Magtiwala sa Panginoon sa {topic}!', type: 'command' },
    ],
    complete: [
      { text: 'Ano ang Tunay na Pananampalataya?', type: 'question' },
      { text: '3 Hakbang para Lumakas ang Iyong Pananampalataya', type: 'number' },
      { text: 'Kahit Mahina Ka, Malakas ang Diyos', type: 'promise' },
      { text: 'Huwag Hayaang Patayin ng Takot ang Pananampalataya Mo', type: 'warning' },
      { text: 'Ganito Ko Natutunang Magtiwala sa Diyos', type: 'testimony' },
      { text: 'Manampalataya Ka, Kahit Hindi Mo Pa Nakikita', type: 'command' },
    ],
  },
  {
    category: '苦难安慰', slug: 'comfort',
    topics: ['iyong pagdadalamhati', 'iyong karamdaman', 'iyong pag-iisa', 'iyong kabiguan', 'iyong pagod', 'iyong mga luha'],
    templates: [
      { text: 'May Pag-asa Pa ba sa {topic}?', type: 'question' },
      { text: '3 Salita ng Kaaliwan sa {topic}', type: 'number' },
      { text: 'Hindi Ka Nag-iisa sa {topic}', type: 'promise' },
      { text: 'Huwag Sumuko sa Gitna ng {topic}', type: 'warning' },
      { text: 'Lumapit kay Jesus sa {topic}', type: 'command' },
    ],
    complete: [
      { text: 'Bakit Hinahayaan ng Diyos ang Pagdurusa?', type: 'question' },
      { text: 'Kapag Wala Ka Nang Lakas, Siya ang Lakas Mo', type: 'promise' },
      { text: 'Umiyak Ka Man, Nakikita Ka ng Diyos', type: 'promise' },
      { text: '5 Paalala Kapag Gusto Mo Nang Sumuko', type: 'number' },
      { text: 'Paano Ako Inaliw ng Diyos sa Pinakamadilim Kong Araw', type: 'testimony' },
      { text: 'Huwag Mong Sarilinin ang Iyong Sakit', type: 'warning' },
    ],
  },
  {
    category: '家庭', slug: 'family',
    topics: ['iyong asawa', 'iyong mga anak', 'iyong mga magulang', 'iyong tahanan', 'iyong kapatid', 'iyong buong pamilya'],
    templates: [
      { text: 'Paano Pagpalain ang {topic}?', type: 'question' },
      { text: '3 Panalangin para sa {topic}', type: 'number' },
      { text: 'Ipanalangin Mo ang {topic} Ngayon', type: 'command' },
      { text: 'Ang Diyos ang Mag-iingat sa {topic}', type: 'promise' },
      { text: 'Huwag Pabayaang Masira ang {topic}', type: 'warning' },
    ],
    complete: [
      { text: 'Paano Maging Matatag ang Isang Pamilyang Kristiyano?', type: 'question' },
      { text: '5 Gawi ng Pamilyang Sama-samang Nananalangin', type: 'number' },
      { text: 'Ang Tahanan na May Diyos ay May Kapayapaan', type: 'promise' },
      { text: 'Turuan ang Iyong mga Anak na Magmahal sa Diyos', type: 'command' },
      { text: 'Ganito Binago ng Diyos ang Aming Pamilya', type: 'testimony' },
      { text: 'Huwag Hayaang Lumayo ang Puso ng Iyong Anak', type: 'warning' },
    ],
  },
  {
    category: '感恩', slug: 'gratitude',
    topics: ['bagong umaga', 'biyayang natanggap mo', 'iyong kalusugan', 'iyong pamilya', 'simpleng pagkain sa mesa', 'panibagong pagkakataon'],
    templates: [
      { text: 'Bakit Dapat Magpasalamat sa {topic}?', type: 'question' },
      { text: '3 Dahilan para Magpasalamat sa {topic}', type: 'number' },
      { text: 'Magpasalamat Ka sa Diyos sa {topic}!', type: 'command' },
      { text: 'Ang {topic} ay Biyaya mula sa Diyos', type: 'promise' },
      { text: 'Huwag Kalimutan ang {topic}', type: 'warning' },
    ],
    complete: [
      { text: 'Salamat, Panginoon, sa Panibagong Araw', type: 'promise' },
      { text: '7 Bagay na Dapat Ipagsalamat Araw-araw', type: 'number' },
      { text: 'Paano Maging Mapagpasalamat Kahit Kaunti ang Meron Ka?', type: 'question' },
      { text: 'Ang Pusong Mapagpasalamat ay Pusong Masaya', type: 'promise' },
      { text: 'Natuto Akong Magpasalamat sa Gitna ng Kahirapan', type: 'testimony' },
      { text: 'Huwag Magreklamo, Magpasalamat Ka', type: 'command' },
    ],
  },
  {
    category: '警告悔改', slug: 'repentance',
    topics: ['kasalanan', 'galit', 'inggit', 'kasinungalingan', 'pagmamataas', 'bisyo'],
    templates: [
      { text: 'Bakit Mapanganib ang {topic}?', type: 'question' },
      { text: '3 Babala tungkol sa {topic}', type: 'number' },
      { text: 'Lumayo Ka sa {topic}!', type: 'command' },
      { text: 'Huwag Hayaang Wasakin Ka ng {topic}', type: 'warning' },
      { text: 'May Kapatawaran pa mula sa {topic}', type: 'promise' },
    ],
    complete: [
      { text: 'Handa Ka Na Bang Magsisi nang Totoo?', type: 'question' },
      { text: 'Huwag Mong Ipagpabukas ang Pagsisisi', type: 'warning' },
      { text: '5 Senyales na Lumalayo Ka na sa Diyos', type: 'number' },
      { text: 'Bumalik Ka kay Jesus Habang May Panahon Pa', type: 'command' },
      { text: 'Paano Ako Pinalaya ng Diyos sa Aking Bisyo', type: 'testimony' },
      { text: 'Ang Tunay na Pagsisisi ay May Pagbabago', type: 'verse' },
    ],
  },
  {
    category: '应许祝福', slug: 'promise',
    topics: ['iyong kinabukasan', 'iyong kalusugan', 'iyong hanapbuhay', 'iyong pamilya', 'iyong mga pangarap', 'iyong paglalakbay'],
    templates: [
      { text: 'Ano ang Pangako ng Diyos sa {topic}?', type: 'question' },
      { text: '3 Pangako ng Diyos para sa {topic}', type: 'number' },
      { text: 'Ang Diyos ang Magpapala sa {topic}', type: 'promise' },
      { text: 'Huwag Matakot para sa {topic}', type: 'warning' },
      { text: 'Itiwala Mo kay Jesus ang {topic}', type: 'command' },
    ],
    complete: [
      { text: 'Ang Pangako ng Diyos ay Hindi Nabibigo', type: 'promise' },
      { text: '5 Pagpapalang Darating sa Taong Naghihintay', type: 'number' },
      { text: 'Bakit Hindi Ka Pa Pinagpapala?', type: 'question' },
      { text: 'Pagpapalain Ka ng Diyos sa Tamang Panahon', type: 'promise' },
      { text: 'Ganito Dumating ang Pagpapala sa Buhay Ko', type: 'testimony' },
      { text: 'Huwag Mong Ikumpara ang Pagpapala Mo sa Iba', type: 'warning' },
    ],
  },
  {
    category: '圣经真理', slug: 'bible',
    topics: ['pananampalataya', 'pag-ibig', 'kapatawaran', 'kaligtasan', 'panalangin', 'kabanalan'],
    templates: [
      { text: 'Ano ang Sinasabi ng Biblia tungkol sa {topic}?', type: 'question' },
      { text: '3 Talata tungkol sa {topic} na Dapat Mong Malaman', type: 'number' },
      { text: 'Ang Katotohanan ng Biblia tungkol sa {topic}', type: 'verse' },
      { text: 'Basahin Mo ang Biblia tungkol sa {topic}', type: 'command' },
      { text: 'Huwag Malinlang tungkol sa {topic}', type: 'warning' },
    ],
    complete: [
      { text: 'Bakit Kailangang Basahin ang Biblia Araw-araw?', type: 'question' },
      { text: '5 Talatang Magpapalakas sa Iyo Ngayong Linggo', type: 'number' },
      { text: 'Ang Salita ng Diyos ay Ilaw sa Iyong Landas', type: 'verse' },
      { text: 'Unawain Mo ang Biblia nang Paunti-unti', type: 'command' },
      { text: 'Binago ng Isang Talata ang Buhay Ko', type: 'testimony' },
      { text: 'Huwag Basta Maniwala, Suriin Mo sa Biblia', type: 'warning' },
    ],
  },
];

export const TITLE_CATEGORIES: string[] = CATEGORY_DEFS.map(d => d.category);
/** Trilingual display labels for the (Chinese-keyed) title categories. */
export const TITLE_CATEGORY_LABELS: Record<string, { en: string; fil: string }> = {
  '祷告': { en: 'Prayer', fil: 'Panalangin' },
  '信心': { en: 'Faith', fil: 'Pananampalataya' },
  '苦难安慰': { en: 'Comfort in Suffering', fil: 'Aliw sa Pagdurusa' },
  '家庭': { en: 'Family', fil: 'Pamilya' },
  '感恩': { en: 'Gratitude', fil: 'Pasasalamat' },
  '警告悔改': { en: 'Warning & Repentance', fil: 'Babala at Pagsisisi' },
  '应许祝福': { en: 'Promise & Blessing', fil: 'Pangako at Pagpapala' },
  '圣经真理': { en: 'Bible Truth', fil: 'Katotohanan ng Bibliya' },
};
export function titleCategoryLabel(category: string, lang: 'zh-CN' | 'en' | 'fil'): string {
  if (lang === 'zh-CN') return category;
  const l = TITLE_CATEGORY_LABELS[category];
  return l ? (lang === 'fil' ? l.fil : l.en) : category;
}


/**
 * 文案库：每分类 5 条 {topic} 占位句式 + 5 句式 × 6 主题词 = 30 条
 * 已填充句 + 6 条完整句 = 41 条，8 分类共 328 条。
 * {topic} 占位条目用 fillTitleTopic 替换主题词后使用，其余可直接用。
 */
export const TITLE_LIBRARY: TitleLibraryItem[] = CATEGORY_DEFS.flatMap(def => {
  const items: TitleLibraryItem[] = [];
  let n = 0;
  const nextId = () => `${def.slug}-${String(++n).padStart(3, '0')}`;
  for (const tpl of def.templates)
    items.push({ id: nextId(), text: tpl.text, category: def.category, type: tpl.type });
  for (const tpl of def.templates)
    for (const topic of def.topics)
      items.push({ id: nextId(), text: tpl.text.replace('{topic}', topic), category: def.category, type: tpl.type });
  for (const c of def.complete)
    items.push({ id: nextId(), text: c.text, category: def.category, type: c.type });
  return items;
});

/** 把 {topic} 占位替换为具体主题词；无占位时原样返回。 */
export function fillTitleTopic(text: string, topic: string): string {
  return text.split('{topic}').join(topic.trim());
}

/**
 * 搜索文案库：query 按空格分词，全部词须命中（标题文案 / 分类 /
 * 句式中文名 / 英文名 / type id，不分大小写）；category 可选精确过滤。
 * query 为空时返回该分类（或全部）条目。
 */
export function searchTitles(query: string, category?: string): TitleLibraryItem[] {
  const terms = (query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  return TITLE_LIBRARY.filter(item => {
    if (category && item.category !== category) return false;
    if (!terms.length) return true;
    const typeInfo = TITLE_TYPES.find(t => t.id === item.type);
    const haystack = `${item.text} ${item.category} ${item.type} ${typeInfo?.labelZh ?? ''} ${typeInfo?.labelEn ?? ''}`.toLowerCase();
    return terms.every(term => haystack.includes(term));
  });
}

/* ---------------- 关键词高亮判定 ---------------- */

const EMPHASIS_WORDS = new Set([
  // 神名 / 圣经
  'diyos', 'panginoon', 'jesus', 'kristo', 'biblia', 'espiritu', 'santo',
  // 核心信仰词
  'panalangin', 'manalangin', 'ipanalangin', 'pananampalataya', 'manampalataya',
  'pagpapala', 'pagpapalain', 'kaligtasan', 'pagsisisi', 'magsisi',
  'kapatawaran', 'pag-asa', 'pag-ibig', 'mahal', 'amen', 'hallelujah', 'aleluya',
  // 感叹 / 呼吁词
  'huwag', 'ngayon', 'agad', 'tandaan', 'makinig', 'lumapit', 'bumalik',
  // 数字词（Tagalog）
  'isa', 'dalawa', 'tatlo', 'apat', 'lima', 'anim', 'pito', 'walo', 'siyam', 'sampu',
]);

function cleanWord(word: string): string {
  return word.toLowerCase().replace(/^[^\p{L}\p{N}-]+|[^\p{L}\p{N}-]+$/gu, '');
}

export interface TitleToken { word: string; emphasis: boolean }

/**
 * 把标题拆成词并判定高亮：Diyos/Panginoon/Jesus/Biblia 等神名与核心
 * 信仰词、数字（阿拉伯数字或 Tagalog 数字词）、感叹词（Huwag/Ngayon
 * 或带 ! 的词）、全大写词（≥3 字母）为 emphasis。
 */
export function titleTokens(text: string): TitleToken[] {
  return (text ?? '').split(/\s+/).filter(Boolean).map(word => {
    const clean = cleanWord(word);
    const emphasis =
      EMPHASIS_WORDS.has(clean) ||
      /\d/.test(word) ||
      word.includes('!') || word.includes('！') ||
      (/^[A-Z]{3,}[.!?]?$/.test(word));
    return { word, emphasis };
  });
}

/* ---------------- 均衡断行 ---------------- */

/**
 * 均衡断行：不拆词，每行尽量 ≤ maxChars 且各行长度接近；
 * 单个超长词独占一行（不拆）；关键词尽量不落单成行。
 * 用 DP 最小化「行长偏离均衡目标」的平方和 + 落单惩罚 + 超宽惩罚。
 */
export function splitTitleLines(text: string, maxChars = 18): string[] {
  const words = (text ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const limit = Math.max(1, Math.floor(maxChars) || 18);
  const whole = words.join(' ');
  if (whole.length <= limit) return [whole];

  const n = words.length;
  const lineLen = (i: number, j: number) => // words[i..j)
    words.slice(i, j).join(' ').length;
  const target = Math.min(limit, Math.ceil(whole.length / Math.ceil(whole.length / limit)));

  // dp[i] = 从第 i 个词开始的最优代价；next[i] = 下一行起始词下标
  const dp = new Array<number>(n + 1).fill(Infinity);
  const next = new Array<number>(n + 1).fill(n);
  dp[n] = 0;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = i + 1; j <= n; j++) {
      const len = lineLen(i, j);
      const single = j - i === 1;
      if (len > limit && !single) break; // 再加词只会更长
      let cost = (target - len) * (target - len);
      if (len > limit) cost += (len - limit) * (len - limit) * 20; // 超宽重罚（单长词除外不了）
      if (single && n > 2 && len < limit) {
        // 落单惩罚；关键词落单罚得更重，尽量与相邻词同行
        cost += limit * limit * (titleTokens(words[i])[0]?.emphasis ? 1.2 : 0.6);
      }
      if (j === n) cost *= 0.5; // 末行略短可接受
      const total = cost + dp[j];
      if (total < dp[i]) { dp[i] = total; next[i] = j; }
    }
  }
  const lines: string[] = [];
  for (let i = 0; i < n; i = next[i]) lines.push(words.slice(i, next[i]).join(' '));
  return lines;
}

/* ---------------- 从转写文案本地生成候选标题 ---------------- */

export interface GeneratedTitle {
  text: string;
  type: TitleType;
  score: number;
  keywords: string[];
}

/** UI 层别名（与 GeneratedTitle 相同）。 */
export type TitleCandidate = GeneratedTitle;

interface KeywordDef {
  key: string;        // 匹配词（小写）
  display: string;    // 展示用关键词
  topic?: string;     // 作为 {topic} 主题短语（无则不作主题）
  weight: number;
}

const KEYWORD_DEFS: KeywordDef[] = [
  { key: 'diyos', display: 'Diyos', weight: 5 },
  { key: 'panginoon', display: 'Panginoon', weight: 5 },
  { key: 'jesus', display: 'Jesus', weight: 5 },
  { key: 'biblia', display: 'Biblia', topic: 'Biblia', weight: 4 },
  { key: 'panalangin', display: 'panalangin', topic: 'panalangin', weight: 4 },
  { key: 'manalangin', display: 'manalangin', topic: 'panalangin', weight: 4 },
  { key: 'pananampalataya', display: 'pananampalataya', topic: 'pananampalataya', weight: 4 },
  { key: 'pagpapala', display: 'pagpapala', topic: 'pagpapala ng Diyos', weight: 3 },
  { key: 'kaligtasan', display: 'kaligtasan', topic: 'kaligtasan', weight: 3 },
  { key: 'pagsisisi', display: 'pagsisisi', topic: 'pagsisisi', weight: 3 },
  { key: 'kapatawaran', display: 'kapatawaran', topic: 'kapatawaran', weight: 3 },
  { key: 'pamilya', display: 'pamilya', topic: 'iyong pamilya', weight: 3 },
  { key: 'anak', display: 'anak', topic: 'iyong mga anak', weight: 3 },
  { key: 'asawa', display: 'asawa', topic: 'iyong asawa', weight: 3 },
  { key: 'kalusugan', display: 'kalusugan', topic: 'iyong kalusugan', weight: 3 },
  { key: 'hanapbuhay', display: 'hanapbuhay', topic: 'iyong hanapbuhay', weight: 3 },
  { key: 'kinabukasan', display: 'kinabukasan', topic: 'iyong kinabukasan', weight: 3 },
  { key: 'pagsubok', display: 'pagsubok', topic: 'iyong pagsubok', weight: 3 },
  { key: 'takot', display: 'takot', topic: 'iyong takot', weight: 2 },
  { key: 'luha', display: 'luha', topic: 'iyong mga luha', weight: 2 },
  { key: 'sakit', display: 'sakit', topic: 'iyong sakit', weight: 2 },
  { key: 'kasalanan', display: 'kasalanan', topic: 'kasalanan', weight: 3 },
  { key: 'pag-asa', display: 'pag-asa', topic: 'pag-asa', weight: 3 },
  { key: 'pag-ibig', display: 'pag-ibig', topic: 'pag-ibig ng Diyos', weight: 3 },
  { key: 'amen', display: 'Amen', weight: 2 },
];

const STOPWORDS = new Set([
  'ang', 'ng', 'sa', 'na', 'ay', 'at', 'mo', 'ko', 'ka', 'niya', 'nila', 'namin',
  'ito', 'iyan', 'iyon', 'para', 'kung', 'dahil', 'kapag', 'hindi', 'may', 'mga',
  'si', 'ni', 'kay', 'din', 'rin', 'pa', 'lang', 'ba', 'po', 'kasi', 'pero',
  'tapos', 'yung', 'yong', 'nang', 'mula', 'hanggang', 'bawat', 'lahat', 'siya',
  'sila', 'kami', 'tayo', 'ikaw', 'ako', 'sakin', 'sayo', 'kaniya', 'kanila',
  'the', 'and', 'you', 'your', 'that', 'this', 'with', 'from', 'have', 'will',
]);

const NUMBER_WORDS: Record<string, number> = {
  isa: 1, dalawa: 2, tatlo: 3, apat: 4, lima: 5, anim: 6, pito: 7, walo: 8, siyam: 9, sampu: 10,
};

const capitalize = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/**
 * 本地规则生成候选标题（无 AI/联网）：提取原文疑问句、感叹/金句、
 * 数字、Diyos/Panginoon/Jesus/Biblia/panalangin 等关键词与高频主题，
 * 套疑问式/数字式/警告式/应许式/见证式/命令式/经文式句式生成，
 * 按分排序、去重。空文本返回 []。
 */
export function generateTitlesFromText(
  text: string,
  opts: { max?: number } = {},
): GeneratedTitle[] {
  const raw = (text ?? '').trim();
  if (!raw) return [];
  const max = Math.max(1, Math.floor(opts.max ?? 12) || 12);
  const lower = raw.toLowerCase();

  // 关键词命中（词边界匹配，含连字符词）
  const hits = KEYWORD_DEFS
    .map(def => {
      const re = new RegExp(`(?<![\\p{L}\\p{N}-])${def.key}(?![\\p{L}\\p{N}-])`, 'gu');
      const count = (lower.match(re) ?? []).length;
      return { def, count, score: count * def.weight };
    })
    .filter(h => h.count > 0)
    .sort((a, b) => b.score - a.score);
  const keywords = hits.map(h => h.def.display);

  // 高频内容词（主题兜底）
  const freq = new Map<string, number>();
  for (const w of lower.split(/[^\p{L}\p{N}-]+/u).filter(Boolean)) {
    if (w.length >= 4 && !STOPWORDS.has(w) && !/^\d+$/.test(w))
      freq.set(w, (freq.get(w) ?? 0) + 1);
  }
  const frequent = [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([w]) => w);

  // 数字（阿拉伯数字 + Tagalog 数字词）
  const numbers: number[] = [];
  for (const m of raw.matchAll(/\b(\d{1,2})\b/g)) numbers.push(parseInt(m[1], 10));
  for (const w of lower.split(/[^\p{L}]+/u))
    if (NUMBER_WORDS[w] && NUMBER_WORDS[w] >= 2) numbers.push(NUMBER_WORDS[w]);
  const usableNumbers = [...new Set(numbers.filter(n => n >= 2 && n <= 12))];

  // 主题短语：优先关键词主题，其次高频词
  const topics: { phrase: string; keyword: string; strength: number }[] = [];
  for (const h of hits)
    if (h.def.topic && !topics.some(t => t.phrase === h.def.topic))
      topics.push({ phrase: h.def.topic, keyword: h.def.display, strength: h.score });
  if (!topics.length && frequent.length)
    topics.push({ phrase: frequent[0], keyword: frequent[0], strength: 1 });
  if (!topics.length)
    topics.push({ phrase: 'buhay mo', keyword: keywords[0] ?? 'Diyos', strength: 0 });

  const candidates: GeneratedTitle[] = [];
  const push = (t: string, type: TitleType, score: number, kws?: string[]) => {
    const clean = t.replace(/\s+/g, ' ').trim();
    if (clean.split(' ').length < 2) return;
    const inText = keywords.filter(k => clean.toLowerCase().includes(k.toLowerCase()));
    const merged = [...new Set([...(kws ?? []), ...inText])];
    candidates.push({
      text: capitalize(clean), type,
      score: Math.max(1, Math.min(100, Math.round(score))),
      keywords: merged.length ? merged : keywords.slice(0, 3),
    });
  };

  // 1) 原文疑问句 / 感叹金句直接提取
  const sentences = raw.match(/[^.!?。！？\n]+[.!?。！？]?/g) ?? [];
  for (const s of sentences) {
    const sent = s.trim();
    const words = sent.split(/\s+/).filter(Boolean);
    if (words.length < 3 || words.length > 14) continue;
    const hasKeyword = hits.some(h => sent.toLowerCase().includes(h.def.key));
    if (/[?？]$/.test(sent)) {
      push(sent.replace(/[？]$/, '?'), 'question', 92 + (hasKeyword ? 5 : 0));
    } else if (/[!！]$/.test(sent) && hasKeyword) {
      push(sent.replace(/[！]$/, '!'), /^huwag/i.test(sent) ? 'warning' : 'command', 86);
    } else if (hasKeyword && words.length <= 9 && /^(ang|huwag|mahal|hindi|salamat)/i.test(sent)) {
      push(sent.replace(/[.]$/, ''), /^huwag/i.test(sent) ? 'warning' : 'promise', 80);
    }
  }

  // 2) 套句式：对前 3 个主题生成各类型候选
  topics.slice(0, 3).forEach((topic, ti) => {
    const base = 78 - ti * 7 + Math.min(10, topic.strength);
    const T = topic.phrase;
    const kw = [topic.keyword];
    push(`Ano ang Pangako ng Diyos sa ${T}?`, 'question', base + 4, kw);
    push(`Bakit Mahalaga ang ${capitalize(T)}?`, 'question', base, kw);
    const num = usableNumbers[0] ?? (ti === 0 ? 3 : 5);
    push(`${num} Paalala tungkol sa ${T}`, 'number', base + (usableNumbers.length ? 9 : 2), kw);
    push(`Huwag Mong Baliwalain ang ${T}!`, 'warning', base - 2, kw);
    push(`May Pangako ang Diyos para sa ${T}`, 'promise', base + 3, kw);
    push(`Ganito Ako Tinulungan ng Diyos sa ${T}`, 'testimony', base - 4, kw);
    push(`Ipanalangin Mo ang ${T} Ngayon!`, 'command', base - 1, kw);
    if (hits.some(h => h.def.key === 'biblia') || ti === 0)
      push(`Ang Sinasabi ng Biblia tungkol sa ${T}`, 'verse', base - 3, kw);
  });

  // 3) 数字式强化：原文有数字时单独成题
  if (usableNumbers.length && topics.length) {
    push(
      `${usableNumbers[0]} Bagay na Dapat Mong Malaman tungkol sa ${topics[0].phrase}`,
      'number', 90, [topics[0].keyword],
    );
  }

  // 4) 关键词专属钩子
  const has = (k: string) => hits.some(h => h.def.key === k);
  if (has('panalangin') || has('manalangin'))
    push('Paano Manalangin nang May Pananampalataya?', 'question', 88, ['panalangin']);
  if (has('jesus'))
    push('Lumapit Ka kay Jesus Ngayon!', 'command', 84, ['Jesus']);
  if (has('biblia'))
    push('Basahin Mo ang Biblia Araw-araw', 'command', 82, ['Biblia']);
  if (has('pamilya') || has('anak'))
    push('Ipanalangin Mo ang Iyong Pamilya Ngayon', 'command', 85, ['pamilya']);
  if (has('kasalanan') || has('pagsisisi'))
    push('Bumalik Ka kay Jesus Habang May Panahon Pa', 'warning', 87, ['pagsisisi']);
  if (has('amen'))
    push('Sabihin Mo: Amen, Panginoon!', 'command', 76, ['Amen']);

  // 去重（不分大小写/标点）+ 按分排序
  const seen = new Set<string>();
  return candidates
    .sort((a, b) => b.score - a.score)
    .filter(c => {
      const key = c.text.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').trim();
      if (seen.has(key) || !TITLE_TYPE_IDS.has(c.type)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, max);
}

/* ---------------- Canvas 绘制 ---------------- */

export interface TitleBox { x: number; y: number; w: number; h: number }

function roundedRectPath(
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number,
): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function gradientFill(
  ctx: CanvasRenderingContext2D,
  make: () => CanvasGradient,
  fallback: string,
): string | CanvasGradient {
  try {
    return typeof ctx.createLinearGradient === 'function' ? make() : fallback;
  } catch {
    return fallback;
  }
}

/** 装饰底：纯 canvas 图形，无外部素材。 */
function drawDecoration(
  ctx: CanvasRenderingContext2D, style: TitleStyle, box: TitleBox,
): void {
  const { x, y, w, h } = box;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const r = Math.min(w, h) * 0.12;

  switch (style.decoration) {
    case 'banner': {
      roundedRectPath(ctx, x, y, w, h, r);
      ctx.fillStyle = style.bannerColor;
      ctx.fill();
      ctx.strokeStyle = style.accentColor;
      ctx.lineWidth = Math.max(2, h * 0.03);
      ctx.stroke();
      // 上下装饰细线
      ctx.fillStyle = style.accentColor;
      ctx.fillRect(x + w * 0.08, y + h * 0.07, w * 0.84, Math.max(2, h * 0.025));
      ctx.fillRect(x + w * 0.08, y + h * 0.905, w * 0.84, Math.max(2, h * 0.025));
      break;
    }
    case 'ribbon': {
      const tail = Math.min(w * 0.09, h * 0.55);
      const inset = h * 0.16;
      // 两侧缎带尾（燕尾形）
      ctx.fillStyle = style.accentColor;
      for (const dir of [-1, 1]) {
        const ex = dir < 0 ? x : x + w;
        const ix = dir < 0 ? x + tail : x + w - tail;
        ctx.beginPath();
        ctx.moveTo(ix, y + inset);
        ctx.lineTo(ex, y + inset * 1.7);
        ctx.lineTo(ex + dir * tail * 0.45, cy);
        ctx.lineTo(ex, y + h - inset * 1.7);
        ctx.lineTo(ix, y + h - inset);
        ctx.closePath();
        ctx.fill();
      }
      // 主缎带面
      roundedRectPath(ctx, x + tail * 0.55, y, w - tail * 1.1, h, r * 0.6);
      ctx.fillStyle = style.bannerColor;
      ctx.fill();
      ctx.strokeStyle = style.accentColor;
      ctx.lineWidth = Math.max(2, h * 0.03);
      ctx.stroke();
      break;
    }
    case 'cloud': {
      // 云光：径向渐变底 + 上下云朵圆
      ctx.fillStyle = gradientFill(ctx, () => {
        const g = ctx.createRadialGradient(cx, cy, h * 0.1, cx, cy, Math.max(w, h) * 0.62);
        g.addColorStop(0, style.accentColor);
        g.addColorStop(0.55, style.bannerColor);
        g.addColorStop(1, style.bannerColor);
        return g;
      }, style.bannerColor);
      roundedRectPath(ctx, x, y + h * 0.12, w, h * 0.76, r);
      ctx.fill();
      ctx.fillStyle = style.bannerColor;
      const puffs = 7;
      for (let i = 0; i < puffs; i++) {
        const px = x + (w * (i + 0.5)) / puffs;
        const pr = h * (0.16 + 0.07 * Math.sin((i / (puffs - 1)) * Math.PI));
        ctx.beginPath();
        ctx.arc(px, y + h * 0.16, pr, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(px, y + h * 0.84, pr, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'flame': {
      // 火焰：竖向渐变底 + 上下火舌
      ctx.fillStyle = gradientFill(ctx, () => {
        const g = ctx.createLinearGradient(x, y, x, y + h);
        g.addColorStop(0, style.accentColor);
        g.addColorStop(0.5, style.bannerColor);
        g.addColorStop(1, style.strokeColor);
        return g;
      }, style.bannerColor);
      roundedRectPath(ctx, x, y + h * 0.1, w, h * 0.8, r);
      ctx.fill();
      ctx.fillStyle = style.accentColor;
      const tongues = 9;
      for (let i = 0; i < tongues; i++) {
        const tx = x + (w * i) / tongues;
        const tw = w / tongues;
        const th = h * (0.14 + 0.1 * ((i * 37) % 3) / 2);
        ctx.beginPath(); // 上火舌
        ctx.moveTo(tx, y + h * 0.14);
        ctx.quadraticCurveTo(tx + tw * 0.5, y + h * 0.14 - th, tx + tw, y + h * 0.14);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath(); // 下火舌
        ctx.moveTo(tx, y + h * 0.86);
        ctx.quadraticCurveTo(tx + tw * 0.5, y + h * 0.86 + th, tx + tw, y + h * 0.86);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'bible': {
      // 圣经色块：书脊 + 金边 + 📖
      roundedRectPath(ctx, x, y, w, h, r * 0.5);
      ctx.fillStyle = style.bannerColor;
      ctx.fill();
      ctx.strokeStyle = style.accentColor;
      ctx.lineWidth = Math.max(2, h * 0.035);
      ctx.stroke();
      ctx.fillStyle = style.accentColor;
      ctx.fillRect(x + w * 0.045, y + h * 0.06, Math.max(3, w * 0.012), h * 0.88); // 书脊线
      roundedRectPath(ctx, x + w * 0.03, y + h * 0.05, w * 0.94, h * 0.9, r * 0.4);
      ctx.lineWidth = Math.max(1, h * 0.015);
      ctx.stroke();
      ctx.font = `${Math.round(h * 0.2)}px sans-serif`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText('📖', x + w * 0.985, y + h * 0.03);
      break;
    }
    case 'rays': {
      // 光芒：中心放射线 + 半透明底衬托文字
      ctx.save();
      ctx.strokeStyle = style.accentColor;
      ctx.lineWidth = Math.max(2, h * 0.04);
      ctx.globalAlpha = 0.55;
      const rays = 16;
      const reach = Math.max(w, h) * 0.72;
      for (let i = 0; i < rays; i++) {
        const a = (i / rays) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * h * 0.18, cy + Math.sin(a) * h * 0.18);
        ctx.lineTo(cx + Math.cos(a) * reach, cy + Math.sin(a) * reach);
        ctx.stroke();
      }
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = 0.82;
      roundedRectPath(ctx, x + w * 0.03, y + h * 0.06, w * 0.94, h * 0.88, r);
      ctx.fillStyle = style.bannerColor;
      ctx.fill();
      ctx.restore();
      break;
    }
    case 'plain':
    default:
      // 简约：无底，靠粗描边 + 阴影（在文字绘制时设置）
      break;
  }
}

/**
 * 在 box 内绘制标题花字：装饰底 + 多行粗描边字 + 高亮词异色。
 * 字号按 box 尺寸与行数自适应（同时受最长行宽度约束）；
 * scale 为字号/描边缩放系数（默认 1，仍保证文字落在 box 内）。
 */
export function drawTitle(
  ctx: CanvasRenderingContext2D,
  text: string,
  style: TitleStyle,
  box: TitleBox,
  scale = 1,
): void {
  const clean = (text ?? '').trim();
  if (!clean || !box || box.w <= 0 || box.h <= 0) return;
  const s = scale > 0 ? scale : 1;

  // 按 box 宽高比决定每行字数：宽横幅多字、窄框少字
  const maxChars = Math.max(10, Math.min(26, Math.round(13 * (box.w / box.h))));
  const lines = splitTitleLines(clean, maxChars);
  if (!lines.length) return;

  const padX = box.w * 0.07;
  const padY = box.h * 0.1;
  const innerW = Math.max(10, box.w - padX * 2);
  const innerH = Math.max(10, box.h - padY * 2);
  const longest = Math.max(...lines.map(l => l.length));
  let fontSize = Math.min(
    innerH / (lines.length * 1.18),
    innerW / Math.max(1, longest * 0.58),
  ) * s;
  fontSize = Math.max(8, Math.min(fontSize, innerH / (lines.length * 1.18)));

  const font = `${style.fontWeight} ${Math.round(fontSize)}px 'Arial Black', 'Segoe UI', 'PingFang SC', sans-serif`;
  const measure = (t: string): number => {
    if (typeof ctx.measureText === 'function') {
      const m = ctx.measureText(t);
      if (m && typeof m.width === 'number' && m.width > 0) return m.width;
    }
    return t.length * fontSize * 0.58;
  };

  ctx.save();
  try {
    drawDecoration(ctx, style, box);

    ctx.font = font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.strokeStyle = style.strokeColor;
    ctx.lineWidth = Math.max(2, fontSize * 0.16 * s);
    if (style.decoration === 'plain') {
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = fontSize * 0.12;
      ctx.shadowOffsetY = fontSize * 0.05;
    }

    const lineHeight = fontSize * 1.18;
    const startY = box.y + box.h / 2 - ((lines.length - 1) * lineHeight) / 2;
    const spaceW = measure(' ');

    lines.forEach((line, li) => {
      const tokens = titleTokens(line);
      const widths = tokens.map(t => measure(t.word));
      const totalW = widths.reduce((a, b) => a + b, 0) + spaceW * Math.max(0, tokens.length - 1);
      let cursorX = box.x + box.w / 2 - totalW / 2;
      const ty = startY + li * lineHeight;
      tokens.forEach((token, ti) => {
        ctx.strokeText(token.word, cursorX, ty);
        ctx.fillStyle = token.emphasis ? style.highlightColor : style.textColor;
        ctx.fillText(token.word, cursorX, ty);
        cursorX += widths[ti] + spaceW;
      });
    });
  } finally {
    ctx.restore();
  }
}
