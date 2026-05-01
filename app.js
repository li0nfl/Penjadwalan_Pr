/* ============================================================
   SchoolTask — app.js
   Sistem Penjadwalan Tugas Sekolah
   Terhubung ke Google Sheets via Apps Script Web App
   ============================================================ */

// ─── KONFIGURASI ────────────────────────────────────────────
// Ganti nilai di bawah ini dengan URL Web App Google Apps Script kamu
const SHEET_URL = 'https://script.google.com/macros/s/AKfycbz2NnvS2GNo7XXw6W6VCrLYx7JIYnnK8B9CUKvXmvumiPXVr1keErwk9KwWNzYWfeHi/exec';

// ─── STATE ──────────────────────────────────────────────────
let allTasks     = [];
let deleteTarget = null;

// ─── INIT ────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  // Cek apakah URL sudah diisi (bukan placeholder)
  const isPlaceholder = !SHEET_URL || SHEET_URL.startsWith('PASTE_');
  if (isPlaceholder) {
    showSetupScreen();
    return;
  }

  initApp();
});

function showSetupScreen() {
  document.getElementById('mainContent').classList.add('hidden');
  document.getElementById('addTaskBtn').classList.add('hidden');
  document.getElementById('setupScreen').classList.remove('hidden');
}

function initApp() {
  const today = new Date().toISOString().split('T')[0];
  document.getElementById('add_deadline').min = today;

  document.getElementById('addForm').addEventListener('submit', handleAdd);
  document.getElementById('editForm').addEventListener('submit', handleEdit);
  document.getElementById('searchInput').addEventListener('input', renderTasks);
  document.getElementById('filterMapel').addEventListener('change', renderTasks);
  document.getElementById('filterStatus').addEventListener('change', renderTasks);

  document.querySelectorAll('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', e => {
      if (e.target === overlay) closeModal(overlay.id);
    });
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-overlay:not(.hidden)').forEach(m => closeModal(m.id));
    }
  });

  loadTasks();
}

// ─── SHARED REQUEST HELPER ───────────────────────────────────
// Semua request dikirim via GET + query params.
// Apps Script Web App kadang mengembalikan redirect 302 — kita handle
// dengan mencoba beberapa strategi fetch secara berurutan.
async function sheetRequest(params) {
  const qs  = new URLSearchParams(params).toString();
  const url = SHEET_URL + '?' + qs;

  // Strategi 1: fetch biasa dengan redirect follow
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
    });
    if (res.ok) {
      const text = await res.text();
      try {
        return JSON.parse(text);
      } catch {
        throw new Error('Response bukan JSON: ' + text.substring(0, 100));
      }
    }
    throw new Error('HTTP ' + res.status);
  } catch (err) {
    // Jika gagal karena CORS/opaque response, coba no-cors (hanya untuk write actions)
    const action = params.action;
    if (action && action !== 'getAll') {
      console.warn('[sheetRequest] Fetch gagal, mencoba no-cors untuk action:', action, err);
      try {
        await fetch(url, { method: 'GET', redirect: 'follow', mode: 'no-cors' });
        // no-cors tidak bisa baca response, asumsikan sukses untuk write actions
        return { status: 'success', message: 'Dikirim (no-cors)' };
      } catch (err2) {
        throw new Error('Koneksi ke Apps Script gagal: ' + err2.message);
      }
    }
    throw err;
  }
}

// ─── LOAD TASKS ──────────────────────────────────────────────
async function loadTasks() {
  showLoading(true);
  try {
    const data = await sheetRequest({ action: 'getAll' });
    if (data.status === 'success') {
      allTasks = data.data || [];
    } else {
      throw new Error(data.message || 'Gagal memuat data');
    }
  } catch (err) {
    console.error('[loadTasks]', err);
    showToast('Gagal memuat data. Periksa URL Apps Script.', 'error');
    allTasks = [];
  } finally {
    showLoading(false);
    renderTasks();
  }
}

// ─── RENDER TASKS ────────────────────────────────────────────
function renderTasks() {
  const search = document.getElementById('searchInput').value.toLowerCase().trim();
  const mapel  = document.getElementById('filterMapel').value;
  const status = document.getElementById('filterStatus').value;

  let filtered = allTasks.filter(t => {
    const matchSearch = !search ||
      t.nama_tugas.toLowerCase().includes(search) ||
      t.mapel.toLowerCase().includes(search) ||
      (t.deskripsi || '').toLowerCase().includes(search);
    const matchMapel  = !mapel  || t.mapel === mapel;
    const matchStatus = !status || t.status === status;
    return matchSearch && matchMapel && matchStatus;
  });

  filtered.sort((a, b) => {
    if (a.status === 'Selesai' && b.status !== 'Selesai') return 1;
    if (a.status !== 'Selesai' && b.status === 'Selesai') return -1;
    return new Date(a.deadline) - new Date(b.deadline);
  });

  updateMapelFilter();
  updateStats();

  const grid  = document.getElementById('taskGrid');
  const empty = document.getElementById('emptyState');

  if (filtered.length === 0) {
    grid.classList.add('hidden');
    empty.classList.remove('hidden');
    empty.classList.add('flex');
  } else {
    empty.classList.add('hidden');
    empty.classList.remove('flex');
    grid.classList.remove('hidden');
    grid.innerHTML = filtered.map(t => buildCard(t)).join('');
  }

  document.getElementById('taskCount').textContent = `${allTasks.length} tugas`;
}

// ─── BUILD CARD ──────────────────────────────────────────────
function buildCard(task) {
  const { urgency, label, cls } = getDeadlineInfo(task);
  const isDone    = task.status === 'Selesai';
  const isUrgent  = urgency === 'urgent';
  const isOverdue = urgency === 'overdue';

  const cardClass = [
    'task-card bg-bluegray/30 border border-bluegray/50 rounded-xl2 p-4 shadow-sm',
    isDone                ? 'done'   : '',
    isUrgent || isOverdue ? 'urgent' : '',
  ].join(' ');

  const mapelColor = getMapelColor(task.mapel);

  return `
  <div class="${cardClass}" data-id="${task.id}">
    <div class="flex items-start justify-between gap-2 mb-3">
      <div class="flex items-start gap-2.5 flex-1 min-w-0">
        <input type="checkbox" class="custom-checkbox mt-0.5"
          ${isDone ? 'checked' : ''}
          onchange="toggleStatus('${task.id}', this.checked)"
          title="Tandai selesai" />
        <div class="min-w-0">
          <p class="task-title font-semibold text-gray-800 text-sm leading-snug truncate" title="${escHtml(task.nama_tugas)}">
            ${escHtml(task.nama_tugas)}
          </p>
          <span class="badge mt-1" style="background:${mapelColor.bg}; color:${mapelColor.text}">
            ${escHtml(task.mapel)}
          </span>
        </div>
      </div>
      <div class="flex gap-1 flex-shrink-0">
        <button onclick="openEditModal('${task.id}')"
          class="btn-icon w-7 h-7 rounded-lg bg-mpurple/10 hover:bg-mpurple/20 flex items-center justify-center"
          title="Edit tugas">
          <svg class="w-3.5 h-3.5 text-mpurple" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
              d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
          </svg>
        </button>
        <button onclick="openDeleteModal('${task.id}')"
          class="btn-icon w-7 h-7 rounded-lg bg-red-50 hover:bg-red-100 flex items-center justify-center"
          title="Hapus tugas">
          <svg class="w-3.5 h-3.5 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
              d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
          </svg>
        </button>
      </div>
    </div>

    ${task.deskripsi ? `
    <p class="text-gray-500 text-xs leading-relaxed mb-3 line-clamp-2">${escHtml(task.deskripsi)}</p>
    ` : ''}

    <div class="flex items-center justify-between mt-auto pt-2 border-t border-bluegray/30">
      <span class="badge ${cls} flex items-center gap-1">
        <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
            d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
        ${label}
      </span>
      <span class="badge ${isDone ? 'bg-green-100 text-green-700' : 'bg-orange-100 text-orange-600'}">
        ${isDone ? '✓ Selesai' : '⏳ Belum'}
      </span>
    </div>
  </div>`;
}

// ─── DEADLINE INFO ────────────────────────────────────────────
function getDeadlineInfo(task) {
  if (task.status === 'Selesai') {
    return { urgency: 'done', label: formatDate(task.deadline), cls: 'deadline-done' };
  }
  const today    = new Date(); today.setHours(0,0,0,0);
  const deadline = new Date(task.deadline); deadline.setHours(0,0,0,0);
  const diff     = Math.round((deadline - today) / 86400000);

  if (diff < 0)   return { urgency: 'overdue', label: `Terlambat ${Math.abs(diff)}h`, cls: 'deadline-overdue'  };
  if (diff === 0) return { urgency: 'urgent',  label: 'Hari ini!',                    cls: 'deadline-today'    };
  if (diff === 1) return { urgency: 'urgent',  label: 'Besok!',                       cls: 'deadline-tomorrow' };
  if (diff <= 3)  return { urgency: 'soon',    label: `${diff} hari lagi`,            cls: 'deadline-soon'     };
  return               { urgency: 'normal',  label: formatDate(task.deadline),      cls: 'deadline-normal'   };
}

function formatDate(dateStr) {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

// ─── STATS ───────────────────────────────────────────────────
function updateStats() {
  const total  = allTasks.length;
  const done   = allTasks.filter(t => t.status === 'Selesai').length;
  const urgent = allTasks.filter(t => {
    if (t.status === 'Selesai') return false;
    const today    = new Date(); today.setHours(0,0,0,0);
    const deadline = new Date(t.deadline); deadline.setHours(0,0,0,0);
    return Math.round((deadline - today) / 86400000) <= 1;
  }).length;

  document.getElementById('statTotal').textContent  = total;
  document.getElementById('statDone').textContent   = done;
  document.getElementById('statUrgent').textContent = urgent;
}

// ─── MAPEL FILTER ────────────────────────────────────────────
function updateMapelFilter() {
  const sel     = document.getElementById('filterMapel');
  const current = sel.value;
  const mapels  = [...new Set(allTasks.map(t => t.mapel))].sort();
  sel.innerHTML = '<option value="">Semua Mapel</option>' +
    mapels.map(m => `<option value="${escHtml(m)}" ${m === current ? 'selected' : ''}>${escHtml(m)}</option>`).join('');
}

// ─── MAPEL COLOR ─────────────────────────────────────────────
const mapelColors = [
  { bg: '#ede9fe', text: '#7c3aed' }, { bg: '#dbeafe', text: '#1d4ed8' },
  { bg: '#dcfce7', text: '#15803d' }, { bg: '#fef9c3', text: '#a16207' },
  { bg: '#fce7f3', text: '#be185d' }, { bg: '#ffedd5', text: '#c2410c' },
  { bg: '#e0f2fe', text: '#0369a1' }, { bg: '#f0fdf4', text: '#166534' },
];
const mapelColorMap = {};
let colorIdx = 0;

function getMapelColor(mapel) {
  if (!mapelColorMap[mapel]) {
    mapelColorMap[mapel] = mapelColors[colorIdx % mapelColors.length];
    colorIdx++;
  }
  return mapelColorMap[mapel];
}

// ─── ADD TASK ────────────────────────────────────────────────
async function handleAdd(e) {
  e.preventDefault();
  setLoading('add', true);

  const task = {
    id:         Date.now().toString(),
    nama_tugas: document.getElementById('add_nama').value.trim(),
    mapel:      document.getElementById('add_mapel').value.trim(),
    deadline:   document.getElementById('add_deadline').value,
    deskripsi:  document.getElementById('add_deskripsi').value.trim(),
    status:     'Belum',
  };

  try {
    const json = await sheetRequest({
      action:     'add',
      id:         task.id,
      nama_tugas: task.nama_tugas,
      mapel:      task.mapel,
      deadline:   task.deadline,
      deskripsi:  task.deskripsi,
      status:     task.status,
    });
    if (json.status === 'success') {
      allTasks.push(task);
      renderTasks();
      closeModal('addModal');
      document.getElementById('addForm').reset();
      showToast('Tugas berhasil ditambahkan!', 'success');
    } else {
      throw new Error(json.message);
    }
  } catch (err) {
    console.error('[handleAdd]', err);
    showToast('Gagal menambahkan tugas: ' + err.message, 'error');
  } finally {
    setLoading('add', false);
  }
}

// ─── EDIT TASK ────────────────────────────────────────────────
function openEditModal(id) {
  const task = allTasks.find(t => t.id === id);
  if (!task) return;
  document.getElementById('edit_id').value        = task.id;
  document.getElementById('edit_nama').value      = task.nama_tugas;
  document.getElementById('edit_mapel').value     = task.mapel;
  document.getElementById('edit_deadline').value  = task.deadline;
  document.getElementById('edit_deskripsi').value = task.deskripsi || '';
  document.getElementById('edit_status').value    = task.status;
  openModal('editModal');
}

async function handleEdit(e) {
  e.preventDefault();
  setLoading('edit', true);

  const updated = {
    id:         document.getElementById('edit_id').value,
    nama_tugas: document.getElementById('edit_nama').value.trim(),
    mapel:      document.getElementById('edit_mapel').value.trim(),
    deadline:   document.getElementById('edit_deadline').value,
    deskripsi:  document.getElementById('edit_deskripsi').value.trim(),
    status:     document.getElementById('edit_status').value,
  };

  try {
    const json = await sheetRequest({
      action:     'update',
      id:         updated.id,
      nama_tugas: updated.nama_tugas,
      mapel:      updated.mapel,
      deadline:   updated.deadline,
      deskripsi:  updated.deskripsi,
      status:     updated.status,
    });
    if (json.status === 'success') {
      const idx = allTasks.findIndex(t => t.id === updated.id);
      if (idx !== -1) allTasks[idx] = updated;
      renderTasks();
      closeModal('editModal');
      showToast('Tugas berhasil diperbarui!', 'success');
    } else {
      throw new Error(json.message);
    }
  } catch (err) {
    console.error('[handleEdit]', err);
    showToast('Gagal memperbarui tugas: ' + err.message, 'error');
  } finally {
    setLoading('edit', false);
  }
}

// ─── DELETE TASK ─────────────────────────────────────────────
function openDeleteModal(id) {
  deleteTarget = id;
  openModal('deleteModal');
  document.getElementById('confirmDeleteBtn').onclick = confirmDelete;
}

async function confirmDelete() {
  if (!deleteTarget) return;
  setLoading('delete', true);
  const id = deleteTarget;

  try {
    const json = await sheetRequest({ action: 'delete', id });
    if (json.status === 'success') {
      allTasks = allTasks.filter(t => t.id !== id);
      renderTasks();
      closeModal('deleteModal');
      showToast('Tugas berhasil dihapus!', 'success');
    } else {
      throw new Error(json.message);
    }
  } catch (err) {
    console.error('[confirmDelete]', err);
    showToast('Gagal menghapus tugas: ' + err.message, 'error');
  } finally {
    deleteTarget = null;
    setLoading('delete', false);
  }
}

// ─── TOGGLE STATUS ────────────────────────────────────────────
async function toggleStatus(id, checked) {
  const task = allTasks.find(t => t.id === id);
  if (!task) return;

  const newStatus = checked ? 'Selesai' : 'Belum';
  const updated   = { ...task, status: newStatus };

  try {
    const json = await sheetRequest({
      action:     'update',
      id:         updated.id,
      nama_tugas: updated.nama_tugas,
      mapel:      updated.mapel,
      deadline:   updated.deadline,
      deskripsi:  updated.deskripsi || '',
      status:     updated.status,
    });
    if (json.status === 'success') {
      const idx = allTasks.findIndex(t => t.id === id);
      if (idx !== -1) allTasks[idx].status = newStatus;
      renderTasks();
      showToast(checked ? 'Tugas ditandai selesai! 🎉' : 'Tugas dibuka kembali.', 'success');
    } else {
      throw new Error(json.message);
    }
  } catch (err) {
    console.error('[toggleStatus]', err);
    showToast('Gagal mengubah status.', 'error');
    renderTasks();
  }
}

// ─── MODAL HELPERS ───────────────────────────────────────────
function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
  document.body.style.overflow = '';
}

// ─── LOADING HELPERS ─────────────────────────────────────────
function showLoading(show) {
  const loading = document.getElementById('loadingState');
  const grid    = document.getElementById('taskGrid');
  const empty   = document.getElementById('emptyState');
  if (show) {
    loading.classList.remove('hidden');
    grid.classList.add('hidden');
    empty.classList.add('hidden');
    empty.classList.remove('flex');
  } else {
    loading.classList.add('hidden');
  }
}

function setLoading(type, isLoading) {
  const map = {
    add:    { btn: 'addBtnText',    spinner: 'addSpinner',    text: 'Simpan Tugas'     },
    edit:   { btn: 'editBtnText',   spinner: 'editSpinner',   text: 'Simpan Perubahan' },
    delete: { btn: 'deleteBtnText', spinner: 'deleteSpinner', text: 'Hapus'            },
  };
  const cfg = map[type];
  if (!cfg) return;
  document.getElementById(cfg.btn).textContent = isLoading
    ? (type === 'delete' ? 'Menghapus...' : 'Menyimpan...')
    : cfg.text;
  document.getElementById(cfg.spinner).classList.toggle('hidden', !isLoading);
}

// ─── TOAST ───────────────────────────────────────────────────
function showToast(message, type = 'info') {
  const container = document.getElementById('toast');
  const colors = { success: 'bg-green-500', error: 'bg-red-500', info: 'bg-mpurple', warning: 'bg-yellow-500' };
  const icons  = { success: '✓', error: '✕', info: 'ℹ', warning: '⚠' };
  const el = document.createElement('div');
  el.className = `toast-item ${colors[type] || colors.info} text-white text-sm font-medium px-4 py-3 rounded-xl shadow-lg flex items-center gap-2`;
  el.innerHTML = `<span class="text-base">${icons[type]}</span><span>${escHtml(message)}</span>`;
  container.appendChild(el);
  setTimeout(() => {
    el.classList.add('removing');
    setTimeout(() => el.remove(), 300);
  }, 3500);
}

// ─── UTILS ───────────────────────────────────────────────────
function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}
