# Season step profiling

- `node scripts/perf/year-one.cjs <outdir> [seed] [start.json.gz]` plays one athletic year (football
  FBS and FCS plus both basketball sports, autopilot) one calendar week per step. For every step it
  prints the time split by football step, basketball event and the engine's progress labels, saves
  the world before the step (`worlds/`), and writes a CPU profile for any step over a second
  (`profiles/`). Pass a saved world to replay from that week; `MAX_STEPS=n` stops after n steps and
  `NO_BUILD=1` skips recompiling.
- `node scripts/perf/profile-top.cjs <file.cpuprofile> [rows]`: self and total time by function.

Year 1 results, saved worlds and proposed fixes: project files, `performance/year-one/report.md`.
