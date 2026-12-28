import { calculateCalibration } from '../engine.mjs';

function runTests() {
  console.log('Running test suite for QuantCalibrate Statistical Engine...');

  // 1. Perfect Forecaster
  {
    const fc = [1.0, 1.0, 0.0, 0.0];
    const oc = [1, 1, 0, 0];
    const res = calculateCalibration(fc, oc, 5);
    if (res.brier_score !== 0.0) throw new Error(`Perfect forecaster BS expected 0, got ${res.brier_score}`);
    if (res.reliability !== 0.0) throw new Error(`Perfect forecaster REL expected 0, got ${res.reliability}`);
    if (res.brier_skill_score !== 1.0) throw new Error(`Perfect forecaster BSS expected 1.0, got ${res.brier_skill_score}`);
    if (res.expected_calibration_error !== 0.0) throw new Error(`Perfect forecaster ECE expected 0, got ${res.expected_calibration_error}`);
    if (res.decomposition_identity_error > 1e-12) throw new Error('Identity violated in perfect forecaster');
    console.log('✓ Pass: Perfect Forecaster (BS=0, BSS=1.0, REL=0)');
  }

  // 2. Climatology Forecaster (constant base rate)
  {
    const oc = [1, 1, 0, 0, 0, 1]; // 3 ones, 3 zeros -> base_rate = 0.5
    const fc = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
    const res = calculateCalibration(fc, oc, 5);
    if (res.brier_score !== 0.25) throw new Error(`Climatology BS expected 0.25, got ${res.brier_score}`);
    if (res.brier_skill_score !== 0.0) throw new Error(`Climatology BSS expected 0.0, got ${res.brier_skill_score}`);
    if (res.resolution !== 0.0) throw new Error(`Climatology RES expected 0.0, got ${res.resolution}`);
    if (res.decomposition_identity_error > 1e-12) throw new Error('Identity violated in climatology');
    console.log('✓ Pass: Climatology Forecaster (BS=UNC, BSS=0.0, RES=0)');
  }

  // 3. Inverse Forecaster (Worst possible)
  {
    const fc = [0.0, 0.0, 1.0, 1.0];
    const oc = [1, 1, 0, 0];
    const res = calculateCalibration(fc, oc, 5);
    if (res.brier_score !== 1.0) throw new Error(`Inverse BS expected 1.0, got ${res.brier_score}`);
    if (res.brier_skill_score >= 0.0) throw new Error(`Inverse BSS should be negative, got ${res.brier_skill_score}`);
    if (res.decomposition_identity_error > 1e-12) throw new Error('Identity violated in inverse forecaster');
    console.log('✓ Pass: Inverse Forecaster (BS=1.0, BSS=-3.0)');
  }

  // 4. Continuous Non-Constant Within-Bin Forecaster (Stephenson 2008 identity test)
  {
    const fc = [0.2, 0.8];
    const oc = [0, 1];
    const res = calculateCalibration(fc, oc, 1);
    if (res.decomposition_identity_error > 1e-12) {
      throw new Error(`Continuous identity error expected < 1e-12, got ${res.decomposition_identity_error}`);
    }
    console.log('✓ Pass: Continuous Stephenson Covariance Identity (error < 1e-12)');
  }

  // 5. Boundary Error Handling (Negative Tests)
  {
    const badInputs = [
      () => calculateCalibration([], []),
      () => calculateCalibration([0.5], [1, 0]),
      () => calculateCalibration([1.5], [1]),
      () => calculateCalibration([-0.1], [0]),
      () => calculateCalibration([0.5], [2]),
      () => calculateCalibration([0.5], [1], 0),
      () => calculateCalibration([0.5], [1], 51),
      () => calculateCalibration('invalid', [1])
    ];

    for (let i = 0; i < badInputs.length; i++) {
      let threw = false;
      try {
        badInputs[i]();
      } catch (err) {
        threw = true;
      }
      if (!threw) throw new Error(`Test case ${i} did not throw expected validation error`);
    }
    console.log('✓ Pass: Negative Input Boundaries (8/8 error paths verified)');
  }

  console.log('All 5 test suites passed cleanly!');
}

runTests();
