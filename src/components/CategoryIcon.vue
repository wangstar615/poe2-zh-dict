<script setup>
defineProps({
  category: {
    type: String,
    default: 'skill'
  }
});
</script>

<template>
  <svg
    class="h-5 w-5"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <!-- 技能宝石：菱形晶体 -->
    <template v-if="category === 'skill'">
      <polygon points="12 2 20 9 12 22 4 9" class="text-[#60a5fa]" />
      <line x1="12" y1="2" x2="12" y2="22" class="text-[#60a5fa]" />
    </template>
    <!-- 精神宝石：脉冲环核心 -->
    <template v-else-if="category === 'spirit'">
      <polygon points="12 3 19 8 19 16 12 21 5 16 5 8" class="text-[#a78bfa]" />
      <circle cx="12" cy="12" r="2.5" class="text-[#a78bfa]" />
    </template>
    <!-- 辅助宝石：辅助圆环 -->
    <template v-else-if="category === 'support'">
      <circle cx="12" cy="12" r="8" class="text-[#4ade80]" />
      <circle cx="12" cy="12" r="3" class="text-[#4ade80]" />
    </template>
    <!-- 血脉辅助：双星菱形 -->
    <template v-else-if="category === 'lineage'">
      <polygon points="12 2 16 12 12 22 8 12" class="text-[#e5a95c]" />
      <polygon points="2 12 12 8 22 12 12 16" class="text-[#e5a95c]" />
    </template>
    <!-- 通货：六边形宝珠 -->
    <template v-else-if="category === 'currency'">
      <polygon points="12 2 20 7 20 17 12 22 4 17 4 7" class="text-[#d4a056]" />
      <circle cx="12" cy="12" r="2.5" class="text-[#d4a056]" />
    </template>
    <!-- 自带技能：闪电磁核 -->
    <template v-else>
      <polygon points="13 2 4 14 11 14 10 22 20 10 13 10 13 2" class="text-[#f87171]" />
    </template>
  </svg>
</template>
