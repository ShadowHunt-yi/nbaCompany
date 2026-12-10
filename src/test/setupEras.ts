import { beforeAll } from 'vitest';
import {
  ensureEraSnapshotLoaded,
  ensureHistoricalDraftClassesLoaded,
  PRESET_ERA_YEARS,
} from '@/data/eraSnapshotLoader';

// 在 Vitest 测试环境预热全量按需历史年代分包与 45 届历史选秀池，确保所有同步引擎测试无需修改签名即可直读真数据！
beforeAll(async () => {
  await Promise.all([
    ...PRESET_ERA_YEARS.map((y) => ensureEraSnapshotLoaded(y)),
    ensureHistoricalDraftClassesLoaded(),
  ]);
});
