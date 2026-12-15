import fs from 'node:fs/promises';
import path from 'node:path';
import * as cheerio from 'cheerio';
import * as OpenCC from 'opencc-js';
import { pinyin } from 'pinyin-pro';
import { createLimiter, fetchJson, fetchText } from './utils/http.js';
import { downloadAllIcons } from './download-icons.js';

const ROOT_DIR = process.cwd();
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const ICONS_DIR = path.join(PUBLIC_DIR, 'icons');
const DATA_DIR = path.join(PUBLIC_DIR, 'data');

const POE2DB_ORIGIN = 'https://poe2db.tw';
const CDN_ORIGIN = 'https://cdn.poe2db.tw';
const CAIMOGU_ORIGIN = 'https://poe2cn.caimogu.cc';

const twToCn = OpenCC.Converter({ from: 'tw', to: 'cn' });

// 严格对齐 PoE2DB /cn/Items 通货栏 8 大子分类
const CURRENCY_SUBCATEGORIES = [
  { key: '可堆叠通货', cn: '可堆叠通货', tw: '可堆疊通貨', slug: 'Stackable_Currency' },
  { key: '增幅器', cn: '增幅器', tw: '增幅', slug: 'Augment' },
  { key: '预兆', cn: '预兆', tw: '預兆', slug: 'Omen' },
  { key: '孕育石', cn: '孕育石', tw: '培育器', slug: 'Incubators' },
  { key: '液化情感', cn: '液化情感', tw: '液態情感', slug: 'Liquid_Emotions' },
  { key: '精华', cn: '精华', tw: '精髓', slug: 'Essence' },
  { key: '裂片', cn: '裂片', tw: '裂片', slug: 'Splinter' },
  { key: '催化剂', cn: '催化剂', tw: '催化劑', slug: 'Catalysts' }
];

function cleanText(str = '') {
  return str.replace(/\u00a0/g, ' ').replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
}

function hasChinese(str = '') {
  return /[\u4e00-\u9fff]/.test(str);
}

function normalizeIconUrl(src = '') {
  if (!src) return '';
  const s = src.trim();
  if (s.startsWith('//')) return `https:${s}`;
  if (s.startsWith('/')) return `${CDN_ORIGIN}${s}`;
  return s;
}

function extractSlugFromHref(href = '') {
  if (!href) return '';
  const noQuery = href.split('#')[0].split('?')[0];
  const m = noQuery.match(/^(?:https?:\/\/poe2db\.tw)?\/(?:tw|cn|us|en)\/([^/]+)$/);
  if (m) return m[1];
  if (!noQuery.startsWith('http') && !noQuery.startsWith('/') && !noQuery.includes(':')) {
    return noQuery;
  }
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

function buildSearchString({ cn, alias, tw, en, sub, subTw, effectsCn, effectsTw }) {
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
  add(sub);
  add(subTw);
  if (subTw) add(twToCn(subTw));

  for (const a of alias || []) add(a);
  for (const zh of [cn, twAsCn, ...(alias || [])]) {
    const py = toPinyinPair(zh);
    add(py.full);
    add(py.abbr);
  }

  for (const line of effectsCn || []) add(line);
  for (const line of effectsTw || []) {
    add(line);
    add(twToCn(line));
  }

  return Array.from(parts).join('|');
}

/**
 * 解析 PoE2DB 单个通货分类页的首屏激活主 Tab
 */
function parseCurrencyPage(html) {
  const $ = cheerio.load(html);
  const parsed = new Map();

  let $cols = $('.tab-content > .tab-pane.active .col');
  if ($cols.length === 0) {
    $cols = $('.tab-content > .tab-pane').first().find('.col');
  }
  if ($cols.length === 0) {
    $cols = $('.col').filter((_, el) => $(el).find('.d-flex.border-top').length > 0);
  }

  $cols.each((_, colEl) => {
    const $col = $(colEl);
    const $titleLink = $col.find('.flex-grow-1 > a').first();
    const $fallbackLink = $col.find('.flex-shrink-0 > a').first();
    const $mainLink = $titleLink.length ? $titleLink : $fallbackLink;
    if (!$mainLink.length) return;

    const slug = extractSlugFromHref($mainLink.attr('href') || '');
    if (!slug || slug.includes('/')) return;

    const name = cleanText($titleLink.text() || $fallbackLink.text());
    const iconSrc = $col.find('.flex-shrink-0 img').first().attr('src') || '';
    const iconUrl = normalizeIconUrl(iconSrc);

    const props = [];
    $col.find('div.property, div.requirements').each((__, pEl) => {
      const text = cleanText($(pEl).text());
      if (text) props.push(text);
    });

    const effects = [];
    $col.find('div.enchantMod, div.implicitMod, div.explicitMod, div.bondedMod').each((__, mEl) => {
      const text = cleanText($(mEl).text());
      if (text) effects.push(text);
    });

    if (!parsed.has(slug)) {
      parsed.set(slug, {
        slug,
        name,
        iconUrl,
        props,
        effects
      });
    }
  });

  return parsed;
}

/**
 * 拉取踩蘑菇国服全站词库用于译名校准
 */
async function collectCaimoguNames() {
  const map = new Map();
  try {
    const res = await fetchJson(`${CAIMOGU_ORIGIN}/search/data`, {
      method: 'POST',
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Referer: `${CAIMOGU_ORIGIN}/items.html`,
        Origin: CAIMOGU_ORIGIN
      },
      body: '{}'
    });
    const list = res?.data?.poe2_db || [];
    for (const item of list) {
      if (!item?.key || !item?.name) continue;
      map.set(item.key, cleanText(item.name));
    }
    console.log(`[caimogu] 加载国服词库 ${map.size} 条用于通货译名校准`);
  } catch (err) {
    console.warn('[caimogu] 拉取 /search/data 失败，将仅使用 PoE2DB 简中译名:', err.message);
  }
  return map;
}

async function main() {
  const startAt = Date.now();
  console.log('=== 开始构建 PoE2 通货 8 大子类与作用说明对照词典 ===');

  const limiter = createLimiter(4);
  const [caimoguNames, ...pageResults] = await Promise.all([
    collectCaimoguNames(),
    ...CURRENCY_SUBCATEGORIES.map((cfg) =>
      limiter(async () => {
        console.log(`[poe2db] 采集通货子类 [${cfg.cn}] /${cfg.slug} (cn/tw/us)...`);
        const [cnHtml, twHtml, usHtml] = await Promise.all([
          fetchText(`${POE2DB_ORIGIN}/cn/${cfg.slug}`, { allow404: true }),
          fetchText(`${POE2DB_ORIGIN}/tw/${cfg.slug}`, { allow404: true }),
          fetchText(`${POE2DB_ORIGIN}/us/${cfg.slug}`, { allow404: true }).catch(() => '')
        ]);
        return {
          cfg,
          cnMap: cnHtml ? parseCurrencyPage(cnHtml) : new Map(),
          twMap: twHtml ? parseCurrencyPage(twHtml) : new Map(),
          usMap: usHtml ? parseCurrencyPage(usHtml) : new Map()
        };
      })
    )
  ]);

  // 优先按细分子分类归属（避免被大兜底类 Stackable_Currency 吞并），最后再归入可堆叠通货
  const orderedForDedup = [...pageResults].sort((a, b) => {
    if (a.cfg.key === '可堆叠通货') return 1;
    if (b.cfg.key === '可堆叠通货') return -1;
    return 0;
  });

  const seenSlugs = new Set();
  const mergedRecords = [];
  const subCounts = {};

  for (const { cfg, cnMap, twMap, usMap } of orderedForDedup) {
    const slugs = new Set([...cnMap.keys(), ...twMap.keys(), ...usMap.keys()]);
    let addedForSub = 0;

    for (const slug of slugs) {
      if (seenSlugs.has(slug)) continue;
      seenSlugs.add(slug);

      const cnItem = cnMap.get(slug);
      const twItem = twMap.get(slug);
      const usItem = usMap.get(slug);

      let cnName = cnItem?.name || '';
      const twName = twItem?.name || '';
      const aliases = [];

      const cmName = caimoguNames.get(slug);
      if (cmName && hasChinese(cmName)) {
        const normalizedCm = twToCn(cmName);
        if (cnName && cnName !== normalizedCm) {
          aliases.push(cnName);
        }
        cnName = normalizedCm;
      }

      if (!cnName && !twName) continue;
      if (!cnName && twName) cnName = twToCn(twName);

      let enName = usItem?.name || '';
      if (!enName) {
        try {
          enName = decodeURIComponent(slug).replace(/_/g, ' ');
        } catch {
          enName = slug.replace(/_/g, ' ');
        }
      }

      const effectsCn = cnItem?.effects || [];
      const effectsTw = twItem?.effects || [];
      const propsCn = cnItem?.props || [];
      const propsTw = twItem?.props || [];

      const descCn = effectsCn.join('；');
      const descTw = effectsTw.join('；');
      const iconUrl = cnItem?.iconUrl || twItem?.iconUrl || usItem?.iconUrl || '';

      mergedRecords.push({
        id: slug,
        cat: 'currency',
        subs: [cfg.key],
        sub: cfg.key,
        subTw: cfg.tw,
        color: 'none',
        cn: cnName,
        alias: Array.from(new Set(aliases)),
        tw: twName,
        en: enName,
        iconUrl,
        propsCn,
        propsTw,
        effectsCn,
        effectsTw,
        descCn,
        descTw,
        hasCm: cmName ? 1 : 0
      });

      addedForSub++;
    }

    subCounts[cfg.key] = addedForSub;
    console.log(`[currency] 子类 [${cfg.cn}] 去重入库 ${addedForSub} 条`);
  }

  // 下载并复用离线本地图标
  const allIconUrls = mergedRecords.map((r) => r.iconUrl).filter(Boolean);
  const { urlToLocal, stats: iconStats } = await downloadAllIcons(allIconUrls, ICONS_DIR);

  const currencies = mergedRecords.map((r) => {
    const localIcon = r.iconUrl ? urlToLocal.get(r.iconUrl) || '' : '';
    const row = {
      id: r.id,
      cat: 'currency',
      subs: r.subs,
      sub: r.sub,
      color: 'none',
      cn: r.cn,
      tw: r.tw,
      en: r.en,
      icon: localIcon,
      hasCm: r.hasCm,
      q: buildSearchString(r)
    };

    if (r.alias.length > 0) row.alias = r.alias;
    if (r.propsCn.length > 0) row.propsCn = r.propsCn;
    if (r.propsTw.length > 0) row.propsTw = r.propsTw;
    if (r.effectsCn.length > 0) row.effectsCn = r.effectsCn;
    if (r.effectsTw.length > 0) row.effectsTw = r.effectsTw;
    if (r.descCn) row.descCn = r.descCn;
    if (r.descTw) row.descTw = r.descTw;

    return row;
  });

  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(path.join(DATA_DIR, 'currencies.json'), JSON.stringify(currencies), 'utf8');

  const meta = {
    updatedAt: new Date().toISOString(),
    total: currencies.length,
    subCategories: subCounts,
    currencySubs: CURRENCY_SUBCATEGORIES.map((c) => ({
      key: c.key,
      cn: c.cn,
      tw: c.tw,
      label: c.cn === c.tw ? c.cn : `${c.cn}/${c.tw}`,
      slug: c.slug,
      count: subCounts[c.key] || 0
    })),
    icons: iconStats,
    durationSec: Number(((Date.now() - startAt) / 1000).toFixed(1))
  };
  await fs.writeFile(path.join(DATA_DIR, 'currencies-meta.json'), JSON.stringify(meta, null, 2), 'utf8');

  console.log('=== 通货专项同步完成 ===');
  console.log(JSON.stringify(meta, null, 2));
}

main().catch((err) => {
  console.error('通货专项同步失败:', err);
  process.exit(1);
});
