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
