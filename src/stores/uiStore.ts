import { defineStore } from "pinia";
import { computed, ref, watch } from "vue";
import type { RouteLocationNormalized } from "vue-router";
import { useTabsStore } from "@/stores/tabsStore";

const NO_TAB = "__no-tab__";

export const useUiStore = defineStore("ui", () => {
  // --- STATE 1: UNSAVED CHANGES (per tab) & NAVIGATION ---
  const dirtyTabIds = ref<string[]>([]);
  const isLeaveDialogVisible = ref(false);
  const pendingRoute = ref<RouteLocationNormalized | null>(null);

  const currentKey = (): string => useTabsStore().activeId ?? NO_TAB;

  // Tab yang sedang tampil (dipakai indikator footer & guard leave)
  const hasUnsavedChanges = computed(() => dirtyTabIds.value.includes(currentKey()));
  // Tab mana pun (dipakai peringatan update/reload & tutup browser)
  const hasAnyUnsavedChanges = computed(() => dirtyTabIds.value.length > 0);

  const isTabDirty = (id: string): boolean => dirtyTabIds.value.includes(id);

  // tabId kosong = tab yang sedang aktif saat dipanggil
  const setUnsavedChanges = (value: boolean, tabId?: string): void => {
    const id = tabId ?? currentKey();
    const rest = dirtyTabIds.value.filter((x) => x !== id);
    dirtyTabIds.value = value ? [...rest, id] : rest;
  };

  // Tab yang ditutup / logout: buang status kotornya
  watch(
    () => useTabsStore().tabs,
    (tabs) => {
      dirtyTabIds.value = dirtyTabIds.value.filter(
        (id) => id === NO_TAB || tabs.some((t) => t.id === id)
      );
    }
  );

  const openLeaveDialog = (to: RouteLocationNormalized) => {
    pendingRoute.value = to;
    isLeaveDialogVisible.value = true;
  };

  const closeLeaveDialog = () => {
    isLeaveDialogVisible.value = false;
    pendingRoute.value = null;
  };

  // --- STATE 2: DARK MODE ---
  const isDark = ref(localStorage.getItem("user_theme") === "dark");

  const toggleTheme = () => {
    isDark.value = !isDark.value;
    localStorage.setItem("user_theme", isDark.value ? "dark" : "light");
  };

  return {
    hasUnsavedChanges,
    hasAnyUnsavedChanges,
    isTabDirty,
    isLeaveDialogVisible,
    pendingRoute,
    setUnsavedChanges,
    openLeaveDialog,
    closeLeaveDialog,
    isDark,
    toggleTheme,
  };
});
