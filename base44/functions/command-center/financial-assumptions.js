export const FINANCIAL_ASSUMPTIONS = Object.freeze({
  version: 'USD-DEMO-v1',
  status: 'Provisional — employer approval pending',
  currency: 'USD for new test entries; existing currencies remain unchanged',
  period: 'All recorded history; event timestamps stored in UTC; no monthly or tax reporting',
  definitions: Object.freeze([
    {
      name: 'Gross collections',
      description:
        'Successful full-invoice amounts, counted once per invoice. The revenue card represents collections before fees, refunds, and taxes; it is not net income or accounting revenue.',
    },
    {
      name: 'Failed attempts',
      description:
        'Unique recorded failed-payment event IDs. Several failures for one invoice count as several attempts but only one case.',
    },
    {
      name: 'Undisputed outstanding',
      description:
        'The full balance of unpaid invoices with a failed attempt and no recorded dispute. Disputed balances are reported separately; this is not a complete accounts-receivable ledger.',
    },
    {
      name: 'Recovered collections',
      description:
        'Successful full-invoice payments after a recorded failure for the same invoice. Included in gross collections, never added to it again. A failure after payment does not create a recovery.',
    },
    {
      name: 'Disputed amount',
      description:
        'The full amount of each invoice with a recorded dispute, counted once per invoice. A dispute does not prove a refund or cash reversal, so it does not reduce gross collections automatically.',
    },
    {
      name: 'Missing currency',
      description:
        'Legacy records without a currency stay unspecified. No currency conversion or cross-currency total is performed.',
    },
    {
      name: 'Refunds, fees and net revenue',
      description:
        'Unavailable until the source records and treatment rules are supplied. Missing amounts are not assumed to be zero.',
    },
    {
      name: 'Partial payments and installments',
      description:
        'Not supported by the full-invoice model. Do not submit partial amounts against the same invoice or label them as full-payment events.',
    },
    {
      name: 'Cancellations and churn',
      description:
        'Unavailable until approved subscription history, eligibility rules, and a reporting period are supplied. A failed payment alone does not mean cancellation.',
    },
  ]),
});
