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
  label: string;
  family: TierFamily;
  minScore: number;
};

type DuelTierDefinition = {
  label: TierFamily;
  minScore: number;
};

export const RANKED_PROBLEM_LIMIT = 100;
export const RANK_WEIGHT_EXPONENT = -0.35;
export const HARD_PROBLEM_MIN_DIFFICULTY = 10;

const problemTierDefinitions: ProblemTierDefinition[] = [
  { family: 'Bronze', label: 'Bronze 5', minDifficulty: 0, baseScore: 35 },
  { family: 'Bronze', label: 'Bronze 4', minDifficulty: 1, baseScore: 45 },
  { family: 'Bronze', label: 'Bronze 3', minDifficulty: 2, baseScore: 55 },
  { family: 'Bronze', label: 'Bronze 2', minDifficulty: 3, baseScore: 65 },
  { family: 'Bronze', label: 'Bronze 1', minDifficulty: 4, baseScore: 75 },
  { family: 'Silver', label: 'Silver 5', minDifficulty: 5, baseScore: 80 },
  { family: 'Silver', label: 'Silver 4', minDifficulty: 6, baseScore: 90 },
  { family: 'Silver', label: 'Silver 3', minDifficulty: 7, baseScore: 100 },
  { family: 'Silver', label: 'Silver 2', minDifficulty: 8, baseScore: 110 },
  { family: 'Silver', label: 'Silver 1', minDifficulty: 9, baseScore: 120 },
  { family: 'Gold', label: 'Gold 5', minDifficulty: 10, baseScore: 350 },
  { family: 'Gold', label: 'Gold 4', minDifficulty: 11, baseScore: 400 },
  { family: 'Gold', label: 'Gold 3', minDifficulty: 12, baseScore: 450 },
  { family: 'Gold', label: 'Gold 2', minDifficulty: 13, baseScore: 500 },
  { family: 'Gold', label: 'Gold 1', minDifficulty: 14, baseScore: 570 },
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
  { label: 'Zenith', family: 'Zenith', minScore: 51100 },
  { label: 'Paragon', family: 'Paragon', minScore: 46600 },
  { label: 'Astra', family: 'Astra', minScore: 42400 },
  { label: 'Mithril', family: 'Mithril', minScore: 38500 },
  { label: 'Diamond 1', family: 'Diamond', minScore: 34900 },
  { label: 'Diamond 2', family: 'Diamond', minScore: 31500 },
  { label: 'Diamond 3', family: 'Diamond', minScore: 28300 },
  { label: 'Diamond 4', family: 'Diamond', minScore: 25300 },
  { label: 'Diamond 5', family: 'Diamond', minScore: 22500 },
  { label: 'Platinum 1', family: 'Platinum', minScore: 19900 },
  { label: 'Platinum 2', family: 'Platinum', minScore: 17500 },
  { label: 'Platinum 3', family: 'Platinum', minScore: 15300 },
  { label: 'Platinum 4', family: 'Platinum', minScore: 13300 },
  { label: 'Platinum 5', family: 'Platinum', minScore: 11500 },
  { label: 'Gold 1', family: 'Gold', minScore: 9900 },
  { label: 'Gold 2', family: 'Gold', minScore: 8450 },
  { label: 'Gold 3', family: 'Gold', minScore: 7150 },
  { label: 'Gold 4', family: 'Gold', minScore: 6000 },
  { label: 'Gold 5', family: 'Gold', minScore: 5000 },
  { label: 'Silver 1', family: 'Silver', minScore: 4100 },
  { label: 'Silver 2', family: 'Silver', minScore: 3300 },
  { label: 'Silver 3', family: 'Silver', minScore: 2600 },
  { label: 'Silver 4', family: 'Silver', minScore: 2000 },
  { label: 'Silver 5', family: 'Silver', minScore: 1500 },
  { label: 'Bronze 1', family: 'Bronze', minScore: 1100 },
  { label: 'Bronze 2', family: 'Bronze', minScore: 800 },
  { label: 'Bronze 3', family: 'Bronze', minScore: 500 },
  { label: 'Bronze 4', family: 'Bronze', minScore: 300 },
  { label: 'Bronze 5', family: 'Bronze', minScore: 0 },
];

const duelTierDefinitions: DuelTierDefinition[] = [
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

const DIFFICULTY_VOTE_FAMILY_OFFSET = 3;

const tierFamilyOrder: TierFamily[] = [
  'Bronze',
  'Silver',
  'Gold',
  'Platinum',
  'Diamond',
  'Mithril',
  'Astra',
  'Paragon',
  'Zenith',
];

const tierFamilyMaxIndex: Record<TierFamily, number> = {
  Bronze: 4,
  Silver: 9,
  Gold: 14,
  Platinum: 19,
  Diamond: 24,
  Mithril: 25,
  Astra: 26,
  Paragon: 27,
  Zenith: 28,
};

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

export function getUserTier(score?: number | null): string {
  return getUserTierMeta(score).label;
}

export function getUserTierFamily(score?: number | null): TierFamily {
  return getUserTierMeta(score).family;
}

export function getDuelTier(rating?: number | null): TierFamily {
  const normalizedRating = Math.max(0, Math.trunc(rating ?? 0));
  return (
    duelTierDefinitions.find((tier) => normalizedRating >= tier.minScore)?.label ??
    'Bronze'
  );
}

export function getDifficultyVoteLimit(score?: number | null) {
  const userTier = getUserTierMeta(score);
  const userTierFamilyIndex = Math.max(
    0,
    tierFamilyOrder.findIndex((family) => family === userTier.family),
  );
  const maxFamily =
    tierFamilyOrder[
      Math.min(
        tierFamilyOrder.length - 1,
        userTierFamilyIndex + DIFFICULTY_VOTE_FAMILY_OFFSET,
      )
    ];
  const maxTierIndex = tierFamilyMaxIndex[maxFamily];

  return {
    userTier: userTier.label,
    userTierFamily: userTier.family,
    maxTierIndex,
    maxTierLabel: problemTierDefinitions[maxTierIndex].label,
  };
}

export function getProblemTierMeta(index: number) {
  const normalizedIndex = Math.max(
    0,
    Math.min(Math.trunc(index), problemTierDefinitions.length - 1),
  );
  return problemTierDefinitions[normalizedIndex];
}

export function getProblemTierScale() {
  return problemTierDefinitions.map((tier, index) => ({
    index,
    family: tier.family,
    label: tier.label,
  }));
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

function getUserTierMeta(score?: number | null) {
  const normalizedScore = Math.max(0, Math.trunc(score ?? 0));
  return (
    userTierDefinitions.find((tier) => normalizedScore >= tier.minScore) ?? {
      label: 'Bronze 5',
      family: 'Bronze' as const,
      minScore: 0,
    }
  );
}
