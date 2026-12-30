import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ServeStaticModule } from '@nestjs/serve-static';
import { Test } from '@nestjs/testing';
import { join } from 'node:path';
import request from 'supertest';
import sharp from 'sharp';
import { PlannerPreviewController } from './planner-preview.controller';

describe('Planner public link previews', () => {
  let app: INestApplication;
  const root = join(__dirname, '../../public');
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [PlannerPreviewController],
      imports: [ServeStaticModule.forRoot({ rootPath: root, exclude: ['/api/(.*)'] })],
    }).compile();
    const server = module.createNestApplication<NestExpressApplication>();
    server.useStaticAssets(root, { prefix: '/public/' });
    app = server;
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  it.each([
    ['/p/v', 'WEncia — Event Guest List', 'View the shared event guest list'],
    ['/p/e', 'WEncia — Edit Event Guest List', 'Manage the shared event guest list'],
    ['/p/i', 'WEncia — Event Invitation', 'Open your event invitation'],
    ['/public/planner-ui/index.html', 'WEncia — Event Planner', 'Plan your event'],
  ])('serves crawler-readable preview at %s without credentials', async (path, title, description) => {
    const response = await request(app.getHttpServer()).get(path).expect(200).expect('Content-Type', /html/);
    expect(response.text).toContain('property="og:title" content="' + title + '"');
    expect(response.text).toContain('property="og:description" content="' + description);
    expect(response.text).toContain('https://eventify-hub.onrender.com/public/planner-ui/share-preview.jpg');
    expect(response.text).toContain('name="referrer" content="no-referrer"');
    expect(response.text).not.toContain('x-planner-link');
    if (path.startsWith('/p/')) {
      expect(response.text).toContain('name="robots" content="noindex, nofollow"');
      expect(response.text).toContain('src="/public/planner-ui/planner.js"');
    }
  });
  it('serves only the signed app association identities for invitation links', async () => {
    const ios = process.env.WENCIA_IOS_TEAM_ID, android = process.env.WENCIA_ANDROID_SHA256_FINGERPRINTS;
    const fingerprint = Array(32).fill('AB').join(':');
    try {
      delete process.env.WENCIA_IOS_TEAM_ID;
      delete process.env.WENCIA_ANDROID_SHA256_FINGERPRINTS;
      await request(app.getHttpServer()).get('/.well-known/apple-app-site-association').expect(200, { applinks: { apps: [], details: [] } });
      await request(app.getHttpServer()).get('/.well-known/assetlinks.json').expect(200, []);
      process.env.WENCIA_IOS_TEAM_ID = 'ABC1234567';
      process.env.WENCIA_ANDROID_SHA256_FINGERPRINTS = fingerprint.toLowerCase() + ',invalid,' + fingerprint;
      await request(app.getHttpServer()).get('/.well-known/apple-app-site-association').expect('Content-Type', /json/).expect(200, {
        applinks: { apps: [], details: [{ appID: 'ABC1234567.com.munibafarooq574.fypfrontendv3', paths: ['/p/i'] }] },
      });
      await request(app.getHttpServer()).get('/.well-known/assetlinks.json').expect('Content-Type', /json/).expect(200, [{
        relation: ['delegate_permission/common.handle_all_urls'],
        target: { namespace: 'android_app', package_name: 'com.munibafarooq574.fypfrontendv3', sha256_cert_fingerprints: [fingerprint] },
      }]);
    } finally {
      if (ios === undefined) delete process.env.WENCIA_IOS_TEAM_ID; else process.env.WENCIA_IOS_TEAM_ID = ios;
      if (android === undefined) delete process.env.WENCIA_ANDROID_SHA256_FINGERPRINTS; else process.env.WENCIA_ANDROID_SHA256_FINGERPRINTS = android;
    }
  });
  it('serves a no-store, frame-denied browser connection page without exposing ticket data', async () => {
    const result = await request(app.getHttpServer()).get('/p/connect').expect(200).expect('Cache-Control', /no-store/).expect('X-Frame-Options', 'DENY');
    expect(result.text).toContain('browser-connect.js');
    expect(result.text).toContain('Connection code');
    expect(result.text).not.toContain('password');
    expect(result.headers['content-security-policy']).toContain("frame-ancestors 'none'");
  });
  it('rejects unknown preview types', async () => {
    await request(app.getHttpServer()).get('/p/unknown').expect(404);
  });
  it('serves the real branded 1200×630 JPEG publicly', async () => {
    const response = await request(app.getHttpServer()).get('/public/planner-ui/share-preview.jpg').expect(200).expect('Content-Type', /image\/jpeg/);
    const metadata = await sharp(response.body).metadata();
    expect(metadata).toMatchObject({width:1200,height:630,format:'jpeg'});
  });
});
