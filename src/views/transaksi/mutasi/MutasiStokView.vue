<script setup lang="ts">
import { ref, reactive, onMounted, computed, watch } from "vue";
import { useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import api from "@/services/api";
import { format, subDays, parseISO } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import { buildStyledWorkbook } from "@/utils/excelExport";
import type { ExportColumn } from "@/utils/excelExport";
import AppDataTable from "@/components/AppDataTable.vue";
import type { AxiosError } from "axios";
import type { DataTableHeader as VuetifyDataTableHeader } from "vuetify";

// Interface Header (Wajib untuk Resize)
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

interface MutasiStokHeader {
  Nomor: string;
  Tanggal: string;
  Jenis: string;
  NoSO: string;
  Invoice?: string;
  KdCus?: string;
  Customer?: string;
  Alamat?: string;
  Kota?: string;
  Keterangan?: string;
  Usr?: string;
}

interface MutasiStokDetail {
  Kode: string;
  Nama: string;
  Ukuran: string;
  Qty: number;
}

interface MasterItem {
  Nomor: string;
  [key: string]: unknown;
}

interface MutasiStokExportLine extends MutasiStokHeader {
  Kode: string;
  Nama: string;
  Ukuran: string;
  Qty: number;
}

interface Cabang {
  kode: string;
  nama: string;
}

const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();
const MENU_ID = "45";

// --- State ---
const masterData = ref<MutasiStokHeader[]>([]);
const details = ref<Record<string, MutasiStokDetail[]>>({});
const loading = ref(true);
const loadingDetails = ref(new Set<string>());
const selected = ref<MutasiStokHeader[]>([]);
const expanded = ref<string[]>([]);
const tableKey = ref(0);
const cabangList = ref<Cabang[]>([]);

const filters = reactive({
  startDate: format(subDays(new Date(), 7), "yyyy-MM-dd"),
  endDate: format(new Date(), "yyyy-MM-dd"),
  cabang: authStore.user?.cabang || "",
});

// --- Header Definisi ---
const headers = ref<DataTableHeader[]>([
  { title: "", key: "data-table-expand", width: 46, fixed: true, sortable: false },
  { title: "Nomor", key: "Nomor", width: 175, fixed: true },
  { title: "Tanggal", key: "Tanggal", width: 115 },
  { title: "Jenis Mutasi", key: "Jenis", width: 200 },
  { title: "No. SO", key: "NoSO", width: 170 },
  { title: "Invoice", key: "Invoice", width: 170 },
  { title: "Kd Cus", key: "KdCus", width: 110 },
  { title: "Customer", key: "Customer", width: 240 },
  { title: "Alamat", key: "Alamat", width: 320 },
  { title: "Kota", key: "Kota", width: 140 },
  { title: "Keterangan", key: "Keterangan", width: 240 },
  { title: "User", key: "Usr", width: 110 },
]);

const detailHeaders: VuetifyDataTableHeader[] = [
  { title: "NO.", key: "no", align: "center", width: "48px", sortable: false },
  { title: "KODE BARANG", key: "Kode", width: "160px" },
  { title: "NAMA BARANG", key: "Nama", width: "330px" },
  { title: "SIZE", key: "Ukuran", align: "center", width: "75px" },
  { title: "QTY", key: "Qty", align: "end", width: "95px" },
];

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

// --- Logic Selected Row ---
const handleRowClick = (event: MouseEvent, { item }: { item: MutasiStokHeader }) => {
  const target = event.target as HTMLElement | null;
  if (target?.closest(".v-selection-control, .v-btn")) return;

  if (selected.value.length === 1 && selected.value[0].Nomor === item.Nomor) {
    selected.value = [];
  } else {
    selected.value = [item];
  }
};

// --- Computed & Detail Helpers ---
const isSingleSelected = computed(() => selected.value.length === 1);
const selectedRow = computed(() => (isSingleSelected.value ? selected.value[0] : null));

const getDetailTotalQty = (nomor: string): number => {
  const list = details.value[nomor];
  if (!Array.isArray(list)) return 0;
  return list.reduce((sum, row) => sum + (Number(row.Qty) || 0), 0);
};

// --- Methods ---
const fetchCabangList = async () => {
  try {
    const response = await api.get("/mutasi-stok/lookup/cabang");
    cabangList.value = response.data;
  } catch (err: unknown) {
    const error = err as AxiosError<{ message?: string }>;
    toast.error(error.response?.data?.message || "Gagal memuat daftar cabang.");
  }
};

let fetchSeq = 0;

const fetchMasterData = async () => {
  const seq = ++fetchSeq;
  loading.value = true;
  selected.value = [];
  expanded.value = [];
  details.value = {};
  try {
    const response = await api.get<MutasiStokHeader[]>("/mutasi-stok", { params: filters });
    if (seq !== fetchSeq) return;
    masterData.value = response.data;
    tableKey.value += 1;
  } catch (error: unknown) {
    if (seq !== fetchSeq) return;
    const msg = (error as { response?: { data?: { message?: string } } })?.response?.data?.message;
    toast.error(msg || "Gagal mengambil data.");
  } finally {
    if (seq === fetchSeq) loading.value = false;
  }
};

const loadDetails = async (newlyExpandedItems: MasterItem[]) => {
  const itemToLoad = newlyExpandedItems.find(
    (item) => item?.Nomor && !details.value[item.Nomor] && !loadingDetails.value.has(item.Nomor)
  );
  if (!itemToLoad) return;

  loadingDetails.value.add(itemToLoad.Nomor);

  try {
    const response = await api.get<MutasiStokDetail[]>(`/mutasi-stok/details/${itemToLoad.Nomor}`);
    details.value[itemToLoad.Nomor] = response.data;
  } catch (error: unknown) {
    const msg = (error as { response?: { data?: { message?: string } } })?.response?.data?.message;
    toast.error(msg || `Gagal memuat detail untuk ${itemToLoad.Nomor}`);
  } finally {
    loadingDetails.value.delete(itemToLoad.Nomor);
  }
};

const printData = () => {
  if (!isSingleSelected.value) return;
  const nomor = selected.value[0].Nomor;
  const url = router.resolve({
    name: "Cetak Mutasi Stok",
    params: { nomor },
  }).href;
  window.open(url, "_blank");
};

// --- Helper Format Tanggal ---
const formatDateIndo = (dateString: string | Date | null | undefined) => {
  if (!dateString) return "";
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
};

const txt = (v: unknown): string => (v === null || v === undefined ? "" : String(v));

// --- Fungsi Export Data ---
const exportData = async (type: "header" | "detail") => {
  const cabangLabel =
    cabangList.value.find((c) => c.kode === filters.cabang)?.nama ?? filters.cabang;
  const periode = `Periode : ${formatDateIndo(filters.startDate)} s/d ${formatDateIndo(
    filters.endDate
  )}   |   Cabang : ${cabangLabel}`;

  if (type === "header") {
    if (masterData.value.length === 0) {
      toast.warning("Tidak ada data header untuk diekspor.");
      return;
    }

    try {
      const columns: ExportColumn[] = [
        { header: "Nomor", key: "nomor", width: 20 },
        { header: "Tanggal", key: "tanggal", width: 18, align: "center" },
        { header: "Jenis Mutasi", key: "jenis", width: 28 },
        { header: "No. SO", key: "noSo", width: 20 },
        { header: "Invoice", key: "invoice", width: 20 },
        { header: "Kd Cus", key: "kdCus", width: 12, align: "center" },
        { header: "Customer", key: "customer", width: 32 },
        { header: "Alamat", key: "alamat", width: 40, wrap: true },
        { header: "Kota", key: "kota", width: 18 },
        { header: "Keterangan", key: "keterangan", width: 36, wrap: true },
        { header: "User", key: "user", width: 12, align: "center" },
      ];

      const rows = masterData.value.map((item) => ({
        nomor: item.Nomor,
        tanggal: formatDateIndo(item.Tanggal),
        jenis: item.Jenis,
        noSo: txt(item.NoSO),
        invoice: txt(item.Invoice),
        kdCus: txt(item.KdCus),
        customer: txt(item.Customer),
        alamat: txt(item.Alamat),
        kota: txt(item.Kota),
        keterangan: txt(item.Keterangan),
        user: txt(item.Usr),
      }));

      await buildStyledWorkbook({
        sheetName: "Mutasi Stok Header",
        title: "LAPORAN MUTASI STOK",
        subtitle: periode,
        columns,
        rows,
        filename: `Export_Mutasi_Stok_Header_${filters.startDate}_${filters.endDate}.xlsx`,
      });
      toast.success(`Header berhasil diekspor (${rows.length} dokumen).`);
    } catch (err: unknown) {
      console.error(err);
      toast.error("Gagal membuat file Excel.");
    }
    return;
  }

  const loadingToastId = toast.info("Mengambil data detail dari server...", { timeout: false });

  try {
    const response = await api.get<MutasiStokExportLine[]>("/mutasi-stok/export-details", {
      params: filters,
      timeout: 180000,
    });
    const lines = response.data;

    if (lines.length === 0) {
      toast.warning("Tidak ada data detail untuk diekspor pada filter ini.");
      return;
    }

    let prevNomor = "";
    let groupNo = -1;
    const groupIds: number[] = [];

    const rows = lines.map((l) => {
      const isFirst = l.Nomor !== prevNomor;
      if (isFirst) {
        groupNo += 1;
        prevNomor = l.Nomor;
      }
      groupIds.push(groupNo);

      return {
        nomor: isFirst ? l.Nomor : "",
        tanggal: isFirst ? formatDateIndo(l.Tanggal) : "",
        jenis: isFirst ? l.Jenis : "",
        noSo: isFirst ? txt(l.NoSO) : "",
        invoice: isFirst ? txt(l.Invoice) : "",
        kdCus: isFirst ? txt(l.KdCus) : "",
        customer: isFirst ? txt(l.Customer) : "",
        alamat: isFirst ? txt(l.Alamat) : "",
        kota: isFirst ? txt(l.Kota) : "",
        keterangan: isFirst ? txt(l.Keterangan) : "",
        user: isFirst ? txt(l.Usr) : "",
        kode: l.Kode,
        nama: txt(l.Nama),
        ukuran: txt(l.Ukuran),
        qty: Number(l.Qty ?? 0) || 0,
      };
    });

    const columns: ExportColumn[] = [
      { header: "Nomor", key: "nomor", width: 20 },
      { header: "Tanggal", key: "tanggal", width: 18, align: "center" },
      { header: "Jenis Mutasi", key: "jenis", width: 28 },
      { header: "No. SO", key: "noSo", width: 20 },
      { header: "Invoice", key: "invoice", width: 20 },
      { header: "Kd Cus", key: "kdCus", width: 12, align: "center" },
      { header: "Customer", key: "customer", width: 32 },
      { header: "Alamat", key: "alamat", width: 40, wrap: true },
      { header: "Kota", key: "kota", width: 18 },
      { header: "Keterangan", key: "keterangan", width: 36, wrap: true },
      { header: "User", key: "user", width: 12, align: "center" },
      { header: "Kode Barang", key: "kode", width: 16 },
      { header: "Nama Barang", key: "nama", width: 40 },
      { header: "Ukuran", key: "ukuran", width: 10, align: "center" },
      { header: "Qty", key: "qty", width: 10, numFmt: "#,##0", sum: true },
    ];

    await buildStyledWorkbook({
      sheetName: "Mutasi Stok Detail",
      title: "LAPORAN DETAIL MUTASI STOK",
      subtitle: periode,
      columns,
      rows,
      groupIds,
      filename: `Export_Mutasi_Stok_Detail_${filters.startDate}_${filters.endDate}.xlsx`,
    });
    toast.success(`Detail berhasil diekspor (${groupNo + 1} dokumen, ${rows.length} baris).`);
  } catch (err: unknown) {
    const error = err as AxiosError<{ message?: string }>;
    toast.error(
      error.response?.data?.message ||
        (err instanceof Error ? err.message : "Gagal mengekspor data detail.")
    );
  } finally {
    toast.dismiss(loadingToastId);
  }
};

onMounted(() => {
  fetchCabangList();
  fetchMasterData();
});

watch(filters, fetchMasterData, { deep: true });
</script>

<template>
  <PageLayout title="Browse Mutasi Stok" icon="mdi-swap-horizontal-bold">
    <template #header-actions>
      <v-btn
        v-if="authStore.can(MENU_ID, 'insert')"
        size="small"
        variant="flat"
        class="btn-primary-red"
        prepend-icon="mdi-plus"
        @click="router.push({ name: 'MutasiStokCreate' })"
      >
        Baru
      </v-btn>
      <v-btn
        v-if="authStore.can(MENU_ID, 'edit')"
        size="small"
        variant="tonal"
        class="btn-header-action"
        prepend-icon="mdi-pencil"
        :disabled="!isSingleSelected"
        @click="router.push({ name: 'MutasiStokEdit', params: { nomor: selectedRow?.Nomor } })"
      >
        Ubah
      </v-btn>
      <v-btn
        v-if="authStore.can(MENU_ID, 'view')"
        size="small"
        variant="tonal"
        class="btn-header-action"
        :disabled="!isSingleSelected"
        prepend-icon="mdi-printer"
        @click="printData"
      >
        Cetak
      </v-btn>
      <v-menu offset-y>
        <template #activator="{ props }">
          <v-btn
            size="small"
            variant="tonal"
            class="btn-header-action"
            prepend-icon="mdi-file-excel"
            v-bind="props"
          >
            Export
          </v-btn>
        </template>
        <v-list density="compact">
          <v-list-item @click="exportData('header')">
            <v-list-item-title class="text-11">Export Header</v-list-item-title>
          </v-list-item>
          <v-list-item @click="exportData('detail')">
            <v-list-item-title class="text-11">Export Detail</v-list-item-title>
          </v-list-item>
        </v-list>
      </v-menu>
    </template>

    <div class="browse-content">
      <div class="filter-section">
        <span class="filter-label">Periode:</span>
        <v-text-field
          v-model="filters.startDate"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          class="periode-field"
        />
        <span class="filter-sep">s/d</span>
        <v-text-field
          v-model="filters.endDate"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          class="periode-field"
        />

        <span class="filter-label ms-3">Cabang:</span>
        <v-select
          v-model="filters.cabang"
          :items="cabangList"
          item-title="nama"
          item-value="kode"
          density="compact"
          hide-details
          variant="outlined"
          class="cabang-field"
          :menu-props="{ class: 'kr-red' }"
        />

        <v-spacer />

        <div class="doc-counter-badge">
          <v-icon size="14" color="#b71c1c">mdi-file-document-multiple-outline</v-icon>
          <span class="tabular-num">{{ masterData.length }} Dokumen</span>
        </div>

        <v-btn
          icon="mdi-refresh"
          variant="text"
          size="small"
          :loading="loading"
          class="btn-refresh"
          title="Muat ulang data"
          @click="fetchMasterData"
        />
      </div>

      <div class="table-container">
        <AppDataTable
          :key="tableKey"
          v-model="selected"
          v-model:expanded="expanded"
          :headers="headers"
          :items="masterData"
          :loading="loading"
          item-value="Nomor"
          density="compact"
          class="desktop-table"
          fixed-header
          show-select
          select-strategy="single"
          return-object
          show-expand
          @update:expanded="loadDetails"
          @click:row="handleRowClick"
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

          <template #[`item.data-table-expand`]="{ internalItem, toggleExpand, isExpanded }">
            <v-btn
              icon="mdi-chevron-down"
              :class="{ 'rotate-180': isExpanded(internalItem) }"
              size="x-small"
              variant="text"
              @click.stop="toggleExpand(internalItem)"
            />
          </template>

          <template
            v-for="header in headers.filter((h) => h.key !== 'data-table-expand')"
            #[`item.${header.key}`]="{ item }"
            :key="header.key"
          >
            <td>
              <template v-if="header.key === 'Nomor'">
                <span class="font-weight-bold tabular-num">{{ item.Nomor }}</span>
              </template>
              <template v-else-if="header.key === 'Tanggal'">
                <span class="tabular-num">
                  {{ item.Tanggal ? format(parseISO(item.Tanggal as string), "dd/MM/yyyy") : "" }}
                </span>
              </template>
              <template v-else-if="header.key === 'Jenis'">
                <span v-if="item.Jenis" class="jenis-pill">{{ item.Jenis }}</span>
              </template>
              <template v-else-if="header.key === 'NoSO' || header.key === 'Invoice'">
                <span class="tabular-num">{{ item[header.key] }}</span>
              </template>
              <template v-else>
                {{ item[header.key as keyof MutasiStokHeader] }}
              </template>
            </td>
          </template>

          <!-- Tabel Detail (Expand) -->
          <template #expanded-row="{ columns, item }">
            <tr>
              <td :colspan="columns.length" class="pa-0 expanded-cell">
                <div class="detail-container">
                  <div class="detail-table-wrapper">
                    <!-- Header Kartu Detail -->
                    <div class="detail-card-header">
                      <div class="d-flex align-center ga-2">
                        <v-icon size="15" color="#b71c1c">mdi-package-variant-closed</v-icon>
                        <span class="detail-card-title">Rincian Barang Mutasi</span>
                        <span class="detail-doc-chip tabular-num">{{ item.Nomor }}</span>
                        <span v-if="item.Jenis" class="detail-jenis-text">• {{ item.Jenis }}</span>
                      </div>

                      <div
                        v-if="!loadingDetails.has(item.Nomor) && details[item.Nomor]?.length"
                        class="d-flex align-center ga-3"
                      >
                        <span class="detail-meta-pill tabular-num">
                          {{ details[item.Nomor].length }} SKU
                        </span>
                        <span class="detail-total-pill tabular-num">
                          Total: {{ getDetailTotalQty(item.Nomor).toLocaleString("id-ID") }} Pcs
                        </span>
                      </div>
                    </div>

                    <!-- Loading State -->
                    <div v-if="loadingDetails.has(item.Nomor)" class="detail-state-box">
                      <v-progress-circular indeterminate color="#b71c1c" size="22" width="2.5" />
                      <span>Memuat rincian barang...</span>
                    </div>

                    <!-- Empty State -->
                    <div
                      v-else-if="!details[item.Nomor] || details[item.Nomor].length === 0"
                      class="detail-state-box"
                    >
                      <v-icon size="16" color="grey">mdi-information-outline</v-icon>
                      <span>Tidak ada rincian barang untuk dokumen ini.</span>
                    </div>

                    <!-- Tabel Rincian Barang -->
                    <template v-else>
                      <v-data-table
                        :headers="detailHeaders"
                        :items="details[item.Nomor]"
                        density="compact"
                        class="detail-table"
                        :items-per-page="-1"
                        hide-default-footer
                      >
                        <template #[`item.no`]="{ index }">
                          <span class="tabular-num text-medium-emphasis">{{ index + 1 }}</span>
                        </template>

                        <template #[`item.Kode`]="{ value }">
                          <span class="font-weight-bold tabular-num">{{ value }}</span>
                        </template>

                        <template #[`item.Ukuran`]="{ value }">
                          <span v-if="value" class="size-tag">{{ value }}</span>
                        </template>

                        <template #[`item.Qty`]="{ value }">
                          <span class="font-weight-bold tabular-num">
                            {{ Number(value || 0).toLocaleString("id-ID") }}
                          </span>
                        </template>

                        <template #bottom></template>
                      </v-data-table>

                      <!-- Footer Ringkasan Detail -->
                      <div class="detail-card-footer">
                        <span class="detail-footer-label">Total Quantity Mutasi</span>
                        <span class="detail-footer-value tabular-num">
                          {{ getDetailTotalQty(item.Nomor).toLocaleString("id-ID") }} Pcs
                        </span>
                      </div>
                    </template>
                  </div>
                </div>
              </td>
            </tr>
          </template>
        </AppDataTable>
      </div>
    </div>
  </PageLayout>
</template>

<style scoped>
/* Layout full height + tema merah lokal */
.browse-content {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 64px - 32px);
  overflow: hidden;

  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;
}

/* ══════════ TOMBOL HEADER ══════════ */
.btn-primary-red {
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  font-size: 11px !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  border-radius: 6px !important;
  height: 26px !important;
  padding: 0 10px !important;
}

.btn-primary-red:hover {
  filter: brightness(1.08);
}

.btn-header-action {
  background-color: rgba(183, 28, 28, 0.08) !important;
  color: #b71c1c !important;
  font-weight: 700 !important;
  font-size: 11px !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  border: 1px solid rgba(183, 28, 28, 0.22) !important;
  border-radius: 6px !important;
  height: 26px !important;
  padding: 0 10px !important;
}

.btn-header-action:hover:not(:disabled) {
  background-color: rgba(183, 28, 28, 0.14) !important;
}

.btn-header-action:disabled {
  opacity: 0.4;
}

.btn-primary-red:focus-visible,
.btn-header-action:focus-visible {
  outline: 2px solid #b71c1c;
  outline-offset: 2px;
}

/* ══════════ FILTER ══════════ */
.filter-section {
  flex-shrink: 0;
  padding: 8px 12px;
  display: flex;
  align-items: center;
  gap: 8px;
  background-color: rgba(183, 28, 28, 0.03);
  border-bottom: 1px solid rgba(183, 28, 28, 0.15);
}

.filter-label {
  font-size: 12px;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), 0.78);
}

.filter-sep {
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.65);
}

.filter-section .periode-field {
  flex: none;
  width: 145px;
}

.filter-section .cabang-field {
  flex: none;
  width: 215px;
}

.filter-section .periode-field :deep(.v-field),
.filter-section .cabang-field :deep(.v-field) {
  --v-field-border-radius: 8px;
  width: 100%;
  font-size: 11px !important;
  border-radius: 8px !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
  box-shadow: none !important;
}

.filter-section .periode-field :deep(.v-field__outline),
.filter-section .cabang-field :deep(.v-field__outline) {
  color: #b71c1c;
  --v-field-border-opacity: 0.25;
}

.filter-section .periode-field :deep(.v-field--focused .v-field__outline),
.filter-section .cabang-field :deep(.v-field--focused .v-field__outline) {
  --v-field-border-opacity: 1;
}

.filter-section .periode-field :deep(input),
.filter-section .cabang-field :deep(.v-select__selection-text) {
  font-size: 11px !important;
}

.filter-section .cabang-field :deep(.v-field__append-inner .v-icon) {
  color: #b71c1c !important;
}

.doc-counter-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 6px;
  background-color: rgba(183, 28, 28, 0.06);
  border: 1px solid rgba(183, 28, 28, 0.18);
  font-size: 11px;
  font-weight: 700;
  color: #b71c1c;
}

.btn-refresh {
  color: #b71c1c !important;
}

/* ══════════ TABEL UTAMA ══════════ */
.table-container {
  flex-grow: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.desktop-table {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;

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

.desktop-table :deep(thead tr th) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 40px !important;
  white-space: nowrap;
  border-bottom: 2px solid #8e0000 !important;
}

.desktop-table :deep(thead tr th .v-icon),
.desktop-table :deep(thead tr th .v-data-table-header__sort-icon) {
  color: #ffffff !important;
}

/* Sel data tabel utama */
.desktop-table :deep(tbody > tr > td:not(.expanded-cell)) {
  font-size: 11px !important;
  padding: 0 8px !important;
  height: 32px !important;
  white-space: nowrap;
  cursor: pointer;
}

.desktop-table :deep(tbody > tr:nth-child(even) > td:not(.expanded-cell)) {
  background-color: rgba(183, 28, 28, 0.025);
}

.desktop-table :deep(tbody > tr:hover > td:not(.expanded-cell)) {
  background-color: rgba(183, 28, 28, 0.07);
}

.desktop-table :deep(tr.v-data-table__selected > td),
.desktop-table :deep(tr.v-data-table__tr--selected > td) {
  background-color: rgba(183, 28, 28, 0.12) !important;
}

.jenis-pill {
  display: inline-block;
  padding: 2px 7px;
  border-radius: 4px;
  background-color: rgba(183, 28, 28, 0.07);
  color: #8e0000;
  font-weight: 600;
  font-size: 10.5px;
}

.tabular-num {
  font-variant-numeric: tabular-nums;
}

/* Header kustom (resize kolom) */
.resizable-header {
  position: relative;
  padding: 0 8px !important;
  user-select: none;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  cursor: pointer;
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
  border-right: 2px solid rgba(255, 255, 255, 0.6);
}

/* ══════════ DETAIL (EXPAND) ══════════ */
.detail-container {
  position: sticky;
  left: 0;
  z-index: 2;

  display: flex;
  justify-content: flex-start;
  align-items: flex-start;

  background-color: rgba(183, 28, 28, 0.02);
  border-bottom: 1px solid rgba(183, 28, 28, 0.16);
  border-left: 3px solid #b71c1c;

  padding: 12px 16px 12px 54px;
  width: fit-content;
  min-width: 100%;
  box-sizing: border-box;
}

.detail-table-wrapper {
  width: 100%;
  max-width: 760px;
  background-color: rgb(var(--v-theme-surface));
  border: 1px solid rgba(183, 28, 28, 0.2);
  border-radius: 8px;
  overflow: hidden;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.04);
}

.detail-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 12px;
  background-color: rgba(183, 28, 28, 0.05);
  border-bottom: 1px solid rgba(183, 28, 28, 0.15);
}

.detail-card-title {
  font-size: 11px;
  font-weight: 700;
  color: #b71c1c;
}

.detail-doc-chip {
  padding: 1px 7px;
  border-radius: 4px;
  background-color: #b71c1c;
  color: #ffffff;
  font-size: 10px;
  font-weight: 700;
}

.detail-jenis-text {
  font-size: 11px;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), 0.72);
}

.detail-meta-pill {
  font-size: 10.5px;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), 0.75);
}

.detail-total-pill {
  padding: 2px 8px;
  border-radius: 4px;
  background-color: rgba(183, 28, 28, 0.1);
  color: #b71c1c;
  font-size: 11px;
  font-weight: 700;
}

.detail-state-box {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 16px;
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.7);
}

.detail-table :deep(thead tr th) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 10.5px !important;
  height: 30px !important;
  padding: 0 8px !important;
  border-bottom: 2px solid #8e0000 !important;
}

.detail-table :deep(tbody tr td) {
  font-size: 11px !important;
  height: 28px !important;
  padding: 0 8px !important;
  cursor: default !important;
}

.detail-table :deep(tbody tr:nth-child(even) td) {
  background-color: rgba(183, 28, 28, 0.02);
}

.detail-table :deep(tbody tr:hover td) {
  background-color: rgba(183, 28, 28, 0.05) !important;
}

.size-tag {
  display: inline-block;
  min-width: 26px;
  padding: 1px 6px;
  border-radius: 4px;
  background-color: rgba(var(--v-theme-on-surface), 0.06);
  font-weight: 700;
  font-size: 10px;
}

.detail-card-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  background-color: rgba(183, 28, 28, 0.04);
  border-top: 1px solid rgba(183, 28, 28, 0.15);
}

.detail-footer-label {
  font-size: 11px;
  font-weight: 700;
  color: rgba(var(--v-theme-on-surface), 0.75);
}

.detail-footer-value {
  font-size: 12px;
  font-weight: 800;
  color: #b71c1c;
}

/* ══════════ FOOTER PAGING (milik AppDataTable) ══════════ */
.desktop-table :deep(.custom-pagination-footer) {
  border-top: 2px solid rgba(183, 28, 28, 0.15);
  background-color: rgba(183, 28, 28, 0.03);
}

.desktop-table :deep(.items-per-page-select .v-field) {
  border-radius: 8px;
  background-color: rgba(183, 28, 28, 0.05);
}

.desktop-table :deep(.items-per-page-select .v-field__outline) {
  color: rgba(183, 28, 28, 0.25) !important;
}

.desktop-table :deep(.pagination-text) {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.desktop-table :deep(.custom-pagination-footer .v-pagination__item),
.desktop-table :deep(.custom-pagination-footer .v-pagination__prev),
.desktop-table :deep(.custom-pagination-footer .v-pagination__next) {
  background-color: rgba(183, 28, 28, 0.06) !important;
  border: none !important;
}

.desktop-table :deep(.custom-pagination-footer .v-pagination__item .v-btn),
.desktop-table :deep(.custom-pagination-footer .v-pagination__prev .v-btn),
.desktop-table :deep(.custom-pagination-footer .v-pagination__next .v-btn) {
  color: #b71c1c !important;
}

.desktop-table :deep(.custom-pagination-footer .v-pagination__item--is-active),
.desktop-table :deep(.custom-pagination-footer .v-pagination__item--is-active .v-btn) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
}

.text-11 {
  font-size: 11px !important;
}
</style>
