/**
 * QuantCalibrate (BrierLab) — Core Statistical Engine
 * Implements Glenn W. Brier (1950) & Allan H. Murphy (1973) 3-component decomposition
 * with Stephenson et al. (2008) continuous binning extension:
 *   BS = REL - RES + UNC + VAR_W - 2 * COV_W
 *
 * Exact algebraic identities:
 *   - Base rate (climatology): o_bar = (1/N) * sum(o_i)
 *   - Uncertainty: UNC = o_bar * (1 - o_bar)
 *   - Reliability: REL = (1/N) * sum_k n_k * (f_k - o_bar_k)^2
 *   - Resolution: RES = (1/N) * sum_k n_k * (o_bar_k - o_bar)^2
 *   - Within-bin forecast variance: VAR_W = (1/N) * sum_k sum_{i in k} (f_i - f_k)^2
 *   - Within-bin forecast-outcome covariance: COV_W = (1/N) * sum_k sum_{i in k} (f_i - f_k) * (o_i - o_bar_k)
 *   - Brier Score: BS = REL - RES + UNC + VAR_W - 2 * COV_W (exact to machine precision)
 *   - Brier Skill Score: BSS = 1 - (BS / UNC)
 *   - Expected Calibration Error (ECE): sum_k (n_k / N) * |f_k - o_bar_k|
 *   - Log Loss: -(1/N) * sum [ o_i * ln(f_i) + (1 - o_i) * ln(1 - f_i) ]
 */

export function calculateCalibration(forecasts, outcomes, numBins = 10) {
  if (!Array.isArray(forecasts) || !Array.isArray(outcomes)) {
    throw new Error('forecasts and outcomes must be arrays');
  }
  const N = forecasts.length;
  if (N === 0 || N !== outcomes.length) {
    throw new Error('forecasts and outcomes must be non-empty and of identical length');
  }
  if (!Number.isInteger(numBins) || numBins < 1 || numBins > 50) {
    throw new Error('numBins must be an integer between 1 and 50');
  }

  for (let i = 0; i < N; i++) {
    const f = forecasts[i];
    const o = outcomes[i];
    if (typeof f !== 'number' || isNaN(f) || f < 0.0 || f > 1.0) {
      throw new Error(`Invalid forecast value at index ${i}: ${f}. Must be in [0.0, 1.0]`);
    }
    if (o !== 0 && o !== 1) {
      throw new Error(`Invalid outcome value at index ${i}: ${o}. Must be 0 or 1`);
    }
  }

  // Base rate (climatology)
  let sumOutcomes = 0;
  let sumSqErr = 0;
  for (let i = 0; i < N; i++) {
    sumOutcomes += outcomes[i];
    sumSqErr += (forecasts[i] - outcomes[i]) ** 2;
  }
  const o_bar = sumOutcomes / N;
  const bs = sumSqErr / N;
  const unc = o_bar * (1.0 - o_bar);

  // Group into bins
  const bins = Array.from({ length: numBins }, () => []);
  for (let i = 0; i < N; i++) {
    const f = forecasts[i];
    const o = outcomes[i];
    let binIdx = Math.min(Math.floor(f * numBins), numBins - 1);
    bins[binIdx].push({ f, o });
  }

  let rel = 0.0;
  let res = 0.0;
  let varWithin = 0.0;
  let covWithin = 0.0;
  let ece = 0.0;
  const binDetails = [];

  for (let k = 0; k < numBins; k++) {
    const b = bins[k];
    const nk = b.length;
    const binStart = k / numBins;
    const binEnd = (k + 1) / numBins;

    if (nk === 0) {
      binDetails.push({
        bin_index: k,
        range: [binStart, binEnd],
        count: 0,
        mean_forecast: null,
        observed_frequency: null,
        calibration_gap: null
      });
      continue;
    }

    let sumF = 0;
    let sumO = 0;
    for (let i = 0; i < nk; i++) {
      sumF += b[i].f;
      sumO += b[i].o;
    }
    const f_k = sumF / nk;
    const o_bar_k = sumO / nk;
    const gap = Math.abs(f_k - o_bar_k);

    rel += nk * ((f_k - o_bar_k) ** 2);
    res += nk * ((o_bar_k - o_bar) ** 2);
    ece += nk * gap;

    for (let i = 0; i < nk; i++) {
      varWithin += (b[i].f - f_k) ** 2;
      covWithin += (b[i].f - f_k) * (b[i].o - o_bar_k);
    }

    binDetails.push({
      bin_index: k,
      range: [binStart, binEnd],
      count: nk,
      mean_forecast: Math.round(f_k * 1e5) / 1e5,
      observed_frequency: Math.round(o_bar_k * 1e5) / 1e5,
      calibration_gap: Math.round(gap * 1e5) / 1e5
    });
  }

  rel /= N;
  res /= N;
  varWithin /= N;
  covWithin /= N;
  ece /= N;

  const reconstructedBs = rel - res + unc + varWithin - 2.0 * covWithin;
  const identityError = Math.abs(bs - reconstructedBs);
  const bss = unc > 1e-12 ? (1.0 - (bs / unc)) : 0.0;

  // Log loss with epsilon bound
  const eps = 1e-15;
  let sumLogLoss = 0.0;
  for (let i = 0; i < N; i++) {
    const f = forecasts[i];
    const o = outcomes[i];
    sumLogLoss += -(o * Math.log(Math.max(f, eps)) + (1.0 - o) * Math.log(Math.max(1.0 - f, eps)));
  }
  const logLoss = sumLogLoss / N;

  return {
    n_samples: N,
    base_rate: Math.round(o_bar * 1e6) / 1e6,
    brier_score: Math.round(bs * 1e6) / 1e6,
    uncertainty: Math.round(unc * 1e6) / 1e6,
    reliability: Math.round(rel * 1e6) / 1e6,
    resolution: Math.round(res * 1e6) / 1e6,
    within_bin_variance: Math.round(varWithin * 1e6) / 1e6,
    within_bin_covariance: Math.round(covWithin * 1e6) / 1e6,
    reconstructed_brier: Math.round(reconstructedBs * 1e6) / 1e6,
    decomposition_identity_error: identityError,
    brier_skill_score: Math.round(bss * 1e6) / 1e6,
    expected_calibration_error: Math.round(ece * 1e6) / 1e6,
    log_loss: Math.round(logLoss * 1e6) / 1e6,
    bins: binDetails
  };
}
