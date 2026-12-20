jest.mock('bcrypt', () => ({ hash: jest.fn(), compare: jest.fn() }));
jest.mock('src/file-upload/file-upload.service', () => ({ FileUploadService: class {} }));
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { UnauthorizedException } from '@nestjs/common';

describe('Planner organizer browser sign-in', () => {
  const credentials = { email: 'organizer@example.com', password: 'sample-password' };
  function fixture(user: any) {
    const service = Object.create(AuthService.prototype) as AuthService;
    const sign = jest.fn(() => 'jwt');
    Object.assign(service, {
      userModel: { findOne: () => ({ select: async () => user }) },
      jwtService: { sign },
    });
    return { service, sign };
  }

  it.each([{ role: 'client' }, { role: 'vendor', password: 'hash' }])(
    'rejects accounts without a password or organizer role (%j)', async user => {
      const { service, sign } = fixture(user);
      await expect(service.login(credentials, true)).rejects.toBeInstanceOf(UnauthorizedException);
      expect(sign).not.toHaveBeenCalled();
    },
  );
  it('rejects incorrect credentials', async () => {
    const { service, sign } = fixture({ role: 'organizer', password: 'hash' });
    (bcrypt.compare as jest.Mock).mockResolvedValue(false);
    await expect(service.login(credentials, true)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(sign).not.toHaveBeenCalled();
  });
  it('issues a verified password session via existing auth', async () => {
    const { service } = fixture({ role: 'organizer', password: 'hash', _id: 'owner' });
    (bcrypt.compare as jest.Mock).mockResolvedValue(true);
    const result = await service.login(credentials, true);
    expect(result.token).toBe('jwt');
    expect(result.user).not.toHaveProperty('password');
  });
  it('returns no token in browser JSON and sets a scoped secure cookie', async () => {
    const login = jest.fn(async () => ({ token: 'signed-token' }));
    const controller = new AuthController({ login } as unknown as AuthService);
    const response = { cookie: jest.fn(), clearCookie: jest.fn() };
    const result = await controller.plannerOrganizerSession(credentials, response as never);
    expect(login).toHaveBeenCalledWith(credentials, true);
    expect(result).toEqual({ signedIn: true });
    expect(response.cookie).toHaveBeenCalledWith('wencia_planner_organizer', 'signed-token',
      expect.objectContaining({ httpOnly: true, secure: true, sameSite: 'strict', path: '/event-planner/invitation' }));
    expect(controller.plannerOrganizerSignout(response as never)).toEqual({ signedIn: false });
    expect(response.clearCookie).toHaveBeenCalledWith('wencia_planner_organizer',
      expect.objectContaining({ path: '/event-planner/invitation' }));
  });
});
