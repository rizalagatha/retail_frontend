<script setup lang="ts">
import { ref, reactive, onMounted, computed, watch, type CSSProperties } from "vue";
import { useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import api from "@/services/api";
import { format, subDays, parseISO, isSameDay } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import { buildStyledWorkbook } from "@/utils/excelExport";
import type { ExportColumn } from "@/utils/excelExport";
import AppDataTable from "@/components/AppDataTable.vue";
import { formatRupiah } from "@/utils/formatRupiah";
import axios from "axios";

// Interface Header (Resize)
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

interface FskMaster {
  Nomor: string;
  TglSetor: string;
  TglVerifikasi?: string;
  Created: string;
  Verified?: string;
  Closing?: string;
  [key: string]: unknown;
}

interface FskDetail {
  Jenis: string;
  NominalSetor: number;
  NominalVerifikasi: number;
  [key: string]: unknown;
}

// Baris export detail = kolom header + satu baris setoran
interface FskExportLine extends FskMaster {
  Jenis: string | null;
  NominalSetor: number | null;
  NominalVerifikasi: number | null;
}

interface CabangOption {
  kode: string;
  nama: string;
}

const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();
const MENU_ID = "54";

// --- State ---
const masterData = ref<FskMaster[]>([]);
const details = ref<Record<string, FskDetail[]>>({});
const loading = ref(true);
const loadingDetails = ref(new Set<string>());
const selected = ref<FskMaster[]>([]);
const expanded = ref<string[]>([]);
const cabangList = ref<CabangOption[]>([]);

const filters = reactive({
  startDate: format(subDays(new Date(), 7), "yyyy-MM-dd"),
  endDate: format(new Date(), "yyyy-MM-dd"),
  // [PERBAIKAN] Tambahkan fallback string kosong
  cabang: authStore.user?.cabang || "",
});

// --- Computed ---
const isSingleSelected = computed(() => selected.value.length === 1);
const selectedRow = computed(() => (isSingleSelected.value ? selected.value[0] : null));
const canBeModified = computed(() => {
  if (!isSingleSelected.value) return false;
  const item = selected.value[0];
  return !item.Verified;
});
const hasTodayFsk = computed(() => {
  const today = new Date();
  return masterData.value.some((item) => {
    const tglSetor = parseISO(item.TglSetor);
    // Cek jika tanggal sama dan milik cabang user sendiri (bukan hasil intip cabang lain jika KDC)
    return isSameDay(tglSetor, today) && item.Nomor.startsWith(authStore.user?.cabang || "");
  });
});
const isKdcUser = computed(() => authStore.user?.cabang === "KDC");

const newButtonDisabledReason = computed(() => {
  if (hasTodayFsk.value)
    return "FSK hari ini sudah dibuat. SC hanya diperbolehkan membuat 1 FSK per hari.";
  if (!authStore.can(MENU_ID, "insert")) return "Anda tidak memiliki izin.";
  return "";
});

// --- Header Definisi (Ref & Width Angka) ---
const headers = ref<DataTableHeader[]>([
  { title: "", key: "data-table-expand", width: 50, fixed: true },
  { title: "Nomor", key: "Nomor", width: 200, fixed: true },
  { title: "Tgl Setor", key: "TglSetor", width: 150 },
  { title: "Tgl Verifikasi", key: "TglVerifikasi", width: 150 },
  { title: "Dibuat Oleh", key: "Created", width: 150 },
  { title: "Diverifikasi Oleh", key: "Verified", width: 150 },
  { title: "Closing", key: "Closing", align: "center", width: 100 },
]);

const detailHeaders = [
  { title: "Jenis", key: "Jenis", width: "200px" },
  { title: "Nominal Setor", key: "NominalSetor", align: "end", width: "150px" },
  { title: "Nominal Verifikasi", key: "NominalVerifikasi", align: "end", width: "150px" },
] as const;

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

// --- Sticky header untuk kolom freeze (header kustom tidak menempel otomatis) ---
interface FixedColumnLike {
  key?: string | null;
  fixed?: boolean | string;
  fixedOffset?: number;
  width?: number | string;
}

const fixedHeaderStyle = (
  cols: FixedColumnLike[],
  key: string | null | undefined
): CSSProperties => {
  const idx = cols.findIndex((c) => c.key === key);
  const col = idx >= 0 ? cols[idx] : undefined;
  if (!col || !col.fixed) return {};

  const left =
    typeof col.fixedOffset === "number"
      ? col.fixedOffset
      : cols
          .slice(0, idx)
          .filter((c) => c.fixed)
          .reduce((sum, c) => sum + (Number(c.width) || 0), 0);

  return { position: "sticky", left: `${left}px`, zIndex: 4 };
};

// --- Logic Selected Row ---
const handleRowClick = (_event: Event, { item }: { item: FskMaster }) => {
  selected.value = [item];
};

// --- Methods ---
const fetchCabangList = async () => {
  try {
    const response = await api.get("/fsk/lookup/cabang");
    cabangList.value = response.data;
  } catch {
    toast.error("Gagal memuat daftar cabang.");
  }
};

// Pesan error dari server (message), fallback bila tidak ada
const apiMessage = (error: unknown, fallback: string): string =>
  (axios.isAxiosError<{ message?: string }>(error) && error.response?.data?.message) || fallback;

let fetchSeq = 0;

const fetchMasterData = async () => {
  const seq = ++fetchSeq;
  loading.value = true;
  selected.value = [];
  expanded.value = [];
  details.value = {}; // cache detail lama tidak boleh ikut (mis. setelah diverifikasi)
  try {
    const response = await api.get<FskMaster[]>("/fsk", { params: filters });
    if (seq !== fetchSeq) return; // response lama, abaikan
    masterData.value = response.data;
  } catch (error: unknown) {
    if (seq !== fetchSeq) return;
    toast.error(apiMessage(error, "Gagal mengambil data."));
  } finally {
    if (seq === fetchSeq) loading.value = false;
  }
};

const loadDetails = async (newlyExpandedItems: FskMaster[]) => {
  const itemToLoad = newlyExpandedItems.find(
    (item) => !details.value[item.Nomor] && !loadingDetails.value.has(item.Nomor)
  );
  if (!itemToLoad) return;

  const seq = fetchSeq;
  const nomor = itemToLoad.Nomor;
  loadingDetails.value.add(nomor);
  try {
    const response = await api.get<FskDetail[]>(`/fsk/details/${nomor}`);
    if (seq === fetchSeq) details.value[nomor] = response.data; // abaikan jika data sudah dimuat ulang
  } catch (error: unknown) {
    toast.error(apiMessage(error, `Gagal memuat detail untuk ${nomor}`));
  } finally {
    loadingDetails.value.delete(nomor);
  }
};

// const handleDelete = () => {
//   if (!selectedRow.value) return;
//   if (confirm(`Yakin ingin menghapus FSK nomor ${selectedRow.value.Nomor}?`)) {
//     api.delete(`/fsk/${selectedRow.value.Nomor}`)
//       .then(response => {
//         toast.success(response.data.message);
//         fetchMasterData();
//       })
//       .catch(error => {
//         toast.error(error.response?.data?.message || 'Gagal menghapus data.');
//       });
//   }
// };

const getRowTextColor = (item: FskMaster) => {
  if (!item.Verified) return "text-red font-weight-bold";
  return "";
};

const handleEdit = () => {
  if (!selectedRow.value) return;

  router.push({
    name: "FskEdit",
    params: { nomor: selectedRow.value.Nomor },
    // Kirim query parameter sebagai penanda read-only
    query: { readonly: isKdcUser.value ? "true" : "false" },
  });
};

const printData = () => {
  if (!isSingleSelected.value) return;
  const nomor = selected.value[0].Nomor;
  const url = router.resolve({ name: "FskPrint", params: { nomor } }).href;
  window.open(url, "_blank");
};

// --- Fungsi Export Data ---
type CellValue = string | number;

const txt = (v: unknown): string => (v === null || v === undefined ? "" : String(v));
const numVal = (v: unknown): number => Number(v ?? 0) || 0;

const fmtDate = (v: unknown): string => {
  if (!v) return "";
  try {
    return format(parseISO(String(v)), "dd/MM/yyyy");
  } catch {
    return "";
  }
};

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

// Pengganti teks merah di halaman (baris belum diverifikasi)
const statusLabel = (item: FskMaster): string => (item.Verified ? "" : "Belum Diverifikasi");

interface HeaderColDef {
  col: ExportColumn;
  value: (item: FskMaster) => CellValue;
}

const HEADER_COLS: HeaderColDef[] = [
  { col: { header: "Nomor", key: "Nomor", width: 22 }, value: (i) => txt(i.Nomor) },
  {
    col: { header: "Tgl Setor", key: "TglSetor", width: 13, align: "center" },
    value: (i) => fmtDate(i.TglSetor),
  },
  {
    col: { header: "Tgl Verifikasi", key: "TglVerifikasi", width: 14, align: "center" },
    value: (i) => fmtDate(i.TglVerifikasi),
  },
  {
    col: { header: "Dibuat Oleh", key: "Created", width: 16, align: "center" },
    value: (i) => txt(i.Created),
  },
  {
    col: { header: "Diverifikasi Oleh", key: "Verified", width: 18, align: "center" },
    value: (i) => txt(i.Verified),
  },
  {
    col: { header: "Closing", key: "Closing", width: 10, align: "center" },
    value: (i) => (i.Closing === "Y" ? "YA" : ""),
  },
  {
    col: { header: "Status", key: "Status", width: 20, align: "center" },
    value: (i) => statusLabel(i),
  },
];

// Kolom header yang ikut di export detail (ditulis sekali per dokumen)
const DETAIL_HEADER_KEYS = ["Nomor", "TglSetor", "TglVerifikasi", "Created", "Verified", "Status"];

const buildSubtitle = (): string => {
  const cabangLabel =
    cabangList.value.find((c) => c.kode === filters.cabang)?.nama ?? filters.cabang;
  return `Periode : ${formatDateIndo(filters.startDate)} s/d ${formatDateIndo(
    filters.endDate
  )}   |   Cabang : ${cabangLabel}`;
};

const exportHeaderData = async () => {
  if (loading.value) {
    toast.warning("Data sedang dimuat, coba lagi sebentar.");
    return;
  }
  if (masterData.value.length === 0) {
    toast.warning("Tidak ada data header untuk diekspor.");
    return;
  }

  try {
    const rows = masterData.value.map((item) => {
      const row: Record<string, CellValue> = {};
      for (const def of HEADER_COLS) row[def.col.key] = def.value(item);
      return row;
    });

    await buildStyledWorkbook({
      sheetName: "FSK Header",
      title: "LAPORAN FORM SETORAN KASIR (FSK)",
      subtitle: buildSubtitle(),
      columns: HEADER_COLS.map((d) => d.col),
      rows,
      filename: `Export_FSK_Header_${filters.cabang}_${filters.startDate}_${filters.endDate}.xlsx`,
    });
    toast.success(`Header berhasil diekspor (${rows.length} dokumen).`);
  } catch (error: unknown) {
    console.error(error);
    toast.error("Gagal mengekspor data header.");
  }
};

const exportDetailData = async () => {
  const loadingToastId = toast.info("Mengambil data detail dari server...", { timeout: false });

  try {
    const response = await api.get<FskExportLine[]>("/fsk/export-details", {
      params: filters,
      timeout: 180000,
    });
    const lines = response.data;

    if (!lines?.length) {
      toast.warning("Tidak ada data detail untuk diekspor pada filter ini.");
      return;
    }

    const headerDefs = HEADER_COLS.filter((d) => DETAIL_HEADER_KEYS.includes(d.col.key));

    // Kolom dokumen hanya ditulis di baris pertama tiap dokumen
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

      const row: Record<string, CellValue> = {};
      for (const def of headerDefs) row[def.col.key] = isFirst ? def.value(l) : "";

      row.Jenis = txt(l.Jenis);
      row.NominalSetor = numVal(l.NominalSetor);
      row.NominalVerifikasi = numVal(l.NominalVerifikasi);
      return row;
    });

    const columns: ExportColumn[] = [
      ...headerDefs.map((d) => d.col),
      { header: "Jenis Setoran", key: "Jenis", width: 24 },
      { header: "Nominal Setor", key: "NominalSetor", width: 16, numFmt: "#,##0", sum: true },
      {
        header: "Nominal Verifikasi",
        key: "NominalVerifikasi",
        width: 18,
        numFmt: "#,##0",
        sum: true,
      },
    ];

    await buildStyledWorkbook({
      sheetName: "FSK Detail",
      title: "LAPORAN DETAIL FORM SETORAN KASIR (FSK)",
      subtitle: buildSubtitle(),
      columns,
      rows,
      groupIds,
      filename: `Export_FSK_Detail_${filters.cabang}_${filters.startDate}_${filters.endDate}.xlsx`,
    });
    toast.success(`Detail berhasil diekspor (${groupNo + 1} dokumen, ${rows.length} baris).`);
  } catch (error: unknown) {
    console.error(error);
    toast.error(apiMessage(error, "Gagal mengekspor data detail."));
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
  <PageLayout title="Browse Form Setoran Kasir" icon="mdi-cash-register">
    <template #header-actions>
      <v-tooltip location="bottom" :disabled="!newButtonDisabledReason">
        <template #activator="{ props }">
          <span v-bind="props">
            <v-btn
              size="small"
              variant="flat"
              class="btn-primary-red"
              prepend-icon="mdi-plus"
              :disabled="!!newButtonDisabledReason"
              @click="router.push({ name: 'FskCreate' })"
              >Baru</v-btn
            >
          </span>
        </template>
        <span>{{ newButtonDisabledReason }}</span>
      </v-tooltip>
      <v-btn
        v-if="authStore.can(MENU_ID, 'edit') || isKdcUser"
        size="small"
        variant="tonal"
        class="btn-header-action"
        prepend-icon="mdi-pencil"
        :disabled="!isSingleSelected || (!canBeModified && !isKdcUser)"
        @click="handleEdit"
      >
        {{ isKdcUser ? "Lihat Detail" : "Ubah" }}
      </v-btn>
      <!-- <v-btn v-if="authStore.can(MENU_ID, 'delete')" size="small" prepend-icon="mdi-delete" color="error"
        :disabled="!canBeModified" @click="handleDelete">
        Hapus
      </v-btn> -->
      <v-btn
        v-if="authStore.can(MENU_ID, 'view')"
        size="small"
        variant="tonal"
        class="btn-header-action"
        :disabled="!isSingleSelected"
        @click="printData"
        prepend-icon="mdi-printer"
      >
        Cetak
      </v-btn>
      <v-menu offset-y>
        <template v-slot:activator="{ props }">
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
          <v-list-item @click="exportHeaderData">
            <v-list-item-title>Export Header</v-list-item-title>
          </v-list-item>
          <v-list-item @click="exportDetailData">
            <v-list-item-title>Export Detail</v-list-item-title>
          </v-list-item>
        </v-list>
      </v-menu>
    </template>

    <div class="browse-content">
      <div class="filter-section">
        <v-label class="filter-label">Periode:</v-label>
        <v-text-field
          v-model="filters.startDate"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          style="max-width: 150px"
        />
        <v-label class="mx-2">s/d</v-label>
        <v-text-field
          v-model="filters.endDate"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          style="max-width: 150px"
        />
        <v-select
          label="Cabang"
          v-model="filters.cabang"
          :items="cabangList"
          item-title="nama"
          item-value="kode"
          density="compact"
          hide-details
          variant="outlined"
          class="ms-4"
          style="max-width: 200px"
        />
        <v-spacer />
        <div class="d-flex align-center ga-2 text-caption">
          <v-icon color="red" icon="mdi-square-rounded" size="small"></v-icon> Belum Diverifikasi
        </div>
        <v-btn @click="fetchMasterData" icon="mdi-refresh" variant="text" size="small" />
      </div>

      <p v-if="authStore.can(MENU_ID, 'insert')" class="fsk-notice">
        <v-icon icon="mdi-information-outline" size="14" />
        Pembuatan FSK menandai Closing. Maksimal 1 FSK per hari, buat setelah operasional selesai.
      </p>

      <div class="table-container">
        <AppDataTable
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
                    ...fixedHeaderStyle(columns, header.key),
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
            <td :class="getRowTextColor(item)">
              <template v-if="['TglSetor', 'TglVerifikasi'].includes(header.key)">
                {{
                  item[header.key] ? format(parseISO(item[header.key] as string), "dd/MM/yyyy") : ""
                }}
              </template>
              <template v-else-if="header.key === 'Closing'">
                <v-chip v-if="item.Closing === 'Y'" size="x-small" color="success">YA</v-chip>
              </template>
              <template v-else>
                {{ item[header.key] }}
              </template>
            </td>
          </template>

          <template #expanded-row="{ columns, item }">
            <tr>
              <td :colspan="columns.length" class="pa-0 expanded-cell">
                <div class="detail-container">
                  <div class="detail-table-wrapper">
                    <div
                      v-if="loadingDetails.has(item.Nomor)"
                      class="text-center pa-4 text-caption"
                    >
                      Memuat detail...
                    </div>
                    <v-data-table
                      v-else
                      :headers="detailHeaders"
                      :items="details[item.Nomor]"
                      density="compact"
                      class="detail-table"
                      :items-per-page="-1"
                      hide-default-footer
                    >
                      <template
                        v-for="headerKey in ['NominalSetor', 'NominalVerifikasi']"
                        #[`item.${headerKey}`]="{ value }"
                      >
                        {{ formatRupiah(value) }}
                      </template>
                      <template #bottom></template>
                    </v-data-table>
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
/* --- Layout Full Height + tema merah lokal --- */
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
  background-color: #b71c1c !important;
  color: #ffffff !important;
}
.btn-primary-red:hover {
  background-color: #9b1717 !important;
}
.btn-header-action {
  background-color: rgba(183, 28, 28, 0.08) !important;
  color: #b71c1c !important;
  font-weight: 700;
  border: 1px solid rgba(183, 28, 28, 0.2);
}
.btn-header-action:hover:not(:disabled) {
  background-color: rgba(183, 28, 28, 0.14) !important;
}
.btn-header-action:disabled {
  opacity: 0.4;
}

/* ══════════ FILTER ══════════ */
.filter-section {
  flex-shrink: 0;
  padding: 8px;
  display: flex;
  align-items: center;
  gap: 12px;
  border-bottom: 2px solid rgba(183, 28, 28, 0.15);
  background-color: rgba(183, 28, 28, 0.03);
}
.filter-section > .v-label {
  color: #b71c1c !important;
  font-weight: 600;
}
.filter-section :deep(.v-field) {
  border-radius: 8px !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
  border: 1px solid rgba(183, 28, 28, 0.25) !important;
  box-shadow: none !important;
}
.filter-section :deep(.v-field__outline) {
  display: none !important;
}
.filter-section :deep(.v-field--focused) {
  border-color: #b71c1c !important;
  background-color: rgba(183, 28, 28, 0.07) !important;
}
.filter-section :deep(.v-select__menu-icon),
.filter-section :deep(.v-field__append-inner .v-icon),
.filter-section :deep(.v-field__prepend-inner .v-icon) {
  color: #b71c1c !important;
}

/* ══════════ CATATAN FSK ══════════ */
.fsk-notice {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 4px 12px;
  font-size: 11px;
  line-height: 1.4;
  color: rgba(var(--v-theme-on-surface), 0.7);
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.08);
}
.fsk-notice .v-icon {
  color: #b71c1c;
}

.table-container {
  flex-grow: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* --- Tabel Style --- */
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

.desktop-table :deep(.v-table__wrapper table) {
  width: max-content;
  min-width: 100%;
}

/* Loading bar tabel (merah) */
.desktop-table :deep(.v-data-table__progress th) {
  background-color: rgba(183, 28, 28, 0.06) !important;
}
.desktop-table :deep(.v-progress-linear) {
  color: #b71c1c !important;
}
.desktop-table :deep(.v-progress-linear__background) {
  background-color: #b71c1c !important;
}

/* Belang/hover/terpilih lewat overlay di td supaya sel freeze tetap solid
   (tidak tembus saat scroll horizontal) */
.desktop-table :deep(tbody tr:nth-child(even) > td:not(.expanded-cell)) {
  background-image: linear-gradient(rgba(183, 28, 28, 0.025), rgba(183, 28, 28, 0.025));
}
.desktop-table :deep(tbody tr:hover > td:not(.expanded-cell)) {
  background-image: linear-gradient(rgba(183, 28, 28, 0.07), rgba(183, 28, 28, 0.07));
}
.desktop-table :deep(tbody tr.v-data-table__selected > td:not(.expanded-cell)),
.desktop-table :deep(tbody tr.v-data-table__tr--selected > td:not(.expanded-cell)) {
  background-image: linear-gradient(rgba(183, 28, 28, 0.12), rgba(183, 28, 28, 0.12));
}
.desktop-table :deep(tbody td.v-data-table-column--fixed),
.desktop-table :deep(tbody td[style*="sticky"]) {
  background-color: rgb(var(--v-theme-surface));
}

/* --- Header Resize (merah polos) --- */
.resizable-header {
  position: relative;

  background-color: #b71c1c !important;
  color: #ffffff !important;

  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 40px !important;

  border-bottom: none !important;
  padding: 0 8px !important;

  user-select: none;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.resizable-header .v-icon {
  color: #ffffff !important;
}

.resizable-header .header-content,
.resizable-header .header-content * {
  color: #ffffff !important;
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

/* --- Detail Sticky --- */
.detail-container {
  position: sticky;
  left: 0;
  z-index: 2;

  display: flex;
  justify-content: flex-start;
  align-items: flex-start;

  background-color: rgb(var(--v-theme-surface));
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.12);

  padding: 16px 16px 16px 64px;
  width: fit-content;
  min-width: 100%;
  box-sizing: border-box;
}

.detail-table-wrapper {
  width: 100%;
  max-width: 600px;

  background-color: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  border-left: 3px solid #b71c1c;
  border-radius: 4px;
  overflow: hidden;
}

.detail-table :deep(thead tr th) {
  background-color: #c62828 !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 32px !important;
  box-shadow: none !important;
}
.detail-table :deep(thead tr th .v-icon) {
  color: #ffffff !important;
}

/* Pewarnaan Baris: belum diverifikasi */
:deep(td.text-red) {
  color: rgb(var(--v-theme-error)) !important;
}

.desktop-table :deep(td) {
  color: rgb(var(--v-theme-on-surface));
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
</style>
