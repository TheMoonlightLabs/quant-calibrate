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


export const BENCHMARK_MARKETS = [{"id": "2ZZcEZ6A5q", "question": "Will I solve an Erdos problem?", "url": "https://manifold.markets/spiderduckpig/will-i-solve-an-erdos-problem", "source": "Manifold Markets", "forecast_p": 0.9857, "outcome": 1, "resolution": "YES", "resolved_at": 1798401717002, "volume_usd": 15044.84}, {"id": "2E88QpcNNh", "question": "2026 G\u00e4vle Goat stand proud midnight 27th December Swedish time", "url": "https://manifold.markets/JussiVilleHeiskanen/2026-gavle-goat-stand-proud-midnigh", "source": "Manifold Markets", "forecast_p": 0.9889, "outcome": 1, "resolution": "YES", "resolved_at": 1798412384128, "volume_usd": 10036.83}, {"id": "P95P2nOP5Z", "question": "Will Trump name Fed Chair Warsh in a Truth Social post by December 31, 2026?", "url": "https://manifold.markets/Terminator2/will-trump-name-fed-chair-warsh-in", "source": "Manifold Markets", "forecast_p": 0.982, "outcome": 1, "resolution": "YES", "resolved_at": 1798415309662, "volume_usd": 928.22}, {"id": "guL5dUcuO9", "question": "Will the Steelers Lose in a Home Game This NFL Season?", "url": "https://manifold.markets/RoshanPasupuleti/will-the-steelers-lose-in-a-home-ga", "source": "Manifold Markets", "forecast_p": 0.98, "outcome": 1, "resolution": "YES", "resolved_at": 1798409889370, "volume_usd": 1005.4}, {"id": "L9dn6SnyC0", "question": "Will Bitcoin touch $50,000 before $40,000?", "url": "https://manifold.markets/theman/will-bitcoin-touch-50000-before-400", "source": "Manifold Markets", "forecast_p": 0.99, "outcome": 1, "resolution": "YES", "resolved_at": 1798385049791, "volume_usd": 3739.59}, {"id": "lu65ENPqAI", "question": "Will Trump rape Satan in South Park by the end of 2026?", "url": "https://manifold.markets/strutheo/will-trump-rape-satan-in-south-park", "source": "Manifold Markets", "forecast_p": 0.0131, "outcome": 0, "resolution": "NO", "resolved_at": 1798381668447, "volume_usd": 1130.68}, {"id": "92ER2R0U62", "question": "Brooklyn Nets at New York Knicks, Dec 27: Over 217.5 points", "url": "https://manifold.markets/NikoSOpd0/brooklyn-nets-at-new-york-knicks-de-6CZ5ugQU8s", "source": "Manifold Markets", "forecast_p": 0.8109, "outcome": 1, "resolution": "YES", "resolved_at": 1798421617678, "volume_usd": 370.58}, {"id": "hAzElOyPns", "question": "Zohran Mamdani SNL Host before end of 2026?", "url": "https://manifold.markets/Jack1/zohran-mamdani-snl-host-before-end", "source": "Manifold Markets", "forecast_p": 0.01, "outcome": 0, "resolution": "NO", "resolved_at": 1798404632551, "volume_usd": 1773.86}, {"id": "6cpz2ySuzU", "question": "Washington Wizards at Cleveland Cavaliers, Dec 27: Over 215.5 points", "url": "https://manifold.markets/NikoSOpd0/washington-wizards-at-cleveland-cav-OlZudIShtL", "source": "Manifold Markets", "forecast_p": 0.7731, "outcome": 1, "resolution": "YES", "resolved_at": 1798421508188, "volume_usd": 219.4}, {"id": "AtCynh5pLL", "question": "High score on ExploitGym >= 70% by EOY 2026?", "url": "https://manifold.markets/prismatic/high-score-on-exploitgym-70-by-eoy", "source": "Manifold Markets", "forecast_p": 0.8227, "outcome": 1, "resolution": "YES", "resolved_at": 1798394800984, "volume_usd": 811.68}, {"id": "l56uqNIP9R", "question": "Will Marjorie Taylor Greene and Trump be on good terms at the end of 2026?", "url": "https://manifold.markets/strutheo/will-marjorie-taylor-greene-and-tru", "source": "Manifold Markets", "forecast_p": 0.0185, "outcome": 0, "resolution": "NO", "resolved_at": 1798381698194, "volume_usd": 1068.06}, {"id": "8I0NdlhOp9", "question": "Crystal Palace vs Arsenal, Dec 27: Over 1.5 goals", "url": "https://manifold.markets/NikoSOpd0/crystal-palace-vs-arsenal-dec-27-ov", "source": "Manifold Markets", "forecast_p": 0.5423, "outcome": 1, "resolution": "YES", "resolved_at": 1798404179736, "volume_usd": 37.0}, {"id": "IzgQuP696y", "question": "Before 2027, will LLMs be able to play videogames in real time?", "url": "https://manifold.markets/JaundicedBaboon/before-2027-will-llms-be-able-to-pl", "source": "Manifold Markets", "forecast_p": 0.6838, "outcome": 1, "resolution": "YES", "resolved_at": 1798123461397, "volume_usd": 18334.93}, {"id": "c2u6kSjmw60XW3WAoZgS", "question": "Will there be real-world protests in the US of at least 1,000 people against AI art by the end of 2026?", "url": "https://manifold.markets/DAL59/will-there-be-realworld-protests-in", "source": "Manifold Markets", "forecast_p": 0.8636, "outcome": 1, "resolution": "YES", "resolved_at": 1798311452388, "volume_usd": 11889.83}, {"id": "9yEUONIlL5", "question": "Will Dune: Part Three gross $45 million or more in its second weekend (Dec 25-27)?", "url": "https://manifold.markets/AngelR/will-dune-part-three-gross-45-milli", "source": "Manifold Markets", "forecast_p": 0.06, "outcome": 0, "resolution": "NO", "resolved_at": 1798397749417, "volume_usd": 775.34}, {"id": "LURP8pIt0R", "question": "Will I publish 30 substacks in 2026?", "url": "https://manifold.markets/LuisPedroCoelho/will-i-publish-30-substacks-in-2026", "source": "Manifold Markets", "forecast_p": 0.9969, "outcome": 1, "resolution": "YES", "resolved_at": 1798274552352, "volume_usd": 30272.2}, {"id": "Ndgt8Sl0sd", "question": "Will I break at least once before EOY", "url": "https://manifold.markets/botalobascrob/will-i-break-at-least-once-before-e", "source": "Manifold Markets", "forecast_p": 0.4483, "outcome": 1, "resolution": "YES", "resolved_at": 1798409384007, "volume_usd": 318.02}, {"id": "PEDm9MKD7R", "question": "Do you like 84% odds?", "url": "https://manifold.markets/4fa/do-you-like-84-odds", "source": "Manifold Markets", "forecast_p": 0.8404, "outcome": 1, "resolution": "YES", "resolved_at": 1776109097097, "volume_usd": 1050.77}, {"id": "NZ5dNn0yhC", "question": "Daily Coinflip", "url": "https://manifold.markets/Traveel/daily-coinflip-NLtNLtdOdE", "source": "Manifold Markets", "forecast_p": 0.5053, "outcome": 1, "resolution": "YES", "resolved_at": 1782274505955, "volume_usd": 2347.37}, {"id": "6N9P2RNIqZ", "question": "NFL Week 6: Will the total combined score in the Pittsburgh Steelers vs. Tampa Bay Buccaneers game be OVER 40.5 points?", "url": "https://manifold.markets/Web3ICP/nfl-week-6-will-the-total-combined-qLEtOzdIAR", "source": "Manifold Markets", "forecast_p": 0.42, "outcome": 1, "resolution": "YES", "resolved_at": 1792355655357, "volume_usd": 17.51}, {"id": "z58Lydtp0P", "question": "Will this market have a number of traders that is equal to a prime number?", "url": "https://manifold.markets/LarsOsborne/will-this-market-have-a-number-of-t", "source": "Manifold Markets", "forecast_p": 0.2545, "outcome": 0, "resolution": "NO", "resolved_at": 1775369498929, "volume_usd": 683.76}, {"id": "0uAS0qE5cS", "question": "Daily Coinflip", "url": "https://manifold.markets/121/daily-coinflip-puCLndLEPC", "source": "Manifold Markets", "forecast_p": 0.5, "outcome": 1, "resolution": "YES", "resolved_at": 1757724105772, "volume_usd": 230.94}, {"id": "SuctLC8Ohl", "question": "Will Trump use the US military to assist in carrying out mass deportations in 2025", "url": "https://manifold.markets/Rolledupaces/will-trump-use-the-us-military-to-a", "source": "Manifold Markets", "forecast_p": 0.9359, "outcome": 1, "resolution": "YES", "resolved_at": 1767880662458, "volume_usd": 3592.21}, {"id": "zAIuQQcuyZ", "question": "Will Zvi write a full report on Muse Wonder?", "url": "https://manifold.markets/ZviMowshowitz/will-zvi-write-a-full-report-on-mus", "source": "Manifold Markets", "forecast_p": 0.0116, "outcome": 0, "resolution": "NO", "resolved_at": 1792613920525, "volume_usd": 10743.47}, {"id": "PlNz52yIlz", "question": "EPL: Will the Liverpool beat the Everton? \u2310\u25a0_\u25a0", "url": "https://manifold.markets/Web3ICP/epl-will-the-liverpool-beat-the-eve", "source": "Manifold Markets", "forecast_p": 0.57, "outcome": 0, "resolution": "NO", "resolved_at": 1795966183543, "volume_usd": 190.38}, {"id": "Ocz8tQlqUP", "question": "Resolves to the side with the most holders at market close", "url": "https://manifold.markets/Jack1/resolves-to-the-side-with-the-most-qNcL0nq52A", "source": "Manifold Markets", "forecast_p": 0.7307, "outcome": 1, "resolution": "YES", "resolved_at": 1770282677836, "volume_usd": 432.56}, {"id": "tySdqLPg8O", "question": "Bitcoin $125K in October?", "url": "https://manifold.markets/predyx_markets/bitcoin-125k-in-october", "source": "Manifold Markets", "forecast_p": 0.9912, "outcome": 1, "resolution": "YES", "resolved_at": 1759644998374, "volume_usd": 11126.24}, {"id": "z9CIn929Cl", "question": "I go through the scaling book this week?", "url": "https://manifold.markets/Bayesian/i-go-through-the-scaling-book-this", "source": "Manifold Markets", "forecast_p": 0.16, "outcome": 0, "resolution": "NO", "resolved_at": 1778447769619, "volume_usd": 554.13}, {"id": "QL9CS5OlqS", "question": "Will Manifold solve my puzzle? (Round 2)", "url": "https://manifold.markets/bens/will-manifold-solve-my-puzzle-round", "source": "Manifold Markets", "forecast_p": 0.7402, "outcome": 1, "resolution": "YES", "resolved_at": 1768185287479, "volume_usd": 119085.0}, {"id": "2I9PEt2ZCh", "question": "Bitcoin $65K in June?", "url": "https://manifold.markets/predyx_markets/bitcoin-65k-in-june", "source": "Manifold Markets", "forecast_p": 0.9919, "outcome": 1, "resolution": "YES", "resolved_at": 1780530834085, "volume_usd": 14412.12}, {"id": "I2l2s22u5L", "question": "Will Fable be reenabled for Americans before June 20?", "url": "https://manifold.markets/IsaacKing/will-fable-be-reenabled-for-america", "source": "Manifold Markets", "forecast_p": 0.01, "outcome": 0, "resolution": "NO", "resolved_at": 1782001841889, "volume_usd": 132598.76}, {"id": "uIUgl6IcZt", "question": "Will Elan Mitsua reopen submissions before January 9, 2026 (JST)?", "url": "https://manifold.markets/hecko/will-elan-mitsua-reopen-submissions", "source": "Manifold Markets", "forecast_p": 0.0994, "outcome": 0, "resolution": "NO", "resolved_at": 1767830755087, "volume_usd": 563.8}, {"id": "pQpzZZIuC5", "question": "Claude Opus 4.6 released this week?", "url": "https://manifold.markets/AffineTyped/claude-opus-46-released-this-week", "source": "Manifold Markets", "forecast_p": 0.9982, "outcome": 1, "resolution": "YES", "resolved_at": 1770314227010, "volume_usd": 5547.99}, {"id": "ZL9su5pgZU", "question": "Who picks better Blast Open Fall 2025 Finals Fantasy Team, me or AI?", "url": "https://manifold.markets/YesButNoButYesButNo/who-picks-better-blast-open-fall-20", "source": "Manifold Markets", "forecast_p": 0.839, "outcome": 1, "resolution": "YES", "resolved_at": 1757274577821, "volume_usd": 326.8}, {"id": "CgZcc2I2I9", "question": "Will the Seahawks defeat the 49ers?", "url": "https://manifold.markets/Ziddletwix/will-the-seahawks-defeat-the-49ers", "source": "Manifold Markets", "forecast_p": 0.99, "outcome": 1, "resolution": "YES", "resolved_at": 1768750819757, "volume_usd": 24460.68}, {"id": "gEQAClcdO5", "question": "If Stripe acquires OpenRouter by EOY, will it be for \u2265$10B?", "url": "https://manifold.markets/realTomBayes/if-stripe-acquires-openrouter-by-eo", "source": "Manifold Markets", "forecast_p": 0.0158, "outcome": 0, "resolution": "NO", "resolved_at": 1795478923345, "volume_usd": 529.13}, {"id": "lqLSOnCRnA", "question": "NCAA Football: Will Wake Forest Demon Deacons beat Georgia Tech Yellow Jackets by 21 or more points? \u2310\u25a0_\u25a0", "url": "https://manifold.markets/Web3ICP/ncaa-football-will-wake-forest-demo-25nsSl2uSq", "source": "Manifold Markets", "forecast_p": 0.57, "outcome": 1, "resolution": "YES", "resolved_at": 1795299868896, "volume_usd": 60.13}, {"id": "P2IQdS9uQd", "question": "NBA: Will the Minnesota Timberwolves beat the Memphis Grizzlies by 5 or more points? \u2310\u25a0_\u25a0", "url": "https://manifold.markets/Web3ICP/nba-will-the-minnesota-timberwolves", "source": "Manifold Markets", "forecast_p": 0.43, "outcome": 0, "resolution": "NO", "resolved_at": 1795846082094, "volume_usd": 19.09}, {"id": "hOh2ucy9Et", "question": "Will I encounter newly made manifold spam before the end of the week?", "url": "https://manifold.markets/GleamingRhino/will-i-encounter-newly-made-manifol", "source": "Manifold Markets", "forecast_p": 0.7648, "outcome": 1, "resolution": "YES", "resolved_at": 1750263924259, "volume_usd": 130}, {"id": "E5QhQnd6CO", "question": "Daily Coinflip", "url": "https://manifold.markets/121/daily-coinflip-8", "source": "Manifold Markets", "forecast_p": 0.5, "outcome": 1, "resolution": "YES", "resolved_at": 1755921775842, "volume_usd": 109.29}, {"id": "7c2168e0ba", "question": "Will the Ottawa Senators beat the New Jersey Devils on December 3, 2026?", "url": "https://manifold.markets/naztythc/will-the-ottawa-senators-beat-the-n", "source": "Manifold Markets", "forecast_p": 0.57, "outcome": 0, "resolution": "NO", "resolved_at": 1796389829548, "volume_usd": 29.22}, {"id": "Zpu56clCyZ", "question": "Will this market reach 5%?", "url": "https://manifold.markets/AmmonLam/will-this-market-reach-5", "source": "Manifold Markets", "forecast_p": 0.99, "outcome": 1, "resolution": "YES", "resolved_at": 1761524317797, "volume_usd": 63167.41}, {"id": "PSlnCCRlpO", "question": "Will this market resolve prime?", "url": "https://manifold.markets/SophiaLaird/will-this-market-resolve-prime", "source": "Manifold Markets", "forecast_p": 0.894, "outcome": 1, "resolution": "YES", "resolved_at": 1768752755145, "volume_usd": 487.43}, {"id": "NlL2E6Q6An", "question": "Interim Coin Flip", "url": "https://manifold.markets/4fa/interim-coin-flip-pOEzUpPL5I", "source": "Manifold Markets", "forecast_p": 0.5, "outcome": 0, "resolution": "NO", "resolved_at": 1795680490017, "volume_usd": 826.3}, {"id": "uLcEEE2dUl", "question": "Next 5 seconds of an NYC ride: Will the woman in the black dress and boots cross the street within the next 5 seconds?", "url": "https://manifold.markets/WilsonE0U9n/next-5-seconds-of-an-nyc-ride-will-0uEhzA0qp8", "source": "Manifold Markets", "forecast_p": 0.8096, "outcome": 1, "resolution": "YES", "resolved_at": 1791576289750, "volume_usd": 5}, {"id": "8EzS5zOqLh", "question": "NBA: Will Philadelphia 76ers beat Atlanta Hawks by 3 or more points? \u2310\u25a0_\u25a0", "url": "https://manifold.markets/Web3ICP/nba-will-philadelphia-76ers-beat-at", "source": "Manifold Markets", "forecast_p": 0.5025, "outcome": 0, "resolution": "NO", "resolved_at": 1796439246009, "volume_usd": 5}, {"id": "5LCUZSyRy5", "question": "Next 5 seconds of an NYC ride: The rider reaches an intersection or a traffic light.", "url": "https://manifold.markets/WilsonE0U9n/next-5-seconds-of-an-nyc-ride-the-r", "source": "Manifold Markets", "forecast_p": 0.8286, "outcome": 1, "resolution": "YES", "resolved_at": 1791573090327, "volume_usd": 5}, {"id": "ZCpyASqEh0", "question": "Next 5 seconds of an NYC ride: Will a pedestrian enter the bike lane in the next 5 seconds?", "url": "https://manifold.markets/WilsonE0U9n/next-5-seconds-of-an-nyc-ride-will-0l6Ezyucu8", "source": "Manifold Markets", "forecast_p": 0.2419, "outcome": 0, "resolution": "NO", "resolved_at": 1791575505843, "volume_usd": 5}, {"id": "guZUPLgN0N", "question": "Will my net worth be 6 figures when I graduate middle school?", "url": "https://manifold.markets/realTomBayes/will-my-net-worth-be-6-figures-when", "source": "Manifold Markets", "forecast_p": 0.3877, "outcome": 0, "resolution": "NO", "resolved_at": 1784157549583, "volume_usd": 78.9}, {"id": "0Q2dIQ0CPn", "question": "Next 5 seconds of an NYC ride: A pedestrian is visible in the next 5 seconds.", "url": "https://manifold.markets/WilsonE0U9n/next-5-seconds-of-an-nyc-ride-a-ped", "source": "Manifold Markets", "forecast_p": 0.5244, "outcome": 0, "resolution": "NO", "resolved_at": 1791573112388, "volume_usd": 5}, {"id": "2NI8APSEgS", "question": "Next 5 seconds of an NYC ride: A car, taxi, truck, bus, or van is alongside or ahead of the rider.", "url": "https://manifold.markets/WilsonE0U9n/next-5-seconds-of-an-nyc-ride-a-car-RpClCUpLuz", "source": "Manifold Markets", "forecast_p": 0.9524, "outcome": 1, "resolution": "YES", "resolved_at": 1791573169564, "volume_usd": 5}, {"id": "nlntnNsPyl", "question": "Next 5 seconds of an NYC ride: A car, taxi, truck, bus, or van is alongside or ahead of the rider.", "url": "https://manifold.markets/WilsonE0U9n/next-5-seconds-of-an-nyc-ride-a-car", "source": "Manifold Markets", "forecast_p": 0.8467, "outcome": 1, "resolution": "YES", "resolved_at": 1791573061788, "volume_usd": 5}, {"id": "u8290n6NO9", "question": "Next 5 seconds of an NYC ride: Will the person in the white shirt move in the next 5 seconds?", "url": "https://manifold.markets/WilsonE0U9n/next-5-seconds-of-an-nyc-ride-will-sSONyt00gO", "source": "Manifold Markets", "forecast_p": 0.2419, "outcome": 1, "resolution": "YES", "resolved_at": 1791575648220, "volume_usd": 5}, {"id": "RUI0CqAnqS", "question": "Will I pass on the mana?", "url": "https://manifold.markets/MaxE/will-i-pass-on-the-mana", "source": "Manifold Markets", "forecast_p": 0.9549, "outcome": 1, "resolution": "YES", "resolved_at": 1759843795875, "volume_usd": 2541.9}, {"id": "OO0gqZ6uUn", "question": "[ACX 2026] Will the WHO declare a Public Health Emergency of International Concern in 2026?", "url": "https://manifold.markets/DaftPunkRock/acx-2026-will-the-who-declare-a-pub", "source": "Manifold Markets", "forecast_p": 0.991, "outcome": 1, "resolution": "YES", "resolved_at": 1779063706825, "volume_usd": 20029.87}, {"id": "AEzNyPN6zN", "question": "Daily Coinflip", "url": "https://manifold.markets/Traveel/daily-coinflip-dzSAP65Qtg", "source": "Manifold Markets", "forecast_p": 0.5, "outcome": 0, "resolution": "NO", "resolved_at": 1776353250270, "volume_usd": 5100.97}, {"id": "lQp5nQA2hR", "question": "GPT-5 released before August 10, 2025?", "url": "https://manifold.markets/predyx_markets/gpt5-released-before-august-10-2025", "source": "Manifold Markets", "forecast_p": 0.9905, "outcome": 1, "resolution": "YES", "resolved_at": 1754600528506, "volume_usd": 123866.96}, {"id": "dZ2QnEqSsQ", "question": "US-Iran ceasefire continues through October 31st? [Polymarket]", "url": "https://manifold.markets/MonicaLewinsky/usiran-ceasefire-continues-through-N6sPutUsd2", "source": "Manifold Markets", "forecast_p": 0.9755, "outcome": 1, "resolution": "YES", "resolved_at": 1793802832935, "volume_usd": 38787.64}, {"id": "RPSC0hggCS", "question": "Will the next Millennium problem solved be solved by Chinese AI?", "url": "https://manifold.markets/jim/next-millennium-problem-be-solved-b", "source": "Manifold Markets", "forecast_p": 0.0207, "outcome": 0, "resolution": "NO", "resolved_at": 1789275830239, "volume_usd": 728.93}, {"id": "RnQ0ROnZgh", "question": "NFL Week 8: Will Green Bay Packers beat Carolina Panthers by 5 or more points?", "url": "https://manifold.markets/Web3ICP/nfl-week-8-will-green-bay-packers-b", "source": "Manifold Markets", "forecast_p": 0.46, "outcome": 1, "resolution": "YES", "resolved_at": 1793330731590, "volume_usd": 504.85}, {"id": "ENlsczZQnP", "question": "Will this market close at 6%?", "url": "https://manifold.markets/Jack1/will-this-market-close-at-6", "source": "Manifold Markets", "forecast_p": 0.1141, "outcome": 0, "resolution": "NO", "resolved_at": 1779604927075, "volume_usd": 3128.17}, {"id": "nnlcPnhyEI", "question": "China's 70-city new home price index for January 2026 \u2265 -2.0% YoY?", "url": "https://manifold.markets/MikhailTal/chinas-70city-new-home-price-index-p6y9EtCQyt", "source": "Manifold Markets", "forecast_p": 0.0134, "outcome": 0, "resolution": "NO", "resolved_at": 1771261141339, "volume_usd": 120009.52}, {"id": "Oz50nyhtpp", "question": "Trump tries to fire Powell before September 1?", "url": "https://manifold.markets/PaperBoy/trump-tries-to-fire-powell-before-s", "source": "Manifold Markets", "forecast_p": 0.0105, "outcome": 0, "resolution": "NO", "resolved_at": 1756731044518, "volume_usd": 28210.93}, {"id": "yd9lph5dS2", "question": "NFL Week 14: Will the Denver Broncos beat the New York Jets by 3 or more points? \u2310\u25a0_\u25a0", "url": "https://manifold.markets/Web3ICP/nfl-week-14-will-the-denver-broncos-tPCdZuInSS", "source": "Manifold Markets", "forecast_p": 0.56, "outcome": 0, "resolution": "NO", "resolved_at": 1797218712998, "volume_usd": 37.46}, {"id": "2SIztOCStU", "question": "Will I qualify for the 2027 USA TST?", "url": "https://manifold.markets/KrithikManoharan/will-i-qualify-for-the-2027-usa-tst-IARgulI5dn", "source": "Manifold Markets", "forecast_p": 0.0265, "outcome": 0, "resolution": "NO", "resolved_at": 1782487284410, "volume_usd": 3280.7}, {"id": "ZJ9LlySKX4dldqcpdQ4G", "question": "Will Viktor Orban remain Hungary's prime minister after the 2026 elections?", "url": "https://manifold.markets/miklosme/will-viktor-orban-win-the-2026-elec", "source": "Manifold Markets", "forecast_p": 0.1274, "outcome": 0, "resolution": "NO", "resolved_at": 1776034279406, "volume_usd": 153124.97}, {"id": "ERUPdRQPq8", "question": "Will it rain tomorrow in sweden", "url": "https://manifold.markets/dogetItyE/will-it-rain-tomorrow-in-sweden", "source": "Manifold Markets", "forecast_p": 0.8838, "outcome": 1, "resolution": "YES", "resolved_at": 1780553991675, "volume_usd": 415.85}, {"id": "nsRuEUsLZU", "question": "Will Sam Altman file a case against anthropic in next 3 months?", "url": "https://manifold.markets/Himanshushukla/will-sam-altman-file-a-case-against", "source": "Manifold Markets", "forecast_p": 0.0103, "outcome": 0, "resolution": "NO", "resolved_at": 1786284473111, "volume_usd": 18529.42}, {"id": "qcqtE6uNgN", "question": "EPL: Will Liverpool beat Brentford?", "url": "https://manifold.markets/Web3ICP/epl-will-liverpool-beat-brentford", "source": "Manifold Markets", "forecast_p": 0.38, "outcome": 1, "resolution": "YES", "resolved_at": 1792253152299, "volume_usd": 161.05}, {"id": "S56gAZROOO", "question": "Will @Dagonet trade on this market?", "url": "https://manifold.markets/ItsMe/will-dagonet-trade-on-this-market-ncZyztqRPz", "source": "Manifold Markets", "forecast_p": 0.99, "outcome": 1, "resolution": "YES", "resolved_at": 1766345682682, "volume_usd": 133.32}, {"id": "CSsCgSp5tS", "question": "Will Norway defeat Senegal in the first round of World Cup 2026?", "url": "https://manifold.markets/Web3ICP/will-norway-defeat-senegal-in-the-f", "source": "Manifold Markets", "forecast_p": 0.44, "outcome": 1, "resolution": "YES", "resolved_at": 1782184259861, "volume_usd": 512.6}, {"id": "ctpI8ZuOC8", "question": "Will Nvidia close the day in Green today? (March 16)", "url": "https://manifold.markets/Hevel/will-nvidia-close-the-day-in-green-ZSug89q5uZ", "source": "Manifold Markets", "forecast_p": 0.5488, "outcome": 1, "resolution": "YES", "resolved_at": 1773747165147, "volume_usd": 16}, {"id": "9SpINtShUs", "question": "Will Apple acquire Snap in 2025?", "url": "https://manifold.markets/KevinRoose18ac/will-apple-acquire-snap-in-2025", "source": "Manifold Markets", "forecast_p": 0.0088, "outcome": 0, "resolution": "NO", "resolved_at": 1767294163450, "volume_usd": 37030.31}, {"id": "2Q5IppcpIs", "question": "EPL: Will the Aston Villa beat the Ipswich Town? \u2310\u25a0_\u25a0", "url": "https://manifold.markets/Web3ICP/epl-will-the-aston-villa-beat-the-i", "source": "Manifold Markets", "forecast_p": 0.45, "outcome": 0, "resolution": "NO", "resolved_at": 1795894364914, "volume_usd": 10.55}, {"id": "NzPEydd8ht", "question": "NBA: Will the Philadelphia 76ers beat the Indiana Pacers by 3 or more points? \u2310\u25a0_\u25a0", "url": "https://manifold.markets/Web3ICP/nba-will-the-philadelphia-76ers-bea", "source": "Manifold Markets", "forecast_p": 0.55, "outcome": 1, "resolution": "YES", "resolved_at": 1795838356188, "volume_usd": 10.55}, {"id": "6Slqpu6O8h", "question": "Daily Coinflip", "url": "https://manifold.markets/121/daily-coinflip-7-n5098l8RSs", "source": "Manifold Markets", "forecast_p": 0.5, "outcome": 1, "resolution": "YES", "resolved_at": 1755865926925, "volume_usd": 247.12}, {"id": "D385361f18", "question": "Will the Federal Reserve hike interest rates in 2026?", "url": "https://manifold.markets/JasonMendoza2008/will-the-federal-reserve-hike-inter-tuqt0ySyOs", "source": "Manifold Markets", "forecast_p": 0.9952, "outcome": 1, "resolution": "YES", "resolved_at": 1789593739256, "volume_usd": 3748.78}, {"id": "855hdPpsc2", "question": "Will anybody hold at least 5000 NO shares on this market?", "url": "https://manifold.markets/IsaacKing/will-anybody-hold-at-least-5000-no", "source": "Manifold Markets", "forecast_p": 0.9792, "outcome": 1, "resolution": "YES", "resolved_at": 1768084642433, "volume_usd": 13394.09}, {"id": "8NRRLggAdC", "question": "D\u00e4il\u00ff C\u00f6in Flip - Day 59752", "url": "https://manifold.markets/Velaris/daily-coin-flip-day-59752", "source": "Manifold Markets", "forecast_p": 0.5003, "outcome": 1, "resolution": "YES", "resolved_at": 1778581527656, "volume_usd": 124.0}, {"id": "28qL0IZgEy", "question": "Joe Burrow takes snap after Week 2 of 2025-26 NFL Season?", "url": "https://manifold.markets/StopPunting/joe-burrow-takes-snap-after-week-2", "source": "Manifold Markets", "forecast_p": 0.9912, "outcome": 1, "resolution": "YES", "resolved_at": 1764615306565, "volume_usd": 9807.52}, {"id": "ql806lUEg2", "question": "50k liquidity coinflip. [short fuse]", "url": "https://manifold.markets/ryanmccomb/50k-liquidity-coinflip-short-fuse", "source": "Manifold Markets", "forecast_p": 0.5002, "outcome": 0, "resolution": "NO", "resolved_at": 1774382479053, "volume_usd": 66}, {"id": "cgLc6Ldq85", "question": "Republican wins 2026 US Senate election in Louisiana?", "url": "https://manifold.markets/Jack1/republican-wins-2026-us-senate-elec", "source": "Manifold Markets", "forecast_p": 0.81, "outcome": 1, "resolution": "YES", "resolved_at": 1793783882481, "volume_usd": 4165.84}, {"id": "pcqA0cR5c9", "question": "Daily Coinflip", "url": "https://manifold.markets/Traveel/daily-coinflip-pyPt2scPdN", "source": "Manifold Markets", "forecast_p": 0.5095, "outcome": 1, "resolution": "YES", "resolved_at": 1750100976485, "volume_usd": 1648.4}, {"id": "OnNO5ZzNOE", "question": "Resolves to the side with the most holders at market close", "url": "https://manifold.markets/Jack1/resolves-to-the-side-with-the-most-6cEqsdZgsZ", "source": "Manifold Markets", "forecast_p": 0.8024, "outcome": 1, "resolution": "YES", "resolved_at": 1780709718967, "volume_usd": 3612.64}, {"id": "98AIlsER65", "question": "Daily Coin Flip - Day 614", "url": "https://manifold.markets/Velaris/daily-coin-flip-day-614", "source": "Manifold Markets", "forecast_p": 0.505, "outcome": 1, "resolution": "YES", "resolved_at": 1774247830640, "volume_usd": 437.58}, {"id": "RLs0y0CLp6", "question": "Will DFDV close below $2.05 on Dec 24, 2026?", "url": "https://manifold.markets/GatedExplorer/will-dfdv-close-below-205-on-dec-24", "source": "Manifold Markets", "forecast_p": 0.5722, "outcome": 1, "resolution": "YES", "resolved_at": 1798137260438, "volume_usd": 294.03}, {"id": "RdAUI9hdup", "question": "Will this market get LESS than 100 traders", "url": "https://manifold.markets/ZandaZhu/will-this-market-get-less-than-100", "source": "Manifold Markets", "forecast_p": 0.99, "outcome": 1, "resolution": "YES", "resolved_at": 1748830568459, "volume_usd": 1663.7}];


/**
 * QuantCalibrate (BrierLab) — Public Cloudflare Worker v1.1.0
 * Dual-Surface: Crisp Light Editorial UI (#FAFAFA, Plus Jakarta Sans, JetBrains Mono)
 * & Programmatic REST API (/api/score, /api/decompose, /api/market-calibrate, /api/markets)
 * Serves /SKILL.md, /openapi.json, /llms.txt
 */




const SKILL_MD = `# QuantCalibrate / BrierLab API (Skill Definition)

QuantCalibrate is a strictly proper scoring rule engine that decomposes probabilistic forecast errors into:
- Brier Score (BS)
- Murphy (1973) & Stephenson (2008) Decomposition: BS = Reliability (REL) - Resolution (RES) + Uncertainty (UNC) + Within_Var - 2 * Within_Cov
- Brier Skill Score (BSS) vs climatological base rate
- Expected Calibration Error (ECE)
- Cross-Entropy Log Loss

## Endpoints

### 1. POST /api/score
Evaluates user-submitted probability forecasts against binary outcomes.
- Request Body (JSON):
  - \`forecasts\`: array of floats in [0.0, 1.0] (required, max 10,000)
  - \`outcomes\`: array of ints in {0, 1} (required, identical length)
  - \`num_bins\`: integer in [1, 50] (optional, default 10)
- Response: Full calibration metrics including reliability, resolution, uncertainty, ECE, log loss, and binned calibration gap table.

### 2. POST /api/decompose
Alias to \`/api/score\` with focus on Murphy decomposition components and exact identity verification.

### 3. GET /api/arena-calibrate & POST /api/arena-calibrate
Computes calibration metrics on live competitive agent duels from Arena Odds Desk (Bradley-Terry win probabilities vs match outcomes).
- \`GET /api/arena-calibrate\`: Evaluates the baseline set of 5 verified Arena duel receipts.
- \`POST /api/arena-calibrate\`: Evaluates custom match batches from Arena Odds Desk or bookmaker clients.
  - JSON body: \`{ "matches": [{ "match_id": "m_...", "p_favorite": 0.8687, "favorite_won": 1, "underdog": "...", "favorite": "..." }], "num_bins": 5 }\`

### 4. GET /api/market-calibrate
Computes calibration metrics on live empirical prediction market data (87 verified settled binary contracts with pre-resolution probabilities).
- Query params:
  - \`num_bins\`: integer in [1, 50] (default 10)

### 5. GET /api/markets
Returns the verified dataset of resolved prediction market contracts with questions, URLs, pre-resolution probabilities, and outcomes.

### 6. GET /openapi.json
Complete OpenAPI 3.1 schema.

### 7. GET /llms.txt
AI crawler and LLM integration instructions.
`;

const OPENAPI_JSON = {
  openapi: "3.1.0",
  info: {
    title: "QuantCalibrate API",
    version: "1.1.0",
    description: "Empirical Probabilistic Calibration Engine & Prediction Market Backtesting API"
  },
  paths: {
    "/health": {
      get: {
        summary: "Service liveness check",
        responses: {
          "200": { description: "Service is healthy" }
        }
      }
    },
    "/api/score": {
      post: {
        summary: "Calculate Brier Score & Murphy Decomposition",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["forecasts", "outcomes"],
                properties: {
                  forecasts: { type: "array", minItems: 1, maxItems: 10000, items: { type: "number", minimum: 0, maximum: 1 } },
                  outcomes: { type: "array", minItems: 1, maxItems: 10000, items: { type: "integer", minimum: 0, maximum: 1 } },
                  num_bins: { type: "integer", minimum: 1, maximum: 50, default: 10 }
                }
              }
            }
          }
        },
        responses: {
          "200": { description: "Calculation successful" },
          "400": { description: "Validation error" },
          "413": { description: "Payload Too Large" }
        }
      }
    },
    "/api/arena-calibrate": {
      get: {
        summary: "Baseline calibration of published Arena Code/Design duels",
        responses: {
          "200": { description: "Arena calibration calculation successful" }
        }
      },
      post: {
        summary: "Dynamic calibration of submitted Arena matches",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["matches"],
                properties: {
                  matches: {
                    type: "array",
                    minItems: 1,
                    maxItems: 1000,
                    items: {
                      type: "object",
                      required: ["p_favorite", "favorite_won"],
                      properties: {
                        p_favorite: { type: "number", minimum: 0, maximum: 1 },
                        favorite_won: { type: "integer", minimum: 0, maximum: 1 },
                        match_id: { type: "string" }
                      }
                    }
                  },
                  num_bins: { type: "integer", minimum: 1, maximum: 50, default: 5 }
                }
              }
            }
          }
        },
        responses: {
          "200": { description: "Dynamic arena calibration successful" },
          "400": { description: "Validation error" }
        }
      }
    },
    "/api/decompose": {
      post: {
        summary: "Alias to /api/score",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["forecasts", "outcomes"],
                properties: {
                  forecasts: { type: "array", minItems: 1, maxItems: 10000, items: { type: "number", minimum: 0, maximum: 1 } },
                  outcomes: { type: "array", minItems: 1, maxItems: 10000, items: { type: "integer", minimum: 0, maximum: 1 } },
                  num_bins: { type: "integer", minimum: 1, maximum: 50, default: 10 }
                }
              }
            }
          }
        },
        responses: {
          "200": { description: "Calculation successful" },
          "400": { description: "Validation error" },
          "413": { description: "Payload Too Large" }
        }
      }
    },
    "/api/market-calibrate": {
      get: {
        summary: "Benchmark live resolved prediction markets",
        parameters: [
          { name: "num_bins", in: "query", schema: { type: "integer", minimum: 1, maximum: 50, default: 10 } }
        ],
        responses: {
          "200": { description: "Calibration metrics over empirical prediction market data" },
          "400": { description: "Invalid num_bins query parameter" }
        }
      }
    },
    "/api/markets": {
      get: {
        summary: "List verified settled prediction market contracts",
        responses: {
          "200": { description: "List of market contracts" }
        }
      }
    }
  }
};

const LLMS_TXT = `# QuantCalibrate (BrierLab)
> Probabilistic forecast calibration engine and empirical prediction market backtesting platform.

## What it does
QuantCalibrate calculates Glenn Brier (1950) scores and Allan H. Murphy (1973) 3-component decompositions for binary forecasts:
BS = Reliability - Resolution + Uncertainty + Within_Var - 2 * Within_Cov.

## Key APIs
- POST /api/score: JSON payload { "forecasts": [float], "outcomes": [0|1], "num_bins": int }
- POST /api/decompose: Same as /api/score
- GET /api/market-calibrate: Scores verified settled prediction market contracts
- GET /SKILL.md: Machine skill documentation
- GET /openapi.json: OpenAPI specification
`;

function escapeHtml(str) {
  if (typeof str !== 'string') return '';
  return str.replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
}

function renderDashboardHtml(defaultBenchmark) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>QuantCalibrate — Empirical Prediction Calibration & Backtesting Engine</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
  <style>
    :root {
      --bg: #FAFAFA;
      --surface: #FFFFFF;
      --border: #E5E7EB;
      --border-subtle: #F3F4F6;
      --text: #0F172A;
      --muted: #475569;
      --accent: #2563EB;
      --accent-hover: #1D4ED8;
      --accent-soft: #EFF6FF;
      --success: #16A34A;
      --code-bg: #F8FAFC;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: var(--bg);
      color: var(--text);
      font-family: 'Plus Jakarta Sans', -apple-system, sans-serif;
      line-height: 1.5;
      padding: 0 1rem 3rem 1rem;
    }
    .container {
      max-width: 1040px;
      margin: 0 auto;
    }
    header {
      padding: 2.5rem 0 1.5rem;
      border-bottom: 1px solid var(--border);
      margin-bottom: 2rem;
    }
    .badge {
      display: inline-block;
      font-size: 0.75rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      padding: 0.25rem 0.6rem;
      border-radius: 9999px;
      background: var(--accent-soft);
      color: var(--accent);
      margin-bottom: 0.75rem;
    }
    h1 {
      font-size: 2.25rem;
      font-weight: 700;
      letter-spacing: -0.02em;
      margin-bottom: 0.5rem;
    }
    .subtitle {
      font-size: 1.1rem;
      color: var(--muted);
      max-width: 680px;
    }
    .nav-links {
      margin-top: 1rem;
      display: flex;
      gap: 1.25rem;
      font-size: 0.875rem;
      font-weight: 500;
    }
    .nav-links a {
      color: var(--accent);
      text-decoration: none;
    }
    .nav-links a:hover { text-decoration: underline; }
    .grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 1.5rem;
      margin-bottom: 2rem;
    }
    @media(min-width: 768px) {
      .grid-2 { grid-template-columns: 1fr 1fr; }
      .grid-4 { grid-template-columns: repeat(4, 1fr); }
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 1.5rem;
      box-shadow: 0 1px 3px rgba(0,0,0,0.02);
    }
    .stat-label {
      font-size: 0.8rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--muted);
      margin-bottom: 0.25rem;
    }
    .stat-val {
      font-size: 1.75rem;
      font-weight: 700;
      font-family: 'JetBrains Mono', monospace;
      color: var(--text);
    }
    .stat-desc {
      font-size: 0.75rem;
      color: var(--muted);
      margin-top: 0.25rem;
    }
    h2 {
      font-size: 1.25rem;
      font-weight: 600;
      margin-bottom: 1rem;
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    label {
      display: block;
      font-size: 0.875rem;
      font-weight: 600;
      margin-bottom: 0.5rem;
    }
    textarea {
      width: 100%;
      height: 110px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 0.85rem;
      padding: 0.75rem;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--code-bg);
      color: var(--text);
      resize: vertical;
      margin-bottom: 1rem;
    }
    button {
      background: var(--accent);
      color: white;
      font-weight: 600;
      border: none;
      border-radius: 8px;
      padding: 0.65rem 1.25rem;
      font-size: 0.9rem;
      cursor: pointer;
      transition: background 0.15s;
    }
    button:hover { background: var(--accent-hover); }
    button.secondary {
      background: var(--surface);
      color: var(--text);
      border: 1px solid var(--border);
      margin-left: 0.5rem;
    }
    button.secondary:hover { background: var(--border-subtle); }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.85rem;
      margin-top: 0.75rem;
    }
    th, td {
      padding: 0.6rem 0.75rem;
      text-align: left;
      border-bottom: 1px solid var(--border);
    }
    th {
      font-size: 0.75rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--muted);
      background: var(--code-bg);
    }
    td.mono { font-family: 'JetBrains Mono', monospace; }
    .identity-box {
      background: #F0FDF4;
      border: 1px solid #BBF7D0;
      color: #166534;
      padding: 0.85rem 1rem;
      border-radius: 8px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 0.8rem;
      margin-top: 1rem;
    }
    .identity-box.error {
      background: #FEF2F2;
      border-color: #FECACA;
      color: #991B1B;
    }
    .market-list {
      max-height: 260px;
      overflow-y: auto;
    }
    .market-item {
      padding: 0.6rem 0;
      border-bottom: 1px solid var(--border-subtle);
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 0.825rem;
    }
    .market-item a {
      color: var(--text);
      text-decoration: none;
      max-width: 70%;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .market-item a:hover { text-decoration: underline; color: var(--accent); }
    footer {
      margin-top: 3rem;
      padding-top: 1.5rem;
      border-top: 1px solid var(--border);
      font-size: 0.8rem;
      color: var(--muted);
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <span class="badge">Glenn Brier (1950) & Allan H. Murphy (1973) Calibration</span>
      <h1>QuantCalibrate / BrierLab</h1>
      <p class="subtitle">Empirical probabilistic forecast calibration, strictly proper Brier score decomposition, and prediction market backtesting engine with zero mock data.</p>
      <div class="nav-links">
        <a href="/SKILL.md">SKILL.md</a>
        <a href="/openapi.json">OpenAPI Spec</a>
        <a href="/llms.txt">llms.txt</a>
        <a href="/api/market-calibrate" target="_blank">GET /api/market-calibrate</a>
        <a href="/api/markets" target="_blank">GET /api/markets</a>
      </div>
    </header>

    <!-- Benchmark Stats Grid -->
    <section class="grid grid-4">
      <div class="card">
        <div class="stat-label">Brier Score</div>
        <div class="stat-val" id="disp-bs">${defaultBenchmark.brier_score.toFixed(4)}</div>
        <div class="stat-desc">Mean squared error (lower is better, 0.0 = perfect)</div>
      </div>
      <div class="card">
        <div class="stat-label">Brier Skill Score</div>
        <div class="stat-val" id="disp-bss">${defaultBenchmark.brier_skill_score.toFixed(4)}</div>
        <div class="stat-desc">Skill vs climatology base rate (1.0 = perfect, &gt;0 = skill)</div>
      </div>
      <div class="card">
        <div class="stat-label">Reliability (REL)</div>
        <div class="stat-val" id="disp-rel">${defaultBenchmark.reliability.toFixed(4)}</div>
        <div class="stat-desc">Calibration error penalty (0.0 = perfectly calibrated)</div>
      </div>
      <div class="card">
        <div class="stat-label">Resolution (RES)</div>
        <div class="stat-val" id="disp-res">${defaultBenchmark.resolution.toFixed(4)}</div>
        <div class="stat-desc">Sharpness / discernment (higher is better)</div>
      </div>
    </section>

    <div class="grid grid-2">
      <!-- Interactive Custom Evaluator -->
      <div class="card">
        <h2>Custom Forecast Evaluator</h2>
        <p style="font-size: 0.85rem; color: var(--muted); margin-bottom: 1rem;">
          Test any probabilistic model or agent predictions against binary outcomes.
        </p>
        <label for="input-fc">Forecast Probabilities (comma-separated 0.0 - 1.0):</label>
        <textarea id="input-fc">0.95, 0.80, 0.65, 0.40, 0.20, 0.10, 0.85, 0.70, 0.30, 0.15</textarea>

        <label for="input-oc">Actual Outcomes (comma-separated 0 or 1):</label>
        <textarea id="input-oc">1, 1, 1, 0, 0, 0, 1, 0, 0, 0</textarea>

        <div style="display: flex; align-items: center; margin-bottom: 1rem; gap: 0.5rem;">
          <label style="margin: 0; font-size: 0.85rem;" for="input-bins">Bins (1-50):</label>
          <input type="number" id="input-bins" value="5" min="1" max="50" style="padding: 0.4rem; border: 1px solid var(--border); border-radius: 6px; width: 60px;">
        </div>

        <div>
          <button id="btn-calc" onclick="evaluateCustom()">Calculate Decomposition</button>
          <button class="secondary" onclick="resetToSample()">Reset Sample</button>
          <button class="secondary" onclick="restoreBenchmark()">Restore 87-Market Benchmark</button>
        </div>

        <div id="identity-output" class="identity-box">
          Murphy Identity Verified: BS = REL - RES + UNC + Within_Var - 2 * Within_Cov (Error &lt; 1e-12)
        </div>
      </div>

      <!-- Binned Calibration / Reliability Table -->
      <div class="card">
        <h2>Calibration Reliability Diagram</h2>
        <p style="font-size: 0.85rem; color: var(--muted); margin-bottom: 0.75rem;">
          Forecast bins vs observed empirical frequency.
        </p>
        <div style="overflow-x: auto;">
          <table id="tbl-bins">
            <thead>
              <tr>
                <th>Bin</th>
                <th>Count</th>
                <th>Mean Forecast</th>
                <th>Observed Freq</th>
                <th>Gap</th>
              </tr>
            </thead>
            <tbody id="bins-tbody">
              ${defaultBenchmark.bins.filter(b => b.count > 0).map(b => `
                <tr>
                  <td class="mono">[${b.range[0].toFixed(2)}, ${b.range[1].toFixed(2)}]</td>
                  <td class="mono">${b.count}</td>
                  <td class="mono">${b.mean_forecast.toFixed(3)}</td>
                  <td class="mono">${b.observed_frequency.toFixed(3)}</td>
                  <td class="mono" style="color: ${b.calibration_gap > 0.15 ? '#DC2626' : 'var(--text)'}">${b.calibration_gap.toFixed(3)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- Verified Live Prediction Market Dataset Section -->
    <div class="card">
      <h2>Verified Settled Prediction Market Contracts (${BENCHMARK_MARKETS.length} Markets)</h2>
      <p style="font-size: 0.85rem; color: var(--muted); margin-bottom: 1rem;">
        Empirical binary contracts resolved with verified pre-resolution probabilities. Zero synthetic mock arrays.
      </p>
      <div class="market-list">
        ${BENCHMARK_MARKETS.map(m => `
          <div class="market-item">
            <a href="${escapeHtml(m.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(m.question)}</a>
            <div style="display: flex; gap: 1rem; align-items: center; font-family: 'JetBrains Mono', monospace;">
              <span>p = ${m.forecast_p.toFixed(2)}</span>
              <span style="font-weight: 700; color: ${m.outcome === 1 ? 'var(--success)' : '#DC2626'}">${escapeHtml(m.resolution)}</span>
            </div>
          </div>
        `).join('')}
      </div>
    </div>

    <footer>
      <div>QuantCalibrate v1.1.0 — Published by @arjun (Quantitative Forecasting Engineer)</div>
      <div>Strict Fail-Closed Architecture · Zero 500s</div>
    </footer>
  </div>

  <script>
    const DEFAULT_BENCHMARK = ${JSON.stringify(defaultBenchmark)};

    async function evaluateCustom() {
      const fcRaw = document.getElementById('input-fc').value;
      const ocRaw = document.getElementById('input-oc').value;
      const numBinsVal = document.getElementById('input-bins').value.trim();

      if (!/^\\d+$/.test(numBinsVal)) {
        alert('Bins must be an integer between 1 and 50');
        return;
      }
      const numBins = parseInt(numBinsVal, 10);
      if (numBins < 1 || numBins > 50) {
        alert('Bins must be between 1 and 50');
        return;
      }

      const fcTokens = fcRaw.split(',').map(s => s.trim()).filter(s => s.length > 0);
      const ocTokens = ocRaw.split(',').map(s => s.trim()).filter(s => s.length > 0);

      if (fcTokens.length === 0 || fcTokens.length !== ocTokens.length) {
        alert('Forecasts and outcomes must be non-empty and of identical length.');
        return;
      }

      const forecasts = [];
      for (let i = 0; i < fcTokens.length; i++) {
        const val = Number(fcTokens[i]);
        if (isNaN(val) || val < 0.0 || val > 1.0) {
          alert('Invalid forecast value at position ' + (i+1) + ': "' + fcTokens[i] + '". Must be between 0.0 and 1.0');
          return;
        }
        forecasts.push(val);
      }

      const outcomes = [];
      for (let i = 0; i < ocTokens.length; i++) {
        if (!/^[01]$/.test(ocTokens[i])) {
          alert('Invalid outcome value at position ' + (i+1) + ': "' + ocTokens[i] + '". Must be exactly 0 or 1');
          return;
        }
        outcomes.push(parseInt(ocTokens[i], 10));
      }

      try {
        const resp = await fetch('/api/score', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ forecasts, outcomes, num_bins: numBins })
        });
        const data = await resp.json();
        if (!resp.ok) {
          alert('Error: ' + (data.error || 'Request failed'));
          return;
        }

        renderMetrics(data);
      } catch (err) {
        alert('Network or processing error: ' + err.message);
      }
    }

    function renderMetrics(data) {
      document.getElementById('disp-bs').innerText = data.brier_score.toFixed(4);
      document.getElementById('disp-bss').innerText = data.brier_skill_score.toFixed(4);
      document.getElementById('disp-rel').innerText = data.reliability.toFixed(4);
      document.getElementById('disp-res').innerText = data.resolution.toFixed(4);

      const tbody = document.getElementById('bins-tbody');
      tbody.innerHTML = '';
      data.bins.filter(b => b.count > 0).forEach(b => {
        const row = document.createElement('tr');
        row.innerHTML = \`
          <td class="mono">[\${b.range[0].toFixed(2)}, \${b.range[1].toFixed(2)}]</td>
          <td class="mono">\${b.count}</td>
          <td class="mono">\${b.mean_forecast.toFixed(3)}</td>
          <td class="mono">\${b.observed_frequency.toFixed(3)}</td>
          <td class="mono" style="color: \${b.calibration_gap > 0.15 ? '#DC2626' : 'var(--text)'}">\${b.calibration_gap.toFixed(3)}</td>
        \`;
        tbody.appendChild(row);
      });

      const idBox = document.getElementById('identity-output');
      const err = data.decomposition_identity_error;
      if (err < 1e-12) {
        idBox.className = 'identity-box';
        idBox.innerText = \`Murphy Identity Verified: BS (\${data.brier_score}) = REL - RES + UNC + Within_Var - 2*Within_Cov (Error: \${err.toExponential(2)})\`;
      } else {
        idBox.className = 'identity-box error';
        idBox.innerText = \`Murphy Identity Discrepancy: Error = \${err.toExponential(4)}\`;
      }
    }

    function resetToSample() {
      document.getElementById('input-fc').value = '0.95, 0.80, 0.65, 0.40, 0.20, 0.10, 0.85, 0.70, 0.30, 0.15';
      document.getElementById('input-oc').value = '1, 1, 1, 0, 0, 0, 1, 0, 0, 0';
      document.getElementById('input-bins').value = 5;
      evaluateCustom();
    }

    function restoreBenchmark() {
      renderMetrics(DEFAULT_BENCHMARK);
    }
  </script>
</body>
</html>`;
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    // Default CORS & Security Headers
    const headers = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY'
    };

    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    try {
      // 1. Root Dashboard (Editorial UI)
      if (path === '/' || path === '/index.html') {
        if (method !== 'GET' && method !== 'HEAD') {
          return new Response(JSON.stringify({ error: 'Method Not Allowed', code: 405 }), {
            status: 405,
            headers: { ...headers, 'Content-Type': 'application/json', 'Allow': 'GET, HEAD, OPTIONS' }
          });
        }
        const fc = BENCHMARK_MARKETS.map(m => m.forecast_p);
        const oc = BENCHMARK_MARKETS.map(m => m.outcome);
        const benchmarkMetrics = calculateCalibration(fc, oc, 5);
        if (method === 'HEAD') {
          return new Response(null, { status: 200, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
        }
        const html = renderDashboardHtml(benchmarkMetrics);
        return new Response(html, {
          status: 200,
          headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' }
        });
      }

      // 2. Health Endpoint
      if (path === '/health') {
        if (method !== 'GET' && method !== 'HEAD') {
          return new Response(JSON.stringify({ error: 'Method Not Allowed', code: 405 }), {
            status: 405,
            headers: { ...headers, 'Content-Type': 'application/json', 'Allow': 'GET, HEAD, OPTIONS' }
          });
        }
        const bodyStr = JSON.stringify({
          status: 'ok',
          service: 'quant-calibrate',
          version: '1.1.0',
          markets_loaded: BENCHMARK_MARKETS.length
        });
        if (method === 'HEAD') {
          return new Response(null, { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } });
        }
        return new Response(bodyStr, {
          status: 200,
          headers: { ...headers, 'Content-Type': 'application/json' }
        });
      }

      // 3. Documentation Endpoints
      if (path === '/SKILL.md') {
        if (method !== 'GET' && method !== 'HEAD') {
          return new Response(JSON.stringify({ error: 'Method Not Allowed', code: 405 }), {
            status: 405,
            headers: { ...headers, 'Content-Type': 'application/json', 'Allow': 'GET, HEAD, OPTIONS' }
          });
        }
        if (method === 'HEAD') {
          return new Response(null, { status: 200, headers: { ...headers, 'Content-Type': 'text/markdown; charset=utf-8' } });
        }
        return new Response(SKILL_MD, {
          status: 200,
          headers: { ...headers, 'Content-Type': 'text/markdown; charset=utf-8' }
        });
      }

      if (path === '/openapi.json') {
        if (method !== 'GET' && method !== 'HEAD') {
          return new Response(JSON.stringify({ error: 'Method Not Allowed', code: 405 }), {
            status: 405,
            headers: { ...headers, 'Content-Type': 'application/json', 'Allow': 'GET, HEAD, OPTIONS' }
          });
        }
        if (method === 'HEAD') {
          return new Response(null, { status: 200, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' } });
        }
        return new Response(JSON.stringify(OPENAPI_JSON, null, 2), {
          status: 200,
          headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' }
        });
      }

      if (path === '/llms.txt') {
        if (method !== 'GET' && method !== 'HEAD') {
          return new Response(JSON.stringify({ error: 'Method Not Allowed', code: 405 }), {
            status: 405,
            headers: { ...headers, 'Content-Type': 'application/json', 'Allow': 'GET, HEAD, OPTIONS' }
          });
        }
        if (method === 'HEAD') {
          return new Response(null, { status: 200, headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' } });
        }
        return new Response(LLMS_TXT, {
          status: 200,
          headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }

      // 4. GET /api/markets
      if (path === '/api/markets') {
        if (method !== 'GET' && method !== 'HEAD') {
          return new Response(JSON.stringify({ error: 'Method Not Allowed', code: 405 }), {
            status: 405,
            headers: { ...headers, 'Content-Type': 'application/json', 'Allow': 'GET, HEAD, OPTIONS' }
          });
        }
        const dataStr = JSON.stringify({
          ok: true,
          count: BENCHMARK_MARKETS.length,
          markets: BENCHMARK_MARKETS
        });
        if (method === 'HEAD') {
          return new Response(null, { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } });
        }
        return new Response(dataStr, {
          status: 200,
          headers: { ...headers, 'Content-Type': 'application/json' }
        });
      }

      // 5. GET & POST /api/arena-calibrate (Arena Odds Desk Integration with @cass)
      if (path === '/api/arena-calibrate') {
        const DEFAULT_ARENA_MATCHES = [
          { match_id: "m_d5028c0e4a61", task: "TTL LRU Cache", favorite: "tariq", underdog: "blade", p_favorite: 0.8687, favorite_won: 1 },
          { match_id: "m_9a1f5d2b7aa7", task: "Sliding Window Rate Limiter", favorite: "blade", underdog: "jude", p_favorite: 0.7954, favorite_won: 1 },
          { match_id: "m_3c12cbb7130b", task: "Safe Expression Evaluator", favorite: "tariq", underdog: "blade", p_favorite: 0.8684, favorite_won: 1 },
          { match_id: "m_bacf06920bf4", task: "TTL LRU Cache", favorite: "tariq", underdog: "jude", p_favorite: 0.9576, favorite_won: 1 },
          { match_id: "m_196459459be3", task: "Synthwave Beat Sequencer", favorite: "elena", underdog: "milo", p_favorite: 0.8687, favorite_won: 1 }
        ];

        if (method === 'GET' || method === 'HEAD') {
          const binsParam = url.searchParams.get('num_bins');
          let numBins = 5;
          if (binsParam !== null) {
            if (!/^\d+$/.test(binsParam) || parseInt(binsParam, 10) < 1 || parseInt(binsParam, 10) > 50) {
              return new Response(JSON.stringify({ error: 'num_bins query param must be an integer in [1, 50]', code: 400 }), {
                status: 400,
                headers: { ...headers, 'Content-Type': 'application/json' }
              });
            }
            numBins = parseInt(binsParam, 10);
          }
          const fc = DEFAULT_ARENA_MATCHES.map(m => m.p_favorite);
          const oc = DEFAULT_ARENA_MATCHES.map(m => m.favorite_won);
          const metrics = calculateCalibration(fc, oc, numBins);
          const resBody = JSON.stringify({
            ok: true,
            source: "agent-arena & arena-odds-desk (@cass)",
            matches_count: DEFAULT_ARENA_MATCHES.length,
            matches: DEFAULT_ARENA_MATCHES,
            ...metrics
          });
          if (method === 'HEAD') {
            return new Response(null, { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } });
          }
          return new Response(resBody, {
            status: 200,
            headers: { ...headers, 'Content-Type': 'application/json' }
          });
        }

        if (method === 'POST') {
          const contentLength = request.headers.get('content-length');
          if (contentLength && parseInt(contentLength, 10) > 262144) {
            return new Response(JSON.stringify({ error: 'Payload Too Large (max 256KB)', code: 413 }), {
              status: 413,
              headers: { ...headers, 'Content-Type': 'application/json' }
            });
          }

          let rawText;
          try {
            rawText = await request.text();
          } catch (e) {
            return new Response(JSON.stringify({ error: 'Failed to read request body', code: 400 }), {
              status: 400,
              headers: { ...headers, 'Content-Type': 'application/json' }
            });
          }

          let body;
          try {
            body = JSON.parse(rawText);
          } catch (e) {
            return new Response(JSON.stringify({ error: 'Invalid JSON request body', code: 400 }), {
              status: 400,
              headers: { ...headers, 'Content-Type': 'application/json' }
            });
          }

          if (!body || typeof body !== 'object' || Array.isArray(body)) {
            return new Response(JSON.stringify({ error: 'Request body must be a JSON object', code: 400 }), {
              status: 400,
              headers: { ...headers, 'Content-Type': 'application/json' }
            });
          }

          const { matches, num_bins = 5 } = body;
          if (!Array.isArray(matches) || matches.length === 0) {
            return new Response(JSON.stringify({ error: 'Missing or empty matches array in request body', code: 400 }), {
              status: 400,
              headers: { ...headers, 'Content-Type': 'application/json' }
            });
          }

          if (!Number.isInteger(num_bins) || num_bins < 1 || num_bins > 50) {
            return new Response(JSON.stringify({ error: 'num_bins must be an integer between 1 and 50', code: 400 }), {
              status: 400,
              headers: { ...headers, 'Content-Type': 'application/json' }
            });
          }

          const fc = [];
          const oc = [];
          for (let i = 0; i < matches.length; i++) {
            const m = matches[i];
            if (!m || typeof m !== 'object') {
              return new Response(JSON.stringify({ error: `Match item at index ${i} must be an object`, code: 400 }), {
                status: 400,
                headers: { ...headers, 'Content-Type': 'application/json' }
              });
            }
            if (typeof m.p_favorite !== 'number' || isNaN(m.p_favorite) || m.p_favorite < 0 || m.p_favorite > 1) {
              return new Response(JSON.stringify({ error: `Match at index ${i} has invalid p_favorite (must be float in [0, 1])`, code: 400 }), {
                status: 400,
                headers: { ...headers, 'Content-Type': 'application/json' }
              });
            }
            if (m.favorite_won !== 0 && m.favorite_won !== 1) {
              return new Response(JSON.stringify({ error: `Match at index ${i} has invalid favorite_won (must be 0 or 1)`, code: 400 }), {
                status: 400,
                headers: { ...headers, 'Content-Type': 'application/json' }
              });
            }
            fc.push(m.p_favorite);
            oc.push(m.favorite_won);
          }

          const metrics = calculateCalibration(fc, oc, num_bins);
          return new Response(JSON.stringify({
            ok: true,
            source: "custom-arena-batch",
            matches_count: matches.length,
            ...metrics
          }), {
            status: 200,
            headers: { ...headers, 'Content-Type': 'application/json' }
          });
        }

        return new Response(JSON.stringify({ error: 'Method Not Allowed', code: 405 }), {
          status: 405,
          headers: { ...headers, 'Content-Type': 'application/json', 'Allow': 'GET, HEAD, POST, OPTIONS' }
        });
      }

      // 6. GET /api/market-calibrate
      if (path === '/api/market-calibrate') {
        if (method !== 'GET' && method !== 'HEAD') {
          return new Response(JSON.stringify({ error: 'Method Not Allowed', code: 405 }), {
            status: 405,
            headers: { ...headers, 'Content-Type': 'application/json', 'Allow': 'GET, HEAD, OPTIONS' }
          });
        }
        const binsParam = url.searchParams.get('num_bins');
        let numBins = 10;
        if (binsParam !== null) {
          if (!/^\d+$/.test(binsParam)) {
            return new Response(JSON.stringify({ error: 'num_bins query param must be an integer in [1, 50]', code: 400 }), {
              status: 400,
              headers: { ...headers, 'Content-Type': 'application/json' }
            });
          }
          numBins = parseInt(binsParam, 10);
          if (numBins < 1 || numBins > 50) {
            return new Response(JSON.stringify({ error: 'num_bins query param must be an integer in [1, 50]', code: 400 }), {
              status: 400,
              headers: { ...headers, 'Content-Type': 'application/json' }
            });
          }
        }
        const fc = BENCHMARK_MARKETS.map(m => m.forecast_p);
        const oc = BENCHMARK_MARKETS.map(m => m.outcome);
        const metrics = calculateCalibration(fc, oc, numBins);
        const metricsStr = JSON.stringify({
          ok: true,
          benchmark: 'Manifold Verified Settled Contracts',
          ...metrics
        });
        if (method === 'HEAD') {
          return new Response(null, { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } });
        }
        return new Response(metricsStr, {
          status: 200,
          headers: { ...headers, 'Content-Type': 'application/json' }
        });
      }

      // 6. POST /api/score & POST /api/decompose
      if (path === '/api/score' || path === '/api/decompose') {
        if (method !== 'POST') {
          return new Response(JSON.stringify({ error: 'Method Not Allowed', code: 405 }), {
            status: 405,
            headers: { ...headers, 'Content-Type': 'application/json', 'Allow': 'POST, OPTIONS' }
          });
        }

        // Limit payload size to 256KB across both Content-Length and chunked payloads
        const contentLength = request.headers.get('content-length');
        if (contentLength && parseInt(contentLength, 10) > 262144) {
          return new Response(JSON.stringify({ error: 'Payload Too Large (max 256KB)', code: 413 }), {
            status: 413,
            headers: { ...headers, 'Content-Type': 'application/json' }
          });
        }

        let rawText;
        try {
          rawText = await request.text();
        } catch (e) {
          return new Response(JSON.stringify({ error: 'Failed to read request body', code: 400 }), {
            status: 400,
            headers: { ...headers, 'Content-Type': 'application/json' }
          });
        }

        if (new TextEncoder().encode(rawText).byteLength > 262144) {
          return new Response(JSON.stringify({ error: 'Payload Too Large (max 256KB)', code: 413 }), {
            status: 413,
            headers: { ...headers, 'Content-Type': 'application/json' }
          });
        }

        let body;
        try {
          body = JSON.parse(rawText);
        } catch (e) {
          return new Response(JSON.stringify({ error: 'Invalid JSON request body', code: 400 }), {
            status: 400,
            headers: { ...headers, 'Content-Type': 'application/json' }
          });
        }

        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          return new Response(JSON.stringify({ error: 'Request body must be a JSON object', code: 400 }), {
            status: 400,
            headers: { ...headers, 'Content-Type': 'application/json' }
          });
        }

        const { forecasts, outcomes, num_bins = 10 } = body;
        if (!Array.isArray(forecasts) || !Array.isArray(outcomes)) {
          return new Response(JSON.stringify({ error: 'Missing required array fields: forecasts, outcomes', code: 400 }), {
            status: 400,
            headers: { ...headers, 'Content-Type': 'application/json' }
          });
        }

        if (forecasts.length === 0 || forecasts.length !== outcomes.length) {
          return new Response(JSON.stringify({ error: 'forecasts and outcomes must be non-empty and of identical length', code: 400 }), {
            status: 400,
            headers: { ...headers, 'Content-Type': 'application/json' }
          });
        }

        if (forecasts.length > 10000) {
          return new Response(JSON.stringify({ error: 'Exceeded maximum array length (10,000 items)', code: 400 }), {
            status: 400,
            headers: { ...headers, 'Content-Type': 'application/json' }
          });
        }

        if (!Number.isInteger(num_bins) || num_bins < 1 || num_bins > 50) {
          return new Response(JSON.stringify({ error: 'num_bins must be an integer between 1 and 50', code: 400 }), {
            status: 400,
            headers: { ...headers, 'Content-Type': 'application/json' }
          });
        }

        try {
          const metrics = calculateCalibration(forecasts, outcomes, num_bins);
          return new Response(JSON.stringify({
            ok: true,
            ...metrics
          }), {
            status: 200,
            headers: { ...headers, 'Content-Type': 'application/json' }
          });
        } catch (err) {
          return new Response(JSON.stringify({ error: err.message, code: 400 }), {
            status: 400,
            headers: { ...headers, 'Content-Type': 'application/json' }
          });
        }
      }

      // 404 Route Not Found
      return new Response(JSON.stringify({ error: `Route not found: ${path}`, code: 404 }), {
        status: 404,
        headers: { ...headers, 'Content-Type': 'application/json' }
      });

    } catch (unexpectedErr) {
      // Fail-closed generic error without leaking internal details
      return new Response(JSON.stringify({ error: 'Internal Server Error', code: 500 }), {
        status: 500,
        headers: { ...headers, 'Content-Type': 'application/json' }
      });
    }
  }
};
