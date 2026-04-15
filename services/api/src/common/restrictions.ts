export type UserRestrictionFields = {
  accountBlocked: boolean;
  accountBlockedUntil: Date | null;
  accountBlockedReason: string | null;
  boardBlocked: boolean;
  boardBlockedUntil: Date | null;
  boardBlockedReason: string | null;
  submissionBlocked: boolean;
  submissionBlockedUntil: Date | null;
  submissionBlockedReason: string | null;
};

export type RestrictionScope = 'account' | 'board' | 'submission';

export function isRestrictionActive(
  blocked: boolean,
  until: Date | null | undefined,
  now: Date = new Date(),
) {
  return blocked && (!until || until.getTime() > now.getTime());
}

export function getRestrictionSnapshot(
  user: UserRestrictionFields,
  scope: RestrictionScope,
  now: Date = new Date(),
) {
  const blocked = getBlockedFlag(user, scope);
  const until = getBlockedUntil(user, scope);
  const reason = getBlockedReason(user, scope);

  return {
    active: isRestrictionActive(blocked, until, now),
    blocked,
    until,
    reason,
  };
}

export function getRestrictionErrorMessage(
  scope: RestrictionScope,
  reason: string | null | undefined,
  until: Date | null | undefined,
) {
  const base =
    scope === 'account'
      ? 'This account is suspended.'
      : scope === 'board'
        ? 'Board activity is suspended for this account.'
        : 'Submitting solutions is suspended for this account.';

  const detailParts = [
    reason?.trim() ? `Reason: ${reason.trim()}` : null,
    until ? `Until: ${until.toISOString()}` : null,
  ].filter(Boolean);

  if (detailParts.length === 0) {
    return base;
  }

  return `${base} ${detailParts.join(' ')}`;
}

function getBlockedFlag(user: UserRestrictionFields, scope: RestrictionScope) {
  if (scope === 'account') return user.accountBlocked;
  if (scope === 'board') return user.boardBlocked;
  return user.submissionBlocked;
}

function getBlockedUntil(user: UserRestrictionFields, scope: RestrictionScope) {
  if (scope === 'account') return user.accountBlockedUntil;
  if (scope === 'board') return user.boardBlockedUntil;
  return user.submissionBlockedUntil;
}

function getBlockedReason(user: UserRestrictionFields, scope: RestrictionScope) {
  if (scope === 'account') return user.accountBlockedReason;
  if (scope === 'board') return user.boardBlockedReason;
  return user.submissionBlockedReason;
}
