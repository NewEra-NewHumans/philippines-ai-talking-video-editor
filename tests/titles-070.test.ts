import { describe, expect, it, vi } from 'vitest';
import {
  TITLE_TYPES, TITLE_STYLES, TITLE_LIBRARY, TITLE_CATEGORIES,
  searchTitles, fillTitleTopic, generateTitlesFromText,
  splitTitleLines, titleTokens, drawTitle,
  type TitleStyle,
} from '../src/lib/titles';

describe('v0.7.0 标题库：句式与样式模板', () => {
  it('7 种句式齐全，中英文标签非空', () => {
    expect(TITLE_TYPES.map(t => t.id)).toEqual([
      'question', 'number', 'warning', 'promise', 'testimony', 'command', 'verse',
    ]);
    for (const t of TITLE_TYPES) {
      expect(t.labelZh.length).toBeGreaterThan(0);
      expect(t.labelEn.length).toBeGreaterThan(0);
    }
  });

  it('至少 12 种花字样式，id 唯一，7 种装饰全覆盖，字段完整', () => {
    expect(TITLE_STYLES.length).toBeGreaterThanOrEqual(12);
    expect(new Set(TITLE_STYLES.map(s => s.id)).size).toBe(TITLE_STYLES.length);
    const decorations = new Set(TITLE_STYLES.map(s => s.decoration));
    for (const d of ['banner', 'ribbon', 'cloud', 'flame', 'bible', 'rays', 'plain'])
      expect(decorations.has(d as TitleStyle['decoration'])).toBe(true);
    for (const s of TITLE_STYLES) {
      expect(s.nameZh.length).toBeGreaterThan(0);
      expect(s.nameEn.length).toBeGreaterThan(0);
      expect(s.category.length).toBeGreaterThan(0);
      for (const c of [s.textColor, s.highlightColor, s.accentColor, s.strokeColor, s.bannerColor])
        expect(c).toMatch(/^#[0-9a-f]{6}$/i);
      expect(s.fontWeight).toBeGreaterThanOrEqual(700);
    }
    // 参考样式特征：蓝横幅黄字 / 红缎带白字 / 云光 / 火焰 / 圣经 / 粉卡片
    const ids = TITLE_STYLES.map(s => s.id);
    for (const id of ['blue-banner-yellow', 'red-ribbon-white', 'cloud-gold', 'flame-warning', 'bible-solemn', 'pink-card'])
      expect(ids).toContain(id);
  });
});

describe('v0.7.0 标题库：海量文案库与搜索', () => {
  it('总数 >= 240，id 唯一，8 分类齐全且每类 >= 24 条', () => {
    expect(TITLE_LIBRARY.length).toBeGreaterThanOrEqual(240);
    expect(new Set(TITLE_LIBRARY.map(t => t.id)).size).toBe(TITLE_LIBRARY.length);
    const expected = ['祷告', '信心', '苦难安慰', '家庭', '感恩', '警告悔改', '应许祝福', '圣经真理'];
    for (const cat of expected) {
      expect(TITLE_CATEGORIES).toContain(cat);
      expect(TITLE_LIBRARY.filter(t => t.category === cat).length).toBeGreaterThanOrEqual(24);
    }
    const typeIds = new Set(TITLE_TYPES.map(t => t.id));
    for (const t of TITLE_LIBRARY) {
      expect(typeIds.has(t.type)).toBe(true);
      expect(t.text.trim().length).toBeGreaterThan(0);
    }
  });

  it('{topic} 占位条目与完整句混合，fillTitleTopic 可替换', () => {
    const placeholders = TITLE_LIBRARY.filter(t => t.text.includes('{topic}'));
    const complete = TITLE_LIBRARY.filter(t => !t.text.includes('{topic}'));
    expect(placeholders.length).toBeGreaterThan(0);
    expect(complete.length).toBeGreaterThan(placeholders.length);
    expect(fillTitleTopic(placeholders[0].text, 'iyong pamilya')).not.toContain('{topic}');
    expect(fillTitleTopic('Walang placeholder dito', 'x')).toBe('Walang placeholder dito');
  });

  it('searchTitles：关键词 / 分类 / 空查询 / 无结果 / 大小写不敏感', () => {
    const prayer = searchTitles('panalangin');
    expect(prayer.length).toBeGreaterThan(0);
    for (const t of prayer) expect(t.text.toLowerCase()).toContain('panalangin');

    const familyOnly = searchTitles('', '家庭');
    expect(familyOnly.length).toBeGreaterThanOrEqual(24);
    for (const t of familyOnly) expect(t.category).toBe('家庭');

    const combined = searchTitles('biblia', '圣经真理');
    expect(combined.length).toBeGreaterThan(0);
    for (const t of combined) {
      expect(t.category).toBe('圣经真理');
      expect(t.text.toLowerCase()).toContain('biblia');
    }

    expect(searchTitles('DIYOS').length).toBe(searchTitles('diyos').length);
    expect(searchTitles('不存在的关键词xyz')).toEqual([]);
    expect(searchTitles('')).toHaveLength(TITLE_LIBRARY.length);
  });
});

describe('v0.7.0 标题库：从转写文案本地生成候选', () => {
  const transcript = [
    'Mga kapatid, paano ba tayo manalangin para sa ating pamilya?',
    'Sabi ng Biblia, ang panalangin ng matuwid ay makapangyarihan.',
    'May 3 bagay na dapat mong tandaan tungkol sa panalangin.',
    'Ang Diyos ay nakikinig, at si Jesus ay kasama mo araw-araw.',
    'Huwag kang matakot, ipanalangin mo ang iyong mga anak!',
    'Ang panalangin ang lakas ng bawat pamilya.',
  ].join(' ');

  it('生成候选含类型/分数/关键词，按分排序去重', () => {
    const out = generateTitlesFromText(transcript);
    expect(out.length).toBeGreaterThanOrEqual(6);
    const typeIds = new Set(TITLE_TYPES.map(t => t.id));
    for (const c of out) {
      expect(typeIds.has(c.type)).toBe(true);
      expect(c.score).toBeGreaterThan(0);
      expect(c.score).toBeLessThanOrEqual(100);
      expect(c.keywords.length).toBeGreaterThan(0);
      expect(c.text.trim().length).toBeGreaterThan(0);
    }
    const scores = out.map(c => c.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(new Set(out.map(c => c.text.toLowerCase())).size).toBe(out.length);
    // 疑问式与数字式都应出现（原文有疑问句和数字 3）
    expect(out.some(c => c.type === 'question')).toBe(true);
    expect(out.some(c => c.type === 'number' && c.text.includes('3'))).toBe(true);
    // 关键词应识别 Diyos / panalangin / Biblia 之一以上
    const allKw = out.flatMap(c => c.keywords.map(k => k.toLowerCase()));
    expect(allKw).toContain('diyos');
    expect(allKw).toContain('panalangin');
  });

  it('max 选项限制数量；空文本返回 []', () => {
    expect(generateTitlesFromText(transcript, { max: 3 })).toHaveLength(3);
    expect(generateTitlesFromText('')).toEqual([]);
    expect(generateTitlesFromText('   \n  ')).toEqual([]);
  });

  it('无宗教关键词的普通文案也能生成候选（高频主题兜底）', () => {
    const out = generateTitlesFromText(
      'Ang pagluluto ng adobo ay madali. Ang adobo ay paborito ng marami. Subukan ang adobo ngayon.',
    );
    expect(out.length).toBeGreaterThan(0);
    expect(out[0].keywords.length).toBeGreaterThan(0);
  });
});

describe('v0.7.0 标题库：均衡断行与高亮词', () => {
  it('断行不超宽、不拆词、拼回原文', () => {
    const text = 'Paano Manalangin para sa Iyong Pamilya Araw-araw';
    const lines = splitTitleLines(text, 18);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(18);
    expect(lines.join(' ')).toBe(text);
    // 均衡：最长与最短行差距不大
    const lens = lines.map(l => l.length);
    expect(Math.max(...lens) - Math.min(...lens)).toBeLessThanOrEqual(8);
  });

  it('关键词不落单成行；短句单行；空文本 []；超长单词不拆', () => {
    const lines = splitTitleLines('Huwag Kang Matakot Kasama Mo ang Diyos', 18);
    expect(lines).not.toContain('Diyos');
    expect(lines.join(' ')).toBe('Huwag Kang Matakot Kasama Mo ang Diyos');
    expect(splitTitleLines('Mahal Ka ni Jesus!', 18)).toEqual(['Mahal Ka ni Jesus!']);
    expect(splitTitleLines('')).toEqual([]);
    expect(splitTitleLines('   ')).toEqual([]);
    const long = splitTitleLines('Pananampalataya Ay Mahalaga', 10);
    expect(long[0]).toBe('Pananampalataya'); // 单词超宽独占一行，不拆词
    expect(long.join(' ')).toBe('Pananampalataya Ay Mahalaga');
  });

  it('titleTokens 高亮神名/数字/感叹词，普通词不高亮', () => {
    const tokens = titleTokens('Huwag Matakot, Kasama Mo ang Diyos at si Jesus!');
    const byWord = new Map(tokens.map(t => [t.word.replace(/[!,.]/g, ''), t.emphasis]));
    expect(byWord.get('Huwag')).toBe(true);
    expect(byWord.get('Diyos')).toBe(true);
    expect(byWord.get('Jesus')).toBe(true);
    expect(byWord.get('Matakot')).toBe(false);
    expect(byWord.get('Kasama')).toBe(false);

    const num = titleTokens('3 Paraan ng Panalangin sa Biblia');
    expect(num[0]).toEqual({ word: '3', emphasis: true });
    expect(num.find(t => t.word === 'Panalangin')?.emphasis).toBe(true);
    expect(num.find(t => t.word === 'Biblia')?.emphasis).toBe(true);
    expect(num.find(t => t.word === 'ng')?.emphasis).toBe(false);
    expect(titleTokens('')).toEqual([]);
  });
});

function mockCtx() {
  const gradient = { addColorStop: vi.fn() };
  const ctx = {
    save: vi.fn(), restore: vi.fn(),
    beginPath: vi.fn(), closePath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(), arc: vi.fn(),
    fill: vi.fn(), stroke: vi.fn(), fillRect: vi.fn(),
    fillText: vi.fn(), strokeText: vi.fn(),
    measureText: vi.fn((t: string) => ({ width: t.length * 12 })),
    createLinearGradient: vi.fn(() => gradient),
    createRadialGradient: vi.fn(() => gradient),
    font: '', fillStyle: '', strokeStyle: '', lineWidth: 1,
    textAlign: '', textBaseline: '', lineJoin: '', miterLimit: 10,
    globalAlpha: 1, shadowColor: '', shadowBlur: 0, shadowOffsetY: 0,
  };
  return ctx;
}

describe('v0.7.0 标题库：drawTitle canvas 绘制', () => {
  const box = { x: 20, y: 40, w: 640, h: 260 };
  const text = 'Huwag Kang Matakot Kasama Mo ang Diyos';

  it('每种装饰都绘制：逐词 strokeText+fillText，save/restore 成对', () => {
    const wordCount = text.split(' ').length;
    for (const decoration of ['banner', 'ribbon', 'cloud', 'flame', 'bible', 'rays', 'plain'] as const) {
      const style = TITLE_STYLES.find(s => s.decoration === decoration)!;
      const ctx = mockCtx();
      drawTitle(ctx as unknown as CanvasRenderingContext2D, text, style, box);
      expect(ctx.save).toHaveBeenCalled();
      expect(ctx.restore).toHaveBeenCalledTimes(ctx.save.mock.calls.length);
      // 每词描边一次；fillText 每词一次（圣经装饰另加 📖 一次）
      expect(ctx.strokeText).toHaveBeenCalledTimes(wordCount);
      expect(ctx.fillText).toHaveBeenCalledTimes(wordCount + (decoration === 'bible' ? 1 : 0));
      const drawn = ctx.fillText.mock.calls.map(c => String(c[0]));
      expect(drawn).toContain('Diyos');
      if (decoration === 'bible') expect(drawn).toContain('📖');
      if (decoration === 'cloud') expect(ctx.createRadialGradient).toHaveBeenCalled();
      if (decoration === 'flame') expect(ctx.createLinearGradient).toHaveBeenCalled();
      if (decoration === 'banner' || decoration === 'ribbon') expect(ctx.fill).toHaveBeenCalled();
    }
  });

  it('高亮词用 highlightColor、普通词用 textColor', () => {
    const style = TITLE_STYLES[0]; // 蓝横幅黄字
    const ctx = mockCtx();
    const fillStyles: string[] = [];
    ctx.fillText = vi.fn(() => { fillStyles.push(String(ctx.fillStyle)); });
    drawTitle(ctx as unknown as CanvasRenderingContext2D, 'Kasama Mo ang Diyos', style, box);
    // 词序 Kasama/Mo/ang/Diyos，只有 Diyos 高亮
    expect(fillStyles).toEqual([
      style.textColor, style.textColor, style.textColor, style.highlightColor,
    ]);
  });

  it('空文本 / 无效 box 不绘制；scale 参数可用', () => {
    const style = TITLE_STYLES[0];
    const ctx = mockCtx();
    drawTitle(ctx as unknown as CanvasRenderingContext2D, '   ', style, box);
    drawTitle(ctx as unknown as CanvasRenderingContext2D, text, style, { x: 0, y: 0, w: 0, h: 100 });
    expect(ctx.fillText).not.toHaveBeenCalled();
    drawTitle(ctx as unknown as CanvasRenderingContext2D, text, style, box, 1.5);
    expect(ctx.fillText).toHaveBeenCalled();
    expect(ctx.font).toMatch(/900 \d+px/);
  });
});
