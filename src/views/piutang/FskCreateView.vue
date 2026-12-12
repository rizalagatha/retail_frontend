<script setup lang="ts">
import { ref, reactive, onMounted, computed, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import { useUiStore } from "@/stores/uiStore";
import { useUnsavedChanges } from "@/composables/useUnsavedChanges";
import api from "@/services/api";
import { format, parseISO } from "date-fns";
import PageLayout from "@/components/PageLayout.vue";
import { isAxiosError } from "axios";
import { formatRupiah } from "@/utils/formatRupiah";
import type { DataTableHeader } from "vuetify";

interface Detail1 {
  jenis: string;
  tgltrf: string;
  kdcus: string;
  nmcus: string;
  alamat: string;
  inv: string;
  nomor: string;
  nominal: number;
}

interface Detail2 {
  jenis: string;
  nominal: number;
  nominalv: number;
}

// --- Inisialisasi ---
const router = useRouter();
const route = useRoute();
const toast = useToast();
const authStore = useAuthStore();
const uiStore = useUiStore();
const { markAsSaved } = useUnsavedChanges();
const MENU_ID = "54";

// --- State ---
const isEditMode = computed(() => !!route.params.nomor);
const pageTitle = computed(() =>
  isEditMode.value ? "Detail / Ubah Form Setoran Kasir" : "Buat Form Setoran Kasir"
);

const totalNominalSetor = computed(() =>
  details2.value.reduce((sum, item) => sum + (Number(item.nominal) || 0), 0)
);

const totalNominalVerifikasi = computed(() =>
  details2.value.reduce((sum, item) => sum + (Number(item.nominalv) || 0), 0)
);

const requiredPermission = computed(() => (isEditMode.value ? "edit" : "insert"));
const isKdcUser = computed(() => authStore.user?.cabang === "KDC");
const isReadOnly = computed(() => route.query.readonly === "true" || isKdcUser.value);

const header = reactive({
  nomor: "",
  tanggal: format(new Date(), "yyyy-MM-dd"),
  cabang: authStore.user?.cabang || "",
  dibuatOleh: authStore.user?.kode || "",
  diverifikasiOleh: "",
  tglVerifikasi: "",
});

const details1 = ref<Detail1[]>([]);
const details2 = ref<Detail2[]>([]);

const isLoading = ref(false);
const isSaving = ref(false);
const isDataLoaded = ref(false);
const isVerified = ref(false);
const isAlreadyExists = ref(false);

const dialogConfirm = reactive({
  show: false,
  title: "",
  text: "",
  onConfirm: () => {},
});

// --- Konfigurasi Tabel ---
const tableHeaders1: DataTableHeader[] = [
  { title: "NO.", key: "no", sortable: false, align: "center", width: "44px" },
  { title: "JENIS SETORAN", key: "jenis", sortable: false, width: "120px" },
  { title: "TGL TRF / GIRO", key: "tgltrf", sortable: false, align: "center", width: "110px" },
  { title: "KD. CUS", key: "kdcus", sortable: false, width: "95px" },
  { title: "NAMA CUSTOMER", key: "nmcus", sortable: false, width: "190px" },
  { title: "ALAMAT", key: "alamat", sortable: false, width: "210px" },
  { title: "NO. INVOICE", key: "inv", sortable: false, width: "145px" },
  { title: "NO. SETOR", key: "nomor", sortable: false, width: "145px" },
  { title: "NOMINAL", key: "nominal", sortable: false, align: "end", width: "130px" },
];

const tableHeaders2: DataTableHeader[] = [
  { title: "NO.", key: "no", sortable: false, align: "center", width: "44px" },
  { title: "JENIS SETORAN", key: "jenis", sortable: false },
  { title: "TOTAL NOMINAL SETOR", key: "nominal", sortable: false, align: "end", width: "180px" },
  { title: "NOMINAL VERIFIKASI", key: "nominalv", sortable: false, align: "end", width: "180px" },
];

// --- Helpers ---
const getRekapRowClass = (item: Detail2): string => {
  if (Number(item.nominalv || 0) !== Number(item.nominal || 0)) {
    return "row-warning-amber";
  }
  return "";
};

// --- Methods ---
const loadData = async () => {
  isLoading.value = true;
  isDataLoaded.value = false;
  isAlreadyExists.value = false;

  try {
    let response;
    if (isEditMode.value) {
      const nomor = route.params.nomor as string;
      response = await api.get(`/fsk-form/${nomor}`);
      const data = response.data;
      header.nomor = data.header.nomor;
      header.tanggal = format(parseISO(data.header.tanggal), "yyyy-MM-dd");
      header.dibuatOleh = data.header.createdBy;
      header.diverifikasiOleh = data.header.verifiedBy;
      header.tglVerifikasi = data.header.verifiedDate
        ? format(parseISO(data.header.verifiedDate), "dd-MM-yyyy")
        : "";
      isVerified.value = !!data.header.verifiedBy;
    } else {
      response = await api.get("/fsk-form/load-initial", { params: { tanggal: header.tanggal } });
    }

    details1.value = response.data.details1 || [];
    details2.value = (response.data.details2 || []).map((d: Partial<Detail2>) => ({
      ...d,
      nominal: Number(d.nominal || 0),
      nominalv: Number(d.nominalv ?? d.nominal ?? 0),
    })) as Detail2[];

    isDataLoaded.value = true;
    markAsSaved();

    if (isVerified.value) {
      toast.warning("Data ini sudah diverifikasi dan tidak bisa diubah.");
    }
  } catch (error: unknown) {
    if (isAxiosError(error)) {
      const message = error.response?.data?.message || "";
      if (message.includes("sudah membuat FSK")) {
        isAlreadyExists.value = true;
      }
      toast.error(message || "Gagal memuat data.");
    } else {
      toast.error("Gagal memuat data.");
    }
  } finally {
    isLoading.value = false;
  }
};

const showConfirmation = (title: string, text: string, onConfirm: () => void) => {
  dialogConfirm.title = title;
  dialogConfirm.text = text;
  dialogConfirm.onConfirm = onConfirm;
  dialogConfirm.show = true;
};

const executeSave = async () => {
  if (isSaving.value) return;
  isSaving.value = true;
  try {
    const payload = {
      header,
      details1: details1.value,
      details2: details2.value,
      isNew: !isEditMode.value,
    };
    const response = await api.post("/fsk-form/save", payload);
    toast.success(response.data.message);
    markAsSaved();

    const nomorFSK = response.data.nomor;
    const url = router.resolve({ name: "FskPrint", params: { nomor: nomorFSK } }).href;
    window.open(url, "_blank");

    router.push({ name: "Fsk" });
  } catch (error: unknown) {
    if (isAxiosError(error)) {
      toast.error(error.response?.data?.message || "Gagal menyimpan data.");
    } else {
      toast.error("Gagal menyimpan data.");
    }
  } finally {
    isSaving.value = false;
  }
};

const handleSave = () => {
  if (details1.value.length === 0) {
    return toast.error("Tidak ada data setoran untuk disimpan.");
  }
  showConfirmation(
    "Konfirmasi Simpan FSK",
    `Simpan Form Setoran Kasir tanggal ${format(
      parseISO(header.tanggal),
      "dd/MM/yyyy"
    )} dengan total ${formatRupiah(totalNominalSetor.value)}?`,
    executeSave
  );
};

const closeForm = () => {
  markAsSaved();
  router.push({ name: "Fsk" });
};

const handleClose = () => {
  if (isReadOnly.value || !isDataLoaded.value) {
    closeForm();
    return;
  }
  showConfirmation(
    "Konfirmasi Tutup",
    "Data yang belum disimpan akan hilang. Yakin ingin menutup form?",
    closeForm
  );
};

watch(
  [details1, details2],
  () => {
    if (isLoading.value || isSaving.value) return;
    if (isDataLoaded.value) {
      uiStore.setUnsavedChanges(true);
    }
  },
  { deep: true }
);

watch(
  () => header.tanggal,
  () => {
    if (!isEditMode.value) {
      loadData();
    }
  }
);

onMounted(() => {
  markAsSaved();

  if (!authStore.can(MENU_ID, requiredPermission.value) && !isKdcUser.value) {
    toast.error(
      `Anda tidak memiliki izin untuk ${isEditMode.value ? "mengubah" : "membuat"} data FSK.`
    );
    router.push({ name: "Fsk" });
    return;
  }
  if (isEditMode.value) {
    loadData();
  } else {
    isLoading.value = false;
  }
});
</script>

<template>
  <PageLayout :title="pageTitle" desktop-mode icon="mdi-cash-multiple">
    <template #header-actions>
      <v-btn
        v-if="!isReadOnly"
        size="small"
        prepend-icon="mdi-content-save"
        class="btn-primary-red"
        :loading="isSaving"
        :disabled="!isDataLoaded || isVerified || isAlreadyExists"
        @click="handleSave"
      >
        Simpan
      </v-btn>
      <v-btn size="small" prepend-icon="mdi-close" class="btn-header-action" @click="handleClose">
        {{ isReadOnly ? "Tutup" : "Batal" }}
      </v-btn>
    </template>

    <div class="form-grid-container">
      <!-- Kolom Kiri: Informasi FSK & Kontrol Muat Data -->
      <div class="left-column">
        <div class="desktop-form-section header-section panel-card">
          <div class="panel-heading">
            <span>Informasi Setoran Kasir</span>
            <div class="d-flex align-center ga-1">
              <v-chip
                v-if="isVerified"
                size="x-small"
                color="green-darken-3"
                variant="flat"
                class="font-weight-bold text-white"
              >
                VERIFIED
              </v-chip>
              <v-chip size="x-small" color="red-darken-4" variant="tonal" class="font-weight-bold">
                {{ header.cabang || "-" }}
              </v-chip>
            </div>
          </div>

          <!-- Blok Info Baca-Saja -->
          <div class="kv-grid">
            <div class="kv-box">
              <span class="kv-label">Nomor FSK</span>
              <span class="kv-value doc-number tabular-num">
                {{ header.nomor || "Otomatis saat simpan" }}
              </span>
            </div>

            <div class="kv-box">
              <span class="kv-label">Store & Kasir Pembuat</span>
              <span class="kv-value">
                {{ header.cabang || "-" }} — {{ header.dibuatOleh || "-" }}
              </span>
            </div>

            <div v-if="isEditMode" class="kv-box">
              <span class="kv-label">Verifikasi Finance</span>
              <span class="kv-value tabular-num">
                {{
                  header.diverifikasiOleh
                    ? `${header.diverifikasiOleh} (${header.tglVerifikasi || "-"})`
                    : "Belum diverifikasi"
                }}
              </span>
            </div>
          </div>

          <v-text-field
            v-model="header.tanggal"
            label="Tanggal Setor"
            type="date"
            variant="outlined"
            density="compact"
            hide-details
            :readonly="isEditMode || isReadOnly"
            class="form-field"
          />

          <v-btn
            v-if="!isReadOnly"
            block
            size="small"
            prepend-icon="mdi-refresh"
            class="btn-load-data"
            :loading="isLoading"
            @click="loadData"
          >
            {{ isEditMode ? "Muat Ulang Data" : "Load Data Harian" }}
          </v-btn>

          <!-- Status Duplikat FSK -->
          <div v-if="isAlreadyExists" class="duplicate-notice">
            <v-icon size="15" class="flex-shrink-0 mt-0.5">mdi-alert-circle-outline</v-icon>
            <span>FSK untuk tanggal ini sudah dibuat. Pembuatan FSK ganda tidak diizinkan.</span>
          </div>

          <!-- Catatan Closing Toko (Ringkas & Natural) -->
          <div class="closing-note">
            <div class="closing-note-title">Catatan Closing Harian</div>
            <div class="closing-note-body">
              FSK dibuat 1 kali per hari setelah operasional toko selesai. Pastikan seluruh
              transaksi Invoice, SO, dan setoran DP hari ini sudah terinput sebelum menyimpan.
            </div>
          </div>
        </div>
      </div>

      <!-- Kolom Kanan: Rincian, Rekapitulasi & Bar Total -->
      <div class="right-column">
        <!-- Tabel 1: Rincian Setoran -->
        <div class="table-panel" style="flex: 2 1 0">
          <div class="table-panel-header">
            <span class="table-panel-title">Rincian Setoran Harian</span>
            <span class="table-count tabular-num">{{ details1.length }} transaksi</span>
          </div>

          <div class="table-wrapper-scroll">
            <v-data-table
              :headers="tableHeaders1"
              :items="details1"
              :loading="isLoading"
              density="compact"
              class="desktop-table detail-table-grid"
              fixed-header
              :items-per-page="-1"
              hide-default-footer
            >
              <template #no-data>
                <div class="empty-table-state">
                  <v-icon size="28" color="red-darken-4" class="opacity-60">
                    {{ isDataLoaded ? "mdi-cash-remove" : "mdi-database-search-outline" }}
                  </v-icon>
                  <div class="empty-title">
                    {{
                      isDataLoaded
                        ? "Tidak ada transaksi setoran pada tanggal ini"
                        : "Data setoran harian belum dimuat"
                    }}
                  </div>
                  <div class="empty-sub">
                    {{
                      isDataLoaded
                        ? "Pastikan seluruh Invoice, SO, dan DP hari ini sudah diinput sebelum closing."
                        : "Pilih tanggal setor lalu klik tombol 'Load Data Harian' di panel kiri."
                    }}
                  </div>
                </div>
              </template>
              <template #item="{ item, index }">
                <tr>
                  <td class="text-center tabular-num">{{ index + 1 }}</td>
                  <td>
                    <span class="jenis-tag">{{ item.jenis }}</span>
                  </td>
                  <td class="text-center tabular-num">
                    {{ item.tgltrf ? format(parseISO(item.tgltrf), "dd/MM/yyyy") : "-" }}
                  </td>
                  <td class="tabular-num">{{ item.kdcus }}</td>
                  <td>{{ item.nmcus }}</td>
                  <td>{{ item.alamat }}</td>
                  <td class="tabular-num">{{ item.inv }}</td>
                  <td class="tabular-num font-weight-bold">{{ item.nomor }}</td>
                  <td class="text-end tabular-num font-weight-bold">
                    {{ formatRupiah(item.nominal) }}
                  </td>
                </tr>
              </template>
            </v-data-table>
          </div>
        </div>

        <!-- Tabel 2: Rekapitulasi Per Jenis Setoran -->
        <div class="table-panel" style="flex: 1 1 0">
          <div class="table-panel-header">
            <span class="table-panel-title">Rekapitulasi Per Jenis Setoran</span>
            <span class="table-count tabular-num">{{ details2.length }} kategori</span>
          </div>

          <div class="table-wrapper-scroll">
            <v-data-table
              :headers="tableHeaders2"
              :items="details2"
              :loading="isLoading"
              density="compact"
              class="desktop-table detail-table-grid"
              fixed-header
              :items-per-page="-1"
              hide-default-footer
            >
              <template #no-data>
                <div class="empty-table-state compact">
                  <v-icon size="22" color="red-darken-4" class="opacity-60"> mdi-sigma </v-icon>
                  <div class="empty-title">
                    {{
                      isDataLoaded
                        ? "Tidak ada rekapitulasi setoran"
                        : "Rekapitulasi otomatis tampil setelah data dimuat"
                    }}
                  </div>
                </div>
              </template>
              <template #item="{ item, index }">
                <tr :class="getRekapRowClass(item)">
                  <td class="text-center tabular-num">{{ index + 1 }}</td>
                  <td class="font-weight-bold">{{ item.jenis }}</td>
                  <td class="text-end tabular-num font-weight-bold">
                    {{ formatRupiah(item.nominal) }}
                  </td>
                  <td class="text-end tabular-num font-weight-bold">
                    {{ formatRupiah(item.nominalv) }}
                  </td>
                </tr>
              </template>
            </v-data-table>
          </div>
        </div>

        <!-- Ringkasan & Bar Total Setoran -->
        <div class="summary-footer-bar">
          <div class="summary-metrics">
            <div class="sum-cell">
              <span class="sum-label">Jumlah Transaksi</span>
              <span class="sum-val tabular-num">{{ details1.length }} setoran</span>
            </div>
            <div class="sum-cell">
              <span class="sum-label">Total Verifikasi</span>
              <span
                class="sum-val tabular-num"
                :class="
                  totalNominalVerifikasi !== totalNominalSetor
                    ? 'text-warning-amber'
                    : 'text-success-green'
                "
              >
                {{ formatRupiah(totalNominalVerifikasi) }}
              </span>
            </div>
            <div class="sum-cell">
              <span class="sum-label">Status Data</span>
              <span
                class="sum-val"
                :class="
                  isAlreadyExists ? 'text-warning-amber' : isDataLoaded ? 'text-success-green' : ''
                "
              >
                {{
                  isAlreadyExists
                    ? "Sudah ada FSK"
                    : isDataLoaded
                    ? "Siap disimpan"
                    : "Belum dimuat"
                }}
              </span>
            </div>
          </div>

          <div class="grand-total-box">
            <span class="gt-label">Total Setoran Kasir</span>
            <span class="gt-amount tabular-num">{{ formatRupiah(totalNominalSetor) }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- Dialog Konfirmasi -->
    <v-dialog v-model="dialogConfirm.show" max-width="420px" persistent>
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

/* Tombol Header & Aksi */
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

.btn-load-data {
  background-color: rgba(183, 28, 28, 0.08) !important;
  color: #b71c1c !important;
  border: 1px solid rgba(183, 28, 28, 0.28) !important;
  font-weight: 700 !important;
  font-size: 11px !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  border-radius: 8px !important;
  height: 32px !important;
}

.btn-load-data:hover {
  background-color: rgba(183, 28, 28, 0.14) !important;
}

.btn-primary-red:focus-visible,
.btn-header-action:focus-visible,
.btn-load-data:focus-visible {
  outline: 2px solid #b71c1c;
  outline-offset: 2px;
}

/* Tata Letak Form Terkunci Satu Layar */
.form-grid-container {
  display: grid;
  grid-template-columns: 320px minmax(0, 1fr);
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
.form-field :deep(input) {
  font-size: 11px !important;
}

/* Notifikasi Duplikat & Catatan Closing Ringkas */
.duplicate-notice {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 8px 10px;
  border-radius: 8px;
  background-color: rgba(183, 28, 28, 0.1);
  border: 1px solid rgba(183, 28, 28, 0.25);
  color: #b71c1c;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.4;
}

.closing-note {
  margin-top: auto;
  padding: 8px 10px;
  border-radius: 8px;
  background-color: rgba(var(--v-theme-on-surface), 0.03);
  border: 1px dashed rgba(var(--v-theme-on-surface), 0.18);
}

.closing-note-title {
  font-size: 10.5px;
  font-weight: 700;
  color: rgba(var(--v-theme-on-surface), 0.78);
  margin-bottom: 3px;
}

.closing-note-body {
  font-size: 10.5px;
  line-height: 1.45;
  color: rgba(var(--v-theme-on-surface), 0.65);
}

/* Panel Tabel Kolom Kanan */
.table-panel {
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

.table-count {
  font-size: 10.5px;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), 0.65);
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
  height: 34px !important;
  border-bottom: 2px solid #8e0000 !important;
  padding: 0 8px !important;
  white-space: nowrap;
}

.desktop-table.detail-table-grid :deep(tbody td) {
  font-size: 11px !important;
  height: 29px !important;
  padding: 0 8px !important;
  white-space: nowrap;
}

.desktop-table.detail-table-grid :deep(tbody tr:nth-child(even) td) {
  background-color: rgba(183, 28, 28, 0.025);
}

.desktop-table.detail-table-grid :deep(tbody tr:hover td) {
  background-color: rgba(183, 28, 28, 0.07) !important;
}

:deep(tr.row-warning-amber td) {
  background-color: rgba(178, 106, 0, 0.08) !important;
  color: #b26a00 !important;
}

.text-warning-amber {
  color: #b26a00 !important;
}

.text-success-green {
  color: #2e7d32 !important;
}

.tabular-num {
  font-variant-numeric: tabular-nums;
}

.jenis-tag {
  display: inline-block;
  padding: 1px 6px;
  border-radius: 4px;
  background-color: rgba(183, 28, 28, 0.08);
  color: #b71c1c;
  font-weight: 700;
  font-size: 10px;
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
  grid-template-columns: repeat(3, minmax(130px, 1fr));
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
  min-width: 320px;
}

.gt-label {
  font-size: 13px;
  font-weight: 700;
}

.gt-amount {
  font-size: 22px;
  font-weight: 800;
  line-height: 1.1;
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

.empty-table-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 28px 16px;
  text-align: center;
}

.empty-table-state.compact {
  padding: 16px 12px;
}

.empty-title {
  font-size: 11.5px;
  font-weight: 700;
  color: rgba(var(--v-theme-on-surface), 0.78);
}

.empty-sub {
  font-size: 10.5px;
  color: rgba(var(--v-theme-on-surface), 0.58);
}
</style>
