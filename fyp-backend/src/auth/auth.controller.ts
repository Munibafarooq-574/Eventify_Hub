import { JwtAuthGuard } from './jwt-auth.guard';
import { MarketplaceGuard } from '../city/marketplace.guard';
import { Controller, Post, Body, Get, Header, UseGuards, Req, Patch, Query, UseInterceptors, UploadedFile, Res } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AuthGuard } from '@nestjs/passport';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { Response } from 'express';
import { LoginDto } from './dto/login.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { UpdateUserProfileDto } from './dto/update-profile.dto';
import { UpdatePushTokenDto } from './dto/update-push-token.dto';
import { SearchVendorsDto } from './dto/search-vendors.dto';

@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) { }

  @Post('register')
  register(@Body() registerDto: RegisterDto) {
    return this.authService.register(registerDto);
  }

  @Post('login')
  login(@Body() loginDto: LoginDto) {
    return this.authService.login(loginDto);
  }

  // Cookie is only sent to the invitation API, not to other app endpoints.
  @Post('planner-organizer-session')
  @Header('Cache-Control', 'private, no-store')
  async plannerOrganizerSession(@Body() loginDto: LoginDto, @Res({ passthrough: true }) response: Response) {
    const { token } = await this.authService.login(loginDto, true);
    response.cookie('wencia_planner_organizer', token, {
      httpOnly: true, secure: true, sameSite: 'strict',
      path: '/event-planner/invitation', maxAge: 60 * 60 * 1000,
    });
    return { signedIn: true };
  }

  @Post('planner-organizer-signout')
  @Header('Cache-Control', 'private, no-store')
  plannerOrganizerSignout(@Res({ passthrough: true }) response: Response) {
    response.clearCookie('wencia_planner_organizer', {
      httpOnly: true, secure: true, sameSite: 'strict', path: '/event-planner/invitation',
    });
    return { signedIn: false };
  }

  @Get('session')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(JwtAuthGuard)
  getSession(@Req() request: { user: { id: string; role: string } }) {
    return { id: request.user.id, role: request.user.role };
  }

  @Get('organizers')
async searchOrganizers(@Query('q') query: string) {
  return this.authService.searchOrganizers(query || '');
}

  @Post('forgot-password')
  forgotPassword(@Body() forgotPasswordDto: ForgotPasswordDto) {
    return this.authService.forgotPassword(forgotPasswordDto.email);
  }

    @Patch('update')
  @UseInterceptors(FileInterceptor('file'))
  async updateProfile(
    @Body() updateDto: UpdateUserProfileDto,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.authService.updateUser(updateDto, file);
  }

  @Post('push-token')
  async updatePushToken(@Body() body: UpdatePushTokenDto) {
    return this.authService.updatePushToken(body);
  }

  @Get('search')
  @UseGuards(JwtAuthGuard, MarketplaceGuard)
  async searchUsers(@Query('q') query: string, @Req() request: any) {
    return this.authService.searchVendorsByFilters({ name: query }, request.marketplace);
  }

  @Get('marketplace-location')
  @UseGuards(JwtAuthGuard)
  getMarketplaceLocation(@Req() request: any) {
    return this.authService.getMarketplaceLocation(request.user);
  }

  @Patch('marketplace-location')
  @UseGuards(JwtAuthGuard)
  updateMarketplaceLocation(@Req() request: any, @Body('countryCode') countryCode?: string, @Body('cityId') cityId?: string | null) {
    return this.authService.updateMarketplaceLocation(request.user, countryCode, cityId);
  }

  @Post('marketplace-cart')
  @UseGuards(JwtAuthGuard, MarketplaceGuard)
  verifyMarketplaceCart() {
    return { allowed: true };
  }

  @Get('vendor-search')
  @UseGuards(JwtAuthGuard, MarketplaceGuard)
  async searchVendors(@Query() filters: SearchVendorsDto, @Req() request?: any) {
    return this.authService.searchVendorsByFilters(filters, request?.marketplace);
  }

  // @Get('google')
  // @UseGuards(AuthGuard('google'))
  // googleAuth() {}

  // @Get('google/callback')
  // @UseGuards(AuthGuard('google'))
  // googleAuthCallback(@Req() req) {
  //   return this.authService.validateOAuthUser(req.user, 'google');
  // }

  // @Get('facebook')
  // @UseGuards(AuthGuard('facebook'))
  // facebookAuth() {}

  // @Get('facebook/callback')
  // @UseGuards(AuthGuard('facebook'))
  // facebookAuthCallback(@Req() req) {
  //   return this.authService.validateOAuthUser(req.user, 'facebook');
  // }
}