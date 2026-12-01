export function paymentProjection(rows) {
  const unique = new Map();
  for (const e of rows) {
    const previous = unique.get(e.event_id);
    if (previous) {
      for (const key of ['invoice_id', 'customer_id', 'event_type', 'amount_cents', 'currency']) {
        if ((previous[key] ?? '') !== (e[key] ?? ''))
          throw new Error('Conflicting payment event records');
      }
    } else unique.set(e.event_id, e);
  }
  const events = [...unique.values()].sort(
    (a, b) =>
      a.occurred_at.localeCompare(b.occurred_at) ||
      String(a.created_date || '').localeCompare(String(b.created_date || '')),
  );
  const invoices = new Map(),
    totals = new Map(),
    notifications = [];
  for (const e of events) {
    const currency = e.currency || 'UNSPECIFIED';
    if (!totals.has(currency))
      totals.set(currency, {
        currency,
        revenue_cents: 0,
        outstanding_cents: 0,
        recovered_cents: 0,
        failed_attempts: 0,
        disputed_cents: 0,
        disputes: 0,
      });
    const total = totals.get(currency);
    let invoice = invoices.get(e.invoice_id);
    if (
      invoice &&
      (invoice.customer_id !== e.customer_id ||
        invoice.amount_cents !== e.amount_cents ||
        invoice.currency !== currency)
    )
      throw new Error(
        'Invalid invoice identity, amount or currency change; use a new invoice for a new charge',
      );
    if (!invoice) {
      invoice = {
        invoice_id: e.invoice_id,
        customer_id: e.customer_id,
        amount_cents: e.amount_cents,
        currency,
        status: 'new',
        paid: false,
        recovered: false,
        failed: false,
        disputed: false,
        opened_at: e.occurred_at,
        updated_at: e.occurred_at,
      };
      invoices.set(e.invoice_id, invoice);
    }
    const before = invoice.status;
    if (e.event_type === 'payment.failed') {
      total.failed_attempts++;
      invoice.failed = true;
      if (!invoice.paid && !invoice.disputed) invoice.status = 'open';
    } else if (e.event_type === 'payment.succeeded') {
      if (!invoice.paid) {
        total.revenue_cents += e.amount_cents;
        invoice.recovered = invoice.failed;
        if (invoice.recovered) total.recovered_cents += e.amount_cents;
      }
      invoice.paid = true;
      if (!invoice.disputed) invoice.status = invoice.recovered ? 'recovered' : 'paid';
    } else if (e.event_type === 'payment.disputed') {
      invoice.disputed = true;
      invoice.status = 'disputed';
    }
    invoice.updated_at = e.occurred_at;
    if (before !== invoice.status && invoice.status !== 'paid')
      notifications.push({
        event_id: e.event_id,
        invoice_id: e.invoice_id,
        message: 'Sample invoice ' + e.invoice_id + ' is ' + invoice.status,
        status: invoice.status,
        created_at: e.occurred_at,
        channel: 'Internal team inbox',
        delivery: 'recorded',
      });
  }
  const cases = [...invoices.values()]
    .filter((i) => i.failed || i.disputed)
    .map(({ paid, recovered, failed, disputed, ...rest }) => rest);
  for (const i of invoices.values()) {
    const total = totals.get(i.currency);
    if (i.status === 'open') total.outstanding_cents += i.amount_cents;
    if (i.disputed) {
      total.disputes++;
      total.disputed_cents += i.amount_cents;
    }
  }
  return {
    cases: cases.reverse(),
    notifications: notifications.reverse(),
    totals: [...totals.values()],
    last_event_at: events.at(-1)?.occurred_at || null,
    events,
  };
}

export function paymentFinance(projection) {
  const finance = { data_mode: 'SAMPLE — full invoice payments, all stored history' };
  for (const t of projection.totals) {
    for (const key of [
      'revenue_cents',
      'outstanding_cents',
      'recovered_cents',
      'failed_attempts',
      'disputes',
      'disputed_cents',
    ])
      finance[t.currency + '_' + key] = t[key];
  }
  finance.last_payment_event = projection.last_event_at || 'No payment events recorded';
  finance.refunds = 'Unavailable — refund transactions and rules required';
  finance.net_revenue = 'Unavailable — refunds, fees and tax treatment required';
  finance.cancellations = 'Unavailable — subscription history required';
  finance.churn = 'Unavailable — approved membership history required';
  return finance;
}
