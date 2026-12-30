jest.mock('@nestjs/schedule', () => ({ Cron: () => () => undefined }));
import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OptionalInvitationAuthGuard } from './planner.controller';

describe('Optional invitation authentication', () => {
  const resolve = jest.fn();
  const guard = new OptionalInvitationAuthGuard({ resolve } as any);
  const context = (headers: Record<string, string>) => ({
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  } as unknown as ExecutionContext);
  afterEach(() => { jest.restoreAllMocks(); resolve.mockReset(); });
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
  it('resolves only the scoped cookie, without promoting it to a general bearer token', async () => {
    const check = jest.spyOn(JwtAuthGuard.prototype, 'canActivate');
    const req = { headers: { cookie: '__Secure-wencia_planner_browser=opaque; wencia_planner_organizer=legacy' } };
    resolve.mockResolvedValue({ id: 'owner', role: 'client' });
    const ctx = { switchToHttp: () => ({ getRequest: () => req }) } as unknown as ExecutionContext;
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(req).toHaveProperty('user', { id: 'owner', role: 'client' });
    expect(req.headers).not.toHaveProperty('authorization');
    expect(resolve).toHaveBeenCalledWith('opaque');
    expect(check).not.toHaveBeenCalled();
  });
  it('rejects an invalid scoped session instead of silently granting anonymous RSVP', async () => {
    resolve.mockRejectedValue(new UnauthorizedException());
    await expect(guard.canActivate(context({ cookie: '__Secure-wencia_planner_browser=invalid' }))).rejects.toThrow(UnauthorizedException);
  });
  it('does not override an explicit Authorization header', () => {
    jest.spyOn(JwtAuthGuard.prototype, 'canActivate').mockReturnValue(true);
    const headers = { authorization: 'Bearer explicit', cookie: 'wencia_planner_organizer=other' };
    guard.canActivate(context(headers));
    expect(headers.authorization).toBe('Bearer explicit');
  });
});
