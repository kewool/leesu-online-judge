import { Prisma } from '@prisma/client';

type TierFamily =
  | 'Bronze'
  | 'Silver'
  | 'Gold'
  | 'Platinum'
  | 'Diamond'
  | 'Mithril'
  | 'Astra'
  | 'Paragon'
  | 'Zenith';

type ProblemTierDefinition = {
  family: TierFamily;
  label: string;
  minDifficulty: number;
  baseScore: number;
};

type UserTierDefinition = {
  label: TierFamily;
  minScore: number;
};

export const RANKED_PROBLEM_LIMIT = 100;
export const RANK_WEIGHT_EXPONENT = -0.35;

const problemTierDefinitions: ProblemTierDefinition[] = [
  { family: 'Bronze', label: 'Bronze 5', minDifficulty: 0, baseScore: 100 },
  { family: 'Bronze', label: 'Bronze 4', minDifficulty: 1, baseScore: 120 },
  { family: 'Bronze', label: 'Bronze 3', minDifficulty: 2, baseScore: 140 },
  { family: 'Bronze', label: 'Bronze 2', minDifficulty: 3, baseScore: 160 },
  { family: 'Bronze', label: 'Bronze 1', minDifficulty: 4, baseScore: 180 },
  { family: 'Silver', label: 'Silver 5', minDifficulty: 5, baseScore: 210 },
  { family: 'Silver', label: 'Silver 4', minDifficulty: 6, baseScore: 240 },
  { family: 'Silver', label: 'Silver 3', minDifficulty: 7, baseScore: 270 },
  { family: 'Silver', label: 'Silver 2', minDifficulty: 8, baseScore: 300 },
  { family: 'Silver', label: 'Silver 1', minDifficulty: 9, baseScore: 340 },
  { family: 'Gold', label: 'Gold 5', minDifficulty: 10, baseScore: 380 },
  { family: 'Gold', label: 'Gold 4', minDifficulty: 11, baseScore: 430 },
  { family: 'Gold', label: 'Gold 3', minDifficulty: 12, baseScore: 480 },
  { family: 'Gold', label: 'Gold 2', minDifficulty: 13, baseScore: 540 },
  { family: 'Gold', label: 'Gold 1', minDifficulty: 14, baseScore: 600 },
  { family: 'Platinum', label: 'Platinum 5', minDifficulty: 15, baseScore: 670 },
  { family: 'Platinum', label: 'Platinum 4', minDifficulty: 16, baseScore: 750 },
  { family: 'Platinum', label: 'Platinum 3', minDifficulty: 17, baseScore: 840 },
  { family: 'Platinum', label: 'Platinum 2', minDifficulty: 18, baseScore: 940 },
  { family: 'Platinum', label: 'Platinum 1', minDifficulty: 19, baseScore: 1050 },
  { family: 'Diamond', label: 'Diamond 5', minDifficulty: 20, baseScore: 1170 },
  { family: 'Diamond', label: 'Diamond 4', minDifficulty: 21, baseScore: 1300 },
  { family: 'Diamond', label: 'Diamond 3', minDifficulty: 22, baseScore: 1440 },
  { family: 'Diamond', label: 'Diamond 2', minDifficulty: 23, baseScore: 1590 },
  { family: 'Diamond', label: 'Diamond 1', minDifficulty: 24, baseScore: 1750 },
  { family: 'Mithril', label: 'Mithril', minDifficulty: 25, baseScore: 1920 },
  { family: 'Astra', label: 'Astra', minDifficulty: 26, baseScore: 2110 },
  { family: 'Paragon', label: 'Paragon', minDifficulty: 27, baseScore: 2320 },
  { family: 'Zenith', label: 'Zenith', minDifficulty: 28, baseScore: 2550 },
];

const userTierDefinitions: UserTierDefinition[] = [
  { label: 'Zenith', minScore: 21000 },
  { label: 'Paragon', minScore: 14000 },
  { label: 'Astra', minScore: 8800 },
  { label: 'Mithril', minScore: 5200 },
  { label: 'Diamond', minScore: 2800 },
  { label: 'Platinum', minScore: 1400 },
  { label: 'Gold', minScore: 600 },
  { label: 'Silver', minScore: 200 },
  { label: 'Bronze', minScore: 0 },
];

const duelTierDefinitions: UserTierDefinition[] = [
  { label: 'Zenith', minScore: 3300 },
  { label: 'Paragon', minScore: 2800 },
  { label: 'Astra', minScore: 2400 },
  { label: 'Mithril', minScore: 2100 },
  { label: 'Diamond', minScore: 1800 },
  { label: 'Platinum', minScore: 1500 },
  { label: 'Gold', minScore: 1300 },
  { label: 'Silver', minScore: 1100 },
  { label: 'Bronze', minScore: 0 },
];

export function getProblemScoring(difficulty?: number | null) {
  const normalizedDifficulty = normalizeDifficulty(difficulty);
  if (normalizedDifficulty === null) {
    return {
      normalizedDifficulty: null,
      problemTier: null,
      problemTierGroup: null,
      problemScore: null,
    };
  }

  const profile = problemTierDefinitions[normalizedDifficulty];

  return {
    normalizedDifficulty,
    problemTier: profile.label,
    problemTierGroup: profile.family,
    problemScore: profile.baseScore,
  };
}

export function getUserTier(score?: number | null): TierFamily {
  const normalizedScore = Math.max(0, Math.trunc(score ?? 0));
  return (
    userTierDefinitions.find((tier) => normalizedScore >= tier.minScore)?.label ??
    'Bronze'
  );
}

export function getDuelTier(rating?: number | null): TierFamily {
  const normalizedRating = Math.max(0, Math.trunc(rating ?? 0));
  return (
    duelTierDefinitions.find((tier) => normalizedRating >= tier.minScore)?.label ??
    'Bronze'
  );
}

export function buildProblemScoreCase(columnExpression: string) {
  const cases = [...problemTierDefinitions]
    .reverse()
    .map(
      (tier) =>
        `WHEN ${columnExpression} >= ${tier.minDifficulty} THEN ${tier.baseScore}`,
    )
    .join(' ');

  return Prisma.raw(`CASE WHEN ${columnExpression} IS NULL THEN NULL ${cases} ELSE NULL END`);
}

function normalizeDifficulty(difficulty?: number | null) {
  if (difficulty === null || difficulty === undefined || !Number.isFinite(difficulty)) {
    return null;
  }

  const numericDifficulty = Number.isFinite(difficulty)
    ? Math.trunc(difficulty as number)
    : 0;

  if (numericDifficulty < 0) {
    return null;
  }

  return Math.min(
    Math.max(numericDifficulty, 0),
    problemTierDefinitions.length - 1,
  );
}
