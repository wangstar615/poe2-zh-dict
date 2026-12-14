import fs from 'node:fs/promises';
import path from 'node:path';
import * as OpenCC from 'opencc-js';
import { pinyin } from 'pinyin-pro';
import { collectPoe2db } from './collectors/poe2db.js';
import { collectCaimogu } from './collectors/caimogu.js';
import { downloadAllIcons } from './download-icons.js';

const ROOT_DIR = process.cwd();
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const ICONS_DIR = path.join(PUBLIC_DIR, 'icons');
const DATA_DIR = path.join(PUBLIC_DIR, 'data');

const twToCn = OpenCC.Converter({ from: 'tw', to: 'cn' });

function hasChinese(str = '') {
  return /[\u4e00-\u9fff]/.test(str);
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

function buildSearchString({ cn, alias, tw, en, descCn, descTw }) {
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
  for (const a of alias) add(a);

  for (const zh of [cn, twAsCn, ...alias]) {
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

function mapCaimoguTypeToCat(sub = '') {
  if (sub.includes('辅助')) return 'support';
  if (sub.includes('技能') || sub.includes('宝石')) return 'skill';
  if (sub.includes('升华')) return 'passive';
  if (sub.includes('通货') || sub.includes('精华') || sub.includes('预兆') || sub.includes('碎片')) return 'currency';
  return 'equipment';
}

async function main() {
  const startAt = Date.now();
  console.log('=== 开始同步 PoE2 简繁英双源全量词典 ===');

  const [poe2dbData, caimoguMap] = await Promise.all([collectPoe2db(), collectCaimogu()]);

  const mergedRecords = [];

  // 1. 合并 PoE2DB 主库与踩蘑菇国服覆盖
  for (const [slug, dbEntry] of poe2dbData.bySlug.entries()) {
    const cm = caimoguMap.get(slug);
    const aliases = [];

    let cnName = dbEntry.cn || '';
    if (cm?.cn && hasChinese(cm.cn)) {
      const normalizedCm = twToCn(cm.cn);
      if (cnName && cnName !== normalizedCm) {
        aliases.push(cnName);
      }
      cnName = normalizedCm;
    }

    const twName = dbEntry.tw || '';
    if (!cnName && !twName) continue;
    if (!cnName && twName) {
      cnName = twToCn(twName);
    }

    // 技能/常规图标优先 PoE2DB（方形技能图与高精度装备图），若缺失则用踩蘑菇
    const primaryIconUrl = dbEntry.iconUrl || cm?.iconUrl || '';
    const gemIconUrl = cm?.gemIconUrl || '';

    mergedRecords.push({
      id: slug,
      cat: dbEntry.cat,
      sub: dbEntry.sub || cm?.sub || '',
      cn: cnName,
      alias: Array.from(new Set(aliases)),
      tw: twName,
      en: dbEntry.en || slug.replace(/_/g, ' '),
      iconUrl: primaryIconUrl,
      gemIconUrl,
      descCn: dbEntry.descCn || '',
      descTw: dbEntry.descTw || '',
      hasCm: cm ? 1 : 0
    });
  }

  // 补充仅踩蘑菇存在的词条
  for (const [slug, cm] of caimoguMap.entries()) {
    if (poe2dbData.bySlug.has(slug)) continue;
    if (!cm.cn || !hasChinese(cm.cn)) continue;
    mergedRecords.push({
      id: slug,
      cat: mapCaimoguTypeToCat(cm.sub),
      sub: cm.sub || '国服收录',
      cn: twToCn(cm.cn),
      alias: [],
      tw: '',
      en: slug.replace(/_/g, ' '),
      iconUrl: cm.iconUrl || cm.gemIconUrl || '',
      gemIconUrl: cm.gemIconUrl || '',
      descCn: '',
      descTw: '',
      hasCm: 1
    });
  }

  // 2. 并入天赋树与词缀模板
  for (const passive of poe2dbData.passives) {
    mergedRecords.push({
      id: passive.id,
      slug: passive.slug || '',
      cat: 'passive',
      sub: passive.sub,
      cn: passive.cn,
      alias: [],
      tw: passive.tw,
      en: passive.en,
      iconUrl: passive.iconUrl || '',
      gemIconUrl: '',
      descCn: passive.descCn || '',
      descTw: passive.descTw || '',
      hasCm: 0
    });
  }

  for (const mod of poe2dbData.modifiers) {
    mergedRecords.push({
      id: mod.id,
      slug: mod.slug,
      cat: 'modifier',
      sub: mod.sub,
      cn: mod.cn,
      alias: [],
      tw: mod.tw,
      en: mod.en,
      iconUrl: '',
      gemIconUrl: '',
      descCn: '',
      descTw: '',
      hasCm: 0,
      modNorm: mod.modNorm
    });
  }

  // 3. 离线下载全量去重图标
  const allIconUrls = [];
  for (const r of mergedRecords) {
    if (r.iconUrl) allIconUrls.push(r.iconUrl);
    if (r.gemIconUrl) allIconUrls.push(r.gemIconUrl);
  }

  const { urlToLocal, stats: iconStats } = await downloadAllIcons(allIconUrls, ICONS_DIR);

  // 4. 构造最终紧凑前端 JSON
  const categoryCounts = {
    skill: 0,
    support: 0,
    equipment: 0,
    currency: 0,
    boss: 0,
    passive: 0,
    modifier: 0
  };

  const dictionary = mergedRecords.map((r) => {
    categoryCounts[r.cat] = (categoryCounts[r.cat] || 0) + 1;

    let localIcon = r.iconUrl ? urlToLocal.get(r.iconUrl) || '' : '';
    const localGemIcon = r.gemIconUrl ? urlToLocal.get(r.gemIconUrl) || '' : '';
    if (!localIcon && localGemIcon) {
      localIcon = localGemIcon;
    }

    const row = {
      id: r.id,
      cat: r.cat,
      sub: r.sub,
      cn: r.cn,
      tw: r.tw,
      en: r.en,
      icon: localIcon,
      hasCm: r.hasCm,
      q: buildSearchString(r)
    };

    if (r.slug) row.slug = r.slug;
    if (r.alias.length > 0) row.alias = r.alias;
    if (localGemIcon && localGemIcon !== localIcon) row.gemIcon = localGemIcon;
    if (r.descCn) row.descCn = r.descCn;
    if (r.descTw) row.descTw = r.descTw;
    if (r.modNorm) row.modNorm = r.modNorm;

    return row;
  });

  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(path.join(DATA_DIR, 'dictionary.json'), JSON.stringify(dictionary), 'utf8');

  const meta = {
    updatedAt: new Date().toISOString(),
    total: dictionary.length,
    categories: categoryCounts,
    icons: iconStats,
    durationSec: Number(((Date.now() - startAt) / 1000).toFixed(1))
  };
  await fs.writeFile(path.join(DATA_DIR, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');

  console.log('=== 同步完成 ===');
  console.log(JSON.stringify(meta, null, 2));
}

main().catch((err) => {
  console.error('同步失败:', err);
  process.exit(1);
});
