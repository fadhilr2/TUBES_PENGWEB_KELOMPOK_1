import Button from '../../components/Button';
import { useState } from 'react';
import { EmptyState, Notice, StatusBadge } from '../../components/UI';
import { money } from '../../state/format';
import { emptyAccount } from './adminHelpers';

function validateAccountForm(form, isEditing) {
  const name = String(form.name || '').trim();
  if (name.length < 2 || name.length > 80) {
    return 'Nama lengkap harus antara 2 sampai 80 karakter.';
  }
  const email = String(form.email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) {
    return 'Masukkan alamat email yang valid (maksimal 120 karakter).';
  }
  const password = String(form.password || '');
  if (!isEditing) {
    if (password.length < 6 || password.length > 128 || !/\S/.test(password)) {
      return 'Kata sandi minimal 6 karakter dan tidak boleh hanya spasi.';
    }
  } else if (password && (password.length < 6 || password.length > 128 || !/\S/.test(password))) {
    return 'Kata sandi baru minimal 6 karakter dan tidak boleh hanya spasi.';
  }
  const location = String(form.location || '').trim();
  if (location.length < 2 || location.length > 80) {
    return 'Kota atau kabupaten harus antara 2 sampai 80 karakter.';
  }
  if (!['pencari', 'penyedia'].includes(form.role)) {
    return 'Pilih peran akun yang valid.';
  }
  if (!['aktif', 'diblokir'].includes(form.status)) {
    return 'Pilih status akun yang valid.';
  }
  const balance = Number(form.balance);
  if (!Number.isInteger(balance) || balance < 0 || balance > 1000000000) {
    return 'Saldo demo harus bilangan bulat antara 0 sampai 1.000.000.000.';
  }
  return '';
}

function AccountRow({ account, currentUserId, busy, onEdit, onToggleBlock, onDelete }) {
  function handleEdit() {
    onEdit(account);
  }

  function handleToggleBlock() {
    onToggleBlock(account);
  }

  function handleDelete() {
    onDelete(account);
  }

  let blockLabel = 'Blokir';
  if (account.status === 'diblokir') {
    blockLabel = 'Aktifkan';
  }

  let actions;
  if (account.role === 'admin') {
    actions = <small>Admin dilindungi</small>;
  } else {
    actions = (
      <div className="d-flex flex-wrap align-items-center gap-3">
        <Button
          className="button button-outline"
          type="button"
          disabled={busy}
          onClick={handleEdit}
        >
          Edit
        </Button>
        <Button
          className="button button-outline"
          type="button"
          disabled={busy}
          onClick={handleToggleBlock}
        >
          {blockLabel}
        </Button>
        <Button
          className="button button-danger"
          type="button"
          disabled={busy || account.id === currentUserId}
          onClick={handleDelete}
        >
          Hapus
        </Button>
      </div>
    );
  }

  return (
    <tr>
      <td>
        <strong>{account.name}</strong>
        <small>{account.email}</small>
      </td>
      <td>{account.location || '-'}</td>
      <td>
        <StatusBadge status={account.role} />
      </td>
      <td>
        <StatusBadge status={account.status} />
      </td>
      <td>{money(account.balance || 0)}</td>
      <td>{actions}</td>
    </tr>
  );
}

export default function AccountsTab({
  state,
  currentUser,
  runAction,
  clearNotice,
  saveUser,
  deleteUser,
}) {
  const [accountForm, setAccountForm] = useState(emptyAccount);
  const [editingId, setEditingId] = useState(null);
  const [accountSearch, setAccountSearch] = useState('');
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  function changeField(event) {
    const newForm = { ...accountForm };
    newForm[event.target.name] = event.target.value;
    setAccountForm(newForm);
    setFormError('');
  }

  function changeSearch(event) {
    setAccountSearch(event.target.value);
  }

  function resetForm() {
    setEditingId(null);
    setAccountForm(emptyAccount());
    setFormError('');
  }

  function startEdit(account) {
    setEditingId(account.id);
    setAccountForm({
      name: account.name,
      email: account.email,
      password: '',
      role: account.role,
      status: account.status,
      location: account.location || '',
      balance: account.balance || 0,
    });
    setFormError('');
    clearNotice();
    const nameInput = document.querySelector('#account-name');
    if (nameInput) {
      nameInput.focus();
    }
  }

  async function submitForm(event) {
    event.preventDefault();
    if (busy) {
      return;
    }
    setFormError('');
    const validationError = validateAccountForm(accountForm, Boolean(editingId));
    if (validationError) {
      setFormError(validationError);
      return;
    }
    const accountData = {
      ...accountForm,
      name: String(accountForm.name).trim(),
      email: String(accountForm.email).trim(),
      location: String(accountForm.location).trim(),
      balance: Number(accountForm.balance),
    };
    let message = 'Akun demo berhasil ditambahkan.';
    if (editingId) {
      accountData.id = editingId;
      message = 'Data akun berhasil diperbarui.';
    }
    setBusy(true);
    try {
      const saved = await runAction(async function save() {
        try {
          return await saveUser(accountData);
        } catch (cause) {
          throw new Error(cause?.message || 'Gagal menyimpan data akun.', { cause });
        }
      }, message);
      if (saved) {
        resetForm();
      }
    } finally {
      setBusy(false);
    }
  }

  async function toggleBlock(account) {
    if (busy || !account?.id || account.role === 'admin') {
      return;
    }
    setFormError('');
    let newStatus = 'diblokir';
    let message = 'Akun berhasil diblokir.';
    if (account.status === 'diblokir') {
      newStatus = 'aktif';
      message = 'Akun diaktifkan kembali.';
    }
    setBusy(true);
    try {
      await runAction(async function save() {
        try {
          return await saveUser({ ...account, password: '', status: newStatus });
        } catch (cause) {
          throw new Error(cause?.message || 'Gagal memperbarui status akun.', { cause });
        }
      }, message);
    } finally {
      setBusy(false);
    }
  }

  async function removeAccount(account) {
    if (busy || !account?.id || account.role === 'admin' || account.id === currentUser?.id) {
      return;
    }
    const confirmed = window.confirm(`Hapus akun ${account.name}?`);
    if (!confirmed) {
      return;
    }
    setFormError('');
    setBusy(true);
    try {
      const removed = await runAction(async function remove() {
        try {
          return await deleteUser(account.id);
        } catch (cause) {
          throw new Error(cause?.message || 'Gagal menghapus akun.', { cause });
        }
      }, 'Akun berhasil dihapus.');
      if (removed && editingId === account.id) {
        resetForm();
      }
    } finally {
      setBusy(false);
    }
  }

  const users = Array.isArray(state?.users) ? state.users : [];
  const searchText = accountSearch.toLowerCase();
  const filteredAccounts = users.filter(function matchAccount(account) {
    const haystack = `${account.name} ${account.email} ${account.location || ''} ${account.role}`;
    return haystack.toLowerCase().includes(searchText);
  });

  let formEyebrow = 'AKUN BARU';
  let formTitle = 'Tambah akun demo';
  let submitLabel = 'Tambah akun';
  let passwordLabel = 'Kata sandi';
  if (editingId) {
    formEyebrow = 'PERBARUI AKUN';
    formTitle = 'Edit akun';
    submitLabel = 'Simpan akun';
    passwordLabel = 'Kata sandi baru (opsional)';
  }
  if (busy) {
    submitLabel = 'Memproses…';
  }

  let accountList;
  if (filteredAccounts.length > 0) {
    accountList = (
      <div className="table-scroll">
        <table className="data-table">
          <caption className="visually-hidden">Daftar akun demo SewaSkill</caption>
          <thead>
            <tr>
              <th scope="col">Nama &amp; email</th>
              <th scope="col">Lokasi</th>
              <th scope="col">Peran</th>
              <th scope="col">Status</th>
              <th scope="col">Saldo</th>
              <th scope="col">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {filteredAccounts.map(function renderAccount(account) {
              return (
                <AccountRow
                  key={account.id}
                  account={account}
                  currentUserId={currentUser?.id}
                  busy={busy}
                  onEdit={startEdit}
                  onToggleBlock={toggleBlock}
                  onDelete={removeAccount}
                />
              );
            })}
          </tbody>
        </table>
      </div>
    );
  } else {
    accountList = (
      <EmptyState title="Akun tidak ditemukan" description="Coba kata pencarian lain." />
    );
  }

  return (
    <>
      <section className="panel">
        <p className="eyebrow dark-eyebrow">{formEyebrow}</p>
        <h2>{formTitle}</h2>
        {formError && (
          <Notice type="error" onClose={() => setFormError('')}>
            {formError}
          </Notice>
        )}
        <form className="mt-4" onSubmit={submitForm}>
          <div className="row g-4">
            <div className="field col-md-6">
              <label htmlFor="account-name">Nama lengkap</label>
              <input
                id="account-name"
                name="name"
                value={accountForm.name}
                onChange={changeField}
                minLength="2"
                maxLength="80"
                required
              />
            </div>
            <div className="field col-md-6">
              <label htmlFor="account-email">Alamat email</label>
              <input
                id="account-email"
                name="email"
                type="email"
                value={accountForm.email}
                onChange={changeField}
                maxLength="120"
                required
              />
            </div>
            <div className="field col-md-6">
              <label htmlFor="account-password">{passwordLabel}</label>
              <input
                id="account-password"
                name="password"
                type="password"
                autoComplete="new-password"
                value={accountForm.password}
                onChange={changeField}
                minLength="6"
                required={!editingId}
              />
              {editingId && <small>Kosongkan untuk mempertahankan kata sandi.</small>}
            </div>
            <div className="field col-md-6">
              <label htmlFor="account-location">Kota / kabupaten</label>
              <input
                id="account-location"
                name="location"
                value={accountForm.location}
                onChange={changeField}
                minLength="2"
                maxLength="80"
                required
              />
            </div>
            <div className="field col-md-6">
              <label htmlFor="account-role">Peran</label>
              <select id="account-role" name="role" value={accountForm.role} onChange={changeField}>
                <option value="pencari">Pencari jasa</option>
                <option value="penyedia">Penyedia jasa</option>
              </select>
            </div>
            <div className="field col-md-6">
              <label htmlFor="account-status">Status akun</label>
              <select
                id="account-status"
                name="status"
                value={accountForm.status}
                onChange={changeField}
              >
                <option value="aktif">Aktif</option>
                <option value="diblokir">Diblokir</option>
              </select>
            </div>
            <div className="field col-md-6">
              <label htmlFor="account-balance">Saldo demo (Rp)</label>
              <input
                id="account-balance"
                name="balance"
                type="number"
                value={accountForm.balance}
                onChange={changeField}
                min="0"
                max="1000000000"
                step="1"
                required
              />
            </div>
            <div className="col-12 d-flex flex-wrap align-items-center gap-3">
              <Button className="button button-blue" type="submit" disabled={busy}>
                {submitLabel}
              </Button>
              {editingId && (
                <Button className="button button-outline" type="button" onClick={resetForm}>
                  Batal mengedit
                </Button>
              )}
            </div>
          </div>
        </form>
      </section>
      <section className="panel">
        <div className="section-top">
          <div>
            <h2>Daftar akun</h2>
            <p>
              {filteredAccounts.length} dari {users.length} akun
            </p>
          </div>
          <div className="field">
            <label htmlFor="account-search">Cari akun</label>
            <input
              id="account-search"
              type="search"
              value={accountSearch}
              onChange={changeSearch}
              placeholder="Nama, email, lokasi, atau peran"
            />
          </div>
        </div>
        {accountList}
      </section>
    </>
  );
}
