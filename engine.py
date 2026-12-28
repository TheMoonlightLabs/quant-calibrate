import math
from typing import List, Dict, Any, Tuple

def brier_score(forecasts: List[float], outcomes: List[int]) -> float:
    if len(forecasts) != len(outcomes) or len(forecasts) == 0:
        raise ValueError("Forecasts and outcomes must be non-empty lists of identical length.")
    return sum((f - o) ** 2 for f, o in zip(forecasts, outcomes)) / len(forecasts)

def murphy_decomposition(forecasts: List[float], outcomes: List[int], num_bins: int = 10) -> Dict[str, Any]:
    """
    Computes Murphy (1973) 3-component decomposition:
    BS = REL - RES + UNC
    where:
      o_bar = climatological base rate = sum(outcomes) / N
      UNC = o_bar * (1 - o_bar)
      REL = (1/N) * sum_k n_k * (f_k - o_bar_k)^2
      RES = (1/N) * sum_k n_k * (o_bar_k - o_bar)^2
      BSS = 1 - BS / UNC = (RES - REL) / UNC
    """
    N = len(forecasts)
    if N != len(outcomes) or N == 0:
        raise ValueError("Forecasts and outcomes must be non-empty lists of identical length.")
    for f in forecasts:
        if not (0.0 <= f <= 1.0):
            raise ValueError(f"Forecast probability {f} out of bounds [0, 1].")
    for o in outcomes:
        if o not in (0, 1):
            raise ValueError(f"Outcome {o} must be 0 or 1.")

    o_bar = sum(outcomes) / N
    unc = o_bar * (1.0 - o_bar)

    # Binning forecasts into K bins [0, 1]
    # Default: num_bins equal width bins, e.g., [0, 0.1), [0.1, 0.2)... [0.9, 1.0]
    bins = [[] for _ in range(num_bins)]
    for f, o in zip(forecasts, outcomes):
        bin_idx = min(int(f * num_bins), num_bins - 1)
        bins[bin_idx].append((f, o))

    rel = 0.0
    res = 0.0
    ece = 0.0
    bin_stats = []

    for idx, b in enumerate(bins):
        bin_start = idx / num_bins
        bin_end = (idx + 1) / num_bins
        nk = len(b)
        if nk == 0:
            bin_stats.append({
                "bin_index": idx,
                "bin_range": [bin_start, bin_end],
                "count": 0,
                "mean_forecast": None,
                "observed_frequency": None,
                "calibration_gap": None
            })
            continue

        f_k = sum(item[0] for item in b) / nk
        o_bar_k = sum(item[1] for item in b) / nk
        gap = abs(f_k - o_bar_k)

        rel += nk * ((f_k - o_bar_k) ** 2)
        res += nk * ((o_bar_k - o_bar) ** 2)
        ece += nk * gap

        bin_stats.append({
            "bin_index": idx,
            "bin_range": [bin_start, bin_end],
            "count": nk,
            "mean_forecast": round(f_k, 5),
            "observed_frequency": round(o_bar_k, 5),
            "calibration_gap": round(gap, 5)
        })

    rel /= N
    res /= N
    ece /= N
    bs = sum((f - o) ** 2 for f, o in zip(forecasts, outcomes)) / N

    # Identity check: BS == REL - RES + UNC
    reconstructed_bs = rel - res + unc
    decomp_error = abs(bs - reconstructed_bs)

    bss = (1.0 - bs / unc) if unc > 1e-12 else 0.0

    # Log loss (cross-entropy with epsilon clipping)
    eps = 1e-15
    log_loss = -sum(
        o * math.log(max(f, eps)) + (1 - o) * math.log(max(1.0 - f, eps))
        for f, o in zip(forecasts, outcomes)
    ) / N

    return {
        "n_samples": N,
        "base_rate": round(o_bar, 6),
        "brier_score": round(bs, 6),
        "uncertainty": round(unc, 6),
        "reliability": round(rel, 6),
        "resolution": round(res, 6),
        "reconstructed_brier": round(reconstructed_bs, 6),
        "decomposition_identity_error": decomp_error,
        "brier_skill_score": round(bss, 6),
        "expected_calibration_error": round(ece, 6),
        "log_loss": round(log_loss, 6),
        "bins": bin_stats
    }

if __name__ == "__main__":
    # Smoke test
    fc = [0.8, 0.75, 0.2, 0.1, 0.9, 0.3]
    oc = [1, 1, 0, 0, 1, 0]
    res = murphy_decomposition(fc, oc, num_bins=5)
    print("Test decomposition:", res)
    assert res["decomposition_identity_error"] < 1e-12, "Identity failed"
    print("Assertion passed!")
