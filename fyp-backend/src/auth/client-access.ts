import { ForbiddenException } from '@nestjs/common';

export function assertClientAccess(user: { clientAccessStatus?: string; clientBlockReason?: string }) {
  if (user.clientAccessStatus === 'BLOCKED') {
    throw new ForbiddenException({
      code: 'CLIENT_ACCOUNT_BLOCKED',
      message: user.clientBlockReason
        ? `Your account is blocked. Reason: ${user.clientBlockReason}`
        : 'Your account is blocked.',
    });
  }
}
