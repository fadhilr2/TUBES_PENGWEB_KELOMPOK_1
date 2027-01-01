import { LuArrowRight, LuStar } from 'react-icons/lu';
import Button from '../components/Button';
import { useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useDemo } from '../state/DemoContext';
import { api } from '../state/api';
import { categoryLabels, money, servicePrice } from '../state/format';
import { filterServices, sortServices, validatePriceRange } from '../state/catalog';
import { EmptyState, Notice, PageHeading } from '../components/UI';
import ServiceCard from '../components/ServiceCard';
import { useTitle } from '../hooks/useTitle';
import { useDebouncedValue } from '../hooks/useDebouncedValue';

function findUser(users, userId) {
  return users.find((item) => item.id === userId);
}

function getAvailableServices(state) {
  const result = [];
  for (const service of state.services) {
    if (service.hidden) {
      continue;
    }
    if (service.available) {
      result.push(service);
    }
  }
  return result;
}

function getRating(service) {
  return service.rating || 0;
}

function getLocations(services) {
  const locations = [];
  for (const service of services) {
    if (!locations.includes(service.location)) {
      locations.push(service.location);
    }
  }
  return locations.sort();
}

function CatalogHeading({ favoritesOnly, user }) {
  let eyebrow = 'KATALOG JASA DIGITAL';
  let title = (
    <>
      Skill yang tepat.
      <br />
      <em>Untuk ide hebat.</em>
    </>
  );
  let description =
    'Temukan talent berdasarkan keahlian, lokasi, dan biaya yang sesuai kebutuhanmu.';

  if (favoritesOnly) {
    eyebrow = 'SIMPAN SKILL PILIHANMU';
    title = (
      <>
        Yang kamu suka.
        <br />
        <em>Tinggal mulai.</em>
      </>
    );
    description = 'Koleksi jasa yang kamu simpan, siap untuk kolaborasi berikutnya.';
  }

  let shareLink = '/register';
  if (user) {
    shareLink = '/tambah-jasa';
  }

  return (
    <PageHeading eyebrow={eyebrow} title={title} description={description}>
      <Link className="button button-white" to={shareLink}>
        Bagikan keahlianmu <LuArrowRight />
      </Link>
    </PageHeading>
  );
}

function CatalogFilters({ values, setters, locations, onReset }) {
  function handleSubmit(event) {
    event.preventDefault();
  }

  function handleQuery(event) {
    setters.setQuery(event.target.value);
  }

  function handleCategory(event) {
    setters.setCategory(event.target.value);
  }

  function handleRegion(event) {
    setters.setRegion(event.target.value);
  }

  function handleMinimum(event) {
    setters.setMinimum(event.target.value);
  }

  function handleMaximum(event) {
    setters.setMaximum(event.target.value);
  }

  function handleSort(event) {
    setters.setSort(event.target.value);
  }

  const categoryOptions = [];
  for (const id of Object.keys(categoryLabels)) {
    categoryOptions.push(
      <option key={id} value={id}>
        {categoryLabels[id]}
      </option>,
    );
  }

  const locationOptions = [];
  for (const location of locations) {
    locationOptions.push(<option key={location}>{location}</option>);
  }

  return (
    <form className="catalog-filters" onSubmit={handleSubmit} aria-label="Filter katalog">
      <div className="row g-3">
        <div className="field col-12">
          <label htmlFor="search-services">Cari jasa atau talent</label>
          <input
            id="search-services"
            type="search"
            value={values.query}
            onChange={handleQuery}
            placeholder="Contoh: video, desain, atau Kendari"
          />
        </div>
        <div className="field col-12 col-md-6 col-lg-4">
          <label htmlFor="category-filter">Keahlian</label>
          <select id="category-filter" value={values.category} onChange={handleCategory}>
            <option value="">Semua keahlian</option>
            {categoryOptions}
          </select>
        </div>
        <div className="field col-12 col-md-6 col-lg-4">
          <label htmlFor="region-filter">Lokasi</label>
          <select id="region-filter" value={values.region} onChange={handleRegion}>
            <option value="">Semua lokasi</option>
            {locationOptions}
          </select>
        </div>
        <div className="field col-12 col-md-6 col-lg-4">
          <label htmlFor="minimum-price">Harga minimum</label>
          <input
            id="minimum-price"
            type="number"
            min="0"
            step="1000"
            placeholder="Rp 0"
            value={values.minimum}
            onChange={handleMinimum}
          />
        </div>
        <div className="field col-12 col-md-6 col-lg-4">
          <label htmlFor="maximum-price">Harga maksimum</label>
          <input
            id="maximum-price"
            type="number"
            min="0"
            step="1000"
            placeholder="Tanpa batas"
            value={values.maximum}
            onChange={handleMaximum}
          />
        </div>
        <div className="field col-12 col-md-6 col-lg-4">
          <label htmlFor="sort-services">Urutkan</label>
          <select id="sort-services" value={values.sort} onChange={handleSort}>
            <option value="rating">Rating tertinggi</option>
            <option value="harga-asc">Harga terendah</option>
            <option value="harga-desc">Harga tertinggi</option>
          </select>
        </div>
        <div className="col-12 col-md-6 col-lg-4 d-flex align-items-end">
          <Button type="button" className="button button-outline" onClick={onReset}>
            Reset filter
          </Button>
        </div>
      </div>
    </form>
  );
}

function AiSearch({ user, services }) {
  const [need, setNeed] = useState('');
  const [results, setResults] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(event) {
    event.preventDefault();
    setResults(null);
    setError('');
    setPending(true);
    try {
      const result = await api.request('/services/ai-search', {
        method: 'POST',
        body: { need },
      });
      setResults(result.data.results);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setPending(false);
    }
  }

  function handleNeed(event) {
    setNeed(event.target.value);
  }

  function closeResults() {
    setResults(null);
  }

  if (!user) {
    return (
      <section className="ai-search" aria-label="Cari jasa dengan AI">
        <p className="ai-search-title">Bingung pilih jasa?</p>
        <p>
          <Link className="text-link" to="/login">
            Masuk
          </Link>{' '}
          untuk menceritakan kebutuhanmu dan biarkan Gemini memilihkan jasa yang cocok.
        </p>
      </section>
    );
  }

  const cards = [];
  if (results) {
    for (const result of results) {
      const service = services.find((item) => item.id === result.serviceId);
      if (!service) {
        continue;
      }
      cards.push(
        <div className="col" key={service.id}>
          <ServiceCard service={service} />
          <p className="ai-search-reason">{result.reason}</p>
        </div>,
      );
    }
  }

  return (
    <section className="ai-search" aria-label="Cari jasa dengan AI">
      <form onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor="ai-need" className="ai-search-title">
            Ceritakan kebutuhanmu, Gemini bantu pilihkan jasanya
          </label>
          <textarea
            id="ai-need"
            rows="3"
            minLength="10"
            maxLength="500"
            placeholder="Contoh: butuh logo untuk kedai kopi dengan budget sekitar 100 ribu."
            value={need}
            onChange={handleNeed}
          />
          <small>Jangan menulis data pribadi. Teks ini dikirim ke Gemini.</small>
        </div>
        <Button
          type="submit"
          className="button button-blue"
          disabled={pending || need.trim().length < 10}
        >
          {pending ? 'Mencari jasa...' : 'Cari dengan AI'}
        </Button>
      </form>
      {error && <Notice type="error">{error}</Notice>}
      {results && (
        <div className="ai-search-results" aria-live="polite">
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-3">
            <p className="ai-search-title">Draf rekomendasi Gemini</p>
            <Button type="button" className="button button-outline" onClick={closeResults}>
              Tutup hasil
            </Button>
          </div>
          <p className="ai-search-note">
            Ini hanya saran dan belum disimpan ke mana pun. Periksa dulu jasanya, lalu tekan ikon
            hati untuk menyimpan ke favorit atau buka jasa untuk memesan.
          </p>
          {cards.length === 0 && (
            <p>Belum ada jasa yang cocok. Coba jelaskan kebutuhanmu dengan kata lain.</p>
          )}
          {cards.length > 0 && (
            <div className="row row-cols-1 row-cols-md-2 row-cols-lg-3 g-4">{cards}</div>
          )}
        </div>
      )}
    </section>
  );
}

function ViewToggle({ view, setView }) {
  function showGrid() {
    setView('grid');
  }

  function showTable() {
    setView('table');
  }

  let gridClass = 'tab';
  let tableClass = 'tab';
  if (view === 'grid') {
    gridClass = 'tab active';
  } else {
    tableClass = 'tab active';
  }

  return (
    <div className="tabs" role="group" aria-label="Tampilan katalog">
      <Button type="button" className={gridClass} aria-pressed={view === 'grid'} onClick={showGrid}>
        Kartu
      </Button>
      <Button
        type="button"
        className={tableClass}
        aria-pressed={view === 'table'}
        onClick={showTable}
      >
        Tabel
      </Button>
    </div>
  );
}

function ServiceGrid({ services }) {
  const cards = [];
  for (const service of services) {
    cards.push(
      <div className="col" key={service.id}>
        <ServiceCard service={service} />
      </div>,
    );
  }

  return <div className="row row-cols-1 row-cols-md-2 row-cols-lg-3 g-4">{cards}</div>;
}

function ServiceTable({ services, users }) {
  const rows = [];
  for (const service of services) {
    const owner = findUser(users, service.ownerId);
    let ownerName = '';
    if (owner) {
      ownerName = owner.name;
    }
    const rating = getRating(service);

    rows.push(
      <tr key={service.id}>
        <td>
          <strong>{service.title}</strong>
          <small>{ownerName}</small>
        </td>
        <td>{categoryLabels[service.category]}</td>
        <td>{service.location}</td>
        <td>{money(servicePrice(service))}</td>
        <td>
          <LuStar /> {rating.toFixed(1)}
        </td>
        <td>
          <Link className="text-link" to={`/detail-jasa/${service.id}`}>
            Lihat jasa <LuArrowRight />
          </Link>
        </td>
      </tr>,
    );
  }

  return (
    <div className="table-scroll">
      <table className="data-table">
        <caption className="visually-hidden">Daftar jasa SewaSkill</caption>
        <thead>
          <tr>
            <th>Talent & jasa</th>
            <th>Keahlian</th>
            <th>Lokasi</th>
            <th>Mulai dari</th>
            <th>Rating</th>
            <th>Detail</th>
          </tr>
        </thead>
        <tbody>{rows}</tbody>
      </table>
    </div>
  );
}

function CatalogEmpty({ favoritesOnly, onReset }) {
  let title = 'Belum ketemu yang cocok.';
  if (favoritesOnly) {
    title = 'Belum ada favorit yang cocok.';
  }

  return (
    <EmptyState title={title} description="Coba keahlian atau kata pencarian lain.">
      <Button className="button button-blue" onClick={onReset}>
        Reset pencarian
      </Button>
      {favoritesOnly && (
        <Link className="text-link" to="/katalog">
          Jelajahi katalog <LuArrowRight />
        </Link>
      )}
    </EmptyState>
  );
}

function CatalogResults({ services, view, favoritesOnly, users, onReset }) {
  if (services.length === 0) {
    return <CatalogEmpty favoritesOnly={favoritesOnly} onReset={onReset} />;
  }
  if (view === 'grid') {
    return <ServiceGrid services={services} />;
  }
  return <ServiceTable services={services} users={users} />;
}

export default function KatalogPage() {
  const { state, user } = useDemo();
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const favoritesOnly = pathname === '/favorit';

  let pageTitle = 'Katalog jasa';
  if (favoritesOnly) {
    pageTitle = 'Favorit';
  }
  useTitle(pageTitle);

  const [query, setQuery] = useState(params.get('q') || '');
  const [category, setCategory] = useState(params.get('category') || '');
  const [region, setRegion] = useState('');
  const [minimum, setMinimum] = useState('');
  const [maximum, setMaximum] = useState('');
  const [sort, setSort] = useState('rating');
  const [view, setView] = useState('grid');

  const debouncedQuery = useDebouncedValue(query, 300);
  const available = useMemo(() => getAvailableServices(state), [state]);
  const locations = useMemo(() => getLocations(available), [available]);

  const favorites = useMemo(() => {
    if (user && state.favorites[user.id]) {
      return state.favorites[user.id];
    }
    return [];
  }, [user, state.favorites]);

  const services = useMemo(() => {
    const filters = {
      favoritesOnly,
      favorites,
      query: debouncedQuery,
      category,
      region,
      minimum,
      maximum,
    };
    return sortServices(filterServices(available, state.users, filters), sort);
  }, [
    available,
    state.users,
    favoritesOnly,
    favorites,
    debouncedQuery,
    category,
    region,
    minimum,
    maximum,
    sort,
  ]);

  function resetFilters() {
    setQuery('');
    setCategory('');
    setRegion('');
    setMinimum('');
    setMaximum('');
    setSort('rating');
  }

  const priceError = validatePriceRange(minimum, maximum);

  const values = { query, category, region, minimum, maximum, sort };
  const setters = { setQuery, setCategory, setRegion, setMinimum, setMaximum, setSort };

  return (
    <main>
      <CatalogHeading favoritesOnly={favoritesOnly} user={user} />
      <section className="page-section">
        <div className="container">
          {!favoritesOnly && <AiSearch user={user} services={available} />}
          <CatalogFilters
            values={values}
            setters={setters}
            locations={locations}
            onReset={resetFilters}
          />
          {priceError && <Notice type="error">{priceError}</Notice>}
          <div className="catalog-toolbar d-flex flex-wrap align-items-center justify-content-between gap-3">
            <p aria-live="polite">
              <strong>{services.length}</strong> jasa ditemukan
            </p>
            <ViewToggle view={view} setView={setView} />
          </div>
          <CatalogResults
            services={services}
            view={view}
            favoritesOnly={favoritesOnly}
            users={state.users}
            onReset={resetFilters}
          />
          <p className="demo-note">
            Profil, ulasan, dan transaksi menggunakan data demo. Gambar merupakan ilustrasi layanan.
          </p>
        </div>
      </section>
    </main>
  );
}
