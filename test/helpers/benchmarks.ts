// The benchmark models live in the KKSS-Examples repository, not here. The opt-in
// live tests read them from KKSS_EXAMPLES_DIR, or a checkout beside this one.
import * as path from 'node:path';

export const benchmarkFolder = (name: string) =>
  path.join(process.env.KKSS_EXAMPLES_DIR ?? path.join(__dirname, '../../../KKSS-Examples'), 'benchmarks', name);
