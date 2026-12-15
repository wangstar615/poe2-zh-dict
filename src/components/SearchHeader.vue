<script setup>
import { ref, computed } from 'vue';
import { CATEGORY_META, COLOR_META, CURRENCY_SUB_LABELS } from '../utils/search.js';

const props = defineProps({
  query: {
    type: String,
    default: ''
  },
  activeCat: {
    type: String,
    default: 'all'
  },
  activeSub: {
    type: String,
    default: 'all'
  },
  activeColor: {
    type: String,
    default: 'all'
  },
  activeTier: {
    type: [String, Number],
    default: 'all'
  },
  viewMode: {
    type: String,
    default: 'list'
  },
  catCounts: {
    type: Object,
    required: true
  },
  subTotal: {
    type: Number,
    default: 0
  },
  subCategories: {
    type: Array,
    default: () => []
  },
  tierTotal: {
    type: Number,
    default: 0
  },
  availableTiers: {
    type: Array,
    default: () => []
  },
  copyPref: {
    type: String,
    default: 'tw'
  },
  gemIconMode: {
    type: String,
    default: 'skill'
  },
  totalCount: {
    type: Number,
    default: 0
  },
  iconCount: {
    type: Number,
    default: 0
  },
  meta: {
    type: Object,
    default: null
  }
});

const emit = defineEmits([
  'update:query',
  'update:activeCat',
  'update:activeSub',
  'update:activeColor',
  'update:activeTier',
  'update:viewMode',
  'update:copyPref',
  'update:gemIconMode'
]);

const inputRef = ref(null);

const weaponMap = computed(() => {
  const map = new Map();
  for (const w of props.meta?.weapons || []) {
    map.set(w.key, w);
  }
  return map;
});

function getWeaponInfo(subName) {
  return weaponMap.value.get(subName) || null;
}

function getSubDisplayLabel(subName) {
  const w = weaponMap.value.get(subName);
  if (w) {
    if (w.key === '匕首与陷阱') return '匕首与陷阱';
    return w.label;
  }
  if (CURRENCY_SUB_LABELS.has(subName)) {
    return CURRENCY_SUB_LABELS.get(subName);
  }
  return subName;
}

function focusInput() {
  inputRef.value?.focus();
  inputRef.value?.select();
}

defineExpose({ focusInput });
</script>

<template>
  <header class="shrink-0 border-b border-[#252832] bg-[#14161b] px-4 py-3">
    <div class="mx-auto flex max-w-[1440px] flex-col gap-2.5">
      <!-- 顶部标题与控制栏 -->
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2.5">
          <span class="inline-flex h-6 w-6 items-center justify-center rounded bg-[#d4a056] text-xs font-bold text-[#0d0e11]">
            P2
          </span>
          <h1 class="text-[15px] font-semibold tracking-tight text-[#e6e8ed]">
            流放之路 2 宝石与通货简繁英对照词典
          </h1>
          <span v-if="totalCount" class="rounded border border-[#252832] bg-[#0d0e11] px-2 py-0.5 text-[11px] text-[#7c8396]">
            {{ totalCount.toLocaleString() }} 词条（含宝石 + 通货）· {{ iconCount.toLocaleString() }} 本地图标
          </span>
        </div>

        <div class="flex flex-wrap items-center gap-2 text-xs">
          <!-- 视图切换：列表对照 / 面板视图 -->
          <div class="flex items-center rounded border border-[#252832] bg-[#0d0e11] p-0.5">
            <button
              type="button"
              class="rounded px-2.5 py-1 text-[11px] transition-colors"
              :class="viewMode === 'list' ? 'bg-[#252832] font-medium text-[#e6e8ed]' : 'text-[#7c8396] hover:text-[#e6e8ed]'"
              @click="emit('update:viewMode', 'list')"
            >
              列表对照
            </button>
            <button
              type="button"
              class="rounded px-2.5 py-1 text-[11px] transition-colors"
              :class="viewMode === 'board' ? 'bg-[#d4a056] font-medium text-[#0d0e11]' : 'text-[#7c8396] hover:text-[#e6e8ed]'"
              @click="emit('update:viewMode', 'board')"
            >
              {{ activeCat === 'currency' ? '面板视图' : '切石面板' }}
            </button>
          </div>

          <!-- 宝石图标模式切换（通货分类下隐藏） -->
          <div
            v-if="activeCat !== 'currency'"
            class="flex items-center rounded border border-[#252832] bg-[#0d0e11] p-0.5"
          >
            <button
              type="button"
              class="rounded px-2 py-1 text-[11px] transition-colors"
              :class="gemIconMode === 'skill' ? 'bg-[#252832] text-[#e6e8ed]' : 'text-[#7c8396] hover:text-[#e6e8ed]'"
              @click="emit('update:gemIconMode', 'skill')"
            >
              技能图
            </button>
            <button
              type="button"
              class="rounded px-2 py-1 text-[11px] transition-colors"
              :class="gemIconMode === 'gem' ? 'bg-[#252832] text-[#e6e8ed]' : 'text-[#7c8396] hover:text-[#e6e8ed]'"
              @click="emit('update:gemIconMode', 'gem')"
            >
              宝石图
            </button>
          </div>

          <!-- Enter 默认复制目标 -->
          <div class="flex items-center gap-1 rounded border border-[#252832] bg-[#0d0e11] p-0.5">
            <span class="px-1.5 text-[11px] text-[#7c8396]">回车复制:</span>
            <button
              v-for="opt in [
                { key: 'tw', label: '繁体' },
                { key: 'cn', label: '简体' },
                { key: 'en', label: '英文' }
              ]"
              :key="opt.key"
              type="button"
              class="rounded px-2 py-1 text-[11px] transition-colors"
              :class="copyPref === opt.key ? 'bg-[#d4a056] font-medium text-[#0d0e11]' : 'text-[#7c8396] hover:text-[#e6e8ed]'"
              @click="emit('update:copyPref', opt.key)"
            >
              {{ opt.label }}
            </button>
          </div>
        </div>
      </div>

      <!-- 搜索框 -->
      <div class="relative flex items-center">
        <svg
          class="pointer-events-none absolute left-3 h-4 w-4 text-[#7c8396]"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <circle cx="11" cy="11" r="8" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>

        <input
          ref="inputRef"
          type="text"
          :value="query"
          placeholder="搜索宝石/通货简体、繁体、英文、拼音首字母 (如 mssss / sss) 或效果说明关键词 (如 品质、腐化)..."
          class="h-10 w-full rounded border border-[#252832] bg-[#0d0e11] pl-9 pr-20 text-sm text-[#e6e8ed] placeholder-[#5c6375] focus:border-[#d4a056] focus:outline-none"
          @input="emit('update:query', $event.target.value)"
        />

        <div class="absolute right-2.5 flex items-center gap-1.5">
          <button
            v-if="query"
            type="button"
            class="rounded border border-[#252832] bg-[#14161b] px-2 py-0.5 text-[11px] text-[#9aa1b2] hover:text-[#e6e8ed]"
            @click="emit('update:query', '')"
          >
            清空
          </button>
          <kbd
            v-else
            class="hidden rounded border border-[#252832] bg-[#14161b] px-1.5 py-0.5 font-mono text-[11px] text-[#7c8396] sm:inline-block"
          >
            /
          </kbd>
        </div>
      </div>

      <!-- 第一行：一级大类（宝石 5 类 + 通货） -->
      <div class="flex flex-wrap items-center gap-1.5">
        <button
          v-for="cat in CATEGORY_META"
          :key="cat.key"
          type="button"
          class="flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs transition-colors"
          :class="
            activeCat === cat.key
              ? 'border-[#d4a056] bg-[#d4a056] font-medium text-[#0d0e11]'
              : 'border-[#252832] bg-[#0d0e11] text-[#9aa1b2] hover:border-[#3c4252] hover:text-[#e6e8ed]'
          "
          @click="emit('update:activeCat', cat.key)"
        >
          <span>{{ cat.label }}</span>
          <span
            class="font-mono text-[11px]"
            :class="activeCat === cat.key ? 'text-[#0d0e11]/80' : 'text-[#646b7d]'"
          >
            {{ (catCounts[cat.key] || 0).toLocaleString() }}
          </span>
        </button>
      </div>

      <!-- 第二行：属性色（非通货分类显示） + 二级子类胶囊 -->
      <div class="flex flex-wrap items-center gap-1.5 border-t border-[#252832] pt-2">
        <template v-if="activeCat !== 'currency'">
          <div class="flex items-center gap-1 rounded border border-[#252832] bg-[#0d0e11] p-0.5">
            <button
              v-for="clr in COLOR_META"
              :key="clr.key"
              type="button"
              class="flex items-center gap-1 rounded px-2 py-0.5 text-[11px] transition-colors"
              :class="
                activeColor === clr.key
                  ? 'bg-[#252832] font-medium text-[#e6e8ed]'
                  : 'text-[#7c8396] hover:text-[#e6e8ed]'
              "
              @click="emit('update:activeColor', clr.key)"
            >
              <span v-if="clr.dotClass" class="inline-block h-2 w-2 rounded-full" :class="clr.dotClass" />
              <span>{{ clr.label }}</span>
            </button>
          </div>
          <span class="mx-1 h-4 w-px bg-[#252832]" />
        </template>

        <button
          type="button"
          class="flex items-center gap-1 rounded border px-2 py-1 text-[11px] transition-colors"
          :class="
            activeSub === 'all'
              ? 'border-[#60a5fa] bg-[#1c2b3a] font-medium text-[#60a5fa]'
              : 'border-[#252832] bg-[#0d0e11] text-[#8d94a6] hover:border-[#3c4252] hover:text-[#e6e8ed]'
          "
          @click="emit('update:activeSub', 'all')"
        >
          <span>{{ activeCat === 'currency' ? '全部通货' : '全部子类' }}</span>
          <span class="font-mono text-[10px] opacity-80">{{ subTotal }}</span>
        </button>

        <button
          v-for="sub in subCategories"
          :key="sub.name"
          type="button"
          class="flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] transition-colors"
          :class="
            activeSub === sub.name
              ? 'border-[#60a5fa] bg-[#1c2b3a] font-medium text-[#60a5fa]'
              : 'border-[#252832] bg-[#0d0e11] text-[#8d94a6] hover:border-[#3c4252] hover:text-[#e6e8ed]'
          "
          :title="getWeaponInfo(sub.name) ? `国服：${getWeaponInfo(sub.name).cn} / 国际服：${getWeaponInfo(sub.name).tw}` : getSubDisplayLabel(sub.name)"
          @click="emit('update:activeSub', sub.name)"
        >
          <img
            v-if="getWeaponInfo(sub.name)?.icon"
            :src="getWeaponInfo(sub.name).icon"
            :alt="sub.name"
            class="h-4 w-4 shrink-0 object-contain"
          />
          <span>{{ getSubDisplayLabel(sub.name) }}</span>
          <span class="font-mono text-[10px] opacity-75">{{ sub.count }}</span>
        </button>
      </div>

      <!-- 第三行（动态）：切石等阶 Tier 筛选 -->
      <div
        v-if="availableTiers.length > 1"
        class="flex flex-wrap items-center gap-1.5 border-t border-[#252832] pt-2"
      >
        <span class="text-[11px] text-[#7c8396]">切石等阶:</span>
        <button
          type="button"
          class="rounded border px-2 py-0.5 text-[11px] transition-colors"
          :class="
            activeTier === 'all'
              ? 'border-[#d4a056] bg-[#2c2519] font-medium text-[#d4a056]'
              : 'border-[#252832] bg-[#0d0e11] text-[#8d94a6] hover:border-[#3c4252] hover:text-[#e6e8ed]'
          "
          @click="emit('update:activeTier', 'all')"
        >
          全部 ({{ tierTotal }})
        </button>
        <button
          v-for="t in availableTiers"
          :key="t.tier"
          type="button"
          class="rounded border px-2 py-0.5 font-mono text-[11px] transition-colors"
          :class="
            Number(activeTier) === t.tier
              ? 'border-[#d4a056] bg-[#2c2519] font-medium text-[#d4a056]'
              : 'border-[#252832] bg-[#0d0e11] text-[#8d94a6] hover:border-[#3c4252] hover:text-[#e6e8ed]'
          "
          @click="emit('update:activeTier', t.tier)"
        >
          {{ t.tier }}阶 <span class="opacity-70">{{ t.count }}</span>
        </button>
      </div>
    </div>
  </header>
</template>
