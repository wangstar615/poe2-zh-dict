<script setup>
import { computed } from 'vue';
import CategoryIcon from './CategoryIcon.vue';
import { CURRENCY_SUB_LABELS, SUBCATEGORY_ORDER } from '../utils/search.js';

const props = defineProps({
  items: {
    type: Array,
    required: true
  },
  activeSub: {
    type: String,
    default: 'all'
  },
  activeTier: {
    type: [String, Number],
    default: 'all'
  },
  gemIconMode: {
    type: String,
    default: 'skill'
  },
  meta: {
    type: Object,
    default: null
  }
});

const emit = defineEmits(['copy', 'inspect']);

const weaponMap = computed(() => {
  const map = new Map();
  for (const w of props.meta?.weapons || []) {
    map.set(w.key, w);
  }
  return map;
});

const subOrderMap = new Map(SUBCATEGORY_ORDER.map((name, idx) => [name, idx]));

const rows = computed(() => {
  const groupMap = new Map();

  const addToGroup = (subKey, tier, order, item, isCurrencyGroup) => {
    const gKey = `${isCurrencyGroup ? 'cur' : 'gem'}::${subKey}::${tier}`;
    if (!groupMap.has(gKey)) {
      groupMap.set(gKey, {
        key: gKey,
        sub: subKey,
        tier,
        isCurrencyGroup,
        entries: []
      });
    }
    const grp = groupMap.get(gKey);
    if (!grp.entries.some((e) => e.item.id === item.id)) {
      grp.entries.push({ item, order });
    }
  };

  for (const item of props.items) {
    if (item.cat === 'currency') {
      const targetSub = props.activeSub !== 'all' ? props.activeSub : item.sub || '通货';
      addToGroup(targetSub, 0, 0, item, true);
      continue;
    }

    if (Array.isArray(item.placements) && item.placements.length > 0) {
      for (const [pSub, pTier, pOrder] of item.placements) {
        if (props.activeSub !== 'all' && pSub !== props.activeSub) continue;
        if (props.activeTier !== 'all' && pTier !== Number(props.activeTier)) continue;
        addToGroup(pSub, pTier, pOrder, item, false);
      }
    } else {
      const targetSub =
        props.activeSub !== 'all'
          ? props.activeSub
          : Array.isArray(item.subs) && item.subs.length
          ? item.subs[0]
          : item.sub || '其他';
      addToGroup(targetSub, item.tier || 0, 999, item, false);
    }
  }

  const list = Array.from(groupMap.values());
  for (const grp of list) {
    grp.entries.sort((a, b) => a.order - b.order || a.item.cn.localeCompare(b.item.cn));
  }

  list.sort((a, b) => {
    if (a.isCurrencyGroup !== b.isCurrencyGroup) return a.isCurrencyGroup ? 1 : -1;
    const wa = subOrderMap.has(a.sub) ? subOrderMap.get(a.sub) : 999;
    const wb = subOrderMap.has(b.sub) ? subOrderMap.get(b.sub) : 999;
    if (wa !== wb) return wa - wb;
    if (a.sub !== b.sub) return a.sub.localeCompare(b.sub);
    return (a.tier || 99) - (b.tier || 99);
  });

  return list;
});

function getGemIcon(item) {
  if (props.gemIconMode === 'gem' && item.gemIcon) return item.gemIcon;
  return item.icon || item.gemIcon || '';
}

function getColorTopBar(color) {
  if (color === 'red') return 'border-t-2 border-t-[#ef4444]';
  if (color === 'green') return 'border-t-2 border-t-[#22c55e]';
  if (color === 'blue') return 'border-t-2 border-t-[#3b82f6]';
  return '';
}

function getSubTwLabel(subKey) {
  const w = weaponMap.value.get(subKey);
  if (w && w.tw !== w.cn) return w.tw;
  const cur = CURRENCY_SUB_LABELS.get(subKey);
  if (cur && cur.includes('/')) return cur.split('/')[1];
  return '';
}
</script>

<template>
  <div class="h-full w-full overflow-y-auto bg-[#0d0e11]">
    <div v-if="rows.length === 0" class="flex h-64 flex-col items-center justify-center text-sm text-[#7c8396]">
      <div>当前筛选条件下暂无条目</div>
      <div class="mt-1 text-xs text-[#575d6e]">尝试切换“全部子类”或“全部等阶”查看完整面板</div>
    </div>

    <div v-else class="divide-y divide-[#252832]">
      <div
        v-for="grp in rows"
        :key="grp.key"
        class="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start"
      >
        <!-- 左列：子类图标与简繁名称 -->
        <div class="flex shrink-0 items-center gap-2.5 sm:w-[164px] sm:pt-1">
          <div
            class="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-[#252832] bg-[#14161b]"
          >
            <img
              v-if="weaponMap.get(grp.sub)?.icon"
              :src="weaponMap.get(grp.sub).icon"
              :alt="grp.sub"
              class="h-7 w-7 object-contain"
              loading="lazy"
            />
            <CategoryIcon v-else :category="grp.isCurrencyGroup ? 'currency' : grp.entries[0]?.item?.cat || 'skill'" />
          </div>
          <div class="min-w-0">
            <div class="truncate text-xs font-semibold text-[#e6e8ed]">
              {{ grp.sub }}
            </div>
            <div v-if="getSubTwLabel(grp.sub)" class="truncate text-[11px] text-[#d4a056]">
              繁: {{ getSubTwLabel(grp.sub) }}
            </div>
          </div>
        </div>

        <!-- 中列：切石等阶或通货数量 -->
        <div class="flex shrink-0 items-center sm:w-[70px] sm:pt-2">
          <span
            class="inline-flex min-w-[50px] items-center justify-center rounded border border-[#252832] bg-[#14161b] px-2 py-1 font-mono text-xs font-semibold text-[#e6e8ed]"
          >
            {{ grp.isCurrencyGroup ? `${grp.entries.length}项` : grp.tier ? `${grp.tier} 阶` : '通用' }}
          </span>
        </div>

        <!-- 右列：通货说明卡片墙 OR 切石宝石矩阵 -->
        <div v-if="grp.isCurrencyGroup" class="grid min-w-0 flex-1 grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
          <div
            v-for="{ item } in grp.entries"
            :key="`${grp.key}-${item.id}`"
            class="flex flex-col justify-between rounded border border-[#252832] border-t-2 border-t-[#d4a056] bg-[#14161b] p-3 hover:border-[#3d4354]"
          >
            <div>
              <div class="flex items-start justify-between gap-2">
                <div class="flex min-w-0 items-center gap-2.5">
                  <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded border border-[#252832] bg-[#0d0e11]">
                    <img
                      v-if="item.icon"
                      :src="item.icon"
                      :alt="item.cn || item.tw"
                      class="h-9 w-9 object-contain"
                      loading="lazy"
                      decoding="async"
                    />
                    <CategoryIcon v-else category="currency" />
                  </div>
                  <div class="min-w-0">
                    <button
                      type="button"
                      class="block max-w-full truncate text-left text-[13px] font-semibold text-[#e6e8ed] hover:text-[#d4a056]"
                      @click="emit('copy', item.cn, '国服简体')"
                    >
                      {{ item.cn || '—' }}
                    </button>
                    <button
                      type="button"
                      class="block max-w-full truncate text-left text-[12px] text-[#d4a056] hover:underline"
                      @click="emit('copy', item.tw, '国际服繁体')"
                    >
                      {{ item.tw || '—' }}
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  class="shrink-0 rounded border border-[#252832] bg-[#0d0e11] px-2 py-0.5 text-[10px] text-[#9aa1b2] hover:border-[#d4a056] hover:text-[#d4a056]"
                  @click="emit('inspect', item)"
                >
                  双语详情
                </button>
              </div>

              <div class="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-[#7c8396]">
                <button
                  type="button"
                  class="truncate font-mono hover:text-[#e6e8ed]"
                  @click="emit('copy', item.en, '英文原名')"
                >
                  {{ item.en }}
                </button>
                <span v-if="item.propsCn && item.propsCn[0]" class="shrink-0">
                  {{ item.propsCn[0] }}
                </span>
              </div>

              <ul
                v-if="item.effectsCn && item.effectsCn.length"
                class="mt-2 space-y-1 border-t border-[#252832] pt-2 text-[11px] leading-relaxed text-[#b2b8c7]"
              >
                <li v-for="(eff, eIdx) in item.effectsCn" :key="eIdx">
                  {{ eff }}
                </li>
              </ul>
            </div>
          </div>
        </div>

        <div v-else class="flex min-w-0 flex-1 flex-wrap gap-2">
          <div
            v-for="{ item } in grp.entries"
            :key="`${grp.key}-${item.id}`"
            class="relative flex w-[176px] flex-col rounded border border-[#252832] bg-[#14161b] p-2 hover:border-[#3d4354]"
            :class="getColorTopBar(item.color)"
          >
            <div class="flex items-start justify-between gap-1">
              <div class="flex h-10 w-10 items-center justify-center rounded border border-[#252832] bg-[#0d0e11]">
                <img
                  v-if="getGemIcon(item)"
                  :src="getGemIcon(item)"
                  :alt="item.cn || item.tw"
                  class="h-9 w-9 object-contain"
                  loading="lazy"
                  decoding="async"
                />
                <CategoryIcon v-else :category="item.cat" />
              </div>
              <div class="flex items-center gap-1 text-[10px]">
                <a
                  :href="`https://poe2db.tw/tw/${encodeURIComponent(item.id)}`"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="rounded border border-[#252832] bg-[#0d0e11] px-1.5 py-0.5 text-[#8d94a6] hover:border-[#d4a056] hover:text-[#d4a056]"
                  title="打开 PoE2DB 繁体页面"
                >
                  繁DB
                </a>
                <a
                  v-if="item.hasCm"
                  :href="`https://poe2cn.caimogu.cc/p/${encodeURIComponent(item.id)}.html`"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="rounded border border-[#252832] bg-[#0d0e11] px-1.5 py-0.5 text-[#8d94a6] hover:border-[#4ade80] hover:text-[#4ade80]"
                  title="打开踩蘑菇国服页面"
                >
                  蘑菇
                </a>
              </div>
            </div>

            <button
              type="button"
              class="mt-2 truncate text-left text-[13px] font-medium text-[#e6e8ed] hover:text-[#d4a056]"
              :title="`点击复制国服简体：${item.cn}${item.alias?.length ? `（又译：${item.alias.join('/')}）` : ''}`"
              @click="emit('copy', item.cn, '国服简体')"
            >
              {{ item.cn || '—' }}
            </button>
            <button
              type="button"
              class="mt-0.5 truncate text-left text-[12px] text-[#d4a056] hover:underline"
              :title="`点击复制国际服繁体：${item.tw}`"
              @click="emit('copy', item.tw, '国际服繁体')"
            >
              {{ item.tw || '—' }}
            </button>
            <button
              type="button"
              class="mt-0.5 truncate text-left font-mono text-[10px] text-[#7c8396] hover:text-[#e6e8ed]"
              :title="`点击复制英文原名：${item.en}`"
              @click="emit('copy', item.en, '英文原名')"
            >
              {{ item.en || '—' }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
