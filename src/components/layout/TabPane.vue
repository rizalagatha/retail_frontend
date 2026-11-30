<script setup lang="ts">
import { provide, shallowReactive, watch } from "vue";
import {
  routeLocationKey,
  routerKey,
  useRouter,
  type RouteLocationNormalizedLoaded,
  type RouteLocationRaw,
  type Router,
} from "vue-router";
import { useTabsStore, type TabItem } from "@/stores/tabsStore";

const props = defineProps<{ tab: TabItem; active: boolean }>();

const router = useRouter();
const tabsStore = useTabsStore();

const paneRoute = shallowReactive<RouteLocationNormalizedLoaded>({ ...props.tab.route });
provide(routeLocationKey, paneRoute);

// Router milik pane: navigasi yang dipicu view di tab ini dicatat, supaya
// tab form bisa ikut tertutup saat form ditutup (tanpa mengubah view satu-satu).
const mark = (): void => tabsStore.noteViewNavigation(props.tab.id);
const paneRouter: Router = new Proxy(router, {
  get(target, prop) {
    switch (prop) {
      case "push":
        return (to: RouteLocationRaw) => {
          mark();
          return target.push(to);
        };
      case "replace":
        return (to: RouteLocationRaw) => {
          mark();
          return target.replace(to);
        };
      case "back":
        return () => {
          mark();
          target.back();
        };
      case "go":
        return (delta: number) => {
          mark();
          target.go(delta);
        };
      default:
        return Reflect.get(target, prop);
    }
  },
});
provide(routerKey, paneRouter);

watch(
  () => props.tab.route,
  (route) => {
    Object.assign(paneRoute, route);
  }
);
</script>

<template>
  <router-view v-slot="{ Component }" :route="paneRoute">
    <KeepAlive>
      <component :is="Component" v-if="active" />
    </KeepAlive>
  </router-view>
</template>
