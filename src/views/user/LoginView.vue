<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import api from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { useToast } from "vue-toastification";
import { useRouter, useRoute } from "vue-router";
import type { AxiosError } from "axios";
import { useTheme } from "vuetify";

import logoUrl from "@/assets/logo.png";
import heroImage from "@/assets/login-hero.jpg";

interface Branch {
  kode: string;
  nama: string;
}

const toast = useToast();
const router = useRouter();
const route = useRoute();
const theme = useTheme();
const authStore = useAuthStore();

const currentYear = new Date().getFullYear();

// --- STATE ---
const kodeUser = ref("");
const password = ref("");
const isLoading = ref(false);
const showPassword = ref(false);
const loginError = ref("");
const capsLockOn = ref(false);

const isBranchDialogVisible = ref(false);
const branchList = ref<Branch[]>([]);
const tempToken = ref("");
const selectedCabang = ref<string | null>(null);

const isChangePasswordVisible = ref(false);
const newPassword = ref("");
const confirmPassword = ref("");
const showNewPassword = ref(false);

const passwordMismatch = computed(
  () => confirmPassword.value !== "" && newPassword.value !== confirmPassword.value
);

onMounted(() => {
  const savedTheme = localStorage.getItem("kaosan-theme");
  if (savedTheme) {
    theme.global.name.value = savedTheme;
  }
});

// Hanya terima path internal agar redirect tidak bisa diarahkan ke tempat lain
const redirectTarget = (): string => {
  const target = route.query.redirect;
  return typeof target === "string" && target.startsWith("/") ? target : "/";
};

const onPasswordKey = (event: KeyboardEvent) => {
  capsLockOn.value = event.getModifierState("CapsLock");
};

// --- LOGIC ---
const handleLogin = async () => {
  if (isLoading.value) return;

  const user = kodeUser.value.trim();
  if (!user || !password.value) {
    loginError.value = "User ID dan password harus diisi.";
    return;
  }

  loginError.value = "";
  isLoading.value = true;
  try {
    const response = await api.post("/auth/login", {
      kodeUser: user,
      password: password.value,
    });

    // CASE 1: Password kedaluwarsa (3 bulan)
    if (response.data.requiresPasswordChange) {
      tempToken.value = response.data.tempToken;
      isChangePasswordVisible.value = true;
      toast.warning(response.data.message);
      return;
    }

    // CASE 2: Perlu memilih cabang
    if (response.data.requiresBranchSelection) {
      branchList.value = response.data.branches;
      tempToken.value = response.data.tempToken;
      isBranchDialogVisible.value = true;
      return;
    }

    // CASE 3: Login normal
    authStore.setLoginData(response.data.data);
    toast.success("Login berhasil!");
    void router.push(redirectTarget());
  } catch (err) {
    const error = err as AxiosError<{ message: string }>;
    loginError.value = error.response?.data?.message || "Terjadi kesalahan saat login.";
  } finally {
    isLoading.value = false;
  }
};

const closeChangePassword = () => {
  isChangePasswordVisible.value = false;
  newPassword.value = "";
  confirmPassword.value = "";
  tempToken.value = "";
};

const handleChangePassword = async () => {
  if (isLoading.value) return;
  if (newPassword.value.length < 4) {
    toast.error("Password minimal 4 karakter.");
    return;
  }
  if (newPassword.value !== confirmPassword.value) {
    toast.error("Konfirmasi password tidak cocok.");
    return;
  }

  isLoading.value = true;
  try {
    await api.post("/auth/change-expired-password", {
      tempToken: tempToken.value,
      newPassword: newPassword.value,
    });

    toast.success("Password berhasil diperbarui! Silakan login kembali.");
    closeChangePassword();
    password.value = ""; // kosongkan password lama agar user mengetik yang baru
  } catch (err) {
    const error = err as AxiosError<{ message: string }>;
    toast.error(error.response?.data?.message || "Gagal memperbarui password.");
  } finally {
    isLoading.value = false;
  }
};

const closeBranchDialog = () => {
  isBranchDialogVisible.value = false;
  selectedCabang.value = null;
  tempToken.value = "";
};

const handleBranchSelect = async () => {
  if (!selectedCabang.value || isLoading.value) return;

  isLoading.value = true;
  isBranchDialogVisible.value = false;
  try {
    const response = await api.post("/auth/select-branch", {
      tempToken: tempToken.value,
      selectedCabang: selectedCabang.value,
    });
    authStore.setLoginData(response.data);
    toast.success(`Login cabang ${selectedCabang.value} berhasil!`);
    void router.push(redirectTarget());
    selectedCabang.value = null;
    tempToken.value = "";
  } catch (err) {
    const error = err as AxiosError<{ message: string }>;
    toast.error(error.response?.data?.message || "Gagal finalisasi login.");
    // Gagal: buka lagi dialog supaya user bisa mencoba ulang tanpa login dari awal
    isBranchDialogVisible.value = true;
  } finally {
    isLoading.value = false;
  }
};
</script>

<template>
  <v-container fluid class="pa-0 login-wrapper">
    <v-row no-gutters class="login-row">
      <v-col cols="12" md="7" lg="8" class="d-none d-md-block hero-container">
        <v-img :src="heroImage" cover class="hero-img" alt="Interior toko Kaosan">
          <template #placeholder>
            <div class="d-flex align-center justify-center fill-height bg-grey-lighten-4">
              <v-progress-circular indeterminate color="red-darken-4"></v-progress-circular>
            </div>
          </template>
          <div
            class="hero-overlay"
            :class="{ 'dark-overlay': theme.global.current.value.dark }"
          ></div>
        </v-img>
      </v-col>

      <v-col cols="12" md="5" lg="4" class="form-side d-flex flex-column">
        <header class="brand-header">
          <img :src="logoUrl" alt="Kaosan" height="48" />
        </header>

        <main class="form-main">
          <div class="form-box">
            <h1 class="form-title">Masuk</h1>
            <p class="form-sub">Aplikasi Kaosan Retail untuk transaksi, stok, dan laporan toko.</p>

            <div v-if="loginError" class="login-msg" role="alert">{{ loginError }}</div>

            <v-form @submit.prevent="handleLogin">
              <div class="field">
                <label for="kode-user" class="field-label">User ID</label>
                <v-text-field
                  id="kode-user"
                  v-model="kodeUser"
                  placeholder="Masukkan kode user"
                  autocomplete="username"
                  autocapitalize="off"
                  spellcheck="false"
                  variant="outlined"
                  density="default"
                  hide-details
                  class="login-field"
                  autofocus
                  @update:model-value="loginError = ''"
                ></v-text-field>
              </div>

              <div class="field">
                <label for="password" class="field-label">Password</label>
                <v-text-field
                  id="password"
                  v-model="password"
                  placeholder="Masukkan password"
                  :type="showPassword ? 'text' : 'password'"
                  autocomplete="current-password"
                  variant="outlined"
                  density="default"
                  hide-details
                  class="login-field"
                  @keydown="onPasswordKey"
                  @keyup="onPasswordKey"
                  @blur="capsLockOn = false"
                  @update:model-value="loginError = ''"
                >
                  <template #append-inner>
                    <button
                      type="button"
                      class="reveal"
                      :aria-pressed="showPassword"
                      @click="showPassword = !showPassword"
                    >
                      {{ showPassword ? "Sembunyikan" : "Tampilkan" }}
                    </button>
                  </template>
                </v-text-field>
                <div v-if="capsLockOn" class="field-hint" role="status">Caps Lock aktif</div>
              </div>

              <v-btn
                type="submit"
                block
                variant="flat"
                class="btn-login text-none"
                :loading="isLoading"
              >
                Masuk
              </v-btn>
            </v-form>
          </div>
        </main>

        <footer class="form-footer">
          <router-link to="/" class="back-link">Kembali ke beranda</router-link>
          <span>&copy; {{ currentYear }} IT Kencana Print</span>
        </footer>
      </v-col>
    </v-row>

    <v-dialog v-model="isBranchDialogVisible" persistent max-width="400px">
      <v-card class="dlg-red">
        <div class="dlg-head">
          <span><v-icon size="18" class="me-2">mdi-store-outline</v-icon>Pilih lokasi kerja</span>
        </div>
        <v-card-text class="pa-5">
          <p class="dlg-text mb-4">
            Akun <strong>{{ kodeUser }}</strong> terdaftar di beberapa cabang.
          </p>
          <v-select
            v-model="selectedCabang"
            :items="branchList"
            item-title="nama"
            item-value="kode"
            label="Cabang"
            variant="outlined"
            density="comfortable"
            color="red-darken-4"
            hide-details
          ></v-select>
        </v-card-text>
        <v-divider></v-divider>
        <v-card-actions class="pa-3 dlg-foot">
          <v-spacer></v-spacer>
          <v-btn variant="text" class="text-none" @click="closeBranchDialog">Batal</v-btn>
          <v-btn
            variant="flat"
            color="red-darken-4"
            class="px-6 text-none"
            :disabled="!selectedCabang"
            @click="handleBranchSelect"
          >
            Lanjut
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="isChangePasswordVisible" persistent max-width="440px">
      <v-card class="dlg-red">
        <div class="dlg-head">
          <span
            ><v-icon size="18" class="me-2">mdi-shield-alert</v-icon>Password perlu diganti</span
          >
        </div>
        <v-card-text class="pa-5">
          <p class="dlg-text mb-4">
            Password Anda sudah digunakan lebih dari <strong>3 bulan</strong>. Demi keamanan, buat
            password baru untuk melanjutkan.
          </p>

          <v-form @submit.prevent="handleChangePassword">
            <div class="field">
              <label for="new-password" class="field-label">Password baru</label>
              <v-text-field
                id="new-password"
                v-model="newPassword"
                :type="showNewPassword ? 'text' : 'password'"
                placeholder="Masukkan password baru"
                autocomplete="new-password"
                variant="outlined"
                density="comfortable"
                hide-details
                class="login-field"
              >
                <template #append-inner>
                  <button
                    type="button"
                    class="reveal"
                    :aria-pressed="showNewPassword"
                    @click="showNewPassword = !showNewPassword"
                  >
                    {{ showNewPassword ? "Sembunyikan" : "Tampilkan" }}
                  </button>
                </template>
              </v-text-field>
            </div>

            <div class="field">
              <label for="confirm-password" class="field-label">Konfirmasi password baru</label>
              <v-text-field
                id="confirm-password"
                v-model="confirmPassword"
                :type="showNewPassword ? 'text' : 'password'"
                placeholder="Ulangi password baru"
                autocomplete="new-password"
                variant="outlined"
                density="comfortable"
                hide-details="auto"
                :error-messages="passwordMismatch ? ['Konfirmasi password tidak cocok'] : []"
                class="login-field"
              ></v-text-field>
            </div>

            <v-btn
              type="submit"
              block
              variant="flat"
              class="btn-login text-none"
              :loading="isLoading"
              :disabled="!newPassword || newPassword !== confirmPassword"
            >
              Perbarui dan masuk kembali
            </v-btn>
          </v-form>
        </v-card-text>
        <v-divider></v-divider>
        <v-card-actions class="pa-3 dlg-foot">
          <v-spacer></v-spacer>
          <v-btn variant="text" class="text-none" @click="closeChangePassword">Batal</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-container>
</template>

<style scoped>
.login-wrapper {
  min-height: 100vh;
  min-height: 100dvh;
  display: flex;
  background-color: #faf6f4;
}
.login-row {
  flex: 1 1 auto;
}

/* Foto */
.hero-container {
  position: relative;
  overflow: hidden;
  background-color: #e9dfdb;
}
.hero-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.hero-overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.dark-overlay {
  background-color: rgba(0, 0, 0, 0.4);
}

/* Sisi form: krem tanpa kartu, rata kiri */
.form-side {
  --gutter: clamp(32px, 5vw, 72px);
  position: relative;
  min-width: 0;
  background-color: #faf6f4;
  color: #1f1a19;
}

/* Satu-satunya ciri khas: garis jahitan di tepi foto (lihat DESIGN.md 5.10) */
.form-side::before {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: 14px;
  width: 2px;
  background: repeating-linear-gradient(to bottom, #b71c1c 0 9px, transparent 9px 16px);
  opacity: 0.7;
  pointer-events: none;
}

.brand-header {
  padding: 32px var(--gutter) 0;
}
.brand-header img {
  display: block;
}
.form-main {
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  padding: 32px var(--gutter) 4vh;
}
.form-box {
  width: 100%;
  max-width: 440px;
}
.form-title {
  margin: 0 0 8px;
  font-size: 36px;
  font-weight: 800;
  line-height: 1.1;
  letter-spacing: -0.02em;
}
.form-sub {
  margin: 0 0 32px;
  font-size: 15px;
  line-height: 1.5;
  color: #6f6663;
}

.form-footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px 16px;
  padding: 0 var(--gutter) 24px;
  font-size: 12px;
  color: #6f6663;
}
.back-link {
  font-weight: 600;
  color: #1f1a19;
  text-decoration: none;
}
.back-link:hover {
  text-decoration: underline;
}

/* Field: putih, garis tipis, merah saat fokus. Tanpa ikon di dalam field */
.field {
  margin-bottom: 18px;
}
.field-label {
  display: block;
  margin-bottom: 6px;
  font-size: 13px;
  font-weight: 600;
  color: #1f1a19;
}
.field-hint {
  margin-top: 4px;
  font-size: 12px;
  font-weight: 600;
  color: #8a5200;
}
.login-field :deep(.v-field) {
  --v-field-border-radius: 6px;
  border-radius: 6px !important;
  background-color: #ffffff !important;
  box-shadow: none !important;
}
.login-field :deep(.v-field__outline) {
  color: #1f1a19;
  --v-field-border-opacity: 0.22;
}
.login-field :deep(.v-field--focused .v-field__outline) {
  color: #b71c1c;
  --v-field-border-opacity: 1;
}
.login-field :deep(input) {
  color: #1f1a19;
}

/* Tampilkan / sembunyikan password sebagai teks, bukan ikon */
.reveal {
  padding: 4px 8px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  font-size: 12px;
  font-weight: 600;
  color: #b71c1c;
  cursor: pointer;
}
.reveal:hover {
  text-decoration: underline;
}

/* Pesan gagal: amber, bukan merah (DESIGN.md 10.7) */
.login-msg {
  margin-bottom: 18px;
  padding: 10px 12px;
  border-left: 3px solid #b26a00;
  background-color: rgba(178, 106, 0, 0.1);
  font-size: 13px;
  line-height: 1.4;
  color: #1f1a19;
}

/* Tombol: merah datar */
.btn-login {
  height: 52px;
  border-radius: 6px;
  font-size: 15px;
  font-weight: 700;
  letter-spacing: 0;
  box-shadow: none;
  background: #b71c1c !important;
  color: #ffffff !important;
}
.btn-login:hover {
  background: #8e0000 !important;
}
.btn-login:focus-visible,
.back-link:focus-visible,
.reveal:focus-visible {
  outline: 2px solid #b71c1c;
  outline-offset: 2px;
}

/* Dialog */
.dlg-red {
  border-radius: 12px;
  overflow: hidden;
}
.dlg-head {
  display: flex;
  align-items: center;
  padding: 10px 16px;
  background: linear-gradient(135deg, #b71c1c 0%, #8e0000 100%);
  color: #ffffff;
  font-size: 13px;
  font-weight: 700;
}
.dlg-text {
  font-size: 13px;
  line-height: 1.5;
}
.dlg-foot {
  background-color: rgba(183, 28, 28, 0.03);
}

/* Tanpa foto (di bawah 960px): jahitan pindah ke tepi atas */
@media (max-width: 959px) {
  .form-side::before {
    top: 12px;
    bottom: auto;
    left: 0;
    right: 0;
    width: auto;
    height: 2px;
    background: repeating-linear-gradient(to right, #b71c1c 0 9px, transparent 9px 16px);
  }
}
@media (max-width: 599px) {
  .form-side {
    --gutter: 20px;
  }
  .form-title {
    font-size: 28px;
  }
}
</style>
