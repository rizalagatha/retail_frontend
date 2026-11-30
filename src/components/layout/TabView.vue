<script setup lang="ts">
import { watch } from "vue";
import { useToast } from "vue-toastification";
import TabPane from "@/components/layout/TabPane.vue";
import { MAX_TABS, useTabsStore } from "@/stores/tabsStore";

const tabsStore = useTabsStore();
const toast = useToast();

watch(
  () => tabsStore.limitHits,
  () => toast.warning(`Maksimal ${MAX_TABS} tab. Tutup salah satu dulu.`)
);
</script>

<template>
  <TabPane
    v-for="tab in tabsStore.tabs"
    :key="tab.key"
    :tab="tab"
    :active="tab.id === tabsStore.activeId"
  />
  <router-view v-if="tabsStore.activeId === null" v-slot="{ Component, route }">
    <transition name="slide-fade" mode="out-in">
      <keep-alive :include="['HomeView']">
        <component :is="Component" :key="route.path" />
      </keep-alive>
    </transition>
  </router-view>
</template>

<style>
.slide-fade-enter-active,
.slide-fade-leave-active {
  transition: transform 0.28s cubic-bezier(0.25, 0.8, 0.25, 1), opacity 0.24s ease;
  will-change: transform, opacity;
}
.slide-fade-enter-from {
  transform: translateX(16px);
  opacity: 0;
}
.slide-fade-leave-to {
  transform: translateX(-16px);
  opacity: 0;
}
</style>
