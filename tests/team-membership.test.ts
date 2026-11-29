import test from 'node:test';
import assert from 'node:assert/strict';
import { assignedToPosition, canFillTeamPosition } from '../src/lib/team-membership';

test('owner can fill either team position without changing the account role', () => {
  const owner = { role: 'OWNER' as const, active: true };
  assert.equal(canFillTeamPosition(owner, 'COMMUNICATION'), true);
  assert.equal(canFillTeamPosition(owner, 'EXECUTION'), true);
  assert.equal(canFillTeamPosition({ ...owner, active: false }, 'EXECUTION'), false);
});

test('communication and execution accounts keep their respective position', () => {
  assert.equal(canFillTeamPosition({ role: 'COMMUNICATION', active: true }, 'COMMUNICATION'), true);
  assert.equal(canFillTeamPosition({ role: 'COMMUNICATION', active: true }, 'EXECUTION'), false);
  assert.equal(canFillTeamPosition({ role: 'EXECUTION', active: true }, 'EXECUTION'), true);
  assert.equal(canFillTeamPosition({ role: 'EXECUTION', active: true }, 'COMMUNICATION'), false);
  assert.equal(canFillTeamPosition({ role: 'MANAGER', active: true }, 'EXECUTION'), false);
});

test('operational action requires the actual assignee even for the owner', () => {
  assert.equal(assignedToPosition({ id: 'owner', role: 'OWNER' }, 'owner', 'EXECUTION'), true);
  assert.equal(assignedToPosition({ id: 'owner', role: 'OWNER' }, 'someone-else', 'EXECUTION'), false);
  assert.equal(assignedToPosition({ id: 'executor', role: 'EXECUTION' }, 'executor', 'COMMUNICATION'), false);
  assert.equal(assignedToPosition({ id: 'manager', role: 'MANAGER' }, 'manager', 'EXECUTION'), false);
});
