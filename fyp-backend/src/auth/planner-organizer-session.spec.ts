jest.mock('bcrypt', () => ({ hash: jest.fn(), compare: jest.fn() }));
jest.mock('src/file-upload/file-upload.service', () => ({ FileUploadService: class {} }));
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { UnauthorizedException } from '@nestjs/common';
import { GUARDS_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from './jwt-auth.guard';

describe('Planner organizer authentication compatibility', () => {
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
  it('does not register the retired browser login or sign-out routes', () => {
    const prototype = AuthController.prototype;
    const paths = Object.getOwnPropertyNames(prototype)
      .filter(name => name !== 'constructor')
      .flatMap(name => {
        const method = Object.getOwnPropertyDescriptor(prototype, name)?.value;
        return typeof method === 'function'
          ? [Reflect.getMetadata(PATH_METADATA, method)].flat()
          : [];
      });
    expect(paths).not.toContain('planner-organizer-session');
    expect(paths).not.toContain('planner-organizer-signout');
    expect(paths).toContain('login');
    expect(paths).toContain('session');
  });

  it('keeps normal app login and the authenticated session endpoint available', async () => {
    const login = jest.fn(async () => ({ token: 'signed-token' }));
    const controller = new AuthController({ login } as unknown as AuthService);
    expect(await controller.login(credentials)).toEqual({ token: 'signed-token' });
    expect(login).toHaveBeenCalledWith(credentials);
    expect(Reflect.getMetadata(GUARDS_METADATA, AuthController.prototype.getSession))
      .toContain(JwtAuthGuard);
    expect(controller.getSession({ user: { id: 'owner', role: 'organizer' } }))
      .toEqual({ id: 'owner', role: 'organizer' });
  });
});
