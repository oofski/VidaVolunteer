'use strict';
// Critical clinic flows, end to end through the same actions the screens use.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { openStore } = require('../src/main/db.js');
const { fakeSignature, fresh, REG, answers, setupAdmin } = require('./helpers.js');

const sign = (api, s, id, extra = {}) => api.call(s, 'visits:signConsent', { id, consent: { agree: true, signer_name: 'Firmante', signature: fakeSignature(), ...extra } });
const ok = (r) => { assert.equal(r.ok, true, r.error); return r.data; };

test('a full clinic day: three different patients all reach checkout, and the dashboard adds up', async () => {
  const { api } = fresh();
  const admin = await setupAdmin(api);
  ok(await api.call(admin, 'events:create', { name: 'Day', target_patients: 30 }));

  // 1) Adult, cleaning + restorative, through education.
  const a = ok(await api.call(admin, 'visits:checkIn', { registration: REG, medical: answers(), language: 'es' }));
  ok(await sign(api, admin, a.id));
  ok(await api.call(admin, 'visits:triage', { id: a.id, triage: { route_cleaning: true, route_restorative: true } }));
  ok(await api.call(admin, 'visits:education', { id: a.id, education: { topics: ['brushing'] } }));
  ok(await api.call(admin, 'visits:treatment', { id: a.id, station: 'restorative', data: { fillings: [{ tooth: 'P30', surfaces: ['O'] }] }, complete: true }));
  ok(await api.call(admin, 'visits:treatment', { id: a.id, station: 'cleaning', data: { procedures: { prophy: true } }, complete: true }));

  // 2) Child, cleaning only, skips education; guardian signs.
  const b = ok(await api.call(admin, 'visits:checkIn', { registration: { ...REG, first_name: 'Niño', dob: '01/06/2018', sex: 'male' }, medical: answers(), language: 'es' }));
  ok(await sign(api, admin, b.id, { relationship: 'mother' }));
  const bt = ok(await api.call(admin, 'visits:triage', { id: b.id, triage: { route_cleaning: true, skip_education: true } }));
  assert.equal(bt.status, 'waiting_treatment');
  ok(await api.call(admin, 'visits:treatment', { id: b.id, station: 'cleaning', data: { procedures: { prophy: true, fluoride: true } }, complete: true }));

  // 3) Exam only, skips education: straight to checkout.
  const c = ok(await api.call(admin, 'visits:checkIn', { registration: { ...REG, first_name: 'Rosa' }, medical: answers(), language: 'en' }));
  ok(await sign(api, admin, c.id));
  const ct = ok(await api.call(admin, 'visits:triage', { id: c.id, triage: { exam_only: true, skip_education: true } }));
  assert.equal(ct.status, 'ready_checkout');

  let d = ok(await api.call(admin, 'dashboard:get'));
  assert.deepEqual([d.today.checked_in, d.today.ready_checkout, d.today.checked_out], [3, 3, 0]);
  for (const v of [a, b, c]) ok(await api.call(admin, 'visits:checkout', { id: v.id, checkout: { aftercare: ['cleaning'] } }));
  d = ok(await api.call(admin, 'dashboard:get'));
  assert.equal(d.today.checked_out, 3);
  assert.equal(d.event_totals.seen, 3);
  assert.deepEqual(d.board.map(v => v.queue_number), [1, 2, 3]);
});

test('a patient not checked out stays visible on the stations the next day of the same clinic', async () => {
  const { api, store } = fresh();
  const admin = await setupAdmin(api);
  ok(await api.call(admin, 'events:create', { name: 'Two-day clinic' }));
  const old = ok(await api.call(admin, 'visits:checkIn', { registration: REG, medical: answers(), language: 'es' }));
  const done = ok(await api.call(admin, 'visits:checkIn', { registration: { ...REG, first_name: 'Luis', sex: 'male' }, medical: answers(), language: 'es' }));
  ok(await api.call(admin, 'visits:left', { id: done.id, reason: 'went home' }));
  // Move both visits to yesterday, as if the clinic day ended.
  store.db.prepare("UPDATE visits SET visit_date = date(visit_date, '-1 day')").run();

  const q = ok(await api.call(admin, 'queue:get', {}));
  assert.deepEqual(q.visits.map(v => v.id), [old.id], 'the unfinished patient is still in the queue; the closed one is not');
  assert.equal(q.visits[0].carried_over, true);
  const d = ok(await api.call(admin, 'dashboard:get'));
  assert.equal(d.today.waiting_triage, 1);
  assert.equal(d.today.carried_over, 1);
  assert.equal(d.today.checked_in, 0, 'nobody registered today yet');
  // Today's numbers start again from 1.
  const fresh1 = ok(await api.call(admin, 'visits:checkIn', { registration: { ...REG, first_name: 'Ana María' }, medical: answers(), language: 'es' }));
  assert.equal(fresh1.queue_number, 1);
});

test('finishing a clinic: warning count, check-in refused, records kept, and it can be re-opened', async () => {
  const { api } = fresh();
  const admin = await setupAdmin(api);
  const ev = ok(await api.call(admin, 'events:create', { name: 'Trip A' }));
  const v = ok(await api.call(admin, 'visits:checkIn', { registration: REG, medical: answers(), language: 'es' }));
  assert.equal(ok(await api.call(admin, 'events:list'))[0].in_clinic, 1);
  ok(await api.call(admin, 'events:finish', { id: ev.id }));
  const refused = await api.call(admin, 'visits:checkIn', { registration: { ...REG, first_name: 'X' }, medical: answers(), language: 'es' });
  assert.equal(refused.ok, false);
  assert.equal(ok(await api.call(admin, 'patients:search', { text: 'Ana' })).length, 1);
  assert.equal((await api.call(admin, 'events:setActive', { id: ev.id })).ok, false, 'a finished clinic must be re-opened first');
  ok(await api.call(admin, 'events:reopen', { id: ev.id }));
  ok(await api.call(admin, 'events:setActive', { id: ev.id }));
  assert.equal(ok(await api.call(admin, 'queue:get', {})).visits[0].id, v.id);
});

test('a returning patient on a later trip: same record, last history offered, follow-up visible, fresh consent', async () => {
  const { api } = fresh();
  const admin = await setupAdmin(api);
  const t1 = ok(await api.call(admin, 'events:create', { name: 'Trip 1', trip_code: 'GT-01' }));
  const v1 = ok(await api.call(admin, 'visits:checkIn', { registration: REG, medical: answers({ diabetes: 'yes' }), language: 'es' }));
  ok(await sign(api, admin, v1.id));
  ok(await api.call(admin, 'visits:triage', { id: v1.id, triage: { exam_only: true, skip_education: true } }));
  ok(await api.call(admin, 'visits:checkout', { id: v1.id, checkout: { follow_up: { needed: true, reason: 'Filling on 36' } } }));
  ok(await api.call(admin, 'events:finish', { id: t1.id }));
  ok(await api.call(admin, 'events:create', { name: 'Trip 2', trip_code: 'GT-02' }));

  const found = ok(await api.call(admin, 'patients:search', { text: 'lopez' }));
  assert.equal(found.length, 1);
  const rec = ok(await api.call(admin, 'patients:get', { id: found[0].id }));
  assert.equal(rec.last_medical.answers.diabetes, 'yes', 'last medical history is offered to pre-fill');
  assert.equal(rec.visits[0].checkout.follow_up.reason, 'Filling on 36');
  const v2 = ok(await api.call(admin, 'visits:checkIn', { patient_id: found[0].id, registration: REG, medical: rec.last_medical, language: 'es' }));
  assert.equal(v2.consent_signed, false);
  assert.equal(v2.previous_visits[0].checkout.follow_up.needed, true);
  assert.deepEqual(v2.flags, ['Diabetes']);
});

test('safety gates hold for every role: no care without consent, no admin actions for staff', async () => {
  const { api } = fresh();
  const admin = await setupAdmin(api);
  const ev = ok(await api.call(admin, 'events:create', { name: 'Trip' }));
  const st = ok(await api.call(admin, 'staff:add', { name: 'Vol', role: 'coordinator', pin: '2222' }));
  const vol = {};
  ok(await api.call(vol, 'auth:login', { id: st.id, pin: '2222' }));
  const v = ok(await api.call(vol, 'visits:checkIn', { registration: REG, medical: answers(), language: 'es' }));
  for (const [ch, args] of [['visits:triage', { triage: { route_cleaning: true } }], ['visits:treatment', { station: 'cleaning', data: {} }]]) {
    const r = await api.call(vol, ch, { id: v.id, ...args });
    assert.equal(r.ok, false, ch + ' must need consent');
  }
  for (const ch of ['events:finish', 'events:reopen', 'staff:add', 'visits:reopen', 'settings:update', 'audit:list', 'backup:create']) {
    const r = await api.call(vol, ch, { id: ev.id });
    assert.equal(r.ok, false, ch + ' must be admin only');
  }
  // Unknown actions are refused, never run.
  assert.equal((await api.call(vol, 'constructor', {})).ok, false);
  assert.equal((await api.call(vol, '__proto__', {})).ok, false);
});

test('a backup copy holds every visit and signature and opens as a working clinic database', async () => {
  const { api, store, dir } = fresh();
  const admin = await setupAdmin(api);
  ok(await api.call(admin, 'events:create', { name: 'Trip' }));
  const v = ok(await api.call(admin, 'visits:checkIn', { registration: REG, medical: answers(), language: 'es' }));
  ok(await sign(api, admin, v.id));
  const dest = path.join(dir, 'backup.db');
  store.backupTo(admin.user, dest);
  const copy = openStore(dest);
  const vv = copy.getVisit(null, v.id, { silent: true });
  assert.equal(vv.consent_signed, true);
  assert.match(vv.consent.signature, /^data:image\/png;base64,/);
  assert.equal(copy.searchPatients('ana').length, 1);
  copy.close();
});
