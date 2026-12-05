const { test } = require('node:test');
const assert = require('node:assert/strict');
const out = require('./dynasty-build.cjs')();
const mail = require('../' + out + '/scheduling-invitations.js');

// A small basketball market lets these tests exercise mail delivery independently of season sim.
function market() {
  const conferences = Array.from({ length: 4 }, (_, i) => ({
    id: 'c' + i,
    short: 'C' + i,
    games: 8,
    teams: Array.from({ length: 5 }, (_, k) => 'School ' + i + k),
  }));
  const programs = Object.fromEntries(
    conferences.flatMap((c, i) => c.teams.map((t) => [t, { prestige: 90 - i * 12, fans: 60 }])),
  );
  return {
    year: 2026,
    user: 'School 00',
    seed: 'mail-test',
    sports: ['mbb'],
    hoops: {
      user: 'School 00',
      schools: [],
      mbb: { year: 2026, offseason: true, conferences, programs },
    },
  };
}

test('incoming offers keep their quoted terms, inbox decisions and expiry across saves', () => {
  let w = market();
  const inbox = () => mail.schedulingInvitations(w, 'mbb', w.user);
  const shown = inbox();
  assert.equal(shown.length, 3);
  assert.deepEqual(inbox(), shown);
  assert.equal(w.scheduleInvites, undefined);
  mail.deliverScheduleMail(w);
  assert.deepEqual(inbox(), shown);
  w.hoops.mbb.programs[shown[0].from].prestige = 25;
  w = JSON.parse(JSON.stringify(w));
  mail.deliverScheduleMail(w);
  assert.deepEqual(inbox(), shown);
  const answer = {
    type: 'scheduleInviteReply',
    sport: 'mbb',
    school: w.user,
    id: shown[0].id,
    decision: 'decline',
  };
  mail.handleScheduleInvitation(w, answer);
  assert.throws(
    () => mail.handleScheduleInvitation(w, { ...answer, decision: 'accept' }),
    /no longer open/,
  );
  w.hoops.mbb.year++;
  w.hoops.mbb.offseason = false;
  mail.deliverScheduleMail(w);
  assert.equal(w.scheduleInvites.length, 0);
  assert.equal(inbox().length, 0);
});

test('basketball opponents weigh guarantees, while a human opponent controls its own answer', () => {
  const w = market();
  const mailFromCpu = mail.schedulingInvitations(w, 'mbb', w.user).map((i) => i.from);
  const opponents = mail
    .scheduleOpponents(w, 'mbb', w.user)
    .filter((t) => !mailFromCpu.includes(t));
  const send = (opponent, guarantee) =>
    mail.handleScheduleInvitation(w, {
      type: 'scheduleInvite',
      sport: 'mbb',
      school: w.user,
      opponent,
      sites: ['home'],
      guarantees: [guarantee],
    });
  send(opponents[0], 0);
  send(opponents[1], mail.recommendedGuarantee(w, 'mbb', w.user, opponents[1]));
  w.league = { humans: [w.user, opponents[2]] };
  send(opponents[2], 100000);
  mail.resolveScheduleMail(w);
  const outgoing = w.scheduleInvites.filter((i) => i.from === w.user);
  assert.deepEqual(
    outgoing.map((i) => i.status),
    ['declined', 'accepted', 'pending'],
  );
  const reply = {
    type: 'scheduleInviteReply',
    sport: 'mbb',
    school: w.user,
    id: outgoing[2].id,
    decision: 'withdraw',
  };
  mail.handleScheduleInvitation(w, reply);
  assert.equal(outgoing[2].status, 'withdrawn');
  assert.throws(
    () => mail.handleScheduleInvitation(w, { ...reply, school: opponents[2] }),
    /manage/,
  );
});

test('a host declines a market-rate guarantee that its small arena cannot cover', () => {
  const w = market();
  const inbox = mail.schedulingInvitations(w, 'mbb', w.user);
  const host = mail
    .scheduleOpponents(w, 'mbb', w.user)
    .find((t) => !inbox.some((i) => i.from === t));
  const { startVenue } = require('../' + out + '/venue.js');
  w.hoops.schools.push({ name: host, venue: startVenue('basketball', 100, 25, host) });
  const guarantee = mail.recommendedGuarantee(w, 'mbb', host, w.user);
  mail.handleScheduleInvitation(w, {
    type: 'scheduleInvite',
    sport: 'mbb',
    school: w.user,
    opponent: host,
    sites: ['away'],
    guarantees: [guarantee],
  });
  mail.resolveScheduleMail(w);
  assert.equal(w.scheduleInvites.find((i) => i.from === w.user).status, 'declined');
});

test('football price distinguishes a Power Four home buy from a smaller FBS home buy', () => {
  const w = {
    conferences: [
      { tier: 'power', teams: ['Power'] },
      { tier: 'fbs', teams: ['Mid'] },
      { tier: 'fcs', teams: ['Visitor'] },
    ],
    schools: ['Power', 'Mid', 'Visitor'].map((name, i) => ({
      name,
      attributes: { appeal: 90 - i * 20 },
    })),
  };
  const big = mail.recommendedGuarantee(w, 'football', 'Power', 'Visitor');
  assert.ok(big >= 1_000_000 && big <= 1_250_000);
  assert.ok(mail.recommendedGuarantee(w, 'football', 'Mid', 'Visitor') < big);
});
