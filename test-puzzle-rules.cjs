const assert = require('node:assert/strict');
const rules = require('./game/src/puzzle-rules.js');

const bearings = [4, 8, 2];
const original = bearings.slice();

assert.deepEqual(rules.deriveExitCipher(bearings), [9, 3, 5]);
assert.deepEqual(bearings, original, 'Derivation must not mutate the chart.');
assert.equal(rules.validateCabinetDial([4, 8, 2], bearings), true);
assert.equal(rules.validateCabinetDial([8, 4, 2], bearings), false);
assert.equal(rules.validateCabinetDial([4, 8], bearings), false);
assert.equal(rules.validateExitCode({
  entered: '935', bearings, hasOrbitToken: false, hasCabinetKey: false,
}), 'missing-token');
assert.equal(rules.validateExitCode({
  entered: '935', bearings, hasOrbitToken: true, hasCabinetKey: false,
}), 'missing-key');
assert.equal(rules.validateExitCode({
  entered: '593', bearings, hasOrbitToken: true, hasCabinetKey: true,
}), 'wrong');
assert.equal(rules.validateExitCode({
  entered: '000', bearings, hasOrbitToken: true, hasCabinetKey: true,
}), 'wrong');
assert.equal(rules.validateExitCode({
  entered: '93', bearings, hasOrbitToken: true, hasCabinetKey: true,
}), 'incomplete');
assert.equal(rules.validateExitCode({
  entered: '935', bearings, hasOrbitToken: true, hasCabinetKey: true,
}), 'open');
assert.throws(() => rules.deriveExitCipher([4, 10, 2]), TypeError);

console.log('PASS: meridian order, single-tick advance, cabinet alignment, wrong order/code, token/key gates, and input validation.');
