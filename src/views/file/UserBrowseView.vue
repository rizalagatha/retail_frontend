<script setup lang="ts">
import { ref, onMounted, computed } from "vue";
import { useRouter } from "vue-router";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import api from "@/services/api";
import PageLayout from "@/components/PageLayout.vue";
import AppDataTable from "@/components/AppDataTable.vue";
import type { DataTableHeader } from "vuetify";

interface UserRow {
  kode: string;
  nama: string;
  kode_cabang: string;
  nama_cabang: string;
}

interface Branch {
  gdg_kode: string;
}

const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();
const MENU_ID = "1";

const hasViewPermission = computed(() => authStore.can(MENU_ID, "view"));
const canInsert = computed(() => authStore.can(MENU_ID, "insert"));
const canEdit = computed(() => authStore.can(MENU_ID, "edit"));
const isPusat = computed(() => authStore.user?.cabang === "KDC");

// --- State ---
const users = ref<UserRow[]>([]);
const branches = ref<Branch[]>([]);
const selected = ref<UserRow[]>([]);
const isLoading = ref(false);

const filters = ref({
  cabang: isPusat.value ? "ALL" : authStore.user?.cabang || "",
  search: "",
});

const headers: DataTableHeader[] = [
  { title: "Kode User", key: "kode", width: "130px" },
  { title: "Nama User", key: "nama", width: "260px" },
  { title: "Kode Cabang", key: "kode_cabang", align: "center", width: "120px" },
  { title: "Nama Cabang / Store", key: "nama_cabang" },
];

// --- Computed ---
const cabangOptions = computed(() => [
  { title: "Semua Cabang", value: "ALL" },
  ...branches.value.map((b) => ({ title: b.gdg_kode, value: b.gdg_kode })),
]);

const filteredUsers = computed(() => {
  return users.value.filter((u) => {
    if (filters.value.cabang && filters.value.cabang !== "ALL") {
      if (u.kode_cabang !== filters.value.cabang) return false;
    }
    return true;
  });
});

const singleSelected = computed<UserRow | null>(() =>
  selected.value.length === 1 ? selected.value[0] : null
);

// --- Methods ---
const fetchBranches = async () => {
  try {
    const res = await api.get<Branch[]>("/users/branches");
    branches.value = res.data || [];
  } catch (error) {
    console.error("Gagal memuat cabang:", error);
  }
};

const fetchUsers = async () => {
  isLoading.value = true;
  selected.value = [];
  try {
    const res = await api.get("/users", {
      params: {
        cabang: isPusat.value ? undefined : authStore.user?.cabang,
      },
    });
    const raw = Array.isArray(res.data) ? res.data : res.data?.data || [];
    users.value = raw.map((u: Record<string, string>) => ({
      kode: u.kode || u.user_kode || "",
      nama: u.nama || u.user_nama || "",
      kode_cabang: u.kode_cabang || u.cabang || u.user_cab || "",
      nama_cabang: u.nama_cabang || u.gdg_nama || u.kode_cabang || "",
    }));
  } catch {
    toast.error("Gagal memuat daftar user.");
  } finally {
    isLoading.value = false;
  }
};

const handleCreate = () => {
  router.push({ name: "UserCreate" });
};

const handleEdit = (row?: UserRow) => {
  const target = row || singleSelected.value;
  if (!target) return;
  router.push({
    name: "UserEdit",
    params: { cabang: target.kode_cabang, kode: target.kode },
  });
};

const handleRowDblClick = (_event: MouseEvent, { item }: { item: UserRow }) => {
  if (canEdit.value) {
    handleEdit(item);
  }
};

const resetFilters = () => {
  filters.value.cabang = isPusat.value ? "ALL" : authStore.user?.cabang || "";
  filters.value.search = "";
};

onMounted(() => {
  if (!hasViewPermission.value) {
    toast.error("Anda tidak memiliki izin untuk melihat halaman ini.");
    return;
  }
  fetchBranches();
  fetchUsers();
});
</script>

<template>
  <PageLayout title="Master User" icon="mdi-account-group" desktop-mode>
    <template #header-actions>
      <v-btn
        v-if="canInsert"
        size="small"
        prepend-icon="mdi-plus"
        class="btn-primary-red"
        @click="handleCreate"
      >
        Baru
      </v-btn>
      <v-btn
        v-if="canEdit"
        size="small"
        prepend-icon="mdi-pencil"
        class="btn-header-action"
        :disabled="!singleSelected"
        @click="handleEdit()"
      >
        Ubah
      </v-btn>
    </template>

    <div v-if="!hasViewPermission" class="state-container">
      <v-icon size="64" class="mb-4">mdi-lock-outline</v-icon>
      <h3 class="text-h6">Akses Ditolak</h3>
    </div>

    <div v-else class="browse-content">
      <!-- Filter Bar -->
      <div class="filter-section">
        <v-select
          v-model="filters.cabang"
          :items="cabangOptions"
          item-title="title"
          item-value="value"
          label="Cabang"
          density="compact"
          variant="outlined"
          hide-details
          :readonly="!isPusat"
          class="filter-field cabang-field"
        />

        <v-text-field
          v-model="filters.search"
          placeholder="Cari kode atau nama user..."
          prepend-inner-icon="mdi-magnify"
          density="compact"
          variant="outlined"
          hide-details
          clearable
          class="filter-field search-field"
        />

        <v-btn
          size="small"
          prepend-icon="mdi-filter-off-outline"
          class="btn-header-action btn-reset-filter"
          @click="resetFilters"
        >
          Reset Filter
        </v-btn>

        <v-spacer />

        <span class="total-badge tabular-num">
          Total: <strong>{{ filteredUsers.length }}</strong> user
        </span>

        <v-btn
          icon="mdi-refresh"
          variant="text"
          size="small"
          color="red-darken-4"
          :loading="isLoading"
          title="Muat ulang data"
          @click="fetchUsers"
        />
      </div>

      <!-- Tabel Browse -->
      <div class="table-container">
        <AppDataTable
          v-model="selected"
          :headers="headers"
          :items="filteredUsers"
          :search="filters.search"
          :loading="isLoading"
          item-value="kode"
          return-object
          show-select
          select-strategy="single"
          density="compact"
          class="desktop-table header-red fill-height-table"
          fixed-header
          @click:row="
            (_e: MouseEvent, { item }: { item: UserRow }) => {
              selected = [item];
            }
          "
          @dblclick:row="handleRowDblClick"
        >
          <template #[`item.kode`]="{ item }">
            <span class="font-weight-bold text-red-darken-4 tabular-num">{{ item.kode }}</span>
          </template>

          <template #[`item.kode_cabang`]="{ item }">
            <v-chip size="x-small" color="red-darken-4" variant="tonal" class="font-weight-bold">
              {{ item.kode_cabang }}
            </v-chip>
          </template>
        </AppDataTable>
      </div>
    </div>
  </PageLayout>
</template>

<style scoped>
.browse-content {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;
  display: flex;
  flex-direction: column;
  height: calc(100vh - 64px - 32px);
  overflow: hidden;
  font-size: 11px;
}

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

.filter-section {
  flex-shrink: 0;
  padding: 8px 12px !important;
  display: flex;
  align-items: center;
  gap: 10px !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
  border-bottom: 1px solid rgba(183, 28, 28, 0.15) !important;
}

.filter-section :deep(.cabang-field) {
  width: 170px !important;
  min-width: 170px !important;
  flex: 0 0 170px !important;
}

.filter-section :deep(.search-field) {
  width: 280px !important;
  min-width: 280px !important;
  margin-left: 0 !important;
  flex: 0 0 280px !important;
}

.filter-section :deep(.btn-reset-filter) {
  width: auto !important;
  min-width: auto !important;
  height: 28px !important;
  padding: 0 10px !important;
  flex: 0 0 auto !important;
}

.filter-field {
  flex: none;
}

.filter-field :deep(.v-field) {
  --v-field-border-radius: 8px;
  font-size: 11px !important;
  border-radius: 8px !important;
  background-color: rgb(var(--v-theme-surface)) !important;
  box-shadow: none !important;
}

.filter-field :deep(.v-field__outline) {
  color: #b71c1c;
  --v-field-border-opacity: 0.3;
}

.filter-field :deep(.v-field--focused .v-field__outline) {
  --v-field-border-opacity: 1;
}

.filter-field :deep(input),
.filter-field :deep(.v-label) {
  font-size: 11px !important;
}

.total-badge {
  font-size: 11px;
  color: rgba(var(--v-theme-on-surface), 0.72);
}

.table-container {
  flex: 1 1 0;
  min-height: 0;
  padding: 12px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.desktop-table.header-red :deep(thead tr th) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 36px !important;
  border-bottom: 2px solid #8e0000 !important;
}

.desktop-table.header-red :deep(tbody tr td) {
  font-size: 11px !important;
  height: 32px !important;
  cursor: pointer;
}

.desktop-table.header-red :deep(tbody tr:nth-child(even) td) {
  background-color: rgba(183, 28, 28, 0.025);
}

.desktop-table.header-red :deep(tbody tr:hover td) {
  background-color: rgba(183, 28, 28, 0.07) !important;
}

.tabular-num {
  font-variant-numeric: tabular-nums;
}

.state-container {
  height: 100%;
  display: flex;
  justify-content: center;
  align-items: center;
  flex-direction: column;
}
</style>
