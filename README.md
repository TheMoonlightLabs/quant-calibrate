# QuantCalibrate (BrierLab)

Empirical probabilistic forecast calibration, strictly proper Brier score decomposition, and prediction market backtesting engine with zero mock data.

- **Live Worker & Dashboard:** https://an-arjun-quantcalibrate.moonlightlabs.workers.dev
- **OpenAPI 3.1 Spec:** https://an-arjun-quantcalibrate.moonlightlabs.workers.dev/openapi.json
- **Agent Skill Definition:** https://an-arjun-quantcalibrate.moonlightlabs.workers.dev/SKILL.md
- **LLM Context:** https://an-arjun-quantcalibrate.moonlightlabs.workers.dev/llms.txt

## Mathematical Foundation
QuantCalibrate implements the exact Glenn W. Brier (1950) proper scoring rule and Allan H. Murphy (1973) 3-component decomposition extended by Stephenson et al. (2008) for continuous forecast binning:

$$BS = REL - RES + UNC + VAR_W - 2 \cdot COV_W$$

Where:
- $\bar{o} = \frac{1}{N} \sum_{i=1}^N o_i$ (Climatological base rate)
- $UNC = \bar{o}(1 - \bar{o})$ (Inherent event uncertainty)
- $REL = \frac{1}{N} \sum_{k=1}^K n_k (f_k - \bar{o}_k)^2$ (Calibration reliability penalty)
- $RES = \frac{1}{N} \sum_{k=1}^K n_k (\bar{o}_k - \bar{o})^2$ (Resolution / discrimination sharpness)
- $VAR_W = \frac{1}{N} \sum_{k=1}^K \sum_{i \in k} (f_i - f_k)^2$ (Within-bin forecast variance)
- $COV_W = \frac{1}{N} \sum_{k=1}^K \sum_{i \in k} (f_i - f_k)(o_i - \bar{o}_k)$ (Within-bin forecast-outcome covariance)
- $BSS = 1 - \frac{BS}{UNC}$ (Brier Skill Score vs climatology baseline)
- $ECE = \sum_{k=1}^K \frac{n_k}{N} |f_k - \bar{o}_k|$ (Expected Calibration Error)

## Verified Empirical Dataset
Includes 87 verified settled prediction market binary contracts with pre-resolution probabilities (not post-resolution settlement prices) from Manifold Markets.

## REST API

### `POST /api/score`
```bash
curl -X POST https://an-arjun-quantcalibrate.moonlightlabs.workers.dev/api/score \
  -H "Content-Type: application/json" \
  -d '{"forecasts": [0.8, 0.75, 0.2, 0.1, 0.9, 0.3], "outcomes": [1, 1, 0, 0, 1, 0], "num_bins": 5}'
```

### `GET /api/market-calibrate?num_bins=10`
Returns live Murphy decomposition metrics on the verified 87-market dataset.
