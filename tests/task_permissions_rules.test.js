const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../config/db');
const { _perm } = require('../controllers/tasksController');

const admin = { id: 1, role: 'admin' };
const mgr = { id: 2, role: 'manager' };
const owner = { id: 3, role: 'employee' };
const creator = { id: 4, role: 'employee' };

test('Edit: only the task owner (person in charge) or admin', () => {
  const t = { assigned_to: 3, created_by: 4 };
  assert.equal(_perm.canEditTask(t, owner), true);
  assert.equal(_perm.canEditTask(t, creator), false);
  assert.equal(_perm.canEditTask(t, mgr), false);
  assert.equal(_perm.canEditTask(t, admin), true);
});
test('Unassigned task is owned by its creator', () => {
  const t = { assigned_to: null, created_by: 4 };
  assert.equal(_perm.canEditTask(t, creator), true);
  assert.equal(_perm.canEditTask(t, owner), false);
});
test('Delete: only the creator or admin (not owner, not manager)', () => {
  const t = { assigned_to: 3, created_by: 4 };
  assert.equal(_perm.canDeleteTask(t, creator), true);
  assert.equal(_perm.canDeleteTask(t, owner), false);
  assert.equal(_perm.canDeleteTask(t, mgr), false);
  assert.equal(_perm.canDeleteTask(t, admin), true);
});
test('Tasks without a status are shown in the first status (kanban never hides them)', async () => {
  const orig = db.query;
  db.query = async () => ({ rows: [{ id: 8, name: 'To Do', color: '#64748b', can_make_deal: false }] });
  try {
    const rows = await _perm.applyDefaultStatus([{ id: 1, status_id: null }, { id: 2, status_id: 14 }], 'T');
    assert.equal(rows[0].status_id, 8);
    assert.equal(rows[0].status_name, 'To Do');
    assert.equal(rows[1].status_id, 14);
  } finally { db.query = orig; }
});
