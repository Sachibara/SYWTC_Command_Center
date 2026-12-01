const currencies = new Set(['USD', 'PHP', 'GBP', 'EUR', 'SAR', 'AED']);

export function displayMetric(key, value) {
  const match = /^(USD|PHP|GBP|EUR|SAR|AED|UNSPECIFIED)_(.+)_cents$/.exec(key);
  if (match && Number.isSafeInteger(value)) {
    const [, currency, metric] = match;
    return {
      label: currency + ' ' + ({ revenue: 'gross collections', outstanding: 'undisputed outstanding', recovered: 'recovered collections', disputed: 'disputed amount' }[metric] || metric.replaceAll('_', ' ')),
      value: currencies.has(currency)
        ? new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency,
            currencyDisplay: 'code',
          }).format(value / 100)
        : String(value) + ' minor units (currency unspecified)',
    };
  }
  return { label: key.replaceAll('_', ' '), value: String(value ?? '') };
}
