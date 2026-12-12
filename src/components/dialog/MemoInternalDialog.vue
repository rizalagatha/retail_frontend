<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, computed, watch } from "vue";
import { useMemoInternalDialog } from "@/composables/useMemoInternalDialog";
import { useAuthStore } from "@/stores/authStore";
import api from "@/services/api";
import { useToast } from "vue-toastification";
import axios from "axios";

interface Memo {
  id: number;
  title: string;
  filename: string;
  date: string;
  url: string;
}

const { showMemoDialog, closeMemoDialog } = useMemoInternalDialog();
const authStore = useAuthStore();
const toast = useToast();

const tab = ref<"list" | "upload">("list");
const isLoading = ref(false);
const isUploading = ref(false);
const memos = ref<Memo[]>([]);
const searchQuery = ref("");
const selectedMemo = ref<Memo | null>(null);
const selectedPdfUrl = ref<string | null>(null);

// --- State Resize Dialog ---
const dialogWidth = ref(980);
const dialogHeight = ref(720);
const isResizing = ref(false);

const startResize = (e: MouseEvent) => {
  e.preventDefault();
  isResizing.value = true;
  window.addEventListener("mousemove", handleResize);
  window.addEventListener("mouseup", stopResize);
};

const handleResize = (e: MouseEvent) => {
  if (!isResizing.value) return;

  const maxWidth = window.innerWidth - 32;
  const maxHeight = window.innerHeight - 32;
  const newWidth = e.clientX - (window.innerWidth - dialogWidth.value) / 2;
  const newHeight = e.clientY - (window.innerHeight - dialogHeight.value) / 2;

  dialogWidth.value = Math.min(Math.max(newWidth, 640), maxWidth);
  dialogHeight.value = Math.min(Math.max(newHeight, 460), maxHeight);
};

const stopResize = () => {
  isResizing.value = false;
  window.removeEventListener("mousemove", handleResize);
  window.removeEventListener("mouseup", stopResize);
};

// --- Form Upload ---
const uploadData = ref<{ title: string; file: File | File[] | null }>({
  title: "",
  file: null,
});

const isKdc = computed(() => authStore.user?.cabang === "KDC");

const filteredMemos = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  if (!q) return memos.value;
  return memos.value.filter(
    (m) =>
      m.title.toLowerCase().includes(q) ||
      (m.date && m.date.toLowerCase().includes(q)) ||
      (m.filename && m.filename.toLowerCase().includes(q))
  );
});

const selectedFile = computed<File | null>(() => {
  const f = uploadData.value.file;
  if (!f) return null;
  return Array.isArray(f) ? f[0] ?? null : f;
});

// Otomatis isi judul dari nama file PDF jika judul masih kosong
watch(selectedFile, (file) => {
  if (file && !uploadData.value.title.trim()) {
    uploadData.value.title = file.name.replace(/\.pdf$/i, "");
  }
});

const buildStreamUrl = (url: string): string | null => {
  if (!url || url.includes("undefined")) return null;
  const fileName = url.split("/").pop();
  if (!fileName) return null;

  let apiUrl = (api.defaults.baseURL ||
    import.meta.env.VITE_API_BASE_URL ||
    window.location.origin) as string;
  apiUrl = apiUrl.replace(/\/$/, "");
  if (!apiUrl.endsWith("/api")) apiUrl += "/api";

  return `${apiUrl}/memos/stream/${fileName}`;
};

const selectMemo = (memo: Memo) => {
  const streamUrl = buildStreamUrl(memo.url);
  if (!streamUrl) {
    toast.error("URL atau nama file memo tidak valid.");
    return;
  }
  selectedMemo.value = memo;
  selectedPdfUrl.value = streamUrl;
};

const openInNewTab = () => {
  if (selectedPdfUrl.value) {
    window.open(selectedPdfUrl.value, "_blank", "noopener,noreferrer");
  }
};

const fetchMemos = async () => {
  isLoading.value = true;
  try {
    const res = await api.get<Memo[]>("/memo-internal");
    memos.value = res.data || [];

    // Otomatis pilih memo pertama jika belum ada yang dipilih
    if (memos.value.length > 0 && !selectedMemo.value) {
      selectMemo(memos.value[0]);
    }
  } catch (error) {
    console.error("Gagal load memo", error);
    toast.error("Gagal memuat daftar memo internal.");
  } finally {
    isLoading.value = false;
  }
};

const handleUpload = async () => {
  const file = selectedFile.value;
  const title = uploadData.value.title.trim();
  if (!file || !title) {
    toast.warning("Judul memo dan file PDF wajib diisi.");
    return;
  }

  const formData = new FormData();
  formData.append("file", file);
  formData.append("title", title);

  try {
    isUploading.value = true;
    await api.post("/memo-internal/upload", formData);
    toast.success("Memo berhasil diupload & dipublikasikan.");
    uploadData.value = { title: "", file: null };
    tab.value = "list";
    selectedMemo.value = null;
    await fetchMemos();
  } catch (error: unknown) {
    let errorMessage = "Gagal upload memo.";
    if (axios.isAxiosError(error)) {
      errorMessage = error.response?.data?.message || error.message || errorMessage;
    } else if (error instanceof Error) {
      errorMessage = error.message;
    }
    toast.error(errorMessage);
  } finally {
    isUploading.value = false;
  }
};

watch(showMemoDialog, (val) => {
  if (val && memos.value.length === 0) {
    fetchMemos();
  }
});

onMounted(fetchMemos);

onBeforeUnmount(() => {
  window.removeEventListener("mousemove", handleResize);
  window.removeEventListener("mouseup", stopResize);
});
</script>

<template>
  <v-dialog
    v-model="showMemoDialog"
    :width="dialogWidth"
    :height="dialogHeight"
    scrollable
    persistent
  >
    <v-card
      rounded="lg"
      :class="['memo-dialog-card resizable-card', { 'is-resizing': isResizing }]"
    >
      <!-- Header Merah Kaosan -->
      <div class="dialog-header">
        <div class="d-flex align-center ga-2">
          <v-icon size="20" color="white">mdi-bulletin-board</v-icon>
          <span class="dialog-title">Memo Internal Management</span>
          <v-chip size="x-small" variant="flat" class="header-count-chip tabular-num">
            {{ memos.length }} Dokumen
          </v-chip>
        </div>

        <div class="d-flex align-center ga-2">
          <span class="size-indicator tabular-num">
            {{ Math.round(dialogWidth) }} × {{ Math.round(dialogHeight) }}
          </span>
          <v-btn
            icon="mdi-refresh"
            size="x-small"
            variant="text"
            color="white"
            title="Muat ulang daftar memo"
            :loading="isLoading"
            @click="fetchMemos"
          />
          <v-btn
            icon="mdi-close"
            size="x-small"
            variant="text"
            color="white"
            title="Tutup"
            @click="closeMemoDialog"
          />
        </div>
      </div>

      <!-- Bar Navigasi Tab (Terkunci agar tidak tertimpa konten) -->
      <div class="dialog-tabs-bar">
        <v-tabs
          v-model="tab"
          density="compact"
          height="38"
          color="red-darken-4"
          slider-color="red-darken-4"
          class="kaosan-tabs"
        >
          <v-tab value="list" class="kaosan-tab">
            <v-icon start size="16">mdi-file-document-multiple-outline</v-icon>
            Daftar Memo
          </v-tab>
          <v-tab v-if="isKdc" value="upload" class="kaosan-tab">
            <v-icon start size="16">mdi-file-upload-outline</v-icon>
            Upload Memo Baru
          </v-tab>
        </v-tabs>
      </div>

      <!-- Konten Utama -->
      <div class="dialog-body">
        <!-- TAB 1: DAFTAR MEMO & PREVIEW PDF -->
        <div v-if="tab === 'list'" class="memo-split-layout">
          <!-- Sidebar Kiri: Pencarian & Daftar Memo -->
          <div class="memo-sidebar">
            <div class="sidebar-search">
              <v-text-field
                v-model="searchQuery"
                placeholder="Cari nomor atau judul memo..."
                prepend-inner-icon="mdi-magnify"
                variant="outlined"
                density="compact"
                hide-details
                clearable
                class="search-field"
              />
            </div>

            <div class="sidebar-list-scroll">
              <div v-if="isLoading && memos.length === 0" class="sidebar-state">
                <v-progress-circular indeterminate size="24" width="2" color="red-darken-4" />
                <span>Memuat daftar memo...</span>
              </div>

              <div v-else-if="filteredMemos.length === 0" class="sidebar-state">
                <v-icon size="32" color="red-darken-4" class="opacity-40">
                  mdi-file-search-outline
                </v-icon>
                <span>
                  {{ searchQuery ? "Memo tidak ditemukan." : "Belum ada memo internal." }}
                </span>
              </div>

              <div v-else class="memo-list">
                <button
                  v-for="memo in filteredMemos"
                  :key="memo.id"
                  type="button"
                  class="memo-item"
                  :class="{ 'is-active': selectedMemo?.id === memo.id }"
                  @click="selectMemo(memo)"
                >
                  <div class="memo-item-icon">
                    <v-icon size="20" color="red-darken-4">mdi-file-pdf-box</v-icon>
                  </div>
                  <div class="memo-item-content">
                    <div class="memo-item-title">{{ memo.title }}</div>
                    <div class="memo-item-meta">
                      <v-icon size="12">mdi-calendar-blank-outline</v-icon>
                      <span class="tabular-num">{{ memo.date }}</span>
                    </div>
                  </div>
                </button>
              </div>
            </div>
          </div>

          <!-- Panel Kanan: Viewer PDF -->
          <div class="memo-viewer">
            <template v-if="selectedMemo && selectedPdfUrl">
              <div class="viewer-topbar">
                <div class="viewer-doc-info">
                  <div class="viewer-doc-title">{{ selectedMemo.title }}</div>
                  <div class="viewer-doc-date tabular-num">
                    Tanggal terbit: {{ selectedMemo.date }}
                  </div>
                </div>
                <v-btn
                  size="x-small"
                  prepend-icon="mdi-open-in-new"
                  class="btn-header-action flex-shrink-0"
                  @click="openInNewTab"
                >
                  Buka Tab Baru
                </v-btn>
              </div>

              <div class="viewer-frame-wrap">
                <iframe :src="selectedPdfUrl" title="Preview Memo Internal" class="pdf-iframe" />
              </div>
            </template>

            <div v-else class="viewer-empty">
              <v-icon size="56" color="red-darken-4" class="opacity-30 mb-2">
                mdi-file-pdf-box
              </v-icon>
              <div class="viewer-empty-title">Belum Ada Memo Dipilih</div>
              <div class="viewer-empty-sub">
                Pilih salah satu dokumen memo di panel kiri untuk membaca isinya.
              </div>
            </div>
          </div>
        </div>

        <!-- TAB 2: UPLOAD MEMO BARU (KHUSUS KDC) -->
        <div v-else-if="tab === 'upload' && isKdc" class="upload-tab-container">
          <v-form class="upload-card" @submit.prevent="handleUpload">
            <div class="upload-card-head">
              <div class="upload-card-title">Publikasikan Memo Internal Baru</div>
              <div class="upload-card-sub">
                Dokumen PDF yang diunggah akan langsung dapat dibaca oleh seluruh cabang store.
              </div>
            </div>

            <v-text-field
              v-model="uploadData.title"
              label="Nomor & Judul Memo *"
              placeholder="Contoh: 019/MI/Dir-KP/XII/2026 - Ketentuan Operasional..."
              variant="outlined"
              density="compact"
              prepend-inner-icon="mdi-format-title"
              hide-details
              class="form-field mb-3"
            />

            <v-file-input
              v-model="uploadData.file"
              label="Pilih Dokumen PDF *"
              variant="outlined"
              density="compact"
              accept="application/pdf"
              prepend-icon=""
              prepend-inner-icon="mdi-file-pdf-box"
              show-size
              hide-details
              class="form-field mb-4"
            />

            <div v-if="selectedFile" class="selected-file-pill mb-4">
              <v-icon size="18" color="red-darken-4">mdi-check-circle</v-icon>
              <span class="text-truncate font-weight-bold">{{ selectedFile.name }}</span>
            </div>

            <div class="d-flex justify-end ga-2">
              <v-btn
                size="small"
                class="btn-header-action"
                :disabled="isUploading"
                @click="tab = 'list'"
              >
                Batal
              </v-btn>
              <v-btn
                size="small"
                type="submit"
                prepend-icon="mdi-cloud-upload-outline"
                class="btn-primary-red"
                :loading="isUploading"
                :disabled="!selectedFile || !uploadData.title.trim()"
              >
                Simpan & Publish Memo
              </v-btn>
            </div>
          </v-form>
        </div>
      </div>

      <!-- Handle Resize Pojok Kanan Bawah -->
      <div class="resize-handle" title="Tarik untuk ubah ukuran dialog" @mousedown="startResize">
        <v-icon size="14" color="red-darken-4">mdi-resize-bottom-right</v-icon>
      </div>
    </v-card>
  </v-dialog>
</template>

<style scoped>
/* ==========================================================================
   APLIKASI RETAIL KAOSAN — TEMA MERAH (#B71C1C)
   ========================================================================== */

.memo-dialog-card {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;
  position: relative;
  user-select: none;
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  border: 1px solid rgba(183, 28, 28, 0.25);
}

/* Header Utama */
.dialog-header {
  flex-shrink: 0;
  height: 42px;
  padding: 0 12px 0 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: linear-gradient(90deg, #b71c1c 0%, #8e0000 100%);
  color: #ffffff;
}

.dialog-title {
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.2px;
}

.header-count-chip {
  background-color: rgba(255, 255, 255, 0.18) !important;
  color: #ffffff !important;
  font-weight: 700;
  font-size: 10px;
}

.size-indicator {
  font-size: 10.5px;
  opacity: 0.75;
}

/* Tab Navigasi (Terkunci flex-shrink: 0 agar tidak tertimpa konten) */
.dialog-tabs-bar {
  flex-shrink: 0;
  background-color: rgba(183, 28, 28, 0.04);
  border-bottom: 1px solid rgba(183, 28, 28, 0.18);
  padding: 0 12px;
}

.kaosan-tab {
  font-size: 11.5px !important;
  font-weight: 700 !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  min-height: 38px !important;
}

/* Body Dialog */
.dialog-body {
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background-color: rgb(var(--v-theme-surface));
}

/* Split Layout Daftar Memo & Viewer */
.memo-split-layout {
  flex: 1 1 0;
  min-height: 0;
  display: grid;
  grid-template-columns: 320px minmax(0, 1fr);
  overflow: hidden;
}

/* Sidebar Kiri */
.memo-sidebar {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-right: 1px solid rgba(183, 28, 28, 0.16);
  background-color: rgba(183, 28, 28, 0.015);
}

.sidebar-search {
  flex-shrink: 0;
  padding: 8px 10px;
  border-bottom: 1px solid rgba(183, 28, 28, 0.12);
}

.search-field :deep(.v-field),
.form-field :deep(.v-field) {
  --v-field-border-radius: 8px;
  font-size: 11px !important;
  border-radius: 8px !important;
  background-color: rgb(var(--v-theme-surface)) !important;
  box-shadow: none !important;
}

.search-field :deep(.v-field__outline),
.form-field :deep(.v-field__outline) {
  color: #b71c1c;
  --v-field-border-opacity: 0.28;
}

.search-field :deep(.v-field--focused .v-field__outline),
.form-field :deep(.v-field--focused .v-field__outline) {
  --v-field-border-opacity: 1;
}

.search-field :deep(input),
.form-field :deep(input),
.form-field :deep(.v-label) {
  font-size: 11px !important;
}

.sidebar-list-scroll {
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  padding: 6px;
}

.memo-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.memo-item {
  width: 100%;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid transparent;
  border-left: 3px solid transparent;
  background: transparent;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.memo-item:hover {
  background-color: rgba(183, 28, 28, 0.06);
}

.memo-item.is-active {
  background-color: rgba(183, 28, 28, 0.1);
  border-color: rgba(183, 28, 28, 0.22);
  border-left-color: #b71c1c;
}

.memo-item-icon {
  flex-shrink: 0;
  margin-top: 1px;
}

.memo-item-content {
  min-width: 0;
  flex: 1;
}

.memo-item-title {
  font-size: 11.5px;
  font-weight: 700;
  line-height: 1.35;
  color: rgb(var(--v-theme-on-surface));
  display: -webkit-box;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.memo-item.is-active .memo-item-title {
  color: #b71c1c;
}

.memo-item-meta {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 4px;
  font-size: 10.5px;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

.sidebar-state {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px 12px;
  text-align: center;
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.65);
}

/* Panel Kanan: Viewer PDF */
.memo-viewer {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  background-color: #262626;
}

.viewer-topbar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 12px;
  background-color: rgb(var(--v-theme-surface));
  border-bottom: 1px solid rgba(183, 28, 28, 0.16);
}

.viewer-doc-info {
  min-width: 0;
  flex: 1;
}

.viewer-doc-title {
  font-size: 11.5px;
  font-weight: 700;
  color: rgb(var(--v-theme-on-surface));
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.viewer-doc-date {
  font-size: 10px;
  color: rgba(var(--v-theme-on-surface), 0.62);
}

.viewer-frame-wrap {
  flex: 1 1 0;
  min-height: 0;
  position: relative;
}

.pdf-iframe {
  width: 100%;
  height: 100%;
  border: none;
  display: block;
}

.viewer-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 24px;
  text-align: center;
  background-color: rgba(var(--v-theme-on-surface), 0.02);
}

.viewer-empty-title {
  font-size: 12.5px;
  font-weight: 700;
  color: rgba(var(--v-theme-on-surface), 0.8);
}

.viewer-empty-sub {
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.6);
  margin-top: 2px;
}

/* Tab Upload */
.upload-tab-container {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  overflow-y: auto;
}

.upload-card {
  width: 100%;
  max-width: 520px;
  padding: 20px;
  border-radius: 10px;
  border: 1px solid rgba(183, 28, 28, 0.2);
  background-color: rgba(183, 28, 28, 0.02);
}

.upload-card-head {
  margin-bottom: 16px;
  padding-bottom: 10px;
  border-bottom: 1px solid rgba(183, 28, 28, 0.15);
}

.upload-card-title {
  font-size: 13px;
  font-weight: 700;
  color: #b71c1c;
}

.upload-card-sub {
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.65);
  margin-top: 2px;
}

.selected-file-pill {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: 8px;
  background-color: rgba(183, 28, 28, 0.08);
  color: #b71c1c;
  font-size: 11px;
}

/* Tombol */
.btn-primary-red {
  background: linear-gradient(180deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  font-size: 11px !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  border-radius: 6px !important;
  height: 28px !important;
  padding: 0 12px !important;
}

.btn-header-action {
  background-color: rgba(183, 28, 28, 0.08) !important;
  color: #b71c1c !important;
  border: 1px solid rgba(183, 28, 28, 0.22) !important;
  font-weight: 700 !important;
  font-size: 11px !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  border-radius: 6px !important;
  height: 28px !important;
  padding: 0 10px !important;
}

.btn-header-action:hover {
  background-color: rgba(183, 28, 28, 0.14) !important;
}

.tabular-num {
  font-variant-numeric: tabular-nums;
}

/* Handle Resize */
.resize-handle {
  position: absolute;
  right: 3px;
  bottom: 3px;
  width: 18px;
  height: 18px;
  cursor: nwse-resize;
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  background-color: rgba(var(--v-theme-surface), 0.85);
}

/* Overlay transparan saat drag resize agar mouse tidak tertangkap iframe */
.resizable-card::after {
  content: "";
  display: none;
  position: absolute;
  inset: 0;
  z-index: 90;
  background: transparent;
}

.resizable-card.is-resizing::after {
  display: block;
}
</style>
