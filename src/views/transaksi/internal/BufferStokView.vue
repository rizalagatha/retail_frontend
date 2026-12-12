<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed, watch } from "vue";
import api from "@/services/api";
import PageLayout from "@/components/PageLayout.vue";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import * as XLSX from "xlsx";
import AppDataTable from "@/components/AppDataTable.vue";

interface DataTableHeader {
  title: string;
  key: string;
  width?: number;
  fixed?: boolean;
  align?: "start" | "center" | "end";
  minWidth?: string | number;
  maxWidth?: string | number;
  sortable?: boolean;
}

interface BufferStockItem {
  Status: string;
  KtgProduk: string;
  Kode: string;
  Barcode: string;
  Nama: string;
  Ukuran: string;
  Stok: number;
  MinBuffer: number;
  MaxBuffer: number;
  Harus_Minta: number;
  Sudah_Minta: number;
  OTW_Minta: number;
  OTW_PL: number;
  OTW_SJ: number;
}

interface CabangList {
  kode: string;
  nama: string;
}

type FilterStatusKey = "Semua" | "HARUS_MINTA" | "OTW_KURANG" | "OTW_CUKUP" | "CUKUP";

const toast = useToast();
const authStore = useAuthStore();

// --- State Utama ---
const list = ref<BufferStockItem[]>([]);
const isLoading = ref(true);
const cabangList = ref<CabangList[]>([]);
const selectedCabang = ref(authStore.user?.cabang || "");
const selected = ref<BufferStockItem[]>([]);
const tampilkanBufferNol = ref(false);
const kaosan = ref(true);
const reszo = ref(false);

// --- State Filter Lokal ---
const searchInput = ref("");
const debouncedSearch = ref("");
let searchTimeout: ReturnType<typeof setTimeout>;

watch(searchInput, (val) => {
  clearTimeout(searchTimeout);
  searchTimeout = setTimeout(() => {
    debouncedSearch.value = val;
  }, 250);
});

const filterSize = ref("Semua");
const filterStatus = ref<FilterStatusKey>("Semua");

// Tambahkan di bagian state filter:
const page = ref(1);
const itemsPerPage = ref(50);
const isInitialized = ref(false);

const paginatedList = computed(() => {
  const start = (page.value - 1) * itemsPerPage.value;
  return filteredList.value.slice(start, start + itemsPerPage.value);
});

const totalPages = computed(() =>
  Math.max(1, Math.ceil(filteredList.value.length / itemsPerPage.value))
);

// Reset ke halaman 1 setiap filter berubah
watch([debouncedSearch, filterSize, filterStatus], () => {
  page.value = 1;
});

// --- State Dialog Setting Buffer ---
const isSettingVisible = ref(false);
const isSettingSaving = ref(false);
const itemToSetting = ref<BufferStockItem | null>(null);
const minBuffer = ref(0);
const maxBuffer = ref(0);
const autoDoubleMax = ref(true);

const hasAccess = computed(() => authStore.isAuthenticated);

// --- Header Definisi ---
const headers = ref<DataTableHeader[]>([
  { title: "STATUS", key: "Status", width: 125, align: "center", fixed: true },
  { title: "KATEGORI", key: "KtgProduk", width: 110, align: "center" },
  { title: "KODE", key: "Kode", width: 115 },
  { title: "BARCODE", key: "Barcode", width: 125 },
  { title: "NAMA BARANG", key: "Nama", width: 310 },
  { title: "SIZE", key: "Ukuran", width: 75, align: "center" },
  { title: "STOK", key: "Stok", align: "end", width: 85 },
  { title: "MIN", key: "MinBuffer", align: "end", width: 85 },
  { title: "MAX", key: "MaxBuffer", align: "end", width: 85 },
  { title: "OTW", key: "Sudah_Minta", align: "end", width: 95 },
  { title: "HARUS MINTA", key: "Harus_Minta", align: "end", width: 115 },
]);

// --- Logic Resize Column ---
const resizingColumn = ref<DataTableHeader | null>(null);
const startX = ref(0);
const startWidth = ref(0);

const onResizeStart = (e: MouseEvent, column: DataTableHeader) => {
  e.preventDefault();
  e.stopPropagation();
  resizingColumn.value = column;
  startX.value = e.pageX;
  startWidth.value = typeof column.width === "number" ? column.width : 100;
  document.addEventListener("mousemove", onResizeMove);
  document.addEventListener("mouseup", onResizeEnd);
  document.body.style.cursor = "col-resize";
};

const onResizeMove = (e: MouseEvent) => {
  if (!resizingColumn.value) return;
  const diff = e.pageX - startX.value;
  resizingColumn.value.width = Math.max(50, startWidth.value + diff);
};

const onResizeEnd = () => {
  resizingColumn.value = null;
  document.removeEventListener("mousemove", onResizeMove);
  document.removeEventListener("mouseup", onResizeEnd);
  document.body.style.cursor = "";
};

// --- Logic Row Click & Double Click ---
const handleRowClick = (_event: Event, { item }: { item: BufferStockItem }) => {
  selected.value = [item];
};

const handleRowDblClick = (_event: Event, { item }: { item: BufferStockItem }) => {
  selected.value = [item];
  openSetting(item);
};

// --- Helper Kondisi Item ---
const getItemCondition = (item: BufferStockItem): Exclude<FilterStatusKey, "Semua"> => {
  const stok = Number(item.Stok || 0);
  const otw = Number(item.Sudah_Minta || 0);
  const min = Number(item.MinBuffer || 0);
  const stokEfektif = stok + otw;

  if (stokEfektif < min && min > 0) return "HARUS_MINTA";
  if (otw > 0 && stokEfektif >= min) return "OTW_CUKUP";
  if (otw > 0) return "OTW_KURANG";
  return "CUKUP";
};

// --- Filter & Ringkasan ---
const baseFilteredList = computed(() => {
  const q = debouncedSearch.value.trim().toLowerCase();
  return list.value.filter((item) => {
    if (filterSize.value !== "Semua" && item.Ukuran !== filterSize.value) return false;
    if (!q) return true;
    return (
      String(item.Nama || "")
        .toLowerCase()
        .includes(q) ||
      String(item.Kode || "")
        .toLowerCase()
        .includes(q) ||
      String(item.Barcode || "")
        .toLowerCase()
        .includes(q)
    );
  });
});

const statusSummary = computed(() => {
  const summary = {
    HARUS_MINTA: 0,
    OTW_KURANG: 0,
    OTW_CUKUP: 0,
    CUKUP: 0,
  };
  for (const item of baseFilteredList.value) {
    summary[getItemCondition(item)]++;
  }
  return summary;
});

const filteredList = computed(() => {
  if (filterStatus.value === "Semua") return baseFilteredList.value;
  return baseFilteredList.value.filter((item) => getItemCondition(item) === filterStatus.value);
});

const totals = computed(() => {
  return filteredList.value.reduce(
    (acc, item) => {
      acc.stok += Number(item.Stok || 0);
      acc.min += Number(item.MinBuffer || 0);
      acc.max += Number(item.MaxBuffer || 0);
      acc.otw += Number(item.Sudah_Minta || 0);
      acc.harusMinta += Number(item.Harus_Minta || 0);
      return acc;
    },
    { stok: 0, min: 0, max: 0, otw: 0, harusMinta: 0 }
  );
});

const hasActiveFilter = computed(
  () =>
    debouncedSearch.value !== "" || filterSize.value !== "Semua" || filterStatus.value !== "Semua"
);

const resetFilters = () => {
  clearTimeout(searchTimeout);
  searchInput.value = "";
  debouncedSearch.value = "";
  filterSize.value = "Semua";
  filterStatus.value = "Semua";
};

// --- Methods API ---
const fetchCabangList = async () => {
  try {
    const response = await api.get("/buffer-stock/lookup/cabang");
    cabangList.value = response.data;
    if (authStore.user?.cabang !== "KDC" && cabangList.value.length > 0) {
      selectedCabang.value = authStore.user?.cabang || "";
    } else if (authStore.user?.cabang === "KDC" && cabangList.value.length > 0) {
      selectedCabang.value = "KDC";
    }
  } catch {
    toast.error("Gagal memuat daftar cabang.");
  }
};

const fetchData = async () => {
  isLoading.value = true;
  try {
    const response = await api.get("/buffer-stock", {
      params: {
        cabang: selectedCabang.value,
        tampilkanBufferNol: tampilkanBufferNol.value,
        kaosan: kaosan.value,
        reszo: reszo.value,
      },
    });
    list.value = response.data;
  } catch {
    toast.error("Gagal memuat data buffer stok.");
  } finally {
    isLoading.value = false;
  }
};

// --- Dialog Setting Buffer ---
const openSetting = (item?: BufferStockItem) => {
  if (!item) return;
  itemToSetting.value = item;
  minBuffer.value = Number(item.MinBuffer || 0);
  maxBuffer.value = Number(item.MaxBuffer || 0);
  autoDoubleMax.value = minBuffer.value > 0 && maxBuffer.value === minBuffer.value * 2;
  isSettingVisible.value = true;
};

const onMinBufferInput = (val: string | number) => {
  const num = Math.max(0, Number(val) || 0);
  minBuffer.value = num;
  if (autoDoubleMax.value) {
    maxBuffer.value = num * 2;
  }
};

const adjustMinBuffer = (delta: number) => {
  const next = Math.max(0, (Number(minBuffer.value) || 0) + delta);
  minBuffer.value = next;
  if (autoDoubleMax.value) {
    maxBuffer.value = next * 2;
  }
};

const applyPresetZero = () => {
  minBuffer.value = 0;
  maxBuffer.value = 0;
};

const isBufferRangeInvalid = computed(
  () => Number(minBuffer.value) > Number(maxBuffer.value) && Number(maxBuffer.value) !== 0
);

const simulatedPreview = computed(() => {
  const item = itemToSetting.value;
  if (!item) return { status: "Cukup", harusMinta: 0, stokEfektif: 0 };

  const stok = Number(item.Stok || 0);
  const otw = Number(item.Sudah_Minta || 0);
  const min = Number(minBuffer.value || 0);
  const max = Number(maxBuffer.value || 0);
  const stokEfektif = stok + otw;

  if (min <= 0) {
    return { status: "Non-Buffer", harusMinta: 0, stokEfektif };
  }
  if (stokEfektif < min) {
    const kekurangan = Math.max(0, max - stokEfektif);
    return { status: "Harus Minta", harusMinta: kekurangan, stokEfektif };
  }
  return { status: "Cukup", harusMinta: 0, stokEfektif };
});

const saveSetting = async () => {
  if (!itemToSetting.value) return;
  if (isBufferRangeInvalid.value) {
    toast.error("Minimal Stok tidak boleh lebih besar dari Maximal Stok.");
    return;
  }

  isSettingSaving.value = true;
  try {
    const payload = {
      kode: itemToSetting.value.Kode,
      ukuran: itemToSetting.value.Ukuran,
      min: Number(minBuffer.value || 0),
      max: Number(maxBuffer.value || 0),
    };
    await api.post("/buffer-stock/setting", payload);

    const itemInList = list.value.find(
      (i) => i.Barcode === itemToSetting.value?.Barcode && i.Ukuran === itemToSetting.value?.Ukuran
    );
    if (itemInList) {
      itemInList.MinBuffer = payload.min;
      itemInList.MaxBuffer = payload.max;
      const stokEfektif = Number(itemInList.Stok || 0) + Number(itemInList.Sudah_Minta || 0);
      if (payload.min > 0 && stokEfektif < payload.min) {
        itemInList.Status = "Harus Minta";
        itemInList.Harus_Minta = Math.max(0, payload.max - stokEfektif);
      } else {
        itemInList.Status = "Cukup";
        itemInList.Harus_Minta = 0;
      }
    }

    toast.success("Pengaturan buffer berhasil disimpan.");
    isSettingVisible.value = false;
  } catch (error: unknown) {
    if (error && typeof error === "object" && "response" in error) {
      const err = error as { response?: { data?: { message?: string } } };
      toast.error(err.response?.data?.message || "Gagal menyimpan pengaturan.");
    } else {
      toast.error("Gagal menyimpan pengaturan.");
    }
  } finally {
    isSettingSaving.value = false;
  }
};

// --- Pewarnaan Baris (getRowTextColor) ---
const getRowTextColor = (item: BufferStockItem) => {
  const stokEfektif = (item.Stok || 0) + (item.Sudah_Minta || 0);
  if (stokEfektif < (item.MinBuffer || 0) && (item.MinBuffer || 0) > 0) {
    return "text-red font-weight-bold";
  }
  if ((item.Sudah_Minta || 0) > 0 && stokEfektif >= (item.MinBuffer || 0)) {
    return "text-green font-weight-bold";
  }
  if ((item.Sudah_Minta || 0) > 0) {
    return "text-blue font-weight-bold";
  }
  return "";
};

const exportData = () => {
  if (filteredList.value.length === 0) {
    return toast.warning("Tidak ada data untuk diekspor.");
  }
  try {
    toast.info("Membuat file Excel...");
    const worksheet = XLSX.utils.json_to_sheet(filteredList.value);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Buffer Stok");
    XLSX.writeFile(
      workbook,
      `Buffer_Stok_${selectedCabang.value || "ALL"}_${new Date().toISOString().slice(0, 10)}.xlsx`
    );
    toast.success("File berhasil dibuat.");
  } catch {
    toast.error("Gagal mengekspor data.");
  }
};

// --- Shortcut F1 ---
const handleKeydown = (e: KeyboardEvent) => {
  if (e.key === "F1") {
    e.preventDefault();
    if (selected.value.length === 1 && !isSettingVisible.value) {
      openSetting(selected.value[0]);
    } else if (!isSettingVisible.value) {
      toast.info("Pilih 1 baris barang terlebih dahulu untuk mengatur buffer.");
    }
  }
};

onMounted(async () => {
  window.addEventListener("keydown", handleKeydown);
  if (hasAccess.value) {
    await fetchCabangList();
    await fetchData();
    isInitialized.value = true;
  } else {
    isLoading.value = false;
    toast.error("Anda tidak memiliki akses ke halaman ini.");
  }
});

onUnmounted(() => {
  window.removeEventListener("keydown", handleKeydown);
});

watch([selectedCabang, tampilkanBufferNol, kaosan, reszo], () => {
  if (!isInitialized.value) return;
  selected.value = [];
  page.value = 1;
  fetchData();
});
</script>

<template>
  <PageLayout title="Buffer Stok" desktop-mode icon="mdi-buffer">
    <template #header-actions>
      <v-btn
        size="small"
        color="red-darken-3"
        variant="flat"
        prepend-icon="mdi-tune-variant"
        class="text-none font-weight-bold kaosan-primary-btn"
        :disabled="selected.length !== 1"
        @click="openSetting(selected[0])"
      >
        Setting Buffer (F1)
      </v-btn>
      <v-btn
        size="small"
        color="green-darken-3"
        variant="tonal"
        prepend-icon="mdi-file-excel"
        class="text-none font-weight-bold"
        @click="exportData"
      >
        Export
      </v-btn>
    </template>

    <div v-if="!hasAccess" class="state-container">
      <v-icon size="64" color="red-darken-3" class="mb-4">mdi-lock-outline</v-icon>
      <h3 class="text-h6">Akses Ditolak</h3>
    </div>

    <div v-else class="browse-content kaosan-theme">
      <!-- Bar Filter Utama -->
      <div class="filter-section">
        <div class="d-flex align-center ga-1 flex-shrink-0">
          <v-icon size="15" color="red-darken-3">mdi-store-marker</v-icon>
          <span class="filter-label">Cabang:</span>
          <v-select
            v-model="selectedCabang"
            :items="cabangList"
            item-title="nama"
            item-value="kode"
            density="compact"
            hide-details
            variant="outlined"
            color="red-darken-3"
            style="width: 165px"
          />
        </div>

        <v-text-field
          v-model="searchInput"
          prepend-inner-icon="mdi-magnify"
          placeholder="Cari Kode / Barcode / Nama..."
          density="compact"
          variant="outlined"
          color="red-darken-3"
          hide-details
          clearable
          class="search-field"
          @click:clear="
            () => {
              searchInput = '';
              debouncedSearch = '';
            }
          "
        />

        <span class="filter-label ml-1">Size:</span>
        <v-select
          v-model="filterSize"
          :items="['Semua', 'S', 'M', 'L', 'XL', '2XL', '3XL']"
          density="compact"
          hide-details
          variant="outlined"
          color="red-darken-3"
          class="size-select"
        />

        <div class="d-flex align-center ga-2 flex-shrink-0">
          <v-checkbox
            v-model="tampilkanBufferNol"
            label="Buffer = 0"
            color="red-darken-3"
            density="compact"
            hide-details
          />
          <v-checkbox
            v-model="kaosan"
            label="KAOSAN"
            color="red-darken-3"
            density="compact"
            hide-details
          />
          <v-checkbox
            v-model="reszo"
            label="RESZO"
            color="red-darken-3"
            density="compact"
            hide-details
          />
        </div>

        <v-btn
          v-if="hasActiveFilter"
          size="x-small"
          color="red-darken-3"
          variant="tonal"
          prepend-icon="mdi-filter-off"
          class="text-none font-weight-bold flex-shrink-0"
          style="height: 28px"
          @click="resetFilters"
        >
          Reset
        </v-btn>

        <v-spacer />

        <v-chip
          color="red-darken-3"
          size="small"
          variant="flat"
          class="font-weight-bold flex-shrink-0"
        >
          {{ filteredList.length.toLocaleString("id-ID") }} SKU
        </v-chip>

        <v-btn
          icon="mdi-refresh"
          color="red-darken-3"
          variant="text"
          size="small"
          title="Muat ulang data"
          @click="fetchData"
        />
      </div>

      <!-- Strip Ringkasan Status & Legenda Interaktif -->
      <div class="status-kpi-strip">
        <button
          type="button"
          class="kpi-pill"
          :class="{ active: filterStatus === 'Semua' }"
          @click="filterStatus = 'Semua'"
        >
          <span class="kpi-dot bg-grey-darken-2"></span>
          <span>Semua</span>
          <strong>{{ baseFilteredList.length }}</strong>
        </button>

        <button
          type="button"
          class="kpi-pill"
          :class="{ active: filterStatus === 'HARUS_MINTA' }"
          @click="filterStatus = filterStatus === 'HARUS_MINTA' ? 'Semua' : 'HARUS_MINTA'"
        >
          <span class="kpi-dot bg-red-darken-2"></span>
          <span>Harus Minta</span>
          <strong>{{ statusSummary.HARUS_MINTA }}</strong>
        </button>

        <button
          type="button"
          class="kpi-pill"
          :class="{ active: filterStatus === 'OTW_KURANG' }"
          @click="filterStatus = filterStatus === 'OTW_KURANG' ? 'Semua' : 'OTW_KURANG'"
        >
          <span class="kpi-dot bg-blue-darken-2"></span>
          <span>OTW (Belum Cukup)</span>
          <strong>{{ statusSummary.OTW_KURANG }}</strong>
        </button>

        <button
          type="button"
          class="kpi-pill"
          :class="{ active: filterStatus === 'OTW_CUKUP' }"
          @click="filterStatus = filterStatus === 'OTW_CUKUP' ? 'Semua' : 'OTW_CUKUP'"
        >
          <span class="kpi-dot bg-green-darken-2"></span>
          <span>OTW (Sudah Cukup)</span>
          <strong>{{ statusSummary.OTW_CUKUP }}</strong>
        </button>

        <button
          type="button"
          class="kpi-pill"
          :class="{ active: filterStatus === 'CUKUP' }"
          @click="filterStatus = filterStatus === 'CUKUP' ? 'Semua' : 'CUKUP'"
        >
          <span class="kpi-dot bg-grey"></span>
          <span>Stok Cukup</span>
          <strong>{{ statusSummary.CUKUP }}</strong>
        </button>

        <v-spacer />

        <span class="text-caption text-medium-emphasis d-none d-lg-inline">
          Tip: Klik 2× pada baris atau tekan <strong>F1</strong> untuk atur Min/Max
        </span>
      </div>

      <!-- Tabel Utama -->
      <div class="table-container">
        <!-- Empty State Eksplisit (tidak bergantung pada slot AppDataTable) -->
        <div v-if="!isLoading && filteredList.length === 0" class="empty-state-panel">
          <div class="empty-state-icon">
            <v-icon size="36" color="red-darken-3"> mdi-package-variant-closed-remove </v-icon>
          </div>
          <div class="text-subtitle-2 font-weight-bold text-grey-darken-4 mt-3">
            Tidak ada data buffer stok ditemukan
          </div>
          <div class="text-caption text-medium-emphasis mt-1 mb-4" style="max-width: 360px">
            Belum ada item dengan batas buffer aktif pada cabang
            <strong>{{ selectedCabang }}</strong
            >, atau tidak ada yang cocok dengan filter saat ini.
          </div>
          <div class="d-flex align-center ga-2">
            <v-btn
              v-if="hasActiveFilter"
              size="small"
              color="red-darken-3"
              variant="flat"
              prepend-icon="mdi-filter-off"
              class="text-none font-weight-bold"
              @click="resetFilters"
            >
              Reset Filter
            </v-btn>
            <v-btn
              v-if="!tampilkanBufferNol"
              size="small"
              color="red-darken-3"
              variant="tonal"
              prepend-icon="mdi-eye-outline"
              class="text-none font-weight-bold"
              @click="tampilkanBufferNol = true"
            >
              Tampilkan Buffer = 0
            </v-btn>
          </div>
        </div>

        <AppDataTable
          v-else
          v-model="selected"
          :headers="headers"
          :items="paginatedList"
          :loading="isLoading"
          :items-per-page="Math.max(paginatedList.length, 1)"
          hide-default-footer
          item-value="Barcode"
          density="compact"
          class="desktop-table kaosan-red-table"
          fixed-header
          show-select
          return-object
          @click:row="handleRowClick"
          @dblclick:row="handleRowDblClick"
        >
          <template #headers="{ columns, isSorted, getSortIcon, toggleSort }">
            <tr>
              <template v-for="header in columns" :key="header.key">
                <th
                  :style="{
                    width: header.width + 'px',
                    minWidth: header.width + 'px',
                    maxWidth: header.width + 'px',
                  }"
                  class="resizable-header"
                  :class="{
                    'text-center': header.align === 'center',
                    'text-end': header.align === 'end',
                  }"
                  @click="toggleSort(header)"
                >
                  <div class="header-content">
                    <span>{{ header.title }}</span>
                    <v-icon v-if="isSorted(header)" size="small" class="ms-1">
                      {{ getSortIcon(header) }}
                    </v-icon>
                  </div>
                  <div
                    class="resizer"
                    @mousedown.stop="onResizeStart($event, header)"
                    @click.stop
                  ></div>
                </th>
              </template>
            </tr>
          </template>

          <template #no-data>
            <div class="d-flex flex-column align-center justify-center py-10 text-center">
              <v-icon size="40" color="red-lighten-2" class="mb-2">
                mdi-package-variant-closed-remove
              </v-icon>
              <div class="text-subtitle-2 font-weight-bold text-grey-darken-3">
                Tidak ada data buffer stok ditemukan
              </div>
              <div class="text-caption text-medium-emphasis mb-3">
                Coba ubah filter pencarian atau centang "Buffer = 0".
              </div>
              <v-btn
                v-if="hasActiveFilter"
                size="small"
                color="red-darken-3"
                variant="tonal"
                prepend-icon="mdi-filter-off"
                class="text-none font-weight-bold"
                @click="resetFilters"
              >
                Reset Filter
              </v-btn>
            </div>
          </template>

          <template v-for="header in headers" #[`item.${header.key}`]="{ item }" :key="header.key">
            <td
              :class="[
                getRowTextColor(item),
                header.align === 'end'
                  ? 'text-end'
                  : header.align === 'center'
                  ? 'text-center'
                  : '',
              ]"
            >
              <!-- Kolom Status -->
              <template v-if="header.key === 'Status'">
                <v-chip
                  v-if="item.Status === 'Harus Minta'"
                  size="x-small"
                  color="red-darken-3"
                  variant="flat"
                  class="font-weight-bold"
                  label
                >
                  HARUS MINTA
                </v-chip>
                <v-chip
                  v-else-if="item.Status !== 'Cukup'"
                  size="x-small"
                  color="blue-darken-2"
                  variant="tonal"
                  class="font-weight-bold"
                  label
                >
                  {{ item.Status }}
                </v-chip>
                <span v-else class="text-caption text-green-darken-2 font-weight-medium">
                  Cukup
                </span>
              </template>

              <!-- Kolom Kategori -->
              <template v-else-if="header.key === 'KtgProduk'">
                <v-chip
                  size="x-small"
                  variant="tonal"
                  :color="item.KtgProduk === 'KAOSAN' ? 'red-darken-3' : 'blue-grey-darken-2'"
                  class="font-weight-bold"
                >
                  {{ item.KtgProduk }}
                </v-chip>
              </template>

              <!-- Kolom Kode & Barcode -->
              <template v-else-if="header.key === 'Kode' || header.key === 'Barcode'">
                <span style="font-family: monospace">{{
                  item[header.key as keyof BufferStockItem]
                }}</span>
              </template>

              <!-- Kolom Ukuran -->
              <template v-else-if="header.key === 'Ukuran'">
                <span class="size-badge">{{ item.Ukuran }}</span>
              </template>

              <!-- Kolom OTW (Sudah_Minta) dengan Tooltip Rincian -->
              <template v-else-if="header.key === 'Sudah_Minta'">
                <v-tooltip v-if="item.Sudah_Minta > 0" location="top" max-width="230">
                  <template #activator="{ props }">
                    <span
                      v-bind="props"
                      class="otw-badge"
                      :class="{
                        'otw-cukup': item.Stok + item.Sudah_Minta >= item.MinBuffer,
                        'otw-kurang': item.Stok + item.Sudah_Minta < item.MinBuffer,
                      }"
                    >
                      {{ new Intl.NumberFormat("id-ID").format(item.Sudah_Minta) }}
                      <v-icon size="12" class="ml-1">mdi-truck-delivery-outline</v-icon>
                    </span>
                  </template>
                  <div class="otw-tooltip">
                    <div class="otw-tooltip-title">Rincian Barang OTW</div>
                    <div class="otw-tooltip-row">
                      <span>📋 Minta Barang</span>
                      <span>{{ item.OTW_Minta || 0 }}</span>
                    </div>
                    <div class="otw-tooltip-row">
                      <span>📦 Packing List</span>
                      <span>{{ item.OTW_PL || 0 }}</span>
                    </div>
                    <div class="otw-tooltip-row">
                      <span>🚚 Surat Jalan</span>
                      <span>{{ item.OTW_SJ || 0 }}</span>
                    </div>
                    <div class="otw-tooltip-divider"></div>
                    <div class="otw-tooltip-row otw-tooltip-total">
                      <span>Total OTW</span>
                      <span>{{ item.Sudah_Minta }} pcs</span>
                    </div>
                    <div class="otw-tooltip-row">
                      <span>Stok + OTW</span>
                      <span
                        :class="
                          item.Stok + item.Sudah_Minta >= item.MinBuffer
                            ? 'text-green-lighten-2'
                            : 'text-red-lighten-2'
                        "
                      >
                        {{ item.Stok + item.Sudah_Minta }} / {{ item.MinBuffer }} min
                      </span>
                    </div>
                  </div>
                </v-tooltip>
                <span v-else class="text-medium-emphasis">0</span>
              </template>

              <!-- Kolom Angka -->
              <template
                v-else-if="['Stok', 'MinBuffer', 'MaxBuffer', 'Harus_Minta'].includes(header.key)"
              >
                <span
                  :class="{
                    'harus-minta-pill': header.key === 'Harus_Minta' && item.Harus_Minta > 0,
                  }"
                >
                  {{
                    new Intl.NumberFormat("id-ID").format(
                      (item[header.key as keyof BufferStockItem] as number) || 0
                    )
                  }}
                </span>
              </template>

              <!-- Kolom Default -->
              <template v-else>
                {{ item[header.key as keyof BufferStockItem] }}
              </template>
            </td>
          </template>

          <!-- Sticky Footer Grand Total -->
          <template #[`body.append`]>
            <tr v-if="!isLoading && filteredList.length > 0" class="qty-footer-row">
              <td colspan="7" class="text-end font-weight-bold text-red-darken-4">
                TOTAL ({{ filteredList.length.toLocaleString("id-ID") }} SKU):
              </td>
              <td class="text-end font-weight-black text-grey-darken-4">
                {{ totals.stok.toLocaleString("id-ID") }}
              </td>
              <td class="text-end font-weight-black text-red-darken-3">
                {{ totals.min.toLocaleString("id-ID") }}
              </td>
              <td class="text-end font-weight-black text-green-darken-3">
                {{ totals.max.toLocaleString("id-ID") }}
              </td>
              <td class="text-end font-weight-black text-blue-darken-3">
                {{ totals.otw.toLocaleString("id-ID") }}
              </td>
              <td class="text-end font-weight-black text-red-darken-4">
                {{ totals.harusMinta.toLocaleString("id-ID") }}
              </td>
            </tr>
          </template>
        </AppDataTable>

        <div v-if="!isLoading && filteredList.length > 0" class="table-pagination">
          <span class="pg-info">
            Menampilkan {{ ((page - 1) * itemsPerPage + 1).toLocaleString("id-ID") }}–{{
              Math.min(page * itemsPerPage, filteredList.length).toLocaleString("id-ID")
            }}
            dari <strong>{{ filteredList.length.toLocaleString("id-ID") }}</strong> SKU
          </span>
          <div class="pg-buttons">
            <button class="pg-btn" :disabled="page === 1" @click="page--">
              <v-icon size="14">mdi-chevron-left</v-icon>
            </button>
            <span class="pg-current">Hal. {{ page }} / {{ totalPages }}</span>
            <button class="pg-btn" :disabled="page >= totalPages" @click="page++">
              <v-icon size="14">mdi-chevron-right</v-icon>
            </button>
          </div>
          <select v-model.number="itemsPerPage" class="pg-select" @change="page = 1">
            <option :value="50">50 / hal</option>
            <option :value="100">100 / hal</option>
            <option :value="200">200 / hal</option>
          </select>
        </div>
      </div>
    </div>

    <!-- =========================================================
         DIALOG SETTING BUFFER STOK (ENHANCED KAOSAN UI)
         ========================================================= -->
    <v-dialog v-model="isSettingVisible" max-width="460px" persistent>
      <v-card class="rounded-lg overflow-hidden">
        <!-- Header Merah Kaosan -->
        <div class="kaosan-dialog-header">
          <div class="d-flex align-center ga-2">
            <v-icon size="18" color="white">mdi-tune-variant</v-icon>
            <span class="text-subtitle-2 font-weight-bold">Setting Buffer Stok</span>
          </div>
          <v-btn
            icon="mdi-close"
            variant="text"
            size="small"
            color="white"
            @click="isSettingVisible = false"
          />
        </div>

        <v-card-text class="pa-4" style="font-size: 12px">
          <!-- Kartu Info Produk -->
          <div class="product-summary-card mb-3">
            <div class="d-flex align-center justify-space-between mb-1">
              <span
                class="text-caption font-weight-bold text-red-darken-3"
                style="font-family: monospace"
              >
                {{ itemToSetting?.Kode }} • {{ itemToSetting?.Barcode }}
              </span>
              <v-chip size="x-small" color="red-darken-3" variant="flat" class="font-weight-bold">
                Size {{ itemToSetting?.Ukuran }}
              </v-chip>
            </div>
            <div class="text-body-2 font-weight-bold text-grey-darken-4 mb-2">
              {{ itemToSetting?.Nama }}
            </div>

            <!-- Metrik Stok Saat Ini -->
            <div class="stock-context-grid">
              <div class="stock-metric">
                <span class="metric-label">Stok Aktual</span>
                <span class="metric-value text-grey-darken-4">
                  {{ Number(itemToSetting?.Stok || 0).toLocaleString("id-ID") }}
                </span>
              </div>
              <div class="stock-metric">
                <span class="metric-label">Dalam Perjalanan (OTW)</span>
                <span class="metric-value text-blue-darken-3">
                  +{{ Number(itemToSetting?.Sudah_Minta || 0).toLocaleString("id-ID") }}
                </span>
              </div>
              <div class="stock-metric">
                <span class="metric-label">Stok Efektif</span>
                <span class="metric-value text-red-darken-3">
                  {{ simulatedPreview.stokEfektif.toLocaleString("id-ID") }}
                </span>
              </div>
            </div>
          </div>

          <!-- Input Minimal Stok & Tombol Cepat -->
          <div class="mb-3">
            <div class="d-flex align-center justify-space-between mb-1">
              <span class="text-caption font-weight-bold text-grey-darken-3">
                Minimal Stok (Buffer MIN)
              </span>
              <div class="d-flex align-center ga-1">
                <v-btn
                  size="x-small"
                  variant="tonal"
                  color="grey-darken-2"
                  class="px-2"
                  @click="adjustMinBuffer(-5)"
                >
                  -5
                </v-btn>
                <v-btn
                  size="x-small"
                  variant="tonal"
                  color="red-darken-3"
                  class="px-2"
                  @click="adjustMinBuffer(5)"
                >
                  +5
                </v-btn>
                <v-btn
                  size="x-small"
                  variant="tonal"
                  color="red-darken-3"
                  class="px-2"
                  @click="adjustMinBuffer(10)"
                >
                  +10
                </v-btn>
                <v-btn
                  size="x-small"
                  variant="text"
                  color="grey-darken-1"
                  class="text-none px-1"
                  @click="applyPresetZero"
                >
                  Reset 0
                </v-btn>
              </div>
            </div>

            <v-text-field
              :model-value="minBuffer"
              type="number"
              min="0"
              density="compact"
              variant="outlined"
              color="red-darken-3"
              hide-details
              suffix="pcs"
              autofocus
              @update:model-value="onMinBufferInput"
              @keyup.enter="saveSetting"
            />
          </div>

          <!-- Input Maximal Stok & Auto 2x -->
          <div class="mb-3">
            <div class="d-flex align-center justify-space-between mb-1">
              <span class="text-caption font-weight-bold text-grey-darken-3">
                Maximal Stok (Buffer MAX)
              </span>
              <v-checkbox
                v-model="autoDoubleMax"
                label="Otomatis 2× MIN"
                density="compact"
                color="red-darken-3"
                hide-details
                class="ma-0 pa-0 auto-max-checkbox"
                @update:model-value="
                  (val) => {
                    if (val) maxBuffer = (Number(minBuffer) || 0) * 2;
                  }
                "
              />
            </div>

            <v-text-field
              v-model.number="maxBuffer"
              type="number"
              min="0"
              density="compact"
              variant="outlined"
              color="red-darken-3"
              hide-details
              suffix="pcs"
              :disabled="autoDoubleMax"
              @keyup.enter="saveSetting"
            />
          </div>

          <!-- Peringatan Validasi Inline -->
          <v-alert
            v-if="isBufferRangeInvalid"
            type="error"
            variant="tonal"
            density="compact"
            class="mb-3 text-caption"
          >
            Minimal Stok tidak boleh lebih besar dari Maximal Stok.
          </v-alert>

          <!-- Kotak Simulasi Hasil -->
          <div v-else class="simulation-box">
            <div class="d-flex align-center justify-space-between">
              <span class="text-caption font-weight-bold text-grey-darken-2">
                Simulasi Status Setelah Disimpan:
              </span>
              <v-chip
                size="x-small"
                variant="flat"
                class="font-weight-bold"
                :color="
                  simulatedPreview.status === 'Harus Minta'
                    ? 'red-darken-3'
                    : simulatedPreview.status === 'Non-Buffer'
                    ? 'grey-darken-1'
                    : 'green-darken-3'
                "
              >
                {{ simulatedPreview.status.toUpperCase() }}
              </v-chip>
            </div>
            <div
              v-if="simulatedPreview.status === 'Harus Minta'"
              class="text-caption text-red-darken-3 mt-1"
            >
              Toko akan otomatis disarankan meminta
              <strong>{{ simulatedPreview.harusMinta.toLocaleString("id-ID") }} pcs</strong> ke DC.
            </div>
            <div
              v-else-if="simulatedPreview.status === 'Non-Buffer'"
              class="text-caption text-medium-emphasis mt-1"
            >
              Barang tidak menggunakan batas buffer otomatis (MIN = 0).
            </div>
            <div v-else class="text-caption text-green-darken-3 mt-1">
              Stok efektif ({{ simulatedPreview.stokEfektif }} pcs) sudah memenuhi batas minimal.
            </div>
          </div>
        </v-card-text>

        <v-card-actions class="pa-3 bg-grey-lighten-5 border-t">
          <v-spacer />
          <v-btn
            variant="text"
            class="text-none font-weight-bold"
            @click="isSettingVisible = false"
          >
            Batal
          </v-btn>
          <v-btn
            color="red-darken-3"
            variant="flat"
            prepend-icon="mdi-content-save"
            class="text-none font-weight-bold px-4"
            :loading="isSettingSaving"
            :disabled="isBufferRangeInvalid"
            @click="saveSetting"
          >
            Simpan Buffer
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </PageLayout>
</template>

<style scoped>
/* =========================================================
   KAOSAN RETAIL RED THEME & LAYOUT
   ========================================================= */
.kaosan-theme {
  --kaosan-red: #c62828;
  --kaosan-red-dark: #b71c1c;
  --kaosan-red-soft: #ffebee;
}

.kaosan-primary-btn {
  box-shadow: 0 2px 6px rgba(183, 28, 28, 0.28) !important;
}

.kaosan-dialog-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  background: linear-gradient(90deg, #b71c1c 0%, #c62828 100%);
  color: #ffffff;
}

.browse-content {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 64px - 32px);
  overflow: hidden;
}

.filter-section {
  flex-shrink: 0;
  padding: 6px 12px;
  display: flex;
  align-items: center;
  gap: 10px;
  background-color: rgb(var(--v-theme-surface));
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  overflow-x: auto;
}

.filter-label {
  font-size: 11px;
  font-weight: 700;
  color: rgba(var(--v-theme-on-surface), 0.7);
  white-space: nowrap;
}

/* Status KPI Strip */
.status-kpi-strip {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  background: #fafafa;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  flex-shrink: 0;
  overflow-x: auto;
}

.kpi-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 10px;
  border-radius: 999px;
  border: 1px solid #e0e0e0;
  background: #ffffff;
  font-size: 10.5px;
  color: #424242;
  cursor: pointer;
  transition: all 0.15s ease;
  white-space: nowrap;
}

.kpi-pill:hover {
  border-color: #c62828;
  background: #fff5f5;
}

.kpi-pill.active {
  border-color: #b71c1c;
  background: #ffebee;
  color: #b71c1c;
  font-weight: 700;
}

.kpi-pill strong {
  font-weight: 800;
}

.kpi-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  display: inline-block;
}

.table-container {
  flex-grow: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* --- Tabel Style Kaosan Crimson --- */
.desktop-table {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.desktop-table :deep(.v-table__wrapper) {
  flex-grow: 1;
  height: 100% !important;
  overflow-x: auto !important;
  overflow-y: auto !important;
}

.desktop-table :deep(table) {
  width: max-content;
  min-width: 100%;
}

.desktop-table :deep(td),
.desktop-table :deep(th) {
  font-size: 11px !important;
}

.kaosan-red-table :deep(tbody tr:hover td) {
  background-color: #fff8f8 !important;
}

/* --- Header Resize --- */
.resizable-header {
  position: relative;
  background: linear-gradient(180deg, #c62828 0%, #b71c1c 100%) !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 38px !important;
  border-bottom: 2px solid #8e0000 !important;
  padding: 0 8px !important;
  user-select: none;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.header-content {
  display: flex;
  align-items: center;
  width: 100%;
  height: 100%;
}

.resizable-header.text-center .header-content {
  justify-content: center;
}

.resizable-header.text-end .header-content {
  justify-content: flex-end;
}

.resizer {
  position: absolute;
  right: 0;
  top: 0;
  bottom: 0;
  width: 5px;
  cursor: col-resize;
  z-index: 10;
}

.resizer:hover,
.resizable-header:hover .resizer {
  border-right: 2px solid rgba(255, 255, 255, 0.85);
}

/* Sticky Grand Total Footer */
.qty-footer-row td {
  position: sticky !important;
  bottom: 0 !important;
  z-index: 5;
  background-color: #ffebee !important;
  border-top: 2px solid #b71c1c !important;
  font-size: 11px !important;
  height: 36px !important;
  padding: 0 8px !important;
  white-space: nowrap;
}

/* --- Pewarnaan Baris --- */
:deep(td.text-red) {
  color: #c62828 !important;
}

:deep(td.text-blue) {
  color: #1565c0 !important;
}

:deep(td.text-green) {
  color: #2e7d32 !important;
}

.size-badge {
  display: inline-block;
  min-width: 28px;
  padding: 1px 6px;
  border-radius: 4px;
  background: #f5f5f5;
  border: 1px solid #e0e0e0;
  font-weight: 800;
  font-size: 10px;
  color: #212121;
}

.harus-minta-pill {
  display: inline-block;
  padding: 1px 7px;
  border-radius: 4px;
  background: #ffebee;
  color: #b71c1c;
  font-weight: 800;
}

.state-container {
  height: 100%;
  display: flex;
  justify-content: center;
  align-items: center;
  flex-direction: column;
}

/* OTW Badge & Tooltip */
.otw-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: 10px;
  font-size: 11px;
  font-weight: 700;
  cursor: help;
}
.otw-cukup {
  background: rgba(46, 125, 50, 0.14);
  color: #2e7d32;
}
.otw-kurang {
  background: rgba(21, 101, 192, 0.14);
  color: #1565c0;
}
.otw-tooltip {
  font-size: 11px;
  min-width: 185px;
}
.otw-tooltip-title {
  font-weight: 700;
  font-size: 11.5px;
  margin-bottom: 6px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.25);
  padding-bottom: 4px;
}
.otw-tooltip-row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 2px 0;
}
.otw-tooltip-divider {
  border-top: 1px solid rgba(255, 255, 255, 0.25);
  margin: 4px 0;
}
.otw-tooltip-total {
  font-weight: 700;
}

/* Dialog Setting Buffer Styles */
.product-summary-card {
  background: #fff5f5;
  border: 1px solid #ffcdd2;
  border-radius: 8px;
  padding: 10px 12px;
}

.stock-context-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  padding-top: 8px;
  border-top: 1px dashed #ef9a9a;
}

.stock-metric {
  display: flex;
  flex-direction: column;
  background: #ffffff;
  border: 1px solid #f5f5f5;
  border-radius: 6px;
  padding: 5px 8px;
}

.metric-label {
  font-size: 9.5px;
  color: #757575;
  font-weight: 600;
}

.metric-value {
  font-size: 13px;
  font-weight: 800;
}

.simulation-box {
  background: #fafafa;
  border: 1px solid #e0e0e0;
  border-radius: 8px;
  padding: 10px 12px;
}

.auto-max-checkbox :deep(.v-label) {
  font-size: 11px !important;
  font-weight: 600;
}
.empty-state-panel {
  flex-grow: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 32px 16px;
  background: #ffffff;
}

.empty-state-icon {
  width: 68px;
  height: 68px;
  border-radius: 50%;
  background: #ffebee;
  border: 1px solid #ffcdd2;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* Override CSS Global agar search tidak menyempit & select tetap rapi */
.kaosan-theme .filter-section {
  gap: 8px !important;
  padding: 6px 12px !important;
}

.kaosan-theme .filter-section :deep(.search-field) {
  flex: 0 0 260px !important;
  width: 260px !important;
  min-width: 220px !important;
}

.kaosan-theme .filter-section :deep(.search-field .v-input__control),
.kaosan-theme .filter-section :deep(.search-field .v-field) {
  width: 100% !important;
  min-width: 100% !important;
}

.kaosan-theme .filter-section :deep(.size-select) {
  flex: 0 0 95px !important;
  width: 95px !important;
  min-width: 95px !important;
}

.kaosan-theme .filter-section :deep(.v-field__input) {
  flex-wrap: nowrap !important;
  white-space: nowrap !important;
}

/* Override warna loading bar Vuetify di header tabel agar ikut merah Kaosan */
.kaosan-red-table :deep(.v-data-table-progress .v-progress-linear__determinate),
.kaosan-red-table :deep(.v-data-table-progress .v-progress-linear__indeterminate) {
  background-color: #c62828 !important;
}

/* Pagination Bar */
.table-pagination {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  background: rgb(var(--v-theme-surface));
  font-size: 11px;
}
.pg-info strong,
.pg-current {
  color: #b71c1c;
  font-weight: 700;
}
.pg-buttons {
  display: flex;
  align-items: center;
  gap: 6px;
}
.pg-btn {
  width: 26px;
  height: 26px;
  border-radius: 4px;
  border: 1px solid #e0e0e0;
  background: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.pg-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
.pg-select {
  border: 1px solid #e0e0e0;
  border-radius: 4px;
  padding: 2px 6px;
  font-size: 11px;
}
</style>
