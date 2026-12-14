import fs from 'node:fs/promises';
import path from 'node:path';
import * as cheerio from 'cheerio';
import * as OpenCC from 'opencc-js';
import { pinyin } from 'pinyin-pro';
import { fetchJson, fetchText } from './utils/http.js';
import { downloadAllIcons } from './download-icons.js';

const ROOT_DIR = process.cwd();
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const ICONS_DIR = path.join(PUBLIC_DIR, 'icons');
const DATA_DIR = path.join(PUBLIC_DIR, 'data');

const POE2DB_ORIGIN = 'https://poe2db.tw';
const CDN_ORIGIN = 'https://cdn.poe2db.tw';
const CAIMOGU_ORIGIN = 'https://poe2cn.caimogu.cc';

const FALLBACK_AUTOCOMPLETE = {
  tw: `${CDN_ORIGIN}/json/autocompletecb_tw.f3255f9c8d53abb9.json`,
  cn: `${CDN_ORIGIN}/json/autocompletecb_cn.f290f90b5db798bd.json`
};

const twToCn = OpenCC.Converter({ from: 'tw', to: 'cn' });

// 10 大官方切石（Gemcutting）武器/流派顺序与简繁名称
const GEMCUTTING_WEAPONS = [
  { key: '秘术', cn: '秘术', tw: '秘巫', aliases: ['秘术', '秘巫', 'Occult'] },
  { key: '弓', cn: '弓', tw: '弓', aliases: ['弓', 'Bow'] },
  { key: '剑', cn: '剑', tw: '劍', aliases: ['剑', '劍', 'Sword'] },
  {
    key: '匕首与陷阱',
    cn: '匕首与陷阱',
    tw: '匕首及陷阱',
    aliases: ['匕首与陷阱', '匕首及陷阱', '匕首和陷阱', 'Dagger & Trap']
  },
  { key: '锤', cn: '锤', tw: '錘', aliases: ['锤', '錘', 'Mace'] },
  { key: '元素', cn: '元素', tw: '元素', aliases: ['元素', 'Elemental'] },
  { key: '战矛', cn: '战矛', tw: '長矛', aliases: ['战矛', '長矛', 'Spear'] },
  { key: '战弩', cn: '战弩', tw: '十字弓', aliases: ['战弩', '十字弓', 'Crossbow'] },
  { key: '节杖', cn: '节杖', tw: '細杖', aliases: ['节杖', '細杖', 'Quarterstaff'] },
  { key: '原始', cn: '原始', tw: '原始', aliases: ['原始', 'Primal'] }
];

// 全部标准流派/武器表头映射（含仅出现在辅助宝石的斧、链锤）
const TABLE_HEADER_SUB_MAP = new Map();
for (const w of GEMCUTTING_WEAPONS) {
  for (const a of w.aliases) TABLE_HEADER_SUB_MAP.set(a, w.key);
}
TABLE_HEADER_SUB_MAP.set('斧', '斧与链锤');
TABLE_HEADER_SUB_MAP.set('Axe', '斧与链锤');
TABLE_HEADER_SUB_MAP.set('鏈錘', '斧与链锤');
TABLE_HEADER_SUB_MAP.set('链锤', '斧与链锤');
TABLE_HEADER_SUB_MAP.set('Flail', '斧与链锤');

const INHERENT_HEADER_MAP = new Map([
  ['UniqueItems', '传奇装备技能'],
  ['ItemInherentSkills', '武器基底技能'],
  ['PassiveSkills', '升华天赋技能'],
  ['CharacterMeleeSkills', '基础近战'],
  ['Kalguuran', '卡古兰技能']
]);

const GEM_AUTO_DESCS = new Set([
  '技能寶石',
  '技能宝石',
  'Skill Gems',
  '精神寶石',
  '精神宝石',
  'Spirit Gems',
  '輔助寶石',
  '辅助宝石',
  'Support Gems',
  '族裔輔助',
  '血脉辅助',
  'Lineage Supports',
  'Meta Skill Gem'
]);

function cleanText(str = '') {
  return str.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
}

function hasChinese(str = '') {
  return /[\u4e00-\u9fff]/.test(str);
}

function normalizeIconUrl(src = '', origin = CDN_ORIGIN) {
  if (!src) return '';
  const s = src.trim();
  if (s.startsWith('//')) return `https:${s}`;
  if (s.startsWith('/')) return `${origin}${s}`;
  return s;
}

function extractSlugFromPoe2dbHref(href = '') {
  if (!href) return '';
  const noQuery = href.split('#')[0].split('?')[0];
  const m = noQuery.match(/^(?:https?:\/\/poe2db\.tw)?\/(?:tw|cn|us|en)\/([^/]+)$/);
  if (m) return m[1];
  if (!noQuery.startsWith('http') && !noQuery.startsWith('/') && !noQuery.includes(':')) {
    return noQuery;
  }
  return '';
}

function extractSlugFromCaimoguHref(href = '') {
  const m = href.match(/\/p\/([^/?#]+)\.html/);
  return m ? m[1] : '';
}

function extractColorFromClass(cls = '') {
  if (cls.includes('gem_red')) return 'red';
  if (cls.includes('gem_green')) return 'green';
  if (cls.includes('gem_blue')) return 'blue';
  return '';
}

function toPinyinPair(text = '') {
  if (!text || !hasChinese(text)) return { full: '', abbr: '' };
  try {
    const clean = text.replace(/[^\u4e00-\u9fffa-zA-Z0-9]/g, '');
    if (!clean) return { full: '', abbr: '' };
    const full = pinyin(clean, { toneType: 'none', type: 'array' }).join('').toLowerCase();
    const abbr = pinyin(clean, { pattern: 'first', toneType: 'none', type: 'array' }).join('').toLowerCase();
    return { full, abbr };
  } catch {
    return { full: '', abbr: '' };
  }
}

function buildSearchString({ cn, alias, tw, en, subs, tagsCn, tagsTw, descCn, descTw }) {
  const parts = new Set();
  const add = (val) => {
    if (!val) return;
    const lower = val.toLowerCase().trim();
    if (lower) parts.add(lower);
  };

  const twAsCn = tw ? twToCn(tw) : '';
  add(cn);
  add(tw);
  add(twAsCn);
  add(en);
  for (const s of subs || []) add(s);
  for (const a of alias || []) add(a);
  for (const t of tagsCn || []) add(t);
  for (const t of tagsTw || []) {
    add(t);
    add(twToCn(t));
  }

  for (const zh of [cn, twAsCn, ...(alias || [])]) {
    const py = toPinyinPair(zh);
    add(py.full);
    add(py.abbr);
  }

  if (descCn) add(descCn);
  if (descTw) {
    add(descTw);
    add(twToCn(descTw));
  }

  return Array.from(parts).join('|');
}

/**
 * 解析 PoE2DB 单个宝石页面：
 * - Table #0 (Gemcutting 切石面板总表)
 * - 分流派/武器 table (#1+)
 * - 详情卡片 div.d-flex.border-top
 */
function parsePoe2dbGemPage(html, lang, sourceCat, weaponIconUrlMap) {
  const $ = cheerio.load(html);
  const parsed = new Map();

  const ensure = (slug) => {
    if (!parsed.has(slug)) {
      parsed.set(slug, {
        slug,
        name: '',
        color: '',
        tier: 0,
        iconUrl: '',
        is4kIcon: false,
        tags: [],
        desc: '',
        droppedBy: '',
        weaponSubs: new Set(),
        inherentSub: '',
        inGemcutting: false,
        gemcuttingCat: '',
        placements: [] // { sub, tier, order }
      });
    }
    return parsed.get(slug);
  };

  const linkSelector = `a[href^="/${lang}/"], a[href]:not([href^="/"])`;

  // 1. 解析 Table #0 (Gemcutting 切石总表)
  const $tbl0 = $('table').eq(0);
  if ($tbl0.length) {
    if (sourceCat === 'skill' || sourceCat === 'spirit') {
      $tbl0.find('tbody tr').each((_, tr) => {
        const $tds = $(tr).find('td');
        if ($tds.length < 3) return;

        const rawWeapon = cleanText($tds.eq(0).text());
        const weaponKey = TABLE_HEADER_SUB_MAP.get(rawWeapon) || '';
        const wImg = $tds.eq(0).find('img').attr('src') || '';
        if (weaponKey && wImg && !weaponIconUrlMap.has(weaponKey)) {
          weaponIconUrlMap.set(weaponKey, normalizeIconUrl(wImg));
        }

        const tier = Number(cleanText($tds.eq(1).text())) || 0;

        $tds
          .eq(2)
          .find('div.d-inline-block')
          .each((order, box) => {
            const $box = $(box);
            const $capLink = $box.find('figcaption a[href]').first();
            const $anyLink = $capLink.length ? $capLink : $box.find('a[href]').first();
            const slug = extractSlugFromPoe2dbHref($anyLink.attr('href') || '');
            if (!slug) return;

            const entry = ensure(slug);
            entry.inGemcutting = true;
            entry.gemcuttingCat = sourceCat;
            if (tier && !entry.tier) entry.tier = tier;

            const name = cleanText($capLink.text());
            if (name && !entry.name) entry.name = name;

            const color = extractColorFromClass($capLink.attr('class') || '');
            if (color && !entry.color) entry.color = color;

            const imgSrc = $box.find('img[src]').first().attr('src') || '';
            if (imgSrc && !imgSrc.toLowerCase().includes('gemcuttingicon')) {
              const norm = normalizeIconUrl(imgSrc);
              const is4k = norm.toLowerCase().includes('/4k/');
              if (!entry.iconUrl || (is4k && !entry.is4kIcon)) {
                entry.iconUrl = norm;
                entry.is4kIcon = is4k;
              }
            }

            if (weaponKey) {
              entry.weaponSubs.add(weaponKey);
              const dup = entry.placements.some((p) => p.sub === weaponKey && p.tier === tier);
              if (!dup) {
                entry.placements.push({ sub: weaponKey, tier, order });
              }
            }
          });
      });
    } else if (sourceCat === 'support') {
      $tbl0.find('tbody tr').each((_, tr) => {
        const $tds = $(tr).find('td');
        if ($tds.length < 2) return;
        const tier = Number(cleanText($tds.eq(0).text())) || 0;
        $tds
          .eq(1)
          .find('div.d-inline-block')
          .each((__, box) => {
            const $box = $(box);
            const $capLink = $box.find('figcaption a[href]').first();
            const $anyLink = $capLink.length ? $capLink : $box.find('a[href]').first();
            const slug = extractSlugFromPoe2dbHref($anyLink.attr('href') || '');
            if (!slug) return;

            const entry = ensure(slug);
            if (tier && !entry.tier) entry.tier = tier;
            const name = cleanText($capLink.text());
            if (name && !entry.name) entry.name = name;
            const color = extractColorFromClass($capLink.attr('class') || '');
            if (color && !entry.color) entry.color = color;
            const imgSrc = $box.find('img[src]').first().attr('src') || '';
            if (imgSrc) {
              const norm = normalizeIconUrl(imgSrc);
              const is4k = norm.toLowerCase().includes('/4k/');
              if (!entry.iconUrl || (is4k && !entry.is4kIcon)) {
                entry.iconUrl = norm;
                entry.is4kIcon = is4k;
              }
            }
          });
      });
    }
  }

  // 2. 扫描分表 table（#1+，提取多流派归属、来源子类、行内图标与标签）
  $('table').each((tblIdx, tbl) => {
    if (tblIdx === 0 && (sourceCat === 'skill' || sourceCat === 'spirit' || sourceCat === 'support')) {
      return;
    }
    const $tbl = $(tbl);
    const th1 = cleanText($tbl.find('thead th').eq(1).text());
    if (!th1 || th1 === '階級' || th1 === '等阶' || th1 === 'Tier' || th1 === '寶石' || th1 === '宝石' || th1 === 'Socket Number') {
      return;
    }

    const weaponSub = TABLE_HEADER_SUB_MAP.get(th1) || '';
    const inherentSub = INHERENT_HEADER_MAP.get(th1) || '';

    $tbl.find('tbody tr').each((__, tr) => {
      const $tr = $(tr);
      let targetSlug = '';
      let targetLink = null;

      $tr.find(linkSelector).each((___, a) => {
        const href = $(a).attr('href') || '';
        const slug = extractSlugFromPoe2dbHref(href);
        if (!slug || slug.includes('/')) return;
        const text = cleanText($(a).text());
        if (text && !targetLink) {
          targetSlug = slug;
          targetLink = $(a);
        } else if (!targetSlug) {
          targetSlug = slug;
        }
      });

      if (!targetSlug) return;
      const entry = ensure(targetSlug);

      // 对于非技能石（如辅助石）或尚未从 Table #0 获得流派的精神石，收集多流派列表
      if (weaponSub && (!entry.inGemcutting || sourceCat !== 'skill')) {
        entry.weaponSubs.add(weaponSub);
      }
      if (inherentSub && !entry.inherentSub) {
        entry.inherentSub = inherentSub;
      }

      if (targetLink) {
        const linkName = cleanText(targetLink.text());
        if (linkName && !entry.name) entry.name = linkName;
        const color = extractColorFromClass(targetLink.attr('class') || '');
        if (color && !entry.color) entry.color = color;
      }

      if (!entry.color) {
        $tr.find('a').each((___, a) => {
          const c = extractColorFromClass($(a).attr('class') || '');
          if (c) {
            entry.color = c;
            return false;
          }
        });
      }

      $tr.find('img[src], img[data-src]').each((___, img) => {
        const src = $(img).attr('src') || $(img).attr('data-src') || '';
        if (!src) return;
        const lower = src.toLowerCase();
        if (lower.includes('gemcuttingicon') || lower.includes('favicon')) return;
        const norm = normalizeIconUrl(src);
        const is4k = lower.includes('/4k/');
        if (!entry.iconUrl || (is4k && !entry.is4kIcon)) {
          entry.iconUrl = norm;
          entry.is4kIcon = is4k;
        }
        return false;
      });

      const tdText = cleanText($tr.find('td').last().text());
      const tierMatch = tdText.match(/\((\d+)\)/);
      if (tierMatch && !entry.tier) {
        entry.tier = Number(tierMatch[1]);
      }

      const tags = [];
      $tr.find('.gem_tags span.KeywordPopups').each((___, sp) => {
        const t = cleanText($(sp).text());
        if (t) tags.push(t);
      });
      if (tags.length > 0 && entry.tags.length === 0) {
        entry.tags = Array.from(new Set(tags));
      }
    });
  });

  // 3. 扫描详情卡片 div.d-flex.border-top
  $('div.d-flex.border-top').each((_, el) => {
    const $el = $(el);
    const $titleLink = $el.find('.flex-grow-1 a[href]').first();
    const $imgLink = $el.find('.flex-shrink-0 a[href]').first();
    const $mainLink = $titleLink.length ? $titleLink : $imgLink;
    if (!$mainLink.length) return;

    const slug = extractSlugFromPoe2dbHref($mainLink.attr('href') || '');
    if (!slug || slug.includes('/')) return;

    const entry = ensure(slug);
    const name = cleanText($titleLink.text() || $mainLink.text());
    if (name) entry.name = name;

    const color = extractColorFromClass($mainLink.attr('class') || $imgLink.attr('class') || '');
    if (color) entry.color = color;

    const imgSrc = $el.find('.flex-shrink-0 img').first().attr('src') || '';
    if (imgSrc && !imgSrc.toLowerCase().includes('gemcuttingicon')) {
      const norm = normalizeIconUrl(imgSrc);
      const is4k = norm.toLowerCase().includes('/4k/');
      if (!entry.iconUrl || is4k || !entry.is4kIcon) {
        entry.iconUrl = norm;
        entry.is4kIcon = is4k;
      }
    }

    const tags = [];
    $el.find('.default span.KeywordPopups').each((__, sp) => {
      const t = cleanText($(sp).text());
      if (t) tags.push(t);
    });
    if (tags.length > 0) {
      entry.tags = Array.from(new Set(tags));
    }

    const bodyClone = $el.find('.flex-grow-1').clone();
    const rawBodyText = cleanText(bodyClone.text());
    const tierMatch = rawBodyText.match(/(?:階級|阶級|等阶|Tier)\s*[:：]\s*(\d+)/i);
    if (tierMatch && !entry.tier) {
      entry.tier = Number(tierMatch[1]);
    }
    const dropMatch = rawBodyText.match(/Dropped by:\s*(.+)$/i);
    if (dropMatch) {
      entry.droppedBy = cleanText(dropMatch[1]);
    }

    bodyClone.children('div').first().remove();
    bodyClone.find('.default').remove();
    bodyClone.children('div').each((__, div) => {
      const t = cleanText($(div).text());
      if (/^(?:階級|阶級|等阶|Tier)\s*[:：]/i.test(t) || t.startsWith('Dropped by:')) {
        $(div).remove();
      }
    });
    let desc = cleanText(bodyClone.text());
    desc = desc.replace(/Dropped by:.+$/i, '').trim();
    if (desc && !entry.desc) {
      entry.desc = desc.length > 140 ? `${desc.slice(0, 137)}...` : desc;
    }
  });

  return parsed;
}

async function collectPoe2dbGems() {
  const pageConfigs = [
    { path: 'Skill_Gems', sourceCat: 'skill' },
    { path: 'Spirit_Gems', sourceCat: 'spirit' },
    { path: 'Support_Gems', sourceCat: 'support' },
    { path: 'Lineage_Supports', sourceCat: 'lineage' }
  ];

  const gemsBySlug = new Map();
  const weaponIconUrlMap = new Map();

  const ensureGem = (slug) => {
    if (!gemsBySlug.has(slug)) {
      gemsBySlug.set(slug, {
        slug,
        sourceCats: new Set(),
        tw: '',
        cn: '',
        en: '',
        color: '',
        tier: 0,
        iconUrl: '',
        is4kIcon: false,
        tagsTw: [],
        tagsCn: [],
        descTw: '',
        descCn: '',
        droppedBy: '',
        weaponSubs: new Set(),
        inherentSub: '',
        inGemcutting: false,
        gemcuttingCat: '',
        placements: [],
        autoDesc: ''
      });
    }
    return gemsBySlug.get(slug);
  };

  for (const cfg of pageConfigs) {
    console.log(`[poe2db] 采集宝石页面 /${cfg.path} (tw/cn/us)...`);
    const [twHtml, cnHtml, usHtml] = await Promise.all([
      fetchText(`${POE2DB_ORIGIN}/tw/${cfg.path}`, { allow404: true }),
      fetchText(`${POE2DB_ORIGIN}/cn/${cfg.path}`, { allow404: true }),
      fetchText(`${POE2DB_ORIGIN}/us/${cfg.path}`, { allow404: true }).catch(() => '')
    ]);

    const twMap = twHtml ? parsePoe2dbGemPage(twHtml, 'tw', cfg.sourceCat, weaponIconUrlMap) : new Map();
    const cnMap = cnHtml ? parsePoe2dbGemPage(cnHtml, 'cn', cfg.sourceCat, weaponIconUrlMap) : new Map();
    const usMap = usHtml ? parsePoe2dbGemPage(usHtml, 'us', cfg.sourceCat, weaponIconUrlMap) : new Map();

    const allSlugs = new Set([...twMap.keys(), ...cnMap.keys(), ...usMap.keys()]);
    for (const slug of allSlugs) {
      const g = ensureGem(slug);
      g.sourceCats.add(cfg.sourceCat);

      const tw = twMap.get(slug);
      const cn = cnMap.get(slug);
      const us = usMap.get(slug);

      for (const side of [tw, cn, us]) {
        if (!side) continue;
        if (side.inGemcutting) {
          g.inGemcutting = true;
          if (!g.gemcuttingCat || side.gemcuttingCat === 'spirit') {
            g.gemcuttingCat = side.gemcuttingCat;
          }
        }
        for (const ws of side.weaponSubs) g.weaponSubs.add(ws);
        if (side.inherentSub && !g.inherentSub) g.inherentSub = side.inherentSub;
        if (side.placements.length > 0 && g.placements.length === 0) {
          g.placements = side.placements;
        }
      }

      if (tw) {
        if (tw.name && !g.tw) g.tw = tw.name;
        if (tw.color && !g.color) g.color = tw.color;
        if (tw.tier && !g.tier) g.tier = tw.tier;
        if (tw.iconUrl && (!g.iconUrl || (tw.is4kIcon && !g.is4kIcon))) {
          g.iconUrl = tw.iconUrl;
          g.is4kIcon = tw.is4kIcon;
        }
        if (tw.tags.length > g.tagsTw.length) g.tagsTw = tw.tags;
        if (tw.desc && !g.descTw) g.descTw = tw.desc;
        if (tw.droppedBy && !g.droppedBy) g.droppedBy = tw.droppedBy;
      }

      if (cn) {
        if (cn.name && !g.cn) g.cn = cn.name;
        if (cn.color && !g.color) g.color = cn.color;
        if (cn.tier && !g.tier) g.tier = cn.tier;
        if (cn.iconUrl && (!g.iconUrl || (cn.is4kIcon && !g.is4kIcon))) {
          g.iconUrl = cn.iconUrl;
          g.is4kIcon = cn.is4kIcon;
        }
        if (cn.tags.length > g.tagsCn.length) g.tagsCn = cn.tags;
        if (cn.desc && !g.descCn) g.descCn = cn.desc;
      }

      if (us && us.name && !g.en) {
        g.en = us.name;
      }
    }
  }

  // 补充 autocompletecb 中的宝石词条
  const [twAuto, cnAuto] = await Promise.all([
    fetchJson(FALLBACK_AUTOCOMPLETE.tw).catch(() => []),
    fetchJson(FALLBACK_AUTOCOMPLETE.cn).catch(() => [])
  ]);

  for (const item of twAuto || []) {
    if (!item?.value) continue;
    if (!GEM_AUTO_DESCS.has(item.desc) && item.class !== 'gemitem') continue;
    const g = ensureGem(item.value);
    if (!g.tw) g.tw = cleanText(item.label);
    if (!g.autoDesc) g.autoDesc = cleanText(item.desc);
  }

  for (const item of cnAuto || []) {
    if (!item?.value) continue;
    if (!GEM_AUTO_DESCS.has(item.desc) && item.class !== 'gemitem') continue;
    const g = ensureGem(item.value);
    if (!g.cn) g.cn = cleanText(item.label);
    if (!g.autoDesc) g.autoDesc = cleanText(item.desc);
  }

  console.log(`[poe2db] 宝石专项采集共 ${gemsBySlug.size} 条，切石流派图标 ${weaponIconUrlMap.size} 个`);
  return { gemsBySlug, weaponIconUrlMap };
}

async function collectCaimoguGems() {
  const cmGems = new Map();

  const ensureCm = (slug) => {
    if (!cmGems.has(slug)) {
      cmGems.set(slug, {
        slug,
        cn: '',
        tabCat: '',
        color: '',
        gemIconUrl: '',
        tagsCn: [],
        searchType: ''
      });
    }
    return cmGems.get(slug);
  };

  try {
    const html = await fetchText(`${CAIMOGU_ORIGIN}/skills.html`);
    const $ = cheerio.load(html);

    const tabCatMap = ['skill', 'support', 'spirit'];
    $('.skill-header-content-item').each((tabIdx, tabEl) => {
      const tabCat = tabCatMap[tabIdx] || 'skill';
      const $tab = $(tabEl);

      const leftLabels = [];
      $tab.find('.skill-page-left-item').each((_, lEl) => {
        leftLabels.push(cleanText($(lEl).text()));
      });

      $tab.find('.list-item').each((grpIdx, grpEl) => {
        const label = leftLabels[grpIdx] || '';
        const groupColor = label.includes('红类')
          ? 'red'
          : label.includes('绿类')
          ? 'green'
          : label.includes('蓝类')
          ? 'blue'
          : '';

        $(grpEl)
          .find('.item')
          .each((__, itemEl) => {
            const $item = $(itemEl);
            const $a = $item.find('a.skill-name, a[href*="/p/"]').first();
            const slug = extractSlugFromCaimoguHref($a.attr('href') || '');
            if (!slug) return;

            const entry = ensureCm(slug);
            entry.cn = cleanText($a.text()) || entry.cn;
            entry.tabCat = tabCat;
            if (groupColor && !entry.color) entry.color = groupColor;

            const imgSrc = $item.find('img').first().attr('src') || '';
            if (imgSrc) entry.gemIconUrl = normalizeIconUrl(imgSrc, CAIMOGU_ORIGIN);

            const tags = [];
            $item.find('.skill-describe span.keyword-popup').each((___, sp) => {
              const t = cleanText($(sp).text());
              if (t) tags.push(t);
            });
            if (tags.length > 0 && entry.tagsCn.length === 0) {
              entry.tagsCn = Array.from(new Set(tags));
            }
          });
      });
    });

    console.log(`[caimogu] /skills.html 解析宝石与颜色分组 ${cmGems.size} 条`);
  } catch (err) {
    console.warn('[caimogu] 解析 /skills.html 失败:', err.message);
  }

  try {
    const res = await fetchJson(`${CAIMOGU_ORIGIN}/search/data`, {
      method: 'POST',
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Referer: `${CAIMOGU_ORIGIN}/skills.html`,
        Origin: CAIMOGU_ORIGIN
      },
      body: '{}'
    });

    const list = res?.data?.poe2_db || [];
    let gemCount = 0;
    for (const item of list) {
      const t = item?.type || '';
      if (!t.includes('宝石') && !t.includes('升华技能')) continue;
      if (!item?.key || !item?.name) continue;
      const entry = ensureCm(item.key);
      entry.cn = cleanText(item.name);
      entry.searchType = cleanText(t);
      gemCount++;
    }
    console.log(`[caimogu] /search/data 提取国服宝石/升华技能译名 ${gemCount} 条`);
  } catch (err) {
    console.warn('[caimogu] /search/data 失败:', err.message);
  }

  return cmGems;
}

const WEAPON_KEY_ORDER = new Map(GEMCUTTING_WEAPONS.map((w, idx) => [w.key, idx]));

function sortSubs(arr) {
  return Array.from(new Set(arr)).sort((a, b) => {
    const ia = WEAPON_KEY_ORDER.has(a) ? WEAPON_KEY_ORDER.get(a) : 999;
    const ib = WEAPON_KEY_ORDER.has(b) ? WEAPON_KEY_ORDER.get(b) : 999;
    return ia - ib || a.localeCompare(b);
  });
}

/**
 * 确定每颗宝石的一级大类 (cat) 与多流派子类数组 (subs)
 */
function resolveCategoryAndSubs(dbEntry, cmEntry) {
  const sourceCats = dbEntry?.sourceCats || new Set();
  const autoDesc = dbEntry?.autoDesc || '';
  const weaponSubs = dbEntry?.weaponSubs ? Array.from(dbEntry.weaponSubs) : [];
  const inherentSub = dbEntry?.inherentSub || '';
  const cmType = cmEntry?.searchType || '';

  // 1. 血脉辅助
  if (sourceCats.has('lineage') || autoDesc === '族裔輔助' || autoDesc === '血脉辅助' || autoDesc === 'Lineage Supports') {
    const subs = weaponSubs.length
      ? sortSubs(weaponSubs)
      : [dbEntry?.droppedBy && !dbEntry.droppedBy.toLowerCase().includes('global') ? '首领专属血脉' : '全域血脉'];
    return { cat: 'lineage', subs };
  }

  // 2. 精神宝石（切石精神表、Spirit_Gems 独立表、踩蘑菇精神 Tab 或 Meta Skill Gem）
  if (
    dbEntry?.gemcuttingCat === 'spirit' ||
    sourceCats.has('spirit') ||
    cmEntry?.tabCat === 'spirit' ||
    autoDesc.includes('精神') ||
    autoDesc === 'Meta Skill Gem'
  ) {
    const subs = weaponSubs.length
      ? sortSubs(weaponSubs)
      : [autoDesc === 'Meta Skill Gem' ? '非凡触发' : '通用精魂'];
    return { cat: 'spirit', subs };
  }

  // 3. 纯净切石技能宝石（严格对应 Skill_Gems Table #0 10 大切石流派）
  if (dbEntry?.gemcuttingCat === 'skill') {
    return {
      cat: 'skill',
      subs: weaponSubs.length ? sortSubs(weaponSubs) : ['秘术']
    };
  }

  // 4. 辅助宝石
  if (
    sourceCats.has('support') ||
    cmEntry?.tabCat === 'support' ||
    autoDesc.includes('輔助') ||
    autoDesc.includes('辅助') ||
    autoDesc.includes('Support')
  ) {
    return {
      cat: 'support',
      subs: weaponSubs.length ? sortSubs(weaponSubs) : ['通用辅助']
    };
  }

  // 5. 自带/衍生技能（传奇装备、武器基底、升华天赋、基础近战、卡古兰、灵药及非切石衍生技能）
  return {
    cat: 'inherent',
    subs: [inherentSub || (cmType.includes('升华技能') ? '升华天赋技能' : '其他衍生技能')]
  };
}

async function main() {
  const startAt = Date.now();
  console.log('=== 开始构建 PoE2 宝石专项（含切石面板子类）简繁英对照词典 ===');

  const [{ gemsBySlug, weaponIconUrlMap }, caimoguGems] = await Promise.all([
    collectPoe2dbGems(),
    collectCaimoguGems()
  ]);

  const allSlugs = new Set([...gemsBySlug.keys(), ...caimoguGems.keys()]);
  const mergedRecords = [];

  for (const slug of allSlugs) {
    const db = gemsBySlug.get(slug);
    const cm = caimoguGems.get(slug);

    const twName = db?.tw || '';
    let cnName = db?.cn || '';
    const aliases = [];

    if (cm?.cn && hasChinese(cm.cn)) {
      const normalizedCm = twToCn(cm.cn);
      if (cnName && cnName !== normalizedCm) {
        aliases.push(cnName);
      }
      cnName = normalizedCm;
    }

    if (!cnName && !twName) continue;
    if (!cnName && twName) cnName = twToCn(twName);

    const { cat, subs } = resolveCategoryAndSubs(db, cm);
    const color = db?.color || cm?.color || 'none';
    const tagsCn = (db?.tagsCn?.length ? db.tagsCn : cm?.tagsCn || []).map((t) => twToCn(t));
    const tagsTw = db?.tagsTw || [];

    let enName = db?.en || '';
    if (!enName) {
      try {
        enName = decodeURIComponent(slug).replace(/_/g, ' ');
      } catch {
        enName = slug.replace(/_/g, ' ');
      }
    }

    mergedRecords.push({
      id: slug,
      cat,
      subs,
      sub: subs.join(' / '),
      color,
      tier: db?.tier || 0,
      placements: (db?.placements || []).map((p) => [p.sub, p.tier, p.order]),
      cn: cnName,
      alias: Array.from(new Set(aliases)),
      tw: twName,
      en: enName,
      tagsCn,
      tagsTw,
      descCn: db?.descCn || '',
      descTw: db?.descTw || '',
      droppedBy: db?.droppedBy || '',
      iconUrl: db?.iconUrl || cm?.gemIconUrl || '',
      gemIconUrl: cm?.gemIconUrl || '',
      hasCm: cm ? 1 : 0
    });
  }

  // 下载并复用本地图标（含 10 大切石流派官方图标）
  const allIconUrls = [...weaponIconUrlMap.values()];
  for (const r of mergedRecords) {
    if (r.iconUrl) allIconUrls.push(r.iconUrl);
    if (r.gemIconUrl) allIconUrls.push(r.gemIconUrl);
  }
  const { urlToLocal, stats: iconStats } = await downloadAllIcons(allIconUrls, ICONS_DIR);

  const weapons = GEMCUTTING_WEAPONS.map((w) => ({
    key: w.key,
    cn: w.cn,
    tw: w.tw,
    label: w.cn === w.tw ? w.cn : `${w.cn}/${w.tw}`,
    icon: weaponIconUrlMap.has(w.key) ? urlToLocal.get(weaponIconUrlMap.get(w.key)) || '' : ''
  }));

  const categoryCounts = {
    skill: 0,
    spirit: 0,
    support: 0,
    lineage: 0,
    inherent: 0
  };
  const subCounts = {};
  const colorCounts = { red: 0, green: 0, blue: 0, none: 0 };

  const gems = mergedRecords.map((r) => {
    categoryCounts[r.cat] = (categoryCounts[r.cat] || 0) + 1;
    for (const s of r.subs) {
      subCounts[s] = (subCounts[s] || 0) + 1;
    }
    colorCounts[r.color] = (colorCounts[r.color] || 0) + 1;

    let localIcon = r.iconUrl ? urlToLocal.get(r.iconUrl) || '' : '';
    const localGemIcon = r.gemIconUrl ? urlToLocal.get(r.gemIconUrl) || '' : '';
    if (!localIcon && localGemIcon) localIcon = localGemIcon;

    const row = {
      id: r.id,
      cat: r.cat,
      subs: r.subs,
      sub: r.sub,
      color: r.color,
      cn: r.cn,
      tw: r.tw,
      en: r.en,
      icon: localIcon,
      hasCm: r.hasCm,
      q: buildSearchString(r)
    };

    if (r.tier > 0) row.tier = r.tier;
    if (r.placements.length > 0) row.placements = r.placements;
    if (r.alias.length > 0) row.alias = r.alias;
    if (localGemIcon && localGemIcon !== localIcon) row.gemIcon = localGemIcon;
    if (r.tagsCn.length > 0) row.tagsCn = r.tagsCn;
    if (r.tagsTw.length > 0) row.tagsTw = r.tagsTw;
    if (r.descCn) row.descCn = r.descCn;
    if (r.descTw) row.descTw = r.descTw;
    if (r.droppedBy) row.droppedBy = r.droppedBy;

    return row;
  });

  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(path.join(DATA_DIR, 'gems.json'), JSON.stringify(gems), 'utf8');

  const meta = {
    updatedAt: new Date().toISOString(),
    total: gems.length,
    categories: categoryCounts,
    subCategories: subCounts,
    colors: colorCounts,
    weapons,
    icons: iconStats,
    durationSec: Number(((Date.now() - startAt) / 1000).toFixed(1))
  };
  await fs.writeFile(path.join(DATA_DIR, 'gems-meta.json'), JSON.stringify(meta, null, 2), 'utf8');

  console.log('=== 宝石专项（含切石子类）同步完成 ===');
  console.log(JSON.stringify(meta, null, 2));
}

main().catch((err) => {
  console.error('宝石专项同步失败:', err);
  process.exit(1);
});
