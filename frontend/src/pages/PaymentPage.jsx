import { LuArrowRight } from 'react-icons/lu';
import Button from '../components/Button';
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { PageHeading, Notice, EmptyState, StatusBadge } from '../components/UI';
import { useDemo } from '../state/DemoContext';
import { money } from '../state/format';

const paidStatuses = ['dibayar', 'dikirim', 'menunggu_admin', 'selesai'];

function getUserId(user) {
  if (user) {
    return user.id;
  }
  return null;
}

function getUserBalance(user) {
  if (user && user.balance) {
    return user.balance;
  }
  return 0;
}

function getMethodLabel(order) {
  if (order.paymentMethod) {
    return order.paymentMethod.toUpperCase();
  }
  return undefined;
}

function PaymentTitle({ paid, pending }) {
  if (paid) {
    return (
      <>
        Pembayaran <em>berhasil.</em>
      </>
    );
  }
  if (pending) {
    return (
      <>
        Selesaikan <em>pembayaranmu.</em>
      </>
    );
  }
  return (
    <>
      Pembayaran <em>ditutup.</em>
    </>
  );
}

function OrderNotFound() {
  return (
    <main>
      <PageHeading eyebrow="PEMBAYARAN DEMO" title="Pesanan tidak ditemukan." />
      <section className="page-section">
        <div className="container">
          <EmptyState
            title="Pesanan tidak tersedia"
            description="Buka riwayat untuk melihat pesanan milikmu."
          >
            <Link className="button button-blue" to="/riwayat">
              Lihat riwayat{' '}
              <span aria-hidden="true">
                <LuArrowRight />
              </span>
            </Link>
          </EmptyState>
        </div>
      </section>
    </main>
  );
}

function OutcomeOption({ value, label, outcome, onChange }) {
  return (
    <label>
      <input
        type="radio"
        name="outcome"
        value={value}
        checked={outcome === value}
        onChange={onChange}
      />{' '}
      {label}
    </label>
  );
}

function getMidtransMessage(result) {
  if (result.status === 'dibayar') {
    return {
      tone: 'success',
      text: 'Pembayaran Midtrans terverifikasi. Penyedia dapat mulai mengerjakan pesananmu.',
    };
  }
  if (result.paymentStatus === 'pending') {
    return {
      tone: 'info',
      text: 'Pembayaran belum selesai. Selesaikan di halaman Midtrans, lalu cek status lagi.',
    };
  }
  if (['deny', 'cancel', 'expire', 'failure'].includes(result.paymentStatus)) {
    return {
      tone: 'error',
      text: 'Pembayaran Midtrans gagal atau kedaluwarsa. Batalkan pesanan ini lalu buat pesanan baru.',
    };
  }
  return { tone: 'info', text: 'Status pembayaran: ' + result.paymentStatus + '.' };
}

function MidtransPanel({ loading, onPay }) {
  return (
    <div className="panel mt-4">
      <p className="eyebrow">MIDTRANS SANDBOX</p>
      <p className="muted">
        Kamu akan diarahkan ke halaman pembayaran Midtrans mode uji. Tidak ada uang sungguhan yang
        ditagih. Setelah selesai, kamu kembali ke halaman ini.
      </p>
      <Button className="button button-blue" type="button" disabled={loading} onClick={onPay}>
        {loading ? 'Menyiapkan pembayaran...' : 'Bayar dengan Midtrans'}{' '}
        <span aria-hidden="true">
          <LuArrowRight />
        </span>
      </Button>
    </div>
  );
}

function PaymentForm({ outcome, insufficient, loading, onOutcomeChange, onSubmit }) {
  const payDisabled = (outcome === 'success' && insufficient) || loading;

  return (
    <form onSubmit={onSubmit} className="form-stack d-grid gap-4 mt-4">
      <fieldset className="panel">
        <legend>Hasil simulasi</legend>
        <p className="muted">
          Pilih hasil yang ingin dicoba. Tidak ada uang sungguhan yang ditagih.
        </p>
        <div className="choice-row">
          <OutcomeOption
            value="success"
            label="Berhasil"
            outcome={outcome}
            onChange={onOutcomeChange}
          />
          <OutcomeOption
            value="failed"
            label="Gagal"
            outcome={outcome}
            onChange={onOutcomeChange}
          />
        </div>
      </fieldset>
      {insufficient && (
        <Notice tone="info">
          Saldo demo tidak cukup untuk pembayaran berhasil. Pesanan masih dapat dibatalkan melalui
          riwayat.
        </Notice>
      )}
      <Button className="button button-blue" type="submit" disabled={payDisabled}>
        {loading ? 'Memproses pembayaran...' : 'Bayar sekarang'}{' '}
        <span aria-hidden="true">
          <LuArrowRight />
        </span>
      </Button>
    </form>
  );
}

function PaymentSummary({ order, balance }) {
  return (
    <dl className="summary-list">
      <div>
        <dt>Harga jasa</dt>
        <dd>{money(order.price)}</dd>
      </div>
      <div>
        <dt>Biaya layanan (5%)</dt>
        <dd>{money(order.fee)}</dd>
      </div>
      <div className="summary-total">
        <dt>Total pembayaran</dt>
        <dd>{money(order.total)}</dd>
      </div>
      <div>
        <dt>Saldo demo tersedia</dt>
        <dd>{money(balance)}</dd>
      </div>
    </dl>
  );
}

function AfterPaymentPanel() {
  return (
    <aside className="panel">
      <p className="eyebrow">SETELAH PEMBAYARAN</p>
      <h2>
        Karya dimulai
        <br />
        <em>dari sini.</em>
      </h2>
      <ol className="step-list">
        <li>Penyedia mengerjakan brief dan mengirim tautan hasil.</li>
        <li>Kamu menerima hasil atau mengajukan komplain.</li>
        <li>Admin meninjau pesanan sebelum saldo diteruskan atau dikembalikan.</li>
      </ol>
      <p className="muted">Semua perubahan status dapat dilihat di riwayat pesanan.</p>
    </aside>
  );
}

export default function PaymentPage() {
  const { orderId } = useParams();
  const { state, user, payOrder, refresh, paymentConfig, startMidtrans, syncMidtrans } = useDemo();
  const [outcome, setOutcome] = useState('success');
  const [message, setMessage] = useState(null);
  const [loading, setLoading] = useState(false);
  const [config, setConfig] = useState(null);
  const [searchParams] = useSearchParams();
  const returnedFromMidtrans = searchParams.has('order_id');
  const userId = getUserId(user);

  const order = state.orders.find(function (item) {
    return item.id === orderId && item.buyerId === userId && !item.hiddenForBuyer;
  });

  useEffect(function () {
    document.title = 'Pembayaran - SewaSkill';
  }, []);

  useEffect(
    function loadConfig() {
      let active = true;
      paymentConfig()
        .then(function (data) {
          if (active) {
            setConfig(data);
          }
        })
        .catch(function (error) {
          if (active) {
            setConfig({ midtransEnabled: false, demoEnabled: false });
            setMessage({ tone: 'error', text: error.message });
          }
        });
      return function stop() {
        active = false;
      };
    },
    [paymentConfig],
  );

  const orderIdForSync = order ? order.id : null;
  const midtransReady = Boolean(config && config.midtransEnabled);

  useEffect(
    function syncAfterReturn() {
      if (!returnedFromMidtrans || !midtransReady || !orderIdForSync) {
        return;
      }
      let active = true;
      syncMidtrans(orderIdForSync)
        .then(function (result) {
          if (active) {
            setMessage(getMidtransMessage(result));
          }
        })
        .catch(function (error) {
          if (active) {
            setMessage({ tone: 'error', text: error.message });
          }
        });
      return function stop() {
        active = false;
      };
    },
    [returnedFromMidtrans, midtransReady, orderIdForSync, syncMidtrans],
  );

  async function handleMidtransPay() {
    setLoading(true);
    setMessage(null);
    try {
      const result = await startMidtrans(order.id);
      window.location.assign(result.redirectUrl);
    } catch (error) {
      setMessage({ tone: 'error', text: error.message });
      setLoading(false);
    }
  }

  function handleOutcomeChange(event) {
    setOutcome(event.target.value);
  }

  async function handleSubmitPayment(event) {
    event.preventDefault();
    setLoading(true);
    setMessage(null);

    try {
      await payOrder(order.id, outcome === 'success');
      if (outcome === 'success') {
        setMessage({
          tone: 'success',
          text: 'Pembayaran demo berhasil. Penyedia dapat mulai mengerjakan pesananmu.',
        });
      } else {
        setMessage({
          tone: 'error',
          text: 'Simulasi pembayaran gagal. Saldo tidak berkurang dan pesanan dapat dibayar ulang.',
        });
      }
    } catch (error) {
      if (error instanceof TypeError) {
        setMessage({
          tone: 'error',
          text: 'Tidak dapat terhubung ke server pembayaran. Periksa koneksi internetmu dan coba lagi.',
        });
      } else {
        setMessage({ tone: 'error', text: error.message });
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleCheckStatus() {
    try {
      if (midtransReady) {
        try {
          setMessage(getMidtransMessage(await syncMidtrans(order.id)));
          return;
        } catch (error) {
          if (error.status !== 404) {
            throw error;
          }
        }
      }
      const latest = await refresh();
      const current = latest.orders.find((item) => item.id === order.id);
      if (!current) throw new Error('Pesanan tidak ditemukan.');
      if (current.status === 'menunggu_pembayaran') {
        setMessage({ tone: 'info', text: 'Pesanan masih menunggu pembayaran.' });
      } else {
        setMessage({
          tone: 'info',
          text: `Status terbaru: ${current.status.replaceAll('_', ' ')}.`,
        });
      }
    } catch (error) {
      setMessage({ tone: 'error', text: error.message });
    }
  }

  if (!order) {
    return <OrderNotFound />;
  }

  const pending = order.status === 'menunggu_pembayaran';
  const paid = paidStatuses.includes(order.status);
  const balance = getUserBalance(user);
  const insufficient = balance < order.total;

  return (
    <main>
      <PageHeading
        eyebrow="SATU LANGKAH LAGI"
        title={<PaymentTitle paid={paid} pending={pending} />}
        description="Pembayaran memakai Midtrans mode uji atau saldo demo. Tidak ada uang sungguhan."
      />
      <section className="page-section">
        <div className="container">
          <div className="row gx-lg-5 gy-4">
            <div className="col-lg-8">
              <div className="panel">
                <p className="eyebrow">PESANAN {order.id}</p>
                <h2>{order.serviceTitle}</h2>
                <p className="muted">
                  Paket {order.packageName} · {getMethodLabel(order)}
                </p>
                <StatusBadge status={order.status} />
                {message && <Notice tone={message.tone}>{message.text}</Notice>}
                <PaymentSummary order={order} balance={balance} />
                {pending && !config && <Notice tone="info">Memuat metode pembayaran...</Notice>}
                {pending && config && midtransReady && (
                  <MidtransPanel loading={loading} onPay={handleMidtransPay} />
                )}
                {pending && config && config.demoEnabled && (
                  <PaymentForm
                    outcome={outcome}
                    insufficient={insufficient}
                    loading={loading}
                    onOutcomeChange={handleOutcomeChange}
                    onSubmit={handleSubmitPayment}
                  />
                )}
                {pending && config && !midtransReady && !config.demoEnabled && (
                  <Notice tone="error">
                    Metode pembayaran belum dikonfigurasi di server. Hubungi admin.
                  </Notice>
                )}
                <div className="d-flex flex-wrap align-items-center gap-3 mt-4">
                  <Link className="text-link" to="/riwayat">
                    Kembali ke riwayat{' '}
                    <span aria-hidden="true">
                      <LuArrowRight />
                    </span>
                  </Link>
                  <Button className="text-link" type="button" onClick={handleCheckStatus}>
                    Cek status pembayaran
                  </Button>
                </div>
              </div>
            </div>
            <div className="col-lg-4">
              <AfterPaymentPanel />
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
