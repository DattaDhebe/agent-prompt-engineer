const usageError = 'Use --uses with a positive whole number of up to 12 digits.';

export function parseUses(value) {
  if (typeof value !== 'string' || !/^\d{1,12}$/.test(value) || Number(value) === 0) {
    throw new Error(usageError);
  }
  return Number(value);
}

// Express both decimal prices in the same integer units before subtracting costs.
// This also covers numbers that JavaScript renders in scientific notation.
function priceParts(value) {
  const [mantissa, exponent = '0'] = String(value).split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  return { units: BigInt(whole + fraction), power: Number(exponent) - fraction.length };
}

function priceSavings(rates, input, output, count) {
  if (![rates.input, rates.output].every(n => Number.isFinite(n) && n >= 0) ||
      (!rates.input && !rates.output)) throw new Error('Expected two nonnegative prices, at least one positive.');
  const a = priceParts(rates.input);
  const b = priceParts(rates.output);
  const power = Math.min(a.power, b.power);
  const scaled = rate => rate.units * 10n ** BigInt(rate.power - power);
  const units = input * scaled(a) + output * scaled(b);
  // Keep at least 18 significant digits even for a 16-digit batch size.
  // Convert once, after dividing the batch cost and applying per-million prices.
  const scaledCost = units * 10n ** 34n / BigInt(count);
  const cost = Number(`${scaledCost}e${power - 34 - 6}`);
  if (!Number.isFinite(cost) || (cost === 0 && units !== 0n)) {
    throw new Error('Projected cost is outside the supported numeric range.');
  }
  return cost;
}

export function projectUsage({ totals: { baseline, guided }, setup, rates }, count, uses) {
  if (!Number.isSafeInteger(uses) || uses < 1 || uses >= 1e12) throw new Error(usageError);
  if (!Number.isSafeInteger(count) || count < 1) throw new Error('Expected a positive sample count.');
  for (const row of [baseline, guided, setup]) {
    if (![row.input, row.output, row.total].every(n => Number.isSafeInteger(n) && n >= 0) ||
        row.input + row.output !== row.total) throw new Error('Invalid token counts.');
  }

  // Subtract setup once. Divide by the batch size only after taking the difference.
  const net = key => BigInt(baseline[key] - guided[key]) * BigInt(uses) - BigInt(setup[key]) * BigInt(count);
  const input = net('input');
  const output = net('output');
  const netTokens = Number(input + output) / count;
  const netCost = rates == null ? null : priceSavings(rates, input, output, count);
  const reasons = [];
  const volume = uses === 1 ? '1 future request' : uses + ' future requests';
  if (netTokens <= 0) reasons.push('No net token savings after setup for ' + volume);
  if (netCost !== null && netCost <= 0) reasons.push('No net cost savings after setup for ' + volume);
  return { uses, netTokens, netCost, reasons };
}
