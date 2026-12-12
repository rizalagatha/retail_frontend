<script setup lang="ts">
import { ref, watch, onMounted } from "vue";
import api from "@/services/api";
import { useToast } from "vue-toastification";

interface JenisOrder {
  kode: string;
  nama: string;
}

const emit = defineEmits(["close", "jenis-order-selected"]);
const toast = useToast();

const items = ref<JenisOrder[]>([]);
const loading = ref(true);
const search = ref("");

const headers = [
  { title: "Kode", key: "kode", sortable: false, width: "160px" },
  { title: "Nama Jenis Order", key: "nama", sortable: false },
  { title: "", key: "actions", sortable: false, width: "40px" },
];

const loadItems = async () => {
  loading.value = true;
  try {
    const response = await api.get("/so-dtf-form/search/jenis-order", {
      params: { term: search.value },
    });
    items.value = Array.isArray(response.data) ? response.data : [];
  } catch (error) {
    console.error("Gagal memuat data jenis order:", error);
    toast.error("Gagal memuat data jenis order.");
    items.value = [];
  } finally {
    loading.value = false;
  }
};

const selectJenisOrder = (item: JenisOrder) => {
  if (item && item.kode) {
    emit("jenis-order-selected", item);
    emit("close");
  }
};

let searchTimeout: ReturnType<typeof setTimeout>;
watch(search, () => {
  clearTimeout(searchTimeout);
  searchTimeout = setTimeout(() => {
    loadItems();
  }, 500);
});

onMounted(() => {
  loadItems();
});
</script>

<template>
  <v-dialog :model-value="true" @update:model-value="$emit('close')" max-width="750px" persistent>
    <v-card class="d-flex flex-column jenis-order-card" style="height: 65vh">
      <!-- Header Gradien Merah -->
      <div class="jenis-order-header">
        <div class="header-icon-circle">
          <v-icon icon="mdi-printer-3d-nozzle-outline" size="20" color="white" />
        </div>
        <div class="header-text">
          <div class="header-title">Cari Jenis Order</div>
          <div class="header-subtitle">{{ items.length }} jenis order ditemukan</div>
        </div>
        <v-btn icon="mdi-close" variant="text" size="small" color="white" @click="$emit('close')" />
      </div>

      <v-card-text class="pa-4 d-flex flex-column flex-grow-1" style="min-height: 0">
        <v-text-field
          v-model="search"
          label="Cari berdasarkan kode atau nama jenis order..."
          prepend-inner-icon="mdi-magnify"
          variant="outlined"
          density="compact"
          clearable
          class="mb-3 flex-shrink-0 jenis-order-input"
          hide-details
          autofocus
        />

        <v-data-table
          :headers="headers"
          :items="items"
          :loading="loading"
          hover
          class="desktop-table jenis-order-table flex-grow-1"
          density="compact"
          fixed-header
          :items-per-page="-1"
          no-data-text=""
        >
          <template #item="{ item }">
            <tr class="jenis-order-row" @click="selectJenisOrder(item)">
              <td>
                <div class="d-flex align-center">
                  <v-icon size="16" color="#b71c1c" class="mr-2">mdi-tag-outline</v-icon>
                  <span class="font-weight-bold jenis-order-kode">{{ item.kode }}</span>
                </div>
              </td>
              <td>
                <div class="jenis-order-nama">{{ item.nama }}</div>
              </td>
              <td class="text-center">
                <v-icon size="18" class="row-chevron">mdi-chevron-right</v-icon>
              </td>
            </tr>
          </template>

          <template #no-data>
            <div class="empty-state">
              <v-icon size="40">mdi-tag-search-outline</v-icon>
              <div class="empty-title">Tidak ada jenis order ditemukan</div>
              <div class="empty-subtitle">Coba ubah kata kunci pencarian</div>
            </div>
          </template>

          <template #bottom></template>
        </v-data-table>
      </v-card-text>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.jenis-order-card {
  overflow: hidden;
}

/* ══════════════ HEADER MODAL ══════════════ */
.jenis-order-header {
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
.jenis-order-input :deep(.v-field--focused .v-field__outline) {
  color: #b71c1c !important;
}

/* ══════════════ TABEL & BARIS ══════════════ */
.jenis-order-table {
  font-size: 11px;
  border: 1px solid rgba(183, 28, 28, 0.15);
  border-radius: 8px;
  overflow: hidden;
}

.jenis-order-table :deep(thead tr th) {
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
  font-weight: bold !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 38px !important;
  padding: 0 10px !important;
  border-bottom: none !important;
}

.jenis-order-table :deep(td) {
  padding: 0 10px !important;
  height: 36px !important;
}

.jenis-order-row {
  cursor: pointer;
  transition: background-color 0.12s ease;
}

.jenis-order-row:hover {
  background-color: rgba(183, 28, 28, 0.06) !important;
}

.jenis-order-row:active {
  background-color: rgba(183, 28, 28, 0.12) !important;
}

.jenis-order-table :deep(tbody tr:nth-child(even)) {
  background-color: rgba(183, 28, 28, 0.02);
}

.jenis-order-kode {
  color: #b71c1c;
}

.jenis-order-nama {
  font-weight: 600;
}

.row-chevron {
  color: #bdbdbd;
  transition: color 0.15s ease, transform 0.15s ease;
}

.jenis-order-row:hover .row-chevron {
  color: #b71c1c;
  transform: translateX(2px);
}

/* ══════════════ EMPTY STATE ══════════════ */
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 48px 16px;
  color: rgba(0, 0, 0, 0.4);
  text-align: center;
}

.empty-state .v-icon {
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
</style>
