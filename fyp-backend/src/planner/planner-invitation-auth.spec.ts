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
  it.each([
    'other=x; wencia_planner_organizer=signed-token',
    '__Secure-wencia_planner_browser=opaque',
    '__Secure-wencia_planner_browser=old; wencia_planner_organizer=old',
  ])('ignores retired browser session cookies: %s', cookie => {
    const check = jest.spyOn(JwtAuthGuard.prototype, 'canActivate');
    const headers = { cookie };
    expect(guard.canActivate(context(headers))).toBe(true);
    expect(headers).not.toHaveProperty('authorization');
    expect(check).not.toHaveBeenCalled();
  });
  it('does not treat an invalid explicit native request as anonymous', () => {
    jest.spyOn(JwtAuthGuard.prototype, 'canActivate').mockImplementation(() => { throw new UnauthorizedException(); });
    expect(() => guard.canActivate(context({ authorization: 'Bearer invalid' }))).toThrow(UnauthorizedException);
  });
  it('does not override an explicit Authorization header', () => {
    const check = jest.spyOn(JwtAuthGuard.prototype, 'canActivate').mockReturnValue(true);
    const headers = { authorization: 'Bearer explicit', cookie: 'wencia_planner_organizer=other' };
    guard.canActivate(context(headers));
    expect(headers.authorization).toBe('Bearer explicit');
    expect(check).toHaveBeenCalledTimes(1);
  });
});
