import { Body, Controller, Get, Header, Headers, Param, Patch, Post, Req, UseGuards, Injectable, ExecutionContext, ForbiddenException, HttpCode, Res } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Request, Response } from 'express';
import { PlannerBrowserSessionService, browserCookie, browserCookieOptions, readBrowserCookie } from './planner-browser-session.service';
import { PlannerService } from './planner.service';

type RequestWithUser = { user: { id: string; role: string } };

// Public invitations remain accessible without an account. If the browser
// carries organizer authentication, resolve its scoped session or legacy JWT.
@Injectable()
export class OptionalInvitationAuthGuard extends JwtAuthGuard {
  constructor(private readonly browserSessions: PlannerBrowserSessionService) { super(); }

  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    if (!req.headers.authorization) {
      const scoped = readBrowserCookie(req.headers.cookie);
      if (scoped !== undefined) return this.browserSessions.resolve(scoped).then(user => { req.user = user; return true; });
      const cookie = String(req.headers.cookie || '').split(';').map(value => value.trim())
        .find(value => value.startsWith('wencia_planner_organizer='));
      if (cookie) req.headers.authorization = 'Bearer ' + cookie.slice('wencia_planner_organizer='.length);
    }
    return req.headers.authorization ? super.canActivate(context) : true;
  }
}

@Controller('event-planner')
export class PlannerController {
  constructor(private readonly planner: PlannerService, private readonly browserSessions: PlannerBrowserSessionService) {}

  // Browser redemption must come from our own secure page, not a cross-site form/fetch.
  private browserOrigin(req: Request) {
    if (req.get('origin') !== 'https://eventify-hub.onrender.com' || !req.is('application/json')) {
      throw new ForbiddenException('Open the WEncia connection page to continue.');
    }
  }

  @Post('invitation/browser-session')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  async createBrowserSession(@Req() req: RequestWithUser, @Headers('authorization') authorization: string, @Body('key') key: unknown) {
    if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(key)) throw new ForbiddenException('Select an invitation you own.');
    const invitation = await this.planner.rsvp(key, undefined, req.user);
    if (!invitation.organizer) throw new ForbiddenException('Select an invitation you own.');
    return this.browserSessions.issue(req.user, authorization, key);
  }

  @Post('invitation/browser-session/redeem')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(200)
  async redeemBrowserSession(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body('ticket') ticket: unknown, @Body('pin') pin: unknown) {
    this.browserOrigin(req);
    const result = await this.browserSessions.redeem(ticket, pin);
    await this.browserSessions.revoke(readBrowserCookie(req.headers.cookie));
    res.clearCookie('wencia_planner_organizer', { httpOnly: true, secure: true, sameSite: 'strict', path: '/event-planner/invitation' });
    res.cookie(browserCookie, result.session, { ...browserCookieOptions, maxAge: Math.max(0, result.expiresAt.getTime() - Date.now()) });
    return { invitationKey: result.invitationKey };
  }

  @Post('invitation/browser-session/disconnect')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(200)
  async disconnectBrowserSession(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.browserOrigin(req);
    await this.browserSessions.revoke(readBrowserCookie(req.headers.cookie));
    res.clearCookie(browserCookie, browserCookieOptions);
    res.clearCookie('wencia_planner_organizer', { httpOnly: true, secure: true, sameSite: 'strict', path: '/event-planner/invitation' });
    return { disconnected: true };
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  @UseGuards(JwtAuthGuard)
  list(@Req() req: RequestWithUser) { return this.planner.list(req.user); }

  @Post()
  @Header('Cache-Control', 'no-store')
  @UseGuards(JwtAuthGuard)
  create(@Req() req: RequestWithUser, @Body() body: unknown) { return this.planner.create(req.user, body); }

  @Get('owned/:id')
  @Header('Cache-Control', 'no-store')
  @UseGuards(JwtAuthGuard)
  get(@Req() req: RequestWithUser, @Param('id') id: string) { return this.planner.get(req.user, id); }

  @Patch('owned/:id')
  @Header('Cache-Control', 'no-store')
  @UseGuards(JwtAuthGuard)
  save(@Req() req: RequestWithUser, @Param('id') id: string, @Body() body: unknown) { return this.planner.save(req.user, id, body); }

  @Post('owned/:id/share')
  @Header('Cache-Control', 'no-store')
  @UseGuards(JwtAuthGuard)
  share(@Req() req: RequestWithUser, @Param('id') id: string, @Body() body: unknown) { return this.planner.share(req.user, id, body); }

  @Post('owned/:id/invitations')
  @Header('Cache-Control', 'no-store')
  @UseGuards(JwtAuthGuard)
  invite(@Req() req: RequestWithUser, @Param('id') id: string, @Body() body: unknown) { return this.planner.invite(req.user, id, body); }

  @Post('owned/:id/invitations/sent')
  @Header('Cache-Control', 'no-store')
  @UseGuards(JwtAuthGuard)
  markSent(@Req() req: RequestWithUser, @Param('id') id: string, @Body() body: unknown) { return this.planner.markInvitationSent(req.user, id, body); }

  @Get('shared/:id')
  @Header('Cache-Control', 'no-store')
  shared(@Param('id') id: string, @Headers('x-planner-link') key = '') { return this.planner.shared(id, key); }

  @Patch('shared/:id')
  @Header('Cache-Control', 'no-store')
  editShared(@Param('id') id: string, @Headers('x-planner-link') key = '', @Body() body: unknown) { return this.planner.shared(id, key, body); }

  @Get('invitation')
  @Header('Cache-Control', 'no-store')
  @UseGuards(OptionalInvitationAuthGuard)
  invitation(@Req() req: Partial<RequestWithUser>, @Headers('x-planner-link') key = '') { return this.planner.rsvp(key, undefined, req.user); }

  @Post('invitation')
  @Header('Cache-Control', 'no-store')
  @UseGuards(OptionalInvitationAuthGuard)
  rsvp(@Req() req: Partial<RequestWithUser>, @Headers('x-planner-link') key = '', @Body() body: unknown) { return this.planner.rsvp(key, body, req.user); }
}
