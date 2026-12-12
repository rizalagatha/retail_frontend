<script setup lang="ts">
import { ref, reactive, onMounted, computed, nextTick, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import { useUiStore } from "@/stores/uiStore";
import { useUnsavedChanges } from "@/composables/useUnsavedChanges";
import api from "@/services/api";
import { format, parseISO, isBefore, startOfDay } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import type { AxiosError } from "axios";
import type { DataTableHeader } from "vuetify";

// --- Tipe Data ---
interface Header {
  nomorTerima: string;
  tanggalTerima: string;
  nomorKirim: string;
  tanggalKirim: string;
  gudangAsalKode: string;
  gudangAsalNama: string;
  keterangan: string;
}

interface Item {
  id: number;
  kode: string;
  nama: string;
  ukuran: string;
  barcode: string;
  jumlahKirim: number;
  jumlahTerima: number;
}

// --- Inisialisasi & State ---
const router = useRouter();
const route = useRoute();
const toast = useToast();
const authStore = useAuthStore();
const uiStore = useUiStore();
const { markAsSaved } = useUnsavedChanges();
const MENU_ID = "47";

const pageTitle = "Buat Mutasi Antar Store Terima";
const canView = computed(() => authStore.can(MENU_ID, "view"));
const canInsert = computed(() => authStore.can(MENU_ID, "insert"));

const header = reactive<Header>({
  nomorTerima: "",
  tanggalTerima: format(new Date(), "yyyy-MM-dd"),
  nomorKirim: "",
  tanggalKirim: "",
  gudangAsalKode: "",
  gudangAsalNama: "",
  keterangan: "",
});

const items = ref<Item[]>([]);
const isLoading = ref(true);
const isSaving = ref(false);
const scannedBarcode = ref("");
const barcodeInputRef = ref<{ focus: () => void } | null>(null);

const dialogConfirm = reactive({
  show: false,
  title: "",
  text: "",
  onConfirm: () => {},
});

const tableHeaders: DataTableHeader[] = [
  { title: "NO.", key: "no", sortable: false, align: "center", width: "48px" },
  { title: "KODE BARANG", key: "kode", sortable: false, width: "175px" },
  { title: "NAMA BARANG", key: "nama", sortable: false, width: "265px" },
  { title: "SIZE", key: "ukuran", sortable: false, align: "center", width: "68px" },
  { title: "QTY KIRIM", key: "jumlahKirim", sortable: false, align: "end", width: "95px" },
  { title: "QTY TERIMA", key: "jumlahTerima", sortable: false, align: "end", width: "115px" },
  { title: "BARCODE", key: "barcode", sortable: false, width: "135px" },
  { title: "AKSI", key: "actions", sortable: false, align: "center", width: "52px" },
];

// --- Computed ---
const validItems = computed(() => items.value.filter((i) => i.kode && i.kode.trim() !== ""));

const totalKirim = computed(() =>
  validItems.value.reduce((sum, item) => sum + (Number(item.jumlahKirim) || 0), 0)
);

const totalTerima = computed(() =>
  validItems.value.reduce((sum, item) => sum + (Number(item.jumlahTerima) || 0), 0)
);

const totalSelisih = computed(() => totalKirim.value - totalTerima.value);

const overShippedCount = computed(
  () =>
    validItems.value.filter(
      (item) => Number(item.jumlahTerima || 0) > Number(item.jumlahKirim || 0)
    ).length
);

// --- Helpers ---
const moveCursorToEnd = (event: Event) => {
  const target = event.target as HTMLInputElement | null;
  if (!target) return;
  requestAnimationFrame(() => {
    const len = target.value.length;
    if (target.type === "number") {
      target.type = "text";
      target.setSelectionRange(len, len);
      target.type = "number";
    } else {
      target.setSelectionRange(len, len);
    }
  });
};

const getRowTextColor = (item: Item): string => {
  const terima = Number(item.jumlahTerima || 0);
  const kirim = Number(item.jumlahKirim || 0);
  if (terima > kirim) return "row-warning-amber";
  return "";
};

const getTerimaQtyClass = (item: Item): string => {
  const terima = Number(item.jumlahTerima || 0);
  const kirim = Number(item.jumlahKirim || 0);
  if (terima > kirim) return "text-warning-amber font-weight-bold";
  if (terima === kirim && kirim > 0) return "text-success-green font-weight-bold";
  return "";
};

// --- Methods ---
const handleBarcodeScan = () => {
  const barcode = scannedBarcode.value.trim();
  if (!barcode) return;

  const itemFound = items.value.find((item) => item.barcode === barcode || item.kode === barcode);

  if (itemFound) {
    const newQty = (Number(itemFound.jumlahTerima) || 0) + 1;
    if (newQty > itemFound.jumlahKirim) {
      toast.error("Jumlah terima melebihi jumlah kirim.");
    } else {
      itemFound.jumlahTerima = newQty;
      toast.info(`Jumlah terima untuk ${itemFound.nama} ditambah.`, { timeout: 1500 });
    }
  } else {
    toast.warning("Barcode tidak ditemukan dalam daftar pengiriman ini.");
  }

  scannedBarcode.value = "";
  nextTick(() => barcodeInputRef.value?.focus());
};

const setAllToKirim = () => {
  items.value.forEach((item) => {
    item.jumlahTerima = item.jumlahKirim;
  });
};

const resetAllTerima = () => {
  items.value.forEach((item) => {
    item.jumlahTerima = 0;
  });
};

const validateJumlahTerima = (item: Item) => {
  if ((item.jumlahTerima || 0) < 0) {
    item.jumlahTerima = 0;
  }
  if ((item.jumlahTerima || 0) > item.jumlahKirim) {
    toast.error(`Qty terima ${item.nama} (${item.ukuran}) melebihi qty kirim.`);
    item.jumlahTerima = item.jumlahKirim;
  }
};

const save = () => {
  if (!canInsert.value) {
    toast.error("Anda tidak memiliki izin untuk menyimpan data ini.");
    return;
  }

  const currentValidItems = items.value.filter((i) => i.kode);
  if (currentValidItems.length === 0) return toast.error("Detail barang kosong.");

  if (currentValidItems.some((i) => Number(i.jumlahTerima || 0) > Number(i.jumlahKirim || 0))) {
    return toast.error("Ada jumlah terima yang melebihi jumlah kirim.");
  }

  const terimaItems = currentValidItems.filter((i) => Number(i.jumlahTerima || 0) > 0);
  if (terimaItems.length === 0) {
    return toast.error("Masukkan minimal satu barang yang diterima.");
  }

  const tglTerima = startOfDay(parseISO(header.tanggalTerima));
  const tglKirim = startOfDay(parseISO(header.tanggalKirim));
  if (header.tanggalKirim && isBefore(tglTerima, tglKirim)) {
    return toast.error("Tanggal terima tidak boleh mundur dari tanggal kirim.");
  }

  const selisihText =
    totalSelisih.value > 0 ? `\nSelisih belum diterima: ${totalSelisih.value} pcs` : "";

  showConfirmation(
    "Konfirmasi Simpan Penerimaan",
    `Simpan penerimaan dari ${header.gudangAsalNama} (${header.nomorKirim})?\nTotal diterima: ${totalTerima.value} dari ${totalKirim.value} pcs${selisihText}`,
    executeSave
  );
};

const executeSave = async () => {
  if (!canInsert.value) {
    toast.error("Anda tidak memiliki izin untuk menyimpan data ini.");
    isSaving.value = false;
    return;
  }
  if (isSaving.value) return;

  isSaving.value = true;
  const payload = {
    header,
    items: items.value.filter((i) => (i.jumlahTerima || 0) > 0),
  };

  try {
    const response = await api.post("/mutasi-terima-form/save", payload);
    toast.success(response.data.message);
    markAsSaved();
    router.push({ name: "MutasiTerima" });
  } catch (err: unknown) {
    const error = err as AxiosError<{ message: string }>;
    toast.error(error.response?.data?.message || "Gagal menyimpan data.");
  } finally {
    isSaving.value = false;
  }
};

const showConfirmation = (title: string, text: string, onConfirm: () => void) => {
  dialogConfirm.title = title;
  dialogConfirm.text = text;
  dialogConfirm.onConfirm = onConfirm;
  dialogConfirm.show = true;
};

const closeForm = () => {
  markAsSaved();
  router.push({ name: "MutasiTerima" });
};

const handleCancel = () => {
  showConfirmation(
    "Konfirmasi Batal",
    "Tutup form? Perubahan yang belum disimpan akan hilang.",
    closeForm
  );
};

const handleClose = () => {
  showConfirmation(
    "Konfirmasi Tutup",
    "Tutup form? Perubahan yang belum disimpan akan hilang.",
    closeForm
  );
};

// --- WATCHERS (UNSAVED CHANGES) ---
watch(
  [items, header],
  () => {
    if (isLoading.value || isSaving.value) return;
    uiStore.setUnsavedChanges(true);
  },
  { deep: true }
);

onMounted(async () => {
  markAsSaved();
  if (!canView.value) {
    isLoading.value = false;
    toast.error("Anda tidak memiliki izin untuk mengakses halaman ini.");
    return;
  }

  isLoading.value = true;

  const nomorKirim = route.query.nomorKirim as string;
  if (!nomorKirim) {
    toast.error("Nomor pengiriman tidak valid.");
    router.back();
    return;
  }

  try {
    const response = await api.get(`/mutasi-terima-form/load-from-kirim/${nomorKirim}`);
    const data = response.data;
    Object.assign(header, data.header);
    items.value = data.items.map((item: Omit<Item, "id" | "jumlahTerima">, idx: number) => ({
      ...item,
      id: idx + 1,
      jumlahKirim: Number(item.jumlahKirim || 0),
      jumlahTerima: Number(item.jumlahKirim || 0),
    })) as Item[];
    await nextTick();
    markAsSaved();
  } catch (err: unknown) {
    const error = err as AxiosError<{ message: string }>;
    toast.error(error.response?.data?.message || "Gagal memuat data pengiriman.");
    router.back();
  } finally {
    isLoading.value = false;
  }
});
</script>

<template>
  <PageLayout :title="pageTitle" desktop-mode icon="mdi-package-variant-plus">
    <template #header-actions>
      <v-btn
        v-if="canInsert"
        size="small"
        prepend-icon="mdi-content-save"
        class="btn-primary-red"
        :loading="isSaving"
        @click="save"
      >
        Simpan
      </v-btn>
      <v-btn
        size="small"
        prepend-icon="mdi-refresh"
        class="btn-header-action"
        @click="handleCancel"
      >
        Batal
      </v-btn>
      <v-btn size="small" prepend-icon="mdi-close" class="btn-header-action" @click="handleClose">
        Tutup
      </v-btn>
    </template>

    <div class="form-grid-container">
      <!-- Kolom Kiri: Header Penerimaan -->
      <div class="left-column">
        <div class="desktop-form-section header-section panel-card">
          <div class="panel-heading">
            <span>Informasi Penerimaan Store</span>
            <v-chip size="x-small" color="red-darken-4" variant="tonal" class="font-weight-bold">
              {{ authStore.user?.cabang || "-" }}
            </v-chip>
          </div>

          <!-- Blok Info Baca-Saja -->
          <div class="kv-grid">
            <div class="kv-box">
              <span class="kv-label">No. Terima</span>
              <span class="kv-value doc-number">
                {{ header.nomorTerima || "Otomatis saat simpan" }}
              </span>
            </div>
            <div class="kv-box">
              <span class="kv-label">No. Kirim Asal</span>
              <span class="kv-value doc-number tabular-num">{{ header.nomorKirim || "-" }}</span>
            </div>
            <div class="kv-box">
              <span class="kv-label">Tanggal Kirim</span>
              <span class="kv-value tabular-num">
                {{
                  header.tanggalKirim ? format(parseISO(header.tanggalKirim), "dd/MM/yyyy") : "-"
                }}
              </span>
            </div>
            <div class="kv-box">
              <span class="kv-label">Store / Gudang Pengirim</span>
              <span class="kv-value">
                {{
                  header.gudangAsalKode
                    ? `${header.gudangAsalKode} — ${header.gudangAsalNama}`
                    : header.gudangAsalNama || "-"
                }}
              </span>
            </div>
          </div>

          <v-text-field
            v-model="header.tanggalTerima"
            label="Tanggal Terima *"
            type="date"
            variant="outlined"
            density="compact"
            hide-details
            :readonly="!canInsert"
            class="form-field"
          />

          <!-- Kartu Catatan Kirim -->
          <div class="note-card">
            <div class="note-card-title">Keterangan Pengiriman</div>
            <div class="note-card-body">
              {{ header.keterangan?.trim() || "Tidak ada catatan dari store pengirim." }}
            </div>
          </div>
        </div>
      </div>

      <!-- Kolom Kanan: Scanner, Tabel Barang & Bar Total -->
      <div class="right-column">
        <!-- Bar Scan Barcode -->
        <div class="scanner-wrapper">
          <v-text-field
            ref="barcodeInputRef"
            v-model="scannedBarcode"
            label="Scan Barcode Verifikasi Penerimaan..."
            placeholder="Arahkan scanner barcode lalu tekan Enter..."
            variant="outlined"
            density="compact"
            prepend-inner-icon="mdi-barcode-scan"
            hide-details
            clearable
            autofocus
            :readonly="!canInsert"
            class="form-field"
            @keydown.enter.prevent="handleBarcodeScan"
          />
        </div>

        <!-- Panel Tabel Barang -->
        <div class="table-panel">
          <div class="table-panel-header">
            <div class="d-flex align-center ga-3">
              <span class="table-panel-title">Daftar Barang Diterima</span>
              <span v-if="overShippedCount > 0" class="legend-amber">
                <span class="legend-dot-amber" />
                {{ overShippedCount }} item melebihi qty kirim
              </span>
            </div>

            <div v-if="canInsert" class="d-flex align-center ga-2">
              <v-btn
                size="x-small"
                prepend-icon="mdi-check-all"
                class="btn-header-action"
                @click="setAllToKirim"
              >
                Sesuai Kirim
              </v-btn>
              <v-btn
                size="x-small"
                prepend-icon="mdi-refresh"
                class="btn-header-action"
                @click="resetAllTerima"
              >
                Reset 0
              </v-btn>
            </div>
          </div>

          <div class="table-wrapper-scroll">
            <v-data-table
              :headers="tableHeaders"
              :items="items"
              :loading="isLoading"
              density="compact"
              class="desktop-table detail-table-grid"
              fixed-header
              :items-per-page="-1"
              hide-default-footer
            >
              <template #item="{ item, index }">
                <tr :class="getRowTextColor(item)">
                  <td class="text-center tabular-num">{{ index + 1 }}</td>

                  <td class="tabular-num font-weight-bold">{{ item.kode }}</td>

                  <td>{{ item.nama }}</td>

                  <td class="text-center">
                    <span v-if="item.ukuran" class="size-tag">{{ item.ukuran }}</span>
                  </td>

                  <td class="text-end tabular-num font-weight-bold">
                    {{ Number(item.jumlahKirim || 0).toLocaleString("id-ID") }}
                  </td>

                  <td class="text-end">
                    <v-text-field
                      v-model.number="item.jumlahTerima"
                      type="number"
                      min="0"
                      :max="item.jumlahKirim"
                      variant="underlined"
                      density="compact"
                      hide-details
                      class="cell-input cell-input-num"
                      :class="getTerimaQtyClass(item)"
                      :readonly="!canInsert"
                      @focus="moveCursorToEnd"
                      @click="moveCursorToEnd"
                      @blur="validateJumlahTerima(item)"
                    />
                  </td>

                  <td class="tabular-num">{{ item.barcode }}</td>

                  <td class="text-center">
                    <v-btn
                      v-if="canInsert"
                      icon="mdi-refresh"
                      size="x-small"
                      variant="text"
                      color="grey-darken-1"
                      title="Reset qty terima ke 0"
                      @click="items[index].jumlahTerima = 0"
                    />
                  </td>
                </tr>
              </template>
            </v-data-table>
          </div>
        </div>

        <!-- Ringkasan & Bar Total Diterima -->
        <div class="summary-footer-bar">
          <div class="summary-metrics">
            <div class="sum-cell">
              <span class="sum-label">Total SKU</span>
              <span class="sum-val tabular-num">{{ validItems.length }} item</span>
            </div>
            <div class="sum-cell">
              <span class="sum-label">Total Qty Kirim</span>
              <span class="sum-val tabular-num">
                {{ totalKirim.toLocaleString("id-ID") }} pcs
              </span>
            </div>
            <div class="sum-cell">
              <span class="sum-label">Selisih Penerimaan</span>
              <span
                class="sum-val tabular-num"
                :class="
                  overShippedCount > 0 || totalSelisih > 0
                    ? 'text-warning-amber'
                    : 'text-success-green'
                "
              >
                {{
                  totalSelisih === 0
                    ? "0 pcs (Lengkap)"
                    : `${totalSelisih.toLocaleString("id-ID")} pcs`
                }}
              </span>
            </div>
          </div>

          <div class="grand-total-box">
            <span class="gt-label">Total Diterima</span>
            <span class="gt-amount tabular-num">
              {{ totalTerima.toLocaleString("id-ID") }} <small class="gt-unit">Pcs</small>
            </span>
          </div>
        </div>
      </div>
    </div>

    <!-- Dialog Konfirmasi -->
    <v-dialog v-model="dialogConfirm.show" max-width="430px" persistent>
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
        <v-card-text class="pa-4 confirm-body" style="white-space: pre-line">
          {{ dialogConfirm.text }}
        </v-card-text>
        <v-card-actions class="pa-3 confirm-actions">
          <v-spacer />
          <v-btn class="btn-header-action" size="small" @click="dialogConfirm.show = false">
            Tidak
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
  </PageLayout>
</template>

<style scoped>
/* ==========================================================================
   APLIKASI RETAIL KAOSAN — TEMA MERAH (#B71C1C)
   ========================================================================== */

.form-grid-container,
.dialog-card {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;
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

.btn-header-action {
  background-color: rgba(183, 28, 28, 0.08) !important;
  color: #b71c1c !important;
  border: 1px solid rgba(183, 28, 28, 0.22) !important;
  font-weight: 700 !important;
  font-size: 11px !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  border-radius: 6px !important;
  height: 26px !important;
  padding: 0 10px !important;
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

/* Tata Letak Form Terkunci Satu Layar */
.form-grid-container {
  display: grid;
  grid-template-columns: 330px minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  gap: 12px;
  height: calc(100vh - 64px - 32px);
  padding: 12px;
  overflow: hidden;
}

.left-column,
.right-column {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
  overflow: hidden;
}

/* Panel Kolom Kiri */
.left-column .panel-card {
  background-color: rgb(var(--v-theme-surface)) !important;
  border: 1px solid rgba(183, 28, 28, 0.18) !important;
  border-radius: 10px !important;
  padding: 12px !important;
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow-y: auto;
}

.panel-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 700;
  color: #b71c1c;
  padding-bottom: 6px;
  border-bottom: 1px solid rgba(183, 28, 28, 0.18);
}

/* Blok Info Baca-Saja */
.kv-grid {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.kv-box {
  padding: 6px 10px;
  border-radius: 8px;
  background-color: rgba(var(--v-theme-on-surface), 0.04);
  border-left: 3px solid #b71c1c;
}

.kv-label {
  display: block;
  font-size: 10px;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), 0.65);
}

.kv-value {
  font-size: 11px;
  font-weight: 700;
  color: rgb(var(--v-theme-on-surface));
}

.kv-value.doc-number {
  font-size: 13px;
}

/* Field Outlined Bertint Merah */
.form-field :deep(.v-field) {
  --v-field-border-radius: 8px;
  font-size: 11px !important;
  border-radius: 8px !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
  box-shadow: none !important;
}

.form-field :deep(.v-field__outline) {
  color: #b71c1c;
  --v-field-border-opacity: 0.3;
}

.form-field :deep(.v-field--focused .v-field__outline) {
  --v-field-border-opacity: 1;
}

.form-field :deep(.v-label),
.form-field :deep(input),
.form-field :deep(textarea) {
  font-size: 11px !important;
}

/* Kartu Keterangan Kirim */
.note-card {
  padding: 8px 10px;
  border-radius: 8px;
  background-color: rgba(183, 28, 28, 0.03);
  border: 1px dashed rgba(183, 28, 28, 0.25);
}

.note-card-title {
  font-size: 10px;
  font-weight: 700;
  color: #b71c1c;
  margin-bottom: 3px;
}

.note-card-body {
  font-size: 11px;
  line-height: 1.45;
  color: rgba(var(--v-theme-on-surface), 0.78);
  white-space: pre-line;
}

/* Bar Scan Barcode */
.scanner-wrapper {
  flex-shrink: 0;
  background-color: rgba(183, 28, 28, 0.04);
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid rgba(183, 28, 28, 0.2);
}

/* Panel Tabel Kolom Kanan */
.table-panel {
  flex: 1 1 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
  border: 1px solid rgba(183, 28, 28, 0.18);
  border-radius: 10px;
  overflow: hidden;
  background-color: rgb(var(--v-theme-surface));
}

.table-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  background-color: rgba(183, 28, 28, 0.03);
  border-bottom: 1px solid rgba(183, 28, 28, 0.15);
  flex-shrink: 0;
}

.table-panel-title {
  font-size: 12px;
  font-weight: 700;
  color: #b71c1c;
}

.legend-amber {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 4px;
  background-color: rgba(178, 106, 0, 0.1);
  color: #b26a00;
  font-size: 10px;
  font-weight: 700;
}

.legend-dot-amber {
  width: 7px;
  height: 7px;
  border-radius: 2px;
  background-color: #b26a00;
}

.table-wrapper-scroll {
  overflow: auto;
  flex: 1 1 0;
  min-height: 0;
}

/* Header Tabel Merah Datar */
.desktop-table.detail-table-grid :deep(thead tr th) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 36px !important;
  border-bottom: 2px solid #8e0000 !important;
  padding: 0 8px !important;
  white-space: nowrap;
}

.desktop-table.detail-table-grid :deep(tbody td) {
  font-size: 11px !important;
  height: 30px !important;
  padding: 0 8px !important;
  white-space: nowrap;
}

.desktop-table.detail-table-grid :deep(tbody tr:nth-child(even) td) {
  background-color: rgba(183, 28, 28, 0.025);
}

.desktop-table.detail-table-grid :deep(tbody tr:hover td) {
  background-color: rgba(183, 28, 28, 0.07) !important;
}

/* Peringatan Melebihi Qty Kirim Memakai Amber */
:deep(tr.row-warning-amber td) {
  background-color: rgba(178, 106, 0, 0.08) !important;
  color: #b26a00 !important;
  font-weight: 600;
}

.text-warning-amber,
.text-warning-amber :deep(input) {
  color: #b26a00 !important;
}

.text-success-green,
.text-success-green :deep(input) {
  color: #2e7d32 !important;
}

.tabular-num {
  font-variant-numeric: tabular-nums;
}

.size-tag {
  display: inline-block;
  min-width: 26px;
  padding: 1px 5px;
  border-radius: 4px;
  background-color: rgba(var(--v-theme-on-surface), 0.06);
  font-weight: 700;
  font-size: 10px;
}

/* Input dalam sel tabel */
.cell-input :deep(.v-field) {
  min-height: 26px !important;
  height: 26px !important;
  align-items: center !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
}

.cell-input :deep(input) {
  font-size: 11px !important;
  height: 26px !important;
  min-height: 26px !important;
  padding: 0 4px !important;
}

.cell-input-num :deep(input) {
  text-align: right;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

/* Ringkasan & Bar Total Merah Datar */
.summary-footer-bar {
  flex-shrink: 0;
  display: flex;
  align-items: stretch;
  justify-content: space-between;
  gap: 12px;
  border: 1px solid rgba(183, 28, 28, 0.2);
  border-radius: 10px;
  background-color: rgba(183, 28, 28, 0.03);
  overflow: hidden;
}

.summary-metrics {
  display: grid;
  grid-template-columns: repeat(3, minmax(115px, 1fr));
  gap: 8px;
  padding: 8px 12px;
  align-items: center;
}

.sum-cell {
  display: flex;
  flex-direction: column;
}

.sum-label {
  font-size: 10px;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), 0.65);
}

.sum-val {
  font-size: 12px;
  font-weight: 700;
  color: rgb(var(--v-theme-on-surface));
}

.grand-total-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 10px 18px;
  background-color: #b71c1c;
  color: #ffffff;
  min-width: 280px;
}

.gt-label {
  font-size: 13px;
  font-weight: 700;
}

.gt-amount {
  font-size: 24px;
  font-weight: 800;
  line-height: 1.1;
}

.gt-unit {
  font-size: 13px;
  font-weight: 700;
}

/* Dialog Konfirmasi */
.confirm-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  background-color: #b71c1c;
  color: #ffffff;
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
</style>
