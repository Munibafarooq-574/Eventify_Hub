import { Body, Controller, INestApplication, Post, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthController } from '../auth/auth.controller';
import { AuthService } from '../auth/auth.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { MarketplaceGuard } from '../city/marketplace.guard';
import { PlannerController } from '../planner/planner.controller';
import { PlannerService } from '../planner/planner.service';
import { configureRequestBodyParsing, requestBodyApplicationOptions } from './request-body-parsing';

// The HTTP test stubs PlannerService; no scheduled jobs are needed.
jest.mock('@nestjs/schedule', () => ({ Cron: () => () => undefined }));

@Controller('ordinary')
class OrdinaryController {
  @Post()
  parse(@Body() body: unknown) { return body; }
}

describe('request body parsing with the production configuration', () => {
  let app: INestApplication;
  const login = jest.fn();
  const save = jest.fn();
  const actor = { id: 'test-client', role: 'client' };
  const credentials = { email: 'client@example.invalid', password: 'synthetic-test-password' };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [AuthController, PlannerController, OrdinaryController],
      providers: [
        { provide: AuthService, useValue: { login } },
        { provide: PlannerService, useValue: { save } },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: any) => {
          const req = context.switchToHttp().getRequest();
          if (req.headers.authorization !== 'Bearer test-only') return false;
          req.user = actor;
          return true;
        },
      })
      .overrideGuard(MarketplaceGuard).useValue({ canActivate: () => true })
      .compile();

    app = module.createNestApplication(requestBodyApplicationOptions);
    app.useGlobalPipes(new ValidationPipe({ transform: true }));
    configureRequestBodyParsing(app);
    await app.init();
  });

  beforeEach(() => {
    login.mockReset().mockResolvedValue({ token: 'test-only-token' });
    save.mockReset().mockResolvedValue({ saved: true });
  });
  afterAll(async () => app?.close());

  it('passes valid JSON login credentials through the real DTO and controller', async () => {
    await request(app.getHttpServer()).post('/auth/login').send(credentials).expect(201);
    expect(login).toHaveBeenCalledTimes(1);
    expect(login).toHaveBeenCalledWith(expect.objectContaining(credentials));
  });

  it.each([{}, { email: 'not-an-email', password: 123 }])(
    'rejects invalid login input without invoking authentication (%j)', async (body) => {
      const response = await request(app.getHttpServer()).post('/auth/login').send(body).expect(400);
      expect(response.body.message).toEqual(expect.arrayContaining([
        'email must be an email', 'password must be a string',
      ]));
      expect(login).not.toHaveBeenCalled();
    },
  );

  it('keeps standard JSON and URL-encoded bodies working outside Planner', async () => {
    await request(app.getHttpServer()).post('/ordinary').send({ message: 'ok' })
      .expect(201, { message: 'ok' });
    await request(app.getHttpServer()).post('/ordinary').type('form').send('nested[value]=ok')
      .expect(201, { nested: { value: 'ok' } });
  });

  it('rejects malformed JSON before login is invoked', async () => {
    await request(app.getHttpServer()).post('/auth/login').type('json').send('{"email":')
      .expect(400);
    expect(login).not.toHaveBeenCalled();
  });

  it('keeps the larger Planner-only allowance and passes the complete body', async () => {
    const payload = { revision: 1, card: { photo: 'x'.repeat(200_000) } };
    await request(app.getHttpServer()).patch('/event-planner/owned/test-plan')
      .set('Authorization', 'Bearer test-only').send(payload).expect(200);
    expect(save).toHaveBeenCalledWith(actor, 'test-plan', payload);
  });

  it('continues to enforce access on Planner mutations', async () => {
    await request(app.getHttpServer()).patch('/event-planner/owned/test-plan')
      .send({ revision: 1 }).expect(403);
    expect(save).not.toHaveBeenCalled();
  });

  it('keeps the default limit for ordinary JSON requests', async () => {
    await request(app.getHttpServer()).post('/ordinary').send({ data: 'x'.repeat(200_000) })
      .expect(413);
  });

  it('rejects Planner bodies above the 4 MB limit', async () => {
    await request(app.getHttpServer()).patch('/event-planner/owned/test-plan')
      .set('Authorization', 'Bearer test-only').send({ data: 'x'.repeat(4 * 1024 * 1024 + 1) })
      .expect(413);
    expect(save).not.toHaveBeenCalled();
  });
});
