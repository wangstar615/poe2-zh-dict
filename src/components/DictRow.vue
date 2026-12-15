<script setup>
import { ref, computed, watch } from 'vue';
import CategoryIcon from './CategoryIcon.vue';
import { getCategoryMeta } from '../utils/search.js';

const props = defineProps({
  item: {
    type: Object,
    required: true
  },
  selected: {
    type: Boolean,
    default: false
  },
  gemIconMode: {
    type: String,
    default: 'skill'
  }
});

const emit = defineEmits(['copy', 'selectTag', 'inspect']);

const imgState = ref('primary');

watch(
  () => [props.item.id, props.gemIconMode],
  () => {
    imgState.value = 'primary';
  }
);

const activeIconSrc = computed(() => {
  if (imgState.value === 'empty') return '';
  if (props.gemIconMode === 'gem' && props.item.gemIcon && imgState.value === 'primary') {
    return props.item.gemIcon;
  }
  if (imgState.value === 'primary') {
    return props.item.icon || props.item.gemIcon || '';
  }
  if (imgState.value === 'fallback') {
    if (props.gemIconMode === 'gem') return props.item.icon || '';
    return props.item.gemIcon || '';
  }
  return '';
});

function handleImgError() {
  if (imgState.value === 'primary' && (props.item.gemIcon || props.item.icon) && props.item.gemIcon !== props.item.icon) {
    imgState.value = 'fallback';
  } else {
    imgState.value = 'empty';
  }
}

const catMeta = computed(() => getCategoryMeta(props.item.cat));
const isCurrency = computed(() => props.item.cat === 'currency');

const colorBarClass = computed(() => {
  if (props.item.color === 'red') return 'border-l-2 border-l-[#ef4444]';
  if (props.item.color === 'green') return 'border-l-2 border-l-[#22c55e]';
  if (props.item.color === 'blue') return 'border-l-2 border-l-[#3b82f6]';
  return '';
});

const subAndTierLabel = computed(() => {
  const parts = [];
  if (props.item.sub) parts.push(props.item.sub);
  if (props.item.tier) parts.push(`T${props.item.tier}`);
  return parts.join(' · ');
});

const hasDetails = computed(
  () =>
    (Array.isArray(props.item.effectsCn) && props.item.effectsCn.length > 0) ||
    Boolean(props.item.descCn) ||
    Boolean(props.item.descTw)
);

const poe2dbTwUrl = computed(() => `https://poe2db.tw/tw/${encodeURIComponent(props.item.id)}`);
const poe2dbCnUrl = computed(() => `https://poe2db.tw/cn/${encodeURIComponent(props.item.id)}`);
const caimoguUrl = computed(() =>
  props.item.hasCm ? `https://poe2cn.caimogu.cc/p/${encodeURIComponent(props.item.id)}.html` : ''
);
</script>

<template>
  <div
    class="group flex h-[92px] items-center gap-3 border-b border-[#252832] px-4 transition-colors"
    :class="[selected ? 'bg-[#1f232d]' : 'bg-[#0d0e11] hover:bg-[#14161b]', colorBarClass]"
  >
    <!-- 图标 + 大类/子类/等阶 -->
    <div class="flex w-[168px] shrink-0 items-center gap-2.5">
      <div
        class="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded border border-[#252832] bg-[#14161b]"
      >
        <img
          v-if="activeIconSrc"
          :src="activeIconSrc"
          :alt="item.cn || item.tw"
          class="h-10 w-10 object-contain"
          loading="lazy"
          decoding="async"
          @error="handleImgError"
        />
        <CategoryIcon v-else :category="item.cat" />
      </div>
      <div class="min-w-0 flex-1">
        <span
          class="inline-block rounded px-1.5 py-0.5 text-[11px] font-medium leading-tight"
          :class="catMeta.colorClass"
        >
          {{ catMeta.label }}
        </span>
        <div
          v-if="subAndTierLabel"
          class="mt-1 truncate text-[11px] text-[#8d94a6]"
          :title="subAndTierLabel"
        >
          {{ subAndTierLabel }}
        </div>
      </div>
    </div>

    <!-- 三语并排对照区 -->
    <div class="grid min-w-0 flex-1 grid-cols-3 gap-3">
      <!-- 国服简体 + 标签/作用说明 -->
      <div class="min-w-0">
        <div class="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            class="min-w-0 truncate text-left text-[14px] font-medium text-[#e6e8ed] hover:text-[#d4a056]"
            :title="`点击复制国服简体：${item.cn}`"
            @click="emit('copy', item.cn, '国服简体')"
          >
            {{ item.cn || '—' }}
          </button>
          <span
            v-if="item.alias && item.alias.length"
            class="hidden max-w-[96px] shrink-0 truncate rounded border border-[#2d3240] bg-[#14161b] px-1 py-0.2 text-[10px] text-[#9aa1b2] lg:inline-block"
            :title="`编年史原简中译名：${item.alias.join(' / ')}`"
          >
            又译: {{ item.alias[0] }}
          </span>
        </div>

        <div v-if="item.tagsCn && item.tagsCn.length" class="mt-1.5 flex items-center gap-1 overflow-hidden">
          <button
            v-for="tag in item.tagsCn.slice(0, 4)"
            :key="tag"
            type="button"
            class="shrink-0 rounded bg-[#1a1d24] px-1.5 py-0.5 text-[10px] text-[#8d94a6] hover:bg-[#252832] hover:text-[#e6e8ed]"
            :title="`按标签筛选：${tag}`"
            @click="emit('selectTag', tag)"
          >
            {{ tag }}
          </button>
        </div>
        <button
          v-else-if="item.descCn"
          type="button"
          class="mt-1 line-clamp-2 text-left text-[11px] leading-snug hover:text-[#e6e8ed]"
          :class="isCurrency ? 'text-[#a8b0c2]' : 'text-[#6d7485]'"
          :title="`${item.descCn}\n（点击查看双语完整说明）`"
          @click="emit('inspect', item)"
        >
          {{ item.descCn }}
        </button>
      </div>

      <!-- 国际服繁体 + 繁体标签/作用说明 -->
      <div class="min-w-0">
        <button
          type="button"
          class="block max-w-full truncate text-left text-[14px] font-medium text-[#d4a056] hover:underline"
          :title="`点击复制国际服繁体：${item.tw}`"
          @click="emit('copy', item.tw, '国际服繁体')"
        >
          {{ item.tw || '—' }}
        </button>

        <div v-if="item.tagsTw && item.tagsTw.length" class="mt-1.5 flex items-center gap-1 overflow-hidden">
          <button
            v-for="tag in item.tagsTw.slice(0, 4)"
            :key="tag"
            type="button"
            class="shrink-0 rounded bg-[#1a1d24] px-1.5 py-0.5 text-[10px] text-[#9c845b] hover:bg-[#252832] hover:text-[#d4a056]"
            :title="`按繁体标签筛选：${tag}`"
            @click="emit('selectTag', tag)"
          >
            {{ tag }}
          </button>
        </div>
        <button
          v-else-if="item.descTw"
          type="button"
          class="mt-1 line-clamp-2 text-left text-[11px] leading-snug hover:text-[#d4a056]"
          :class="isCurrency ? 'text-[#b5a07a]' : 'text-[#6d7485]'"
          :title="`${item.descTw}\n（點擊查看雙語完整說明）`"
          @click="emit('inspect', item)"
        >
          {{ item.descTw }}
        </button>
      </div>

      <!-- 英文原名 + 堆叠/需求属性或说明 -->
      <div class="min-w-0">
        <button
          type="button"
          class="block max-w-full truncate text-left font-mono text-[13px] text-[#9aa1b2] hover:text-[#e6e8ed]"
          :title="`点击复制英文原名：${item.en}`"
          @click="emit('copy', item.en, '英文原名')"
        >
          {{ item.en || '—' }}
        </button>
        <div
          v-if="isCurrency && item.propsCn && item.propsCn.length"
          class="mt-1.5 truncate text-[11px] text-[#7c8396]"
          :title="item.propsCn.join(' · ')"
        >
          {{ item.propsCn.join(' · ') }}
        </div>
        <div
          v-else-if="!isCurrency && (item.descCn || item.droppedBy)"
          class="mt-1.5 truncate text-[11px] text-[#6d7485]"
          :title="[item.descCn, item.descTw, item.droppedBy ? `掉落: ${item.droppedBy}` : ''].filter(Boolean).join('\n')"
        >
          {{ item.droppedBy ? `掉落: ${item.droppedBy}` : item.descCn }}
        </div>
      </div>
    </div>

    <!-- 外链与说明操作区 -->
    <div class="flex w-[184px] shrink-0 items-center justify-end gap-1.5 text-[11px]">
      <button
        v-if="hasDetails"
        type="button"
        class="rounded border border-[#2d3240] bg-[#1a1d24] px-2 py-1 text-[#d4a056] hover:border-[#d4a056] hover:bg-[#2c2519]"
        title="查看完整简繁双语作用说明"
        @click="emit('inspect', item)"
      >
        说明
      </button>
      <a
        :href="poe2dbTwUrl"
        target="_blank"
        rel="noopener noreferrer"
        class="rounded border border-[#252832] bg-[#14161b] px-2 py-1 text-[#9aa1b2] hover:border-[#d4a056] hover:text-[#d4a056]"
        title="前往 PoE2DB 繁体中文页"
      >
        繁DB
      </a>
      <a
        :href="poe2dbCnUrl"
        target="_blank"
        rel="noopener noreferrer"
        class="rounded border border-[#252832] bg-[#14161b] px-2 py-1 text-[#9aa1b2] hover:border-[#60a5fa] hover:text-[#60a5fa]"
        title="前往 PoE2DB 简体中文页"
      >
        简DB
      </a>
      <a
        v-if="caimoguUrl"
        :href="caimoguUrl"
        target="_blank"
        rel="noopener noreferrer"
        class="rounded border border-[#252832] bg-[#14161b] px-2 py-1 text-[#9aa1b2] hover:border-[#4ade80] hover:text-[#4ade80]"
        title="前往踩蘑菇国服详情页"
      >
        蘑菇
      </a>
    </div>
  </div>
</template>
