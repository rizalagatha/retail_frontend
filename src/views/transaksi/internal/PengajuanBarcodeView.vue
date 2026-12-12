<script setup lang="ts">
import { ref, reactive, onMounted, computed, watch, nextTick } from "vue";
import { useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import api from "@/services/api";
import { format, subDays, parseISO } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import * as XLSX from "xlsx";
import axios, { AxiosError } from "axios";
import AppDataTable from "@/components/AppDataTable.vue";
import JsBarcode from "jsbarcode";
import { formatRupiah } from "@/utils/formatRupiah";

if (typeof window !== "undefined") {
  (window as Window & { JsBarcode: typeof JsBarcode }).JsBarcode = JsBarcode;
}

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

interface MasterItem {
  nomor: string;
  tanggal: string;
  usr: string;
  approved: string | null;
  tglApproval: string | null;
  closing: "Y" | "N";
}

interface DetailItem {
  kode: string;
  nama: string;
  ukuran: string;
  jumlah: number;
  harga: number;
  barcodeBaru?: string;
}

interface PengajuanExportRow {
  Tanggal?: string | Date;
  [key: string]: unknown;
}

interface DetailData {
  items: DetailItem[];
  stickers: DetailItem[];
}

interface BarcodeItem {
  barcode: string;
  nama: string;
  ukuran: string;
  harga: number;
  jumlah: number;
}

const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();
const MENU_ID = "33";

// --- State ---
const masterData = ref<MasterItem[]>([]);
const details = ref<Record<string, DetailData>>({});
const loading = ref(true);
const loadingDetails = ref(new Set<string>());
const selected = ref<MasterItem[]>([]);
const expanded = ref<MasterItem[]>([]);
const tableKey = ref(0);
const cabangList = ref<{ kode: string; nama: string }[]>([]);
const isPrintDialogVisible = ref(false);
const isPrintLoading = ref(false);
const itemsToPrint = ref<BarcodeItem[]>([]);

const dialogConfirm = reactive({
  show: false,
  title: "",
  text: "",
  onConfirm: () => {},
});

const filters = reactive({
  startDate: format(subDays(new Date(), 30), "yyyy-MM-dd"),
  endDate: format(new Date(), "yyyy-MM-dd"),
  cabang: authStore.user?.cabang || "",
});

// --- Computed ---
const isSingleSelected = computed(() => selected.value.length === 1);
const selectedRow = computed<MasterItem | null>(() =>
  isSingleSelected.value ? selected.value[0] : null
);

const canEdit = computed(
  () => isSingleSelected.value && !selectedRow.value?.approved && selectedRow.value?.closing !== "Y"
);
const canDelete = computed(
  () => isSingleSelected.value && !selectedRow.value?.approved && selectedRow.value?.closing !== "Y"
);
const canPrintBarcode = computed(() => isSingleSelected.value && !!selectedRow.value?.approved);

// --- Header Definisi (Ref & Width Angka) ---
const headers = ref<DataTableHeader[]>([
  { title: "", key: "data-table-expand", width: 46, fixed: true, sortable: false },
  { title: "Nomor", key: "nomor", width: 175, fixed: true },
  { title: "Tanggal", key: "tanggal", width: 115 },
  { title: "User", key: "usr", width: 120 },
  { title: "Approved", key: "approved", width: 130 },
  { title: "Tgl Approval", key: "tglApproval", width: 120 },
  { title: "Closing", key: "closing", align: "center", width: 95 },
]);

const detailHeaders = [
  { title: "KODE", key: "kode", width: "160px" },
  { title: "NAMA BARANG", key: "nama", width: "300px" },
  { title: "UKURAN", key: "ukuran", align: "center", width: "80px" },
  { title: "JUMLAH", key: "jumlah", align: "end", width: "90px" },
  { title: "HARGA", key: "harga", align: "end", width: "115px" },
  { title: "BARCODE BARU", key: "barcodeBaru", width: "145px" },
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

// --- Logic Selected Row (10.8 & 10.8.1) ---
const handleRowClick = (event: MouseEvent, { item }: { item: MasterItem }) => {
  const target = event.target as HTMLElement | null;
  if (target?.closest(".v-selection-control, .v-btn")) return;

  if (selected.value.length === 1 && selected.value[0].nomor === item.nomor) {
    selected.value = [];
  } else {
    selected.value = [item];
  }
};

// --- Methods ---
const fetchCabangList = async () => {
  try {
    const response = await api.get("/pengajuan-barcode/lookup/cabang");
    cabangList.value = response.data;
  } catch (error: unknown) {
    let msg = "Gagal memuat daftar cabang.";
    if (axios.isAxiosError(error)) msg = error.response?.data?.message || msg;
    toast.error(msg);
  }
};

const fetchMasterData = async () => {
  loading.value = true;
  selected.value = [];
  expanded.value = [];
  try {
    const response = await api.get("/pengajuan-barcode", { params: filters });
    masterData.value = response.data;
    tableKey.value += 1;
  } catch (err) {
    const error = err as AxiosError<{ message?: string }>;
    toast.error(error.response?.data?.message || "Gagal mengambil data.");
  } finally {
    loading.value = false;
  }
};

const loadDetails = async (newlyExpandedItems: MasterItem[]) => {
  const itemToLoad = newlyExpandedItems.find(
    (item) => item?.nomor && !details.value[item.nomor] && !loadingDetails.value.has(item.nomor)
  );
  if (!itemToLoad) return;
  const nomorToLoad = itemToLoad.nomor;

  loadingDetails.value.add(nomorToLoad);
  try {
    const response = await api.get(`/pengajuan-barcode/details/${nomorToLoad}`);
    details.value[nomorToLoad] = response.data;
  } catch (error: unknown) {
    let msg = `Gagal memuat detail untuk ${nomorToLoad}`;
    if (axios.isAxiosError(error)) msg = error.response?.data?.message || msg;

    toast.error(msg);
    expanded.value = expanded.value.filter((item) => item.nomor !== nomorToLoad);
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

const handleNew = () => router.push({ name: "PengajuanBarcodeCreate" });
const handleEdit = () => {
  if (!canEdit.value) return;
  router.push({ name: "PengajuanBarcodeEdit", params: { nomor: selectedRow.value?.nomor } });
};

const handleDelete = () => {
  if (!canDelete.value) return;
  showConfirmation(
    "Konfirmasi Hapus",
    `Yakin ingin menghapus dokumen ${selectedRow.value?.nomor}?`,
    async () => {
      try {
        const response = await api.delete(`/pengajuan-barcode/${selectedRow.value?.nomor}`);
        toast.success(response.data.message);
        fetchMasterData();
      } catch (err) {
        const error = err as AxiosError<{ message?: string }>;
        toast.error(error.response?.data?.message || "Gagal menghapus data.");
      }
    }
  );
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

// --- Fungsi Export Data ---
const exportData = async (type: "header" | "detail") => {
  if (type === "header") {
    const currentList = masterData.value as MasterItem[];

    if (currentList.length === 0) {
      toast.warning("Tidak ada data header untuk diekspor.");
      return;
    }

    try {
      toast.info("Membuat file Excel Header...");

      const formattedHeader = currentList.map((item) => ({
        ...item,
        tanggal: item.tanggal ? formatDateIndo(item.tanggal) : "",
        tglApproval: item.tglApproval ? formatDateIndo(item.tglApproval) : "",
      }));

      const worksheet = XLSX.utils.json_to_sheet(formattedHeader);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Pengajuan Barcode Header");
      XLSX.writeFile(workbook, "Export_PengajuanBarcode_Header.xlsx");
      toast.success("File Header berhasil dibuat.");
    } catch (error: unknown) {
      toast.error("Gagal membuat file Excel.");
      console.error(error);
    }
  } else if (type === "detail") {
    try {
      toast.info("Mengambil data detail dari server...");

      const response = await api.get<PengajuanExportRow[]>("/pengajuan-barcode/export-details", {
        params: filters,
      });

      const detailRows = response.data;

      if (detailRows.length === 0) {
        toast.warning("Tidak ada data detail untuk diekspor pada filter ini.");
        return;
      }

      toast.info("Membuat file Excel Detail...");

      const formattedDetail = detailRows.map((row) => ({
        ...row,
        Tanggal: row.Tanggal ? formatDateIndo(row.Tanggal) : "",
      }));

      const title = "LAPORAN DETAIL PENGAJUAN BARCODE";
      const dateRange = `Periode : ${formatDateIndo(filters.startDate)} s/d ${formatDateIndo(
        filters.endDate
      )}`;
      const tableHeaders = Object.keys(formattedDetail[0]);
      const tableData = formattedDetail.map((row) => Object.values(row as Record<string, unknown>));

      const excelData = [[title], [dateRange], [], tableHeaders, ...tableData];

      const worksheet = XLSX.utils.aoa_to_sheet(excelData);

      const merge = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: tableHeaders.length - 1 } },
        { s: { r: 1, c: 0 }, e: { r: 1, c: tableHeaders.length - 1 } },
      ];
      worksheet["!merges"] = merge;

      const colWidths = tableHeaders.map((header) => ({ wch: header.length + 5 }));
      worksheet["!cols"] = colWidths;

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Pengajuan Barcode Detail");
      XLSX.writeFile(workbook, "Export_PengajuanBarcode_Detail.xlsx");
      toast.success("File Detail berhasil dibuat.");
    } catch (error) {
      let message = "Gagal mengekspor data detail.";
      if (error instanceof Error) message = error.message;
      toast.error(message);
    }
  }
};

// Cetak Form A4
const handleCetakA4 = () => {
  if (!isSingleSelected.value || !selectedRow.value) return;

  const url = router.resolve({
    name: "CetakBarcodeBaruA4",
    params: { nomor: selectedRow.value.nomor },
  }).href;

  window.open(url, "_blank");
};

// 10.2 Status peringatan / belum selesai memakai amber (#b26a00), bukan merah
const getRowTextColor = (item: MasterItem): string => {
  return !item.approved ? "text-unapproved font-weight-bold" : "";
};

// --- Style Cetak Label XP-360B ---
const printStylesXP360B = `
  @page { size: 68mm 15mm landscape; margin: 0 !important; }
  html, body { margin: 0; padding: 0; width: 68mm; background-color: #fff; }
  .label-pair-container {
    display: flex; width: 68mm; height: 15mm;
    align-items: center; justify-content: space-between;
    padding: 0 1.5mm; box-sizing: border-box;
    page-break-after: always !important;
  }
  .barcode-label {
    width: 30.5mm; height: 14mm;
    display: flex; flex-direction: column;
    justify-content: flex-start; align-items: flex-start;
    text-align: left; overflow: hidden;
    padding: 0.5mm 0 0 0.5mm; box-sizing: border-box;
  }
  .item-name {
    font-size: 5.2pt; font-weight: bold; font-family: 'Arial Narrow', sans-serif;
    line-height: 1.1; width: 100%; height: 2.2em;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
    white-space: normal; overflow: hidden; color: #000;
  }
  .item-size { font-size: 4.8pt; font-family: Arial; color: #000; margin-bottom: 0.1mm; }
  .barcode-svg { width: 27mm !important; height: 5.5mm !important; margin-left: -0.8mm; }
  .label-footer {
    display: flex; justify-content: space-between; width: 98%;
    font-size: 4.5pt; font-family: Arial, sans-serif; font-weight: bold; color: #000;
  }
`;

const generateBarcodesInIframe = (iframe: HTMLIFrameElement) => {
  const frameDoc = iframe.contentWindow?.document;
  if (frameDoc && window.JsBarcode) {
    const svgs = frameDoc.querySelectorAll(".barcode-svg");
    svgs.forEach((svgElement) => {
      const barcodeValue = svgElement.getAttribute("data-barcode-value");
      if (barcodeValue) {
        try {
          window.JsBarcode(svgElement as SVGElement, barcodeValue, {
            format: "CODE128",
            width: 1,
            height: 20,
            displayValue: false,
            margin: 0,
          });
        } catch (e) {
          console.error(e);
        }
      }
    });
  }
};

const barcodeSheets = computed(() => {
  if (!Array.isArray(itemsToPrint.value)) return [];

  const expandedItems = itemsToPrint.value.flatMap((item) =>
    Array.from({ length: item.jumlah || 0 }, () => ({
      barcode: item.barcode,
      nama: item.nama,
      ukuran: item.ukuran,
      harga: item.harga,
    }))
  );

  const sheets = [];
  for (let i = 0; i < expandedItems.length; i += 2) {
    sheets.push(expandedItems.slice(i, i + 2));
  }
  return sheets;
});

const handleCetakBarcode = async () => {
  if (!canPrintBarcode.value || !selectedRow.value) return;

  isPrintLoading.value = true;
  isPrintDialogVisible.value = true;
  itemsToPrint.value = [];

  try {
    const response = await api.get(
      `/pengajuan-barcode-form/print-barcode/${selectedRow.value.nomor}`
    );

    const rawData = response.data;
    itemsToPrint.value = Array.isArray(rawData) ? rawData : rawData.data || [];

    if (itemsToPrint.value.length === 0) {
      toast.warning("Data barcode kosong atau belum di-approve.");
      isPrintDialogVisible.value = false;
      return;
    }

    await nextTick();
    renderBarcodes();
  } catch (err: unknown) {
    let msg = "Gagal memuat data barcode.";
    if (axios.isAxiosError(err)) {
      msg = err.response?.data?.message || msg;
    }
    toast.error(msg);
    isPrintDialogVisible.value = false;
  } finally {
    isPrintLoading.value = false;
  }
};

const renderBarcodes = () => {
  barcodeSheets.value.forEach((sheet, sheetIndex) => {
    sheet.forEach((item, itemIndex) => {
      const elementId = `barcode-dialog-${sheetIndex}-${itemIndex}`;
      const canvas = document.getElementById(elementId);
      if (canvas && item.barcode) {
        JsBarcode(canvas, item.barcode, {
          format: "CODE128",
          width: 1.1,
          height: 25,
          displayValue: false,
          margin: 0,
        });
      }
    });
  });
};

const triggerPrint = () => {
  const printContent = document.getElementById("print-area-barcode");
  if (printContent) {
    const printFrame = document.createElement("iframe");
    printFrame.style.position = "fixed";
    printFrame.style.visibility = "hidden";
    document.body.appendChild(printFrame);

    const frameDoc = printFrame.contentWindow?.document;
    if (frameDoc) {
      frameDoc.open();
      frameDoc.write(`
        <html>
          <head><style>${printStylesXP360B}</style></head>
          <body>${printContent.innerHTML}</body>
        </html>
      `);
      frameDoc.close();
      generateBarcodesInIframe(printFrame);
      setTimeout(() => {
        printFrame.contentWindow?.focus();
        printFrame.contentWindow?.print();
        setTimeout(() => {
          document.body.removeChild(printFrame);
        }, 1000);
      }, 500);
    }
  }
};

onMounted(async () => {
  await fetchCabangList();
  fetchMasterData();
});

watch(filters, fetchMasterData, { deep: true });
</script>

<template>
  <PageLayout title="Browse Pengajuan Barcode Baru" icon="mdi-barcode-scan">
    <template #header-actions>
      <v-btn
        v-if="authStore.can(MENU_ID, 'insert')"
        size="small"
        prepend-icon="mdi-plus"
        class="btn-primary-red"
        @click="handleNew"
      >
        Baru
      </v-btn>
      <v-btn
        v-if="authStore.can(MENU_ID, 'edit')"
        size="small"
        prepend-icon="mdi-pencil"
        class="btn-header-action"
        :disabled="!canEdit"
        @click="handleEdit"
      >
        Ubah
      </v-btn>
      <v-btn
        v-if="authStore.can(MENU_ID, 'delete')"
        size="small"
        prepend-icon="mdi-delete"
        class="btn-header-action"
        :disabled="!canDelete"
        @click="handleDelete"
      >
        Hapus
      </v-btn>
      <v-btn
        v-if="authStore.can(MENU_ID, 'view')"
        size="small"
        prepend-icon="mdi-printer"
        class="btn-header-action"
        :disabled="!isSingleSelected"
        @click="handleCetakA4"
      >
        Cetak Form (A4)
      </v-btn>
      <v-menu offset-y>
        <template #activator="{ props }">
          <v-btn
            size="small"
            prepend-icon="mdi-file-excel"
            class="btn-header-action"
            v-bind="props"
          >
            Export
          </v-btn>
        </template>
        <v-list density="compact" class="export-menu-list">
          <v-list-item @click="exportData('header')">
            <v-list-item-title class="text-11">Export Header</v-list-item-title>
          </v-list-item>
          <v-list-item @click="exportData('detail')">
            <v-list-item-title class="text-11">Export Detail</v-list-item-title>
          </v-list-item>
        </v-list>
      </v-menu>
      <v-btn
        v-if="authStore.can(MENU_ID, 'insert')"
        size="small"
        prepend-icon="mdi-barcode"
        class="btn-header-action"
        :disabled="!canPrintBarcode"
        @click="handleCetakBarcode"
      >
        Cetak Barcode Baru
      </v-btn>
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
          class="filter-field"
          style="width: 145px"
        />
        <span class="filter-sep">s/d</span>
        <v-text-field
          v-model="filters.endDate"
          type="date"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field"
          style="width: 145px"
        />
        <v-select
          v-model="filters.cabang"
          label="Cabang"
          :items="cabangList"
          item-title="nama"
          item-value="kode"
          density="compact"
          hide-details
          variant="outlined"
          class="filter-field ms-2"
          style="width: 210px"
        />
        <v-spacer />
        <div class="legend-badge">
          <span class="legend-dot-amber" />
          <span>Belum di-Approve</span>
        </div>
      </div>

      <div class="table-container">
        <AppDataTable
          :key="tableKey"
          v-model="selected"
          v-model:expanded="expanded"
          :headers="headers"
          :items="masterData"
          :loading="loading"
          item-value="nomor"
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
            <td :class="getRowTextColor(item)">
              <template v-if="header.key === 'tanggal'">
                {{ item.tanggal ? format(parseISO(item.tanggal), "dd/MM/yyyy") : "" }}
              </template>
              <template v-else-if="header.key === 'tglApproval'">
                {{ item.tglApproval ? format(parseISO(item.tglApproval), "dd/MM/yyyy") : "" }}
              </template>
              <template v-else-if="header.key === 'closing'">
                <v-chip
                  v-if="item.closing === 'Y'"
                  size="x-small"
                  color="grey-darken-1"
                  variant="tonal"
                  class="font-weight-bold"
                >
                  YA
                </v-chip>
              </template>
              <template v-else>
                {{ item[header.key as keyof MasterItem] }}
              </template>
            </td>
          </template>

          <template #expanded-row="{ columns, item }">
            <tr>
              <td :colspan="columns.length" class="pa-0">
                <div class="detail-container d-flex flex-column ga-3">
                  <div class="detail-table-wrapper">
                    <div class="detail-section-title">Item Kaos</div>
                    <v-data-table
                      :headers="detailHeaders"
                      :items="details[item.nomor]?.items"
                      density="compact"
                      class="detail-table"
                      :items-per-page="-1"
                      hide-default-footer
                    >
                      <template #[`item.jumlah`]="{ value }">
                        <span class="tabular-num">
                          {{ Number(value || 0).toLocaleString("id-ID") }}
                        </span>
                      </template>
                      <template #[`item.harga`]="{ value }">
                        <span class="tabular-num">
                          {{ formatRupiah(Number(value || 0)) }}
                        </span>
                      </template>
                    </v-data-table>
                  </div>

                  <div
                    v-if="details[item.nomor]?.stickers?.length > 0"
                    class="detail-table-wrapper"
                  >
                    <div class="detail-section-title detail-section-amber">Stiker Tambahan</div>
                    <v-data-table
                      :headers="detailHeaders"
                      :items="details[item.nomor]?.stickers"
                      density="compact"
                      class="detail-table"
                      :items-per-page="-1"
                      hide-default-footer
                    >
                      <template #[`item.jumlah`]="{ value }">
                        <span class="tabular-num">
                          {{ Number(value || 0).toLocaleString("id-ID") }}
                        </span>
                      </template>
                      <template #[`item.harga`]="{ value }">
                        <span class="tabular-num">
                          {{ formatRupiah(Number(value || 0)) }}
                        </span>
                      </template>
                    </v-data-table>
                  </div>
                </div>
              </td>
            </tr>
          </template>
        </AppDataTable>
      </div>
    </div>

    <!-- Dialog Konfirmasi (10.5.1: judul merah tetap) -->
    <v-dialog v-model="dialogConfirm.show" max-width="400px" persistent>
      <v-card class="dialog-card rounded-lg overflow-hidden">
        <div class="confirm-title">
          <div class="d-flex align-center ga-2">
            <v-icon size="18" color="white">mdi-help-circle-outline</v-icon>
            <span>{{ dialogConfirm.title }}</span>
          </div>
          <v-btn
            icon="mdi-close"
            variant="text"
            size="small"
            color="white"
            @click="dialogConfirm.show = false"
          />
        </div>
        <v-card-text class="pa-4 confirm-body">{{ dialogConfirm.text }}</v-card-text>
        <v-card-actions class="pa-3 confirm-actions">
          <v-spacer />
          <v-btn class="btn-header-action" size="small" @click="dialogConfirm.show = false">
            Batal
          </v-btn>
          <v-btn
            class="btn-primary-red"
            size="small"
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

    <!-- Dialog Pratinjau Cetak Barcode (10.6: toolbar gradasi merah) -->
    <v-dialog v-model="isPrintDialogVisible" max-width="800px" scrollable>
      <v-card class="dialog-card rounded-lg overflow-hidden">
        <v-toolbar class="dlg-head" density="compact">
          <v-icon size="18" class="ms-3 me-2" color="white">mdi-barcode-scan</v-icon>
          <v-toolbar-title class="text-subtitle-1 font-weight-bold text-white">
            Pratinjau Cetak Barcode Baru
          </v-toolbar-title>
          <v-spacer />
          <v-btn
            icon="mdi-close"
            variant="text"
            size="small"
            color="white"
            @click="isPrintDialogVisible = false"
          />
        </v-toolbar>

        <v-card-text class="pa-4 bg-grey-lighten-4">
          <div v-if="isPrintLoading" class="text-center py-10">
            <v-progress-circular indeterminate color="red-darken-4" />
            <div class="mt-2 text-11">Mengambil data Approval...</div>
          </div>

          <div id="print-area-barcode">
            <div
              v-for="(sheet, sheetIndex) in barcodeSheets"
              :key="sheetIndex"
              class="label-pair-container"
            >
              <div v-for="(item, itemIndex) in sheet" :key="itemIndex" class="barcode-label">
                <div class="item-name">{{ item.nama }}</div>
                <div class="item-size">{{ item.ukuran }}</div>

                <svg
                  :id="`barcode-dialog-${sheetIndex}-${itemIndex}`"
                  class="barcode-svg"
                  :data-barcode-value="item.barcode"
                ></svg>

                <div class="label-footer">
                  <span>{{ item.barcode }}</span>
                  <span>{{ format(new Date(), "dd/MM/yy") }}</span>
                  <span class="font-weight-bold">Rp {{ item.harga.toLocaleString("id-ID") }}</span>
                </div>
              </div>
              <div v-if="sheet.length === 1" class="barcode-label" style="visibility: hidden"></div>
            </div>
          </div>
        </v-card-text>

        <v-divider />
        <v-card-actions class="pa-3 confirm-actions">
          <v-spacer />
          <v-btn class="btn-header-action" size="small" @click="isPrintDialogVisible = false">
            Tutup
          </v-btn>
          <v-btn
            class="btn-primary-red"
            size="small"
            prepend-icon="mdi-printer"
            :disabled="isPrintLoading || itemsToPrint.length === 0"
            @click="triggerPrint"
          >
            Cetak Ke Printer Label
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </PageLayout>
</template>

<style scoped>
/* ==========================================================================
   BAGIAN 10 DESIGN.md — APLIKASI RETAIL KAOSAN (BROWSE)
   ========================================================================== */

/* 10.3 Override Tema Lokal */
.browse-content,
.dialog-card {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;
}

/* 10.4 Tombol Header */
.btn-primary-red {
  background: linear-gradient(180deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  font-size: 11px !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
}

.btn-header-action {
  background-color: rgba(183, 28, 28, 0.08) !important;
  color: #b71c1c !important;
  border: 1px solid rgba(183, 28, 28, 0.22) !important;
  font-weight: 700 !important;
  font-size: 11px !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
}

.btn-header-action:hover {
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

/* Layout Full Height */
.browse-content {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 64px - 32px);
  overflow: hidden;
}

/* 10.4 & 10.5.2 Bar Filter Tint Merah */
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

.filter-field {
  flex: none !important;
}

.filter-field :deep(.v-field) {
  --v-field-border-radius: 8px;
  font-size: 11px !important;
  border-radius: 8px !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
  box-shadow: none !important;
}

.filter-field :deep(.v-field__outline) {
  color: #b71c1c;
  --v-field-border-opacity: 0.25;
}

.filter-field :deep(.v-field--focused .v-field__outline) {
  --v-field-border-opacity: 1;
}

.filter-field :deep(.v-label),
.filter-field :deep(input),
.filter-field :deep(.v-select__selection-text) {
  font-size: 11px !important;
}

.legend-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 6px;
  background-color: rgba(178, 106, 0, 0.08);
  border: 1px solid rgba(178, 106, 0, 0.22);
  font-size: 11px;
  font-weight: 600;
  color: #b26a00;
}

.legend-dot-amber {
  width: 9px;
  height: 9px;
  border-radius: 2px;
  background-color: #b26a00;
}

.table-container {
  flex-grow: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* --- Tabel Style (10.4 & 10.8) --- */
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

/* Header Tabel Merah Datar Spesifisitas Tinggi */
.desktop-table :deep(thead tr th.resizable-header) {
  position: relative;
  background-color: #b71c1c !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 40px !important;
  border-bottom: 2px solid #8e0000 !important;
  padding: 0 8px !important;
  user-select: none;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.desktop-table :deep(tbody td) {
  font-size: 11px !important;
  height: 30px !important;
  padding: 0 8px !important;
  white-space: nowrap;
}

.desktop-table :deep(tbody tr:nth-child(even) td) {
  background-color: rgba(183, 28, 28, 0.025);
}

.desktop-table :deep(tbody tr:hover td) {
  background-color: rgba(183, 28, 28, 0.07) !important;
}

.desktop-table :deep(tbody tr.v-data-table__selected td) {
  background-color: rgba(183, 28, 28, 0.11) !important;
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
  border-right: 2px solid #ffffff;
}

/* 10.4 & 10.8 Footer Paging AppDataTable */
.desktop-table :deep(.custom-pagination-footer) {
  background-color: rgba(183, 28, 28, 0.03) !important;
  border-top: 1px solid rgba(183, 28, 28, 0.15) !important;
  font-size: 11px !important;
}

.desktop-table :deep(.custom-pagination-footer .v-pagination__item .v-btn) {
  background-color: rgba(183, 28, 28, 0.06);
  color: #b71c1c;
  font-size: 11px !important;
}

.desktop-table :deep(.custom-pagination-footer .v-pagination__item .v-btn:hover) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
}

.desktop-table :deep(.custom-pagination-footer .v-pagination__item--is-active .v-btn) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
}

/* --- Detail Sticky (10.4) --- */
.detail-container {
  position: sticky;
  left: 0;
  z-index: 2;
  display: flex;
  justify-content: flex-start;
  align-items: flex-start;
  background-color: rgba(183, 28, 28, 0.02);
  border-bottom: 1px solid rgba(183, 28, 28, 0.15);
  border-left: 3px solid #b71c1c;
  padding: 12px 16px 12px 54px;
  width: fit-content;
  min-width: 100%;
  box-sizing: border-box;
}

.detail-table-wrapper {
  width: 100%;
  max-width: 820px;
  background-color: rgb(var(--v-theme-surface));
  border: 1px solid rgba(183, 28, 28, 0.18);
  border-radius: 8px;
  overflow: hidden;
}

.detail-section-title {
  font-size: 11px;
  font-weight: 700;
  padding: 6px 10px;
  color: #b71c1c;
  background-color: rgba(183, 28, 28, 0.05);
  border-bottom: 1px solid rgba(183, 28, 28, 0.15);
}

.detail-section-title.detail-section-amber {
  color: #b26a00;
  background-color: rgba(178, 106, 0, 0.08);
  border-bottom-color: rgba(178, 106, 0, 0.2);
}

.detail-table :deep(thead tr th) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 32px !important;
  border-bottom: 2px solid #8e0000 !important;
  padding: 0 8px !important;
}

.detail-table :deep(tbody td) {
  font-size: 11px !important;
  height: 28px !important;
  padding: 0 8px !important;
}

.tabular-num {
  font-variant-numeric: tabular-nums;
}

/* Status Data: Belum di-Approve memakai amber (10.2) */
:deep(td.text-unapproved) {
  color: #b26a00 !important;
}

/* Dialog Konfirmasi & Toolbar Modal (10.5.1 & 10.6) */
.confirm-title,
.dlg-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  background: linear-gradient(180deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
  font-size: 12px;
  font-weight: 700;
}

.confirm-body {
  font-size: 11px;
  line-height: 1.5;
}

.confirm-actions {
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  background-color: rgba(183, 28, 28, 0.03);
}

.text-11 {
  font-size: 11px !important;
}
</style>

<style>
/* Preview di dalam Modal Dialog */
#print-area-barcode {
  background-color: #525659;
  padding: 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}

.label-pair-container {
  background: white;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
}

.barcode-svg rect {
  fill: #fff !important;
}

.barcode-svg path {
  stroke: #000 !important;
}
</style>
