import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { Model, Schema } from 'mongoose';
import { User } from '../schemas/user.schema';
import { assertClientAccess } from '../auth/client-access';

export const browserCookie = '__Secure-wencia_planner_browser';
export const browserCookieOptions = { httpOnly: true, secure: true, sameSite: 'lax' as const, path: '/event-planner/invitation' };
export const browserSessionModel = 'PlannerBrowserConnection';

type Identity = { id: string; role: string };
type Connection = {
  kind: 'ticket' | 'session'; secretHash: string; proofHash?: string;
  ownerId: string; sessionVersion: number; invitationKey?: string;
  attemptsLeft?: number; expiresAt: Date; sessionExpiresAt: Date;
};

export const browserSessionSchema = new Schema<Connection>({
  kind: { type: String, required: true, enum: ['ticket', 'session'] },
  secretHash: { type: String, required: true, unique: true },
  proofHash: String,
  ownerId: { type: String, required: true },
  sessionVersion: { type: Number, required: true },
  invitationKey: String,
  attemptsLeft: Number,
  expiresAt: { type: Date, required: true, expires: 0 },
  sessionExpiresAt: { type: Date, required: true },
}, { versionKey: false });

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const secret = () => randomBytes(32).toString('base64url');
const validSecret = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
const organizerRole = (role: string) => ['client', 'organizer'].includes(role?.toLowerCase());
const expired = () => new UnauthorizedException({ code: 'BROWSER_SESSION_EXPIRED', message: 'Browser connection expired. Reconnect from WEncia.' });
const invalidTicket = () => new UnauthorizedException('Incorrect or expired connection code. Try again or reconnect from WEncia.');

export function readBrowserCookie(header: unknown): string | undefined {
  if (typeof header !== 'string') return;
  return header.split(';').map(value => value.trim()).find(value => value.startsWith(browserCookie + '='))?.slice(browserCookie.length + 1);
}

@Injectable()
export class PlannerBrowserSessionService {
  constructor(
    @InjectModel(browserSessionModel) private readonly connections: Model<Connection>,
    @InjectModel(User.name) private readonly users: Model<User>,
    private readonly config: ConfigService,
  ) {}

  private async identity(ownerId: string, version: number): Promise<Identity> {
    const user = await this.users.findById(ownerId).select('_id role clientAccessStatus clientSessionVersion +clientBlockReason').lean();
    if (!user || !organizerRole(user.role) || (user.clientSessionVersion ?? 0) !== version) throw expired();
    try { assertClientAccess(user); } catch { throw expired(); }
    return { id: String(user._id), role: user.role };
  }

  // Invoked only after the existing authenticated planner ownership check.
  async issue(owner: Identity, authorization: unknown, invitationKey: string) {
    if (!organizerRole(owner.role)) throw new ForbiddenException('Only organizers can connect a browser.');
    let claims: { id?: string; exp?: number; clientSessionVersion?: number };
    try {
      const jwtSecret = this.config.get<string>('JWT_SECRET');
      if (!jwtSecret || typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) throw expired();
      claims = new JwtService().verify(authorization.slice(7), { secret: jwtSecret, algorithms: ['HS256'] });
    } catch { throw expired(); }
    const now = Date.now();
    if (claims.id !== owner.id || !Number.isFinite(claims.exp) || claims.exp! * 1000 <= now) throw expired();
    const version = claims.clientSessionVersion ?? 0;
    await this.identity(owner.id, version);
    const ticket = secret(), pin = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const sessionExpiresAt = new Date(Math.min(claims.exp! * 1000, now + 24 * 60 * 60 * 1000));
    await this.connections.create({
      kind: 'ticket', secretHash: hash(ticket), proofHash: hash(ticket + ':' + pin), ownerId: owner.id,
      sessionVersion: version, invitationKey, attemptsLeft: 5,
      expiresAt: new Date(Math.min(now + 5 * 60 * 1000, sessionExpiresAt.getTime())), sessionExpiresAt,
    });
    return { ticket, pin };
  }

  async redeem(ticket: unknown, pin: unknown) {
    if (!validSecret(ticket) || typeof pin !== 'string' || !/^\d{6}$/.test(pin)) throw invalidTicket();
    const filter = { kind: 'ticket', secretHash: hash(ticket), expiresAt: { $gt: new Date() }, attemptsLeft: { $gt: 0 } };
    const proofHash = hash(ticket + ':' + pin);
    const record = await this.connections.findOne({ ...filter, proofHash }).lean();
    if (!record) {
      // Concurrent incorrect guesses cannot bypass this atomic attempt limit.
      await this.connections.updateOne({ ...filter, proofHash: { $ne: proofHash } }, { $inc: { attemptsLeft: -1 } });
      throw invalidTicket();
    }
    await this.identity(record.ownerId, record.sessionVersion);
    if (!record.invitationKey || record.sessionExpiresAt.getTime() <= Date.now()) throw invalidTicket();
    const session = secret();
    // Atomically replace the ticket with a fresh, hashed session identifier.
    // Only one request can win; a replay never receives a browser session.
    const consumed = await this.connections.findOneAndUpdate(
      { ...filter, expiresAt: { $gt: new Date() }, proofHash },
      { $set: { kind: 'session', secretHash: hash(session), expiresAt: record.sessionExpiresAt },
        $unset: { proofHash: '', attemptsLeft: '', invitationKey: '' } },
      { new: true },
    ).lean();
    if (!consumed) throw invalidTicket();
    return { session, invitationKey: record.invitationKey, expiresAt: record.sessionExpiresAt };
  }

  async resolve(value: unknown): Promise<Identity> {
    if (!validSecret(value)) throw expired();
    const record = await this.connections.findOne({ kind: 'session', secretHash: hash(value), expiresAt: { $gt: new Date() } }).lean();
    if (!record) throw expired();
    return this.identity(record.ownerId, record.sessionVersion);
  }

  async revoke(value: unknown) {
    if (validSecret(value)) await this.connections.deleteOne({ kind: 'session', secretHash: hash(value) });
  }
}
