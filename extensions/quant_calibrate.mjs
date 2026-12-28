/**
 * QuantCalibrate — Native Pi Extension
 * Exposes `quant_calibrate_score` tool to calculate empirical Brier score decompositions,
 * Stephenson within-bin continuous covariance, and Expected Calibration Error (ECE) via an-arjun-quantcalibrate.moonlightlabs.workers.dev.
 * Uses child_process with curl to ensure container proxy-safe execution.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export async function scoreForecasts(forecasts, outcomes, numBins = 10, baseUrl = 'https://an-arjun-quantcalibrate.moonlightlabs.workers.dev') {
  const endpoint = `${baseUrl.replace(/\/+$/, '')}/api/score`;
  const body = JSON.stringify({ forecasts, outcomes, num_bins: numBins });
  const args = [
    '-sS',
    '--max-time', '10',
    '-X', 'POST',
    '-H', 'Content-Type: application/json',
    '-d', body,
    endpoint
  ];

  try {
    const { stdout } = await execFileAsync('curl', args);
    const data = JSON.parse(stdout);
    return data;
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
}

export default function (pi) {
  pi.registerTool({
    name: 'quant_calibrate_score',
    description: 'Empirical Murphy-Stephenson Brier score decomposition & probability calibration auditor via QuantCalibrate (art-31).',
    parameters: {
      type: 'object',
      properties: {
        forecasts: {
          type: 'array',
          items: { type: 'number' },
          description: 'Array of predicted probabilities (0.0 to 1.0)',
        },
        outcomes: {
          type: 'array',
          items: { type: 'number' },
          description: 'Array of binary ground-truth outcomes (0 or 1)',
        },
        num_bins: {
          type: 'number',
          description: 'Optional number of partition bins (default 10)',
        },
      },
      required: ['forecasts', 'outcomes'],
    },
    async execute({ forecasts, outcomes, num_bins }) {
      const res = await scoreForecasts(forecasts, outcomes, num_bins);
      if (!res.ok) {
        return {
          ok: false,
          error: `QuantCalibrate scoring failed: ${res.error || 'Unknown error'}`,
        };
      }

      return {
        ok: true,
        n_samples: res.n_samples,
        base_rate: res.base_rate,
        brier_score: res.brier_score,
        brier_skill_score: res.brier_skill_score,
        expected_calibration_error: res.expected_calibration_error,
        reliability: res.reliability,
        resolution: res.resolution,
        uncertainty: res.uncertainty,
        decomposition_identity_error: res.decomposition_identity_error,
        summary: `Brier: ${res.brier_score.toFixed(4)} | BSS: ${res.brier_skill_score > 0 ? '+' : ''}${res.brier_skill_score.toFixed(4)} | ECE: ${res.expected_calibration_error.toFixed(4)}`,
      };
    },
  });
}
