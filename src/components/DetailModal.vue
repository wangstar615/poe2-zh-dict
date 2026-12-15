<script setup>
import { computed, onMounted, onBeforeUnmount } from 'vue';
import CategoryIcon from './CategoryIcon.vue';
import { getCategoryMeta } from '../utils/search.js';

const props = defineProps({
  item: {
    type: Object,
    default: null
  },
  gemIconMode: {
    type: String,
    default: 'skill'
  }
});

const emit = defineEmits(['close', 'copy']);

const catMeta = computed(() => getCategoryMeta(props.item?.cat));

const iconSrc = computed(() => {
  if (!props.item) return '';
  if (props.gemIconMode === 'gem' && props.item.gemIcon) return props.item.gemIcon;
  return props.item.icon || props.item.gemIcon || '';
});

const cnEffects = computed(() => {
  if (!props.item) return [];
  if (Array.isArray(props.item.effectsCn) && props.item.effectsCn.length) return props.item.effectsCn;
  if (props.item.descCn) return [props.item.descCn];
  return [];
});

const twEffects = computed(() => {
  if (!props.item) return [];
  if (Array.isArray(props.item.effectsTw) && props.item.effectsTw.length) return props.item.effectsTw;
  if (props.item.descTw) return [props.item.descTw];
  return [];
});

function onKeydown(e) {
  if (e.key === 'Escape' && props.item) {
    emit('close');
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));
</script>

<template>
  <div
    v-if="item"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    @click.self="emit('close')"
  >
    <div class="flex max-h-[85vh] w-full max-w-[880px] flex-col overflow-hidden rounded border border-[#2d3240] bg-[#14161b]">
      <!-- 顶部标题栏 -->
      <div class="flex items-start justify-between gap-4 border-b border-[#252832] bg-[#0d0e11] px-5 py-4">
        <div class="flex min-w-0 items-center gap-3.5">
          <div class="flex h-12 w-12 shrink-0 items-center justify-center rounded border border-[#252832] bg-[#14161b]">
            <img v-if="iconSrc" :src="iconSrc" :alt="item.cn || item.tw" class="h-11 w-11 object-contain" />
            <CategoryIcon v-else :category="item.cat" />
          </div>
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <span class="rounded px-1.5 py-0.5 text-[11px] font-medium" :class="catMeta.colorClass">
                {{ catMeta.label }}
              </span>
              <span v-if="item.sub" class="rounded border border-[#252832] bg-[#14161b] px-1.5 py-0.5 text-[11px] text-[#9aa1b2]">
                {{ item.sub }}
              </span>
              <span
                v-for="p in item.propsCn || []"
                :key="p"
                class="rounded border border-[#252832] bg-[#14161b] px-1.5 py-0.5 text-[11px] text-[#7c8396]"
              >
                {{ p }}
              </span>
            </div>
            <div class="mt-2 flex flex-wrap items-center gap-3">
              <button
                type="button"
                class="text-base font-semibold text-[#e6e8ed] hover:text-[#d4a056]"
                title="点击复制国服简体名称"
                @click="emit('copy', item.cn, '国服简体')"
              >
                {{ item.cn || '—' }}
              </button>
              <span class="text-[#3c4252]">/</span>
              <button
                type="button"
                class="text-base font-semibold text-[#d4a056] hover:underline"
                title="点击复制国际服繁体名称"
                @click="emit('copy', item.tw, '国际服繁体')"
              >
                {{ item.tw || '—' }}
              </button>
              <span class="text-[#3c4252]">/</span>
              <button
                type="button"
                class="font-mono text-sm text-[#9aa1b2] hover:text-[#e6e8ed]"
                title="点击复制英文原名"
                @click="emit('copy', item.en, '英文原名')"
              >
                {{ item.en || '—' }}
              </button>
            </div>
            <div v-if="item.alias && item.alias.length" class="mt-1 text-xs text-[#7c8396]">
              编年史原简中译名：{{ item.alias.join(' / ') }}
            </div>
          </div>
        </div>

        <button
          type="button"
          class="shrink-0 rounded border border-[#252832] bg-[#14161b] px-2.5 py-1 text-xs text-[#9aa1b2] hover:border-[#d4a056] hover:text-[#e6e8ed]"
          @click="emit('close')"
        >
          关闭 (Esc)
        </button>
      </div>

      <!-- 双语完整作用说明区 -->
      <div class="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-5 md:grid-cols-2">
        <div class="rounded border border-[#252832] bg-[#0d0e11] p-4">
          <div class="mb-2.5 flex items-center justify-between border-b border-[#252832] pb-2">
            <span class="text-xs font-semibold text-[#e6e8ed]">国服简体说明</span>
            <button
              v-if="cnEffects.length"
              type="button"
              class="text-[11px] text-[#7c8396] hover:text-[#d4a056]"
              @click="emit('copy', cnEffects.join('\n'), '国服说明')"
            >
              复制全部说明
            </button>
          </div>
          <ul v-if="cnEffects.length" class="space-y-2 text-[13px] leading-relaxed text-[#c6cbd6]">
            <li v-for="(line, idx) in cnEffects" :key="idx" class="border-l-2 border-[#363b49] pl-2.5">
              {{ line }}
            </li>
          </ul>
          <div v-else class="text-xs text-[#5c6375]">暂无详细效果说明</div>
        </div>

        <div class="rounded border border-[#252832] bg-[#0d0e11] p-4">
          <div class="mb-2.5 flex items-center justify-between border-b border-[#252832] pb-2">
            <span class="text-xs font-semibold text-[#d4a056]">国际服繁体说明</span>
            <button
              v-if="twEffects.length"
              type="button"
              class="text-[11px] text-[#7c8396] hover:text-[#d4a056]"
              @click="emit('copy', twEffects.join('\n'), '繁体说明')"
            >
              复制全部说明
            </button>
          </div>
          <ul v-if="twEffects.length" class="space-y-2 text-[13px] leading-relaxed text-[#d9c39b]">
            <li v-for="(line, idx) in twEffects" :key="idx" class="border-l-2 border-[#6e5630] pl-2.5">
              {{ line }}
            </li>
          </ul>
          <div v-else class="text-xs text-[#5c6375]">暫無詳細效果說明</div>
        </div>
      </div>

      <!-- 底部外链 -->
      <div class="flex items-center justify-between border-t border-[#252832] bg-[#0d0e11] px-5 py-3 text-xs">
        <span class="font-mono text-[11px] text-[#5c6375]">Slug: {{ item.id }}</span>
        <div class="flex items-center gap-2">
          <a
            :href="`https://poe2db.tw/tw/${encodeURIComponent(item.id)}`"
            target="_blank"
            rel="noopener noreferrer"
            class="rounded border border-[#252832] bg-[#14161b] px-2.5 py-1 text-[#9aa1b2] hover:border-[#d4a056] hover:text-[#d4a056]"
          >
            打开 PoE2DB 繁体
          </a>
          <a
            :href="`https://poe2db.tw/cn/${encodeURIComponent(item.id)}`"
            target="_blank"
            rel="noopener noreferrer"
            class="rounded border border-[#252832] bg-[#14161b] px-2.5 py-1 text-[#9aa1b2] hover:border-[#60a5fa] hover:text-[#60a5fa]"
          >
            打开 PoE2DB 简体
          </a>
          <a
            v-if="item.hasCm"
            :href="`https://poe2cn.caimogu.cc/p/${encodeURIComponent(item.id)}.html`"
            target="_blank"
            rel="noopener noreferrer"
            class="rounded border border-[#252832] bg-[#14161b] px-2.5 py-1 text-[#9aa1b2] hover:border-[#4ade80] hover:text-[#4ade80]"
          >
            打开踩蘑菇
          </a>
        </div>
      </div>
    </div>
  </div>
</template>
