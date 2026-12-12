import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rulesContent = fs.readFileSync(new URL('./firestore.rules', import.meta.url), 'utf8');

test('firestore.rules includes rules_version 2 and default deny catch-all', () => {
  assert.match(rulesContent, /rules_version\s*=\s*'2';/);
  assert.match(rulesContent, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('firestore.rules enforces email verification, id validation, and strict keys', () => {
  assert.match(rulesContent, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesContent, /isValidId\(/);
  assert.match(rulesContent, /hasOnly\(/);
  assert.match(rulesContent, /request\.time/);
});

test('firestore.rules restricts list queries on users and cloudBackups', () => {
  assert.doesNotMatch(rulesContent, /allow list:\s*if isSignedIn\(\);/);
  assert.match(rulesContent, /allow list: if isVerified\(\) && \(resource\.data\.ownerId == request\.auth\.uid \|\| isAdmin\(\)\)/);
});
