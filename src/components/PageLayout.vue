<script setup lang="ts">
import { computed } from "vue";
import { useRouter } from "vue-router";

interface Props {
  title: string;
  subtitle?: string;
  icon?: string;
  menuId?: string;
  loading?: boolean;
  blockingLoading?: boolean;
  desktopMode?: boolean;
  showBack?: boolean;
  maxWidth?: string;
}

const props = withDefaults(defineProps<Props>(), {
  subtitle: "",
  icon: "mdi-file-document-outline",
  menuId: "",
  loading: false,
  blockingLoading: false,
  desktopMode: true,
  showBack: false,
  maxWidth: "100%",
});

const emit = defineEmits<{
  "update:loading": [value: boolean];
  back: [];
}>();

const router = useRouter();

const containerClass = computed(() => ({
  "page-container": true,
  "desktop-mode": props.desktopMode,
  "modern-mode": !props.desktopMode,
}));

const blockingModel = computed({
  get: () => props.blockingLoading,
  set: (value: boolean) => emit("update:loading", value),
});

const handleBack = () => {
  emit("back");
  if (window.history.length > 1) {
    router.back();
  }
};
</script>

<template>
  <div :class="containerClass" :style="{ maxWidth: maxWidth }" :data-menu-id="menuId || undefined">
    <!-- Header Halaman -->
    <div class="page-header">
      <div class="page-title-section">
        <v-btn
          v-if="showBack"
          icon="mdi-arrow-left"
          variant="text"
          size="x-small"
          class="btn-back me-1"
          title="Kembali"
          @click="handleBack"
        />

        <div class="title-icon-box">
          <v-icon size="16" class="title-icon">{{ icon }}</v-icon>
        </div>

        <div class="title-text-group">
          <div class="d-flex align-center ga-2">
            <h1 class="page-title">{{ title }}</h1>
            <span v-if="menuId" class="menu-code-badge">#{{ menuId }}</span>
          </div>
          <slot name="subtitle">
            <p v-if="subtitle" class="page-subtitle">{{ subtitle }}</p>
          </slot>
        </div>
      </div>

      <div class="header-actions hide-scrollbar">
        <slot name="header-actions" />
      </div>
    </div>

    <!-- Area Konten Utama -->
    <div class="content-area">
      <!-- Non-blocking Top Progress Bar saat fetch data -->
      <v-progress-linear
        v-if="loading"
        indeterminate
        height="2.5"
        color="#b71c1c"
        class="top-loading-bar"
      />

      <!-- Blocking Overlay hanya jika eksplisit dipakai (misal saat save/posting) -->
      <v-overlay
        v-model="blockingModel"
        contained
        persistent
        class="d-flex align-center justify-center"
      >
        <v-progress-circular indeterminate color="#b71c1c" />
      </v-overlay>

      <div class="content-wrapper">
        <slot />
      </div>

      <div v-if="$slots.footer" class="content-footer">
        <slot name="footer" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.page-container {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;

  display: flex;
  flex-direction: column;
  margin: 0 auto;
  width: 100%;
  font-family: var(--font-sans);
}

.desktop-mode {
  height: calc(100vh - 64px);
  padding: 6px 12px 10px;
  gap: 6px;
  overflow: hidden;
}

.modern-mode {
  padding: 20px 24px;
  gap: 14px;
}

/* Header */
.page-header {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  background-color: rgb(var(--v-theme-background));
}

.modern-mode .page-header {
  position: sticky;
  top: 64px;
  z-index: 20;
  padding: 6px 0;
}

.desktop-mode .page-header {
  min-height: 32px;
  padding: 2px 0;
}

.page-title-section {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.btn-back {
  color: #b71c1c !important;
  background-color: rgba(183, 28, 28, 0.08) !important;
  border-radius: 6px !important;
}

.title-icon-box {
  width: 26px;
  height: 26px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  background-color: rgba(183, 28, 28, 0.1);
  border: 1px solid rgba(183, 28, 28, 0.2);
}

.title-icon {
  color: #b71c1c;
}

.title-text-group {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.page-title {
  font-size: 1.15rem;
  font-weight: 700;
  line-height: 1.25;
  letter-spacing: -0.015em; /* Tight tracking membuat judul lebih modern & tegas */
  color: rgb(var(--v-theme-on-background));
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.desktop-mode .page-title {
  font-size: 0.975rem;
  font-weight: 700;
  letter-spacing: -0.01em;
}

.page-subtitle {
  margin: 1px 0 0;
  font-size: 11px;
  font-weight: 500;
  line-height: 1.3;
  letter-spacing: 0.005em;
  color: rgba(var(--v-theme-on-background), 0.6);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.menu-code-badge {
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  line-height: 1;
  padding: 3px 6px;
  border-radius: 4px;
  color: #b71c1c;
  background-color: rgba(183, 28, 28, 0.08);
  border: 1px solid rgba(183, 28, 28, 0.18);
  letter-spacing: 0.02em;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

/* Content Area */
.content-area {
  flex: 1 1 0;
  min-height: 0;
  position: relative;
  display: flex;
  flex-direction: column;
  background: rgb(var(--v-theme-surface));
  border: 1px solid rgba(183, 28, 28, 0.18);
  border-radius: 8px;
  overflow: hidden;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.03);
}

/* Skala tipografi standar untuk elemen di dalam content-area */
.content-area :deep(.kpi-label) {
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  color: rgba(var(--v-theme-on-surface), 0.58);
}

.content-area :deep(.kpi-value) {
  font-size: 15px;
  font-weight: 800;
  line-height: 1.2;
  letter-spacing: -0.02em;
}

.content-area :deep(thead th) {
  font-size: 10.5px !important;
  font-weight: 700 !important;
  letter-spacing: 0.04em !important;
}

.content-area :deep(tbody td) {
  font-size: 11.5px !important;
  font-weight: 500;
  line-height: 1.35;
}

.top-loading-bar {
  position: absolute !important;
  top: 0;
  left: 0;
  right: 0;
  z-index: 30;
}

.content-wrapper {
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  padding: 16px;
}

/* Di desktop-mode, anak langsung diberi flex penuh agar tabel mengatur scroll-nya sendiri */
.desktop-mode .content-wrapper {
  padding: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.desktop-mode .content-wrapper > :deep(*) {
  flex: 1 1 0;
  min-height: 0;
}

.content-footer {
  flex-shrink: 0;
  border-top: 1px solid rgba(183, 28, 28, 0.15);
  background-color: rgb(var(--v-theme-surface));
}

/* =========================================================
   RESPONSIVE MOBILE (HP & TABLET)
   ========================================================= */
@media (max-width: 600px) {
  .desktop-mode {
    height: calc(100dvh - 104px);
    padding: 4px 6px;
    gap: 6px;
  }

  .modern-mode {
    padding: 12px;
    gap: 12px;
  }

  .page-header {
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    padding-top: 6px;
    padding-bottom: 4px;
  }

  .desktop-mode .page-header {
    min-height: auto;
  }

  .page-title {
    font-size: 1rem !important;
  }

  .header-actions {
    width: 100%;
    overflow-x: auto;
    flex-wrap: nowrap;
    padding-bottom: 2px;
    -webkit-overflow-scrolling: touch;
  }

  .hide-scrollbar::-webkit-scrollbar {
    display: none;
  }

  .hide-scrollbar {
    -ms-overflow-style: none;
    scrollbar-width: none;
  }
}
</style>
