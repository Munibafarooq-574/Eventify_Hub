import { ConfigService } from '@nestjs/config';
import { Types } from 'mongoose';
import * as bcrypt from 'bcrypt';
import { AuthService } from '../auth/auth.service';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { AdminService } from './admin.service';

describe('Client account access', () => {
  const id = new Types.ObjectId().toString();
  const adminId = new Types.ObjectId().toString();

  it('requires a reason and updates only an Organizer, incrementing the session version', async () => {
    const findOneAndUpdate = jest.fn(() => ({
      select: () => ({ lean: async () => ({ clientAccessStatus: 'BLOCKED' }) }),
    }));
    const service: AdminService = Object.assign(Object.create(AdminService.prototype), {
      userModel: { findOneAndUpdate },
    });
    await expect(service.setClientAccess(id, 'BLOCKED', ' ', adminId)).rejects.toMatchObject({ status: 400 });
    expect(findOneAndUpdate).not.toHaveBeenCalled();
    await expect(service.setClientAccess(id, 'BLOCKED', ' Abuse reported ', adminId)).resolves.toEqual({ status: 'BLOCKED' });
    expect(findOneAndUpdate).toHaveBeenCalledWith(
      { _id: id, role: 'Organizer', clientAccessStatus: { $ne: 'BLOCKED' } },
      { $set: expect.objectContaining({ clientAccessStatus: 'BLOCKED', clientBlockReason: 'Abuse reported', clientBlockedBy: adminId }), $inc: { clientSessionVersion: 1 } },
      { new: true },
    );
  });

  it('requires valid credentials before returning the block reason and issues no token', async () => {
    const password = await bcrypt.hash('valid-password', 4);
    const sign = jest.fn();
    const auth: AuthService = Object.assign(Object.create(AuthService.prototype), {
      userModel: { findOne: () => ({ select: async () => ({ password, clientAccessStatus: 'BLOCKED', clientBlockReason: 'Abuse reported' }) }) },
      jwtService: { sign },
    });
    await expect(auth.login({ email: 'client@example.test', password: 'wrong' })).rejects.toMatchObject({ status: 401 });
    await expect(auth.login({ email: 'client@example.test', password: 'valid-password' })).rejects.toMatchObject({
      status: 403, response: { code: 'CLIENT_ACCOUNT_BLOCKED', message: 'Your account is blocked. Reason: Abuse reported' },
    });
    expect(sign).not.toHaveBeenCalled();
  });

  it('rejects blocked sessions and continues to reject old tokens after unblocking', async () => {
    const user = { _id: id, role: 'Organizer', clientAccessStatus: 'BLOCKED', clientSessionVersion: 1 };
    const model = { findById: () => ({ select: () => ({ lean: async () => user }) }) };
    const strategy = new JwtStrategy(new ConfigService({ JWT_SECRET: 'test-only-secret' }), model as any);
    await expect(strategy.validate({ id })).rejects.toMatchObject({ status: 403 });
    user.clientAccessStatus = 'ACTIVE';
    await expect(strategy.validate({ id })).rejects.toMatchObject({ status: 401 });
    await expect(strategy.validate({ id, clientSessionVersion: 1 })).resolves.toMatchObject({ id, role: 'Organizer' });
  });
});
