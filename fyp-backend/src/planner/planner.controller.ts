import { Body, Controller, Get, Header, Headers, Param, Patch, Post, Req, UseGuards, Injectable, ExecutionContext } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PlannerService } from './planner.service';

type RequestWithUser = { user: { id: string; role: string } };

// Public invitations do not use browser cookies. Native callers can explicitly
// authenticate to resolve an owned invitation and enter the private Planner.
@Injectable()
export class OptionalInvitationAuthGuard extends JwtAuthGuard {
  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    return req.headers.authorization ? super.canActivate(context) : true;
  }
}

@Controller('event-planner')
export class PlannerController {
  constructor(private readonly planner: PlannerService) {}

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
