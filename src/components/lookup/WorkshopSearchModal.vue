<script setup lang="ts">
import { ref, watch, onMounted } from "vue";
import api from "@/services/api";
import { useToast } from "vue-toastification";

interface Workshop {
  kode: string;
  nama: string;
}

const emit = defineEmits(["close", "workshop-selected"]);
const toast = useToast();

const items = ref<Workshop[]>([]);
const loading = ref(true);
const search = ref("");

const headers = [
  { title: "Kode", key: "kode", sortable: false, width: "160px" },
  { title: "Nama Workshop", key: "nama", sortable: false },
  { title: "", key: "actions", sortable: false, width: "40px" },
];

const loadItems = async () => {
  loading.value = true;
  try {
    const response = await api.get("/so-dtf-form/search/workshop", {
      params: { term: search.value },
    });
    items.value = Array.isArray(response.data) ? response.data : [];
  } catch (error) {
    console.error("Gagal memuat data workshop:", error);
    toast.error("Gagal memuat data workshop.");
    items.value = [];
  } finally {
    loading.value = false;
  }
};

const selectWorkshop = (item: Workshop) => {
  if (item && item.kode) {
    emit("workshop-selected", item);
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
    <v-card class="d-flex flex-column workshop-card" style="height: 65vh">
      <!-- Header Gradien Merah -->
      <div class="workshop-header">
        <div class="header-icon-circle">
          <v-icon icon="mdi-store-cog-outline" size="20" color="white" />
        </div>
        <div class="header-text">
          <div class="header-title">Cari Workshop</div>
          <div class="header-subtitle">{{ items.length }} workshop ditemukan</div>
        </div>
        <v-btn icon="mdi-close" variant="text" size="small" color="white" @click="$emit('close')" />
      </div>

      <v-card-text class="pa-4 d-flex flex-column flex-grow-1" style="min-height: 0">
        <v-text-field
          v-model="search"
          label="Cari berdasarkan kode atau nama workshop..."
          prepend-inner-icon="mdi-magnify"
          variant="outlined"
          density="compact"
          clearable
          class="mb-3 flex-shrink-0 workshop-input"
          hide-details
          autofocus
        />

        <v-data-table
          :headers="headers"
          :items="items"
          :loading="loading"
          hover
          class="desktop-table workshop-table flex-grow-1"
          density="compact"
          fixed-header
          :items-per-page="-1"
          no-data-text=""
        >
          <template #item="{ item }">
            <tr class="workshop-row" @click="selectWorkshop(item)">
              <td>
                <div class="d-flex align-center">
                  <v-icon size="16" color="#b71c1c" class="mr-2">mdi-factory</v-icon>
                  <span class="font-weight-bold workshop-kode">{{ item.kode }}</span>
                </div>
              </td>
              <td>
                <div class="workshop-nama">{{ item.nama }}</div>
              </td>
              <td class="text-center">
                <v-icon size="18" class="row-chevron">mdi-chevron-right</v-icon>
              </td>
            </tr>
          </template>

          <template #no-data>
            <div class="empty-state">
              <v-icon size="40">mdi-store-search-outline</v-icon>
              <div class="empty-title">Tidak ada workshop ditemukan</div>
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
.workshop-card {
  overflow: hidden;
}

/* ══════════════ HEADER MODAL ══════════════ */
.workshop-header {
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
.workshop-input :deep(.v-field--focused .v-field__outline) {
  color: #b71c1c !important;
}

/* ══════════════ TABEL & BARIS ══════════════ */
.workshop-table {
  font-size: 11px;
  border: 1px solid rgba(183, 28, 28, 0.15);
  border-radius: 8px;
  overflow: hidden;
}

.workshop-table :deep(thead tr th) {
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%) !important;
  color: #ffffff !important;
  font-weight: bold !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 38px !important;
  padding: 0 10px !important;
  border-bottom: none !important;
}

.workshop-table :deep(td) {
  padding: 0 10px !important;
  height: 36px !important;
}

.workshop-row {
  cursor: pointer;
  transition: background-color 0.12s ease;
}

.workshop-row:hover {
  background-color: rgba(183, 28, 28, 0.06) !important;
}

.workshop-row:active {
  background-color: rgba(183, 28, 28, 0.12) !important;
}

.workshop-table :deep(tbody tr:nth-child(even)) {
  background-color: rgba(183, 28, 28, 0.02);
}

.workshop-kode {
  color: #b71c1c;
}

.workshop-nama {
  font-weight: 600;
}

.row-chevron {
  color: #bdbdbd;
  transition: color 0.15s ease, transform 0.15s ease;
}

.workshop-row:hover .row-chevron {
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
