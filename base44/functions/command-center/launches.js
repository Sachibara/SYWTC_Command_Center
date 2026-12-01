export const launchFields = [
  'name',
  'owner',
  'start',
  'end',
  'phase',
  'leads',
  'registrations',
  'attendees',
  'buyers',
  'units',
  'price',
  'refunds',
  'cost',
  'goal',
];
export function validateLaunch(input) {
  const row = {};
  for (const k of launchFields.slice(0, 5)) {
    if (typeof input[k] !== 'string' || !input[k].trim() || input[k].length > 120)
      throw Error('Invalid ' + k);
    row[k] = input[k].trim();
  }
  if (!['Planning', 'Promotion', 'Open', 'Closed'].includes(row.phase))
    throw Error('Invalid phase');
  if (
    ![row.start, row.end].every(
      (d) =>
        /^\d{4}-\d{2}-\d{2}$/.test(d) &&
        Number.isFinite(Date.parse(d)) &&
        new Date(d).toISOString().startsWith(d),
    ) ||
    row.end < row.start
  )
    throw Error('Invalid launch dates');
  for (const k of launchFields.slice(5)) {
    const n = input[k];
    if (!Number.isSafeInteger(n) || n < 0 || n > 100000000) throw Error('Invalid ' + k);
    row[k] = n;
  }
  if (!Number.isSafeInteger(row.units * row.price)) throw Error('Invalid gross sales amount');
  return row;
}
export function launchMetrics(row) {
  const gross = row.units * row.price,
    net = gross - row.refunds,
    profit = net - row.cost;
  const rate = (a, b) => (b ? a / b : null);
  return {
    gross,
    net,
    profit,
    registrationRate: rate(row.registrations, row.leads),
    attendanceRate: rate(row.attendees, row.registrations),
    conversion: rate(row.buyers, row.attendees),
    roi: rate(profit, row.cost),
    goalProgress: rate(net, row.goal),
  };
}
