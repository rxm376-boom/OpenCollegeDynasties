// The football tests share the one engine build (tests/dynasty-build.cjs).
const path = require('node:path');
const build = () => {
  const dir = require('../tests/dynasty-build.cjs')();
  const load = (file) => require(path.resolve(dir, file));
  return {
    E: load('engine.js'),
    F: load('football.js'),
    S: load('statistics.js'),
    SG: load('schemes.js'),
    load,
  };
};
module.exports = build;
