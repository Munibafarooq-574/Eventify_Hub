import { Controller, Get, Header, NotFoundException, Param, Res } from '@nestjs/common';
import { Response } from 'express';
import { join } from 'node:path';

// Only static, non-personalized preview pages are served here. The actual access
// key is a URI fragment and is never received by this route.
@Controller()
export class PlannerPreviewController {
  // Signing identities must match the actual distributed native builds.
  @Get(['.well-known/apple-app-site-association', 'apple-app-site-association'])
  @Header('Content-Type', 'application/json')
  appleAssociation() {
    const team = process.env.WENCIA_IOS_TEAM_ID?.trim();
    return { applinks: { apps: [], details: team && /^[A-Z0-9]{10}$/.test(team) ? [{
      appID: team + '.com.munibafarooq574.fypfrontendv3', paths: ['/p/i'],
    }] : [] } };
  }

  @Get('.well-known/assetlinks.json')
  @Header('Content-Type', 'application/json')
  androidAssociation() {
    const fingerprints = (process.env.WENCIA_ANDROID_SHA256_FINGERPRINTS || '').split(',')
      .map(value => value.trim().toUpperCase()).filter(value => /^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(value));
    return fingerprints.length ? [{
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: 'com.munibafarooq574.fypfrontendv3',
        sha256_cert_fingerprints: [...new Set(fingerprints)] },
    }] : [];
  }

  @Get('p/connect')
  @Header('Cache-Control', 'private, no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @Header('X-Frame-Options', 'DENY')
  @Header('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'")
  connect(@Res() response: Response) {
    response.sendFile(join(__dirname, '../../public/p', 'connect.html'));
  }

  @Get('p/:kind')
  @Header('Referrer-Policy', 'no-referrer')
  preview(@Param('kind') kind: string, @Res() response: Response) {
    if (!['v', 'e', 'i'].includes(kind)) throw new NotFoundException('Sharing link not found');
    response.sendFile(join(__dirname, '../../public/p', kind + '.html'));
  }
}
