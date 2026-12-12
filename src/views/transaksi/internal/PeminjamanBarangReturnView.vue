<script setup lang="ts">
import { ref, reactive, onMounted, computed, nextTick } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import api from "@/services/api";
import { format } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import { AxiosError } from "axios";
import type { DataTableHeader } from "vuetify";

// --- Tipe Data ---
interface ReturnHeader {
  nomorPK: string;
  ref_nomor: string;
  tanggal: string;
  penerima: string;
  pic_peminjam: string;
  keterangan: string;
  cabang: string;
}

interface ReturnItem {
  id: number;
  kode: string;
  nama: string;
  ukuran: string;
  qty_pinjam: number;
  sisa_pinjam: number;
  jumlah_kembali: number;
  barcode: string;
}

interface ApiReturnItem {
  pj_nomor: string;
  pic: string;
  pj_tanggal: string;
  pj_cab: string;
  ref_idrec_dtl: string;
  kode: string;
  ukuran: string;
  nama: string;
  qty_pinjam: number;
  qty_sudah_kembali: number;
  sisa_pinjam: number;
  barcode: string;
}

// --- Inisialisasi & State ---
const route = useRoute();
const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();
const MENU_ID = "56";

const loading = ref(true);
const isSaving = ref(false);
const scannedBarcode = ref("");
const barcodeInputRef = ref<{ focus: () => void } | null>(null);

const formHeader = ref<ReturnHeader>({
  nomorPK: "AUTO",
  ref_nomor: route.params.nomor as string,
  tanggal: format(new Date(), "yyyy-MM-dd"),
  penerima: "",
  pic_peminjam: "",
  keterangan: "",
  cabang: authStore.user?.cabang || "",
});

const dialogConfirm = reactive({
  show: false,
  title: "",
  text: "",
  onConfirm: () => {},
});

const dialogPrint = reactive({
  show: false,
  nomor: "",
});

const items = ref<ReturnItem[]>([]);

const audioSuccess = new Audio("/audio/beep_success.mp3");
const audioError = new Audio("/audio/beep_error.mp3");

// --- Computed ---
const totalSisaPinjam = computed(() =>
  items.value.reduce((sum, item) => sum + (Number(item.sisa_pinjam) || 0), 0)
);

const totalKembali = computed(() =>
  items.value.reduce((sum, item) => sum + (Number(item.jumlah_kembali) || 0), 0)
);

const overReturnCount = computed(
  () =>
    items.value.filter((item) => Number(item.jumlah_kembali || 0) > Number(item.sisa_pinjam || 0))
      .length
);

const headers: DataTableHeader[] = [
  { title: "NO.", key: "no", sortable: false, align: "center", width: "48px" },
  { title: "KODE BARANG", key: "kode", sortable: false, width: "165px" },
  { title: "BARCODE", key: "barcode", sortable: false, width: "130px" },
  { title: "NAMA BARANG", key: "nama", sortable: false, width: "250px" },
  { title: "SIZE", key: "ukuran", sortable: false, align: "center", width: "68px" },
  { title: "SISA PINJAM", key: "sisa_pinjam", sortable: false, align: "end", width: "95px" },
  { title: "JML KEMBALI", key: "jumlah_kembali", sortable: false, align: "end", width: "110px" },
  { title: "AKSI", key: "actions", sortable: false, align: "center", width: "52px" },
];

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

const getRowClass = (item: ReturnItem): string => {
  if (Number(item.jumlah_kembali || 0) > Number(item.sisa_pinjam || 0)) {
    return "row-warning-amber";
  }
  return "";
};

const getReturnQtyClass = (item: ReturnItem): string => {
  const kembali = Number(item.jumlah_kembali || 0);
  const sisa = Number(item.sisa_pinjam || 0);
  if (kembali > sisa) return "text-warning-amber font-weight-bold";
  if (kembali > 0 && kembali === sisa) return "text-success-green font-weight-bold";
  return "";
};

// --- Methods ---
const fetchLoanData = async () => {
  loading.value = true;
  try {
    const response = await api.get(`/pengembalian-barang-form/loan/${formHeader.value.ref_nomor}`);
    if (response.data.length === 0) {
      toast.warning("Semua barang untuk dokumen ini sudah dikembalikan.");
      router.back();
      return;
    }

    items.value = response.data.map((it: ApiReturnItem, index: number) => ({
      ...it,
      id: index,
      sisa_pinjam: Number(it.sisa_pinjam || 0),
      jumlah_kembali: 0,
    }));

    formHeader.value.pic_peminjam = response.data[0].pic;
  } catch (err: unknown) {
    const error = err as AxiosError<{ message?: string }>;
    toast.error(error.response?.data?.message || "Gagal memuat data pinjaman.");
    router.back();
  } finally {
    loading.value = false;
  }
};

const handleBarcodeScan = () => {
  if (!scannedBarcode.value) return;

  const targetItem = items.value.find(
    (i) => i.barcode === scannedBarcode.value || i.kode === scannedBarcode.value
  );

  if (targetItem) {
    if (targetItem.jumlah_kembali < targetItem.sisa_pinjam) {
      targetItem.jumlah_kembali += 1;
      audioSuccess.play().catch(() => {});
      toast.success(`Scan OK: ${targetItem.nama}`, { timeout: 1500 });
    } else {
      audioError.play().catch(() => {});
      toast.warning("Jumlah kembali sudah mencapai batas sisa pinjam.");
    }
  } else {
    audioError.play().catch(() => {});
    toast.error("Barang tidak ditemukan dalam daftar pinjaman ini.");
  }

  scannedBarcode.value = "";
  nextTick(() => barcodeInputRef.value?.focus());
};

const fillAllRemaining = () => {
  items.value.forEach((item) => {
    item.jumlah_kembali = item.sisa_pinjam;
  });
};

const resetAllReturn = () => {
  items.value.forEach((item) => {
    item.jumlah_kembali = 0;
  });
};

const showConfirmation = (title: string, text: string, onConfirm: () => void) => {
  dialogConfirm.title = title;
  dialogConfirm.text = text;
  dialogConfirm.onConfirm = onConfirm;
  dialogConfirm.show = true;
};

const handleTutup = () => {
  const hasInput =
    items.value.some((i) => Number(i.jumlah_kembali || 0) > 0) ||
    Boolean(formHeader.value.penerima) ||
    Boolean(formHeader.value.keterangan);

  showConfirmation(
    "Konfirmasi Tutup",
    hasInput
      ? "Ada data pengembalian yang belum disimpan. Yakin ingin menutup halaman ini?"
      : "Tutup form pengembalian barang?",
    () => router.push({ name: "PeminjamanBarang" })
  );
};

// Tahap 1: Validasi & Munculkan Dialog
const handleSaveRequest = () => {
  if (!formHeader.value.penerima) return toast.error("Nama penerima (Admin) wajib diisi.");

  const validItems = items.value.filter((i) => Number(i.jumlah_kembali || 0) > 0);
  if (validItems.length === 0)
    return toast.error("Masukkan minimal satu barang yang dikembalikan.");

  for (const item of validItems) {
    if (Number(item.jumlah_kembali) > Number(item.sisa_pinjam)) {
      return toast.error(`Jumlah kembali ${item.nama} melebihi sisa pinjam!`);
    }
  }

  showConfirmation(
    "Konfirmasi Simpan Pengembalian",
    `Apakah Anda yakin data pengembalian sudah benar?\nTotal barang kembali: ${totalKembali.value} Pcs`,
    () => executeSave()
  );
};

// Tahap 2: Eksekusi Simpan Permanen
const executeSave = async () => {
  isSaving.value = true;
  try {
    const payload = {
      header: formHeader.value,
      items: items.value.filter((i) => Number(i.jumlah_kembali || 0) > 0),
    };
    const response = await api.post("/pengembalian-barang-form/save", payload);
    toast.success(response.data.message || "Pengembalian berhasil disimpan.");

    dialogPrint.nomor = formHeader.value.ref_nomor;
    dialogPrint.show = true;
  } catch (error) {
    const err = error as AxiosError<{ message?: string }>;
    toast.error(err.response?.data?.message || "Gagal menyimpan pengembalian.");
  } finally {
    isSaving.value = false;
  }
};

const handlePrintAction = (confirm: boolean) => {
  dialogPrint.show = false;
  if (confirm) {
    const routeData = router.resolve({
      name: "PeminjamanBarangPrint",
      params: { nomor: dialogPrint.nomor },
    });
    window.open(routeData.href, "_blank");
  }
  router.push({ name: "PeminjamanBarang" });
};

onMounted(fetchLoanData);
</script>

<template>
  <PageLayout
    title="Entry Pengembalian Barang"
    desktop-mode
    icon="mdi-keyboard-return"
    :menu-id="MENU_ID"
  >
    <template #header-actions>
      <v-btn
        size="small"
        prepend-icon="mdi-content-save"
        class="btn-primary-red"
        :loading="isSaving"
        @click="handleSaveRequest"
      >
        Simpan Pengembalian
      </v-btn>
      <v-btn size="small" prepend-icon="mdi-close" class="btn-header-action" @click="handleTutup">
        Tutup
      </v-btn>
    </template>

    <div v-if="loading" class="state-container">
      <v-progress-circular indeterminate color="red-darken-4" />
    </div>

    <div v-else class="form-grid-container">
      <!-- Kolom Kiri: Informasi Pengembalian -->
      <div class="left-column">
        <div class="desktop-form-section header-section panel-card">
          <div class="panel-heading">
            <span>Informasi Pengembalian</span>
            <v-chip size="x-small" color="red-darken-4" variant="tonal" class="font-weight-bold">
              {{ formHeader.cabang || "-" }}
            </v-chip>
          </div>

          <!-- Blok Info Baca-Saja -->
          <div class="kv-grid">
            <div class="kv-box">
              <span class="kv-label">No. Pengembalian</span>
              <span class="kv-value doc-number">{{ formHeader.nomorPK }}</span>
            </div>
            <div class="kv-box">
              <span class="kv-label">Ref. Nomor Pinjam</span>
              <span class="kv-value doc-number tabular-num">{{ formHeader.ref_nomor }}</span>
            </div>
            <div class="kv-box">
              <span class="kv-label">PIC Peminjam</span>
              <span class="kv-value">{{ formHeader.pic_peminjam || "-" }}</span>
            </div>
          </div>

          <v-text-field
            v-model="formHeader.tanggal"
            label="Tanggal Kembali"
            type="date"
            density="compact"
            variant="outlined"
            hide-details
            class="form-field"
          />

          <v-text-field
            v-model="formHeader.penerima"
            label="Penerima (Admin) *"
            variant="outlined"
            density="compact"
            hide-details
            placeholder="Nama admin yang menerima barang..."
            class="form-field"
          />

          <v-textarea
            v-model="formHeader.keterangan"
            label="Keterangan / Kondisi Barang"
            variant="outlined"
            density="compact"
            hide-details
            rows="4"
            placeholder="Catatan kondisi barang saat kembali..."
            class="form-field"
          />
        </div>
      </div>

      <!-- Kolom Kanan: Scanner, Tabel Barang & Bar Total -->
      <div class="right-column">
        <!-- Bar Scan Barcode -->
        <div class="scanner-wrapper">
          <v-text-field
            ref="barcodeInputRef"
            v-model="scannedBarcode"
            label="Scan Barcode Barang yang Kembali..."
            placeholder="Arahkan scanner barcode lalu tekan Enter..."
            variant="outlined"
            density="compact"
            prepend-inner-icon="mdi-barcode-scan"
            hide-details
            clearable
            autofocus
            class="form-field"
            @keydown.enter.prevent="handleBarcodeScan"
          />
        </div>

        <!-- Panel Tabel Barang -->
        <div class="table-panel">
          <div class="table-panel-header">
            <div class="d-flex align-center ga-3">
              <span class="table-panel-title">Daftar Barang Dipinjam</span>
              <span v-if="overReturnCount > 0" class="legend-amber">
                <span class="legend-dot-amber" />
                {{ overReturnCount }} item melebihi sisa pinjam
              </span>
            </div>

            <div class="d-flex align-center ga-2">
              <v-btn
                size="x-small"
                prepend-icon="mdi-check-all"
                class="btn-header-action"
                @click="fillAllRemaining"
              >
                Kembalikan Semua
              </v-btn>
              <v-btn
                size="x-small"
                prepend-icon="mdi-refresh"
                class="btn-header-action"
                @click="resetAllReturn"
              >
                Reset 0
              </v-btn>
            </div>
          </div>

          <div class="table-wrapper-scroll">
            <v-data-table
              :headers="headers"
              :items="items"
              class="desktop-table detail-table-grid"
              density="compact"
              fixed-header
              :items-per-page="-1"
              hide-default-footer
            >
              <template #item="{ item, index }">
                <tr :class="getRowClass(item)">
                  <td class="text-center tabular-num">{{ index + 1 }}</td>

                  <td class="tabular-num font-weight-bold">{{ item.kode }}</td>

                  <td class="tabular-num">{{ item.barcode }}</td>

                  <td>{{ item.nama }}</td>

                  <td class="text-center">
                    <span v-if="item.ukuran" class="size-tag">{{ item.ukuran }}</span>
                  </td>

                  <td class="text-end tabular-num font-weight-bold">
                    {{ Number(item.sisa_pinjam || 0).toLocaleString("id-ID") }}
                  </td>

                  <td class="text-end">
                    <v-text-field
                      v-model.number="item.jumlah_kembali"
                      type="number"
                      density="compact"
                      hide-details
                      variant="underlined"
                      class="cell-input cell-input-num"
                      :class="getReturnQtyClass(item)"
                      @focus="moveCursorToEnd"
                      @click="moveCursorToEnd"
                    />
                  </td>

                  <td class="text-center">
                    <v-btn
                      icon="mdi-refresh"
                      color="grey-darken-1"
                      variant="text"
                      size="x-small"
                      title="Reset ke 0"
                      @click="items[index].jumlah_kembali = 0"
                    />
                  </td>
                </tr>
              </template>
            </v-data-table>
          </div>
        </div>

        <!-- Ringkasan & Bar Total Kembali -->
        <div class="summary-footer-bar">
          <div class="summary-metrics">
            <div class="sum-cell">
              <span class="sum-label">Total SKU Dipinjam</span>
              <span class="sum-val tabular-num">{{ items.length }} item</span>
            </div>
            <div class="sum-cell">
              <span class="sum-label">Total Sisa Pinjam</span>
              <span class="sum-val tabular-num">
                {{ totalSisaPinjam.toLocaleString("id-ID") }} pcs
              </span>
            </div>
            <div class="sum-cell">
              <span class="sum-label">Sisa Setelah Kembali</span>
              <span
                class="sum-val tabular-num"
                :class="
                  overReturnCount > 0
                    ? 'text-warning-amber'
                    : totalSisaPinjam - totalKembali === 0
                    ? 'text-success-green'
                    : ''
                "
              >
                {{ Math.max(0, totalSisaPinjam - totalKembali).toLocaleString("id-ID") }} pcs
              </span>
            </div>
          </div>

          <div class="grand-total-box">
            <span class="gt-label">Total Kembali</span>
            <span class="gt-amount tabular-num">
              {{ totalKembali.toLocaleString("id-ID") }} <small class="gt-unit">Pcs</small>
            </span>
          </div>
        </div>
      </div>
    </div>

    <!-- Dialog Konfirmasi -->
    <v-dialog v-model="dialogConfirm.show" max-width="450px" persistent>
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

    <!-- Dialog Cetak Setelah Simpan -->
    <v-dialog v-model="dialogPrint.show" max-width="400px" persistent>
      <v-card class="dialog-card rounded-lg overflow-hidden">
        <div class="confirm-title">
          <div class="d-flex align-center ga-2">
            <v-icon size="18" color="white">mdi-check-circle-outline</v-icon>
            <span>Pengembalian Berhasil</span>
          </div>
        </div>
        <v-card-text class="pa-4 confirm-body">
          Pengembalian untuk dokumen <strong>{{ dialogPrint.nomor }}</strong> berhasil disimpan.<br /><br />
          Apakah Anda ingin mencetak Bukti Peminjaman / Pengembalian sekarang?
        </v-card-text>
        <v-card-actions class="pa-3 confirm-actions">
          <v-spacer />
          <v-btn class="btn-header-action" size="small" @click="handlePrintAction(false)">
            Tutup
          </v-btn>
          <v-btn
            class="btn-primary-red"
            size="small"
            prepend-icon="mdi-printer"
            @click="handlePrintAction(true)"
          >
            Ya, Cetak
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

.state-container {
  display: flex;
  align-items: center;
  justify-content: center;
  height: calc(100vh - 64px - 32px);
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

/* Peringatan Melebihi Sisa Pinjam Memakai Amber */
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
