export type FlashPlayer = {
  userId: string;
  username: string | null;
  displayName: string;
};
export type FlashProbability = {
  multiplierBps: number;
  probabilityBps: number;
};
export type FlashSettings = {
  version: number;
  enabled?: boolean;
  probabilities: FlashProbability[];
  restrictedPlayers: FlashPlayer[];
  updatedAt: string;
};
export type FlashOverview = {
  waitingPlayers: number;
  activeMatches: number;
  finishedMatches: number;
  cancelledMatches: number;
  settledMatches: number;
  stakes: {
    entryFeeMinor: number;
    waitingPlayers: number;
    activeMatches: number;
  }[];
  financials: {
    entryTotalMinor: string;
    prizeMinor: string;
    commissionMinor: string;
    payoutMinor: string;
    netPlatformMinor: string;
  } | null;
  scope?: { companyId: string | null; environment: "sandbox" | "production" };
};
export type FlashAdminData = {
  settings: FlashSettings;
  overview: FlashOverview;
  stakesMinor: number[];
  commissionBps: number;
};
export type FlashSaveBody = {
  expectedVersion: number;
  probabilities: FlashProbability[];
  restrictedUserIds: string[];
};

export type FlashAvailabilityBody = {
  enabled: boolean;
  expectedVersion: number;
};

export type FlashHistoryPlayer = Omit<FlashPlayer, "displayName"> & {
  displayName: string | null;
};
export type FlashHistoryMatch = {
  matchId: string;
  createdAt: string;
  closedAt: string | null;
  status: "active" | "finished" | "cancelled";
  potStatus: "funded" | "settled" | "refunded";
  players: FlashHistoryPlayer[];
  entryFeeMinor: string;
  multiplierBps: number | null;
  prizeMinor: string | null;
  winnerUserId: string | null;
  payoutMinor: string | null;
};
export type FlashHistoryData = {
  scope: { companyId: string | null; environment: "sandbox" | "production" };
  limit: number;
  total: string;
  nextCursor: string | null;
  matches: FlashHistoryMatch[];
  stats: {
    totalDraws: string;
    unknownDraws: string;
    byMultiplier: { multiplierBps: number; appearances: string }[];
  };
};
