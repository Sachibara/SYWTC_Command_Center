// Fictional presentation fixtures. No company documents or customer data.
export const sampleSections = {
  members: 'DEMO · 42 active members · 6 new this month (illustrative snapshot)',
  coaching: 'DEMO · 8 sessions scheduled · 5 completed (illustrative snapshot)',
  events: 'DEMO · Speaker workshop · 24 registrations (illustrative snapshot)',
  support: 'DEMO · 7 open requests · 3 awaiting reply (illustrative snapshot)',
  projects: 'DEMO · 12 tasks · 8 open · 4 completed (illustrative snapshot)',
};

export function seedPresentation(app) {
  const rows = [
    ['001', 150000, ['payment.succeeded']],
    ['002', 250000, ['payment.succeeded']],
    ['003', 99000, ['payment.failed', 'payment.succeeded']],
    ['004', 49000, ['payment.failed', 'payment.failed']],
    ['005', 19900, ['payment.failed']],
    ['006', 75000, ['payment.succeeded', 'payment.disputed']],
  ];
  for (const [id, amount, types] of rows) {
    for (const [index, type] of types.entries()) {
      app.run({
        action: 'payment-event',
        event_id: `DEMO-SEED-${id}-${index}`,
        invoice_id: `INV-DEMO-${id}`,
        customer_id: `DEMO-CUSTOMER-${id}`,
        event_type: type,
        amount_cents: amount,
        currency: 'USD',
      });
    }
  }
  const procedures = [
    [
      'Failed payment',
      'What should I do after a failed payment?',
      'DEMO PROCEDURE ONLY: Open the payment case, verify the invoice and amount, and assign an internal follow-up owner. Do not contact a customer from this demonstration. A later successful full payment marks this demo case recovered.',
    ],
    [
      'Disputes',
      'How should we handle a disputed payment?',
      'DEMO PROCEDURE ONLY: Review the disputed case separately from failed payments. Assign it to the demonstration finance owner. Do not issue a refund or assume the bank has reversed the charge.',
    ],
    [
      'Support',
      'How do I escalate a support request?',
      'DEMO PROCEDURE ONLY: Record the request summary, urgency and owner in the internal support queue. Escalate an unresolved request to the demonstration Operations lead. No message is sent by this demo.',
    ],
    [
      'Onboarding',
      'What should a new team member do first?',
      'DEMO PROCEDURE ONLY: Review the assigned onboarding materials, confirm your role with your manager, and request the tools needed for your tasks. This fictional example is not an approved company onboarding policy.',
    ],
  ];
  for (const [section, question, content] of procedures) {
    app.run({
      action: 'knowledge-save',
      document: 'FICTIONAL DEMO PLAYBOOK',
      section,
      version: 'Demo v1 — not company policy',
      content,
      questions: question,
      approved: true,
    });
  }
}
