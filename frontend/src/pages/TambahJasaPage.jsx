import { LuArrowRight, LuPlus } from 'react-icons/lu';
import Button from '../components/Button';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { EmptyState, Notice, PageHeading } from '../components/UI';
import { useDemo } from '../state/DemoContext';
import { api } from '../state/api';
import { categoryImages, categoryLabels, money, safeUrl } from '../state/format';

function newPackage() {
  return { id: `package-${crypto.randomUUID()}`, name: '', description: '', price: '' };
}

function buildInitialForm(service) {
  if (!service) {
    return {
      title: '',
      category: 'desain',
      description: '',
      days: 3,
      portfolioUrl: '',
    };
  }
  return {
    title: service.title || '',
    category: service.category || 'desain',
    description: service.description || '',
    days: service.days || 3,
    portfolioUrl: service.portfolioUrl || '',
  };
}

function buildInitialPackages(service) {
  if (!service || !service.packages) {
    return [newPackage()];
  }
  return service.packages.map(function copyPackage(pkg) {
    return Object.assign({}, pkg);
  });
}

function hasDuplicateNames(packages) {
  const seen = [];
  for (let i = 0; i < packages.length; i += 1) {
    const name = String(packages[i].name || '')
      .trim()
      .toLowerCase();
    if (!name) {
      continue;
    }
    if (seen.includes(name)) {
      return true;
    }
    seen.push(name);
  }
  return false;
}

function validateServiceForm(form, packages, agreed) {
  if (!agreed) {
    return 'Setujui pernyataan kepemilikan informasi dan karya.';
  }
  const title = String(form.title || '').trim();
  if (title.length < 3 || title.length > 160) {
    return 'Judul jasa harus antara 3 sampai 160 karakter.';
  }
  if (!categoryLabels[form.category]) {
    return 'Pilih kategori keahlian yang valid.';
  }
  const days = Number(form.days);
  if (!Number.isInteger(days) || days < 1 || days > 365) {
    return 'Estimasi pengerjaan harus bilangan bulat antara 1 sampai 365 hari.';
  }
  const description = String(form.description || '').trim();
  if (description.length < 10 || description.length > 10000) {
    return 'Deskripsi jasa minimal 10 karakter.';
  }
  const portfolioUrl = String(form.portfolioUrl || '').trim();
  if (portfolioUrl && !safeUrl(portfolioUrl)) {
    return 'Link portofolio harus berupa URL http atau https yang valid.';
  }
  if (!Array.isArray(packages) || packages.length === 0) {
    return 'Tambahkan minimal satu paket layanan.';
  }
  if (packages.length > 20) {
    return 'Jumlah paket maksimal 20 pilihan.';
  }
  for (let i = 0; i < packages.length; i += 1) {
    const pkg = packages[i];
    const name = String(pkg.name || '').trim();
    if (!name || name.length > 100) {
      return `Nama paket ${i + 1} harus diisi (maksimal 100 karakter).`;
    }
    const price = Number(pkg.price);
    if (!Number.isInteger(price) || price < 1 || price > 1000000000) {
      return `Harga paket ${i + 1} harus bilangan bulat antara Rp 1 sampai Rp 1.000.000.000.`;
    }
  }
  if (hasDuplicateNames(packages)) {
    return 'Setiap paket harus memiliki nama yang berbeda.';
  }
  return '';
}

function CategoryOptions() {
  const entries = Object.entries(categoryLabels);
  return entries.map(function renderOption(entry) {
    const value = entry[0];
    const label = entry[1];
    return (
      <option key={value} value={value}>
        {label}
      </option>
    );
  });
}

function SpellCheckAssist({ text, target, minLength, maxLength, inputId, onApply }) {
  const [proposal, setProposal] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  const trimmedText = String(text || '').trim();

  async function requestSpellCheck() {
    if (pending) {
      return;
    }
    if (trimmedText.length < minLength) {
      setError(`Isi teks minimal ${minLength} karakter sebelum memeriksa ejaan.`);
      return;
    }
    if (trimmedText.length > maxLength) {
      setError(`Teks maksimal ${maxLength} karakter.`);
      return;
    }
    setProposal(null);
    setError('');
    setPending(true);
    try {
      const result = await api.request('/spellcheck', {
        method: 'POST',
        body: { text: trimmedText, target },
      });
      const corrected = typeof result?.data?.text === 'string' ? result.data.text : '';
      if (!corrected) {
        throw new Error('Gemini belum menghasilkan teks perbaikan.');
      }
      setProposal({ source: text, text: corrected });
    } catch (cause) {
      setError(cause?.message || 'Gagal memeriksa ejaan dengan Gemini. Coba lagi.');
    } finally {
      setPending(false);
    }
  }

  function applyProposal() {
    if (!proposal) {
      return;
    }
    onApply(proposal.text);
    setProposal(null);
    document.getElementById(inputId)?.focus();
  }

  const isSame = proposal && proposal.source === text && proposal.text === trimmedText;
  const hasSuggestion = proposal && proposal.source === text;

  return (
    <>
      <small>Gunakan Gemini untuk memperbaiki tulisan dan ejaan tanpa mengubah informasi asli.</small>
      <div>
        <Button
          type="button"
          className="button button-outline"
          disabled={pending || trimmedText.length < minLength}
          onClick={requestSpellCheck}
        >
          {pending ? 'Memeriksa ejaan…' : 'Perbaiki ejaan dengan Gemini'}
        </Button>
      </div>
      {pending && <Notice>Memeriksa tulisan dan ejaan dengan Gemini…</Notice>}
      {error && (
        <Notice type="error" onClose={() => setError('')}>
          {error}
        </Notice>
      )}
      {hasSuggestion && (
        <section className="spellcheck-preview" aria-label="Hasil perbaikan Gemini" aria-live="polite">
          <strong>Hasil perbaikan Gemini</strong>
          {isSame ? (
            <>
              <p className="muted">Tulisan dan ejaan sudah rapi, tidak ada perubahan yang disarankan.</p>
              <div className="d-flex flex-wrap gap-2">
                <Button
                  type="button"
                  className="button button-outline"
                  onClick={() => setProposal(null)}
                >
                  Tutup
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="preserve-lines">{proposal.text}</p>
              <div className="d-flex flex-wrap gap-2">
                <Button type="button" className="button button-blue" onClick={applyProposal}>
                  Gunakan hasil
                </Button>
                <Button
                  type="button"
                  className="button button-outline"
                  onClick={() => setProposal(null)}
                >
                  Abaikan
                </Button>
              </div>
            </>
          )}
        </section>
      )}
    </>
  );
}

function DetailSection({ form, user, onChange, onSpellCheckApply }) {
  const userLocation = user.location || '';

  return (
    <section className="panel">
      <p className="eyebrow dark-eyebrow">01 / DETAIL LAYANAN</p>
      <h2>
        Ceritakan <em>keahlianmu.</em>
      </h2>
      <div className="mt-4">
        <div className="row g-4">
          <div className="field col-12">
            <label htmlFor="service-title">Judul jasa</label>
            <input
              id="service-title"
              name="title"
              value={form.title}
              onChange={onChange}
              minLength="3"
              maxLength="140"
              placeholder="Contoh: Desain logo untuk usaha lokal"
              required
            />
          </div>
          <div className="field col-md-6">
            <label htmlFor="service-category">Kategori keahlian</label>
            <select
              id="service-category"
              name="category"
              value={form.category}
              onChange={onChange}
              required
            >
              <CategoryOptions />
            </select>
          </div>
          <div className="field col-md-6">
            <label htmlFor="service-days">Estimasi pengerjaan (hari)</label>
            <input
              id="service-days"
              name="days"
              type="number"
              min="1"
              max="365"
              step="1"
              value={form.days}
              onChange={onChange}
              required
            />
          </div>
          <div className="field col-12">
            <label htmlFor="service-description">Deskripsi jasa &amp; pengalaman</label>
            <textarea
              id="service-description"
              name="description"
              rows="6"
              value={form.description}
              onChange={onChange}
              minLength="10"
              maxLength="5000"
              placeholder="Jelaskan layanan, proses kerja, pengalaman, dan hasil yang akan diterima pemesan."
              required
            />
            <SpellCheckAssist
              text={form.description}
              target="service"
              minLength={10}
              maxLength={5000}
              inputId="service-description"
              onApply={onSpellCheckApply}
            />
          </div>
          <div className="field col-md-6">
            <label htmlFor="service-location">Lokasi penyedia</label>
            <input id="service-location" value={userLocation} disabled />
            <small>
              Mengikuti lokasi pada <Link to="/profil">profilmu</Link>.
            </small>
          </div>
          <div className="field col-md-6">
            <label htmlFor="service-portfolio">Link portofolio (opsional)</label>
            <input
              id="service-portfolio"
              name="portfolioUrl"
              type="url"
              value={form.portfolioUrl}
              onChange={onChange}
              placeholder="https://portofolio.example.com"
              maxLength="1000"
            />
          </div>
        </div>
      </div>
    </section>
  );
}

function PackageEditor({ pkg, index, canRemove, onUpdate, onRemove }) {
  function handleNameChange(event) {
    onUpdate(pkg.id, 'name', event.target.value);
  }

  function handlePriceChange(event) {
    onUpdate(pkg.id, 'price', event.target.value);
  }

  function handleDescriptionChange(event) {
    onUpdate(pkg.id, 'description', event.target.value);
  }

  function handleRemove() {
    onRemove(pkg.id);
  }

  return (
    <fieldset className="package-editor">
      <legend>Paket {index + 1}</legend>
      <div className="mt-4">
        <div className="row g-4">
          <div className="field col-md-6">
            <label htmlFor={`package-name-${index}`}>Nama paket</label>
            <input
              id={`package-name-${index}`}
              value={pkg.name}
              onChange={handleNameChange}
              placeholder="Contoh: Logo Starter"
              maxLength="80"
              required
            />
          </div>
          <div className="field col-md-6">
            <label htmlFor={`package-price-${index}`}>Harga paket (Rp)</label>
            <input
              id={`package-price-${index}`}
              type="number"
              value={pkg.price}
              onChange={handlePriceChange}
              min="1"
              max="1000000000"
              step="1"
              placeholder="Contoh: 75000"
              required
            />
          </div>
          <div className="field col-12">
            <label htmlFor={`package-description-${index}`}>Rincian paket</label>
            <textarea
              id={`package-description-${index}`}
              value={pkg.description}
              onChange={handleDescriptionChange}
              rows="3"
              maxLength="1500"
              placeholder="Contoh: 2 konsep logo, 2 kali revisi, file PNG dan SVG."
            />
            <SpellCheckAssist
              text={pkg.description}
              target="package"
              minLength={3}
              maxLength={1500}
              inputId={`package-description-${index}`}
              onApply={(corrected) => onUpdate(pkg.id, 'description', corrected)}
            />
          </div>
          <div className="col-12 d-flex flex-wrap align-items-center gap-3">
            <Button
              className="button button-danger"
              type="button"
              disabled={!canRemove}
              onClick={handleRemove}
              aria-label={`Hapus paket ${index + 1}`}
            >
              Hapus paket
            </Button>
          </div>
        </div>
      </div>
    </fieldset>
  );
}

function PackageSection({ packages, onUpdate, onRemove, onAdd }) {
  const editors = packages.map(function renderEditor(pkg, index) {
    return (
      <PackageEditor
        key={pkg.id}
        pkg={pkg}
        index={index}
        canRemove={packages.length > 1}
        onUpdate={onUpdate}
        onRemove={onRemove}
      />
    );
  });

  return (
    <section className="panel">
      <p className="eyebrow dark-eyebrow">02 / PAKET LAYANAN</p>
      <h2>
        Nama bebas.
        <br />
        <em>Nilainya jelas.</em>
      </h2>
      <p>
        Tambahkan setidaknya satu paket. Setiap paket memiliki nama unik, harga, dan rincian
        hasilnya sendiri.
      </p>
      <div className="package-editor-list">{editors}</div>
      <Button className="button button-outline" type="button" onClick={onAdd}>
        Tambah paket{' '}
        <span aria-hidden="true">
          <LuPlus />
        </span>
      </Button>
    </section>
  );
}

function AgreementSection({ agreed, isEditing, submitting, onAgreedChange }) {
  let submitLabel = 'Terbitkan jasa saya';
  if (isEditing) {
    submitLabel = 'Simpan perubahan jasa';
  }
  if (submitting) {
    submitLabel = 'Menyimpan…';
  }

  return (
    <section className="panel">
      <label className="check-field" htmlFor="service-agreement">
        <input
          id="service-agreement"
          type="checkbox"
          checked={agreed}
          onChange={onAgreedChange}
          required
        />
        <span>
          Saya menyatakan informasi jasa dan portofolio yang dicantumkan benar serta berhak saya
          gunakan.
        </span>
      </label>
      <div className="d-flex flex-wrap align-items-center gap-3 mt-4">
        <Button className="button button-blue" type="submit" disabled={submitting}>
          {submitLabel}{' '}
          <span aria-hidden="true">
            <LuArrowRight />
          </span>
        </Button>
        <Link className="button button-outline" to="/jasa-saya">
          Batal
        </Link>
      </div>
    </section>
  );
}

function PreviewPanel({ form, packages, user }) {
  const categoryLabel = categoryLabels[form.category] || 'Desain & branding';
  const previewImage = categoryImages[form.category] || categoryImages.desain;
  const userLocation = user.location || 'Lokasi belum diisi';

  let previewTitle = 'Judul jasa kamu';
  if (form.title) {
    previewTitle = form.title;
  }

  let previewDays = '-';
  if (form.days) {
    previewDays = form.days;
  }

  const lines = packages.map(function renderLine(pkg, index) {
    let label = `Paket ${index + 1}`;
    if (pkg.name) {
      label = pkg.name;
    }
    return (
      <div className="summary-line" key={pkg.id}>
        <span>{label}</span>
        <strong>{money(pkg.price || 0)}</strong>
      </div>
    );
  });

  return (
    <aside className="panel sticky-summary">
      <p className="eyebrow dark-eyebrow">PRATINJAU LAYANAN</p>
      <img
        className="detail-cover"
        src={previewImage}
        alt={`Ilustrasi kategori ${categoryLabel}`}
        width="640"
        height="426"
      />
      <h2>{previewTitle}</h2>
      <p>
        {categoryLabel} · {userLocation}
      </p>
      <dl className="summary-details">
        <div>
          <dt>Penyedia</dt>
          <dd>{user.name}</dd>
        </div>
        <div>
          <dt>Jumlah paket</dt>
          <dd>{packages.length} pilihan</dd>
        </div>
        <div>
          <dt>Estimasi</dt>
          <dd>{previewDays} hari kerja</dd>
        </div>
      </dl>
      <div className="package-preview-list">{lines}</div>
      <p className="demo-note">
        Gambar kategori merupakan ilustrasi. Jasa, paket, dan perubahan profil disimpan di browser
        untuk demo.
      </p>
    </aside>
  );
}

function ServiceEditor({ service, user, saveService }) {
  const navigate = useNavigate();
  const [form, setForm] = useState(function readInitialForm() {
    return buildInitialForm(service);
  });
  const [packages, setPackages] = useState(function readInitialPackages() {
    return buildInitialPackages(service);
  });
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  function handleFieldChange(event) {
    const nextForm = Object.assign({}, form);
    nextForm[event.target.name] = event.target.value;
    setForm(nextForm);
  }

  function handleDescriptionSpellCheck(corrected) {
    const nextForm = Object.assign({}, form);
    nextForm.description = corrected;
    setForm(nextForm);
  }

  function handlePackageUpdate(id, key, value) {
    setPackages(function updateList(current) {
      return current.map(function updateOne(pkg) {
        if (pkg.id !== id) {
          return pkg;
        }
        const changed = Object.assign({}, pkg);
        changed[key] = value;
        return changed;
      });
    });
  }

  function handlePackageRemove(id) {
    setPackages(function removeFromList(current) {
      if (current.length <= 1) {
        return current;
      }
      return current.filter(function keepOthers(pkg) {
        return pkg.id !== id;
      });
    });
  }

  function handlePackageAdd() {
    setPackages(function addToList(current) {
      if (current.length >= 20) {
        setError('Jumlah paket maksimal 20 pilihan.');
        return current;
      }
      return current.concat([newPackage()]);
    });
  }

  function handleAgreedChange(event) {
    setAgreed(event.target.checked);
  }

  function buildPayload() {
    const payload = {
      title: String(form.title || '').trim(),
      category: form.category,
      description: String(form.description || '').trim(),
      days: Number(form.days),
      portfolioUrl: String(form.portfolioUrl || '').trim(),
      image: categoryImages[form.category] || categoryImages.desain,
      packages: packages.map(function convertPrice(pkg) {
        const converted = Object.assign({}, pkg);
        converted.name = String(pkg.name || '').trim();
        converted.description = String(pkg.description || '').trim();
        converted.price = Number(pkg.price);
        return converted;
      }),
    };
    if (service) {
      payload.id = service.id;
    }
    return payload;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) {
      return;
    }
    setError('');
    const validationError = validateServiceForm(form, packages, agreed);
    if (validationError) {
      setError(validationError);
      return;
    }
    setSubmitting(true);
    try {
      const result = await saveService(buildPayload());
      if (!result || !result.id) {
        throw new Error('Respons server tidak memuat data jasa.');
      }
      let notice = 'Jasa berhasil ditambahkan dan tersedia di katalog.';
      if (service) {
        notice = 'Jasa berhasil diperbarui.';
      }
      navigate(`/detail-jasa/${result.id}`, { state: { notice: notice } });
    } catch (cause) {
      setError(cause?.message || 'Gagal menyimpan jasa. Coba lagi.');
    } finally {
      setSubmitting(false);
    }
  }

  function clearError() {
    setError('');
  }

  let errorBox = null;
  if (error) {
    errorBox = (
      <Notice type="error" onClose={clearError}>
        {error}
      </Notice>
    );
  }

  return (
    <div>
      <div className="row gx-lg-5 gy-4">
        <div className="col-lg-8">
          <form onSubmit={handleSubmit}>
            {errorBox}
            <DetailSection
              form={form}
              user={user}
              onChange={handleFieldChange}
              onSpellCheckApply={handleDescriptionSpellCheck}
            />
            <PackageSection
              packages={packages}
              onUpdate={handlePackageUpdate}
              onRemove={handlePackageRemove}
              onAdd={handlePackageAdd}
            />
            <AgreementSection
              agreed={agreed}
              isEditing={Boolean(service)}
              submitting={submitting}
              onAgreedChange={handleAgreedChange}
            />
          </form>
        </div>
        <div className="col-lg-4">
          <PreviewPanel form={form} packages={packages} user={user} />
        </div>
      </div>
    </div>
  );
}

function LoginRequired({ serviceId }) {
  let returnPath = '/tambah-jasa';
  if (serviceId) {
    returnPath = `/edit-jasa/${serviceId}`;
  }
  return (
    <EmptyState
      title="Masuk untuk melanjutkan"
      description="Gunakan akun penyedia untuk menawarkan keahlianmu."
    >
      <Link className="button button-blue" to="/login" state={{ from: returnPath }}>
        Masuk sekarang
      </Link>
    </EmptyState>
  );
}

function ProviderRequired() {
  return (
    <EmptyState
      title="Jadilah penyedia terlebih dahulu"
      description="Lengkapi pendaftaran penyedia melalui profil untuk membuka fitur tambah jasa."
    >
      <Link className="button button-blue" to="/profil">
        Daftar menjadi penyedia{' '}
        <span aria-hidden="true">
          <LuArrowRight />
        </span>
      </Link>
    </EmptyState>
  );
}

function CannotEdit() {
  return (
    <EmptyState
      title="Jasa tidak dapat diedit"
      description="Hanya pemilik jasa yang dapat memperbarui rincian dan paketnya."
    >
      <Link className="button button-blue" to="/jasa-saya">
        Kembali ke jasa saya
      </Link>
    </EmptyState>
  );
}

function PageTitle({ isEditing }) {
  if (isEditing) {
    return (
      <>
        Perbarui detail.
        <br />
        <em>Jaga kualitasnya.</em>
      </>
    );
  }
  return (
    <>
      Skill kamu.
      <br />
      <em>Karya berikutnya.</em>
    </>
  );
}

export default function TambahJasaPage() {
  const { serviceId } = useParams();
  const { state, user, saveService } = useDemo();

  const serviceList = Array.isArray(state?.services) ? state.services : [];
  let service;
  for (let i = 0; i < serviceList.length; i += 1) {
    if (serviceList[i].id === serviceId) {
      service = serviceList[i];
    }
  }

  useEffect(
    function updateTitle() {
      let label = 'Tambah jasa';
      if (serviceId) {
        label = 'Edit jasa';
      }
      document.title = `${label} - SewaSkill`;
    },
    [serviceId],
  );

  let content;
  if (!user) {
    content = <LoginRequired serviceId={serviceId} />;
  } else if (user.role !== 'penyedia') {
    content = <ProviderRequired />;
  } else if (serviceId && (!service || service.ownerId !== user.id)) {
    content = <CannotEdit />;
  } else {
    content = (
      <ServiceEditor
        key={serviceId || 'new'}
        service={service}
        user={user}
        saveService={saveService}
      />
    );
  }

  let description =
    'Tawarkan jasa digital dengan rincian yang jelas dan pilihan paket sesuai kebutuhan pemesan.';
  if (serviceId) {
    description =
      'Sesuaikan informasi, paket, dan harga agar tetap cocok dengan layanan yang kamu tawarkan.';
  }

  return (
    <main>
      <PageHeading
        eyebrow="RUANG UNTUK KEAHLIANMU"
        title={<PageTitle isEditing={Boolean(serviceId)} />}
        description={description}
      />
      <section className="page-section">
        <div className="container">{content}</div>
      </section>
    </main>
  );
}
