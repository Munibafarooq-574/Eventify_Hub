import { normalizeMarketplacePhone } from '../common/utils/marketplace-phone';
import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';

import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';

import * as bcrypt from 'bcrypt';
import * as nodemailer from 'nodemailer';

import { Package, RETIRED_PACKAGE_BOOKING_TYPE, User } from '../schemas/user.schema';
import { Category } from '../schemas/category.schema';
import { Review, ReviewModerationStatus } from '../schemas/review.schema';

import { RegisterDto } from './dto/register.dto';
import { assertClientAccess } from './client-access';
import { LoginDto } from './dto/login.dto';
import { UpdateUserProfileDto } from './dto/update-profile.dto';
import { UpdatePushTokenDto } from './dto/update-push-token.dto';
import { SearchVendorsDto } from './dto/search-vendors.dto';

import { FileUploadService } from 'src/file-upload/file-upload.service';
import { SubscriptionService } from '../vendor/growth/subscription/subscription.service';
import { isClientRole, MarketplaceScope } from '../city/marketplace.guard';
import { CityService } from '../city/city.service';
import { eventLocalToUtc } from '../common/utils/event-timezone';
import { VendorAvailabilityService } from '../vendor-availability/vendor-availability.service';

/**
 * =============================================================
 * PUBLIC VENDOR PROJECTION
 * =============================================================
 *
 * /auth/vendor-search is a PUBLIC endpoint.
 *
 * Never return the complete User document from this endpoint.
 * Only explicitly allowed public vendor/profile fields should
 * leave the backend.
 *
 * Sensitive fields such as:
 *
 * - password
 * - pushToken
 * - providerId
 * - authentication/internal fields
 *
 * are intentionally NOT selected.
 */
const PUBLIC_VENDOR_SELECT = [
  '_id',
  'name',
  'role',

  'buisnessCategory',
  'categoryId',
  'categoryName',
  'businessDetailsType',

  'contactDetails',
  'businessCityId',
'businessAddress',
'serviceLocationCityIds',
  'coverImage',
  'images',
  'packages',

  'photographerBusinessDetails',
  'cateringBusinessDetails',
  'venueBusinessDetails',
  'salonBusinessDetails',
  'cakeBusinessDetails',
  'mehndiBusinessDetails',
  'soundBusinessDetails',
  'genericBusinessDetails',

  'availabilitySettings',

  'isOnline',
  'lastSeen',

  'createdAt',
  'updatedAt',
].join(' ');

@Injectable()
export class AuthService {
  private readonly logger = new Logger('fyp');

  constructor(
    @InjectModel(User.name)
    private userModel: Model<User>,

    @InjectModel(Category.name)
    private categoryModel: Model<Category>,

    @InjectModel(Review.name)
    private reviewModel: Model<Review>,

    private jwtService: JwtService,

    private fileUploadService: FileUploadService,

private readonly subscriptionService: SubscriptionService,
private readonly cityService: CityService,
private readonly availabilityService: VendorAvailabilityService,
) {}

  // =========================================================
  // REGISTER
  // =========================================================

  async register(registerDto: RegisterDto) {
    const {
      email,
      password,
      role,
      categoryId,
      buisnessCategories,
    } = registerDto;

    this.logger.log(
      {
        email,
        role,
        categoryId:
          categoryId ?? buisnessCategories,
      },
      'Register',
    );

    const normalizedRole =
      role?.trim().toLowerCase();

    // =====================================================
    // SECURITY:
    // Admin accounts must NEVER be created from
    // the public Client/Vendor registration endpoint.
    // =====================================================

    const isAdministrativeRole =
      normalizedRole === 'admin' ||
      normalizedRole === 'superadmin' ||
      normalizedRole === 'super admin' ||
      normalizedRole === 'super_admin';

    if (isAdministrativeRole) {
      throw new UnauthorizedException(
        'Administrative accounts cannot be created through public registration',
      );
    }

    const isVendor =
  normalizedRole === 'vendor';

    const isClient =
      normalizedRole === 'client' ||
      normalizedRole === 'organizer';


    const selectedCategoryId =
      categoryId ?? buisnessCategories;

    let category: Category | null = null;

    // =====================================================
    // VENDOR CATEGORY VALIDATION
    // =====================================================

    if (isVendor) {
      if (!selectedCategoryId) {
        throw new NotFoundException(
          'Vendor category is required',
        );
      }

      if (
        !Types.ObjectId.isValid(
          selectedCategoryId,
        )
      ) {
        throw new NotFoundException(
          'Invalid category ID',
        );
      }

      category =
        await this.categoryModel.findOne({
          _id: new Types.ObjectId(
            selectedCategoryId,
          ),

          isActive: {
            $ne: false,
          },
        });

      if (!category) {
        throw new NotFoundException(
          'Category does not exist or is inactive',
        );
      }
    }

    // =====================================================
// CLIENT CITY VALIDATION
// =====================================================

    const marketplace = isClient || isVendor
      ? await this.validateMarketplaceLocation(registerDto.marketplaceCountryCode, isClient ? registerDto.clientCityId : undefined)
      : undefined;

    let phoneNumber = registerDto.mobileNumber;
    if (marketplace) {
      const country = marketplace.countryCode === 'US' ? 'US' : 'PK';
      const normalized = normalizeMarketplacePhone(phoneNumber ?? '', country);
      if (!normalized) throw new BadRequestException(country === 'US'
        ? 'Enter a valid 10-digit US phone number.'
        : 'Enter a Pakistani mobile number starting with 03 or +92 3.');
      phoneNumber = normalized;
    }

    // =====================================================
    // CHECK EXISTING USER
    // =====================================================

    const normalizedEmail =
      email.trim().toLowerCase();

    const existingUser =
      await this.userModel.findOne({
        email: normalizedEmail,
      });

    if (existingUser) {
      throw new UnauthorizedException(
        'Email already exists',
      );
    }

    // =====================================================
    // PASSWORD HASH
    // =====================================================

    const hashedPassword =
      await bcrypt.hash(
        password,
        10,
      );

    // =====================================================
    // CREATE USER PAYLOAD
    // =====================================================

    const userPayload: Record<
      string,
      any
    > = {
      ...registerDto,

      email: normalizedEmail,

      password: hashedPassword,

      phone_number: phoneNumber,

      role,
    };
    
    delete userPayload.address;
    delete userPayload.clientCityId;
    delete userPayload.marketplaceCountryCode;
    if (marketplace) {
      userPayload.marketplaceCountryCode = marketplace.countryCode;
      if (isClient) userPayload.clientCityId = marketplace.cityId;
    }
    /**
     * Only vendors should have
     * a business category.
     */
    if (
      isVendor &&
      category
    ) {
      userPayload.buisnessCategory =
        category._id;
    }

    /**
     * DTO-only transition fields
     * should not be persisted separately.
     */
    delete userPayload.categoryId;

    delete userPayload.buisnessCategories;

    delete userPayload.mobileNumber;

    // =====================================================
    // SAVE USER
    // =====================================================

    const user =
      await this.userModel.create(
        userPayload,
      );

    // =====================================================
    // JWT
    //
    // Phase 1:
    // role is included so backend authorization
    // can distinguish Admin / Vendor / Client.
    // =====================================================

    const token =
      this.jwtService.sign({
        id: user._id,
        role: user.role,
      });

    return {
      token,
      user: this.sanitizeAuthUser(user),
    };
  }

  // =========================================================
  // LOGIN
  // =========================================================

  private sanitizeAuthUser(user: any) {
    const rawUser =
      typeof user?.toObject === 'function'
        ? user.toObject()
        : { ...user };

    const {
      password,
      providerId,
      pushToken,
      clientAccessStatus,
      clientBlockReason,
      clientBlockedAt,
      clientBlockedBy,
      clientSessionVersion,
      address,
      ...safeUser
    } = rawUser;

    return safeUser;
  }

  private async validateMarketplaceLocation(countryCode?: string, cityId?: string | null) {
    if (cityId != null && typeof cityId !== 'string') throw new BadRequestException('Invalid city ID.');
    const city = cityId == null ? null : await this.cityService.requireActiveCity(cityId);
    const selectedCountry = countryCode ?? city?.countryCode;
    if (selectedCountry !== 'PK' && selectedCountry !== 'US') {
      throw new BadRequestException('Choose Pakistan or the United States.');
    }
    if (city && city.countryCode !== selectedCountry) {
      throw new BadRequestException('Choose a city in your marketplace country.');
    }
    return { countryCode: selectedCountry, cityId: city ? String(city._id) : null };
  }

  async getMarketplaceLocation(actor: { role: string; clientCityId?: string; marketplaceCountryCode?: string }) {
    const location = isClientRole(actor.role) ? await this.cityService.getMarketplaceLocation(actor) : null;
    return location ?? { countryCode: null, cityId: null };
  }

  async updateMarketplaceLocation(actor: { id: string; role: string }, countryCode?: string, cityId?: string | null) {
    if (!isClientRole(actor.role)) throw new ForbiddenException('Only clients can change their marketplace.');
    const location = await this.validateMarketplaceLocation(countryCode, cityId);
    await this.userModel.updateOne({ _id: actor.id }, {
      $set: { clientCityId: location.cityId, marketplaceCountryCode: location.countryCode },
    });
    return location;
  }

  async login(
    loginDto: LoginDto,
    invitationOrganizerOnly = false,
  ) {
    const {
      email,
      password,
    } = loginDto;

    const normalizedEmail =
      email.trim().toLowerCase();

    const user =
      await this.userModel.findOne({
        email: normalizedEmail,
      }).select('+clientBlockReason');

    if (!user) {
      throw new UnauthorizedException(
        'Invalid credentials',
      );
    }

    // Browser invitation sessions require a real password and a client account.
    // Existing app sign-in behavior is unchanged.
    if (invitationOrganizerOnly && (!user.password ||
      !['client', 'organizer'].includes(String(user.role).toLowerCase()))) {
      throw new UnauthorizedException('Invalid organizer credentials');
    }
    if (user.password) {
      const isPasswordValid =
        await bcrypt.compare(
          password,
          user.password,
        );

      if (!isPasswordValid) {
        throw new UnauthorizedException(
          'Invalid credentials',
        );
      }
    }

    if (user.clientAccessStatus === 'BLOCKED' && !user.password) {
      throw new UnauthorizedException('Invalid credentials');
    }
    assertClientAccess(user);

    // =====================================================
    // JWT
    // role included for backend authorization
    // =====================================================

    const token =
  this.jwtService.sign({
    id: user._id,
    role: user.role,
    ...(user.clientSessionVersion ? { clientSessionVersion: user.clientSessionVersion } : {}),
  });

// =====================================================
// VENDOR SUBSCRIPTION ACCESS
// =====================================================

if (
  String(user.role).toLowerCase() ===
  'vendor'
) {
  const subscriptionAccess =
    await this.subscriptionService.getSubscriptionAccessState(
      user._id.toString(),
    );

  return {
    token,
    user: this.sanitizeAuthUser(user),
    subscriptionAccess,
  };
}

return {
  token,
  user: this.sanitizeAuthUser(user),
};
  }

  // =========================================================
  // FORGOT PASSWORD
  // =========================================================

  async forgotPassword(
    email: string,
  ) {
    const normalizedEmail =
      email.trim().toLowerCase();

    const user =
      await this.userModel.findOne({
        email: normalizedEmail,
      });

    if (!user) {
      throw new UnauthorizedException(
        'User not found',
      );
    }

    /**
     * Password-reset token is NOT an authenticated
     * Admin API token, so role is intentionally
     * not required here.
     */
    const resetToken =
      this.jwtService.sign(
        {
          id: user._id,
        },
        {
          expiresIn: '1h',
        },
      );

    const transporter =
      nodemailer.createTransport({
        host: process.env.SMTP_HOST,

        port: parseInt(
          process.env.SMTP_PORT ||
            '0',
        ),

        auth: {
          user:
            process.env.SMTP_USER,

          pass:
            process.env.SMTP_PASS,
        },
      });

    await transporter.sendMail({
      to: normalizedEmail,

      subject:
        'Password Reset',

      html: `Click <a href="${process.env.FRONTEND_URL}/reset-password?token=${resetToken}">here</a> to reset your password.`,
    });

    return {
      message:
        'Password reset email sent',
    };
  }

  // =========================================================
  // OAUTH
  // =========================================================

  async validateOAuthUser(
    profile: any,
    provider: string,
  ) {
    const email =
      profile.emails[0].value
        .trim()
        .toLowerCase();

    let user =
      await this.userModel.findOne({
        email,
      }).select('+clientBlockReason');

    if (!user) {
      user =
        await this.userModel.create({
          email,

          provider,

          providerId:
            profile.id,

          name:
            profile.displayName,
        });
    }

    // =====================================================
    // JWT
    // Include role when one exists on the User.
    // =====================================================
    assertClientAccess(user);

    const token =
      this.jwtService.sign({
        id: user._id,
        role: user.role,
        ...(user.clientSessionVersion ? { clientSessionVersion: user.clientSessionVersion } : {}),
      });

    return {
      token,
    };
  }

  // =========================================================
  // UPDATE USER
  // =========================================================

  async updateUser(
    updateDto:
      UpdateUserProfileDto,

    file?:
      Express.Multer.File,
  ): Promise<User> {
    console.log(updateDto);

    const updateData: any = {
      name:
        updateDto.name,

      email:
        updateDto.email,

      phone_number:
        updateDto.phoneNumber,
    };

    /**
     * Only upload + overwrite brandLogo
     * if a NEW file was actually sent.
     *
     * Without a file, existing brandLogo
     * remains untouched.
     */
    if (file) {
      const uploaded =
        await this.fileUploadService.uploadFile(
          file,
        );

       updateData.profileImage = uploaded?.Location || null;
    }

    const updatedUser =
      await this.userModel.findByIdAndUpdate(
        updateDto.userId,

        updateData,

        {
          new: true,
        },
      );

    if (!updatedUser) {
      throw new NotFoundException(
        'User not found',
      );
    }

    return this.sanitizeAuthUser(updatedUser);
  }

  // =========================================================
  // SEARCH USERS
  // =========================================================

async searchUsers(
  keyword: string,
): Promise<User[]> {
  const vendors = await this.userModel
    .find({
      role: 'Vendor',

      $or: [
        {
          name: {
            $regex: keyword,
            $options: 'i',
          },
        },

        {
          'contactDetails.brandName': {
            $regex: keyword,
            $options: 'i',
          },
        },
      ],
    })
    .exec();

  // Public/new-client vendor search must only expose vendors
  // that currently have usable subscription access.
  //
  // This does not affect vendor login, existing bookings,
  // existing chats, or historical booking relationships.
  const accessResults = await Promise.all(
    vendors.map(async (vendor) => {
      const access =
        await this.subscriptionService.getSubscriptionAccessState(
          vendor._id.toString(),
        );

      return {
        vendor,
        visible: access.accessAllowed === true,
      };
    }),
  );

  return accessResults
    .filter(({ visible }) => visible)
    .map(({ vendor }) => vendor);
}

  // =========================================================
  // SEARCH ORGANIZERS
  //
  // Existing backend role compatibility retained.
  // User-facing terminology can remain "Client".
  // =========================================================

  async searchOrganizers(
    keyword: string,
  ): Promise<User[]> {
    return this.userModel
      .find({
        role: 'Organizer',

        $or: [
          {
            name: {
              $regex: keyword,
              $options: 'i',
            },
          },

          {
            email: {
              $regex: keyword,
              $options: 'i',
            },
          },
        ],
      })

      .select(
        '_id name email',
      )

      .limit(50)

      .exec();
  }

  // =========================================================
  // SEARCH VENDORS
  //
  // PUBLIC ENDPOINT SECURITY:
  //
  // Never return complete User documents from this method.
  // PUBLIC_VENDOR_SELECT is applied in BOTH:
  //
  // 1. no-filter vendor listing
  // 2. filtered vendor listing
  //
  // This prevents password/authentication fields from being
  // exposed through GET /auth/vendor-search.
  // =========================================================

  async searchVendorsByFilters(
    filters:
      SearchVendorsDto,
    marketplace?: MarketplaceScope,
  ): Promise<any[]> {
    console.log(
      'Filters',
      filters,
    );

    const hasFilters =
      Object.values(
        filters || {},
      ).some(
        (value) =>
          value !== undefined &&
          value !== null &&
          value !== '',
      );

    // =====================================================
    // NO FILTERS
    // =====================================================

    if (!hasFilters) {
      const allVendors =
        await this.userModel
          .find({
            role: 'Vendor',
            ...(marketplace && { businessCityId: { $in: marketplace.businessCityIds } }),
          })

          /**
           * SECURITY:
           * Positive allowlist only.
           *
           * Password, pushToken and other authentication
           * fields cannot be returned because they are
           * not part of PUBLIC_VENDOR_SELECT.
           */
          .select(
            PUBLIC_VENDOR_SELECT,
          )

          .populate({
          path: 'businessCityId',
          select:
            'name stateProvinceCode stateProvinceName countryCode countryName',
        })

          .lean();

      const visibleVendors =
      await this.filterVendorsWithActiveSubscription(
        allVendors,
      );
   
    return visibleVendors.map(
      this.attachBusinessDetails,
    );
    }

    const query: any = {
      role: 'Vendor',
      ...(marketplace && { businessCityId: { $in: marketplace.businessCityIds } }),
    };

    // =====================================================
    // NAME
    // =====================================================

    if (filters.name) {
      const escapedName = filters.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.$or = [
        { name: { $regex: escapedName, $options: 'i' } },
        { 'contactDetails.brandName': { $regex: escapedName, $options: 'i' } },
      ];
    }

    // =====================================================
    // CATEGORY
    // =====================================================

    if (
      filters.categoryId
    ) {
      query[
        'buisnessCategory'
      ] =
        new Types.ObjectId(
          filters.categoryId,
        );
    }

    // =====================================================
// EVENT CITY / SERVICE COVERAGE
// =====================================================

if (filters.eventCityId) {
  // Validate that the supplied ID exists and points to
  // an active canonical City.
  await this.cityService.requireActiveCity(
    filters.eventCityId,
  );

  // Vendor is discoverable for the event only when
  // that city exists in the vendor's service coverage.
  query['serviceLocationCityIds'] =
    new Types.ObjectId(filters.eventCityId);
}

    // OR within one facet, AND between different facets.
    const facets: any[] = [];
    if (!filters.eventCityId && filters.cityIds?.length) {
      await Promise.all(filters.cityIds.map(id => this.cityService.requireActiveCity(id)));
      query.serviceLocationCityIds = { $in: filters.cityIds.map(id => new Types.ObjectId(id)) };
    }
    const staffOptions = filters.staffOptions?.length
      ? filters.staffOptions : filters.staff ? [filters.staff] : [];
    if (staffOptions.length) {
      facets.push({ $or: [
        'photographerBusinessDetails.staffGender',
        'photographerBusinessDetails.staff',
        'salonBusinessDetails.staffGender',
        'cateringBusinessDetails.staff',
        'venueBusinessDetails.staff',
        'mehndiBusinessDetails.staffGender',
        'soundBusinessDetails.staffGender',
      ].map(field => ({ [field]: { $in: staffOptions } })) });
    }
    const policies = filters.policies?.length
      ? filters.policies : filters.cancellationPolicy ? [filters.cancellationPolicy] : [];
    if (policies.length) {
      facets.push({ $or: [
        'photographerBusinessDetails.covidRefundPolicy',
        'salonBusinessDetails.cancellationPolicy',
        'cateringBusinessDetails.cancellationPolicy',
        'venueBusinessDetails.cancellationPolicy',
        'cakeBusinessDetails.cancellationPolicy',
        'mehndiBusinessDetails.cancellationPolicy',
        'soundBusinessDetails.cancellationPolicy',
        'genericBusinessDetails.cancellationPolicy',
      ].map(field => ({ [field]: { $in: policies } })) });
    }
    if (facets.length) query.$and = facets;

    const users =
      await this.userModel
        .find(query)

        /**
         * SECURITY:
         * The filtered query must use exactly the same
         * public allowlist as the no-filter query.
         */
        .select(
          PUBLIC_VENDOR_SELECT,
        )

        .lean();

    // =====================================================
    // MINIMUM RATING
    // =====================================================

    let filteredUsers =
      users;

    const minRating =
  filters.minRating !== undefined
    ? Number(filters.minRating)
    : undefined;

if (
  (minRating !== undefined && Number.isFinite(minRating)) || filters.ratingBands?.length
) {
      const vendorIds =
        users.map(
          (user) =>
            user._id,
        );

      const reviews =
        await this.reviewModel.aggregate(
          [
            {
              $match: {
                vendorId: {
                  $in:
                    vendorIds,
                },
                $or: [
                  { status: ReviewModerationStatus.VISIBLE },
                  { status: { $exists: false } },
                ],
              },
            },

            {
              $group: {
                _id:
                  '$vendorId',

                avgRating: {
                  $avg:
                    '$rating',
                },
              },
            },
            { $project: { avgRating: { $round: ['$avgRating', 1] } } },
          ],
        );

      const ratingMap =
        new Map(
          reviews.map(
            (review) => [
              review._id.toString(),
              review.avgRating,
            ],
          ),
        );

      filteredUsers =
        users.filter(
          (user) => {
            const avg =
              ratingMap.get(
                user._id.toString(),
              ) ?? 0;

            return (
              (minRating === undefined || avg >= minRating) &&
              (!filters.ratingBands?.length || filters.ratingBands.some(band =>
                band === 'unrated' ? !ratingMap.has(user._id.toString()) :
                avg >= Number(band) && (Number(band) === 5 ? avg <= 5 : avg < Number(band) + 1)
              ))
            );
          },
        );
    }

    // =====================================================
    // UNIFIED BUSINESS DETAILS
    // =====================================================

       const visibleVendors =
      await this.filterVendorsWithActiveSubscription(
        filteredUsers,
      );

    // =====================================================
    // TIME-AWARE PACKAGE AVAILABILITY
    // =====================================================
    // Use the existing package booking configuration and
    // the existing VendorAvailabilityService only.
    if (
      filters.eventDate &&
      filters.startTime &&
      filters.durationMinutes
    ) {
      if (!filters.eventCityId) {
        throw new BadRequestException('Event city is required to check availability');
      }
      const durationMinutes = Number(filters.durationMinutes);
      if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) {
        throw new BadRequestException('Event duration must be a positive number');
      }
      const eventTimeZone = await this.cityService.requireCityTimeZone(filters.eventCityId);
      const eventStartDateTime = eventLocalToUtc(
        filters.eventDate,
        filters.startTime,
        eventTimeZone,
      );
      const eventEndDateTime = new Date(
        eventStartDateTime.getTime() + durationMinutes * 60000,
      );

      const availabilityResults =
        await Promise.all(
          visibleVendors.map(
            async (vendor: any) => {
              const relevantPackages =
                Array.isArray(vendor.packages)
                  ? vendor.packages
                  : [];

              const packageResults =
                await Promise.all(
                  relevantPackages.map(
                    async (pkg: any) => ({
                      packageId:
                        pkg._id.toString(),

                      availability:
                        await this.availabilityService
                          .checkVendorAvailability(
                            vendor._id.toString(),
                            eventStartDateTime,
                            eventEndDateTime,
                            pkg._id.toString(), undefined, undefined, filters.replacementMode === 'true', eventTimeZone,
                          ),
                    }),
                  ),
                );

              const availablePackageResults =
              packageResults.filter(
                ({ availability }) =>
                  availability.available,
              );

            const availablePackageIds =
              availablePackageResults.map(
                ({ packageId }) =>
                  packageId,
              );

            return {
              vendor,
              availablePackageIds,
              availablePackageResults,
            };
            },
          ),
        );

      return availabilityResults
        .filter(
          ({ availablePackageIds }) =>
            availablePackageIds.length > 0,
        )
        .map(
  ({
    vendor,
    availablePackageIds,
    availablePackageResults,
  }) => {
    const result =
      this.attachBusinessDetails(
        vendor,
      );

    return {
      ...result,
      eventTimeZone,

      packages:
        Array.isArray(result.packages)
          ? result.packages
              .filter(
                (pkg: any) =>
                  availablePackageIds.includes(
                    pkg._id.toString(),
                  ),
              )
              .map((pkg: any) => {
                const packageAvailability =
                  availablePackageResults.find(
                    ({ packageId }) =>
                      packageId ===
                      pkg._id.toString(),
                  );

                return {
                  ...pkg,

                  requiredServiceWindow:
                    packageAvailability
                      ?.availability
                      ?.requiredServiceWindow,
                };
              })
          : [],
    };
  },
);
    }

    return visibleVendors.map(
      this.attachBusinessDetails,
    );
  }

  // =========================================================
// MARKETPLACE SUBSCRIPTION VISIBILITY
// =========================================================

private async filterVendorsWithActiveSubscription(
  vendors: any[],
): Promise<any[]> {
  const accessResults = await Promise.all(
    vendors.map(async (vendor, originalIndex) => {
      const access =
        await this.subscriptionService.getSubscriptionAccessState(
          vendor._id.toString(),
        );

      const effectivePlan = String(
        access.effectivePlan ?? 'basic',
      ).toLowerCase();

      const hasPriorityVisibility =
        access.features?.priorityVisibility === true;

      return {
        vendor,
        originalIndex,
        visible: access.accessAllowed === true,
        effectivePlan,
        isPaidPlan: access.isPaidPlan === true,
        hasPriorityVisibility,
      };
    }),
  );

  return accessResults
    // -------------------------------------------------------
    // 1. MANDATORY ELIGIBILITY
    // -------------------------------------------------------
    // Expired/ineligible vendors are excluded.
    // Category/city and other search filters have already
    // been applied before this method is called.
    .filter(({ visible }) => visible)

    // -------------------------------------------------------
    // 2. ORGANIC RELEVANCE
    // -------------------------------------------------------
    // Preserve the ordering produced by the existing
    // discovery/search pipeline.
    //
    // Subscription must not replace organic relevance.
    // -------------------------------------------------------

    // -------------------------------------------------------
    // 3. SUBSCRIPTION ENTITLEMENT / LIMITED WEIGHTING
    // -------------------------------------------------------
    .sort((a, b) => {
  /*
   * LIMITED SUBSCRIPTION WEIGHTING
   *
   * Preserve the existing organic/discovery order.
   * PRIORITY_VISIBILITY may only break a local tie between
   * adjacent organic results; it must not move every paid
   * vendor ahead of every Basic vendor.
   *
   * Growth and Premium both use the same entitlement, so
   * Premium does not automatically outrank Growth.
   */
  const organicDistance = Math.abs(
    a.originalIndex - b.originalIndex,
  );

  if (
    organicDistance <= 1 &&
    a.hasPriorityVisibility !==
      b.hasPriorityVisibility
  ) {
    return Number(b.hasPriorityVisibility) -
      Number(a.hasPriorityVisibility);
  }

  return a.originalIndex - b.originalIndex;
})

    // -------------------------------------------------------
    // 4. FINAL MARKETPLACE RESULT
    // -------------------------------------------------------
    .map(
      ({
        vendor,
        effectivePlan,
        isPaidPlan,
        hasPriorityVisibility,
      }) => ({
        ...vendor,

        marketplaceSubscription: {
          effectivePlan,

          // Trial uses Basic entitlements but must not display
          // a paid subscription badge.
          subscriptionBadge:
            isPaidPlan && effectivePlan === 'growth'
              ? 'Growth'
              : isPaidPlan && effectivePlan === 'premium'
                ? 'Premium'
                : null,

          isGrowth:
            isPaidPlan &&
            effectivePlan === 'growth',

          isPremium:
            isPaidPlan &&
            effectivePlan === 'premium',

          hasPriorityVisibility,
        },
      }),
    );
}
  // =========================================================
  // UNIFIED BUSINESS DETAILS
  // =========================================================

  private attachBusinessDetails(
    user: any,
  ): any {
    return {
      ...user,
      ...(Array.isArray(user.packages) && {
        packages: user.packages.filter((pkg: Package) => pkg.bookingType !== RETIRED_PACKAGE_BOOKING_TYPE),
      }),

      BusinessDetails:
        user?.photographerBusinessDetails ??
        user?.cateringBusinessDetails ??
        user?.venueBusinessDetails ??
        user?.salonBusinessDetails ??
        user?.cakeBusinessDetails ??
        user?.mehndiBusinessDetails ??
        user?.soundBusinessDetails ??
        user?.genericBusinessDetails ??
        undefined,
    };
  }

  // =========================================================
  // UPDATE PUSH TOKEN
  // =========================================================

  async updatePushToken(
    dto:
      UpdatePushTokenDto,
  ) {
    const user =
      await this.userModel.findById(
        dto.userId,
      );

    if (!user) {
      throw new NotFoundException(
        'User not found',
      );
    }

    console.log(dto);

    user.pushToken =
      dto.token;

    return await user.save();
  }

  // =========================================================
  // GET PUSH TOKEN
  // =========================================================

  async getUserPushToken(
    userId: string,
  ): Promise<string> {
    const user =
      await this.userModel
        .findById(userId)
        .select(
          'pushToken',
        );

    if (!user) {
      throw new NotFoundException(
        `User with ID ${userId} not found`,
      );
    }

    if (!user.pushToken) {
      throw new NotFoundException(
        `Push token not found for user ID ${userId}`,
      );
    }

    return user.pushToken;
  }
}
