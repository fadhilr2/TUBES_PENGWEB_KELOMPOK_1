import { LuArrowRight } from 'react-icons/lu';
import Button from '../components/Button';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useDemo } from '../state/DemoContext';
import ServiceCard from '../components/ServiceCard';
import { EmptyState, Notice, PageHeading } from '../components/UI';
import { useTitle } from '../hooks/useTitle';

function AddServiceLink({ role }) {
  if (role === 'penyedia') {
    return (
      <Link className="button button-white" to="/tambah-jasa">
        Tambah jasa <LuArrowRight />
      </Link>
    );
  }
  return (
    <Link className="button button-white" to="/profil">
      Daftar menjadi penyedia <LuArrowRight />
    </Link>
  );
}

function ServiceItem({ service, deletingId, onDelete }) {
  function handleDelete() {
    onDelete(service.id);
  }

  let hiddenBadge = null;
  if (service.hidden) {
    hiddenBadge = <span className="status-badge">Disembunyikan admin</span>;
  }

  const isDeleting = deletingId === service.id;

  return (
    <div className="col">
      <ServiceCard service={service} />
      <div className="d-flex flex-wrap align-items-center gap-3 mt-4">
        {hiddenBadge}
        <Link className="button button-outline" to={`/edit-jasa/${service.id}`}>
          Edit jasa
        </Link>
        <Button
          className="button button-danger"
          disabled={Boolean(deletingId)}
          onClick={handleDelete}
        >
          {isDeleting ? 'Menghapus…' : 'Hapus jasa'}
        </Button>
      </div>
    </div>
  );
}

function NoServices({ role }) {
  let description = 'Daftar menjadi penyedia melalui profil, lalu tambahkan jasa pertamamu.';
  let linkTarget = '/profil';
  let linkLabel = 'Buka profil';
  if (role === 'penyedia') {
    description = 'Tambahkan jasa dan paket pertamamu untuk mulai menawarkan keahlian.';
    linkTarget = '/tambah-jasa';
    linkLabel = 'Tambah jasa pertama';
  }

  return (
    <EmptyState title="Keahlianmu bisa jadi awal cerita." description={description}>
      <Link className="button button-blue" to={linkTarget}>
        {linkLabel} <LuArrowRight />
      </Link>
    </EmptyState>
  );
}

export default function MyServicesPage() {
  useTitle('Jasa saya');
  const { state, user, deleteService } = useDemo();
  const [notice, setNotice] = useState(null);
  const [deletingId, setDeletingId] = useState('');

  if (!user) {
    return (
      <main>
        <PageHeading
          eyebrow="RUANG UNTUK KEAHLIANMU"
          title={
            <>
              Jasa kamu.
              <br />
              <em>Karya berikutnya.</em>
            </>
          }
          description="Masuk terlebih dahulu untuk melihat dan mengelola jasa milikmu."
        />
        <section className="page-section">
          <div className="container">
            <EmptyState
              title="Masuk untuk melanjutkan"
              description="Gunakan akunmu untuk melihat dan mengelola daftar jasa."
            >
              <Link className="button button-blue" to="/login" state={{ from: '/jasa-saya' }}>
                Masuk sekarang
              </Link>
            </EmptyState>
          </div>
        </section>
      </main>
    );
  }

  const allServices = Array.isArray(state?.services) ? state.services : [];
  const services = allServices.filter(function belongsToUser(item) {
    return item.ownerId === user.id;
  });

  async function handleDelete(id) {
    if (!id) {
      setNotice({ type: 'error', message: 'Data jasa tidak valid.' });
      return;
    }
    if (deletingId) {
      return;
    }
    const confirmed = window.confirm('Hapus jasa ini beserta ulasannya?');
    if (!confirmed) {
      return;
    }
    setNotice(null);
    setDeletingId(id);
    try {
      await deleteService(id);
      setNotice({ type: 'success', message: 'Jasa berhasil dihapus.' });
    } catch (cause) {
      setNotice({
        type: 'error',
        message: cause?.message || 'Gagal menghapus jasa. Coba lagi.',
      });
    } finally {
      setDeletingId('');
    }
  }

  function clearNotice() {
    setNotice(null);
  }

  let content;
  if (services.length > 0) {
    const items = services.map(function renderService(service) {
      return (
        <ServiceItem
          key={service.id}
          service={service}
          deletingId={deletingId}
          onDelete={handleDelete}
        />
      );
    });
    content = <div className="row row-cols-1 row-cols-md-2 row-cols-lg-3 g-4">{items}</div>;
  } else {
    content = <NoServices role={user.role} />;
  }

  return (
    <main>
      <PageHeading
        eyebrow="RUANG UNTUK KEAHLIANMU"
        title={
          <>
            Jasa kamu.
            <br />
            <em>Karya berikutnya.</em>
          </>
        }
        description="Kelola penawaran, sesuaikan paket, dan bantu ide orang lain menjadi nyata."
      >
        <AddServiceLink role={user.role} />
      </PageHeading>
      <section className="page-section">
        <div className="container">
          {notice && (
            <Notice type={notice.type} onClose={clearNotice}>
              {notice.message}
            </Notice>
          )}
          {content}
        </div>
      </section>
    </main>
  );
}
