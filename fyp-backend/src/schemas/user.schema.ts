import { APPOINTMENT_TIMINGS, type AppointmentTiming } from '../vendor-availability/appointment-candidates';
import { PRICING_METHODS, PricingMethod } from '../common/utils/package-pricing';
//fyp-backend/src/schemas/user.schema.ts
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import {
  Document,
  Schema as MongooseSchema,
  Types,
} from 'mongoose';
import { ContactDetails, ContactDetailsSchema } from './contact-details.schema';


@Schema({ discriminatorKey: 'type' }) // Add discriminator key to the base schema
export class BusinessDetails extends Document {
  @Prop({ type: String, enum: ['PKR', 'USD'], default: 'PKR' })
  currency?: 'PKR' | 'USD';

}

export const BusinessDetailsSchema = SchemaFactory.createForClass(BusinessDetails);

// ==========================================
// Photographer Business Details Schema
// ==========================================

@Schema()
export class PhotographerBusinessDetails extends BusinessDetails {

  // ===============================
  // Photography Services
  // ===============================

  @Prop({
    type: [String],
    enum: [
      'WEDDING',
      'PRE-WEDDING',
      'ENGAGEMENT',
      'BIRTHDAY',
      'CORPORATE',
      'CINEMATIC',
    ],
    default: [],
  })
  photographyTypes: string[];

  // ===============================
  // Equipment
  // ===============================

  @Prop({
    type: [String],
    enum: [
      'DSLR',
      'DRONE',
      '4K VIDEO',
      'LIGHTING',
      'GIMBAL',
    ],
    default: [],
  })
  equipment: string[];

  // ===============================
  // Editing Services
  // ===============================

  @Prop({
    type: [String],
    enum: [
      'PHOTO EDITING',
      'VIDEO EDITING',
      'ALBUM DESIGN',
      'REELS',
    ],
    default: [],
  })
  editingServices: string[];

  // ===============================
  // Photography Team
  // ===============================

  @Prop({
    type: [String],
    enum: ['MALE', 'FEMALE', 'TRANSGENDER'],
    default: [],
  })
  staffGender: string[];

  // ===============================
  // Photography Style
  // ===============================

  @Prop({
    type: [String],
    enum: [
      'TRADITIONAL',
      'CANDID',
      'CINEMATIC',
      'DOCUMENTARY',
    ],
    default: [],
  })
  photoStyle: string[];

  // ===============================
  // Travels To Client
  // ===============================

  @Prop({
    type: Boolean,
    required: true,
  })
  travelsToClientHome: boolean;

  // ===============================
  // Delivery Time
  // ===============================

  @Prop({
    enum: [
      '2 DAYS',
      '5 DAYS',
      '1 WEEK',
      '2 WEEKS',
    ],
    required: true,
  })
  deliveryTime: string;

  // ===============================
  // City Covered
  // ===============================

  @Prop()
cityCovered?: string;

  // ===============================
  // Description
  // ===============================

  @Prop({
    required: true,
  })
  description: string;

  // ===============================
  // Additional Information
  // ===============================

  @Prop()
  additionalInfo?: string;

  // ===============================
  // Down Payment Type
  // ===============================

  @Prop({
    enum: ['PERCENTAGE', 'FIXED'],
    default: 'PERCENTAGE',
  })
  downPaymentType: string;

  // ===============================
  // Down Payment
  // ===============================

  @Prop({
    required: true,
  })
  downPayment: number;

  // ===============================
  // Covid Safety
  // ===============================

  @Prop({
    enum: ['YES', 'NO'],
    required: true,
  })
  covidCompliant: string;

  // ===============================
  // Refund Policy
  // ===============================

  @Prop({
    enum: [
      'REFUNDABLE',
      'NON-REFUNDABLE',
      'PARTIALLY REFUNDABLE',
    ],
    required: true,
  })
  covidRefundPolicy: string;
}

export const PhotographerBusinessDetailsSchema =
  SchemaFactory.createForClass(
    PhotographerBusinessDetails,
  );

@Schema()
export class SalonBusinessDetails extends BusinessDetails {
  @Prop({
    type: String,
    enum: ['SOLO', 'SALON', 'HOME-BASED SALON'],
    required: true,
  })
  staffType: string;

  @Prop({ required: true })
  expertise: string;

  @Prop({ type: Boolean, required: true })
  travelsToClientHome: boolean;

  @Prop()
  cityCovered?: string;

  @Prop({
    type: [String],
    enum: ['MALE', 'FEMALE', 'TRANSGENDER'],
    default: [],
  })
  staffGender: string[];

  @Prop({ required: true })
  description: string;

  @Prop()
  additionalInfo?: string;

  @Prop({ enum: ['PERCENTAGE', 'FIXED'], default: 'PERCENTAGE' })
  downPaymentType: string;

  @Prop({ required: true })
  downPayment: number;

  @Prop({ enum: ['YES', 'NO'], required: true })
  covidCompliant: string;

  @Prop({
    enum: ['REFUNDABLE', 'NON-REFUNDABLE', 'PARTIALLY REFUNDABLE'],
    required: true,
  })
  cancellationPolicy: string;
}

export const SalonBusinessDetailsSchema = SchemaFactory.createForClass(
  SalonBusinessDetails,
);

@Schema()
export class CateringBusinessDetails extends BusinessDetails {

  @Prop({
    type: [String],
    enum: [
      'WEDDING',
      'ENGAGEMENT',
      'BIRTHDAY',
      'CORPORATE',
      'BBQ',
      'BUFFET',
    ],
    default: [],
  })
  expertise: string[];

  @Prop({ type: Boolean, required: true })
  travelsToClientHome: boolean;

  @Prop()
  cityCovered?: string;

  @Prop({
    type: [String],
    enum: ['MALE', 'FEMALE', 'TRANSGENDER'],
    default: [],
  })
  staff: string[];

  @Prop({ default: false })
  provideFoodTesting: boolean;

  @Prop({ default: false })
  provideDecoration: boolean;

  @Prop({ default: false })
  provideSoundSystem: boolean;

  @Prop({ default: false })
  provideSeatingArrangement: boolean;

  @Prop({ default: false })
  provideWaiters: boolean;

  @Prop({ default: false })
  provideCutleryAndPlates: boolean;

  @Prop({ required: true })
  description: string;

  @Prop()
  additionalInfo?: string;

  @Prop({
    enum: ['PERCENTAGE', 'FIXED'],
    default: 'PERCENTAGE',
  })
  downPaymentType: string;

  @Prop({ required: true })
  downPayment: number;

  @Prop({
    enum: [
      'REFUNDABLE',
      'NON-REFUNDABLE',
      'PARTIALLY REFUNDABLE',
    ],
    required: true,
  })
  cancellationPolicy: string;

  @Prop({
    enum: ['YES', 'NO'],
    required: true,
  })
  covidCompliant: string;
}
// Repeat similarly for CateringBusinessDetails and VenueBusinessDetails
export const CateringBusinessDetailsSchema = SchemaFactory.createForClass(
  CateringBusinessDetails,
);

@Schema()
export class VenueBusinessDetails extends BusinessDetails {
  @Prop({
  type: [String],
  enum: ['HALL', 'OUTDOOR', 'MARQUEE/BANQUET'],
  default: [],
})
typeOfVenue: string[];

  @Prop({ required: true })
  expertise: string;

  @Prop({ required: true })
  amenities: string;

  @Prop()
  maximumPeopleCapacity: number;

  @Prop({
    type: [String],
    enum: ['INTERNAL', 'EXTERNAL'],
    default: [],
  })
  catering: string[];               // <-- now multi-select

  @Prop({ type: Boolean, required: true })
  parking: boolean;

  @Prop({
    type: [String],
    enum: ['MALE', 'FEMALE', 'TRANSGENDER'],
    default: [],
  })
  staff: string[];                  // <-- now multi-select

  @Prop({ required: true })
  description: string;

  @Prop()
  additionalInfo?: string;

  @Prop({ enum: ['PERCENTAGE', 'FIXED'], default: 'PERCENTAGE' })
  downPaymentType: string;

  @Prop({ required: true })
  downPayment: number;

  @Prop({
    enum: ['REFUNDABLE', 'NON-REFUNDABLE', 'PARTIALLY REFUNDABLE'],
    required: true,
  })
  cancellationPolicy: string;

  @Prop({ enum: ['YES', 'NO'], required: true })
  covidCompliant: string;
}

export const VenueBusinessDetailsSchema = SchemaFactory.createForClass(
  VenueBusinessDetails,
);

@Schema()
export class CakeBusinessDetails extends BusinessDetails {

  @Prop({
    type: [String],
    default: [],
  })
  cakeTypes: string[];

  @Prop()
  expertise: string;

  @Prop()
  cityCovered?: string;

  @Prop({
    type: [String],
    default: [],
  })
  deliveryOptions: string[];

  @Prop()
  deliveryToHome: boolean;

  @Prop()
  description: string;

  @Prop()
  additionalInfo: string;

    @Prop({
    enum: ['PERCENTAGE', 'FIXED'],
    default: 'PERCENTAGE',
  })
  downPaymentType: string;

  @Prop()
  downPayment: number;

  @Prop()
  cancellationPolicy: string;

  @Prop()
  covidCompliant: string;
}

export const CakeBusinessDetailsSchema =
  SchemaFactory.createForClass(CakeBusinessDetails);

@Schema()
export class MehndiBusinessDetails extends BusinessDetails {
  @Prop({
    type: [String],
    enum: ['BRIDAL', 'PARTY', 'ARABIC', 'GLITTER'],
    default: [],
  })
  mehndiType: string[];

  @Prop({ type: Boolean, required: true })
  travelsToClientHome: boolean;

  @Prop()
  cityCovered?: string;

  @Prop({
    type: [String],
    enum: ['MALE', 'FEMALE', 'TRANSGENDER'],
    default: [],
  })
  staffGender: string[];

  @Prop({ required: true })
  description: string;

  @Prop()
  additionalInfo?: string;

  @Prop({ enum: ['PERCENTAGE', 'FIXED'], default: 'PERCENTAGE' })
  downPaymentType: string;

  @Prop({ required: true })
  downPayment: number;

  @Prop({ enum: ['YES', 'NO'], required: true })
  covidCompliant: string;

  @Prop({
    enum: ['REFUNDABLE', 'NON-REFUNDABLE', 'PARTIALLY REFUNDABLE'],
    required: true,
  })
  cancellationPolicy: string;
}

export const MehndiBusinessDetailsSchema = SchemaFactory.createForClass(
  MehndiBusinessDetails,
);

@Schema()
export class SoundBusinessDetails extends BusinessDetails {
  @Prop({
    type: [String],
    enum: ['WEDDING DJ', 'PARTY DJ', 'CORPORATE', 'LIVE BAND'],
    default: [],
  })
  soundType: string[];

  @Prop({
    type: [String],
    enum: ['SPEAKERS', 'MICROPHONE', 'LIGHTING', 'DJ CONSOLE', 'PROJECTOR'],
    default: [],
  })
  equipmentProvided: string[];

  @Prop({ type: Boolean, required: true })
  travelsToClientHome: boolean;

  @Prop()
  cityCovered?: string;

  @Prop({
    type: [String],
    enum: ['MALE', 'FEMALE', 'TRANSGENDER'],
    default: [],
  })
  staffGender: string[];

  @Prop({ required: true })
  description: string;

  @Prop()
  additionalInfo?: string;

  @Prop({ enum: ['PERCENTAGE', 'FIXED'], default: 'PERCENTAGE' })
  downPaymentType: string;

  @Prop({ required: true })
  downPayment: number;

  @Prop({ enum: ['YES', 'NO'], required: true })
  covidCompliant: string;

  @Prop({
    enum: ['REFUNDABLE', 'NON-REFUNDABLE', 'PARTIALLY REFUNDABLE'],
    required: true,
  })
  cancellationPolicy: string;
}

export const SoundBusinessDetailsSchema = SchemaFactory.createForClass(
  SoundBusinessDetails,
);

// ==========================================
// Generic Business Details
// Future / database-driven categories
// ==========================================

@Schema({ _id: false })
export class GenericBusinessDetails {
  @Prop({ type: String, enum: ['PKR', 'USD'], default: 'PKR' })
  currency?: 'PKR' | 'USD';

  @Prop({ required: true, trim: true })
  description: string;

  @Prop({ trim: true })
  cityCovered?: string;

  @Prop({ trim: true })
  additionalInfo?: string;

  @Prop({ type: Boolean })
  travelsToClientHome?: boolean;

  @Prop({
    enum: ['PERCENTAGE', 'FIXED'],
    default: 'PERCENTAGE',
  })
  downPaymentType?: string;

  @Prop({ min: 0 })
  downPayment?: number;

  @Prop({
    enum: [
      'REFUNDABLE',
      'NON-REFUNDABLE',
      'PARTIALLY REFUNDABLE',
    ],
  })
  cancellationPolicy?: string;

  /**
   * Optional category-specific values that don't justify
   * creating another hard-coded User schema field.
   */
  @Prop({
    type: MongooseSchema.Types.Mixed,
    default: {},
  })
  customFields?: Record<string, unknown>;
}

export const GenericBusinessDetailsSchema =
  SchemaFactory.createForClass(
    GenericBusinessDetails,
  );
// ==========================================
// Vendor Availability Settings
// ==========================================

@Schema({ _id: false })
export class WorkingDay {
  @Prop({
    required: true,
    enum: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'],
  })
  day: string;

  @Prop({ default: true })
  enabled: boolean;
}

export const WorkingDaySchema = SchemaFactory.createForClass(WorkingDay);

// ==========================================
// NEW: Multi-slot day config (Phase 1 gap fix)
// ==========================================

@Schema({ _id: false })
export class TimeSlot {
  @Prop({ required: true })
  start: string; // "HH:mm"

  @Prop({ required: true })
  end: string; // "HH:mm"
}

export const TimeSlotSchema = SchemaFactory.createForClass(TimeSlot);

@Schema({ _id: false })
export class DaySlotConfig {
  @Prop({
    required: true,
    enum: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'],
  })
  day: string;

  @Prop({ default: true })
  enabled: boolean;

  // Multiple working windows for this day
  @Prop({ type: [TimeSlotSchema], default: [] })
  slots: TimeSlot[];

    // Per-day booking notice override.
  // How many minutes before the event this day's slots
  // can still be booked. Empty = use vendor-wide
  // advanceNoticeOptionsMinutes instead.
  @Prop({ type: [Number], default: [] })
  advanceNoticeOptionsMinutes: number[];
}
  

export const DaySlotConfigSchema = SchemaFactory.createForClass(DaySlotConfig);

@Schema({ _id: false })
export class VendorAvailabilitySettings {
  @Prop({
    type: [WorkingDaySchema],
    default: () =>
      ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'].map((day) => ({
        day,
        enabled: true,
      })),
  })
  workingDays: WorkingDay[];

  @Prop({ default: '09:00' })
  workingHoursStart: string;

  @Prop({ default: '18:00' })
  workingHoursEnd: string;

  @Prop({ type: [Date], default: [] })
  blockedDates: Date[];

  @Prop({ type: [{ _id: false, date: String, reason: String }], default: [] })
  blockedDateReasons: { date: string; reason: string }[];

  @Prop({
    enum: [0, 30, 60, 120, 240, 480, 1440, 2880],
    default: 0,
  })
  minimumAdvanceMinutes: number;

  @Prop({ default: 1, min: 1, validate: Number.isSafeInteger })
  maxConcurrentBookings: number;

  // Vendor-wide default maximum event duration.
  // null = no maximum duration.
  // A day's maxEventDurationMinutes overrides this value.
  @Prop({ type: [Number], default: [] })
advanceNoticeOptionsMinutes: number[];

  // Multiple working slots + optional per-day event duration cap
  @Prop({ type: [DaySlotConfigSchema], default: [] })
  daySlots: DaySlotConfig[];
}

export const VendorAvailabilitySettingsSchema =
  SchemaFactory.createForClass(VendorAvailabilitySettings);

// ==========================================
// Package Duration Option
// ==========================================

@Schema({ _id: false })
export class PackageDurationOption {
  @Prop({ required: true, min: 1 })
  value: number;

  @Prop({
    required: true,
    enum: ['HOURS', 'DAYS'],
  })
  unit: 'HOURS' | 'DAYS';

  @Prop({ required: true, min: 0 })
  price: number;
}

export const PackageDurationOptionSchema =
  SchemaFactory.createForClass(PackageDurationOption);


// Stored packages can retain this value until the vendor chooses a supported type.
export const RETIRED_PACKAGE_BOOKING_TYPE = 'CUSTOM';

export enum PackageBookingType {
  DURATION_BASED = 'DURATION_BASED',
  TIME_SLOT_BASED = 'TIME_SLOT_BASED',
  DELIVERY_BASED = 'DELIVERY_BASED',
  SETUP_BASED = 'SETUP_BASED',
}

// ==========================================
// Vendor Package
// ==========================================

@Schema()
export class Package {
  @Prop({ type: String, enum: ['PKR', 'USD'], default: 'PKR' })
  currency?: 'PKR' | 'USD';

  @Prop({ type: String, enum: PRICING_METHODS })
  pricingMethod?: PricingMethod;

  @Prop({ type: Number, min: 1 })
  groupSize?: number | null;

  @Prop({ type: String, enum: ['PERSON', 'GROUP', 'VEHICLE', 'TEAM', 'SETUP'] })
  capacityUnit?: 'PERSON' | 'GROUP' | 'VEHICLE' | 'TEAM' | 'SETUP';

  @Prop({ type: Number, min: 1 })
  maxPeoplePerBooking?: number;

  @Prop({ type: Number, min: 1 })
  maxUnitsPerBooking?: number;

  @Prop({ type: Number, min: 1 })
  availableParallelUnits?: number;
  @Prop({ enum: ['kg', 'g', 'lb', 'oz'] }) deliveryWeightUnit?: 'kg' | 'g' | 'lb' | 'oz';
  @Prop({ enum: ['FREE', 'PAID'] }) deliveryFeeType?: 'FREE' | 'PAID';
  @Prop({ min: 0 }) deliveryFee?: number;
  @Prop() deliveryExtraWeightEnabled?: boolean;
  @Prop({ min: 0 }) deliveryIncludedWeightKg?: number;
  @Prop({ min: 0 }) deliveryExtraFeePerKg?: number;
  @Prop({ min: 0 }) deliveryWeightKg?: number;
  @Prop({ enum: ['PACKAGE', 'PER_GUEST'] }) deliveryWeightBasis?: 'PACKAGE' | 'PER_GUEST';
  @Prop({ min: 1, max: 1440 }) deliveryReserveMinutes?: number;

  @Prop({ required: true })
  packageName: string;

  @Prop({ default: '' })
  description: string;

  // Old packages ke liye backward compatibility
  @Prop({ required: false, min: 0 })
  price?: number;

  // Phase 12: package can be disabled without deleting booking history.
  // Missing legacy value is treated as active by final booking validation.
  @Prop({ type: Boolean, default: true })
  isActive: boolean;

     @Prop({ required: true })
  services: string;

  // Defines how this package consumes vendor availability.
  // Optional for backward compatibility with existing packages.
  @Prop({
    type: String,
    enum: [...Object.values(PackageBookingType), RETIRED_PACKAGE_BOOKING_TYPE],
    required: false,
  })
  bookingType?: PackageBookingType | typeof RETIRED_PACKAGE_BOOKING_TYPE;

  // Fixed amount of vendor time required where applicable.
  // Existing DURATION_BASED packages continue using durations[].
  @Prop({ required: false, min: 1 })
  requiredServiceDurationMinutes?: number;

  @Prop({ type: String, enum: [...APPOINTMENT_TIMINGS] })
  appointmentTiming?: AppointmentTiming;

  @Prop({ type: Number, min: 1 })
  duringEventDurationMinutes?: number | null;

  // Optional service window relative to the event start.
  // Negative = before event, positive = after event.
  @Prop({ required: false })
  serviceWindowStartOffsetMinutes?: number;

  @Prop({ required: false })
  serviceWindowEndOffsetMinutes?: number;

  // Fixed duration options
  @Prop({
    type: [PackageDurationOptionSchema],
    default: [],
  })
  durations: PackageDurationOption[];

  // Time covered by the base package price.
  @Prop({ required: false, min: 1 })
  baseIncludedDurationMinutes?: number;

  // Custom duration allow karni hai ya nahi
  @Prop({ default: false })
  allowCustomDuration: boolean;

  // Custom duration ki calculation kis unit mein hogi
  @Prop({
    enum: ['HOURS', 'DAYS'],
    required: false,
  })
  customDurationUnit?: 'HOURS' | 'DAYS';

  // Custom duration ki base rate
  // Example:
  // 20,000 per hour
  // ya 180,000 per day
  @Prop({ required: false, min: 0 })
  customDurationRate?: number;

  // Package-specific images
  @Prop({
    type: [String],
    default: [],
  })
  images: string[];
}

export const PackageSchema = SchemaFactory.createForClass(Package);

export enum VendorApprovalStatus {
  INCOMPLETE = 'INCOMPLETE',
  PENDING_REVIEW = 'PENDING_REVIEW',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

@Schema({ timestamps: true })
export class User extends Document {
  @Prop({ type: String, enum: ['ACTIVE', 'BLOCKED'], default: 'ACTIVE' })
  clientAccessStatus?: 'ACTIVE' | 'BLOCKED';

  @Prop({ type: String, select: false })
  clientBlockReason?: string;

  @Prop({ type: Date })
  clientBlockedAt?: Date;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', select: false })
  clientBlockedBy?: Types.ObjectId;

  @Prop({ type: Number, default: 0 })
  clientSessionVersion?: number;


  @Prop()
  user_id: string;

  @Prop({ required: true })
  email: string;

  @Prop()
  password?: string;

  // 🔵 NEW (Phase 7.1) — presence tracking
  @Prop({ default: false })
  isOnline: boolean;

  @Prop({ type: Date, default: null })
  lastSeen: Date | null;

  @Prop()
  name: string;

  // Account profile photo uploaded during signup
  @Prop({ type: String, default: null })
  profileImage?: string | null;

  @Prop()
  phone_number: string;

  @Prop()
  city: string;

  @Prop({
  type: MongooseSchema.Types.ObjectId,
  ref: 'City',
  default: null,
  index: true,
})
clientCityId?: Types.ObjectId | null;

  @Prop({ enum: ['PK', 'US'] })
  marketplaceCountryCode?: string;

  @Prop()
  role: string;

    @Prop({
    type: String,
    enum: Object.values(VendorApprovalStatus),
    default: VendorApprovalStatus.INCOMPLETE,
    index: true,
  })
  vendorApprovalStatus: VendorApprovalStatus;

  @Prop({
    type: Date,
    default: null,
  })
  vendorApprovalSubmittedAt?: Date | null;

  @Prop({
    type: Date,
    default: null,
  })
  vendorApprovalReviewedAt?: Date | null;

  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'User',
    default: null,
  })
  vendorApprovalReviewedBy?: Types.ObjectId | null;

  @Prop({
    type: String,
    trim: true,
    default: null,
  })
  vendorApprovalRejectionReason?: string | null;

  @Prop()
  created_at: Date;

  @Prop()
  provider?: string;

  @Prop()
  providerId?: string;

  @Prop()
  pushToken?: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Category' })
  buisnessCategory?: any;

  @Prop({
  type: [
    {
      type: MongooseSchema.Types.ObjectId,
      ref: 'City',
    },
  ],
  default: [],
  index: true,
})
serviceLocationCityIds: Types.ObjectId[];

@Prop({
  type: MongooseSchema.Types.ObjectId,
  ref: 'City',
  default: null,
})
businessCityId?: Types.ObjectId | null;

@Prop({
  type: String,
  trim: true,
  default: '',
})
businessAddress?: string;

  @Prop({ type: ContactDetailsSchema })
  contactDetails?: ContactDetails;

  @Prop({ type: SalonBusinessDetailsSchema })
  salonBusinessDetails?: SalonBusinessDetails;

  @Prop({ type: VenueBusinessDetailsSchema })
  venueBusinessDetails?: VenueBusinessDetails;

  @Prop({ type: CateringBusinessDetailsSchema })
  cateringBusinessDetails?: CateringBusinessDetails;

  @Prop({ type: PhotographerBusinessDetailsSchema })
  photographerBusinessDetails?: PhotographerBusinessDetails;

  @Prop({ type: CakeBusinessDetailsSchema })
cakeBusinessDetails?: CakeBusinessDetails;

  @Prop({ type: MehndiBusinessDetailsSchema })
  mehndiBusinessDetails?: MehndiBusinessDetails;

 @Prop({ type: SoundBusinessDetailsSchema })
soundBusinessDetails?: SoundBusinessDetails;

/**
 * Used by all future categories that do not require
 * one of the legacy specialized detail schemas.
 */
@Prop({ type: GenericBusinessDetailsSchema })
genericBusinessDetails?: GenericBusinessDetails;

@Prop({ type: [PackageSchema], default: [] })
packages: Package[];

@Prop({ type: Number, default: 0 })
bookingConcurrencyVersion: number;

    @Prop({
    type: VendorAvailabilitySettingsSchema,
    default: () => ({}),
  })
  availabilitySettings?: VendorAvailabilitySettings;

  @Prop({ type: [String], default: [] })
    images: string[];

  @Prop()
  coverImage: string;
}

export const UserSchema = SchemaFactory.createForClass(User);

// Define Discriminators on the BusinessDetails Schema
export const PhotographerDiscriminator = BusinessDetailsSchema.discriminator(
  'Photographer',
  PhotographerBusinessDetailsSchema,
);

export const SalonDiscriminator = BusinessDetailsSchema.discriminator(
  'Salon',
  SalonBusinessDetailsSchema,
);

export const CateringDiscriminator = BusinessDetailsSchema.discriminator(
  'Catering',
  CateringBusinessDetailsSchema,
);

export const VenueDiscriminator = BusinessDetailsSchema.discriminator(
  'Venue',
  VenueBusinessDetailsSchema,
);

export const CakeDiscriminator = BusinessDetailsSchema.discriminator(
  'Cake',
  CakeBusinessDetailsSchema,
);

export const MehndiDiscriminator = BusinessDetailsSchema.discriminator(
  'Mehndi',
  MehndiBusinessDetailsSchema,
);

export const SoundDiscriminator = BusinessDetailsSchema.discriminator(
  'Sound',
  SoundBusinessDetailsSchema,
);