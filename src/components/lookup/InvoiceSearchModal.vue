<script setup lang="ts">
import { ref, onMounted, computed } from "vue";
import api from "@/services/api";
import { useToast } from "vue-toastification";
import { format, parseISO } from "date-fns";
import type { AxiosError } from "axios";
import type { DataTableHeader } from "vuetify";

// --- Interfaces (Sesuai camelCase Backend) ---
interface ReturJualInvoice {
  nomor: string;
  tanggal: string;
  cus_nama: string;
}

interface PotonganPiutangInvoice {
  invoice: string;
  tanggalInvoice: string;
  top: number;
  jatuhTempo: string;
  nominalInvoice: number;
  terbayarPiutang: number;
  sisaPiutang: number;
}

interface BiayaKirimLookupInvoice {
  Nomor: string;
  Tanggal: string;
  Nominal: number;
  KdCus: string;
  Customer: string;
  Alamat: string;
  Sisa?: number;
}

interface ProformaLookupInvoice {
  Nomor: string;
  Tanggal: string;
  NomorSo: string;
  KdCus: string;
  Customer: string;
}

interface Props {
  source: string;
  customerKode?: string;
  gudangKode?: string;
}

// Union Type
type Invoice =
  | ReturJualInvoice
  | PotonganPiutangInvoice
  | BiayaKirimLookupInvoice
  | ProformaLookupInvoice;

const props = defineProps<Props>();
const emit = defineEmits(["close", "invoice-selected"]);
const toast = useToast();

const items = ref<Invoice[]>([]);
const loading = ref(true);
const search = ref("");

// --- Headers ---
const headers = computed<DataTableHeader[]>(() => {
  if (props.source === "potongan-piutang") {
    return [
      { title: "No. Invoice", key: "invoice", width: "180px" },
      { title: "Tgl. Invoice", key: "tanggalInvoice", width: "120px" },
      { title: "TOP", key: "top", align: "end", width: "80px" },
      { title: "Jatuh Tempo", key: "jatuhTempo", width: "120px" },
      { title: "Nominal", key: "nominalInvoice", align: "end", width: "120px" },
      { title: "Terbayar", key: "terbayarPiutang", align: "end", width: "120px" },
      { title: "Sisa Piutang", key: "sisaPiutang", align: "end", width: "120px" },
    ];
  }
  if (props.source === "proforma" || props.source === "petty-cash") {
    return [
      { title: "Nomor Invoice", key: "Nomor", width: "180px" },
      { title: "Tanggal", key: "Tanggal", width: "120px" },
      { title: "No. SO", key: "NomorSo", width: "180px" },
      { title: "Customer", key: "Customer" },
    ];
  }
  if (props.source === "biaya-kirim" || props.source === "komplain") {
    // [FIX] Gabung dengan biaya kirim karena fieldnya sama
    return [
      { title: "Nomor Invoice", key: "Nomor", width: "180px" },
      { title: "Tanggal", key: "Tanggal", width: "120px" },
      { title: "Customer", key: "Customer", width: "200px" },
      { title: "Nominal", key: "Nominal", align: "end", width: "120px" },
      { title: "Alamat", key: "Alamat" },
    ];
  }
  // Default (retur-jual)
  return [
    { title: "Nomor Invoice", key: "nomor" },
    { title: "Tanggal", key: "tanggal" },
    { title: "Customer", key: "cus_nama" },
  ];
});

// --- Helper Formatting & Type Safety ---

const formatDateStr = (dateStr: string) => {
  if (!dateStr) return "-";
  try {
    return format(parseISO(dateStr), "dd/MM/yyyy");
  } catch {
    return dateStr;
  }
};

const formatNum = (num: number) => {
  return (num || 0).toLocaleString("id-ID");
};

// Fungsi helper untuk mengambil nilai dari objek secara aman tanpa 'any'
const getRawValue = (item: Invoice, key: string): unknown => {
  // Sesuai instruksi error: konversi ke 'unknown' dulu, baru ke Record
  const record = item as unknown as Record<string, unknown>;
  return record[key];
};

const resolveDate = (item: Invoice): string => {
  // Mencari salah satu key tanggal yang mungkin ada
  const rawDate =
    getRawValue(item, "Tanggal") ??
    getRawValue(item, "tanggal") ??
    getRawValue(item, "tanggalInvoice") ??
    getRawValue(item, "jatuhTempo");

  return typeof rawDate === "string" ? formatDateStr(rawDate) : "-";
};

const resolveNominal = (item: Invoice): string => {
  const rawNominal = getRawValue(item, "Nominal") ?? getRawValue(item, "nominalInvoice");

  return typeof rawNominal === "number" ? formatNum(rawNominal) : "0";
};

const resolveSisa = (item: Invoice): string => {
  const rawSisa = getRawValue(item, "Sisa") ?? getRawValue(item, "sisaPiutang");

  return typeof rawSisa === "number" ? formatNum(rawSisa) : "0";
};

const resolveSo = (item: Invoice): string => {
  const rawSo = getRawValue(item, "NomorSo");
  return typeof rawSo === "string" && rawSo ? rawSo : "-";
};

// --- Logic Load Data ---
const loadItems = async () => {
  loading.value = true;
  try {
    let apiUrl = "";
    const params: Record<string, string | undefined> = {};

    if (props.source === "potongan-piutang") {
      apiUrl = "/potongan-form/lookup/invoices";
      params.customerKode = props.customerKode;
      params.gudangKode = props.gudangKode;
    } else if (props.source === "retur-jual") {
      apiUrl = "/retur-jual-form/lookup/invoices";
    } else if (props.source === "biaya-kirim") {
      // PERBAIKAN: Kirim customerKode agar pencarian spesifik
      apiUrl = "/biaya-kirim-form/lookup/invoice";
      params.customerKode = props.customerKode;
    } else if (props.source === "komplain") {
      // [FIX] Tambahkan endpoint komplain
      apiUrl = "/komplain-form/lookup/invoice";
    } else if (props.source === "proforma") {
      // Cabang diambil server dari user yang login
      apiUrl = "/proforma-form/lookup/invoice";
    } else if (props.source === "petty-cash") {
      // Cabang diambil server dari user yang login
      apiUrl = "/petty-cash-form/lookup/invoice";
    } else {
      toast.error("Sumber data invoice tidak valid.");
      return;
    }

    const response = await api.get(apiUrl, { params });
    items.value = response.data;
  } catch (err) {
    const error = err as AxiosError<{ message?: string }>;
    toast.error(error.response?.data?.message || "Gagal memuat daftar.");
  } finally {
    loading.value = false;
  }
};

const filteredItems = computed(() => {
  if (!search.value) return items.value;
  const lower = search.value.toLowerCase();

  return items.value.filter((item) => {
    // 0. Kasus: Proforma (Nomor, NomorSo, Customer)
    if ((props.source === "proforma" || props.source === "petty-cash") && "NomorSo" in item) {
      const nomor = (item.Nomor || "").toLowerCase();
      const noSo = (item.NomorSo || "").toLowerCase();
      const customer = (item.Customer || "").toLowerCase();
      return nomor.includes(lower) || noSo.includes(lower) || customer.includes(lower);
    }
    // 1. Kasus: Biaya Kirim (Menggunakan 'Nomor' dan 'Customer')
    if ("Nomor" in item && (props.source === "biaya-kirim" || props.source === "komplain")) {
      const nomor = (item.Nomor || "").toLowerCase();
      const customer = (item.Customer || "").toLowerCase();
      return nomor.includes(lower) || customer.includes(lower);
    }

    // 2. Kasus: Potongan Piutang (Menggunakan 'invoice')
    if ("invoice" in item) {
      const invoice = (item.invoice || "").toLowerCase();
      return invoice.includes(lower);
    }

    // 3. Kasus: Retur Jual (Menggunakan 'nomor' dan 'cus_nama')
    if ("nomor" in item) {
      const nomor = (item.nomor || "").toLowerCase();
      const cusNama = (item.cus_nama || "").toLowerCase();
      return nomor.includes(lower) || cusNama.includes(lower);
    }

    return false;
  });
});

const handleRowClick = (_: Event, row: { item: Invoice }) => {
  emit("invoice-selected", row.item);
  emit("close");
};

onMounted(loadItems);
</script>

<template>
  <v-dialog :model-value="true" @update:modelValue="$emit('close')" max-width="900px" persistent>
    <v-card class="dialog-card d-flex flex-column" style="height: 70vh">
      <v-toolbar density="compact" class="modal-toolbar">
        <v-icon icon="mdi-file-search-outline" class="ms-2 me-1" size="20"></v-icon>
        <v-toolbar-title class="text-subtitle-1 font-weight-bold">Pilih Invoice</v-toolbar-title>
        <v-spacer></v-spacer>
        <v-btn icon="mdi-close" @click="$emit('close')" variant="text" size="small"></v-btn>
      </v-toolbar>

      <v-card-text class="pa-4 d-flex flex-column flex-grow-1">
        <v-text-field
          v-model="search"
          label="Cari nomor invoice atau customer..."
          prepend-inner-icon="mdi-magnify"
          variant="outlined"
          density="compact"
          clearable
          hide-details
          autofocus
          class="mb-4 flex-shrink-0 search-input"
        />

        <v-data-table
          :headers="headers"
          :items="filteredItems"
          :loading="loading"
          hover
          density="compact"
          fixed-header
          class="desktop-table flex-grow-1"
          @click:row="handleRowClick"
        >
          <template #[`item.Tanggal`]="{ item }">
            {{ resolveDate(item) }}
          </template>

          <template #[`item.tanggal`]="{ item }">
            {{ resolveDate(item) }}
          </template>

          <template #[`item.tanggalInvoice`]="{ item }">
            {{ resolveDate(item) }}
          </template>

          <template #[`item.jatuhTempo`]="{ item }">
            {{ resolveDate(item) }}
          </template>

          <template #[`item.nominalInvoice`]="{ item }">
            {{ resolveNominal(item) }}
          </template>

          <template #[`item.Nominal`]="{ item }">
            {{ resolveNominal(item) }}
          </template>

          <template #[`item.NomorSo`]="{ item }">
            {{ resolveSo(item) }}
          </template>

          <template #[`item.Sisa`]="{ item }">
            {{ resolveSisa(item) }}
          </template>

          <template #[`item.sisaPiutang`]="{ item }">
            {{ resolveSisa(item) }}
          </template>

          <template #no-data>
            <div class="text-center pa-4">Tidak ada data invoice.</div>
          </template>
        </v-data-table>
      </v-card-text>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.dialog-card {
  /* Tema merah lokal: progress loading dan elemen primary di dalam modal ikut merah */
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;

  font-size: 12px;
  border-radius: 12px;
  overflow: hidden;
}

.modal-toolbar {
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
}
.modal-toolbar :deep(.v-toolbar-title) {
  color: #ffffff;
}
.modal-toolbar :deep(.v-btn) {
  color: #ffffff !important;
}

/* Search */
.search-input :deep(.v-field) {
  border-radius: 8px;
  font-size: 12px;
}
.search-input :deep(.v-field--focused .v-field__outline),
.search-input :deep(.v-field--focused .v-label) {
  color: #b71c1c !important;
}
.search-input :deep(.v-icon) {
  color: rgba(183, 28, 28, 0.7);
}

/* Tabel */
.desktop-table {
  font-size: 11px;
}
.desktop-table :deep(td),
.desktop-table :deep(th) {
  padding: 0 8px !important;
  height: 28px !important;
}
.desktop-table :deep(td) {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.desktop-table :deep(thead tr th) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
  font-weight: bold !important;
  text-transform: uppercase;
  font-size: 11px !important;
  border-bottom: 2px solid #8e0000 !important;
}

/* Baris: seluruh baris bisa diklik */
.desktop-table :deep(tbody tr) {
  cursor: pointer;
  transition: background-color 0.12s ease;
}
.desktop-table :deep(tbody tr:nth-child(even)) {
  background-color: rgba(183, 28, 28, 0.025);
}
.desktop-table :deep(tbody tr:hover) {
  background-color: rgba(183, 28, 28, 0.08) !important;
}
.desktop-table :deep(tbody tr:active) {
  background-color: rgba(183, 28, 28, 0.14) !important;
}

/* Footer pagination */
.desktop-table :deep(.v-data-table-footer) {
  display: flex;
  align-items: center;
  padding: 10px 16px !important;
  background-color: rgba(183, 28, 28, 0.03);
  border-top: 2px solid rgba(183, 28, 28, 0.15);
  font-size: 12px;
}
.desktop-table :deep(.v-data-table-footer__items-per-page) {
  margin-right: auto;
  gap: 8px;
}
.desktop-table :deep(.v-data-table-footer__items-per-page .v-select) {
  max-width: 92px;
}
.desktop-table :deep(.v-data-table-footer__items-per-page .v-field) {
  border-radius: 8px;
  background-color: rgba(183, 28, 28, 0.05);
}
.desktop-table :deep(.v-data-table-footer__items-per-page .v-field__outline) {
  color: rgba(183, 28, 28, 0.25) !important;
}
.desktop-table :deep(.v-data-table-footer__info) {
  font-weight: 600;
  color: rgba(0, 0, 0, 0.65);
  margin: 0 16px;
}
.desktop-table :deep(.v-data-table-footer__pagination) {
  gap: 4px;
}
.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon) {
  background-color: rgba(183, 28, 28, 0.06);
  border-radius: 8px !important;
  min-width: 32px !important;
  width: 32px;
  height: 32px;
  transition: background-color 0.15s ease;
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
.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon.v-btn--disabled) {
  background-color: rgba(0, 0, 0, 0.03);
  opacity: 0.4;
}
.desktop-table :deep(.v-data-table-footer .v-btn.v-btn--icon.v-btn--disabled .v-icon) {
  color: rgba(0, 0, 0, 0.3);
}
</style>
