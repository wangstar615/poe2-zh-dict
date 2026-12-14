import * as cheerio from 'cheerio';
import { createLimiter, fetchJson, fetchText } from '../utils/http.js';

const POE2DB_ORIGIN = 'https://poe2db.tw';
const CDN_ORIGIN = 'https://cdn.poe2db.tw';

const FALLBACK_AUTOCOMPLETE = {
  tw: `${CDN_ORIGIN}/json/autocompletecb_tw.f3255f9c8d53abb9.json`,
  cn: `${CDN_ORIGIN}/json/autocompletecb_cn.f290f90b5db798bd.json`
};

const WORLD_BOSS_ICON = `${CDN_ORIGIN}/image/Art/2DArt/UIImages/InGame/WorldMap/WorldMapContentBoss.webp`;

// PoE2DB autocomplete desc 映射到 7 大标准分类
const DESC_TO_CATEGORY = new Map([
  // 技能宝石
  ['技能寶石', 'skill'],
  ['技能宝石', 'skill'],
  ['Skill Gems', 'skill'],
  ['精神寶石', 'skill'],
  ['精神宝石', 'skill'],
  ['Spirit Gems', 'skill'],
  ['未切割寶石', 'skill'],
  ['未切割宝石', 'skill'],
  ['Uncut Gems', 'skill'],
  // 辅助宝石
  ['輔助寶石', 'support'],
  ['辅助宝石', 'support'],
  ['Support Gems', 'support'],
  ['族裔輔助', 'support'],
  ['血脉辅助', 'support'],
  ['Lineage Supports', 'support'],
  // 通货
  ['可堆疊通貨', 'currency'],
  ['可堆叠通货', 'currency'],
  ['Stackable Currency', 'currency'],
  ['預兆', 'currency'],
  ['预兆', 'currency'],
  ['Omen', 'currency'],
  ['精髓', 'currency'],
  ['精华', 'currency'],
  ['Essence', 'currency'],
  ['裂片', 'currency'],
  ['Splinter', 'currency'],
  ['催化劑', 'currency'],
  ['催化剂', 'currency'],
  ['Catalyst', 'currency'],
  ['符文', 'currency'],
  ['Rune', 'currency'],
  ['靈魂核心', 'currency'],
  ['灵魂核心', 'currency'],
  ['Soul Core', 'currency'],
  ['液態情感', 'currency'],
  ['液化情感', 'currency'],
  ['Liquid Emotion', 'currency'],
  ['換界石', 'currency'],
  ['引路石', 'currency'],
  ['Waystone', 'currency'],
  ['碑牌', 'currency'],
  ['Tablet', 'currency'],
  ['地圖碎片', 'currency'],
  ['地图碎片', 'currency'],
  ['Map Fragments', 'currency'],
  ['聖物', 'currency'],
  ['圣物', 'currency'],
  ['Relic', 'currency'],
  ['魔符', 'currency'],
  ['Talisman', 'currency'],
  // 首领/怪物
  ['怪物', 'boss'],
  ['Monster', 'boss'],
  ['Monsters', 'boss'],
  ['Headboss', 'boss'],
  // 天赋
  ['Passive', 'passive'],
  ['Ascendancy', 'passive'],
  ['Keystone', 'passive'],
  // 词缀与关键字
  ['Keywords', 'modifier'],
  ['關鍵字', 'modifier'],
  ['关键字', 'modifier'],
  ['提示字', 'modifier'],
  ['Modifiers', 'modifier']
]);

// 装备相关细分类型关键词
const EQUIPMENT_HINTS = [
  '劍', '剑', 'Sword', '斧', 'Axe', '錘', '锤', 'Mace', '杖', 'Wand', 'Staff', '弓', 'Bow',
  '弩', 'Crossbow', '矛', 'Spear', '爪', 'Claw', '匕首', 'Dagger', '連枷', '连枷', 'Flail',
  '胸甲', 'Body', '頭盔', '头盔', 'Helmet', '手套', 'Gloves', '鞋子', 'Boots', '盾', 'Shield',
  '法器', 'Focus', '箭袋', 'Quiver', '戒指', 'Ring', '項鍊', '项链', 'Amulet', '腰帶', '腰带',
  'Belt', '藥劑', '药剂', 'Flask', '護符', '护符', 'Charm', '珠寶', '珠宝', 'Jewel', '傳奇', '传奇', 'Unique'
];

const IGNORE_DESCS = new Set(['Wiki', 'Area', '地區', '地区', 'Quest', '任務', '使命', 'NPC', 'Dialogue']);

function classifyDesc(desc = '', cssClass = '') {
  const clean = desc.trim();
  if (!clean || IGNORE_DESCS.has(clean)) return null;
  if (DESC_TO_CATEGORY.has(clean)) return DESC_TO_CATEGORY.get(clean);
  if (cssClass === 'gemitem' || cssClass === 'item_gem') {
    return clean.includes('輔助') || clean.includes('辅助') || clean.includes('Support') ? 'support' : 'skill';
  }
  if (cssClass === 'item_currency') return 'currency';
  if (cssClass === 'UniqueItem') return 'equipment';
  for (const hint of EQUIPMENT_HINTS) {
    if (clean.includes(hint)) return 'equipment';
  }
  return null;
}

function normalizePoe2dbIconUrl(src) {
  if (!src) return '';
  let clean = src.trim();
  if (clean.startsWith('//')) clean = `https:${clean}`;
  else if (clean.startsWith('/')) clean = `${CDN_ORIGIN}${clean}`;
  // 去掉尺寸参数但保留完整路径
  return clean;
}

function extractSlugFromHref(href = '') {
  if (!href) return '';
  const noQuery = href.split('#')[0].split('?')[0];
  const m = noQuery.match(/^(?:https?:\/\/poe2db\.tw)?\/(?:tw|cn|us|en)\/([^/]+)$/);
  if (m) return decodeURIComponent(m[1]);
  if (!noQuery.startsWith('http') && !noQuery.startsWith('/') && !noQuery.includes(':')) {
    return decodeURIComponent(noQuery);
  }
  return '';
}

function cleanText(str = '') {
  return str.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * 发现并拉取 autocompletecb 三语 JSON
 */
async function fetchAutocompleteData() {
  const langs = ['tw', 'cn', 'us'];
  const result = {};

  for (const lang of langs) {
    let jsonUrl = '';
    try {
      const html = await fetchText(`${POE2DB_ORIGIN}/${lang}/Skill_Gems`, { allow404: true });
      const re = new RegExp(`https:\\/\\/cdn\\.poe2db\\.tw\\/json\\/autocompletecb_${lang}\\.[a-f0-9]+\\.json`, 'i');
      const match = html.match(re);
      if (match) {
        jsonUrl = match[0];
      } else {
        // 尝试从页面内联或脚本寻找相对路径
        const relMatch = html.match(new RegExp(`autocompletecb_${lang}\\.[a-f0-9]+\\.json`, 'i'));
        if (relMatch) {
          jsonUrl = `${CDN_ORIGIN}/json/${relMatch[0]}`;
        }
      }
    } catch (err) {
      console.warn(`[poe2db] 检查 ${lang} autocomplete URL 失败:`, err.message);
    }

    if (!jsonUrl && FALLBACK_AUTOCOMPLETE[lang]) {
      jsonUrl = FALLBACK_AUTOCOMPLETE[lang];
    }

    if (jsonUrl) {
      try {
        console.log(`[poe2db] 拉取 ${lang} 索引: ${jsonUrl}`);
        const data = await fetchJson(jsonUrl);
        if (Array.isArray(data)) {
          result[lang] = data;
          console.log(`[poe2db] ${lang} 索引共 ${data.length} 条`);
        }
      } catch (err) {
        console.warn(`[poe2db] 拉取 ${lang} autocomplete JSON 失败:`, err.message);
      }
    }
  }

  return result;
}

/**
 * 从 PoE2DB 列表页提取 slug -> { iconUrl, name }
 */
function parseListIcons(html) {
  const $ = cheerio.load(html);
  const found = new Map();

  const pickBestImg = ($scope) => {
    let bestImg = '';
    $scope.find('img[src], img[data-src]').each((_, img) => {
      const src = $(img).attr('src') || $(img).attr('data-src') || '';
      if (!src) return;
      const lower = src.toLowerCase();
      if (
        lower.includes('worldmapcontentboss') ||
        lower.includes('favicon') ||
        lower.includes('gemcuttingicon')
      ) {
        return;
      }
      bestImg = normalizePoe2dbIconUrl(src);
      return false;
    });
    return bestImg;
  };

  // 1. 优先匹配 PoE2DB 标准双栏卡片容器 (div.d-flex.border-top.rounded)
  $('div.d-flex.border-top, div.d-flex.rounded').each((_, el) => {
    const $el = $(el);
    const bestImg = pickBestImg($el);
    if (!bestImg) return;
    $el.find('a[href]').each((__, a) => {
      const slug = extractSlugFromHref($(a).attr('href') || '');
      if (!slug || slug.includes('/')) return;
      const title = cleanText($(a).text());
      if (!found.has(slug)) {
        found.set(slug, { iconUrl: bestImg, title });
      }
    });
  });

  // 2. 补充表格行 tr（仅取同一行内的非职业头像图标）
  $('tbody tr').each((_, tr) => {
    const $tr = $(tr);
    const bestImg = pickBestImg($tr);
    if (!bestImg) return;
    $tr.find('a[href]').each((__, a) => {
      const slug = extractSlugFromHref($(a).attr('href') || '');
      if (!slug || slug.includes('/')) return;
      const title = cleanText($(a).text());
      if (!found.has(slug)) {
        found.set(slug, { iconUrl: bestImg, title });
      }
    });
  });

  return found;
}

/**
 * 采集宝石、传奇装备、基础装备与通货全子页图标
 */
async function collectItemAndGemIcons() {
  const iconMap = new Map(); // slug -> { iconUrl, titleTw, subCategory, categoryHint }
  const limiter = createLimiter(6);

  const staticPages = [
    { path: '/tw/Skill_Gems', cat: 'skill', sub: '技能宝石' },
    { path: '/tw/Spirit_Gems', cat: 'skill', sub: '精神宝石' },
    { path: '/tw/Support_Gems', cat: 'support', sub: '辅助宝石' },
    { path: '/tw/Lineage_Supports', cat: 'support', sub: '血脉辅助' },
    { path: '/tw/Unique_item', cat: 'equipment', sub: '传奇装备' },
    { path: '/tw/Stackable_Currency', cat: 'currency', sub: '可堆叠通货' },
    { path: '/tw/Essence', cat: 'currency', sub: '精华' },
    { path: '/tw/Omen', cat: 'currency', sub: '预兆' },
    { path: '/tw/Catalysts', cat: 'currency', sub: '催化剂' },
    { path: '/tw/Splinter', cat: 'currency', sub: '裂片' },
    { path: '/tw/Liquid_Emotions', cat: 'currency', sub: '液态情感' },
    { path: '/tw/Waystones', cat: 'currency', sub: '换界石' },
    { path: '/tw/Runes', cat: 'currency', sub: '符文' },
    { path: '/tw/Soul_Cores', cat: 'currency', sub: '灵魂核心' },
    { path: '/tw/Relics', cat: 'currency', sub: '圣物' }
  ];

  // 从 /tw/Items 自动发现所有基础装备与通货子分类页面
  try {
    const itemsIndexHtml = await fetchText(`${POE2DB_ORIGIN}/tw/Items`, { allow404: true });
    if (itemsIndexHtml) {
      const $ = cheerio.load(itemsIndexHtml);
      const discovered = new Set();
      $('a[href^="/tw/"]').each((_, a) => {
        const href = $(a).attr('href') || '';
        const slug = href.replace('/tw/', '').split('#')[0].split('?')[0];
        if (!slug || slug.includes('/') || slug.length > 48) return;
        // 跳过无关页面
        if (['Items', 'Modifiers', 'Quest', 'Act', 'EndGame', 'Monster', 'passive-skill-tree', 'atlas-skill-tree'].includes(slug)) {
          return;
        }
        discovered.add(`/tw/${slug}`);
      });

      const staticPaths = new Set(staticPages.map((p) => p.path));
      for (const p of discovered) {
        if (!staticPaths.has(p) && staticPages.length < 90) {
          staticPages.push({ path: p, cat: '', sub: '' });
        }
      }
    }
  } catch (err) {
    console.warn('[poe2db] 读取 /tw/Items 目录失败:', err.message);
  }

  console.log(`[poe2db] 开始并发扫描 ${staticPages.length} 个物品/宝石列表页图标...`);
  await Promise.all(
    staticPages.map((page) =>
      limiter(async () => {
        try {
          const html = await fetchText(`${POE2DB_ORIGIN}${page.path}`, { allow404: true });
          if (!html) return;
          const parsed = parseListIcons(html);
          for (const [slug, info] of parsed.entries()) {
            const existing = iconMap.get(slug);
            if (!existing) {
              iconMap.set(slug, {
                iconUrl: info.iconUrl,
                titleTw: info.title,
                cat: page.cat,
                sub: page.sub
              });
            }
          }
        } catch {
          // 忽略单个子页失败
        }
      })
    )
  );

  console.log(`[poe2db] 列表页共捕获 ${iconMap.size} 个带图标词条`);
  return iconMap;
}

/**
 * 采集全量天赋树 JSON + Keystone/Ascendancy 精确图标
 */
async function collectPassives() {
  const passives = [];

  // 1. 抓取 Keystone 与 Ascendancy 独立图标映射
  const directIconByNameTw = new Map();
  const directSlugByNameTw = new Map();
  for (const p of ['/tw/Keystone', '/tw/Ascendancy_class']) {
    try {
      const html = await fetchText(`${POE2DB_ORIGIN}${p}`, { allow404: true });
      if (!html) continue;
      const $ = cheerio.load(html);
      $('div.d-flex, tr').each((_, el) => {
        const $el = $(el);
        const $a = $el.find('a.PassiveSkills, a[href^="/tw/"]').last();
        const $img = $el.find('img[src]').first();
        const name = cleanText($a.text());
        const href = $a.attr('href') || '';
        const slug = extractSlugFromHref(href);
        const src = $img.attr('src') || '';
        if (name && src) {
          directIconByNameTw.set(name, normalizePoe2dbIconUrl(src));
        }
        if (name && slug) {
          directSlugByNameTw.set(name, slug);
        }
      });
    } catch {
      // ignore
    }
  }

  // 2. 拉取天赋树全量 JSON（tw / cn / us）
  let twTree = null;
  let cnTree = null;
  let usTree = null;
  try {
    twTree = await fetchJson(`${POE2DB_ORIGIN}/data/passive-skill-tree/1.0/data_tw.json?25`);
    cnTree = await fetchJson(`${POE2DB_ORIGIN}/data/passive-skill-tree/1.0/data_cn.json?25`);
    usTree = await fetchJson(`${POE2DB_ORIGIN}/data/passive-skill-tree/1.0/data_us.json?25`, {
      allow404: true
    }).catch(() => null);
  } catch (err) {
    console.warn('[poe2db] 拉取天赋树 JSON 失败:', err.message);
    return passives;
  }

  if (!twTree?.nodes || !cnTree?.nodes) return passives;

  // 按 (nameTw, nameCn, subCategory) 去重合并同名普通小点（保留关键大点与升华）
  const deduped = new Map();

  for (const [nodeId, twNode] of Object.entries(twTree.nodes)) {
    const cnNode = cnTree.nodes[nodeId];
    if (!twNode?.name || !cnNode?.name) continue;
    // 跳过职业起点占位
    if (twNode.classStartIndex !== undefined) continue;

    const twName = cleanText(twNode.name);
    const cnName = cleanText(cnNode.name);
    if (!twName || !cnName) continue;

    const usNode = usTree?.nodes?.[nodeId];
    const enName = cleanText(usNode?.name || '');

    let sub = '普通天赋';
    if (twNode.isKeystone) sub = '核心天赋';
    else if (twNode.ascendancyName) sub = `升华天赋 · ${cnNode.ascendancyName || twNode.ascendancyName}`;
    else if (twNode.isNotable) sub = '核心大点';
    else if (twNode.isJewelSocket) sub = '珠宝插槽';
    else if (twNode.isMastery) sub = '专精天赋';

    const descTw = Array.isArray(twNode.stats) ? twNode.stats.map(cleanText).filter(Boolean).join('；') : '';
    const descCn = Array.isArray(cnNode.stats) ? cnNode.stats.map(cleanText).filter(Boolean).join('；') : '';

    let iconUrl = directIconByNameTw.get(twName) || '';
    if (!iconUrl && twNode.icon) {
      const cleanIconPath = twNode.icon.replace(/^\/+/, '').replace(/\.(dds|png|webp)$/i, '');
      iconUrl = `${CDN_ORIGIN}/image/${cleanIconPath}.webp`;
    }

    const slug = directSlugByNameTw.get(twName) || '';
    const dedupKey = `${sub}::${twName}::${cnName}`;

    if (!deduped.has(dedupKey)) {
      deduped.set(dedupKey, {
        id: slug || `passive_${twNode.skill || nodeId}`,
        slug,
        cat: 'passive',
        sub,
        cn: cnName,
        tw: twName,
        en: enName || (slug ? slug.replace(/_/g, ' ') : ''),
        iconUrl,
        descCn,
        descTw
      });
    }
  }

  for (const item of deduped.values()) {
    passives.push(item);
  }

  console.log(`[poe2db] 天赋树去重采集 ${passives.length} 条`);
  return passives;
}

/**
 * 采集剧情章节首领与怪物条目
 */
async function collectActBosses() {
  const bosses = new Map(); // slug -> { slug, tw, cn, sub }
  const acts = ['Act_1', 'Act_2', 'Act_3', 'Act_4', 'Act_5', 'Act_6'];

  for (const act of acts) {
    const [twHtml, cnHtml] = await Promise.all([
      fetchText(`${POE2DB_ORIGIN}/tw/${act}`, { allow404: true }).catch(() => ''),
      fetchText(`${POE2DB_ORIGIN}/cn/${act}`, { allow404: true }).catch(() => '')
    ]);
    if (!twHtml) continue;

    const twNames = new Map();
    const $tw = cheerio.load(twHtml);
    $tw('tbody tr').each((_, tr) => {
      // 第3列（或含头目链接）提取
      $tw(tr)
        .find('td:nth-child(3) a[href^="/tw/"]')
        .each((__, a) => {
          const slug = extractSlugFromHref($tw(a).attr('href') || '');
          const name = cleanText($tw(a).text());
          if (slug && name) twNames.set(slug, name);
        });
    });

    const cnNames = new Map();
    if (cnHtml) {
      const $cn = cheerio.load(cnHtml);
      $cn('tbody tr').each((_, tr) => {
        $cn(tr)
          .find('td:nth-child(3) a[href^="/cn/"]')
          .each((__, a) => {
            const slug = extractSlugFromHref($cn(a).attr('href') || '');
            const name = cleanText($cn(a).text());
            if (slug && name) cnNames.set(slug, name);
          });
      });
    }

    for (const [slug, twName] of twNames.entries()) {
      bosses.set(slug, {
        slug,
        tw: twName,
        cn: cnNames.get(slug) || '',
        sub: `${act.replace('_', ' ')} 首领`,
        iconUrl: WORLD_BOSS_ICON
      });
    }
  }

  console.log(`[poe2db] 章节首领采集 ${bosses.size} 条`);
  return bosses;
}

/**
 * 括号深度平衡提取 new ModsView(...) 内的 JSON
 */
function extractModsViewJson(html) {
  const marker = 'new ModsView(';
  const idx = html.indexOf(marker);
  if (idx === -1) return null;

  let start = html.indexOf('{', idx + marker.length);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escape = false;
  let end = -1;

  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === '\\') {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        end = i + 1;
        break;
      }
    }
  }

  if (end === -1) return null;
  try {
    return JSON.parse(html.slice(start, end));
  } catch {
    return null;
  }
}

/**
 * 清洗词缀文本为标准化模板（数值区间统一替换为 #）
 */
function normalizeModText(rawHtml = '') {
  const $ = cheerio.load(`<div>${rawHtml}</div>`);
  let text = $.text();
  text = text.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
  // 将 (10–19) / (10-19) / 10–19 / 具体数字统一归一化为 #
  text = text
    .replace(/\(\s*[+-]?\d+(?:\.\d+)?\s*[–—\-~]\s*[+-]?\d+(?:\.\d+)?\s*\)/g, '#')
    .replace(/[+-]?\d+(?:\.\d+)?\s*[–—\-~]\s*[+-]?\d+(?:\.\d+)?/g, '#')
    .replace(/#%/g, '#%')
    .replace(/\s+/g, ' ')
    .trim();
  return text;
}

function extractModEntriesFromPayload(payload) {
  const map = new Map();
  if (!payload || typeof payload !== 'object') return map;

  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    if (typeof node.str === 'string' && (node.ModGenerationTypeID !== undefined || node.ModFamilyList)) {
      const genId = String(node.ModGenerationTypeID ?? '');
      const family = Array.isArray(node.ModFamilyList) ? node.ModFamilyList[0] || '' : '';
      const rawHoverTail = node.hover ? node.hover.split('/').pop() : '';
      const safeHoverTail = rawHoverTail && !rawHoverTail.startsWith('?') ? rawHoverTail : '';
      const code = node.Code || safeHoverTail || String(node.Level ?? '');
      const text = normalizeModText(node.str);
      if (text) {
        const key = `${genId}_${family}_${code}`;
        const genLabel =
          genId === '1' ? '前缀' : genId === '2' ? '后缀' : genId === '3' ? '固有/基底' : genId === '5' ? '腐化' : '词缀';
        if (!map.has(key)) {
          map.set(key, { key, text, genLabel, code: node.Code || safeHoverTail || '' });
        }
      }
      return;
    }
    for (const val of Object.values(node)) {
      if (val && typeof val === 'object') visit(val);
    }
  };

  visit(payload);
  return map;
}

/**
 * 备选 DOM 解析词缀
 */
function extractModEntriesFromDom(html) {
  const map = new Map();
  const $ = cheerio.load(html);
  $('div.mod-title[data-gengroup]').each((idx, el) => {
    const $el = $(el);
    const genGroup = $el.attr('data-gengroup') || String(idx);
    const clone = $el.clone();
    clone.find('.badge').remove();
    const text = normalizeModText(clone.html() || '');
    if (text) {
      const genLabel = genGroup.startsWith('1') ? '前缀' : genGroup.startsWith('2') ? '后缀' : '词缀';
      map.set(`${genGroup}_${idx}`, { key: genGroup, text, genLabel, code: genGroup });
    }
  });
  return map;
}

/**
 * 采集代表性槽位的全量词缀模板（tw / cn / us）
 */
async function collectModifiers() {
  const slots = [
    'Rings',
    'Amulets',
    'Belts',
    'Body_Armours',
    'Helmets',
    'Gloves',
    'Boots',
    'Shields',
    'One_Hand_Swords',
    'Bows',
    'Wands',
    'Staves',
    'Quivers',
    'Life_Flasks',
    'Jewels',
    'Waystones'
  ];

  const limiter = createLimiter(4);
  const deduped = new Map(); // `${twText}::${cnText}` -> record

  await Promise.all(
    slots.map((slot) =>
      limiter(async () => {
        try {
          const [twHtml, cnHtml, usHtml] = await Promise.all([
            fetchText(`${POE2DB_ORIGIN}/tw/${slot}`, { allow404: true }),
            fetchText(`${POE2DB_ORIGIN}/cn/${slot}`, { allow404: true }),
            fetchText(`${POE2DB_ORIGIN}/us/${slot}`, { allow404: true }).catch(() => '')
          ]);
          if (!twHtml || !cnHtml) return;

          const twJson = extractModsViewJson(twHtml);
          const cnJson = extractModsViewJson(cnHtml);
          const usJson = usHtml ? extractModsViewJson(usHtml) : null;

          const twMap = twJson ? extractModEntriesFromPayload(twJson) : extractModEntriesFromDom(twHtml);
          const cnMap = cnJson ? extractModEntriesFromPayload(cnJson) : extractModEntriesFromDom(cnHtml);
          const usMap = usJson ? extractModEntriesFromPayload(usJson) : new Map();

          for (const [k, twItem] of twMap.entries()) {
            const cnItem = cnMap.get(k);
            if (!cnItem) continue;
            const usItem = usMap.get(k);
            const dedupKey = `${twItem.text}::${cnItem.text}`;
            if (!deduped.has(dedupKey)) {
              const normCn = cnItem.text.replace(/\d+(?:\.\d+)?/g, '#').replace(/\s+/g, '');
              const normTw = twItem.text.replace(/\d+(?:\.\d+)?/g, '#').replace(/\s+/g, '');
              deduped.set(dedupKey, {
                id: `mod_${deduped.size + 1}`,
                slug: slot,
                cat: 'modifier',
                sub: `${twItem.genLabel}`,
                cn: cnItem.text,
                tw: twItem.text,
                en: usItem?.text || twItem.code || '',
                iconUrl: '',
                modNorm: `${normCn}|${normTw}`
              });
            }
          }
        } catch (err) {
          console.warn(`[poe2db] 采集词缀槽位 ${slot} 失败:`, err.message);
        }
      })
    )
  );

  const list = Array.from(deduped.values());
  console.log(`[poe2db] 去重词缀模板共采集 ${list.length} 条`);
  return list;
}

/**
 * PoE2DB 全量采集主入口
 */
export async function collectPoe2db() {
  const [autoData, iconMap, passives, actBosses, modifiers] = await Promise.all([
    fetchAutocompleteData(),
    collectItemAndGemIcons(),
    collectPassives(),
    collectActBosses(),
    collectModifiers()
  ]);

  const twList = autoData.tw || [];
  const cnList = autoData.cn || [];
  const usList = autoData.us || [];

  const bySlug = new Map();

  const ensureEntry = (slug) => {
    if (!bySlug.has(slug)) {
      bySlug.set(slug, {
        slug,
        cat: '',
        sub: '',
        tw: '',
        cn: '',
        en: '',
        iconUrl: '',
        gemIconUrl: '',
        descCn: '',
        descTw: ''
      });
    }
    return bySlug.get(slug);
  };

  for (const item of twList) {
    if (!item?.value) continue;
    const cat = classifyDesc(item.desc, item.class);
    if (!cat) continue;
    const entry = ensureEntry(item.value);
    entry.tw = cleanText(item.label);
    entry.cat = entry.cat || cat;
    entry.sub = entry.sub || cleanText(item.desc);
  }

  for (const item of cnList) {
    if (!item?.value) continue;
    const cat = classifyDesc(item.desc, item.class);
    if (!cat) continue;
    const entry = ensureEntry(item.value);
    entry.cn = cleanText(item.label);
    entry.cat = entry.cat || cat;
    if (!entry.sub || entry.sub === 'Keywords') {
      entry.sub = cleanText(item.desc) || entry.sub;
    }
  }

  for (const item of usList) {
    if (!item?.value || !bySlug.has(item.value)) continue;
    const entry = bySlug.get(item.value);
    entry.en = cleanText(item.label);
  }

  // 合并列表页精确图标
  for (const [slug, iconInfo] of iconMap.entries()) {
    const entry = bySlug.get(slug);
    if (entry) {
      entry.iconUrl = iconInfo.iconUrl;
      if (iconInfo.cat) entry.cat = iconInfo.cat;
      if (iconInfo.sub) entry.sub = iconInfo.sub;
      if (!entry.tw && iconInfo.titleTw) entry.tw = iconInfo.titleTw;
    } else if (iconInfo.cat && iconInfo.titleTw) {
      const newEntry = ensureEntry(slug);
      newEntry.cat = iconInfo.cat;
      newEntry.sub = iconInfo.sub || iconInfo.cat;
      newEntry.tw = iconInfo.titleTw;
      newEntry.iconUrl = iconInfo.iconUrl;
    }
  }

  // 合并章节首领并赋予统一首领图标
  for (const [slug, boss] of actBosses.entries()) {
    const entry = ensureEntry(slug);
    entry.cat = 'boss';
    entry.sub = boss.sub;
    entry.tw = entry.tw || boss.tw;
    entry.cn = entry.cn || boss.cn;
    entry.iconUrl = entry.iconUrl || boss.iconUrl;
  }

  // 给无图的怪物/首领词条也补齐首领标志图
  for (const entry of bySlug.values()) {
    if (entry.cat === 'boss' && !entry.iconUrl) {
      entry.iconUrl = WORLD_BOSS_ICON;
    }
    if (!entry.en) {
      try {
        entry.en = decodeURIComponent(entry.slug).replace(/_/g, ' ');
      } catch {
        entry.en = entry.slug.replace(/_/g, ' ');
      }
    }
  }

  return {
    bySlug,
    passives,
    modifiers
  };
}
