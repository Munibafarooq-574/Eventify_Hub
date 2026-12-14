import { Controller, Get, Header, NotFoundException, Param, Res } from '@nestjs/common';
import { Response } from 'express';
import { join } from 'node:path';

// Only static, non-personalized preview pages are served here. The actual access
// key is a URI fragment and is never received by this route.
@Controller('p')
export class PlannerPreviewController {
  @Get(':kind')
  @Header('Referrer-Policy', 'no-referrer')
  preview(@Param('kind') kind: string, @Res() response: Response) {
    if (!['v', 'e', 'i'].includes(kind)) throw new NotFoundException('Sharing link not found');
    response.sendFile(join(__dirname, '../../public/p', kind + '.html'));
  }
}
