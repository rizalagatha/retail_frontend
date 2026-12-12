<script setup lang="ts">
import { ref, computed, onMounted, watch, reactive } from "vue";
import api from "@/services/api";
import PageLayout from "@/components/PageLayout.vue";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import { format } from "date-fns";
import axios, { type AxiosError } from "axios";

interface DataTableHeader {
  title: string;
  key: string;
  width?: number;
  fixed?: boolean;
  align?: "start" | "center" | "end";
  sortable?: boolean;
}

interface StokBahanItem {
  Kode: string;
  Nama: string;
  Satuan: string;
  Kategori: string;
  Jenis: string;
  Cabang: string;
  KodeCabang?: string;
  TotalMasuk: number;
  TotalKeluar: number;
  stok: number;
  [key: string]: string | number | undefined;
}

interface KartuStokItem {
  Referensi: string;
  Tanggal: string;
  Jenis: string;
  Cabang: string;
  Masuk: number;
  Keluar: number;
  Keterangan: string;
  User: string;
  NamaBarang: string;
  Satuan: string;
}

interface Cabang {
  kode: string;
  nama: string;
}

const toast = useToast();
const authStore = useAuthStore();
const MENU_ID = "513";

// --- State ---
const stokList = ref<StokBahanItem[]>([]);
const isLoading = ref(true);
const isExporting = ref(false);
const cabangList = ref<Cabang[]>([]);
const hasViewPermission = computed(() => authStore.can(MENU_ID, "view"));
const statusFilter = ref<"ALL" | "MINUS" | "ZERO">("ALL");

// State Expandable Details (berbasis key string `${Kode}_${cabKey}`)
const expanded = ref<string[]>([]);
const loadingDetails = ref(new Set<string>());
const details = ref<Record<string, KartuStokItem[]>>({});

const filters = reactive({
  cabang: authStore.user?.cabang === "KDC" ? "ALL" : authStore.user?.cabang || "",
  jenis: "ALL",
  keyword: "",
  tanggal: format(new Date(), "yyyy-MM-dd"),
  tampilkanKosong: false,
});

const columnWidths = reactive<Record<string, number>>({
  "data-table-expand": 42,
  Kode: 135,
  Nama: 310,
  Satuan: 78,
  Kategori: 125,
  Jenis: 115,
  Cabang: 82,
  TotalMasuk: 115,
  TotalKeluar: 115,
  stok: 100,
});

const headers = computed<DataTableHeader[]>(() => [
  { title: "", key: "data-table-expand", width: columnWidths["data-table-expand"], fixed: true },
  { title: "Kode", key: "Kode", width: columnWidths.Kode, fixed: true, align: "center" },
  { title: "Nama Barang", key: "Nama", width: columnWidths.Nama, fixed: true, align: "start" },
  { title: "Satuan", key: "Satuan", width: columnWidths.Satuan, align: "center" },
  { title: "Kategori", key: "Kategori", width: columnWidths.Kategori, align: "start" },
  { title: "Jenis", key: "Jenis", width: columnWidths.Jenis, align: "center" },
  { title: "Cabang", key: "Cabang", width: columnWidths.Cabang, align: "center" },
  { title: "Total Masuk", key: "TotalMasuk", width: columnWidths.TotalMasuk, align: "end" },
  { title: "Total Keluar", key: "TotalKeluar", width: columnWidths.TotalKeluar, align: "end" },
  { title: "Stok Akhir", key: "stok", width: columnWidths.stok, align: "end" },
]);

const detailHeaders = [
  { title: "Tanggal", key: "Tanggal", width: "105px", align: "center" as const },
  { title: "No. Referensi", key: "Referensi", width: "165px", align: "start" as const },
  { title: "Cabang", key: "Cabang", width: "80px", align: "center" as const },
  { title: "Masuk", key: "Masuk", width: "95px", align: "end" as const },
  { title: "Keluar", key: "Keluar", width: "95px", align: "end" as const },
  { title: "Saldo", key: "Saldo", width: "95px", align: "end" as const },
  { title: "Keterangan", key: "Keterangan", width: "280px", align: "start" as const },
  { title: "User", key: "User", width: "105px", align: "start" as const },
];

// Sticky left offsets untuk 3 kolom awal
const stickyLeftOffsets = computed<Record<string, number>>(() => ({
  "data-table-expand": 0,
  Kode: columnWidths["data-table-expand"],
  Nama: columnWidths["data-table-expand"] + columnWidths.Kode,
}));

const stickyIdentityWidth = computed(
  () => columnWidths["data-table-expand"] + columnWidths.Kode + columnWidths.Nama
);

const isStickyCol = (key: string) => key in stickyLeftOffsets.value;

const getRowKey = (item: StokBahanItem) => `${item.Kode}_${item.KodeCabang || item.Cabang || ""}`;

// Pewarnaan teks baris menggunakan getRowTextColor (tanpa getRowClass)
const getRowTextColor = (item: StokBahanItem) => {
  const val = Number(item.stok || 0);
  if (val < 0) return "text-red-darken-3 font-weight-bold";
  if (val === 0) return "text-medium-emphasis";
  return "";
};

// Filter cepat berdasarkan status stok (Semua / Minus / Kosong)
const displayedList = computed(() => {
  if (statusFilter.value === "MINUS") {
    return stokList.value.filter((i) => Number(i.stok || 0) < 0);
  }
  if (statusFilter.value === "ZERO") {
    return stokList.value.filter((i) => Number(i.stok || 0) === 0);
  }
  return stokList.value;
});

// KPI & Grand Total
const summaryStats = computed(() => {
  let totalMasuk = 0;
  let totalKeluar = 0;
  let totalStok = 0;
  let minusCount = 0;
  let zeroCount = 0;

  for (const item of stokList.value) {
    const s = Number(item.stok || 0);
    totalMasuk += Number(item.TotalMasuk || 0);
    totalKeluar += Number(item.TotalKeluar || 0);
    totalStok += s;
    if (s < 0) minusCount++;
    else if (s === 0) zeroCount++;
  }

  return {
    totalItems: stokList.value.length,
    totalMasuk,
    totalKeluar,
    totalStok,
    minusCount,
    zeroCount,
  };
});

const displayedTotals = computed(() => {
  return displayedList.value.reduce(
    (acc, item) => {
      acc.TotalMasuk += Number(item.TotalMasuk || 0);
      acc.TotalKeluar += Number(item.TotalKeluar || 0);
      acc.stok += Number(item.stok || 0);
      return acc;
    },
    { TotalMasuk: 0, TotalKeluar: 0, stok: 0 }
  );
});

const formatQty = (val: unknown) => Number(val || 0).toLocaleString("id-ID");

// --- Resize ---
const resizingColumnKey = ref<string | null>(null);
const startX = ref(0);
const startWidth = ref(0);

const onResizeStart = (e: MouseEvent, column: DataTableHeader) => {
  e.preventDefault();
  e.stopPropagation();
  resizingColumnKey.value = column.key;
  startX.value = e.pageX;
  startWidth.value =
    columnWidths[column.key] || (typeof column.width === "number" ? column.width : 100);
  document.addEventListener("mousemove", onResizeMove);
  document.addEventListener("mouseup", onResizeEnd);
  document.body.style.cursor = "col-resize";
};

const onResizeMove = (e: MouseEvent) => {
  if (!resizingColumnKey.value) return;
  columnWidths[resizingColumnKey.value] = Math.max(42, startWidth.value + (e.pageX - startX.value));
};

const onResizeEnd = () => {
  resizingColumnKey.value = null;
  document.removeEventListener("mousemove", onResizeMove);
  document.removeEventListener("mouseup", onResizeEnd);
  document.body.style.cursor = "";
};

// --- Debounce search ---
let searchTimeout: ReturnType<typeof setTimeout>;
const onSearchInput = () => {
  clearTimeout(searchTimeout);
  searchTimeout = setTimeout(fetchData, 450);
};

// --- Fetch ---
const fetchCabangOptions = async () => {
  try {
    const res = await api.get("/laporan-stok-bahan/cabang-options");
    const allCabang = res.data;
    const userCabang = authStore.user?.cabang || "";
    const isStore = /^K\d+/.test(userCabang);

    if (isStore) {
      cabangList.value = allCabang.filter(
        (c: { kode: string }) => c.kode === "KDC" || c.kode === userCabang
      );
    } else {
      cabangList.value = allCabang;
    }

    cabangList.value.unshift({ kode: "ALL", nama: "Semua Cabang" });
  } catch (e) {
    toast.error(axios.isAxiosError(e) ? e.response?.data?.message : "Gagal memuat opsi cabang.");
  }
};

let fetchSeq = 0;
const fetchData = async () => {
  const seq = ++fetchSeq;
  isLoading.value = true;
  expanded.value = [];
  details.value = {};
  try {
    const res = await api.get("/laporan-stok-bahan", { params: filters });
    if (seq !== fetchSeq) return;
    stokList.value = res.data;
  } catch (e) {
    if (seq !== fetchSeq) return;
    toast.error(axios.isAxiosError(e) ? e.response?.data?.message : "Gagal memuat data stok.");
  } finally {
    if (seq === fetchSeq) isLoading.value = false;
  }
};

// --- Fetch Details (Kartu Stok) ---
const handleExpandedChange = async (expandedKeys: string[]) => {
  const keyToLoad = expandedKeys.find((k) => !details.value[k] && !loadingDetails.value.has(k));
  if (!keyToLoad) return;

  const targetItem = stokList.value.find((item) => getRowKey(item) === keyToLoad);
  if (!targetItem) return;

  const cabParam = targetItem.KodeCabang || targetItem.Cabang;
  loadingDetails.value.add(keyToLoad);

  try {
    const response = await api.get<KartuStokItem[]>(`/laporan-stok-bahan/kartu-stok`, {
      params: {
        kodeBarang: targetItem.Kode,
        cabang: cabParam,
        tanggalAkhir: filters.tanggal,
      },
    });
    details.value = { ...details.value, [keyToLoad]: response.data };
  } catch (err) {
    const error = err as AxiosError<{ message?: string }>;
    toast.error(error.response?.data?.message || "Gagal memuat kartu stok.");
    expanded.value = expanded.value.filter((k) => k !== keyToLoad);
  } finally {
    loadingDetails.value.delete(keyToLoad);
  }
};

// Kartu stok dengan saldo berjalan & subtotal
const getKartuStokWithBalance = (key: string) => {
  const list = details.value[key] || [];
  let running = 0;
  return list.map((row) => {
    running += Number(row.Masuk || 0) - Number(row.Keluar || 0);
    return { ...row, Saldo: running };
  });
};

const getKartuStokTotals = (key: string) => {
  const list = details.value[key] || [];
  return list.reduce(
    (acc, r) => {
      acc.Masuk += Number(r.Masuk || 0);
      acc.Keluar += Number(r.Keluar || 0);
      acc.Saldo += Number(r.Masuk || 0) - Number(r.Keluar || 0);
      return acc;
    },
    { Masuk: 0, Keluar: 0, Saldo: 0 }
  );
};

// --- Jenis Badge ---
const getJenisBadge = (jenis: string) => {
  if (jenis === "OBAT") return { cls: "badge-obat", icon: "mdi-pill" };
  if (jenis === "ACCESORIES") return { cls: "badge-acc", icon: "mdi-package-variant" };
  return { cls: "badge-default", icon: "mdi-tag-outline" };
};

const toggleStatusFilter = (target: "MINUS" | "ZERO") => {
  if (target === "ZERO" && !filters.tampilkanKosong && statusFilter.value !== "ZERO") {
    filters.tampilkanKosong = true;
  }
  statusFilter.value = statusFilter.value === target ? "ALL" : target;
};

// --- Export ---
const exportToExcel = async () => {
  const rowsToExport = displayedList.value;
  if (!rowsToExport.length) return toast.warning("Tidak ada data untuk diekspor.");

  isExporting.value = true;
  toast.info("Menyiapkan file Excel...");

  try {
    const ExcelJS = (await import("exceljs")).default;
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Stok Bahan");

    const colHeaders = [
      "Kode",
      "Nama Barang",
      "Satuan",
      "Kategori",
      "Jenis",
      "Cabang",
      "Total Masuk",
      "Total Keluar",
      "Stok Akhir",
    ];

    sheet.columns = [
      { width: 16 },
      { width: 42 },
      { width: 10 },
      { width: 18 },
      { width: 15 },
      { width: 12 },
      { width: 15 },
      { width: 15 },
      { width: 15 },
    ];

    const headerRow = sheet.addRow(colHeaders);
    headerRow.height = 22;
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFB71C1C" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFEBEE" } };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.border = {
        top: { style: "thin" },
        left: { style: "thin" },
        bottom: { style: "thin" },
        right: { style: "thin" },
      };
    });

    rowsToExport.forEach((item) => {
      const row = sheet.addRow([
        item.Kode,
        item.Nama,
        item.Satuan,
        item.Kategori,
        item.Jenis,
        item.Cabang,
        Number(item.TotalMasuk || 0),
        Number(item.TotalKeluar || 0),
        Number(item.stok || 0),
      ]);
      const isAlert = Number(item.stok || 0) <= 0;
      row.eachCell((cell, colNumber) => {
        cell.border = {
          top: { style: "thin" },
          left: { style: "thin" },
          bottom: { style: "thin" },
          right: { style: "thin" },
        };
        if (colNumber >= 7) {
          cell.alignment = { horizontal: "right", vertical: "middle" };
          cell.numFmt = "#,##0";
        } else if (colNumber === 1 || colNumber === 3 || colNumber === 6) {
          cell.alignment = { horizontal: "center", vertical: "middle" };
        }
        if (isAlert) {
          cell.font = {
            bold: Number(item.stok || 0) < 0,
            color: { argb: Number(item.stok || 0) < 0 ? "FFC62828" : "FF616161" },
          };
        }
      });
    });

    const totalRow = sheet.addRow([
      "",
      "",
      "",
      "",
      "",
      "TOTAL :",
      displayedTotals.value.TotalMasuk,
      displayedTotals.value.TotalKeluar,
      displayedTotals.value.stok,
    ]);
    totalRow.height = 22;
    totalRow.eachCell((cell, colNumber) => {
      cell.font = { bold: true };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF5F5F5" } };
      cell.border = {
        top: { style: "medium" },
        left: { style: "thin" },
        bottom: { style: "medium" },
        right: { style: "thin" },
      };
      if (colNumber >= 6) {
        cell.alignment = { horizontal: "right", vertical: "middle" };
      }
      if (colNumber >= 7) {
        cell.numFmt = "#,##0";
      }
    });

    sheet.views = [{ state: "frozen", xSplit: 0, ySplit: 1 }];

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `StokBahan_${filters.cabang}_${filters.tanggal}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Export berhasil.");
  } catch {
    toast.error("Gagal mengekspor data.");
  } finally {
    isExporting.value = false;
  }
};

// --- Watchers ---
watch(
  () => [filters.cabang, filters.jenis, filters.tampilkanKosong, filters.tanggal],
  () => {
    if (!filters.tampilkanKosong && statusFilter.value === "ZERO") {
      statusFilter.value = "ALL";
    }
    fetchData();
  }
);

onMounted(() => {
  if (hasViewPermission.value) {
    fetchCabangOptions();
    fetchData();
  }
});
</script>

<template>
  <PageLayout
    title="Laporan Stok Bahan"
    icon="mdi-package-variant-closed"
    :menu-id="MENU_ID"
    :loading="isLoading"
    desktop-mode
  >
    <template #header-actions>
      <v-btn
        size="small"
        prepend-icon="mdi-file-excel"
        class="btn-primary-red"
        :loading="isExporting"
        :disabled="isLoading || !hasViewPermission"
        @click="exportToExcel"
      >
        Export Excel
      </v-btn>
    </template>

    <div v-if="!hasViewPermission" class="state-container">
      <v-icon size="56" color="red-darken-3" class="mb-3">mdi-lock-outline</v-icon>
      <h3 class="text-subtitle-1 font-weight-bold">Akses Ditolak</h3>
      <p class="text-caption text-medium-emphasis">
        Anda tidak memiliki izin untuk mengakses Laporan Stok Bahan.
      </p>
    </div>

    <div v-else class="browse-content">
      <!-- Filter Bar Rapat -->
      <div class="filter-section">
        <v-select
          v-model="filters.cabang"
          :items="cabangList"
          item-title="nama"
          item-value="kode"
          label="Cabang"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field field-cabang"
        />

        <span class="filter-label">Cut-off:</span>
        <v-text-field
          v-model="filters.tanggal"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field field-date"
        />

        <v-btn-toggle
          v-model="filters.jenis"
          density="compact"
          variant="outlined"
          mandatory
          class="mode-toggle"
        >
          <v-btn value="ALL" size="small">Semua</v-btn>
          <v-btn value="ACCESORIES" size="small">Acc</v-btn>
          <v-btn value="OBAT" size="small">Obat</v-btn>
        </v-btn-toggle>

        <v-checkbox
          v-model="filters.tampilkanKosong"
          label="Stok 0"
          density="compact"
          hide-details
          color="red-darken-4"
          class="compact-checkbox"
        />

        <v-text-field
          v-model="filters.keyword"
          placeholder="Cari kode / nama bahan..."
          density="compact"
          hide-details
          variant="outlined"
          clearable
          prepend-inner-icon="mdi-magnify"
          class="filter-field field-search"
          @input="onSearchInput"
          @click:clear="
            () => {
              filters.keyword = '';
              fetchData();
            }
          "
        />

        <v-btn
          icon="mdi-refresh"
          variant="text"
          size="small"
          color="red-darken-4"
          title="Muat ulang data"
          :loading="isLoading"
          @click="fetchData"
        />
      </div>

      <!-- KPI Summary Strip + Quick Status Filter -->
      <div class="kpi-strip">
        <div
          class="kpi-card kpi-clickable"
          :class="{ 'kpi-active': statusFilter === 'ALL' }"
          @click="statusFilter = 'ALL'"
        >
          <div class="kpi-label">Total Item Bahan</div>
          <div class="kpi-value tabular-num">{{ formatQty(summaryStats.totalItems) }} SKU</div>
          <div class="kpi-sub">Klik kartu di kanan untuk filter stok minus/kosong</div>
        </div>

        <div class="kpi-card">
          <div class="kpi-label">Akumulasi Masuk & Keluar</div>
          <div class="kpi-value tabular-num">
            <span class="text-green-darken-3">+{{ formatQty(summaryStats.totalMasuk) }}</span>
            <span class="mx-1 text-medium-emphasis">/</span>
            <span class="text-red-darken-4">-{{ formatQty(summaryStats.totalKeluar) }}</span>
          </div>
          <div class="kpi-sub tabular-num">
            Selisih mutasi:
            <strong>{{ formatQty(summaryStats.totalMasuk - summaryStats.totalKeluar) }}</strong>
          </div>
        </div>

        <div class="kpi-card">
          <div class="kpi-label">Total Saldo Stok Akhir</div>
          <div
            class="kpi-value tabular-num"
            :class="summaryStats.totalStok < 0 ? 'text-red-darken-4' : ''"
          >
            {{ formatQty(summaryStats.totalStok) }}
          </div>
          <div class="kpi-sub tabular-num">
            Per tanggal <strong>{{ format(new Date(filters.tanggal), "dd/MM/yyyy") }}</strong>
          </div>
        </div>

        <div
          class="kpi-card kpi-clickable"
          :class="{ 'kpi-active-alert': statusFilter === 'MINUS' }"
          @click="toggleStatusFilter('MINUS')"
        >
          <div class="kpi-label d-flex align-center justify-space-between">
            <span>Perlu Perhatian (Stok ≤ 0)</span>
            <span v-if="statusFilter !== 'ALL'" class="filter-pill">Filter Aktif</span>
          </div>
          <div class="kpi-value tabular-num">
            <span class="text-red-darken-3">{{ summaryStats.minusCount }} Minus</span>
            <span class="mx-1 text-medium-emphasis">·</span>
            <span
              class="text-grey-darken-2 cursor-pointer"
              @click.stop="toggleStatusFilter('ZERO')"
            >
              {{ summaryStats.zeroCount }} Kosong
            </span>
          </div>
          <div class="kpi-sub">Klik untuk menyaring item stok minus</div>
        </div>
      </div>

      <!-- Tabel Utama -->
      <div class="table-container">
        <v-data-table
          v-model:expanded="expanded"
          :headers="headers"
          :items="displayedList"
          :loading="isLoading"
          :item-value="getRowKey"
          density="compact"
          class="desktop-table kaosan-table stok-bahan-table"
          fixed-header
          :items-per-page="-1"
          show-expand
          @update:expanded="handleExpandedChange"
        >
          <!-- Custom Header -->
          <template #headers="{ columns, isSorted, getSortIcon, toggleSort }">
            <tr>
              <th
                v-for="header in columns"
                :key="String(header.key)"
                :style="{
                  width: (columnWidths[String(header.key)] || header.width || 100) + 'px',
                  minWidth: (columnWidths[String(header.key)] || header.width || 100) + 'px',
                  maxWidth: (columnWidths[String(header.key)] || header.width || 100) + 'px',
                  left: isStickyCol(String(header.key))
                    ? stickyLeftOffsets[String(header.key)] + 'px'
                    : undefined,
                }"
                class="resizable-header"
                :class="{
                  'text-center': header.align === 'center',
                  'text-end': header.align === 'end',
                  'sticky-head-col': isStickyCol(String(header.key)),
                  'sticky-boundary': String(header.key) === 'Nama',
                }"
                @click="header.key !== 'data-table-expand' ? toggleSort(header) : null"
              >
                <template v-if="header.key !== 'data-table-expand'">
                  <div class="header-content">
                    <span class="header-title-text">{{ header.title }}</span>
                    <v-icon v-if="isSorted(header)" size="12" color="white" class="ms-1">
                      {{ getSortIcon(header) }}
                    </v-icon>
                  </div>
                  <div
                    class="resizer"
                    @mousedown.stop="
                      onResizeStart($event, {
                        key: String(header.key),
                        title: String(header.title),
                        width: columnWidths[String(header.key)] || Number(header.width) || 100,
                      })
                    "
                    @click.stop
                  />
                </template>
              </th>
            </tr>
          </template>

          <!-- Expand Button -->
          <template #[`item.data-table-expand`]="{ internalItem, toggleExpand, isExpanded }">
            <div class="d-flex justify-center">
              <v-btn
                icon="mdi-chevron-down"
                :class="{ 'rotate-180': isExpanded(internalItem) }"
                size="x-small"
                variant="text"
                color="red-darken-4"
                title="Lihat Kartu Stok"
                @click.stop="toggleExpand(internalItem)"
              />
            </div>
          </template>

          <!-- Kode -->
          <template #[`item.Kode`]="{ item }">
            <div
              class="text-center font-mono font-weight-bold"
              :class="getRowTextColor(item) || 'text-red-darken-4'"
            >
              {{ item.Kode }}
            </div>
          </template>

          <!-- Nama Barang -->
          <template #[`item.Nama`]="{ item }">
            <div class="text-truncate" :class="getRowTextColor(item)" :title="item.Nama">
              {{ item.Nama }}
            </div>
          </template>

          <!-- Satuan -->
          <template #[`item.Satuan`]="{ item }">
            <div class="text-center" :class="getRowTextColor(item)">
              {{ item.Satuan }}
            </div>
          </template>

          <!-- Kategori -->
          <template #[`item.Kategori`]="{ item }">
            <div class="text-truncate" :class="getRowTextColor(item)">
              {{ item.Kategori }}
            </div>
          </template>

          <!-- Jenis -->
          <template #[`item.Jenis`]="{ item }">
            <div class="d-flex justify-center">
              <span class="jenis-pill" :class="getJenisBadge(item.Jenis).cls">
                <v-icon size="11" class="me-1">{{ getJenisBadge(item.Jenis).icon }}</v-icon>
                {{ item.Jenis }}
              </span>
            </div>
          </template>

          <!-- Cabang -->
          <template #[`item.Cabang`]="{ item }">
            <div class="text-center font-mono" :class="getRowTextColor(item)">
              {{ item.Cabang }}
            </div>
          </template>

          <!-- Total Masuk -->
          <template #[`item.TotalMasuk`]="{ item }">
            <div class="text-end tabular-num" :class="getRowTextColor(item)">
              {{ formatQty(item.TotalMasuk) }}
            </div>
          </template>

          <!-- Total Keluar -->
          <template #[`item.TotalKeluar`]="{ item }">
            <div class="text-end tabular-num" :class="getRowTextColor(item)">
              {{ formatQty(item.TotalKeluar) }}
            </div>
          </template>

          <!-- Stok Akhir -->
          <template #[`item.stok`]="{ item }">
            <div class="text-end tabular-num font-weight-bold" :class="getRowTextColor(item)">
              {{ formatQty(item.stok) }}
            </div>
          </template>

          <!-- Expanded Row: Kartu Stok -->
          <template #expanded-row="{ columns, item }">
            <tr>
              <td :colspan="columns.length" class="pa-0">
                <div class="detail-container">
                  <div class="detail-table-wrapper">
                    <div class="detail-header-bar">
                      <div class="d-flex align-center ga-2">
                        <v-icon size="14" color="red-darken-4">mdi-history</v-icon>
                        <span>
                          Kartu Stok: <strong class="font-mono">{{ item.Kode }}</strong> —
                          <strong>{{ item.Nama }}</strong> (Cabang:
                          <strong class="font-mono">{{ item.Cabang }}</strong
                          >)
                        </span>
                      </div>
                      <span class="text-caption text-medium-emphasis">
                        Cut-off s/d {{ format(new Date(filters.tanggal), "dd/MM/yyyy") }}
                      </span>
                    </div>

                    <div
                      v-if="loadingDetails.has(getRowKey(item))"
                      class="d-flex align-center justify-center pa-4 ga-2 text-caption"
                    >
                      <v-progress-circular indeterminate size="16" width="2" color="red-darken-4" />
                      <span>Memuat mutasi kartu stok...</span>
                    </div>

                    <v-data-table
                      v-else-if="(details[getRowKey(item)] || []).length > 0"
                      :headers="detailHeaders"
                      :items="getKartuStokWithBalance(getRowKey(item))"
                      density="compact"
                      class="detail-table"
                      :items-per-page="-1"
                      hide-default-footer
                    >
                      <template #[`item.Tanggal`]="{ item: dItem }">
                        <div class="text-center tabular-num">
                          {{ dItem.Tanggal ? format(new Date(dItem.Tanggal), "dd/MM/yyyy") : "" }}
                        </div>
                      </template>

                      <template #[`item.Referensi`]="{ item: dItem }">
                        <div class="font-mono font-weight-semibold text-red-darken-4">
                          {{ dItem.Referensi }}
                        </div>
                      </template>

                      <template #[`item.Cabang`]="{ item: dItem }">
                        <div class="text-center font-mono">{{ dItem.Cabang }}</div>
                      </template>

                      <template #[`item.Masuk`]="{ item: dItem }">
                        <div
                          class="text-end tabular-num"
                          :class="
                            Number(dItem.Masuk) > 0
                              ? 'text-green-darken-3 font-weight-bold'
                              : 'text-grey-lighten-1'
                          "
                        >
                          {{ formatQty(dItem.Masuk) }}
                        </div>
                      </template>

                      <template #[`item.Keluar`]="{ item: dItem }">
                        <div
                          class="text-end tabular-num"
                          :class="
                            Number(dItem.Keluar) > 0
                              ? 'text-red-darken-3 font-weight-bold'
                              : 'text-grey-lighten-1'
                          "
                        >
                          {{ formatQty(dItem.Keluar) }}
                        </div>
                      </template>

                      <template #[`item.Saldo`]="{ item: dItem }">
                        <div
                          class="text-end tabular-num font-weight-bold"
                          :class="Number(dItem.Saldo) < 0 ? 'text-red-darken-3' : ''"
                        >
                          {{ formatQty(dItem.Saldo) }}
                        </div>
                      </template>

                      <template #[`body.append`]>
                        <tr class="detail-subtotal-row font-weight-bold">
                          <td colspan="3" class="text-end">
                            Total Mutasi ({{ (details[getRowKey(item)] || []).length }} Transaksi) :
                          </td>
                          <td class="text-end tabular-num text-green-darken-3">
                            {{ formatQty(getKartuStokTotals(getRowKey(item)).Masuk) }}
                          </td>
                          <td class="text-end tabular-num text-red-darken-3">
                            {{ formatQty(getKartuStokTotals(getRowKey(item)).Keluar) }}
                          </td>
                          <td class="text-end tabular-num">
                            {{ formatQty(getKartuStokTotals(getRowKey(item)).Saldo) }}
                          </td>
                          <td colspan="2">&nbsp;</td>
                        </tr>
                      </template>

                      <template #bottom></template>
                    </v-data-table>

                    <div v-else class="text-center pa-4 text-caption text-medium-emphasis">
                      Belum ada riwayat mutasi kartu stok untuk item ini.
                    </div>
                  </div>
                </div>
              </td>
            </tr>
          </template>

          <!-- Sticky Grand Total Footer -->
          <template v-if="displayedList.length > 0" #[`body.append`]>
            <tr class="subtotal-row font-weight-bold">
              <td
                colspan="3"
                class="text-end sticky-total-left"
                :style="{
                  width: stickyIdentityWidth + 'px',
                  minWidth: stickyIdentityWidth + 'px',
                }"
              >
                GRAND TOTAL ({{ displayedList.length }} Item) :
              </td>
              <td colspan="4">&nbsp;</td>
              <td class="text-end tabular-num text-green-darken-3">
                {{ formatQty(displayedTotals.TotalMasuk) }}
              </td>
              <td class="text-end tabular-num text-red-darken-3">
                {{ formatQty(displayedTotals.TotalKeluar) }}
              </td>
              <td
                class="text-end tabular-num"
                :class="displayedTotals.stok < 0 ? 'text-red-darken-4' : ''"
              >
                {{ formatQty(displayedTotals.stok) }}
              </td>
            </tr>
          </template>

          <template #bottom></template>
        </v-data-table>
      </div>
    </div>
  </PageLayout>
</template>

<style scoped>
.browse-content {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;

  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  padding: 0;
  gap: 0;
}

/* Tombol Header */
.btn-primary-red {
  background: linear-gradient(180deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  font-size: 11px !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  border-radius: 6px !important;
  height: 26px !important;
  padding: 0 10px !important;
}

/* Filter Bar Rapat */
.filter-section {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 8px !important;
  padding: 6px 12px !important;
  min-height: 40px !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
  border-bottom: 1px solid rgba(183, 28, 28, 0.15) !important;
  overflow-x: auto;
}

.filter-label {
  font-size: 11px;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), 0.72);
  white-space: nowrap;
}

.filter-section :deep(.field-cabang) {
  width: 175px !important;
  min-width: 175px !important;
  flex: 0 0 175px !important;
}

.filter-section :deep(.field-date) {
  width: 132px !important;
  min-width: 132px !important;
  flex: 0 0 132px !important;
}

.filter-section :deep(.field-search) {
  flex: 1 1 200px !important;
  min-width: 180px !important;
}

.filter-section :deep(.filter-field .v-input__control),
.filter-section :deep(.filter-field .v-field) {
  width: 100% !important;
  min-width: 100% !important;
}

.filter-field :deep(.v-field) {
  --v-field-border-radius: 8px;
  font-size: 11px !important;
  border-radius: 8px !important;
  background-color: rgb(var(--v-theme-surface)) !important;
  box-shadow: none !important;
}

.filter-field :deep(.v-field__outline) {
  color: #b71c1c;
  --v-field-border-opacity: 0.28;
}

.filter-field :deep(.v-field--focused .v-field__outline) {
  --v-field-border-opacity: 1;
}

.filter-field :deep(input),
.filter-field :deep(.v-label) {
  font-size: 11px !important;
}

.mode-toggle {
  height: 28px !important;
  border-radius: 8px !important;
  border-color: rgba(183, 28, 28, 0.3) !important;
  flex: 0 0 auto !important;
}

.mode-toggle :deep(.v-btn) {
  height: 28px !important;
  width: auto !important;
  min-width: 56px !important;
  padding: 0 10px !important;
  font-size: 11px !important;
  font-weight: 700 !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  color: #b71c1c !important;
  box-shadow: none !important;
  transform: none !important;
}

.mode-toggle :deep(.v-btn--active) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
}

.compact-checkbox {
  flex: 0 0 auto !important;
}

.compact-checkbox :deep(.v-label) {
  font-size: 11px !important;
  font-weight: 600;
  white-space: nowrap;
}

.compact-checkbox :deep(.v-btn) {
  width: auto !important;
  height: auto !important;
  box-shadow: none !important;
}

/* KPI Summary Strip */
.kpi-strip {
  flex-shrink: 0;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  padding: 10px 12px 0;
}

.kpi-card {
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid rgba(183, 28, 28, 0.16);
  background-color: rgba(183, 28, 28, 0.02);
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.kpi-clickable {
  cursor: pointer;
}

.kpi-clickable:hover {
  border-color: rgba(183, 28, 28, 0.42);
  background-color: rgba(183, 28, 28, 0.045);
}

.kpi-active {
  border-color: #b71c1c;
  background-color: rgba(183, 28, 28, 0.06);
}

.kpi-active-alert {
  border-color: #c62828;
  background-color: #ffebee;
}

.kpi-label {
  font-size: 10.5px;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), 0.65);
}

.kpi-value {
  font-size: 14px;
  font-weight: 700;
  color: rgb(var(--v-theme-on-surface));
  margin: 2px 0;
}

.kpi-sub {
  font-size: 10.5px;
  color: rgba(var(--v-theme-on-surface), 0.7);
}

.filter-pill {
  font-size: 9.5px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 4px;
  background-color: #b71c1c;
  color: #ffffff;
}

/* Container Tabel */
.table-container {
  flex: 1 1 0;
  min-height: 0;
  padding: 10px 12px 12px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.kaosan-table {
  height: 100%;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid rgba(183, 28, 28, 0.22) !important;
  display: flex;
  flex-direction: column;
}

.kaosan-table > :deep(.v-table__wrapper) {
  flex-grow: 1;
  height: 100% !important;
  overflow: auto !important;
}

.kaosan-table :deep(table) {
  border-collapse: separate !important;
  border-spacing: 0 !important;
  width: max-content;
  min-width: 100%;
}

.kaosan-table :deep(thead) {
  position: sticky;
  top: 0;
  z-index: 10 !important;
}

/* Header Merah Kaosan */
.resizable-header {
  position: relative;
  background-color: #b71c1c !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 34px !important;
  padding: 0 8px !important;
  border-bottom: 2px solid #8e0000 !important;
  border-right: 1px solid rgba(255, 255, 255, 0.18) !important;
  white-space: nowrap;
  user-select: none;
  cursor: pointer;
}

.resizable-header.sticky-head-col {
  position: sticky !important;
  z-index: 12 !important;
}

.resizable-header.sticky-boundary {
  border-right: 2px solid rgba(255, 255, 255, 0.45) !important;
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
  background-color: rgba(255, 255, 255, 0.35);
}

/* Body Cells */
.kaosan-table :deep(tbody tr:not(.v-data-table__expanded__content) td) {
  font-size: 11px !important;
  height: 29px !important;
  padding: 0 8px !important;
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.08) !important;
  border-right: 1px solid rgba(var(--v-theme-on-surface), 0.08) !important;
  white-space: nowrap;
}

.kaosan-table :deep(tbody tr:nth-child(even):not(.v-data-table__expanded__content) td) {
  background-color: #fafafa;
}

.kaosan-table :deep(tbody tr:hover:not(.v-data-table__expanded__content) td) {
  background-color: #ffebee !important;
}

/* Sticky Left 3 Kolom Identitas */
.stok-bahan-table :deep(tbody tr:not(.v-data-table__expanded__content) td:nth-child(1)) {
  position: sticky !important;
  left: 0;
  z-index: 2;
  background-color: rgb(var(--v-theme-surface));
}

.stok-bahan-table :deep(tbody tr:not(.v-data-table__expanded__content) td:nth-child(2)) {
  position: sticky !important;
  left: v-bind('stickyLeftOffsets.Kode + "px"');
  z-index: 2;
  background-color: rgb(var(--v-theme-surface));
}

.stok-bahan-table :deep(tbody tr:not(.v-data-table__expanded__content) td:nth-child(3)) {
  position: sticky !important;
  left: v-bind('stickyLeftOffsets.Nama + "px"');
  z-index: 2;
  background-color: rgb(var(--v-theme-surface));
  border-right: 2px solid rgba(183, 28, 28, 0.25) !important;
}

/* Badge Jenis */
.jenis-pill {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 4px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.02em;
}

.badge-obat {
  background-color: #f3e5f5;
  color: #6a1b9a;
  border: 1px solid rgba(106, 27, 154, 0.22);
}

.badge-acc {
  background-color: #e0f2f1;
  color: #00695c;
  border: 1px solid rgba(0, 105, 92, 0.22);
}

.badge-default {
  background-color: #eeeeee;
  color: #424242;
  border: 1px solid rgba(66, 66, 66, 0.2);
}

/* Expanded Row: Kartu Stok */
.detail-container {
  position: sticky;
  left: 0;
  z-index: 2;
  display: flex;
  justify-content: flex-start;
  align-items: flex-start;
  background-color: rgba(183, 28, 28, 0.02);
  border-bottom: 1px solid rgba(183, 28, 28, 0.22);
  padding: 10px 16px 12px 42px;
  width: calc(100vw - 24px);
  max-width: 100%;
  box-sizing: border-box;
}

.detail-table-wrapper {
  width: 100%;
  background-color: rgb(var(--v-theme-surface));
  border: 1px solid rgba(183, 28, 28, 0.25);
  border-radius: 6px;
  overflow: hidden;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.05);
}

.detail-header-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 12px;
  background-color: #ffebee;
  border-bottom: 1px solid rgba(183, 28, 28, 0.2);
  font-size: 11px;
  color: #8e0000;
}

.detail-table :deep(.v-table__wrapper) {
  height: auto !important;
  max-height: 320px;
  flex-grow: 0 !important;
  overflow: auto !important;
}

.detail-table :deep(thead tr th) {
  background-color: #f5f5f5 !important;
  color: #b71c1c !important;
  font-weight: 700 !important;
  font-size: 10.5px !important;
  height: 28px !important;
  padding: 0 8px !important;
  border-bottom: 1px solid rgba(183, 28, 28, 0.2) !important;
}

.detail-table :deep(tbody tr td) {
  font-size: 11px !important;
  height: 26px !important;
  padding: 0 8px !important;
}

.detail-subtotal-row td {
  background-color: #fafafa !important;
  border-top: 1.5px solid rgba(183, 28, 28, 0.3) !important;
  height: 28px !important;
  font-size: 11px !important;
}

/* Sticky Grand Total Footer */
.kaosan-table :deep(tr.subtotal-row td) {
  position: sticky !important;
  bottom: 0;
  z-index: 5;
  background-color: #f3f4f6 !important;
  box-shadow: 0 -2px 4px rgba(0, 0, 0, 0.08);
  border-top: 1.5px solid rgba(183, 28, 28, 0.35) !important;
  border-bottom: 1.5px solid rgba(183, 28, 28, 0.35) !important;
  height: 30px !important;
  padding: 0 8px !important;
  font-size: 11px !important;
}

.kaosan-table :deep(tr.subtotal-row td.sticky-total-left) {
  left: 0;
  z-index: 7 !important;
  border-right: 2px solid rgba(183, 28, 28, 0.25) !important;
}

.rotate-180 {
  transform: rotate(180deg);
}

.state-container {
  height: 100%;
  display: flex;
  justify-content: center;
  align-items: center;
  flex-direction: column;
}
</style>
