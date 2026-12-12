import { useState } from 'react';
import { api } from '../state/api';
import Button from './Button';
import { Notice } from './UI';

export default function BriefField() {
  const [brief, setBrief] = useState('');
  const [proposal, setProposal] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function requestDraft() {
    setProposal(null);
    setError('');
    setPending(true);
    try {
      const result = await api.request('/ai/brief-draft', { method: 'POST', body: { brief } });
      setProposal({ source: brief, draft: result.data.brief });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setPending(false);
    }
  }

  function applyDraft() {
    setBrief(proposal.draft);
    setProposal(null);
    document.getElementById('order-brief')?.focus();
  }

  return (
    <div className="field">
      <label htmlFor="order-brief">Brief proyek</label>
      <textarea
        id="order-brief"
        name="brief"
        rows="6"
        minLength="10"
        maxLength="5000"
        placeholder="Ceritakan tujuan proyek, gaya yang diinginkan, referensi, dan hasil yang kamu butuhkan."
        required
        value={brief}
        onChange={(event) => {
          setBrief(event.target.value);
          setProposal(null);
        }}
      />
      <small>Tulis kebutuhan proyek tanpa data pribadi sebelum mengirim brief ke Gemini.</small>
      <div>
        <Button
          type="button"
          className="button button-outline"
          disabled={pending || brief.trim().length < 10}
          onClick={requestDraft}
        >
          Rapikan dengan Gemini
        </Button>
      </div>
      {pending && <Notice>Menyusun draf brief…</Notice>}
      {error && <Notice type="error">{error}</Notice>}
      {proposal?.source === brief && (
        <section className="p-3 border rounded" aria-label="Draf Gemini" aria-live="polite">
          <p className="fw-semibold mb-2">Draf Gemini</p>
          <p className="text-break" style={{ whiteSpace: 'pre-wrap' }}>
            {proposal.draft}
          </p>
          <div className="d-flex flex-wrap gap-2">
            <Button type="button" className="button button-blue" onClick={applyDraft}>
              Gunakan draf
            </Button>
            <Button
              type="button"
              className="button button-outline"
              onClick={() => setProposal(null)}
            >
              Abaikan
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
