<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue';
import DictRow from './DictRow.vue';

const ROW_HEIGHT = 92;
const BUFFER_ROWS = 8;

const props = defineProps({
  items: {
    type: Array,
    required: true
  },
  selectedIndex: {
    type: Number,
    default: -1
  },
  gemIconMode: {
    type: String,
    default: 'skill'
  }
});

const emit = defineEmits(['copy', 'selectTag', 'inspect']);

const containerRef = ref(null);
const scrollTop = ref(0);
const viewportHeight = ref(640);

let resizeObserver = null;

onMounted(() => {
  if (!containerRef.value) return;
  viewportHeight.value = containerRef.value.clientHeight || 640;
  resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      viewportHeight.value = entry.contentRect.height || 640;
    }
  });
  resizeObserver.observe(containerRef.value);
});

onBeforeUnmount(() => {
  if (resizeObserver) resizeObserver.disconnect();
});

watch(
  () => props.items,
  () => {
    if (containerRef.value) {
      containerRef.value.scrollTop = 0;
      scrollTop.value = 0;
    }
  }
);

watch(
  () => props.selectedIndex,
  (idx) => {
    if (idx < 0 || !containerRef.value) return;
    const el = containerRef.value;
    const itemTop = idx * ROW_HEIGHT;
    const itemBottom = itemTop + ROW_HEIGHT;
    if (itemTop < el.scrollTop) {
      el.scrollTop = itemTop;
    } else if (itemBottom > el.scrollTop + el.clientHeight) {
      el.scrollTop = itemBottom - el.clientHeight;
    }
  }
);

function onScroll(e) {
  scrollTop.value = e.target.scrollTop;
}

const totalHeight = computed(() => props.items.length * ROW_HEIGHT);

const startIndex = computed(() => Math.max(0, Math.floor(scrollTop.value / ROW_HEIGHT) - BUFFER_ROWS));

const endIndex = computed(() =>
  Math.min(props.items.length, Math.ceil((scrollTop.value + viewportHeight.value) / ROW_HEIGHT) + BUFFER_ROWS)
);

const visibleItems = computed(() => {
  const slice = [];
  for (let i = startIndex.value; i < endIndex.value; i++) {
    slice.push({
      index: i,
      item: props.items[i]
    });
  }
  return slice;
});

const offsetY = computed(() => startIndex.value * ROW_HEIGHT);
</script>

<template>
  <div ref="containerRef" class="h-full w-full overflow-y-auto bg-[#0d0e11]" @scroll.passive="onScroll">
    <div v-if="items.length === 0" class="flex h-64 flex-col items-center justify-center text-sm text-[#7c8396]">
      <div>未找到匹配词条</div>
      <div class="mt-1 text-xs text-[#575d6e]">试试调整分类筛选，或输入简体、繁体、英文、拼音缩写及效果说明关键词</div>
    </div>

    <div v-else class="relative w-full" :style="{ height: `${totalHeight}px` }">
      <div class="absolute left-0 right-0 top-0" :style="{ transform: `translateY(${offsetY}px)` }">
        <DictRow
          v-for="entry in visibleItems"
          :key="`${entry.item.cat}-${entry.item.id}-${entry.index}`"
          :item="entry.item"
          :selected="entry.index === selectedIndex"
          :gem-icon-mode="gemIconMode"
          @copy="(text, label) => emit('copy', text, label)"
          @select-tag="(tag) => emit('selectTag', tag)"
          @inspect="(item) => emit('inspect', item)"
        />
      </div>
    </div>
  </div>
</template>
