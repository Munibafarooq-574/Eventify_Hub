jest.mock('@nestjs/schedule', () => ({ Cron: () => () => undefined }));
import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OptionalInvitationAuthGuard } from './planner.controller';

describe('Optional invitation authentication', () => {
  const guard = new OptionalInvitationAuthGuard();
  const context = (headers: Record<string, string>) => ({
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  } as unknown as ExecutionContext);
  afterEach(() => jest.restoreAllMocks());
  it('allows anonymous guests without invoking authentication', () => {
    const check = jest.spyOn(JwtAuthGuard.prototype, 'canActivate');
    expect(guard.canActivate(context({}))).toBe(true);
    expect(check).not.toHaveBeenCalled();
  });
  it('validates the organizer browser cookie via the existing JWT guard', () => {
    const check = jest.spyOn(JwtAuthGuard.prototype, 'canActivate').mockReturnValue(true);
    const headers = { cookie: 'other=x; wencia_planner_organizer=signed-token' };
    expect(guard.canActivate(context(headers))).toBe(true);
    expect(headers).toHaveProperty('authorization', 'Bearer signed-token');
    expect(check).toHaveBeenCalledTimes(1);
  });
  it('does not treat an invalid authenticated request as anonymous', () => {
    jest.spyOn(JwtAuthGuard.prototype, 'canActivate').mockImplementation(() => { throw new UnauthorizedException(); });
    expect(() => guard.canActivate(context({ cookie: 'wencia_planner_organizer=invalid' }))).toThrow(UnauthorizedException);
  });
  it('does not override an explicit Authorization header', () => {
    jest.spyOn(JwtAuthGuard.prototype, 'canActivate').mockReturnValue(true);
    const headers = { authorization: 'Bearer explicit', cookie: 'wencia_planner_organizer=other' };
    guard.canActivate(context(headers));
    expect(headers.authorization).toBe('Bearer explicit');
  });
});
