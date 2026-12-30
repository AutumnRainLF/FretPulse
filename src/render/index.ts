export interface HighwayRenderConfig {
  targetFps: number;
  lookaheadMs: number;
  stringCount: number;
}

export const DEFAULT_HIGHWAY_CONFIG: HighwayRenderConfig = {
  targetFps: 60,
  lookaheadMs: 2500,
  stringCount: 6,
};
