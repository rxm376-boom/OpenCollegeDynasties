#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const repo = fileURLToPath(new URL('..', import.meta.url)),
  root = path.join(repo, 'docs/action-coverage');
const rules = JSON.parse(fs.readFileSync(path.join(root, 'rules.json'))),
  report = {
    scope: 'Data integrity and evidence traces only; no visual or gameplay confirmation.',
    sports: {},
  };
let checked = 0;
for (const sport of ['basketball', 'football']) {
  const source = JSON.parse(
      fs.readFileSync(path.join(repo, 'docs/animation-inventory', sport + '.json')),
    ),
    data = JSON.parse(fs.readFileSync(path.join(root, sport + '.json')));
  const byKey = new Map(source.clips.map((r) => [r.key, r])),
    byAction = new Map(data.actions.map((a) => [a.id, a]));
  assert.equal(byAction.size, rules[sport].length);
  for (const a of data.actions) {
    const rule = rules[sport].find((r) => r.id === a.id);
    assert(rule);
    assert(a.shortlist.length <= 5 && a.componentShortlist.length <= 3);
    const supported = new Map(a.candidatePool.map((c) => [c.key, c])),
      components = new Map(a.componentPool.map((c) => [c.key, c]));
    const groupSet = new Set();
    for (const c of [...supported.values(), ...components.values()]) {
      const r = byKey.get(c.key);
      assert(r && rule.roles.includes(r.role));
      assert.equal(c.exactGroup, r.exactMotion.group);
      assert(!groupSet.has(c.exactGroup), 'Pool duplicates/overlap');
      groupSet.add(c.exactGroup);
      assert(!/static rest pose|static arms.out rest pose/i.test(r.description.name));
      if (supported.has(c.key)) assert(c.tier !== 'component');
      else assert.equal(c.tier, 'component');
    }
    assert.equal(a.counts.supportedMotionGroups, supported.size);
    assert.equal(a.counts.componentOnlyMotionGroups, components.size);
    assert.equal(
      a.status,
      supported.size
        ? 'candidate-pool'
        : components.size
          ? 'component-pool-only'
          : 'no-matching-evidence',
    );
    function verify(c, pool) {
      assert(pool.has(c.key));
      const r = byKey.get(c.key);
      assert.equal(c.name, r.description.name);
      assert.equal(c.descriptionConfidence, r.description.confidence);
      assert.equal(c.file, r.file);
      assert.equal(c.clip, r.clip);
      assert.equal(c.durationSeconds, r.durationSeconds);
      assert.equal(c.exactGroup, r.exactMotion.group);
      assert.equal(c.observedProfile.travelM, r.measurements.horizontalTravel.pathLengthM);
      assert.equal(c.observedProfile.speedMps, r.measurements.horizontalTravel.meanSpeedMps);
      assert.equal(c.observedProfile.constant, r.constantSkeletalTracks);
      if (!rule.allowConstant) assert(!r.constantSkeletalTracks);
      for (const alias of c.matchingAliases)
        assert.equal(byKey.get(alias)?.exactMotion.group, c.exactGroup);
      assert.equal(c.matchedAliasCount, c.matchingAliases.length);
      for (const evidence of c.evidence) {
        const definition = rule.rules.find((x) => x.id === evidence.rule);
        assert(definition);
        assert.equal(evidence.facts.length, definition.all.length);
        for (const fact of evidence.facts) {
          if (fact.source === 'description') {
            assert.equal(fact.observed, r.description.name);
            assert(new RegExp(fact.pattern, 'i').test(r.description.name));
          }
          if (fact.source === 'bank') {
            assert.equal(fact.observed, r.library);
            assert(fact.requestedBanks.includes(r.library));
          }
          if (fact.source === 'event-name')
            for (const name of fact.observed) {
              assert(r.events.some((e) => e.name === name));
              assert(new RegExp(fact.pattern, 'i').test(name));
            }
          if (fact.source === 'measurement') {
            const value = c.observedProfile[fact.field];
            assert.equal(value, fact.observed);
            assert(Number.isFinite(value));
            assert(
              {
                gt: value > fact.threshold,
                gte: value >= fact.threshold,
                lt: value < fact.threshold,
                lte: value <= fact.threshold,
              }[fact.comparison],
            );
          }
        }
      }
      checked++;
    }
    for (const c of a.shortlist) verify(c, supported);
    for (const c of a.componentShortlist) verify(c, components);
    for (const v of a.requiredVariants) {
      assert(v.shortlist.length <= 3);
      assert.equal(v.status, v.candidateMotionGroups ? 'observed-support-only' : 'unconfirmed');
      if (
        /handed|takeoff|ball-contact|foot-kick|contact$|finish$|to-right-action|to-left-action/.test(
          v.id,
        )
      ) {
        assert.equal(v.status, 'unconfirmed');
        assert.equal(v.shortlist.length, 0);
      }
      for (const c of v.shortlist) verify(c, supported);
    }
  }
  assert.equal(data.summary.families, data.actions.length);
  assert.equal(
    data.summary.candidatePools,
    data.actions.filter((a) => a.status === 'candidate-pool').length,
  );
  if (sport === 'football')
    for (const id of [
      'snap.general',
      'handoff.general',
      'throw.general',
      'block.engage',
      'tackle.general',
    ])
      assert.equal(
        byAction.get(id).candidatePool.length,
        0,
        'Generic motion cannot establish this football action',
      );
  if (sport === 'basketball')
    for (const id of [
      'pass.chest',
      'pass.bounce',
      'pass.overhead',
      'rebound.general',
      'shot.layup',
    ])
      assert.equal(
        byAction.get(id).candidatePool.length,
        0,
        'Generic bank membership cannot establish this subtype',
      );
  report.sports[sport] = {
    families: data.actions.length,
    supportedFamilies: data.summary.candidatePools,
    componentOnlyFamilies: data.summary.componentOnlyPools,
    noMatchingEvidence: data.summary.noMatchingEvidence,
    allReferencesAndEvidenceChecked: true,
  };
}
report.checkedShortlistReferences = checked;
report.passed = true;
fs.writeFileSync(path.join(root, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
