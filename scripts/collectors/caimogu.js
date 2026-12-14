import * as cheerio from 'cheerio';
import { createLimiter, fetchJson, fetchText } from '../utils/http.js';

const CAIMOGU_ORIGIN = 'https://poe2cn.caimogu.cc';

function cleanText(str = '') {
  return str.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
}

function extractSlugFromCaimoguHref(href = '') {
  const m = href.match(/\/p\/([^/?#]+)\.html/);
  return m ? decodeURIComponent(m[1]) : '';
}

function normalizeCaimoguIcon(src = '') {
  if (!src) return '';
  if (src.startsWith('//')) return `https:${src}`;
  if (src.startsWith('/')) return `${CAIMOGU_ORIGIN}${src}`;
  return src;
}

/**
 * 1. 拉取全站搜索词库 POST /search/data
 */
async function fetchSearchDb() {
  const map = new Map(); // slug -> { cn, type }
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
    for (const item of list) {
      if (!item?.key || !item?.name) continue;
      map.set(item.key, {
        cn: cleanText(item.name),
        type: cleanText(item.type || '')
      });
    }
    console.log(`[caimogu] POST /search/data 获取国服词条 ${map.size} 条`);
  } catch (err) {
    console.warn('[caimogu] POST /search/data 失败:', err.message);
  }
  return map;
}

/**
 * 2. 解析 /skills.html 874 颗技能/辅助/精神宝石及宝石物品图标
 */
async function fetchSkillsPage() {
  const skills = new Map(); // slug -> { cn, gemIconUrl, sub }
  try {
    const html = await fetchText(`${CAIMOGU_ORIGIN}/skills.html`);
    const $ = cheerio.load(html);

    $('.item').each((_, el) => {
      const $el = $(el);
      const $a = $el.find('a.skill-name, a[href*="/p/"]').first();
      const href = $a.attr('href') || '';
      const slug = extractSlugFromCaimoguHref(href);
      if (!slug) return;

      const cn = cleanText($a.text());
      const imgSrc = $el.find('img').first().attr('src') || '';
      const filterAttr = $el.attr('data-filter') || '';
      const sub = filterAttr.includes('辅助') ? '辅助宝石' : filterAttr.includes('精神') ? '精神宝石' : '技能宝石';

      skills.set(slug, {
        cn,
        gemIconUrl: normalizeCaimoguIcon(imgSrc),
        sub
      });
    });

    console.log(`[caimogu] /skills.html 解析宝石 ${skills.size} 颗`);
  } catch (err) {
    console.warn('[caimogu] 解析 /skills.html 失败:', err.message);
  }
  return skills;
}

/**
 * 3. 分页拉取 /items.html 全品类装备与通货国服译名及图标
 */
async function fetchItemsPages() {
  const items = new Map(); // slug -> { cn, iconUrl, sub }
  try {
    const html = await fetchText(`${CAIMOGU_ORIGIN}/items.html`);
    const $ = cheerio.load(html);

    const categories = [];
    $('.goods-tab-item .item[data-id]').each((_, el) => {
      const id = $(el).attr('data-id');
      const name = cleanText($(el).text());
      if (id) categories.push({ id, name });
    });

    console.log(`[caimogu] /items.html 发现 ${categories.length} 个物品分类，开始分页采集...`);
    const limiter = createLimiter(4);

    await Promise.all(
      categories.map((cat) =>
        limiter(async () => {
          for (let page = 1; page <= 25; page++) {
            try {
              const json = await fetchJson(`${CAIMOGU_ORIGIN}/items?type=${encodeURIComponent(cat.id)}&page=${page}`, {
                headers: {
                  'X-Requested-With': 'XMLHttpRequest',
                  Referer: `${CAIMOGU_ORIGIN}/items.html`
                }
              });

              const fragment = json?.data?.html || '';
              if (!fragment) break;

              const $frag = cheerio.load(fragment);
              $frag('.goods-list-item').each((__, row) => {
                const $row = $frag(row);
                const $a = $row.find('a.goods-name, a[href*="/p/"]').first();
                const slug = extractSlugFromCaimoguHref($a.attr('href') || '');
                if (!slug) return;
                const cn = cleanText($a.text());
                const iconUrl = normalizeCaimoguIcon($row.find('.cover img').first().attr('src') || '');
                if (!items.has(slug)) {
                  items.set(slug, { cn, iconUrl, sub: cat.name });
                }
              });

              if (!json?.data?.hasMore) break;
            } catch {
              break;
            }
          }
        })
      )
    );

    console.log(`[caimogu] /items 分页共采集 ${items.size} 条国服物品`);
  } catch (err) {
    console.warn('[caimogu] 采集 /items.html 失败:', err.message);
  }
  return items;
}

/**
 * 踩蘑菇数据源主入口
 */
export async function collectCaimogu() {
  const [searchDb, skillsMap, itemsMap] = await Promise.all([
    fetchSearchDb(),
    fetchSkillsPage(),
    fetchItemsPages()
  ]);

  const bySlug = new Map();

  for (const [slug, info] of searchDb.entries()) {
    bySlug.set(slug, {
      slug,
      cn: info.cn,
      sub: info.type,
      iconUrl: '',
      gemIconUrl: ''
    });
  }

  for (const [slug, info] of skillsMap.entries()) {
    const existing = bySlug.get(slug) || { slug, cn: '', sub: info.sub, iconUrl: '', gemIconUrl: '' };
    if (info.cn) existing.cn = info.cn;
    if (info.gemIconUrl) existing.gemIconUrl = info.gemIconUrl;
    if (!existing.sub) existing.sub = info.sub;
    bySlug.set(slug, existing);
  }

  for (const [slug, info] of itemsMap.entries()) {
    const existing = bySlug.get(slug) || { slug, cn: '', sub: info.sub, iconUrl: '', gemIconUrl: '' };
    if (info.cn) existing.cn = info.cn;
    if (info.iconUrl) existing.iconUrl = info.iconUrl;
    if (!existing.sub) existing.sub = info.sub;
    bySlug.set(slug, existing);
  }

  return bySlug;
}
