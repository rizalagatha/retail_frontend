<script setup lang="ts">
import { ref, reactive, onMounted, computed, watch } from "vue";
import { useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import api from "@/services/api";
import { format, subDays, parseISO } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import * as XLSX from "xlsx";
import axios, { AxiosError } from "axios";
import AppDataTable from "@/components/AppDataTable.vue";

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

interface KoreksiStokHeader {
  nomor: string;
  tanggal: string;
  keterangan: string;
  diAccOleh?: string;
  tglAcc?: string;
  closing?: string;
  [key: string]: unknown;
}

interface KoreksiStokDetail {
  kode: string;
  nama: string;
  ukuran: string;
  stok: number;
  jumlah: number;
  selisih: number;
  nominal: number;
  keterangan: string;
}

interface KoreksiExportRow {
  Tanggal?: string | Date;
  [key: string]: unknown;
}

const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();
const MENU_ID = "25";

// --- State ---
const masterData = ref<KoreksiStokHeader[]>([]);
const details = ref<Record<string, KoreksiStokDetail[]>>({});
const loading = ref(true);
const loadingDetails = ref(new Set<string>());
const selected = ref<KoreksiStokHeader[]>([]);
const expanded = ref<string[]>([]);
const dialogConfirm = reactive({ show: false, title: "", text: "", onConfirm: () => {} });

const filters = reactive({
  startDate: format(subDays(new Date(), 30), "yyyy-MM-dd"),
  endDate: format(new Date(), "yyyy-MM-dd"),
  belumAccSaja: false,
});

// --- Computed ---
const isSingleSelected = computed(() => selected.value.length === 1);
const selectedRow = computed(() => (isSingleSelected.value ? selected.value[0] : null));

const canEdit = computed(() => isSingleSelected.value && !selectedRow.value?.diAccOleh);
const canDelete = computed(
  () =>
    isSingleSelected.value && !selectedRow.value?.diAccOleh && selectedRow.value?.closing !== "Y"
);
const canAcc = computed(() => {
  return (
    isSingleSelected.value &&
    selectedRow.value?.closing !== "Y" &&
    authStore.user?.canApproveCorrection
  );
});
const accButtonText = computed(() => (selectedRow.value?.diAccOleh ? "Batal ACC" : "ACC"));
const accButtonColor = computed(() => (selectedRow.value?.diAccOleh ? "orange" : "success"));

// --- Header Definisi (Ref & Width Angka) ---
const headers = ref<DataTableHeader[]>([
  { title: "", key: "data-table-expand", width: 50, fixed: true },
  { title: "Nomor", key: "nomor", width: 180, fixed: true },
  { title: "Cabang", key: "cabang", width: 100 }, // <-- Tambahkan ini
  { title: "Tanggal", key: "tanggal", width: 120 },
  { title: "Keterangan", key: "keterangan", width: 300 },
  { title: "DiAcc Oleh", key: "diAccOleh", width: 150 },
  { title: "Tgl ACC", key: "tglAcc", width: 150 },
  { title: "Closing", key: "closing", align: "center", width: 100 },
]);

const detailHeaders = [
  { title: "Kode", key: "kode", width: "150px" },
  { title: "Nama Barang", key: "nama", width: "250px" },
  { title: "Ukuran", key: "ukuran", width: "100px" },
  { title: "Stok Sistem", key: "stok", align: "end", width: "100px" },
  { title: "Stok Fisik", key: "jumlah", align: "end", width: "100px" },
  { title: "Selisih", key: "selisih", align: "end", width: "100px" },
  { title: "Nominal", key: "nominal", align: "end", width: "120px" },
  { title: "Keterangan", key: "keterangan", width: "200px" },
] as const;

// --- Logic Resize Column ---
const resizingColumn = ref<DataTableHeader | null>(null);
const startX = ref(0);
const startWidth = ref(0);

interface FixedColumnLike {
  key?: string;
  fixed?: boolean | string;
  fixedOffset?: number;
  width?: string | number;
}

// Style sticky untuk <th> kolom freeze pada slot #headers custom.
const fixedHeaderStyle = (cols: FixedColumnLike[], key: string): Record<string, string> => {
  const col = cols.find((c) => c.key === key);
  if (!col?.fixed) return {};

  let left = col.fixedOffset;
  if (typeof left !== "number") {
    left = 0;
    for (const c of cols) {
      if (c.key === key) break;
      if (c.fixed) left += Number(c.width) || 0;
    }
  }

  return { position: "sticky", left: `${left}px`, zIndex: "4" };
};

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
const handleRowClick = (_event: Event, { item }: { item: KoreksiStokHeader }) => {
  selected.value = [item];
};

// --- Methods ---
let fetchSeq = 0;

const fetchMasterData = async () => {
  const seq = ++fetchSeq;
  loading.value = true;
  selected.value = [];
  expanded.value = [];
  try {
    const response = await api.get<KoreksiStokHeader[]>("/koreksi-stok", { params: filters });
    if (seq !== fetchSeq) return; // response lama, abaikan

    masterData.value = response.data;
    details.value = {}; // cache detail bisa basi setelah refresh / ACC
  } catch (error: unknown) {
    if (seq !== fetchSeq) return;
    if (error instanceof AxiosError) {
      toast.error(error.response?.data?.message || "Gagal mengambil data.");
    } else {
      toast.error("Gagal mengambil data.");
    }
  } finally {
    if (seq === fetchSeq) loading.value = false;
  }
};

const loadDetails = async (newlyExpandedItems: { nomor: string }[]) => {
  const itemToLoad = newlyExpandedItems.find(
    (item) => !details.value[item.nomor] && !loadingDetails.value.has(item.nomor)
  );
  if (!itemToLoad) return;
  const nomorToLoad = itemToLoad.nomor;

  loadingDetails.value.add(nomorToLoad);
  try {
    const response = await api.get<KoreksiStokDetail[]>(`/koreksi-stok/details/${nomorToLoad}`);
    details.value[nomorToLoad] = response.data;
  } catch (error: unknown) {
    if (axios.isAxiosError(error)) {
      toast.error(error.response?.data?.message || `Gagal memuat detail untuk ${nomorToLoad}`);
    } else {
      toast.error(`Gagal memuat detail untuk ${nomorToLoad}`);
    }
  } finally {
    loadingDetails.value.delete(nomorToLoad);
  }
};
const showConfirmation = (title: string, text: string, onConfirm: () => void) => {
  dialogConfirm.title = title;
  dialogConfirm.text = text;
  dialogConfirm.onConfirm = onConfirm;
  dialogConfirm.show = true;
};

const handleNew = () => router.push({ name: "KoreksiStokCreate" });
const handleEdit = () => {
  if (!canEdit.value) return;
  router.push({ name: "KoreksiStokEdit", params: { nomor: selectedRow.value?.nomor } });
};

const handleDelete = () => {
  if (!canDelete.value || !selectedRow.value) return;

  showConfirmation(
    "Konfirmasi Hapus",
    `Yakin ingin menghapus dokumen ${selectedRow.value.nomor}?`,
    async () => {
      try {
        const response = await api.delete<{ message: string }>(
          `/koreksi-stok/${selectedRow.value?.nomor}`
        );
        toast.success(response.data.message);
        fetchMasterData();
      } catch (error: unknown) {
        if (axios.isAxiosError(error)) {
          toast.error(error.response?.data?.message || "Gagal menghapus data.");
        } else {
          toast.error("Gagal menghapus data.");
        }
      }
    }
  );
};

const handleAcc = () => {
  if (!canAcc.value || !selectedRow.value) return;
  const isApproved = !!selectedRow.value.diAccOleh;
  const actionText = isApproved ? "membatalkan ACC" : "menyetujui (ACC)";

  showConfirmation(
    `Konfirmasi ${isApproved ? "Batal ACC" : "ACC"}`,
    `Yakin ingin ${actionText} dokumen ${selectedRow.value.nomor}?`,
    async () => {
      try {
        const response = await api.post<{ message: string }>(
          `/koreksi-stok/toggle-approval/${selectedRow.value?.nomor}`
        );
        toast.success(response.data.message);
        fetchMasterData();
      } catch (error: unknown) {
        if (axios.isAxiosError(error)) {
          toast.error(error.response?.data?.message || "Gagal memproses permintaan.");
        } else {
          toast.error("Gagal memproses permintaan.");
        }
      }
    }
  );
};

const handlePrint = () => {
  if (!isSingleSelected.value || !selectedRow.value) return;
  const url = router.resolve({
    name: "KoreksiStokPrint",
    params: { nomor: selectedRow.value.nomor },
  }).href;
  window.open(url, "_blank");
};

// Helper Format Tanggal Indonesia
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

// --- 2. Fungsi Export Data ---
const exportData = async (type: "header" | "detail") => {
  // === EXPORT HEADER ===
  if (type === "header") {
    const currentList = masterData.value;

    if (currentList.length === 0) {
      toast.warning("Tidak ada data header untuk diekspor.");
      return;
    }

    try {
      // Kolom sama dengan yang tampil di halaman
      const rows = currentList.map((item) => ({
        Nomor: item.nomor,
        Cabang: String(item.cabang ?? ""),
        Tanggal: item.tanggal ? formatDateIndo(item.tanggal) : "",
        Keterangan: item.keterangan ?? "",
        "DiAcc Oleh": item.diAccOleh ?? "",
        // Sudah berformat dd-MM-yyyy HH:mm:ss dari server; jangan di-parse ulang
        "Tgl ACC": item.tglAcc ?? "",
        Closing: item.closing === "Y" ? "Ya" : "Tidak",
      }));

      const worksheet = XLSX.utils.json_to_sheet(rows);
      worksheet["!cols"] = Object.keys(rows[0]).map((h) => ({ wch: Math.max(h.length + 5, 16) }));

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Koreksi Stok Header");
      XLSX.writeFile(
        workbook,
        `Export_KoreksiStok_Header_${filters.startDate}_${filters.endDate}.xlsx`
      );
      toast.success(`File Header berhasil dibuat (${rows.length} dokumen).`);
    } catch (error) {
      console.error(error);
      toast.error("Gagal membuat file Excel.");
    }

    // === EXPORT DETAIL ===
  } else {
    const loadingToastId = toast.info("Mengambil data detail dari server...", { timeout: false });

    try {
      const response = await api.get<KoreksiExportRow[]>("/koreksi-stok/export-details", {
        params: filters,
        timeout: 180000, // data besar bisa lama
      });

      const exportRows = response.data;

      if (exportRows.length === 0) {
        toast.warning("Tidak ada data detail untuk diekspor pada filter ini.");
        return;
      }

      const formattedDetail = exportRows.map((row) => ({
        ...row,
        Tanggal: row.Tanggal ? formatDateIndo(row.Tanggal) : "",
      }));

      // Setup Layout Excel
      const title = "LAPORAN DETAIL KOREKSI STOK";
      const dateRange = `Periode : ${formatDateIndo(filters.startDate)} s/d ${formatDateIndo(
        filters.endDate
      )}`;
      const tableHeaders = Object.keys(formattedDetail[0]);
      const tableData = formattedDetail.map((row) => Object.values(row as Record<string, unknown>));
      const excelData = [[title], [dateRange], [], tableHeaders, ...tableData];

      const worksheet = XLSX.utils.aoa_to_sheet(excelData);
      worksheet["!merges"] = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: tableHeaders.length - 1 } },
        { s: { r: 1, c: 0 }, e: { r: 1, c: tableHeaders.length - 1 } },
      ];
      worksheet["!cols"] = tableHeaders.map((header) => ({ wch: header.length + 5 }));

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Koreksi Stok Detail");
      XLSX.writeFile(
        workbook,
        `Export_KoreksiStok_Detail_${filters.startDate}_${filters.endDate}.xlsx`
      );

      const jmlDokumen = new Set(exportRows.map((r) => String(r["Nomor Koreksi"] ?? ""))).size;
      toast.success(
        `File Detail berhasil dibuat (${jmlDokumen} dokumen, ${exportRows.length} baris).`
      );
    } catch (error) {
      let message = "Gagal mengekspor data detail.";
      if (error instanceof Error) message = error.message;
      toast.error(message);
    } finally {
      toast.dismiss(loadingToastId);
    }
  }
};

const getRowTextColor = (item: KoreksiStokHeader) => {
  if (!item.diAccOleh) return "text-red font-weight-bold";
  return "";
};

onMounted(fetchMasterData);
watch(filters, fetchMasterData, { deep: true });
</script>

<template>
  <PageLayout title="Browse Koreksi Stok" icon="mdi-file-check-outline">
    <template #header-actions>
      <v-btn
        v-if="authStore.can(MENU_ID, 'insert')"
        size="small"
        class="btn-primary-red"
        variant="flat"
        prepend-icon="mdi-plus"
        @click="handleNew"
        >Baru</v-btn
      >
      <v-btn
        v-if="authStore.can(MENU_ID, 'edit')"
        size="small"
        variant="tonal"
        class="btn-header-action"
        prepend-icon="mdi-pencil"
        @click="handleEdit"
        :disabled="!canEdit"
        >Ubah</v-btn
      >
      <v-btn
        v-if="authStore.can(MENU_ID, 'delete')"
        size="small"
        prepend-icon="mdi-delete"
        color="error"
        @click="handleDelete"
        :disabled="!canDelete"
        >Hapus</v-btn
      >

      <v-btn v-if="canAcc" size="small" :color="accButtonColor" @click="handleAcc">
        {{ accButtonText }}
      </v-btn>

      <v-btn
        v-if="authStore.can(MENU_ID, 'view')"
        size="small"
        variant="tonal"
        class="btn-header-action"
        :disabled="!isSingleSelected"
        prepend-icon="mdi-printer"
        @click="handlePrint"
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
          <v-list-item @click="exportData('header')">
            <v-list-item-title>Export Header</v-list-item-title>
          </v-list-item>
          <v-list-item @click="exportData('detail')">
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
        <v-checkbox-btn
          v-model="filters.belumAccSaja"
          label="Tampilkan yang belum Acc saja"
          color="red-darken-4"
          class="ms-4"
        />
        <v-spacer />
        <div class="d-flex align-center ga-2 text-caption">
          <v-icon color="red" icon="mdi-square-rounded" size="small"></v-icon> Belum di-ACC
        </div>
        <v-btn @click="fetchMasterData" icon="mdi-refresh" variant="text" size="small" />
      </div>

      <div class="table-container">
        <AppDataTable
          v-model="selected"
          v-model:expanded="expanded"
          :headers="headers"
          :items="masterData"
          :loading="loading"
          item-value="nomor"
          density="compact"
          class="desktop-table header-browse-blue"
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
              <template v-if="header.key === 'tanggal'">
                {{ item.tanggal ? format(parseISO(item.tanggal), "dd/MM/yyyy") : "" }}
              </template>
              <template v-else-if="header.key === 'closing'">
                <v-chip v-if="item.closing === 'Y'" size="x-small" color="success">YA</v-chip>
              </template>
              <template v-else-if="header.key === 'cabang'">
                <div class="text-caption font-weight-bold text-red-darken-4">
                  {{ item.cabang }}
                </div>
              </template>
              <template v-else>
                {{ item[header.key] }}
              </template>
            </td>
          </template>

          <template #expanded-row="{ columns, item }">
            <tr>
              <td :colspan="columns.length" class="pa-0">
                <div class="detail-container">
                  <div class="detail-table-wrapper">
                    <div
                      v-if="loadingDetails.has(item.nomor)"
                      class="text-center pa-4 text-caption"
                    >
                      Memuat detail...
                    </div>
                    <v-data-table
                      v-else
                      :headers="detailHeaders"
                      :items="details[item.nomor]"
                      density="compact"
                      class="detail-table"
                      :items-per-page="-1"
                      hide-default-footer
                    >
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

    <v-dialog v-model="dialogConfirm.show" max-width="400px" persistent>
      <v-card>
        <v-card-title class="text-h6 font-weight-bold">{{ dialogConfirm.title }}</v-card-title>
        <v-card-text>{{ dialogConfirm.text }}</v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn text @click="dialogConfirm.show = false">Batal</v-btn>
          <v-btn
            color="red-darken-4"
            variant="tonal"
            @click="
              dialogConfirm.onConfirm();
              dialogConfirm.show = false;
            "
          >
            Ya, Lanjutkan
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </PageLayout>
</template>

<style scoped>
/* --- Layout Full Height --- */
.browse-content {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 64px - 32px);
  overflow: hidden;
}

.filter-section {
  flex-shrink: 0;
  padding: 8px;
  display: flex;
  align-items: center;
  gap: 12px;

  border-bottom: 2px solid rgba(183, 28, 28, 0.15);
  background: linear-gradient(180deg, rgba(183, 28, 28, 0.03) 0%, rgb(var(--v-theme-surface)) 100%);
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

.desktop-table :deep(table) {
  width: max-content;
  min-width: 100%;
}

/* --- Header Resize --- */
.resizable-header {
  position: relative;
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
  box-shadow: 0 2px 6px rgba(183, 28, 28, 0.35);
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

.resizable-header .header-content span,
.resizable-header .v-icon {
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
  border-right: 2px solid #ffd54f !important;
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
  max-width: 1200px; /* total lebar kolom detail ±1120px */

  background-color: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  border-left: 3px solid #b71c1c;
  border-radius: 4px;
  overflow: hidden;
}

.detail-table :deep(thead tr th) {
  background: linear-gradient(
    135deg,
    rgba(183, 28, 28, 0.85) 0%,
    rgba(142, 0, 0, 0.85) 100%
  ) !important;
  color: #ffffff !important;
}

/* Pewarnaan Baris */
:deep(td.text-red) {
  color: rgb(var(--v-theme-error)) !important;
}

/* ══════════════ TOMBOL HEADER TEMA MERAH ══════════════ */
.btn-primary-red {
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
}
.btn-primary-red:hover {
  filter: brightness(1.08);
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

/* ══════════════ ROW STRIPE / HOVER MERAH ══════════════ */
/* Overlay background-image supaya sel freeze tetap solid dan teks tidak tembus */
.desktop-table :deep(tbody tr:nth-child(even) > td) {
  background-image: linear-gradient(rgba(183, 28, 28, 0.02), rgba(183, 28, 28, 0.02));
}
.desktop-table :deep(tbody tr:hover > td) {
  background-image: linear-gradient(rgba(183, 28, 28, 0.06), rgba(183, 28, 28, 0.06));
}
.desktop-table :deep(tbody td.v-data-table-column--fixed),
.desktop-table :deep(tbody td[style*="sticky"]) {
  background-color: rgb(var(--v-theme-surface));
}

/* ══════════════ PAGINATION FOOTER MERAH ══════════════ */
.desktop-table :deep(.v-data-table-footer) {
  padding: 8px 16px !important;
  border-top: 2px solid rgba(183, 28, 28, 0.15);
  background: linear-gradient(180deg, rgba(183, 28, 28, 0.03) 0%, transparent 100%);
}
.desktop-table :deep(.v-data-table-footer__items-per-page .v-field) {
  border-radius: 8px;
  background-color: rgba(183, 28, 28, 0.05);
}
.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon) {
  background-color: rgba(183, 28, 28, 0.06);
  border-radius: 8px !important;
  min-width: 32px !important;
  width: 32px;
  height: 32px;
}
.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon .v-icon) {
  color: #b71c1c;
}
.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon:not(.v-btn--disabled):hover) {
  background-color: #b71c1c;
}
.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon:not(.v-btn--disabled):hover .v-icon) {
  color: #ffffff !important;
}
.desktop-table :deep(.v-pagination .v-btn--active) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
}
</style>
