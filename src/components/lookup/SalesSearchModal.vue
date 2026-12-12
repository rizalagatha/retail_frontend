<script setup lang="ts">
import { ref, watch } from "vue";
import api from "@/services/api";
import { useToast } from "vue-toastification";

interface Sales {
  kode: string;
  nama: string;
  alamat: string;
}

const emit = defineEmits(["close", "sales-selected"]);
const toast = useToast();

const items = ref<Sales[]>([]);
const totalItems = ref(0);
const loading = ref(true);
const search = ref("");
const options = ref({ page: 1, itemsPerPage: 15 });

const headers = [
  { title: "Kode", key: "kode", sortable: false, width: "160px" },
  { title: "Nama Sales", key: "nama", sortable: false, width: "35%" },
  { title: "Alamat", key: "alamat", sortable: false },
  { title: "", key: "actions", sortable: false, width: "40px" },
];

const loadItems = async ({ page, itemsPerPage }: { page: number; itemsPerPage: number }) => {
  loading.value = true;
  try {
    const response = await api.get("/so-dtf-form/search/sales", {
      params: {
        term: search.value,
        page,
        itemsPerPage,
      },
    });
    if (response.data && Array.isArray(response.data.items)) {
      items.value = response.data.items;
      totalItems.value = response.data.total;
    } else {
      items.value = [];
      totalItems.value = 0;
    }
  } catch (error) {
    console.error("Gagal memuat data sales:", error);
    toast.error("Gagal memuat data sales.");
    items.value = [];
    totalItems.value = 0;
  } finally {
    loading.value = false;
  }
};

const selectSales = (item: Sales) => {
  if (item && item.kode) {
    emit("sales-selected", item);
    emit("close");
  }
};

let searchTimeout: ReturnType<typeof setTimeout>;
watch(search, () => {
  clearTimeout(searchTimeout);
  searchTimeout = setTimeout(() => {
    options.value.page = 1;
    loadItems(options.value);
  }, 500);
});
</script>

<template>
  <v-dialog :model-value="true" @update:model-value="$emit('close')" max-width="950px" persistent>
    <v-card class="d-flex flex-column sales-search-card" style="height: 80vh">
      <!-- Header Gradien Merah -->
      <div class="sales-search-header">
        <div class="header-icon-circle">
          <v-icon icon="mdi-badge-account-outline" size="20" color="white" />
        </div>
        <div class="header-text">
          <div class="header-title">Cari Sales</div>
          <div class="header-subtitle">{{ totalItems }} sales ditemukan</div>
        </div>
        <v-btn icon="mdi-close" variant="text" size="small" color="white" @click="$emit('close')" />
      </div>

      <v-card-text class="pa-4 d-flex flex-column flex-grow-1" style="min-height: 0">
        <v-text-field
          v-model="search"
          label="Cari berdasarkan kode atau nama sales..."
          prepend-inner-icon="mdi-magnify"
          variant="outlined"
          density="compact"
          clearable
          class="mb-3 flex-shrink-0 sales-search-input"
          hide-details
          autofocus
        />

        <v-data-table-server
          v-model:page="options.page"
          v-model:items-per-page="options.itemsPerPage"
          :headers="headers"
          :items="items"
          :items-length="totalItems"
          :loading="loading"
          @update:options="loadItems"
          hover
          class="desktop-table sales-search-table flex-grow-1"
          density="compact"
          fixed-header
          no-data-text=""
        >
          <template #item="{ item }">
            <tr class="sales-row" @click="selectSales(item)">
              <td>
                <div class="d-flex align-center">
                  <v-icon size="16" color="#b71c1c" class="mr-2">mdi-account-tie</v-icon>
                  <span class="font-weight-bold sales-kode">{{ item.kode }}</span>
                </div>
              </td>
              <td>
                <div class="sales-nama">{{ item.nama }}</div>
              </td>
              <td>
                <div class="text-truncate-cell">{{ item.alamat || "-" }}</div>
              </td>
              <td class="text-center">
                <v-icon size="18" class="row-chevron">mdi-chevron-right</v-icon>
              </td>
            </tr>
          </template>

          <template #no-data>
            <div class="empty-sales-state">
              <v-icon size="40">mdi-account-search-outline</v-icon>
              <div class="empty-title">Tidak ada sales ditemukan</div>
              <div class="empty-subtitle">Coba ubah kata kunci pencarian</div>
            </div>
          </template>
        </v-data-table-server>
      </v-card-text>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.sales-search-card {
  overflow: hidden;
}

/* ══════════════ HEADER MODAL ══════════════ */
.sales-search-header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px 14px 20px;
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%);
  flex-shrink: 0;
}

.header-icon-circle {
  flex-shrink: 0;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.22);
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid rgba(255, 255, 255, 0.3);
}

.header-text {
  flex-grow: 1;
  min-width: 0;
}

.header-title {
  color: white;
  font-size: 15px;
  font-weight: 800;
  line-height: 1.3;
}

.header-subtitle {
  color: rgba(255, 255, 255, 0.85);
  font-size: 11.5px;
  font-weight: 500;
  margin-top: 1px;
}

/* ══════════════ INPUT PENCARIAN ══════════════ */
.sales-search-input :deep(.v-field--focused .v-field__outline) {
  color: #b71c1c !important;
}

/* ══════════════ TABEL & BARIS ══════════════ */
.sales-search-table {
  font-size: 11px;
  border: 1px solid rgba(183, 28, 28, 0.15);
  border-radius: 8px;
  overflow: hidden;
}

.sales-search-table :deep(thead tr th) {
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
  font-weight: bold !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 38px !important;
  padding: 0 10px !important;
  border-bottom: none !important;
}

.sales-search-table :deep(td) {
  padding: 0 10px !important;
  height: 34px !important;
}

.sales-row {
  cursor: pointer;
  transition: background-color 0.12s ease;
}

.sales-row:hover {
  background-color: rgba(183, 28, 28, 0.06) !important;
}

.sales-row:active {
  background-color: rgba(183, 28, 28, 0.12) !important;
}

.sales-search-table :deep(tbody tr:nth-child(even)) {
  background-color: rgba(183, 28, 28, 0.02);
}

.sales-kode {
  color: #b71c1c;
}

.sales-nama {
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 260px;
}

.text-truncate-cell {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 340px;
  color: rgba(0, 0, 0, 0.72);
}

.row-chevron {
  color: #bdbdbd;
  transition: color 0.15s ease, transform 0.15s ease;
}

.sales-row:hover .row-chevron {
  color: #b71c1c;
  transform: translateX(2px);
}

/* ══════════════ EMPTY STATE ══════════════ */
.empty-sales-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 48px 16px;
  color: rgba(0, 0, 0, 0.4);
  text-align: center;
}

.empty-sales-state .v-icon {
  color: rgba(183, 28, 28, 0.25);
  margin-bottom: 8px;
}

.empty-title {
  font-size: 14px;
  font-weight: 700;
  color: rgba(0, 0, 0, 0.55);
}

.empty-subtitle {
  font-size: 12px;
  margin-top: 2px;
}

/* ══════════════ PAGINATION FOOTER ══════════════ */
.sales-search-table :deep(.v-data-table-footer) {
  padding: 8px 16px !important;
  border-top: 2px solid rgba(183, 28, 28, 0.15);
  background: linear-gradient(180deg, rgba(183, 28, 28, 0.03) 0%, transparent 100%);
  font-size: 12px;
}

.sales-search-table :deep(.v-data-table-footer__items-per-page .v-field) {
  border-radius: 8px;
  background-color: rgba(183, 28, 28, 0.05);
}

.sales-search-table :deep(.v-data-table-footer__items-per-page .v-field__outline) {
  color: rgba(183, 28, 28, 0.25) !important;
}

.sales-search-table :deep(.v-data-table-footer .v-btn.v-btn--icon) {
  background-color: rgba(183, 28, 28, 0.06);
  border-radius: 8px !important;
  min-width: 32px !important;
  width: 32px;
  height: 32px;
  transition: all 0.15s ease;
}

.sales-search-table :deep(.v-data-table-footer .v-btn.v-btn--icon .v-icon) {
  color: #b71c1c;
}

.sales-search-table :deep(.v-data-table-footer .v-btn.v-btn--icon:not(.v-btn--disabled):hover) {
  background-color: #b71c1c;
}

.sales-search-table
  :deep(.v-data-table-footer .v-btn.v-btn--icon:not(.v-btn--disabled):hover .v-icon) {
  color: #ffffff !important;
}

.sales-search-table :deep(.v-data-table-footer .v-btn.v-btn--icon.v-btn--disabled) {
  background-color: rgba(0, 0, 0, 0.03);
  opacity: 0.4;
}

.sales-search-table :deep(.v-data-table-footer__info) {
  font-weight: 600;
  color: rgba(0, 0, 0, 0.6);
}
</style>
