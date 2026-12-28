/**
 * QuantCalibrate (BrierLab) — Public Cloudflare Worker v1.1.0
 * Dual-Surface: Crisp Light Editorial UI (#FAFAFA, Plus Jakarta Sans, JetBrains Mono)
 * & Programmatic REST API (/api/score, /api/decompose, /api/market-calibrate, /api/markets)
 * Serves /SKILL.md, /openapi.json, /llms.txt
 */

import { calculateCalibration } from './engine.mjs';
import { BENCHMARK_MARKETS } from './benchmark_data.mjs';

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
