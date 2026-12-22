(function (root, factory) {
  const rules = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = rules;
  root.MeridianPuzzleRules = rules;
}(globalThis, function () {
  'use strict';

  function isBearingSequence(values) {
    return Array.isArray(values) && values.length === 3 &&
      values.every((value) => Number.isInteger(value) && value >= 0 && value <= 9);
  }

  function deriveExitCipher(bearings) {
    if (!isBearingSequence(bearings)) throw new TypeError('The meridian needs three single-digit bearings.');
    return bearings.map((_, index) => (bearings[(index + 1) % bearings.length] + 1) % 10);
  }

  function validateCabinetDial(entered, bearings) {
    if (!isBearingSequence(entered) || !isBearingSequence(bearings)) return false;
    return entered.every((value, index) => value === bearings[index]);
  }

  function validateExitCode({ entered, bearings, hasOrbitToken, hasCabinetKey }) {
    if (!hasOrbitToken) return 'missing-token';
    if (typeof entered !== 'string' || !/^\d{3}$/.test(entered)) return 'incomplete';
    if (!isBearingSequence(bearings)) return 'invalid-bearings';
    if (entered !== deriveExitCipher(bearings).join('')) return 'wrong';
    if (!hasCabinetKey) return 'missing-key';
    return 'open';
  }

  return Object.freeze({ deriveExitCipher, validateCabinetDial, validateExitCode });
}));
