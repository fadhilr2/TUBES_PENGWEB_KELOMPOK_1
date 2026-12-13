import { OrdersService } from '../../src/orders/orders.service';

function createFakeDatabase() {
  return {
    order: {
      findFirst: jest.fn(),
    },
  } as any;
}

function deliveredOrder() {
  return {
    id: 'order-1',
    buyerId: 'buyer-1',
    status: 'dikirim',
    serviceTitle: 'Desain Logo',
    packageName: 'Basic',
    brief: 'Logo toko kopi warna biru',
  };
}

function groqReplies(content: string) {
  return jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ choices: [{ message: { content } }] }),
  } as Response);
}

function groqFailsWith(status: number) {
  return jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: false,
    status,
    json: async () => ({}),
  } as Response);
}

describe('OrdersService draftComplaint', () => {
  let database: any;
  let orders: OrdersService;

  beforeEach(() => {
    database = createFakeDatabase();
    orders = new OrdersService(database);
    database.order.findFirst.mockResolvedValue(deliveredOrder());
    process.env.GROQ_API_KEY = 'gsk_test_key';
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('returns the complaint written by the AI', async () => {
    groqReplies('{"complaint": "Warna logo tidak sesuai brief yang meminta warna biru."}');

    const result = await orders.draftComplaint('order-1', 'buyer-1', 'warnanya merah bukan biru');

    expect(result).toEqual({
      complaint: 'Warna logo tidak sesuai brief yang meminta warna biru.',
    });
  });

  it('sends the API key, the gpt-oss-120b model, and JSON mode to Groq', async () => {
    const fetch = groqReplies('{"complaint": "Warna logo tidak sesuai brief."}');

    await orders.draftComplaint('order-1', 'buyer-1', 'warnanya merah bukan biru');

    const [url, options] = fetch.mock.calls[0] as [string, any];
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(options.headers.Authorization).toBe('Bearer gsk_test_key');
    const sent = JSON.parse(options.body);
    expect(sent.model).toBe('openai/gpt-oss-120b');
    expect(sent.reasoning_effort).toBe('low');
    expect(sent.response_format).toEqual({ type: 'json_object' });
  });

  it('puts the order brief and the buyer notes inside tags', async () => {
    const fetch = groqReplies('{"complaint": "Warna logo tidak sesuai brief."}');

    await orders.draftComplaint('order-1', 'buyer-1', 'warnanya merah bukan biru');

    const sent = JSON.parse((fetch.mock.calls[0][1] as any).body);
    const userMessage = sent.messages[1].content;
    expect(userMessage).toContain('<brief>Logo toko kopi warna biru</brief>');
    expect(userMessage).toContain('<catatan>warnanya merah bukan biru</catatan>');
  });

  it('trims spaces and cuts very long answers to 2000 characters', async () => {
    const longText = '  ' + 'a'.repeat(3000) + '  ';
    groqReplies(JSON.stringify({ complaint: longText }));

    const result = await orders.draftComplaint('order-1', 'buyer-1', 'hasilnya jelek');

    expect(result.complaint.length).toBe(2000);
    expect(result.complaint.startsWith('a')).toBe(true);
  });

  it('refuses when the API key is missing', async () => {
    delete process.env.GROQ_API_KEY;
    const fetch = groqReplies('{}');

    await expect(
      orders.draftComplaint('order-1', 'buyer-1', 'hasilnya jelek'),
    ).rejects.toMatchObject({
      status: 503,
      response: { code: 'AI_UNAVAILABLE' },
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('refuses an order that is not delivered yet', async () => {
    database.order.findFirst.mockResolvedValue({ ...deliveredOrder(), status: 'dibayar' });
    const fetch = groqReplies('{}');

    await expect(
      orders.draftComplaint('order-1', 'buyer-1', 'hasilnya jelek'),
    ).rejects.toMatchObject({
      status: 409,
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('refuses an order that belongs to someone else', async () => {
    database.order.findFirst.mockResolvedValue(null);

    await expect(
      orders.draftComplaint('order-1', 'other-buyer', 'hasilnya jelek'),
    ).rejects.toMatchObject({
      status: 404,
    });
  });

  it('explains when Groq is busy', async () => {
    groqFailsWith(429);

    await expect(
      orders.draftComplaint('order-1', 'buyer-1', 'hasilnya jelek'),
    ).rejects.toMatchObject({
      status: 503,
      response: { code: 'AI_BUSY' },
    });
  });

  it('explains when Groq returns an error', async () => {
    groqFailsWith(500);

    await expect(
      orders.draftComplaint('order-1', 'buyer-1', 'hasilnya jelek'),
    ).rejects.toMatchObject({
      status: 502,
      response: { code: 'AI_FAILED' },
    });
  });

  it('explains when Groq cannot be reached', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('offline'));

    await expect(
      orders.draftComplaint('order-1', 'buyer-1', 'hasilnya jelek'),
    ).rejects.toMatchObject({
      status: 503,
      response: { code: 'AI_UNAVAILABLE' },
    });
  });

  it('refuses an answer that is not JSON', async () => {
    groqReplies('Maaf, saya tidak bisa membantu.');

    await expect(
      orders.draftComplaint('order-1', 'buyer-1', 'hasilnya jelek'),
    ).rejects.toMatchObject({
      status: 502,
    });
  });

  it('refuses an answer without a complaint', async () => {
    groqReplies('{"complaint": ""}');

    await expect(
      orders.draftComplaint('order-1', 'buyer-1', 'hasilnya jelek'),
    ).rejects.toMatchObject({
      status: 502,
      response: { code: 'AI_FAILED' },
    });
  });
});
