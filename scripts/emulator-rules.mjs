// Use the same provider and path checks locally, with explicit demo identities.
export function emulatorRules(rules) {
  const owner = "function ownerUid() { return ''; } // ITERDAY_OWNER";
  const tester = "function testUid() { return ''; } // ITERDAY_TEST_ACCOUNT";
  const access = "function accessMode() { return 'owner'; } // ITERDAY_ACCESS";
  for (const marker of [owner, tester, access]) {
    if (rules.split(marker).length !== 2)
      throw new Error('Missing or duplicate emulator rule marker.');
  }
  return rules
    .replace(owner, "function ownerUid() { return 'demo-owner'; } // Local emulator identity only")
    .replace(tester, "function testUid() { return 'interday'; }")
    .replace(access, "function accessMode() { return 'teams'; }");
}
