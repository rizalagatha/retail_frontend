import { useRoute, onBeforeRouteLeave } from "vue-router";
import { useUiStore } from "@/stores/uiStore";
import { isTabbableRoute, tabIdOf } from "@/stores/tabsStore";

export function useUnsavedChanges() {
  const uiStore = useUiStore();
  const route = useRoute(); // di dalam tab = route milik tab itu sendiri
  const tabId = isTabbableRoute(route) ? tabIdOf(route) : undefined;

  onBeforeRouteLeave((to, from, next) => {
    // Halaman asal adalah tab: form tetap hidup di tab-nya, tidak perlu prompt.
    // Konfirmasi saat tab ditutup ditangani TabBar.
    if (isTabbableRoute(from)) {
      next();
      return;
    }
    if (uiStore.hasUnsavedChanges) {
      next(false);
      uiStore.openLeaveDialog(to);
    } else {
      next();
    }
  });

  const markAsDirty = (): void => uiStore.setUnsavedChanges(true, tabId);
  const markAsSaved = (): void => uiStore.setUnsavedChanges(false, tabId);

  return { markAsDirty, markAsSaved };
}
