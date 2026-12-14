<script setup>
import { ref, shallowRef, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import SearchHeader from './components/SearchHeader.vue';
import VirtualDictList from './components/VirtualDictList.vue';
import GemcuttingBoard from './components/GemcuttingBoard.vue';
import { searchGems } from './utils/search.js';

const gems = shallowRef([]);
const meta = ref(null);
const loading = ref(true);
const loadError = ref('');

const query = ref('');
const activeCat = ref('all');
const activeSub = ref('all');
const activeColor = ref('all');
const activeTier = ref('all');
const viewMode = ref('list');
const copyPref = ref('tw');
const gemIconMode = ref('skill');
const selectedIndex = ref(-1);

const toastText = ref('');
let toastTimer = null;
const headerRef = ref(null);

const searchOutput = computed(() =>
  searchGems(gems.value, query.value, activeCat.value, activeSub.value, activeColor.value, activeTier.value)
);

watch(
  () => searchOutput.value.subCategories,
  (subs) => {
    if (activeSub.value !== 'all' && !subs.some((s) => s.name === activeSub.value)) {
      activeSub.value = 'all';
    }
  }
);

watch(
  () => searchOutput.value.availableTiers,
  (tiers) => {
    if (activeTier.value !== 'all' && !tiers.some((t) => t.tier === Number(activeTier.value))) {
      activeTier.value = 'all';
    }
  }
);

watch([query, activeCat, activeSub, activeColor, activeTier], () => {
  selectedIndex.value = searchOutput.value.results.length > 0 ? 0 : -1;
});

function showToast(msg) {
  toastText.value = msg;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastText.value = '';
  }, 1800);
}

async function copyText(text, label) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    showToast(`已复制${label}: ${text}`);
  } catch {
    showToast(`复制失败，请手动复制: ${text}`);
  }
}

function handleSelectTag(tag) {
  query.value = tag;
}

function handleGlobalKeydown(e) {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    headerRef.value?.focusInput();
    return;
  }

  const tag = document.activeElement?.tagName;
  if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
    e.preventDefault();
    headerRef.value?.focusInput();
    return;
  }

  if (viewMode.value !== 'list') return;
  const list = searchOutput.value.results;
  if (list.length === 0) return;

  if (e.key === 'ArrowDown') {
    e.preventDefault();
    selectedIndex.value = Math.min(list.length - 1, selectedIndex.value + 1);
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    selectedIndex.value = Math.max(0, selectedIndex.value - 1);
  } else if (e.key === 'Enter' && selectedIndex.value >= 0) {
    const row = list[selectedIndex.value];
    if (!row) return;
    const val = copyPref.value === 'cn' ? row.cn : copyPref.value === 'en' ? row.en : row.tw;
    const label = copyPref.value === 'cn' ? '国服简体' : copyPref.value === 'en' ? '英文原名' : '国际服繁体';
    copyText(val || row.cn || row.tw, label);
  }
}

onMounted(async () => {
  window.addEventListener('keydown', handleGlobalKeydown);
  try {
    const [gemsRes, metaRes] = await Promise.all([
      fetch('./data/gems.json'),
      fetch('./data/gems-meta.json').catch(() => null)
    ]);
    if (!gemsRes.ok) {
      throw new Error(`宝石词典加载失败 (HTTP ${gemsRes.status})`);
    }
    gems.value = await gemsRes.json();
    if (metaRes && metaRes.ok) {
      meta.value = await metaRes.json();
    }
  } catch (err) {
    loadError.value = err.message || '宝石词典读取失败';
  } finally {
    loading.value = false;
  }
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleGlobalKeydown);
  if (toastTimer) clearTimeout(toastTimer);
});
</script>

<template>
  <div class="flex h-screen flex-col overflow-hidden bg-[#0d0e11] text-[#e6e8ed]">
    <SearchHeader
      ref="headerRef"
      v-model:query="query"
      v-model:activeCat="activeCat"
      v-model:activeSub="activeSub"
      v-model:activeColor="activeColor"
      v-model:activeTier="activeTier"
      v-model:viewMode="viewMode"
      v-model:copyPref="copyPref"
      v-model:gemIconMode="gemIconMode"
      :cat-counts="searchOutput.catCounts"
      :sub-total="searchOutput.subTotal"
      :sub-categories="searchOutput.subCategories"
      :tier-total="searchOutput.tierTotal"
      :available-tiers="searchOutput.availableTiers"
      :meta="meta"
    />

    <!-- 表头说明栏 -->
    <div class="shrink-0 border-b border-[#252832] bg-[#14161b] text-[11px] font-medium text-[#7c8396]">
      <div v-if="viewMode === 'list'" class="mx-auto flex max-w-[1440px] items-center gap-3 px-4 py-2">
        <div class="w-[168px] shrink-0">图标 / 类型 · 子类</div>
        <div class="grid min-w-0 flex-1 grid-cols-3 gap-3">
          <div>国服简体 · 简体标签（点击复制 / 筛标签）</div>
          <div>国际服繁体 · 繁体标签（点击复制 / 筛标签）</div>
          <div>英文原名 · 机制说明（点击复制）</div>
        </div>
        <div class="w-[144px] shrink-0 text-right">资料库直达</div>
      </div>
      <div v-else class="mx-auto flex max-w-[1440px] items-center gap-3 px-4 py-2">
        <div class="w-[164px] shrink-0">武器 / 流派</div>
        <div class="w-[70px] shrink-0">阶级</div>
        <div class="min-w-0 flex-1">宝石（上行国服简体 · 中行国际服繁体 · 下行英文原名，点击即复制）</div>
      </div>
    </div>

    <!-- 主内容区 -->
    <main class="min-h-0 flex-1">
      <div class="mx-auto h-full max-w-[1440px] border-x border-[#252832]">
        <div v-if="loading" class="flex h-64 items-center justify-center text-sm text-[#7c8396]">
          正在加载宝石专项词典...
        </div>
        <div v-else-if="loadError" class="flex h-64 items-center justify-center text-sm text-[#f87171]">
          {{ loadError }}
        </div>
        <VirtualDictList
          v-else-if="viewMode === 'list'"
          :items="searchOutput.results"
          :selected-index="selectedIndex"
          :gem-icon-mode="gemIconMode"
          @copy="copyText"
          @select-tag="handleSelectTag"
        />
        <GemcuttingBoard
          v-else
          :items="searchOutput.results"
          :active-sub="activeSub"
          :active-tier="activeTier"
          :gem-icon-mode="gemIconMode"
          :meta="meta"
          @copy="copyText"
        />
      </div>
    </main>

    <!-- 纯色扁平 Toast 提示 -->
    <div
      v-if="toastText"
      class="fixed bottom-5 right-5 z-50 rounded border border-[#d4a056] bg-[#14161b] px-3.5 py-2 text-xs font-medium text-[#e6e8ed]"
    >
      {{ toastText }}
    </div>
  </div>
</template>
