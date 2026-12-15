import * as OpenCC from 'opencc-js';

const twToCn = OpenCC.Converter({ from: 'tw', to: 'cn' });

export const CATEGORY_META = [
  { key: 'all', label: '全部', colorClass: 'bg-[#252832] text-[#e6e8ed]' },
  { key: 'skill', label: '技能宝石', colorClass: 'bg-[#1c2b3a] text-[#60a5fa]' },
  { key: 'spirit', label: '精神宝石', colorClass: 'bg-[#262038] text-[#a78bfa]' },
  { key: 'support', label: '辅助宝石', colorClass: 'bg-[#1b2e26] text-[#4ade80]' },
  { key: 'lineage', label: '血脉辅助', colorClass: 'bg-[#2f2318] text-[#e5a95c]' },
  { key: 'inherent', label: '自带技能', colorClass: 'bg-[#311c20] text-[#f87171]' },
  { key: 'currency', label: '通货', colorClass: 'bg-[#2c2519] text-[#d4a056]' }
];

export const COLOR_META = [
  { key: 'all', label: '全色', dotClass: '' },
  { key: 'red', label: '红', dotClass: 'bg-[#ef4444]' },
  { key: 'green', label: '绿', dotClass: 'bg-[#22c55e]' },
  { key: 'blue', label: '蓝', dotClass: 'bg-[#3b82f6]' }
];

export const CURRENCY_SUB_LABELS = new Map([
  ['可堆叠通货', '可堆叠通货/可堆疊通貨'],
  ['增幅器', '增幅器/增幅'],
  ['预兆', '预兆/預兆'],
  ['孕育石', '孕育石/培育器'],
  ['液化情感', '液化情感/液態情感'],
  ['精华', '精华/精髓'],
  ['裂片', '裂片'],
  ['催化剂', '催化剂/催化劑']
]);

export const SUBCATEGORY_ORDER = [
  // 宝石流派与来源子类
  '秘术',
  '弓',
  '剑',
  '匕首与陷阱',
  '锤',
  '元素',
  '战矛',
  '战弩',
  '节杖',
  '原始',
  '斧与链锤',
  '非凡触发',
  '通用精魂',
  '通用辅助',
  '首领专属血脉',
  '全域血脉',
  '传奇装备技能',
  '武器基底技能',
  '升华天赋技能',
  '卡古兰技能',
  '基础近战',
  '其他衍生技能',
  // 通货 8 大子类
  '可堆叠通货',
  '增幅器',
  '预兆',
  '孕育石',
  '液化情感',
  '精华',
  '裂片',
  '催化剂'
];

const SUB_ORDER_MAP = new Map(SUBCATEGORY_ORDER.map((name, idx) => [name, idx]));
const CATEGORY_MAP = new Map(CATEGORY_META.map((c) => [c.key, c]));

export function getCategoryMeta(cat) {
  return CATEGORY_MAP.get(cat) || CATEGORY_META[0];
}

const CATEGORY_PRIORITY = {
  skill: 7,
  currency: 6,
  spirit: 5,
  support: 4,
  lineage: 3,
  inherent: 2
};

/**
 * 多维检索：一级分类 + 二级子类 + 等阶(Tier) + 宝石属性色 + 关键词/说明检索
 */
export function searchItems(
  items,
  rawQuery,
  activeCat = 'all',
  activeSub = 'all',
  activeColor = 'all',
  activeTier = 'all'
) {
  const catCounts = {
    all: 0,
    skill: 0,
    spirit: 0,
    support: 0,
    lineage: 0,
    inherent: 0,
    currency: 0
  };
  const subCountMap = new Map();
  const tierCountMap = new Map();
  let subTotal = 0;
  let tierTotal = 0;

  const trimmed = rawQuery.trim();
  const lowerRaw = trimmed.toLowerCase();
  const normalizedCn = twToCn(lowerRaw);
  const tokens = trimmed ? normalizedCn.split(/\s+/).filter(Boolean) : [];
  const effectiveColor = activeCat === 'currency' ? 'all' : activeColor;

  const matchedForTier = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];

    // 1. 关键词匹配与相关性打分
    let score = 10;
    if (tokens.length > 0) {
      let allMatched = true;
      for (let t = 0; t < tokens.length; t++) {
        if (!item.q.includes(tokens[t])) {
          allMatched = false;
          break;
        }
      }
      if (!allMatched) continue;

      const cnLower = (item.cn || '').toLowerCase();
      const twLower = (item.tw || '').toLowerCase();
      const enLower = (item.en || '').toLowerCase();
      const twAsCn = twToCn(twLower);

      if (cnLower === normalizedCn || twLower === lowerRaw || twAsCn === normalizedCn || enLower === lowerRaw) {
        score = 100;
      } else if (
        cnLower.startsWith(normalizedCn) ||
        twLower.startsWith(lowerRaw) ||
        twAsCn.startsWith(normalizedCn) ||
        enLower.startsWith(lowerRaw)
      ) {
        score = 80;
      } else if (
        cnLower.includes(normalizedCn) ||
        twLower.includes(lowerRaw) ||
        twAsCn.includes(normalizedCn) ||
        enLower.includes(lowerRaw)
      ) {
        score = 65;
      } else if (
        Array.isArray(item.alias) &&
        item.alias.some((a) => a.toLowerCase().includes(normalizedCn))
      ) {
        score = 52;
      } else {
        score = 35;
      }
    }

    // 2. 属性色筛选（通货 tab 不受红绿蓝过滤影响；全部 tab 下若选了颜色则只筛对应颜色宝石）
    if (effectiveColor !== 'all' && item.color !== effectiveColor) {
      continue;
    }

    catCounts.all++;
    catCounts[item.cat] = (catCounts[item.cat] || 0) + 1;

    if (activeCat === 'all' || item.cat === activeCat) {
      subTotal++;
      const itemSubs = Array.isArray(item.subs) && item.subs.length ? item.subs : item.sub ? [item.sub] : [];
      for (let s = 0; s < itemSubs.length; s++) {
        const subName = itemSubs[s];
        subCountMap.set(subName, (subCountMap.get(subName) || 0) + 1);
      }

      if (activeSub === 'all' || itemSubs.includes(activeSub)) {
        tierTotal++;
        let itemTier = item.tier || 0;
        if (activeSub !== 'all' && Array.isArray(item.placements)) {
          const hit = item.placements.find((p) => p[0] === activeSub);
          if (hit && hit[1]) itemTier = hit[1];
        }
        if (itemTier > 0) {
          tierCountMap.set(itemTier, (tierCountMap.get(itemTier) || 0) + 1);
        }

        if (activeTier === 'all' || itemTier === Number(activeTier)) {
          const catBoost = CATEGORY_PRIORITY[item.cat] || 1;
          matchedForTier.push({
            item,
            effectiveTier: itemTier,
            rank: score * 10 + catBoost
          });
        }
      }
    }
  }

  const subCategories = Array.from(subCountMap.entries())
    .sort((a, b) => {
      const ia = SUB_ORDER_MAP.has(a[0]) ? SUB_ORDER_MAP.get(a[0]) : 999;
      const ib = SUB_ORDER_MAP.has(b[0]) ? SUB_ORDER_MAP.get(b[0]) : 999;
      return ia - ib || b[1] - a[1];
    })
    .map(([name, count]) => ({ name, count }));

  const availableTiers = Array.from(tierCountMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([tier, count]) => ({ tier, count }));

  if (tokens.length > 0) {
    matchedForTier.sort(
      (a, b) =>
        b.rank - a.rank ||
        (a.effectiveTier || 99) - (b.effectiveTier || 99) ||
        a.item.cn.length - b.item.cn.length
    );
  } else {
    matchedForTier.sort(
      (a, b) =>
        (CATEGORY_PRIORITY[b.item.cat] || 0) - (CATEGORY_PRIORITY[a.item.cat] || 0) ||
        (a.effectiveTier || 99) - (b.effectiveTier || 99) ||
        a.item.id.localeCompare(b.item.id)
    );
  }

  return {
    results: matchedForTier.map((m) => m.item),
    catCounts,
    subTotal,
    subCategories,
    tierTotal,
    availableTiers
  };
}

export const searchGems = searchItems;
