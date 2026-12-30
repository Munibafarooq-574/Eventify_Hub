jest.mock('@nestjs/schedule', () => ({ Cron: () => () => undefined }));
import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash } from 'node:crypto';
import { PlannerBrowserSessionService, browserCookie, readBrowserCookie } from './planner-browser-session.service';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PlannerController, OptionalInvitationAuthGuard } from './planner.controller';
import { PlannerService } from './planner.service';

const owner = { id: 'a'.repeat(24), role: 'client' };
const key = 'b'.repeat(32);
const jwtSecret = 'test-only-signing-secret';
const authorization = () => 'Bearer ' + new JwtService().sign({ id: owner.id, clientSessionVersion: 7 }, { secret: jwtSecret, expiresIn: '2h' });
const digest = (s: string) => createHash('sha256').update(s).digest('hex');

// Deterministic model double: MongoDB queries are evaluated against the rows
// at execution time, including the compare-and-update predicates.
function modelFixture() {
  const rows: any[] = [];
  const user = { _id: owner.id, role: owner.role, clientSessionVersion: 7, clientAccessStatus: 'ACTIVE' };
  function matches(row: any, filter: any) {
    return Object.entries(filter).every(([k, v]: [string, any]) => {
      if (v && typeof v === 'object' && '$gt' in v) return row[k] > v.$gt;
      if (v && typeof v === 'object' && '$ne' in v) return row[k] !== v.$ne;
      return row[k] === v;
    });
  }
  function update(row: any, u: any) {
    if (u.$set) Object.assign(row, u.$set);
    for (const k of Object.keys(u.$unset || {})) delete row[k];
    for (const k of Object.keys(u.$inc || {})) row[k] += u.$inc[k];
  }
  const model = {
    create: jest.fn(async row => { rows.push({ ...row }); }),
    findOne: jest.fn(filter => ({ lean: async () => {
      const found = rows.find(row => matches(row, filter));
      return found ? {...found} : null;
    }})),
    findOneAndUpdate: jest.fn((filter, u) => ({ lean: async () => {
      const row = rows.find(row => matches(row, filter));
      if (!row) return null;
      update(row, u); return {...row};
    }})),
    updateOne: jest.fn(async (filter, u) => {
      const row = rows.find(row => matches(row, filter));
      if (row) update(row, u);
    }),
    deleteOne: jest.fn(async filter => {
      const i = rows.findIndex(row => matches(row, filter)); if (i >= 0) rows.splice(i, 1);
    }),
  };
  const users = { findById: jest.fn(() => ({ select: () => ({ lean: async () => user }) })) };
  const service = new PlannerBrowserSessionService(model as never, users as never, new ConfigService({ JWT_SECRET: jwtSecret }));
  return { service, rows, user, model };
}

describe('Scoped organizer browser connection', () => {
  it('issues only hashed private credentials and atomically redeems a ticket once', async () => {
    const { service, rows } = modelFixture();
    const ticket = await service.issue(owner, authorization(), key);
    expect(ticket.ticket).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(ticket.pin).toMatch(/^\d{6}$/);
    expect(rows[0].secretHash).toBe(digest(ticket.ticket));
    expect(rows[0].proofHash).toBe(digest(ticket.ticket + ':' + ticket.pin));
    expect(rows[0].expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(300000);
    expect(JSON.stringify(rows)).not.toContain(ticket.ticket);
    const attempts = await Promise.allSettled([service.redeem(ticket.ticket,ticket.pin),service.redeem(ticket.ticket,ticket.pin)]);
    const success = attempts.filter(x => x.status === 'fulfilled') as PromiseFulfilledResult<Awaited<ReturnType<typeof service.redeem>>>[];
    expect(success).toHaveLength(1);
    const result = success[0].value;
    expect(result.session).not.toBe(ticket.ticket);
    expect(result.invitationKey).toBe(key);
    expect(result.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(2 * 60 * 60 * 1000);
    expect(rows[0]).not.toHaveProperty('proofHash');
    expect(rows[0]).not.toHaveProperty('invitationKey');
    expect(rows[0].secretHash).toBe(digest(result.session));
    await expect(service.resolve(result.session)).resolves.toEqual(owner);
    await expect(service.resolve(ticket.ticket)).rejects.toThrow(UnauthorizedException);
    await service.revoke(result.session);
    await expect(service.resolve(result.session)).rejects.toThrow(UnauthorizedException);
  });

  it('locks a ticket after five incorrect codes, even with parallel attempts', async () => {
    const { service, rows } = modelFixture();
    const ticket = await service.issue(owner, authorization(), key);
    const wrong = ticket.pin === '000000' ? '000001' : '000000';
    const attempts = await Promise.allSettled(Array.from({length: 8}, () => service.redeem(ticket.ticket, wrong)));
    expect(attempts.every(x => x.status === 'rejected')).toBe(true);
    expect(rows[0].attemptsLeft).toBe(0);
    await expect(service.redeem(ticket.ticket,ticket.pin)).rejects.toThrow(UnauthorizedException);
  });

  it('rejects expired tickets, expired browser sessions and changed session versions', async () => {
    const { service, rows, user } = modelFixture();
    const stale = await service.issue(owner, authorization(), key);
    rows[0].expiresAt = new Date(0);
    await expect(service.redeem(stale.ticket,stale.pin)).rejects.toThrow(UnauthorizedException);
    const fresh = await service.issue(owner, authorization(), key);
    const result = await service.redeem(fresh.ticket,fresh.pin);
    user.clientSessionVersion = 8;
    await expect(service.resolve(result.session)).rejects.toThrow(UnauthorizedException);
    user.clientSessionVersion = 7;
    user.clientAccessStatus = 'BLOCKED';
    await expect(service.resolve(result.session)).rejects.toThrow(UnauthorizedException);
    user.clientAccessStatus = 'ACTIVE';
    rows.find(row => row.kind === 'session').expiresAt = new Date(0);
    await expect(service.resolve(result.session)).rejects.toThrow(UnauthorizedException);
  });

  it('does not issue for an invalid JWT, another identity or vendor', async () => {
    const { service, rows } = modelFixture();
    await expect(service.issue(owner, 'Bearer invalid', key)).rejects.toThrow(UnauthorizedException);
    await expect(service.issue({...owner,id:'c'.repeat(24)}, authorization(), key)).rejects.toThrow(UnauthorizedException);
    await expect(service.issue({...owner,role:'vendor'},authorization(),key)).rejects.toThrow(ForbiddenException);
    expect(rows).toHaveLength(0);
  });

  it('does not issue a connection for a guest or an invalid invitation', async () => {
    const { service } = modelFixture();
    const rsvp = jest.fn().mockResolvedValue({ organizer: false });
    const controller = new PlannerController({ rsvp } as never, service);
    await expect(controller.createBrowserSession({ user:owner }, authorization(), key)).rejects.toThrow(ForbiddenException);
    await expect(controller.createBrowserSession({ user:owner }, authorization(), 'invalid')).rejects.toThrow(ForbiddenException);
  });

  it('sets an opaque scoped cookie only after same-origin redemption; revokes on disconnect', async () => {
    const { service } = modelFixture();
    const ticket = await service.issue(owner, authorization(), key);
    const controller = new PlannerController({} as never, service);
    const request = (origin: string, cookie?: string) => ({ get: () => origin, is: () => true, headers: {cookie} }) as any;
    const response = { cookie: jest.fn(), clearCookie: jest.fn() } as any;
    await expect(controller.redeemBrowserSession(request('https://attacker.example'),response,ticket.ticket,ticket.pin)).rejects.toThrow(ForbiddenException);
    expect(response.cookie).not.toHaveBeenCalled();
    await expect(controller.redeemBrowserSession(request('https://eventify-hub.onrender.com'),response,ticket.ticket,ticket.pin)).resolves.toEqual({invitationKey:key});
    const [name, value, options] = response.cookie.mock.calls[0];
    expect(name).toBe(browserCookie);
    expect(options).toMatchObject({httpOnly:true,secure:true,sameSite:'lax',path:'/event-planner/invitation'});
    expect(value).not.toBe(ticket.ticket);
    expect(readBrowserCookie('other=a; '+name+'='+value)).toBe(value);
    await controller.disconnectBrowserSession(request('https://eventify-hub.onrender.com',name+'='+value),response);
    expect(response.clearCookie).toHaveBeenCalledWith(name,expect.objectContaining({path:'/event-planner/invitation'}));
    await expect(service.resolve(value)).rejects.toThrow(UnauthorizedException);
  });
  it('routes actual HTTP calls with a scoped cookie, without requiring guest authentication', async () => {
    const { service } = modelFixture();
    const rsvp = jest.fn(async (_key, body, user) => {
      if (body && user?.id === owner.id) throw new ForbiddenException('Owner cannot RSVP');
      return { status: body?.status ?? 'Pending', ...(user?.id === owner.id ? {organizer:true} : {}) };
    });
    const module = await Test.createTestingModule({
      controllers: [PlannerController],
      providers: [OptionalInvitationAuthGuard,
        { provide: PlannerBrowserSessionService, useValue: service },
        { provide: PlannerService, useValue: { rsvp, get: jest.fn(() => ({private:true})) } },
      ],
    }).overrideGuard(JwtAuthGuard).useValue({ canActivate: (ctx: ExecutionContext) => {
      const req = ctx.switchToHttp().getRequest();
      if (!req.headers.authorization) throw new UnauthorizedException();
      req.user = owner; return true;
    }}).compile();
    const app = module.createNestApplication();
    await app.init();
    try {
      const api = request(app.getHttpServer());
      const path = '/event-planner/invitation';
      await api.get(path).set('X-Planner-Link',key).expect(200,{status:'Pending'});
      await api.post(path+'/browser-session').send({key}).expect(401);
      const issued = await api.post(path+'/browser-session').set('Authorization',authorization()).send({key}).expect(200);
      const response = await api.post(path+'/browser-session/redeem').set('Origin','https://eventify-hub.onrender.com').send(issued.body).expect(200);
      const cookies = response.headers['set-cookie'] as unknown as string[];
      const scoped = cookies.find(value => value.startsWith(browserCookie+'='))!;
      expect(scoped).toContain('HttpOnly');
      expect(scoped).toContain('Secure');
      expect(scoped).toContain('SameSite=Lax');
      const cookie = scoped.split(';')[0];
      await api.get(path).set('Cookie',cookie).set('X-Planner-Link',key).expect(200,{status:'Pending',organizer:true});
      await api.post(path).set('Cookie',cookie).set('X-Planner-Link',key).send({status:'Confirmed'}).expect(403);
      await api.post(path).set('X-Planner-Link',key).send({status:'Confirmed'}).expect(201,{status:'Confirmed'});
      await api.get('/event-planner/owned/'+owner.id).set('Cookie',cookie).expect(401);
      await api.post(path+'/browser-session/disconnect').set('Origin','https://eventify-hub.onrender.com').set('Cookie',cookie).send({}).expect(200);
      await api.get(path).set('Cookie',cookie).set('X-Planner-Link',key).expect(401);
    } finally { await app.close(); }
  });

});
