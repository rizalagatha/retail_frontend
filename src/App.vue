<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, onUnmounted, watch, type Component } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useAuthStore } from "./stores/authStore";
import { useUiStore } from "@/stores/uiStore"; // Import UI Store
import { startKiosk } from "@/composables/useKiosk";
import KioskOverlay from "@/components/KioskOverlay.vue";

const authStore = useAuthStore();
const uiStore = useUiStore(); // Panggil UI Store
const route = useRoute();
const router = useRouter();
const isKatalogMode = import.meta.env.VITE_APP_MODE === "KATALOG";
// Dimuat hanya di build katalog
const CartDock = defineAsyncComponent(() => import("@/components/CartDock.vue"));

onMounted(() => {
  authStore.checkAuthStatus();
  authStore.initConnectivityCheck();
  startKiosk(router); // hanya aktif bila dibuka dengan ?kiosk=1
});

onUnmounted(() => {
  authStore.clearConnectivityCheck();
});

const layoutCache = new Map<string, Component>();

const getLayout = (name: string): Component => {
  const cached = layoutCache.get(name);
  if (cached) return cached;
  const created = defineAsyncComponent(() => import(`@/layouts/${name}.vue`));
  layoutCache.set(name, created);
  return created;
};

const layoutComponent = computed<Component>(() =>
  getLayout((route.meta.layout as string | undefined) || "DefaultLayout")
);

const updateTitle = () => {
  const title = route.meta?.title || route.name || "Retail";
  document.title = isKatalogMode ? `${title} | Kaosan` : `${title} - Retail Kaosan`;
};

watch(
  () => route.path,
  () => updateTitle(),
  { immediate: true }
);
</script>

<template>
  <v-app class="desktop-app-container bg-background" :theme="uiStore.isDark ? 'dark' : 'light'">
    <component :is="layoutComponent" />
    <KioskOverlay />
    <CartDock v-if="isKatalogMode" />
  </v-app>
</template>

<style scoped>
.v-main {
  min-height: 100vh;
}
/* Global — dropdown kota combobox */
.v-overlay__content .v-list-item-title {
  font-size: 12px !important;
}

.v-overlay__content .v-list-item-subtitle {
  font-size: 10px !important;
}
</style>
