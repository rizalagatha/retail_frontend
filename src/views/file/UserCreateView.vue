<script setup lang="ts">
import { ref, onMounted, computed, watch, nextTick } from "vue";
import { useRoute, useRouter } from "vue-router";
import api from "@/services/api";
import PageLayout from "@/components/PageLayout.vue";
import { useToast } from "vue-toastification";
import { useAuthStore } from "@/stores/authStore";
import { useUiStore } from "@/stores/uiStore";
import { useUnsavedChanges } from "@/composables/useUnsavedChanges";
import axios, { AxiosError } from "axios";

const router = useRouter();
const route = useRoute();
const toast = useToast();
const authStore = useAuthStore();
const uiStore = useUiStore();
const { markAsSaved } = useUnsavedChanges();
const MENU_ID = "1";

// --- Interfaces ---
interface Permission {
  id: string;
  nama: string;
  keterangan: string;
  view: boolean;
  insert: boolean;
  edit: boolean;
  delete: boolean;
}

interface Branch {
  gdg_kode: string;
}

interface MenuResponse {
  men_id: string;
  men_nama: string;
  men_keterangan: string;
}

interface ErrorResponse {
  message: string;
}

interface UserForCopy {
  kode: string;
  nama: string;
  cabang: string;
  uid: string;
}

// --- Mode & Route Params ---
const isEditMode = computed(() => !!(route.params.kode && route.params.cabang));
const pageTitle = computed(() =>
  isEditMode.value ? `Ubah User — ${route.params.kode}` : "Tambah User Baru"
);
const requiredPermission = computed(() => (isEditMode.value ? "edit" : "insert"));
const hasAccess = computed(() => authStore.can(MENU_ID, requiredPermission.value));

// --- State ---
const kode = ref("");
const nama = ref("");
const password = ref("");
const showPassword = ref(false);
const cabang = ref("");
const permissions = ref<Permission[]>([]);
const branches = ref<Branch[]>([]);
const menuSearch = ref("");
const onlyNewMenu = ref(false);
const checkAll = ref(false);

const isLoading = ref(false);
const isSaving = ref(false);
const newMenuIds = ref<string[]>([]);

// Copy Permission Dialog
const userListForCopy = ref<UserForCopy[]>([]);
const isCopyMenuVisible = ref(false);
const selectedCopyUser = ref("");
const userListForCopyFormatted = computed(() =>
  userListForCopy.value.map((u) => ({
    ...u,
    label: `[${u.cabang}] ${u.kode} - ${u.nama}`,
  }))
);

// Apply to Others Dialog
const isApplyOthersVisible = ref(false);
const usersInSameCabang = ref<{ kode: string; nama: string; cabang: string }[]>([]);
const selectedTargetUsers = ref<string[]>([]);

// --- Computed ---
const filteredPermissions = computed(() => {
  const q = menuSearch.value.trim().toLowerCase();
  return permissions.value.filter((p) => {
    if (onlyNewMenu.value && !newMenuIds.value.includes(String(p.id))) return false;
    if (!q) return true;
    return String(p.id).toLowerCase().includes(q) || p.nama.toLowerCase().includes(q);
  });
});

const permissionStats = computed(() => {
  let viewCount = 0;
  let insertCount = 0;
  let editCount = 0;
  let deleteCount = 0;
  for (const p of permissions.value) {
    if (p.view) viewCount++;
    if (p.insert) insertCount++;
    if (p.edit) editCount++;
    if (p.delete) deleteCount++;
  }
  return { viewCount, insertCount, editCount, deleteCount };
});

// --- Methods ---
const fetchInitialMenus = async () => {
  try {
    const response = await api.get<MenuResponse[]>("/users/menus");
    permissions.value = response.data.map(
      (menu): Permission => ({
        id: menu.men_id,
        nama: menu.men_keterangan || menu.men_nama,
        keterangan: menu.men_keterangan,
        view: false,
        insert: false,
        edit: false,
        delete: false,
      })
    );
  } catch {
    toast.error("Gagal memuat daftar menu.");
  }
};

const fetchBranches = async () => {
  try {
    const response = await api.get<Branch[]>("/users/branches");
    branches.value = response.data;
    if (branches.value.length > 0 && !cabang.value && !isEditMode.value) {
      if (authStore.user?.cabang === "KDC") {
        cabang.value = branches.value[0].gdg_kode;
      } else {
        cabang.value = authStore.user?.cabang || "";
      }
    }
  } catch (error) {
    console.error("Gagal mengambil data cabang:", error);
  }
};

const checkNewMenus = async () => {
  if (!isEditMode.value || !kode.value || !cabang.value) {
    newMenuIds.value = [];
    return;
  }
  try {
    const res = await api.get<string[]>("/users/new-menus", {
      params: { kode: kode.value, cabang: cabang.value },
    });
    newMenuIds.value = (res.data || []).map(String);
    if (newMenuIds.value.length > 0) {
      toast.warning(`${newMenuIds.value.length} menu baru belum dikonfigurasi untuk user ini.`);
    }
  } catch {
    newMenuIds.value = [];
  }
};

const loadUserDetail = async () => {
  const paramKode = String(route.params.kode || "");
  const paramCabang = String(route.params.cabang || "");
  if (!paramKode || !paramCabang) return;

  isLoading.value = true;
  try {
    const response = await api.get(`/users/${paramKode}/${paramCabang}`);
    const data = response.data;

    if (!data) {
      toast.error(`User ${paramKode} (${paramCabang}) tidak ditemukan.`);
      router.push({ name: "frmUser" });
      return;
    }

    kode.value = paramKode;
    cabang.value = paramCabang;
    nama.value = data.user.user_nama;
    permissions.value = data.permissions;
    password.value = "";
    await checkNewMenus();
    nextTick(() => markAsSaved());
  } catch (error: unknown) {
    const err = error as AxiosError<ErrorResponse>;
    toast.error(err.response?.data?.message || "Gagal memuat data user.");
    router.push({ name: "frmUser" });
  } finally {
    isLoading.value = false;
  }
};

const openCopyFromUser = async () => {
  if (!cabang.value) return toast.error("Pilih cabang terlebih dahulu.");
  isCopyMenuVisible.value = false;
  selectedCopyUser.value = "";
  userListForCopy.value = [];

  try {
    const res = await api.get("/users/users-by-cabang", {
      params: { kasirOnly: true },
    });
    userListForCopy.value = res.data;
    isCopyMenuVisible.value = true;
  } catch {
    toast.error("Gagal memuat daftar user referensi.");
  }
};

const doCopyPermission = async () => {
  if (!selectedCopyUser.value) return toast.error("Pilih user referensi dulu.");
  try {
    const [refCabang, refKode] = selectedCopyUser.value.split("|");
    const res = await api.get("/users/template", {
      params: { kode: refKode, cabang: refCabang },
    });
    permissions.value = (res.data as Permission[]).map((p) => ({ ...p }));
    isCopyMenuVisible.value = false;
    selectedCopyUser.value = "";
    toast.success("Hak akses berhasil disalin.");
  } catch {
    toast.error("Gagal mengambil template hak akses.");
  }
};

const openApplyOthersDialog = async () => {
  try {
    const res = await api.get("/users/users-by-cabang", {
      params: { cabang: cabang.value },
    });
    usersInSameCabang.value = (res.data as UserForCopy[]).filter((u) => u.kode !== kode.value);
    if (usersInSameCabang.value.length === 0) {
      goBackToBrowse();
      return;
    }
    selectedTargetUsers.value = [];
    isApplyOthersVisible.value = true;
  } catch {
    goBackToBrowse();
  }
};

const saveUser = async () => {
  if (!kode.value.trim() || !nama.value.trim() || !cabang.value) {
    toast.error("Kode, Nama, dan Cabang tidak boleh kosong.");
    return;
  }
  if (!isEditMode.value && !password.value) {
    toast.error("Password wajib diisi untuk user baru.");
    return;
  }
  if (!hasAccess.value) {
    toast.error(`Anda tidak memiliki izin untuk ${requiredPermission.value} data user.`);
    return;
  }

  isSaving.value = true;
  try {
    const payload = {
      kode: kode.value.trim(),
      nama: nama.value.trim(),
      password: password.value,
      cabang: cabang.value,
      permissions: permissions.value,
      isNewUser: !isEditMode.value,
    };
    const response = await api.post("/users/save", payload);
    toast.success(response.data.message);
    markAsSaved();

    if (newMenuIds.value.length > 0 && isEditMode.value) {
      await openApplyOthersDialog();
    } else {
      goBackToBrowse();
    }
  } catch (error: unknown) {
    if (axios.isAxiosError<ErrorResponse>(error)) {
      toast.error(error.response?.data?.message || "Gagal menyimpan data.");
    } else {
      toast.error("Gagal menyimpan data.");
    }
  } finally {
    isSaving.value = false;
  }
};

const doApplyToOthers = async () => {
  if (!selectedTargetUsers.value.length) {
    isApplyOthersVisible.value = false;
    goBackToBrowse();
    return;
  }

  isSaving.value = true;
  try {
    const targetUsers = selectedTargetUsers.value.map((uid) => {
      const [targetCabang, targetKode] = uid.split("|");
      return { kode: targetKode, cabang: targetCabang };
    });

    await api.post("/users/apply-new-menus", {
      sourceKode: kode.value,
      sourceCabang: cabang.value,
      targetUsers,
      menuIds: newMenuIds.value,
    });

    toast.success(`Hak akses menu baru diterapkan ke ${targetUsers.length} user.`);
  } catch {
    toast.error("Gagal menerapkan ke user lain.");
  } finally {
    isSaving.value = false;
    isApplyOthersVisible.value = false;
    goBackToBrowse();
  }
};

const toggleCheckAll = () => {
  filteredPermissions.value.forEach((p) => {
    p.view = checkAll.value;
    p.insert = checkAll.value;
    p.edit = checkAll.value;
    p.delete = checkAll.value;
  });
};

const goBackToBrowse = () => {
  markAsSaved();
  router.push({ name: "frmUser" });
};

watch(
  [kode, nama, password, cabang, permissions],
  () => {
    if (isLoading.value || isSaving.value) return;
    if (kode.value || nama.value) {
      uiStore.setUnsavedChanges(true);
    }
  },
  { deep: true }
);

onMounted(async () => {
  markAsSaved();

  if (!hasAccess.value) {
    toast.error(`Anda tidak memiliki izin untuk ${requiredPermission.value} data user.`);
    router.push({ name: "frmUser" });
    return;
  }

  await fetchBranches();

  if (isEditMode.value) {
    await loadUserDetail();
  } else {
    isLoading.value = true;
    await fetchInitialMenus();
    isLoading.value = false;
    nextTick(() => markAsSaved());
  }
});
</script>

<template>
  <PageLayout :title="pageTitle" icon="mdi-account-cog-outline" desktop-mode>
    <template #header-actions>
      <v-btn
        size="small"
        prepend-icon="mdi-content-save"
        class="btn-primary-red"
        :loading="isSaving"
        :disabled="isLoading"
        @click="saveUser"
      >
        Simpan
      </v-btn>
      <v-btn
        size="small"
        prepend-icon="mdi-close"
        class="btn-header-action"
        @click="goBackToBrowse"
      >
        Batal / Tutup
      </v-btn>
    </template>

    <div class="form-grid-container">
      <!-- Kolom Kiri: Identitas User & Template -->
      <div class="left-column">
        <div class="panel-card">
          <div class="panel-heading">
            <span>Identitas Akun User</span>
            <v-chip
              size="x-small"
              :color="isEditMode ? 'amber-darken-3' : 'green-darken-3'"
              variant="flat"
              class="font-weight-bold text-white"
            >
              {{ isEditMode ? "MODE UBAH" : "USER BARU" }}
            </v-chip>
          </div>

          <v-select
            v-model="cabang"
            :items="branches"
            item-title="gdg_kode"
            item-value="gdg_kode"
            label="Cabang / Store *"
            variant="outlined"
            density="compact"
            hide-details
            :disabled="isEditMode || authStore.user?.cabang !== 'KDC'"
            class="form-field"
          />

          <v-text-field
            v-model="kode"
            label="Kode User *"
            placeholder="Contoh: KSR01"
            variant="outlined"
            density="compact"
            hide-details
            :disabled="isEditMode"
            class="form-field"
          />

          <v-text-field
            v-model="nama"
            label="Nama Lengkap User *"
            placeholder="Nama kasir / staff..."
            variant="outlined"
            density="compact"
            hide-details
            class="form-field"
          />

          <v-text-field
            v-model="password"
            label="Password"
            :type="showPassword ? 'text' : 'password'"
            :placeholder="isEditMode ? 'Kosongkan jika tidak diubah' : 'Wajib diisi *'"
            :append-inner-icon="showPassword ? 'mdi-eye-off' : 'mdi-eye'"
            variant="outlined"
            density="compact"
            hide-details
            class="form-field"
            @click:append-inner="showPassword = !showPassword"
          />

          <!-- Salin Template Hak Akses -->
          <div class="sub-box">
            <div class="sub-box-title">Template Hak Akses</div>
            <p class="sub-box-desc">
              Salin pengaturan menu dari user lain yang sudah ada agar lebih cepat.
            </p>
            <v-btn
              block
              size="small"
              prepend-icon="mdi-content-copy"
              class="btn-copy-template"
              :disabled="!cabang || isLoading"
              @click="openCopyFromUser"
            >
              Salin dari User Lain
            </v-btn>
          </div>

          <!-- Notifikasi Menu Baru (Mode Edit) -->
          <div v-if="newMenuIds.length > 0" class="new-menu-notice">
            <div class="d-flex align-center justify-space-between mb-1">
              <span class="font-weight-bold">
                <v-icon size="14" class="me-1">mdi-alert-circle-outline</v-icon>
                {{ newMenuIds.length }} Menu Baru Terdeteksi
              </span>
              <v-checkbox
                v-model="onlyNewMenu"
                label="Filter saja"
                density="compact"
                hide-details
                color="amber-darken-3"
                class="filter-new-chk"
              />
            </div>
            <div>Menu dengan garis kuning di tabel belum pernah diatur untuk user ini.</div>
          </div>

          <!-- Ringkasan Akses -->
          <div class="stats-grid mt-auto">
            <div class="stat-box">
              <span class="stat-label">View</span>
              <span class="stat-val tabular-num">{{ permissionStats.viewCount }}</span>
            </div>
            <div class="stat-box">
              <span class="stat-label">Insert</span>
              <span class="stat-val tabular-num">{{ permissionStats.insertCount }}</span>
            </div>
            <div class="stat-box">
              <span class="stat-label">Update</span>
              <span class="stat-val tabular-num">{{ permissionStats.editCount }}</span>
            </div>
            <div class="stat-box">
              <span class="stat-label">Delete</span>
              <span class="stat-val tabular-num">{{ permissionStats.deleteCount }}</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Kolom Kanan: Matriks Hak Akses Menu -->
      <div class="right-column">
        <div class="table-panel">
          <div class="table-panel-header">
            <div class="d-flex align-center ga-3">
              <span class="table-panel-title">Matriks Hak Akses Menu</span>
              <span class="table-count tabular-num">
                {{ filteredPermissions.length }} dari {{ permissions.length }} menu
              </span>
            </div>

            <div class="d-flex align-center ga-3">
              <v-text-field
                v-model="menuSearch"
                placeholder="Cari ID atau nama menu..."
                prepend-inner-icon="mdi-magnify"
                variant="outlined"
                density="compact"
                hide-details
                clearable
                class="menu-search-field"
                style="width: 230px"
              />
              <v-checkbox
                v-model="checkAll"
                label="Cek Semua"
                density="compact"
                hide-details
                color="red-darken-4"
                class="check-all-box"
                @update:model-value="toggleCheckAll"
              />
            </div>
          </div>

          <div class="table-wrapper-scroll">
            <v-data-table
              :items="filteredPermissions"
              :headers="[
                { title: 'ID', key: 'id', sortable: false, align: 'center', width: '60px' },
                { title: 'NAMA MENU', key: 'nama', sortable: false },
                { title: 'SEMUA', key: 'all', sortable: false, align: 'center', width: '72px' },
                { title: 'VIEW', key: 'view', sortable: false, align: 'center', width: '72px' },
                { title: 'INSERT', key: 'insert', sortable: false, align: 'center', width: '72px' },
                { title: 'UPDATE', key: 'edit', sortable: false, align: 'center', width: '72px' },
                { title: 'DELETE', key: 'delete', sortable: false, align: 'center', width: '72px' },
              ]"
              :loading="isLoading"
              density="compact"
              class="desktop-table permission-table"
              fixed-header
              :items-per-page="-1"
              hide-default-footer
              :row-props="
                (item) => ({
                  class: newMenuIds.includes(String(item.item.id)) ? 'row-new-menu' : '',
                })
              "
            >
              <template #[`item.id`]="{ item }">
                <span class="tabular-num font-weight-bold text-medium-emphasis">
                  {{ item.id }}
                </span>
              </template>

              <template #[`item.nama`]="{ item }">
                <div class="d-flex align-center ga-2">
                  <span>{{ item.nama }}</span>
                  <v-chip
                    v-if="newMenuIds.includes(String(item.id))"
                    size="x-small"
                    color="amber-darken-3"
                    variant="tonal"
                    class="font-weight-bold"
                  >
                    Baru
                  </v-chip>
                </div>
              </template>

              <template #[`item.all`]="{ item }">
                <div class="d-flex justify-center">
                  <v-checkbox-btn
                    :model-value="item.view && item.insert && item.edit"
                    hide-details
                    density="compact"
                    color="blue-grey-darken-1"
                    @update:model-value="
                      (val) => {
                        item.view = !!val;
                        item.insert = !!val;
                        item.edit = !!val;
                      }
                    "
                  />
                </div>
              </template>

              <template #[`item.view`]="{ item }">
                <div class="d-flex justify-center">
                  <v-checkbox-btn
                    v-model="item.view"
                    hide-details
                    density="compact"
                    color="red-darken-4"
                  />
                </div>
              </template>

              <template #[`item.insert`]="{ item }">
                <div class="d-flex justify-center">
                  <v-checkbox-btn
                    v-model="item.insert"
                    hide-details
                    density="compact"
                    color="green-darken-2"
                  />
                </div>
              </template>

              <template #[`item.edit`]="{ item }">
                <div class="d-flex justify-center">
                  <v-checkbox-btn
                    v-model="item.edit"
                    hide-details
                    density="compact"
                    color="amber-darken-3"
                  />
                </div>
              </template>

              <template #[`item.delete`]="{ item }">
                <div class="d-flex justify-center">
                  <v-checkbox-btn
                    v-model="item.delete"
                    hide-details
                    density="compact"
                    color="red-darken-2"
                  />
                </div>
              </template>
            </v-data-table>
          </div>
        </div>
      </div>
    </div>

    <!-- Dialog Salin Hak Akses -->
    <v-dialog v-model="isCopyMenuVisible" max-width="430px">
      <v-card class="dialog-card rounded-lg overflow-hidden">
        <div class="dialog-header">
          <div class="d-flex align-center ga-2">
            <v-icon size="18" color="white">mdi-content-copy</v-icon>
            <span>Salin Hak Akses dari User</span>
          </div>
          <v-btn
            icon="mdi-close"
            variant="text"
            size="small"
            color="white"
            @click="isCopyMenuVisible = false"
          />
        </div>
        <v-card-text class="pa-4">
          <v-select
            v-model="selectedCopyUser"
            :items="userListForCopyFormatted"
            item-title="label"
            item-value="uid"
            label="Pilih User Referensi"
            variant="outlined"
            density="compact"
            hide-details
            class="form-field"
          />
          <div class="text-caption text-medium-emphasis mt-2">
            Seluruh konfigurasi hak akses menu dari user referensi akan disalin ke form ini.
          </div>
        </v-card-text>
        <v-card-actions class="pa-3 dialog-actions">
          <v-spacer />
          <v-btn class="btn-header-action" size="small" @click="isCopyMenuVisible = false">
            Batal
          </v-btn>
          <v-btn class="btn-primary-red" size="small" @click="doCopyPermission">
            Salin Hak Akses
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Dialog Terapkan Menu Baru ke User Lain -->
    <v-dialog v-model="isApplyOthersVisible" max-width="480px" persistent>
      <v-card class="dialog-card rounded-lg overflow-hidden">
        <div class="dialog-header">
          <div class="d-flex align-center ga-2">
            <v-icon size="18" color="white">mdi-account-multiple-plus</v-icon>
            <span>Terapkan Menu Baru ke User Lain</span>
          </div>
        </div>

        <v-card-text class="pa-4">
          <p class="text-caption mb-3">
            Ditemukan <strong>{{ newMenuIds.length }} menu baru</strong> pada user
            <strong>{{ kode }}</strong
            >. Pilih user lain di cabang <strong>{{ cabang }}</strong>
            yang ingin mendapat pengaturan menu baru yang sama:
          </p>

          <div class="d-flex align-center justify-space-between mb-2">
            <span class="text-caption text-medium-emphasis">
              {{ selectedTargetUsers.length }} user dipilih
            </span>
            <v-btn
              size="x-small"
              class="btn-header-action"
              @click="selectedTargetUsers = usersInSameCabang.map((u) => u.cabang + '|' + u.kode)"
            >
              Pilih Semua
            </v-btn>
          </div>

          <v-list
            density="compact"
            class="border rounded"
            max-height="260"
            style="overflow-y: auto"
          >
            <v-list-item
              v-for="u in usersInSameCabang"
              :key="u.cabang + '|' + u.kode"
              :value="u.cabang + '|' + u.kode"
            >
              <template #prepend>
                <v-checkbox-btn
                  :model-value="selectedTargetUsers.includes(u.cabang + '|' + u.kode)"
                  color="red-darken-4"
                  hide-details
                  @update:model-value="
                    (val) => {
                      const uid = u.cabang + '|' + u.kode;
                      if (val) selectedTargetUsers.push(uid);
                      else selectedTargetUsers = selectedTargetUsers.filter((x) => x !== uid);
                    }
                  "
                />
              </template>
              <v-list-item-title class="text-caption font-weight-bold">
                {{ u.nama }}
              </v-list-item-title>
              <v-list-item-subtitle class="text-caption">
                {{ u.kode }} · {{ u.cabang }}
              </v-list-item-subtitle>
            </v-list-item>
          </v-list>
        </v-card-text>

        <v-card-actions class="pa-3 dialog-actions">
          <v-btn
            size="small"
            class="btn-header-action"
            @click="
              isApplyOthersVisible = false;
              goBackToBrowse();
            "
          >
            Lewati
          </v-btn>
          <v-spacer />
          <v-btn
            size="small"
            class="btn-primary-red"
            :disabled="!selectedTargetUsers.length"
            :loading="isSaving"
            @click="doApplyToOthers"
          >
            Terapkan ke {{ selectedTargetUsers.length }} User
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </PageLayout>
</template>

<style scoped>
.form-grid-container,
.dialog-card {
  --v-theme-primary: 183, 28, 28;
  --v-theme-on-primary: 255, 255, 255;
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

.btn-copy-template {
  background-color: rgba(183, 28, 28, 0.08) !important;
  color: #b71c1c !important;
  border: 1px solid rgba(183, 28, 28, 0.28) !important;
  font-weight: 700 !important;
  font-size: 11px !important;
  text-transform: none !important;
  letter-spacing: 0 !important;
  border-radius: 8px !important;
  height: 30px !important;
}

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
  min-height: 0;
  overflow: hidden;
}

.panel-card {
  flex: 1;
  background-color: rgb(var(--v-theme-surface));
  border: 1px solid rgba(183, 28, 28, 0.18);
  border-radius: 10px;
  padding: 12px;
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

.form-field {
  flex: 0 0 auto !important;
}

.form-field :deep(.v-field),
.menu-search-field :deep(.v-field) {
  --v-field-border-radius: 8px;
  min-height: 36px !important;
  font-size: 11px !important;
  border-radius: 8px !important;
  background-color: rgba(183, 28, 28, 0.03) !important;
  box-shadow: none !important;
}

.form-field :deep(.v-field__outline),
.menu-search-field :deep(.v-field__outline) {
  color: #b71c1c;
  --v-field-border-opacity: 0.3;
}

.form-field :deep(.v-field--focused .v-field__outline),
.menu-search-field :deep(.v-field--focused .v-field__outline) {
  --v-field-border-opacity: 1;
}

.form-field :deep(input),
.form-field :deep(.v-label),
.menu-search-field :deep(input) {
  font-size: 11px !important;
}

.sub-box {
  padding: 9px 10px;
  border-radius: 8px;
  border: 1px solid rgba(183, 28, 28, 0.16);
  background-color: rgba(183, 28, 28, 0.02);
}

.sub-box-title {
  font-size: 11px;
  font-weight: 700;
  color: #b71c1c;
}

.sub-box-desc {
  font-size: 10.5px;
  line-height: 1.4;
  color: rgba(var(--v-theme-on-surface), 0.65);
  margin: 3px 0 8px;
}

.new-menu-notice {
  padding: 8px 10px;
  border-radius: 8px;
  background-color: rgba(178, 106, 0, 0.09);
  border-left: 3px solid #b26a00;
  color: #8a5100;
  font-size: 10.5px;
  line-height: 1.4;
}

.filter-new-chk :deep(.v-label) {
  font-size: 10.5px !important;
  font-weight: 700;
}

.stats-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
}

.stat-box {
  padding: 6px 8px;
  border-radius: 8px;
  background-color: rgba(183, 28, 28, 0.04);
  border: 1px solid rgba(183, 28, 28, 0.15);
  text-align: center;
}

.stat-label {
  display: block;
  font-size: 10px;
  font-weight: 600;
  color: rgba(var(--v-theme-on-surface), 0.65);
}

.stat-val {
  font-size: 13px;
  font-weight: 800;
  color: #b71c1c;
}

/* Panel Tabel Kanan */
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
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  background-color: rgba(183, 28, 28, 0.03);
  border-bottom: 1px solid rgba(183, 28, 28, 0.15);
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

.check-all-box :deep(.v-label) {
  font-size: 11px !important;
  font-weight: 700;
  opacity: 1 !important;
}

.table-wrapper-scroll {
  flex: 1 1 0;
  min-height: 0;
  overflow: auto;
}

.desktop-table.permission-table :deep(thead tr th) {
  background-color: #b71c1c !important;
  color: #ffffff !important;
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 11px !important;
  height: 36px !important;
  border-bottom: 2px solid #8e0000 !important;
  padding: 0 8px !important;
}

.desktop-table.permission-table :deep(tbody tr td) {
  font-size: 11px !important;
  height: 30px !important;
  padding: 0 8px !important;
}

.desktop-table.permission-table :deep(tbody tr:nth-child(even) td) {
  background-color: rgba(183, 28, 28, 0.025);
}

.desktop-table.permission-table :deep(tbody tr:hover td) {
  background-color: rgba(183, 28, 28, 0.07) !important;
}

:deep(tr.row-new-menu td) {
  background-color: rgba(178, 106, 0, 0.09) !important;
}

:deep(tr.row-new-menu td:first-child) {
  border-left: 3px solid #b26a00;
}

.dialog-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  background-color: #b71c1c;
  color: #ffffff;
  font-size: 12px;
  font-weight: 700;
}

.dialog-actions {
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  background-color: rgba(183, 28, 28, 0.03);
}

.tabular-num {
  font-variant-numeric: tabular-nums;
}
</style>
