<script setup lang="ts">
import { ref, reactive, computed, onMounted, watch } from "vue";
import { useToast } from "vue-toastification";
import axios from "axios";
import { format, startOfMonth, differenceInCalendarDays, parseISO, isValid } from "date-fns";
import { useAuthStore } from "@/stores/authStore";
import api from "@/services/api";
import PageLayout from "@/components/PageLayout.vue";
import { formatRupiah } from "@/utils/formatRupiah";

// --- TYPES ---
type KelompokKey = "JASA_SO" | "JASA_DESIGN" | "SECONDARY";

interface CabangOption {
  kode: string;
  nama: string;
}

interface RekapRow {
  kode: string;
  label: string;
  jmlInvoice: number;
  qty: number;
  nilai: number;
  persen: number;
}

interface KelompokRekap {
  rows: RekapRow[];
  total: { jmlInvoice: number; nilai: number; persenOmset?: number };
}

interface RekapResponse {
  periode: { startDate: string; endDate: string };
  cabang: string;
  jasaSo: KelompokRekap;
  jasaDesign: KelompokRekap;
  secondary: KelompokRekap;
  totalNilaiJasa: number;
  totalOmset?: number;
  persenJasaDariOmset?: number;
  persenSecondaryDariOmset?: number;
}

interface DetailRow {
  tanggal: string;
  invoice: string;
  cabang: string;
  kodeCustomer: string;
  customer: string | null;
  kelompok: KelompokKey;
  jenis_kode: string;
  label: string;
  kode: string;
  qty: number;
  harga: number;
  diskon: number;
  nilai: number;
}

interface DetailResponse {
  truncated: boolean;
  maxRows: number;
  rows: DetailRow[];
}

interface SectionView {
  key: KelompokKey;
  title: string;
  data: KelompokRekap;
}

interface TableHeader {
  title: string;
  key: string;
  align?: "start" | "center" | "end";
  width?: number;
  sortable?: boolean;
}

// --- INIT ---
const MENU_ID = "708";
const MAX_RANGE_DAYS = 366;
const toast = useToast();
const authStore = useAuthStore();
const CABKAOS = authStore.user?.cabang || "KDC";
const isPusat = CABKAOS === "KDC";

const hasViewPermission = computed(() => authStore.can(MENU_ID, "view"));

// --- STATE ---
const cabangList = ref<CabangOption[]>([]);
const rekap = ref<RekapResponse | null>(null);
const isLoading = ref(false);
let rekapRequestId = 0;

const filters = reactive({
  startDate: format(startOfMonth(new Date()), "yyyy-MM-dd"),
  endDate: format(new Date(), "yyyy-MM-dd"),
  cabang: isPusat ? "ALL" : CABKAOS,
});

// Drilldown
const detailDialog = ref(false);
const detailTitle = ref("");
const detailRows = ref<DetailRow[]>([]);
const detailTruncated = ref(false);
const detailMaxRows = ref(0);
const isLoadingDetail = ref(false);
const detailQuery = ref<{ kelompok: KelompokKey; jenis?: string } | null>(null);
let detailRequestId = 0;

// --- COMPUTED ---
const sections = computed<SectionView[]>(() => {
  if (!rekap.value) return [];
  return [
    { key: "JASA_SO", title: "Jasa SO", data: rekap.value.jasaSo },
    { key: "JASA_DESIGN", title: "Jasa Design", data: rekap.value.jasaDesign },
    { key: "SECONDARY", title: "Secondary Product", data: rekap.value.secondary },
  ];
});

const showCabangColumn = computed(() => filters.cabang === "ALL");

const detailHeaders = computed<TableHeader[]>(() => [
  { title: "Tanggal", key: "tanggal", width: 100 },
  { title: "Invoice", key: "invoice", width: 150 },
  ...(showCabangColumn.value ? [{ title: "Cabang", key: "cabang", width: 70 }] : []),
  { title: "Customer", key: "customer", width: 200 },
  { title: "Kode", key: "kode", width: 140 },
  { title: "Jenis", key: "label", width: 130 },
  { title: "Qty", key: "qty", align: "end" as const, width: 80 },
  { title: "Harga", key: "harga", align: "end" as const, width: 110 },
  { title: "Diskon", key: "diskon", align: "end" as const, width: 100 },
  { title: "Value", key: "nilai", align: "end" as const, width: 120 },
]);

const detailTotal = computed(() => detailRows.value.reduce((sum, r) => sum + r.nilai, 0));

// --- HELPERS ---
const formatQty = (n: number): string => n.toLocaleString("id-ID");

const formatTanggal = (iso: string): string => format(parseISO(iso), "dd/MM/yyyy");

const errorMessage = (error: unknown, fallback: string): string =>
  axios.isAxiosError(error)
    ? (error.response?.data as { message?: string } | undefined)?.message ?? fallback
    : fallback;

// Cegah request saat tanggal belum lengkap/tidak valid (mis. user masih mengetik).
const periodeError = (): string | null => {
  const start = parseISO(filters.startDate);
  const end = parseISO(filters.endDate);
  if (!isValid(start) || !isValid(end)) return "Periode belum lengkap.";
  if (end < start) return "Tanggal akhir tidak boleh sebelum tanggal awal.";
  if (differenceInCalendarDays(end, start) + 1 > MAX_RANGE_DAYS) {
    return `Periode maksimal ${MAX_RANGE_DAYS} hari.`;
  }
  return null;
};

// --- API ---
const fetchCabangOptions = async () => {
  try {
    const response = await api.get<CabangOption[]>("/laporan-penjualan-jasa/cabang/options");
    cabangList.value = response.data;
  } catch (error: unknown) {
    toast.error(errorMessage(error, "Gagal memuat data cabang."));
  }
};

const fetchRekap = async () => {
  const err = periodeError();
  if (err) {
    if (err !== "Periode belum lengkap.") toast.warning(err);
    return;
  }
  const requestId = ++rekapRequestId;
  isLoading.value = true;
  try {
    const response = await api.get<RekapResponse>("/laporan-penjualan-jasa/rekap", {
      params: { ...filters },
    });
    if (requestId === rekapRequestId) rekap.value = response.data;
  } catch (error: unknown) {
    if (requestId === rekapRequestId) {
      toast.error(errorMessage(error, "Gagal memuat laporan."));
    }
  } finally {
    if (requestId === rekapRequestId) isLoading.value = false;
  }
};

const openDetail = async (kelompok: KelompokKey, title: string, jenis?: string) => {
  detailTitle.value = title;
  detailQuery.value = { kelompok, jenis };
  detailRows.value = [];
  detailTruncated.value = false;
  detailDialog.value = true;
  isLoadingDetail.value = true;
  const requestId = ++detailRequestId;
  try {
    const response = await api.get<DetailResponse>("/laporan-penjualan-jasa/detail", {
      params: { ...filters, kelompok, jenis },
    });
    if (requestId !== detailRequestId) return;
    detailRows.value = response.data.rows;
    detailTruncated.value = response.data.truncated;
    detailMaxRows.value = response.data.maxRows;
  } catch (error: unknown) {
    if (requestId === detailRequestId) {
      toast.error(errorMessage(error, "Gagal memuat detail."));
      detailDialog.value = false;
    }
  } finally {
    if (requestId === detailRequestId) isLoadingDetail.value = false;
  }
};

const closeDetail = () => {
  detailRequestId++;
  detailDialog.value = false;
};

// --- EXPORT ---
type ExcelCellValue = string | number;
type ExcelFormat = "rupiah" | "number" | "text";

interface ExportCol {
  header: string;
  width: number;
  align: "left" | "right" | "center";
  format: ExcelFormat;
}

const downloadWorkbook = async (
  sheetName: string,
  cols: ExportCol[],
  rows: ExcelCellValue[][],
  totalRow: ExcelCellValue[] | null,
  fileName: string
) => {
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  sheet.columns = cols.map((c) => ({ width: c.width }));

  const border = {
    top: { style: "thin" as const },
    left: { style: "thin" as const },
    bottom: { style: "thin" as const },
    right: { style: "thin" as const },
  };

  const headerRow = sheet.addRow(cols.map((c) => c.header));
  headerRow.height = 22;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FF0D47A1" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE3F2FD" } };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.border = border;
  });

  const styleRow = (values: ExcelCellValue[], bold: boolean) => {
    const row = sheet.addRow(values);
    row.eachCell({ includeEmpty: true }, (cell, colNum) => {
      const col = cols[colNum - 1];
      cell.border = border;
      cell.alignment = { horizontal: col?.align ?? "left", vertical: "middle" };
      if (col && col.format !== "text") cell.numFmt = "#,##0";
      if (bold) {
        cell.font = { bold: true };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF5F5F5" } };
      }
    });
  };

  rows.forEach((r) => styleRow(r, false));
  if (totalRow) styleRow(totalRow, true);

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
};

const exportRekap = async () => {
  if (!rekap.value) return toast.warning("Tidak ada data untuk diekspor.");
  try {
    const cols: ExportCol[] = [
      { header: "Kelompok", width: 22, align: "left", format: "text" },
      { header: "Jenis", width: 26, align: "left", format: "text" },
      { header: "Jml Invoice", width: 14, align: "right", format: "number" },
      { header: "Qty", width: 14, align: "right", format: "number" },
      { header: "Value", width: 20, align: "right", format: "rupiah" },
      { header: "% Value", width: 10, align: "right", format: "text" },
    ];
    const rows: ExcelCellValue[][] = [];
    sections.value.forEach((s) => {
      s.data.rows.forEach((r) =>
        rows.push([s.title, r.label, r.jmlInvoice, r.qty, r.nilai, `${r.persen}%`])
      );
      rows.push([
        `Subtotal ${s.title}`,
        "",
        s.data.total.jmlInvoice,
        "",
        s.data.total.nilai,
        `${s.data.total.persenOmset}% (dari omset)`,
      ]);
    });
    rows.push([
      "TOTAL JASA (SO + Design)",
      "",
      "",
      "",
      rekap.value.totalNilaiJasa,
      `${rekap.value.persenJasaDariOmset ?? 0}% (dari omset)`,
    ]);
    await downloadWorkbook(
      "Rekap",
      cols,
      rows,
      ["TOTAL PENJUALAN (OMSET)", "", "", "", rekap.value.totalOmset ?? 0, "100%"],
      `PenjualanJasa_${filters.cabang}_${filters.startDate}_${filters.endDate}.xlsx`
    );
    toast.success("Data berhasil diekspor.");
  } catch (error: unknown) {
    console.error(error);
    toast.error("Gagal mengekspor data.");
  }
};

const exportDetail = async () => {
  if (!detailRows.value.length) return toast.warning("Tidak ada data untuk diekspor.");
  try {
    const cols: ExportCol[] = [
      { header: "Tanggal", width: 12, align: "center", format: "text" },
      { header: "Invoice", width: 20, align: "left", format: "text" },
      { header: "Cabang", width: 9, align: "center", format: "text" },
      { header: "Customer", width: 32, align: "left", format: "text" },
      { header: "Kode", width: 20, align: "left", format: "text" },
      { header: "Jenis", width: 20, align: "left", format: "text" },
      { header: "Qty", width: 10, align: "right", format: "number" },
      { header: "Harga", width: 14, align: "right", format: "rupiah" },
      { header: "Diskon", width: 14, align: "right", format: "rupiah" },
      { header: "Value", width: 16, align: "right", format: "rupiah" },
    ];
    const rows: ExcelCellValue[][] = detailRows.value.map((r) => [
      formatTanggal(r.tanggal),
      r.invoice,
      r.cabang,
      r.customer ?? r.kodeCustomer,
      r.kode,
      r.label,
      r.qty,
      r.harga,
      r.diskon,
      r.nilai,
    ]);
    await downloadWorkbook(
      "Detail",
      cols,
      rows,
      ["TOTAL", "", "", "", "", "", "", "", "", detailTotal.value],
      `DetailPenjualanJasa_${detailQuery.value?.kelompok ?? ""}_${filters.startDate}_${
        filters.endDate
      }.xlsx`
    );
    toast.success("Data berhasil diekspor.");
  } catch (error: unknown) {
    console.error(error);
    toast.error("Gagal mengekspor data.");
  }
};

// --- LIFECYCLE ---
onMounted(() => {
  if (!hasViewPermission.value) return;
  fetchCabangOptions();
  fetchRekap();
});

watch(() => [filters.startDate, filters.endDate, filters.cabang], fetchRekap);
</script>

<template>
  <PageLayout title="Laporan Penjualan Jasa & Secondary Product" icon="mdi-chart-box-outline">
    <template #header-actions>
      <v-btn
        size="small"
        class="btn-header-action"
        prepend-icon="mdi-file-excel"
        :disabled="!rekap"
        @click="exportRekap"
      >
        Export
      </v-btn>
    </template>

    <div v-if="!hasViewPermission" class="state-container">
      <v-icon size="64" class="mb-4">mdi-lock-outline</v-icon>
      <h3 class="text-h6">Akses Ditolak</h3>
    </div>

    <div v-else class="browse-content">
      <div class="filter-section">
        <v-label class="filter-label">Periode:</v-label>
        <v-text-field
          v-model="filters.startDate"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field"
          style="width: 150px"
        />
        <v-label class="filter-label">s/d</v-label>
        <v-text-field
          v-model="filters.endDate"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field"
          style="width: 150px"
        />
        <v-select
          v-model="filters.cabang"
          :items="cabangList"
          item-title="nama"
          item-value="kode"
          label="Cabang"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field"
          style="width: 200px"
          :readonly="!isPusat"
        />
        <v-spacer />
        <v-btn
          icon="mdi-refresh"
          variant="text"
          size="small"
          :loading="isLoading"
          title="Refresh"
          @click="fetchRekap"
        />
      </div>

      <div class="report-body">
        <v-progress-linear v-if="isLoading" indeterminate color="primary" height="2" />

        <div v-if="rekap" class="summary-strip">
          <div class="summary-item">
            <span class="summary-label">Total penjualan (omset)</span>
            <span class="summary-value">{{ formatRupiah(rekap.totalOmset ?? 0) }}</span>
          </div>
          <div class="summary-item">
            <span class="summary-label">Value jasa (SO + design)</span>
            <div class="d-flex align-baseline ga-2">
              <span class="summary-value">{{ formatRupiah(rekap.totalNilaiJasa) }}</span>
              <span class="summary-pct">
                {{ (rekap.persenJasaDariOmset ?? 0).toLocaleString("id-ID") }}% dari omset
              </span>
            </div>
          </div>
          <div class="summary-item">
            <span class="summary-label">Value secondary product</span>
            <div class="d-flex align-baseline ga-2">
              <span class="summary-value">{{ formatRupiah(rekap.secondary.total.nilai) }}</span>
              <span class="summary-pct">
                {{ (rekap.persenSecondaryDariOmset ?? 0).toLocaleString("id-ID") }}% dari omset
              </span>
            </div>
          </div>
          <div class="summary-note">
            Value = Qty x (Harga - Diskon baris), belum termasuk diskon header dan PPN. % baris
            dihitung terhadap subtotal kelompok; % total dihitung terhadap total omset.
          </div>
        </div>

        <div class="section-grid">
          <div v-for="section in sections" :key="section.key" class="section-panel">
            <div class="panel-head">
              <div class="d-flex align-center ga-2">
                <span class="panel-title">{{ section.title }}</span>
                <span class="panel-omset-badge">
                  {{ (section.data.total.persenOmset ?? 0).toLocaleString("id-ID") }}% dari omset
                </span>
              </div>
              <v-btn
                size="x-small"
                class="btn-header-action"
                @click="openDetail(section.key, section.title)"
              >
                Lihat semua
              </v-btn>
            </div>

            <v-table density="compact" class="rekap-table">
              <thead>
                <tr>
                  <th>Jenis</th>
                  <th class="text-end">Invoice</th>
                  <th class="text-end">Qty</th>
                  <th class="text-end">Value</th>
                  <th class="text-end">%</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in section.data.rows"
                  :key="row.kode"
                  class="rekap-row"
                  :class="{ 'row-empty': row.jmlInvoice === 0 }"
                  @click="
                    row.jmlInvoice > 0 &&
                      openDetail(section.key, `${section.title} - ${row.label}`, row.kode)
                  "
                >
                  <td class="nowrap">{{ row.label }}</td>
                  <td class="text-end">{{ formatQty(row.jmlInvoice) }}</td>
                  <td class="text-end">{{ formatQty(row.qty) }}</td>
                  <td class="text-end">{{ formatRupiah(row.nilai) }}</td>
                  <td class="text-end">{{ row.persen.toLocaleString("id-ID") }}%</td>
                </tr>
              </tbody>
              <tfoot>
                <tr class="total-row">
                  <td>Total</td>
                  <td class="text-end">{{ formatQty(section.data.total.jmlInvoice) }}</td>
                  <td>&nbsp;</td>
                  <td class="text-end">{{ formatRupiah(section.data.total.nilai) }}</td>
                  <td class="text-end" title="Kontribusi terhadap total omset">
                    {{ (section.data.total.persenOmset ?? 0).toLocaleString("id-ID") }}%
                  </td>
                </tr>
              </tfoot>
            </v-table>
          </div>
        </div>
      </div>
    </div>

    <v-dialog v-model="detailDialog" max-width="1200" scrollable @after-leave="closeDetail">
      <v-card class="dialog-card">
        <v-toolbar density="compact" class="dialog-toolbar">
          <v-toolbar-title class="detail-title">{{ detailTitle }}</v-toolbar-title>
          <v-btn
            icon="mdi-file-excel"
            size="small"
            :disabled="!detailRows.length"
            title="Export detail"
            @click="exportDetail"
          />
          <v-btn icon="mdi-close" size="small" title="Tutup" @click="closeDetail" />
        </v-toolbar>

        <v-alert
          v-if="detailTruncated"
          type="warning"
          density="compact"
          variant="tonal"
          class="ma-2 detail-alert"
        >
          Data dibatasi {{ formatQty(detailMaxRows) }} baris pertama. Persempit periode atau pilih
          satu jenis untuk melihat semuanya.
        </v-alert>

        <v-card-text class="pa-0">
          <v-data-table
            :headers="detailHeaders"
            :items="detailRows"
            :loading="isLoadingDetail"
            density="compact"
            fixed-header
            height="62vh"
            :items-per-page="-1"
            class="detail-table"
          >
            <template #[`item.tanggal`]="{ item }">{{ formatTanggal(item.tanggal) }}</template>
            <template #[`item.customer`]="{ item }">{{
              item.customer ?? item.kodeCustomer
            }}</template>
            <template #[`item.qty`]="{ item }">{{ formatQty(item.qty) }}</template>
            <template #[`item.harga`]="{ item }">{{ formatRupiah(item.harga) }}</template>
            <template #[`item.diskon`]="{ item }">{{ formatRupiah(item.diskon) }}</template>
            <template #[`item.nilai`]="{ item }">{{ formatRupiah(item.nilai) }}</template>
            <template #bottom>
              <div class="detail-footer">
                <span>{{ formatQty(detailRows.length) }} baris</span>
                <span class="font-weight-bold">Total value: {{ formatRupiah(detailTotal) }}</span>
              </div>
            </template>
          </v-data-table>
        </v-card-text>
      </v-card>
    </v-dialog>
  </PageLayout>
</template>

<style scoped>
/* Tema merah lokal (DESIGN.md 10.3) */
.browse-content,
.dialog-card {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;
}

/* Layout full height, tanpa scroll halaman pada layar lebar */
.browse-content {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 64px - 32px);
  overflow: hidden;
  font-size: 11px;
}

.filter-section {
  flex-shrink: 0;
  padding: 8px 12px;
  display: flex;
  align-items: center;
  gap: 10px;
  background-color: rgba(183, 28, 28, 0.03);
  border-bottom: 1px solid rgba(183, 28, 28, 0.15);
}

.filter-label {
  font-size: 12px;
  opacity: 1;
}

.filter-field {
  flex: none;
}

.filter-field :deep(.v-field) {
  --v-field-border-radius: 8px;
  font-size: 11px;
  border-radius: 8px !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
  box-shadow: none !important;
}

.filter-field :deep(.v-field__outline) {
  color: #b71c1c;
  --v-field-border-opacity: 0.3;
}

.filter-field :deep(.v-field--focused .v-field__outline) {
  --v-field-border-opacity: 1;
}

/* Tombol sekunder tonal merah */
.btn-header-action {
  background-color: rgba(183, 28, 28, 0.08) !important;
  color: #b71c1c !important;
  border: 1px solid rgba(183, 28, 28, 0.25);
  font-weight: 700;
  box-shadow: none !important;
}

.btn-header-action:hover {
  background-color: rgba(183, 28, 28, 0.14) !important;
}

.btn-header-action.v-btn--disabled {
  opacity: 0.4;
}

.btn-header-action:focus-visible {
  outline: 2px solid #b71c1c;
  outline-offset: 2px;
}

/* Isi laporan */
.report-body {
  flex-grow: 1;
  min-height: 0;
  overflow-y: auto; /* hanya cadangan untuk layar sempit */
  padding: 8px 12px 12px;
}

.summary-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 8px 40px;
  padding: 4px 2px 10px;
}

.summary-item {
  display: flex;
  flex-direction: column;
}

.summary-label {
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

.summary-value {
  font-size: 18px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: rgb(var(--v-theme-on-surface));
}

.summary-note {
  flex: 1 1 320px;
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

/* Tiga panel berdampingan; turun ke 2 lalu 1 kolom bila sempit */
.section-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  align-items: start;
}

@media (max-width: 1400px) {
  .section-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 900px) {
  .section-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

.section-panel {
  border: 1px solid rgba(183, 28, 28, 0.15);
  border-radius: 10px;
  overflow: hidden;
  background-color: rgb(var(--v-theme-surface));
}

.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
  border-bottom: 1px solid rgba(183, 28, 28, 0.15);
}

.panel-title {
  font-size: 12px;
  font-weight: 700;
  color: #b71c1c;
}

/* Tabel rekap */
.rekap-table {
  background-color: transparent;
}

.rekap-table :deep(thead tr th) {
  background-color: #b71c1c !important;
  color: #fff !important;
  border-bottom: 2px solid #8e0000 !important;
  font-size: 11px !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  height: 36px !important;
  padding: 0 8px !important;
  white-space: nowrap;
}

.rekap-table :deep(tbody tr td),
.rekap-table :deep(tfoot tr td) {
  font-size: 11px !important;
  height: 30px !important;
  padding: 0 8px !important;
  font-variant-numeric: tabular-nums;
  color: rgb(var(--v-theme-on-surface));
}

.rekap-table :deep(tbody tr:nth-child(even)) {
  background-color: rgba(183, 28, 28, 0.025);
}

.rekap-row {
  cursor: pointer;
}

.rekap-table :deep(tbody tr.rekap-row:hover) {
  background-color: rgba(183, 28, 28, 0.07);
}

.rekap-table :deep(tbody tr.row-empty) {
  cursor: default;
  color: rgba(var(--v-theme-on-surface), 0.4);
}

.rekap-table :deep(tbody tr.row-empty td) {
  color: rgba(var(--v-theme-on-surface), 0.4);
}

.rekap-table :deep(tfoot tr.total-row td) {
  font-weight: 700;
  background-color: rgba(183, 28, 28, 0.03);
  border-top: 2px solid rgba(183, 28, 28, 0.25);
}

.nowrap {
  white-space: nowrap;
}

/* Dialog detail */
.dialog-card {
  border-radius: 12px;
  overflow: hidden;
}

.dialog-toolbar {
  background: linear-gradient(90deg, #b71c1c, #8e0000) !important;
  color: #fff !important;
}

.detail-title {
  font-size: 13px;
  font-weight: 700;
}

.detail-alert {
  font-size: 11px;
}

.detail-table :deep(thead tr th) {
  background-color: #b71c1c !important;
  color: #fff !important;
  border-bottom: 2px solid #8e0000 !important;
  font-size: 11px !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  height: 36px !important;
  white-space: nowrap;
}

.detail-table :deep(thead tr th .v-icon) {
  color: #fff !important;
}

.detail-table :deep(tbody tr td) {
  font-size: 11px !important;
  height: 28px !important;
  padding: 0 8px !important;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.detail-table :deep(tbody tr:nth-child(even)) {
  background-color: rgba(183, 28, 28, 0.025);
}

.detail-table :deep(tbody tr:hover) {
  background-color: rgba(183, 28, 28, 0.07);
}

.detail-footer {
  display: flex;
  justify-content: space-between;
  padding: 8px 16px;
  font-size: 11px;
  background-color: rgba(183, 28, 28, 0.03);
  border-top: 1px solid rgba(183, 28, 28, 0.15);
}

.state-container {
  height: 100%;
  display: flex;
  justify-content: center;
  align-items: center;
  flex-direction: column;
}

.summary-pct {
  font-size: 11px;
  font-weight: 700;
  color: #b71c1c;
  background-color: rgba(183, 28, 28, 0.08);
  padding: 2px 6px;
  border-radius: 6px;
  font-variant-numeric: tabular-nums;
}

.panel-omset-badge {
  font-size: 10px;
  font-weight: 700;
  color: #b71c1c;
  background-color: rgba(183, 28, 28, 0.08);
  padding: 1px 6px;
  border-radius: 6px;
  font-variant-numeric: tabular-nums;
}
</style>
