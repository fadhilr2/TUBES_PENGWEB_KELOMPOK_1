import { LuArrowRight } from 'react-icons/lu';
import { Link } from 'react-router-dom';
import { EmptyState } from '../../components/UI';
import { money } from '../../state/format';
import { formatDate, logDetails } from './adminHelpers';

export default function SummaryTab({ state }) {
  const {
    userCount,
    pendingCount,
    completedCount,
    completedValue,
    feeRevenue,
    blockedCount,
    visibleCount,
    hiddenCount,
    waitingPaymentCount,
    inProgressCount,
    refundedCount,
    latestLogs: recentLogs,
  } = state.summary;

  let activity;
  if (recentLogs.length > 0) {
    activity = (
      <div className="activity-list">
        {recentLogs.map(function renderLog(log) {
          return (
            <article key={log.id}>
              <strong>{log.action}</strong>
              <p>{logDetails(log)}</p>
              <small>
                {log.actorName} · {formatDate(log.createdAt)}
              </small>
            </article>
          );
        })}
      </div>
    );
  } else {
    activity = (
      <EmptyState
        title="Belum ada aktivitas"
        description="Aktivitas baru akan tercatat setelah ada perubahan."
      />
    );
  }

  return (
    <>
      <div className="stat-grid">
        <div className="row row-cols-2 row-cols-lg-4 g-4">
          <div className="col">
            <article className="stat-item">
              <span>Akun terdaftar</span>
              <strong>{userCount}</strong>
              <small>{blockedCount} akun diblokir</small>
            </article>
          </div>
          <div className="col">
            <article className="stat-item">
              <span>Jasa di katalog</span>
              <strong>{visibleCount}</strong>
              <small>{hiddenCount} jasa disembunyikan</small>
            </article>
          </div>
          <div className="col">
            <article className="stat-item">
              <span>Perlu ditinjau</span>
              <strong>{pendingCount}</strong>
              <Link className="text-link" to="/admin/pesanan">
                Tinjau pesanan{' '}
                <span aria-hidden="true">
                  <LuArrowRight />
                </span>
              </Link>
            </article>
          </div>
          <div className="col">
            <article className="stat-item">
              <span>Transaksi selesai</span>
              <strong>{completedCount}</strong>
              <small>Nilai jasa {money(completedValue)}</small>
            </article>
          </div>
        </div>
      </div>
      <section className="panel">
        <p className="eyebrow dark-eyebrow">RINGKASAN TRANSAKSI</p>
        <h2>
          Alur yang <em>tetap terpantau.</em>
        </h2>
        <div className="stat-grid">
          <div className="row row-cols-2 row-cols-lg-4 g-4">
            <div className="col">
              <div className="stat-item">
                <span>Menunggu pembayaran</span>
                <strong>{waitingPaymentCount}</strong>
              </div>
            </div>
            <div className="col">
              <div className="stat-item">
                <span>Sedang dikerjakan / dikirim</span>
                <strong>{inProgressCount}</strong>
              </div>
            </div>
            <div className="col">
              <div className="stat-item">
                <span>Dikembalikan</span>
                <strong>{refundedCount}</strong>
              </div>
            </div>
            <div className="col">
              <div className="stat-item">
                <span>Biaya layanan dari transaksi selesai</span>
                <strong>{money(feeRevenue)}</strong>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section className="panel">
        <h2>Aktivitas terbaru</h2>
        {activity}
        <Link className="text-link" to="/admin/log">
          Lihat semua aktivitas{' '}
          <span aria-hidden="true">
            <LuArrowRight />
          </span>
        </Link>
      </section>
    </>
  );
}
