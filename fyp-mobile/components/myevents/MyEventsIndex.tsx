import VendorScheduleProposal from '../booking/VendorScheduleProposal';
import { currencySymbol, currencyOf, formatMoney } from '@/utils/currency';
import { eventLocalDateTime, formatBookingCountdown, bookingDateKey, bookingTimeZone, formatBookingDate, formatBookingTime, formatCalendarDate, formatBookingDateTime } from '@/utils/bookingTimezone';
import { deliveryDateTime } from '@/utils/deliveryBooking';
import DeliveryDetails from '@/components/booking/DeliveryDetails';
import { reportMarketplaceLoadError } from '@/services/reportMarketplaceLoadError';
import BookingUserGuide from '../guides/BookingUserGuide';
import BookingActivity from '../booking/BookingActivity';
import CancellationReplacementActions from '../booking/CancellationReplacementActions';
import useRefundUpdates from '@/hooks/useRefundUpdates';
import BookingCancellationDetails from '../booking/BookingCancellationDetails';
//fyp-mobile/components/myevents/MyEventsIndex.tsx
import ClientCancellationReview from '../cancellation/ClientCancellationReview';
import createConversation from '@/services/createConversation';
import getVendorOrders from '@/services/getVendorOrders';
import getVendorById from '@/services/getVendorById';
import getAllCategories from '@/services/getAllCategories';
import getPaymentStatus from '@/services/getPaymentStatus';
import { getRescheduleRequests, resolvePartialReschedule } from '@/services/rescheduleBooking';
import { createBookingDraftStore, getUserData, getSecureData, saveSecureData } from '@/store';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  LayoutAnimation,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  UIManager,
  View,
} from 'react-native';
import BottomNavigationFinal from '../dashboard/BottomNavigationFinal';

const getVendorBookingCategory = (booking: any): string => {
  const category = booking?.vendorId?.buisnessCategory;
  return category?.name || category?.categoryName || booking?.bookingChatService ||
    booking?.resolvedCategoryName || category?.normalizedName || '';
};

const getCategoryId = (vendor: any): string => {
  const category = vendor?.buisnessCategory ?? vendor?.categoryId;
  return String(category?._id ?? (typeof category === 'string' ? category : ''));
};

const getBookingVendorId = (booking: any): string =>
  String(booking?.vendorId?._id ?? (typeof booking?.vendorId === 'string' ? booking.vendorId : ''));

const groupBookingsByVendor = (bookings: any[]) => {
  const groups = new Map<string, any[]>();
  for (const booking of bookings) {
    const key = getBookingVendorId(booking) || `booking-${booking._id}`;
    const packages = groups.get(key) ?? [];
    packages.push(booking);
    groups.set(key, packages);
  }
  return groups;
};


async function resolveBookingCategories(events: Awaited<ReturnType<typeof getVendorOrders>>) {
  const bookings = events.flatMap(event => event.vendorOrders || []);
  const missing = bookings.filter(booking => !getVendorBookingCategory(booking));
  if (!missing.length) return new Map<string, string>();

  const vendorIds = [...new Set(missing
    .filter(booking => !getCategoryId(booking.vendorId))
    .map(getBookingVendorId)
    .filter(Boolean))];

  const [catalog, profiles] = await Promise.all([
    getAllCategories().catch(() => []),
    Promise.all(vendorIds.map(async id => [id, await getVendorById(id).catch(() => null)] as const)),
  ]);
  const names = new Map<string, string>();
  for (const category of Array.isArray(catalog) ? catalog : []) {
    if (category?._id && category?.name) names.set(String(category._id), category.name);
  }
  const vendors = new Map(profiles);

  const resolved = new Map<string, string>();
  for (const booking of missing) {
    const vendor = vendors.get(getBookingVendorId(booking));
    const categoryId = getCategoryId(booking.vendorId) || getCategoryId(vendor);
    const name = vendor?.buisnessCategory?.name || vendor?.categoryName || names.get(categoryId);
    if (name) resolved.set(booking._id, name);
  }
  return resolved;
}

// Large system font sizes ko limit karo taake layout na tootay
(Text as any).defaultProps = {
  ...((Text as any).defaultProps || {}),
  maxFontSizeMultiplier: 1.2,
};

if (
  Platform.OS === 'android' &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

// ───────────────────────── Theme ─────────────────────────
const COLORS = {
  primary: '#7B2869',
  primaryDark: '#3D1233',
  primarySoft: '#F1DDEB',
  bg: '#F8EAF2',
  surface: '#FFFFFF',
  surfaceTint: '#FFF8FC',
  vendorSurface: '#FBF4F8',
  border: '#F0DCE7',
  muted: '#8B7188',
  text: '#3D1233',
  success: '#28a745',
  danger: '#dc3545',
};

const vendorStatusStyleMap: Record<string, { bg: string; text: string; icon: any }> = {
  pending: { bg: '#FFF3CD', text: '#B8860B', icon: 'time-outline' },
  accepted: { bg: '#E7F0FF', text: '#007AFF', icon: 'checkmark-circle-outline' },
  completed: { bg: '#E6F7EA', text: '#28a745', icon: 'checkmark-done-outline' },
  cancelled: { bg: '#FDEAEC', text: '#dc3545', icon: 'close-circle-outline' },
};

const paymentChipMap: Record<string, { bg: string; text: string }> = {
  PAID: { bg: '#E6F7EA', text: '#278A4B' },
  PARTIALLY_PAID: { bg: '#E7F0FF', text: '#007AFF' },
  PAYMENT_REQUIRED: { bg: '#FFF3CD', text: '#9A6B00' },
  PAYMENT_FAILED: { bg: '#FDEAEC', text: '#DC3545' },
  PAYMENT_EXPIRED: { bg: '#FFF3CD', text: '#9A6B00' },
};

/**
 * Client My Events shows the current booking composition only.
 * Inactive vendor orders stay in backend/order history and reschedule history,
 * but are excluded from the active vendor list, count and displayed event total.
 */
const isActiveVendorOrder = (vendor: any) => {
  const status = String(vendor?.status || '').toLowerCase();
  const replacementOutcome = String(vendor?.replacementOutcome || '').toUpperCase();

  return (
    !['cancelled', 'cancelled_by_vendor', 'rejected', 'expired'].includes(status) &&
    String(vendor?.paymentStatus || '').toUpperCase() !== 'PAYMENT_EXPIRED' &&
    replacementOutcome !== 'NO_LONGER_ASSIGNED'
  );
};


// ───────────────────────── Small UI helpers ─────────────────────────
const EVENT_TABS = [
  { key: 'today', label: 'Today', empty: 'No events today.' },
  { key: 'upcoming', label: 'Upcoming', empty: 'No upcoming events.' },
  { key: 'payments', label: 'Payments', empty: 'No payments to make or verify.' },
  { key: 'past', label: 'History', empty: 'No past events.' },
] as const;

type EventTab = (typeof EVENT_TABS)[number]['key'];

const getEventTab = (event: any, now: number): Exclude<EventTab, 'payments'> => {
  const timeZone = bookingTimeZone(event);
  const today = bookingDateKey(new Date(now), timeZone);
  const start = new Date(event.eventStartDateTime).getTime();
  const end = new Date(event.eventEndDateTime).getTime();
  const date = typeof event.eventDate === 'string' ? event.eventDate.slice(0, 10) : '';
  const eventDay = date || (Number.isFinite(start) ? bookingDateKey(new Date(start), timeZone) : '');
  if (eventDay === today || (eventDay < today && start <= now && end > now)) return 'today';
  return eventDay && eventDay < today ? 'past' : 'upcoming';
};

const smoothLayout = () =>
  LayoutAnimation.configureNext(LayoutAnimation.create(220, 'easeInEaseOut', 'opacity'));

/** One-time soft entrance for each event card. */
const FadeInUp = ({ index, children }: { index: number; children: React.ReactNode }) => {
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.timing(progress, {
      toValue: 1,
      duration: 420,
      delay: Math.min(index, 5) * 80,
      useNativeDriver: true,
    }).start();
  }, [index, progress]);

  return (
    <Animated.View
      style={{
        opacity: progress,
        transform: [
          {
            translateY: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [20, 0],
            }),
          },
        ],
      }}
    >
      {children}
    </Animated.View>
  );
};

/** Compact tile used in the event details grid. */
const InfoTile = ({
  icon,
  label,
  value,
}: {
  icon: any;
  label: string;
  value: string;
}) => (
  <View style={styles.infoTile}>
    <View style={styles.infoTileIcon}>
      <Ionicons name={icon} size={14} color={COLORS.primary} />
    </View>
    <View style={{ flex: 1 }}>
      <Text style={styles.infoTileLabel}>{label}</Text>
      <Text style={styles.infoTileValue} numberOfLines={2}>
        {value}
      </Text>
    </View>
  </View>
);

/** Label / value row used in the vendor details block. */
const DetailRow = ({ label, value }: { label: string; value: string }) => (
  <View style={styles.detailRow}>
    <Text style={styles.detailLabel}>{label}</Text>
    <Text style={styles.detailValue}>{value}</Text>
  </View>
);

const MyEventsScreen = () => {
  const [draft] = useState(createBookingDraftStore);
  const insets = useSafeAreaInsets();
  const [cancellingBooking, setCancellingBooking] = useState<{ id: string; name: string } | null>(null);
  const [events, setEvents] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [paymentBreakdowns, setPaymentBreakdowns] = useState<Record<string, any>>({});
  const [paymentNow, setPaymentNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setPaymentNow(Date.now()), 30000); return () => clearInterval(timer); }, []);
  const { orderId: targetOrderId } = useLocalSearchParams<{ orderId?: string }>();
  const [expandedEvents, setExpandedEvents] = useState<Record<string, boolean>>({});
  useFocusEffect(useCallback(() => { if (targetOrderId) setExpandedEvents(current => ({ ...current, [targetOrderId]: true })); }, [targetOrderId]));
  const [vendorInfoKey, setVendorInfoKey] = useState<string | null>(null);
  const [expandedSchedule, setExpandedSchedule] = useState<Record<string, boolean>>({});
  const [expandedVendors, setExpandedVendors] = useState<Record<string, boolean>>({});
  const [scheduleFinalizationErrors, setScheduleFinalizationErrors] = useState<Record<string, string>>({});
  const [rescheduleRequests, setRescheduleRequests] = useState<any[]>([]);
  const { refunds, refundLoading, refundError, loadRefunds } = useRefundUpdates(false);

  // Safely get the logged-in user, trying AsyncStorage first (where login
  // saves it via saveUserData), then falling back to SecureStore in case
  // some part of the app still saves it there.
  const resolveUser = async () => {
    const userFromAsync = await getUserData(); // already parsed, or null
    if (userFromAsync) return userFromAsync;

    const raw = await getSecureData('user');
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (e) {
      console.error('Failed to parse user from SecureStore:', e);
      return null;
    }
  };

  const fetchData = useCallback(async () => {
    void loadRefunds();
    setErrorMsg(null);
    try {
      const user = await resolveUser();
      if (!user || !user._id) {
        console.warn('No logged-in user found, cannot fetch events.');
        setErrorMsg('You need to be logged in to see your events.');
        setEvents([]);
        return;
      }
      const loadOrders = async () => {
        const pageSize = 50;
        const orders = await getVendorOrders('Organizer', user._id, undefined, pageSize);
        for (let offset = pageSize; orders.length === offset; offset += pageSize) {
          const page = await getVendorOrders('Organizer', user._id, undefined, pageSize, offset);
          orders.push(...page);
        }
        return orders;
      };
      const [ordersResult, requestsResult] = await Promise.allSettled([
        loadOrders(),
        getRescheduleRequests(),
      ]);
      if (ordersResult.status === 'rejected') throw ordersResult.reason;
      let fetchedEvents = ordersResult.value;
      const failures: Record<string, string> = {};
      try {
        if (requestsResult.status === 'rejected') throw requestsResult.reason;
        let requests = requestsResult.value;
        const groups = new Map<string, any[]>();
        const ownedOrders = new Set((fetchedEvents || []).map((event: any) => String(event._id)));
        for (const request of Array.isArray(requests) ? requests : []) {
          const orderId = String(request.orderId);
          if (!ownedOrders.has(orderId)) continue;
          const group = groups.get(orderId) ?? [];
          group.push(request);
          groups.set(orderId, group);
        }
        let attempted = false;
        for (const [orderId, rows] of groups) {
          const latest = rows.filter(row => String(row.requestGroupId) === String(rows[0].requestGroupId));
          if (!rows[0].requestGroupId || !latest.every(row => row.status === 'ACCEPTED' && ['PENDING', 'REPLACEMENT_REQUIRED'].includes(row.resolutionStatus || 'PENDING'))) continue;
          attempted = true;
          try {
            await resolvePartialReschedule(orderId, 'FINALIZE_ACCEPTED');
          } catch (error: any) {
            failures[orderId] = error?.message || 'Could not apply the new schedule.';
          }
        }
        if (attempted) {
          [requests, fetchedEvents] = await Promise.all([
            getRescheduleRequests(), loadOrders(),
          ]);
        }
        setRescheduleRequests(Array.isArray(requests) ? requests : []);
      } catch (error) {
        console.error('Could not load rescheduling requests:', error);
        setRescheduleRequests([]);
      }
      setScheduleFinalizationErrors(failures);

      setEvents(fetchedEvents || []);
      void resolveBookingCategories(fetchedEvents || []).then(categories => {
        if (!categories.size) return;
        setEvents(current => current.map(event => ({
          ...event,
          vendorOrders: event.vendorOrders?.map((booking: any) => {
            const resolvedCategoryName = categories.get(booking._id);
            return resolvedCategoryName ? { ...booking, resolvedCategoryName } : booking;
          }),
        })));
      }).catch(error => reportMarketplaceLoadError('Could not load booking categories', error));

      const paymentEntries = await Promise.all(
        (fetchedEvents || [])
          .flatMap((event: any) => event.vendorOrders || [])
          .filter((vendor: any) => {
            const status = String(vendor?.status || '').toLowerCase();
            return status === 'accepted' || status === 'completed';
          })
          .map(async (vendor: any) => {
            try {
              const breakdown = await getPaymentStatus(vendor._id);
              return [vendor._id, breakdown] as const;
            } catch (error) {
              console.error('Could not load payment breakdown:', vendor._id, error);
              return [vendor._id, null] as const;
            }
          }),
      );

      setPaymentBreakdowns(Object.fromEntries(paymentEntries));
    } catch (error) {
      console.error('Error fetching events:', error);
      setErrorMsg('Something went wrong while loading your events.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [loadRefunds]);

  // Refresh when returning from the reschedule form, so the request
  // details appear immediately without creating another request.
  useFocusEffect(
    useCallback(() => {
      void fetchData();
    }, [fetchData]),
  );

  const toggleEventDetails = (eventId: string, expanded: boolean) => {
    smoothLayout();
    setExpandedEvents((current) => ({
      ...current,
      [eventId]: !expanded,
    }));
  };

  const toggleVendorDetails = (vendorOrderId: string) => {
    smoothLayout();
    setExpandedVendors((current) => ({
      ...current,
      [vendorOrderId]: !current[vendorOrderId],
    }));
  };

  const formatDuration = (minutes?: number) => {
    const total = Number(minutes || 0);
    if (!total) return 'N/A';
    const hours = Math.floor(total / 60);
    const mins = total % 60;
    if (hours && mins) return `${hours} hr ${mins} min`;
    if (hours) return `${hours} hr`;
    return `${mins} min`;
  };

  // Date badge pieces (UI only)
  const getDateBadge = (value?: string | Date) => {
    if (!value) return { day: '--', month: '---' };
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return { day: '--', month: '---' };
    return {
      day: String(date.getUTCDate()),
      month: date.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }),
    };
  };

  const getDesiredServices = (event: any) => {
    const selectedServices = Array.isArray(event?.selectedCategoryIds)
      ? event.selectedCategoryIds
          .map(
            (category: any) =>
              category?.name || category?.categoryName || category?.normalizedName,
          )
          .filter(Boolean)
      : [];

    if (selectedServices.length > 0) {
      return [...new Set(selectedServices)].join(', ');
    }

    const vendorCategories = Array.isArray(event?.vendorOrders)
      ? event.vendorOrders
          .map(
            (vendorOrder: any) =>
              vendorOrder?.vendorId?.buisnessCategory?.name ||
              vendorOrder?.vendorId?.buisnessCategory?.categoryName ||
              vendorOrder?.vendorId?.buisnessCategory?.normalizedName,
          )
          .filter(Boolean)
      : [];

    return vendorCategories.length > 0 ? [...new Set(vendorCategories)].join(', ') : 'N/A';
  };

  const resolveRescheduleDecision = useCallback((orderId: string, action: 'KEEP_ORIGINAL' | 'CONTINUE_WITH_NEW_DATE') => {
    const keepOriginal = action === 'KEEP_ORIGINAL';
    Alert.alert(
      keepOriginal ? 'Keep original schedule?' : 'Continue with new date?',
      keepOriginal ? 'The original event and vendor schedules will stay unchanged.' : 'Your event will not move yet. Unavailable vendors must be resolved before the new schedule can be finalized.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: keepOriginal ? 'Keep Original' : 'Continue', onPress: async () => {
          try { await resolvePartialReschedule(orderId, action); await fetchData(); }
          catch (error: any) { Alert.alert('Could not update request', error?.message || 'Please try again.'); }
        } },
      ],
    );
  }, [fetchData]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchData();
  };

  const handleMessage = async (vendor: any, historyOnly = false, timeZone = 'UTC') => {
    try {
      const user = await resolveUser();
      if (!user || !user._id) {
        throw new Error('User not found');
      }
      const { chatId } = historyOnly ? { chatId: '' } : await createConversation(user._id, vendor?.vendorId?._id);

      const displayName =
        vendor?.vendorId?.contactDetails?.brandName || // brand name (agar backend business info bhi populate karta ho)
        vendor?.vendorId?.name || // fallback personal name
        'Conversation';

      await saveSecureData('chatId', chatId);
      await saveSecureData('receiverId', vendor?.vendorId?._id);
      await saveSecureData('receiverName', displayName);
      await saveSecureData('receiverAvatar', vendor?.vendorId?.contactDetails?.brandLogo || '');

      router.push({ pathname: "/message", params: { eventTimeZone: timeZone, ...(historyOnly ? {history: "true", bookingId: vendor._id} : {}) } });
    } catch (error) {
      reportMarketplaceLoadError('Booking chat unavailable', error);
      Alert.alert('Conversation unavailable', 'Please refresh this booking and try again.');
    }
  };

  const goToPayment = (vendorOrderId: string) =>
    router.push({
      pathname: '/paymentmethod',
      params: { vendorOrderId },
    });

  const [eventTab, setEventTab] = useState<EventTab>('today');

  const paymentActions = (event: any, vendorGroups: ReturnType<typeof groupBookingsByVendor>) => {
    if (rescheduleRequests.some(request => String(request.orderId) === String(event._id) &&
      ['PENDING', 'REPLACEMENT_REQUIRED'].includes(request.resolutionStatus || 'PENDING'))) return [];

    return Array.from(vendorGroups.values()).flatMap(packages => {
      const [vendor] = packages;
      const combined = packages.length > 1;
      const eligible = packages.flatMap(booking => {
        const payment = paymentBreakdowns[booking._id];
        const deadline = new Date(payment?.paymentDeadline ?? booking.paymentDeadline).getTime();
        const amount = Number(booking.downPaymentAmount);
        const status = String(payment?.paymentStatus ?? booking.paymentStatus).toUpperCase();
        if (String(booking.status).toLowerCase() !== 'accepted' ||
          !['PAYMENT_REQUIRED', 'PAYMENT_FAILED'].includes(status) ||
          payment?.pendingPayment || payment?.combinedDownPaymentReceipt || payment?.latestSuccessfulPayment ||
          (combined && !payment) || !(deadline > paymentNow) || !Number.isFinite(amount) || amount <= 0 ||
          currencyOf(booking) !== currencyOf(vendor)) return [];
        return [{ booking, deadline, cents: Math.round(amount * 100) }];
      });
      if (!eligible.length) return [];
      return [{
        vendor, combined, eligible,
        amount: eligible.reduce((sum, row) => sum + row.cents, 0) / 100,
        deadline: Math.min(...eligible.map(row => row.deadline)),
      }];
    });
  };

  const bookingPayment = (booking: any) => {
    const payment = paymentBreakdowns[booking._id];
    const status = String(payment?.paymentStatus ?? booking.paymentStatus ?? 'UNPAID').toUpperCase();
    const bookingStatus = String(booking.status).toLowerCase();
    const remainingAmount = Number(payment?.remainingAmount ?? booking.remainingAmount ??
      Math.max(Number(booking.finalAmount ?? booking.price ?? 0) - Number(booking.downPaymentAmount ?? 0), 0));
    return {
      pending: payment?.pendingPayment,
      remainingAmount,
      remainingDue: bookingStatus === 'completed' && status === 'PARTIALLY_PAID' &&
        Number.isFinite(remainingAmount) && remainingAmount > 0,
    };
  };

  const eventRows = events.map(event => {
    const bookings: any[] = Array.isArray(event.vendorOrders) ? event.vendorOrders.filter(isActiveVendorOrder) : [];
    const groups = groupBookingsByVendor(bookings);
    const actions = paymentActions(event, groups);
    const payments = bookings.map(bookingPayment);
    const due = actions.length > 0 || payments.some(payment => payment.remainingDue && !payment.pending);
    const inPayments = due || payments.some(payment => !!payment.pending);
    return { event, groups, actions, due, inPayments, tab: getEventTab(event, paymentNow) };
  });
  const paymentsDue = eventRows.filter(row => row.due).length;
  const targetRow = eventRows.find(row => String(row.event._id) === targetOrderId);
  const targetTab = targetRow?.inPayments && targetRow.tab === 'past' ? 'payments' : targetRow?.tab;
  useEffect(() => {
    if (targetTab) setEventTab(targetTab);
  }, [targetOrderId, targetTab]);
  const eventsByTab = {
    today: eventRows.filter(row => row.tab === 'today'),
    upcoming: eventRows.filter(row => row.tab === 'upcoming'),
    payments: eventRows.filter(row => row.inPayments),
    past: eventRows.filter(row => row.tab === 'past' && !row.inPayments),
  };
  const visibleEvents = eventsByTab[eventTab];
  const countdown = (deadline: number) =>
    deadline <= paymentNow ? 'Overdue' : `${Math.ceil((deadline - paymentNow) / 3600000)} hrs left`;
  const paidFor = (booking: any) => {
    const payment = paymentBreakdowns[booking._id];
    const status = String(payment?.paymentStatus ?? booking.paymentStatus).toUpperCase();
    const total = Number(booking.finalAmount ?? booking.price ?? 0);
    const paid = Number(payment?.paidAmount ?? (status === 'PAID' ? total :
      status === 'PARTIALLY_PAID' ? booking.downPaymentAmount ?? 0 : 0));
    return Math.max(0, Math.min(total, paid));
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      {/* Top bar */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 24) + 10 }]}>
        <TouchableOpacity
          testID="back-button"
          onPress={() => router.back()}
          style={styles.headerIconButton}
          activeOpacity={0.7}
        >
          <Ionicons name="chevron-back" size={22} color={COLORS.primary} />
        </TouchableOpacity>

        <Text style={styles.title}>My Events</Text>

        <View style={styles.headerIconButtonSpacer} />
      </View>

      <BookingUserGuide kind="clientEvents" primary={COLORS.primary} />
      <ScrollView
        style={styles.container}
        contentContainerStyle={{ paddingBottom: 120, flexGrow: 1 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={COLORS.primary}
            colors={[COLORS.primary]}
          />
        }
      >
        {loading ? (
          <View style={styles.centerState}>
            <View style={styles.stateIconWrap}>
              <ActivityIndicator size="large" color={COLORS.primary} />
            </View>
            <Text style={styles.centerStateText}>Loading your events...</Text>
          </View>
        ) : errorMsg ? (
          <View style={styles.centerState}>
            <View style={[styles.stateIconWrap, { backgroundColor: '#FDEAEC' }]}>
              <Ionicons name="alert-circle-outline" size={40} color={COLORS.danger} />
            </View>
            <Text style={styles.emptyTitle}>Couldn&apos;t load events</Text>
            <Text style={styles.centerStateText}>{errorMsg}</Text>
            <TouchableOpacity
              style={styles.retryButton}
              activeOpacity={0.85}
              onPress={() => {
                setLoading(true);
                fetchData();
              }}
            >
              <Ionicons name="refresh" size={14} color="#fff" />
              <Text style={styles.retryButtonText}>Try Again</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {/* Hero summary */}
            <View style={styles.hero}>
              <View style={styles.heroClip} pointerEvents="none">
                <View style={styles.heroCircleA} />
                <View style={styles.heroCircleB} />
              </View>

              <Text style={styles.heroGreeting}>Your planning at a glance</Text>

              <View style={styles.heroStatsRow}>
                <View style={styles.heroStat}>
                  <Text style={styles.heroStatValue}>{events.length}</Text>
                  <Text style={styles.heroStatLabel}>
                    {events.length === 1 ? 'Event' : 'Events'}
                  </Text>
                </View>

                <View style={styles.heroStatDivider} />
                <TouchableOpacity style={styles.heroStat} accessibilityRole="button"
                  accessibilityState={{ selected: eventTab === 'payments' }} onPress={() => setEventTab('payments')}>
                  <Text style={styles.heroStatValue}>{paymentsDue}</Text>
                  <Text style={styles.heroStatLabel}>Payments due</Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.eventTabs}>
              {EVENT_TABS.map(({ key: tab, label }) => (
                <TouchableOpacity key={tab} style={[styles.eventTab, eventTab === tab && styles.eventTabSelected]}
                  accessibilityRole="tab" accessibilityState={{ selected: eventTab === tab }}
                  onPress={() => setEventTab(tab)}>
                  <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.totalLabel, styles.eventTabText, eventTab === tab && styles.eventTabSelectedText]}>
                    {label} ({eventsByTab[tab].length})
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            {visibleEvents.length === 0 && (
              <View style={styles.tabEmptyCard}>
                <View style={styles.tabEmptyIcon}>
                  <Ionicons name={eventTab === 'payments' ? 'wallet-outline' : 'calendar-outline'} size={25} color={COLORS.primary} />
                </View>
                <Text style={[styles.emptyTitle, styles.tabEmptyTitle]}>
                  {EVENT_TABS.find(tab => tab.key === eventTab)?.empty}
                </Text>
              </View>
            )}
            {visibleEvents.map(({ event, groups: vendorGroups, actions }, eventIndex) => {
              const timeZone = bookingTimeZone(event);
              const eventExpanded = expandedEvents[event._id] ?? (eventTab === 'payments');
              const badge = getDateBadge(event.eventDate);
              const allVendorOrders: any[] = Array.isArray(event.vendorOrders)
                ? event.vendorOrders
                : [];
              const vendorOrders = allVendorOrders.filter(isActiveVendorOrder);
              const inactiveVendorOrders = allVendorOrders.filter(
                (vendor: any) => !isActiveVendorOrder(vendor),
              );
              const activeEventTotal = vendorOrders.reduce(
                (sum: number, vendor: any) =>
                  sum + Number(vendor?.finalAmount ?? vendor?.price ?? 0),
                0,
              );
              const pending = vendorOrders.filter(booking => String(booking.status).toLowerCase() === 'pending');
              const accepted = vendorOrders.filter(booking => ['accepted', 'completed'].includes(String(booking.status).toLowerCase()));
              const sumValue = (bookings: any[]) => bookings.reduce(
                (sum, booking) => sum + Number(booking.finalAmount ?? booking.price ?? 0), 0);
              const due = actions.reduce((sum, action) => sum + Math.round(action.amount * 100), 0) / 100;
              const money = (amount: number) => formatMoney(amount, currencyOf(event));
              const start = event.eventStartDateTime
                ? new Date(event.eventStartDateTime).getTime()
                : eventLocalDateTime(String(event.eventDate ?? '').slice(0, 10), String(event.eventTime ?? '').padStart(5, '0'), timeZone).getTime();
              const startsIn = formatBookingCountdown(start, paymentNow);
              const balanceGroups = new Map<string, typeof vendorOrders>();
              const combinedReceipts = new Map<string, { vendorOrderId: string; amount: number; currency: ReturnType<typeof currencyOf> }>();
              for (const booking of vendorOrders) {
                const breakdown = paymentBreakdowns[booking._id];
                const payment = bookingPayment(booking);
                if (breakdown && payment.remainingDue && !payment.pending) {
                  const currency = currencyOf(booking);
                  const group = balanceGroups.get(currency) ?? [];
                  group.push(booking);
                  balanceGroups.set(currency, group);
                }
                const receipt = breakdown?.combinedRemainingReceipt;
                if (receipt?.groupId) combinedReceipts.set(receipt.groupId, { vendorOrderId: booking._id, amount: receipt.amount, currency: currencyOf(booking) });
              }
              const paidTotal = vendorOrders.reduce((sum, booking) => sum + paidFor(booking), 0);
              const hasSuccessfulVendorPayment = vendorOrders.some((vendor: any) =>
                ['PARTIALLY_PAID', 'PAID'].includes(String(vendor?.paymentStatus || 'UNPAID').toUpperCase()),
              );

              return (
                <FadeInUp key={event._id} index={eventIndex}>
                  <View style={styles.card}>
                    {/* ───── Event header ───── */}
                    <View style={styles.cardTopRow}>
                      <TouchableOpacity
                        style={{ flex: 1 }}
                        onPress={() => toggleEventDetails(event._id, eventExpanded)}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityState={{ expanded: eventExpanded }}
                      >
                        <View style={styles.expandHeaderRow}>
                          <View style={styles.dateBadge}>
                            <Text style={styles.dateBadgeDay}>{badge.day}</Text>
                            <Text style={styles.dateBadgeMonth}>{badge.month}</Text>
                          </View>

                          <View style={{ flex: 1, marginLeft: 12 }}>
                            <Text style={styles.eventName}>
                              {event.eventName}
                            </Text>

                            <View style={styles.infoRow}>
                              <Ionicons name="calendar-outline" size={13} color="#777" />
                              <Text style={styles.info}>{formatCalendarDate(event.eventDate)}</Text>
                            </View>

                            <View style={styles.metaChipsRow}>
                              {!!event.eventType && (
                                <View style={styles.metaChip}>
                                  <Text style={styles.metaChipText}>{event.eventType}</Text>
                                </View>
                              )}
                              {event.guests != null && (
                                <View style={styles.metaChip}>
                                  <Ionicons name="people-outline" size={11} color={COLORS.primary} />
                                  <Text style={styles.metaChipText}>{event.guests}</Text>
                                </View>
                              )}
                            </View>
                            <Text style={styles.packageText}>
                              {vendorGroups.size} {vendorGroups.size === 1 ? 'vendor' : 'vendors'} · {vendorOrders.length} {vendorOrders.length === 1 ? 'package' : 'packages'}
                              {pending.length > 0 ? ` · ${pending.length} pending` : ''}
                              {accepted.length > 0 ? ` · ${accepted.length} accepted` : ''}
                            </Text>
                            {due > 0 && <Text style={styles.totalLabel}>{money(due)} down payment due</Text>}
                            {!!startsIn && <Text style={styles.packageText}>Starts in {startsIn}</Text>}
                          </View>

                          <View style={styles.chevronCircle}>
                            <Ionicons
                              name={eventExpanded ? 'chevron-up' : 'chevron-down'}
                              size={16}
                              color={COLORS.primary}
                            />
                          </View>
                        </View>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={styles.eventOptionsButton}
                        activeOpacity={0.7}
                        accessibilityLabel="Event options"
                        onPress={() => Alert.alert('Event options', undefined, [
                          { text: 'Duplicate', onPress: () => router.push({
                            pathname: '/EventDetailsForm',
                            params: {
                              duplicate: 'true',
                              eventName: String(event.eventName ?? ''),
                              eventType: String(event.eventType ?? ''),
                              guests: String(event.guests ?? ''),
                              cityId: String(event.eventCityId?._id ?? event.eventCityId ?? ''),
                              eventAddress: String(event.eventAddress ?? ''),
                              services: getDesiredServices(event) === 'N/A' ? '' : getDesiredServices(event),
                            },
                          }) },
                          { text: 'Close', style: 'cancel' },
                        ])}
                      >
                        <Ionicons name="ellipsis-horizontal" size={17} color={COLORS.primary} />
                      </TouchableOpacity>
                    </View>

                    <View style={styles.eventPaymentStrip}>
                      <Text style={styles.totalLabel}>Total {money(activeEventTotal)}</Text>
                      <Text style={styles.totalLabel}>Paid {money(paidTotal)}</Text>
                      <Text style={styles.totalLabel}>Remaining {money(Math.max(activeEventTotal - paidTotal, 0))}</Text>
                    </View>
                    {eventExpanded && <>
                    {Array.from(balanceGroups, ([currency, bookings]) => bookings.length > 1 && (
                      <TouchableOpacity key={currency} style={styles.payNowButton} accessibilityRole="button"
                        onPress={() => router.push({ pathname: '/paymentmethod', params: { vendorOrderId: bookings[0]._id, combined: 'remaining' } })}>
                        <Text style={styles.payNowButtonText}>Pay all available balances · {currency}</Text>
                      </TouchableOpacity>
                    ))}
                    {Array.from(combinedReceipts, ([id, receipt]) => (
                      <TouchableOpacity key={id} style={styles.vendorGroupControl} accessibilityRole="button"
                        onPress={() => router.push({ pathname: '/paymentconfirmation', params: { vendorOrderId: receipt.vendorOrderId, combinedReceipt: 'remaining' } })}>
                        <Ionicons name="receipt-outline" size={14} color={COLORS.primary} />
                        <Text style={styles.receiptButtonText}>Combined remaining payment receipt · {formatMoney(receipt.amount, receipt.currency)}</Text>
                      </TouchableOpacity>
                    ))}
                    {actions.length > 0 && (
                      <View style={styles.detailsPanel}>
                        <Text style={styles.sectionTitle}>Action needed</Text>
                        {actions.map(({ vendor, combined, eligible, amount, deadline }) => (
                          <View key={vendor._id} style={styles.paymentBox}>
                            <Text style={styles.paymentTitle}>{vendor.vendorId?.contactDetails?.brandName || vendor.vendorId?.name || 'Vendor'} · {eligible.length} {eligible.length === 1 ? 'package' : 'packages'}</Text>
                            <Text style={styles.countdown}>{countdown(deadline)}</Text>
                            <Text style={styles.paymentDeadlineText}>Due {formatBookingDate(new Date(deadline), timeZone)} · {formatBookingTime(new Date(deadline), timeZone)}</Text>
                            <TouchableOpacity style={styles.payNowButton} accessibilityRole="button" onPress={() => router.push({
                              pathname: '/paymentmethod',
                              params: { vendorOrderId: String(eligible[0].booking._id), ...(combined ? { combined: 'true' } : {}) },
                            })}>
                              <Text style={styles.payNowButtonText}>Pay {formatMoney(amount, currencyOf(vendor))}</Text>
                            </TouchableOpacity>
                          </View>
                        ))}
                      </View>
                    )}
                    <View style={styles.detailsPanel}>
                      <Text style={styles.sectionTitle}>Booking totals</Text>
                      <DetailRow label="Accepted booking value" value={money(sumValue(accepted))} />
                      <DetailRow label="Pending approval" value={money(sumValue(pending))} />
                      <DetailRow label="Paid so far" value={money(paidTotal)} />
                      <DetailRow label="Down payment due" value={money(due)} />
                    </View>
                    {/* ───── Event details ───── */}
                    {eventExpanded && (
                      <View style={styles.detailsPanel}>
                        <Text style={styles.detailsSectionTitle}>Event details</Text>

                        <View style={styles.tileGrid}>
                          <InfoTile
                            icon="sparkles-outline"
                            label="Event type"
                            value={event.eventType || 'N/A'}
                          />
                          <InfoTile
                            icon="people-outline"
                            label="Guests"
                            value={String(event.guests ?? 'N/A')}
                          />
                          <InfoTile
                            icon="calendar-outline"
                            label="Date"
                            value={formatCalendarDate(event.eventDate)}
                          />
                          <InfoTile
                            icon="location-outline"
                            label="City"
                            value={event?.eventCityId?.name || 'N/A'}
                          />
                        </View>

                        <Text style={styles.detailLabel}>Times shown in {timeZone.replace(/_/g, ' ')}</Text>
                        {/* Timeline */}
                        <View style={styles.timeline}>
                          <View style={styles.timelineItem}>
                            <View style={styles.timelineDot} />
                            <View style={styles.timelineLine} />
                            <View style={styles.timelineContent}>
                              <Text style={styles.detailLabel}>Start time</Text>
                              <Text style={styles.timelineValue}>
                                {formatBookingTime(event.eventStartDateTime || event.eventTime, timeZone)}
                              </Text>
                            </View>
                          </View>

                          <View style={styles.timelineItem}>
                            <View style={[styles.timelineDot, styles.timelineDotEnd]} />
                            <View style={styles.timelineContent}>
                              <Text style={styles.detailLabel}>End time</Text>
                              <Text style={styles.timelineValue}>
                                {formatBookingTime(event.eventEndDateTime, timeZone)}
                              </Text>
                            </View>
                          </View>

                          <View style={styles.durationPill}>
                            <Ionicons name="hourglass-outline" size={12} color={COLORS.primary} />
                            <Text style={styles.durationPillText}>
                              {formatDuration(event.eventDurationMinutes)}
                            </Text>
                          </View>
                        </View>

                        <View style={styles.detailBlock}>
                          <View style={styles.detailBlockHeader}>
                            <Ionicons name="navigate-outline" size={13} color={COLORS.muted} />
                            <Text style={styles.detailLabel}>Event address</Text>
                          </View>
                          <Text style={styles.detailValueLeft}>{event.eventAddress || 'N/A'}</Text>
                        </View>

                        <View style={styles.detailBlock}>
                          <View style={styles.detailBlockHeader}>
                            <Ionicons name="albums-outline" size={13} color={COLORS.muted} />
                            <Text style={styles.detailLabel}>Desired services</Text>
                          </View>
                          <Text style={styles.detailValueLeft}>{getDesiredServices(event)}</Text>
                        </View>
                      </View>
                    )}

                    {eventExpanded &&
  new Date(event.eventStartDateTime || event.eventDate).getTime() > paymentNow &&
  !['completed', 'cancelled'].includes(String(event.status || '').toLowerCase()) &&
  !rescheduleRequests.some((request: any) => String(request.orderId) === String(event._id)) &&
  !hasSuccessfulVendorPayment &&
  !vendorOrders.some((vendor: any) => vendor.status === 'pending' && vendor.laterTimeRequest?.status === 'PENDING') &&
  vendorOrders.some((vendor: any) =>
    ['pending', 'accepted'].includes(
      String(vendor?.status || '').toLowerCase(),
    ),
  ) && (
                      <TouchableOpacity
                        style={styles.rescheduleButton}
                        activeOpacity={0.85}
                        onPress={() =>
                          router.push({
                            pathname: '/reschedulebooking',
                            params: {
                              orderId: event._id,
                              eventName: event.eventName,
                              eventDate: event.eventDate,
                              eventTime: event.eventTime,
                              eventTimeZone: timeZone,
                              durationMinutes: String(event.eventDurationMinutes || 60),
                            },
                          })
                        }
                      >
                        <Ionicons name="calendar-outline" size={17} color="#FFFFFF" />
                        <Text style={styles.rescheduleButtonText}>Request Date/Time Change</Text>
                      </TouchableOpacity>
                    )}

                    {eventExpanded && rescheduleRequests.some((request: any) => String(request.orderId) === String(event._id)) && (() => {
                      const orderRequests = rescheduleRequests.filter(
                        (request: any) => String(request.orderId) === String(event._id),
                      );
                      const firstRequest = orderRequests[0];
                      const eventRequests = orderRequests.filter(request => String(request.requestGroupId) === String(firstRequest.requestGroupId));
                      const requestedDuration =
                        firstRequest?.requestedDurationMinutes ??
                        event.eventDurationMinutes;
                      const statusCounts = {
                        waiting: eventRequests.filter((request: any) => request.status === 'CHANGE_REQUESTED').length,
                        accepted: eventRequests.filter((request: any) => request.status === 'ACCEPTED').length,
                        rejected: eventRequests.filter((request: any) => request.status === 'REJECTED').length,
                        expired: eventRequests.filter((request: any) => request.status === 'EXPIRED').length,
                        cancelledByVendor: eventRequests.filter((request: any) => request.status === 'CANCELLED_BY_VENDOR').length,
                      };
                      const resolutionStatus = firstRequest?.resolutionStatus || 'PENDING';
                      const affectedVendors = new Set(eventRequests.map(request => String(request.vendorId ??
                        getBookingVendorId(allVendorOrders.find(booking => String(booking._id) === String(request.vendorOrderId)) || {}))));
                      const applied = resolutionStatus === 'APPLIED';
                      const showAppliedDetails = !!expandedSchedule[event._id];
                      const appliedBanner = applied && (
                        <TouchableOpacity style={styles.eventPaymentStrip} accessibilityRole="button"
                          accessibilityState={{ expanded: showAppliedDetails }}
                          onPress={() => setExpandedSchedule(current => ({ ...current, [event._id]: !showAppliedDetails }))}>
                          <Ionicons name="calendar-outline" size={16} color={COLORS.primary} />
                          <Text style={[styles.totalLabel, { flex: 1 }]}>
                            Date changed: {formatCalendarDate(firstRequest?.oldEventDate)} → {formatCalendarDate(firstRequest?.newEventDate)}
                            {statusCounts.accepted === eventRequests.length ? ' · All vendors accepted' : ''}
                          </Text>
                          <Ionicons name={showAppliedDetails ? 'chevron-up' : 'chevron-down'} size={16} color={COLORS.primary} />
                        </TouchableOpacity>
                      );
                      if (applied && !showAppliedDetails) return appliedBanner;
                      const needsClientAction = statusCounts.waiting === 0 && (statusCounts.rejected > 0 || statusCounts.expired > 0) && resolutionStatus === 'PENDING';

                      return (
                        <>
                        {appliedBanner}
                        <View style={styles.rescheduleStatusCard}>
                          <View style={styles.rescheduleHeaderRow}>
                            <View style={styles.rescheduleHeaderIcon}>
                              <Ionicons name="calendar-outline" size={18} color="#FFFFFF" />
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.rescheduleStatusTitle}>Date/Time Change Request</Text>
                              <Text style={styles.rescheduleStatusSubtitle}>
                                {affectedVendors.size} {affectedVendors.size === 1 ? 'vendor' : 'vendors'} · {eventRequests.length} {eventRequests.length === 1 ? 'package' : 'packages'}
                              </Text>
                            </View>
                          </View>

                          <View style={styles.rescheduleSummary}>
                            <View style={styles.rescheduleSummaryItem}>
                              <Text style={styles.rescheduleSummaryLabel}>Original</Text>
                              <Text style={styles.rescheduleSummaryValue}>
                                {formatCalendarDate(firstRequest?.oldEventDate)} • {formatBookingTime(firstRequest?.oldStartTime, timeZone)}
                              </Text>
                            </View>
                            <Ionicons name="arrow-forward" size={18} color={COLORS.primary} />
                            <View style={styles.rescheduleSummaryItem}>
                              <Text style={styles.rescheduleSummaryLabel}>Requested</Text>
                              <Text style={styles.rescheduleSummaryValue}>
                                {formatCalendarDate(firstRequest?.newEventDate)} • {formatBookingTime(firstRequest?.newStartTime, timeZone)}
                              </Text>
                            </View>
                          </View>

                          <View style={styles.rescheduleMetaRow}>
                            <View style={styles.rescheduleMetaPill}>
                              <Ionicons name="hourglass-outline" size={13} color={COLORS.primary} />
                              <Text style={styles.rescheduleMetaText}>{formatDuration(requestedDuration)}</Text>
                            </View>
                            <View style={styles.rescheduleMetaPill}>
                              <Ionicons name="time-outline" size={13} color={COLORS.primary} />
                              <Text style={styles.rescheduleMetaText}>
                                {formatBookingDateTime(firstRequest?.createdAt, timeZone)}
                              </Text>
                            </View>
                          </View>

                          <View style={styles.rescheduleReasonBox}>
                            <Text style={styles.rescheduleReasonLabel}>Reason</Text>
                            <Text style={styles.rescheduleReasonText}>{firstRequest?.reason || 'Not provided'}</Text>
                          </View>

                          {!applied && <View style={styles.rescheduleDecisionSummary}>
                            {!!statusCounts.waiting && <Text style={styles.rescheduleWaitingText}>{statusCounts.waiting} waiting</Text>}
                            {!!statusCounts.rejected && <Text style={styles.rescheduleRejectedText}>{statusCounts.rejected} unavailable for new schedule</Text>}
                            {!!statusCounts.cancelledByVendor && <Text style={styles.rescheduleRejectedText}>{statusCounts.cancelledByVendor} cancelled by vendor</Text>}
                          </View>}

                          {!applied && eventRequests.map((request: any) => {
                            const vendorOrder = allVendorOrders.find((item: any) => String(item._id) === String(request.vendorOrderId));
                            const vendorData = vendorOrder?.vendorId || {};
                            const vendorName = vendorData?.contactDetails?.brandName || vendorData?.name || vendorOrder?.serviceName || 'Vendor';
                            const status = String(request.status || 'CHANGE_REQUESTED');
                            const statusLabel =
                              status === 'CHANGE_REQUESTED' ? 'Waiting for vendor' :
                              status === 'ACCEPTED' ? 'Accepted' :
                              status === 'REJECTED' ? 'Unavailable for new schedule' :
                              status === 'CANCELLED_BY_VENDOR' ? 'Booking cancelled by vendor' : 'Request expired';

                            return (
                              <View key={request._id} style={styles.rescheduleStatusRow}>
                                <View style={styles.rescheduleVendorAvatar}>
                                  <Text style={styles.rescheduleVendorAvatarText}>
                                    {String(vendorName).trim().charAt(0).toUpperCase() || 'V'}
                                  </Text>
                                </View>

                                <View style={styles.rescheduleVendorContent}>
                                  <View style={styles.rescheduleVendorTopRow}>
                                    <Text style={styles.rescheduleVendorName} numberOfLines={1}>{vendorName}</Text>
                                    <View style={[
                                      styles.rescheduleChip,
                                      status === 'ACCEPTED' && styles.rescheduleChipAccepted,
                                      status === 'REJECTED' && styles.rescheduleChipRejected,
                                      status === 'EXPIRED' && styles.rescheduleChipExpired,
                                    ]}>
                                      <Text style={[
                                        styles.rescheduleChipText,
                                        status === 'ACCEPTED' && { color: COLORS.success },
                                        status === 'REJECTED' && { color: COLORS.danger },
                                      ]}>{statusLabel}</Text>
                                    </View>
                                  </View>

                                  {!!vendorOrder?.serviceName && <Text style={styles.packageText}>{vendorOrder.serviceName}</Text>}
                                  {request.bookingType === 'DELIVERY_BASED' && request.newServiceStartDateTime && <Text style={styles.rescheduleResponseLabel}>Requested delivery: {deliveryDateTime(request.newServiceStartDateTime,timeZone)}</Text>}
                                  {request.respondedAt && (() => {
                                    const respondedAt = new Date(request.respondedAt);
                                    return (
                                      <View style={styles.rescheduleResponseMeta}>
                                        <View style={styles.rescheduleResponseIcon}>
                                          <Ionicons name="checkmark" size={10} color={COLORS.primary} />
                                        </View>
                                        <Text style={styles.rescheduleResponseLabel}>Responded</Text>
                                        <View style={styles.rescheduleResponseDot} />
                                        <Text style={styles.rescheduleResponseDate}>
                                          {respondedAt.toLocaleDateString('en-GB', { timeZone, day: '2-digit', month: 'short', year: 'numeric' })}
                                        </Text>
                                        <View style={styles.rescheduleResponseDot} />
                                        <Text style={styles.rescheduleResponseDate}>
                                          {respondedAt.toLocaleTimeString('en-US', { timeZone, hour: 'numeric', minute: '2-digit' })}
                                        </Text>
                                      </View>
                                    );
                                  })()}

                                  {request.responseMessage && (
                                    <Text style={styles.rescheduleRequestedTime}>{request.responseMessage}</Text>
                                  )}
                                </View>
                             </View>
                            );
                          })}

                          {(statusCounts.rejected > 0 || statusCounts.expired > 0 || statusCounts.cancelledByVendor > 0) && (
                            <View style={styles.rescheduleHelpBox}>
                              <Ionicons name="information-circle-outline" size={15} color={COLORS.danger} />
                              <Text style={styles.rescheduleHelp}>
                                {resolutionStatus === 'KEEP_ORIGINAL' ? 'You chose to keep the original schedule. Existing bookings and payments remain unchanged.' : resolutionStatus === 'REPLACEMENT_REQUIRED' ? (statusCounts.cancelledByVendor > 0 ? 'A vendor cancelled before responding to your schedule change. Your other confirmed bookings are safe. Choose a replacement to continue with the new schedule.' : 'New date selected. The event has not moved yet; unavailable vendors must be replaced before finalization.') : 'A vendor isn’t available for the new schedule. No worries — your current booking is still safe while you decide how you’d like to continue.'}
                              </Text>
                            </View>
                          )}

                          {['PENDING', 'REPLACEMENT_REQUIRED'].includes(resolutionStatus) && statusCounts.accepted === eventRequests.length && scheduleFinalizationErrors[String(event._id)] && (
                            <Text style={styles.rescheduleActionText}>{scheduleFinalizationErrors[String(event._id)]}</Text>
                          )}

                          {needsClientAction && (
                            <View style={styles.rescheduleActions}>
                              <Text style={styles.rescheduleActionTitle}>Your decision is required</Text>
                              <Text style={styles.rescheduleActionText}>One or more vendors cannot accommodate the requested schedule. Choose how you want to continue.</Text>
                              <TouchableOpacity style={styles.reschedulePrimaryAction} onPress={() => resolveRescheduleDecision(String(event._id), 'KEEP_ORIGINAL')}>
                                <Text style={styles.reschedulePrimaryActionText}>Keep Original Schedule</Text>
                              </TouchableOpacity>
                              <TouchableOpacity style={styles.rescheduleSecondaryAction} onPress={() => resolveRescheduleDecision(String(event._id), 'CONTINUE_WITH_NEW_DATE')}>
                                <Text style={styles.rescheduleSecondaryActionText}>Continue & Replace Unavailable Vendor</Text>
                              </TouchableOpacity>
                              <TouchableOpacity style={styles.rescheduleTertiaryAction} onPress={() => Alert.alert('Continue without vendor', 'Removing a booked service can affect cancellation/refund rules. This option will be enabled when the existing cancellation/refund workflow can process the removal safely.')}>
                                <Text style={styles.rescheduleTertiaryActionText}>Continue Without Unavailable Vendor</Text>
                              </TouchableOpacity>
                            </View>
                          )}

                          {resolutionStatus === 'REPLACEMENT_REQUIRED' && (
                            <View style={styles.rescheduleActions}>
                              <Text style={styles.rescheduleActionTitle}>Let’s find the right fit</Text>
                              <Text style={styles.rescheduleActionText}>Your current booking is still safe. Choose another vendor for each service that isn’t available for your preferred schedule.</Text>
                              {eventRequests.filter((request: any) => ['REJECTED', 'EXPIRED', 'CANCELLED_BY_VENDOR'].includes(String(request.status))).map((request: any) => {
                                const vendorOrder = allVendorOrders.find((item: any) => String(item._id) === String(request.vendorOrderId));
                                const vendorData = vendorOrder?.vendorId || {};
                                const vendorName = vendorData?.contactDetails?.brandName || vendorData?.name || vendorOrder?.serviceName || 'Vendor';
                                return <TouchableOpacity key={`replacement-${request._id}`} style={styles.findReplacementButton} onPress={async () => {
                                  const categoryId = String(vendorData?.buisnessCategory?._id || vendorData?.buisnessCategory || '');
                                  const categoryName = String(vendorData?.buisnessCategory?.name || vendorData?.buisnessCategory?.categoryName || vendorOrder?.serviceName || 'Service');
                                  if (!categoryId) return Alert.alert('Category unavailable', 'Could not identify the service category for this vendor.');

                                  // Replacement checkout uses the same existing eventDetails
                                  // store as the normal checkout. Refresh only that existing
                                  // context with this event + requested schedule so Review Order
                                  // does not fall back to stale/missing planning data.
                                  const replacementDurationMinutes = Number(requestedDuration || 60);
                                  const replacementDate = new Date(firstRequest.newEventDate).toISOString().slice(0, 10);
                                  const replacementStartTime = String(firstRequest.newStartTime || '');
                                  const [replacementHour, replacementMinute] = replacementStartTime.split(':').map(Number);
                                  const replacementEndDate = new Date(`${replacementDate}T00:00:00`);
                                  replacementEndDate.setHours(replacementHour, replacementMinute, 0, 0);
                                  replacementEndDate.setMinutes(replacementEndDate.getMinutes() + replacementDurationMinutes);
                                  const replacementEndTime = `${String(replacementEndDate.getHours()).padStart(2, '0')}:${String(replacementEndDate.getMinutes()).padStart(2, '0')}`;
                                  const selectedCategoryIds = Array.isArray(event?.selectedCategoryIds)
                                    ? event.selectedCategoryIds.map((category: any) => String(category?._id || category)).filter(Boolean)
                                    : [];
                                  const desiredServices = getDesiredServices(event);
                                  const selectedServices = desiredServices === 'N/A'
                                    ? []
                                    : desiredServices.split(',').map((service: string) => service.trim()).filter(Boolean);

                                  await draft.save(
                                    'eventDetails',
                                    JSON.stringify({
                                      eventId: String(event._id),
                                      eventName: event.eventName,
                                      eventType: event.eventType,
                                      eventDate: replacementDate,
                                      startTime: replacementStartTime,
                                      endTime: replacementEndTime,
                                      durationMinutes: replacementDurationMinutes,
                                      guests: event.guests,
                                      eventCityId: String(event?.eventCityId?._id || event?.eventCityId || ''),
                                      eventAddress: event.eventAddress || '',
                                      selectedServices,
                                      selectedCategoryIds,
                                      replacementRescheduleRequestId: String(request._id),
                                    }),
                                  );

                                  router.push({ pathname: '/categoryvendorlisting', params: { categoryIds: JSON.stringify([categoryId]), categoryNames: JSON.stringify([categoryName]), eventCityId: String(event?.eventCityId?._id || event?.eventCityId || ''), eventDate: replacementDate, startTime: replacementStartTime, durationMinutes: String(replacementDurationMinutes), replacementMode: 'true', replacementOrderId: String(event._id), replacementRequestId: String(request._id), excludedVendorId: String(request.vendorId || '') } });
                                }}><Ionicons name="search-outline" size={14} color="#FFFFFF" /><Text style={styles.findReplacementButtonText}>Find Replacement for {vendorName}</Text></TouchableOpacity>;
                              })}
                            </View>
                          )}
                        </View>
                        </>
                      );
                    })()}

                    <View style={styles.divider} />

                    {(() => {
                    return Array.from(vendorGroups, ([key, packages]) => {
                      const [vendor] = packages;
                      const groupedDownPayment = packages.length > 1;
                      const groupKey = `vendor-${event._id}-${key}`;
                      const vendorInfoOpen = vendorInfoKey === groupKey;
                      const proposalBooking = allVendorOrders.find((booking: any) => {
                        return getBookingVendorId(booking) === key && booking.vendorScheduleProposal?.status === 'PENDING';
                      })
                        ?? packages.find(booking => booking.vendorScheduleProposal);
                      const vendorData = vendor?.vendorId || {};

                      const vendorBrandName =
                        vendorData?.contactDetails?.brandName || vendorData?.name || 'Vendor';

                      const vendorAccountName = vendorData?.name || 'N/A';

                      const vendorCategory = getVendorBookingCategory(vendor);

                      const vendorServiceCities = Array.isArray(vendorData?.serviceLocationCityIds)
                        ? vendorData.serviceLocationCityIds
                            .map((city: any) => city?.name)
                            .filter(Boolean)
                            .join(', ')
                        : 'N/A';

                      const vendorBusinessCity = vendorData?.businessCityId?.name || 'N/A';

                      const vendorPhone =
                        vendorData?.contactDetails?.contactNumber ||
                        vendorData?.phone_number ||
                        'N/A';

                      const vendorSecondaryPhone =
                        vendorData?.contactDetails?.contactNumberSecondary || '';

                      const vendorBookingEmail =
                        vendorData?.contactDetails?.bookingEmail || vendorData?.email || 'N/A';

                      const vendorWebsite = vendorData?.contactDetails?.website || 'N/A';

                      const vendorInstagram = vendorData?.contactDetails?.instagramLink || 'N/A';

                      const vendorOfficeAddress =
                        vendorData?.contactDetails?.officialAddress ||
                        vendorData?.businessAddress ||
                        'N/A';

                      const vendorDetails = (
                        <>
                          {vendorInfoOpen && (
                            <Modal transparent animationType="slide" visible onRequestClose={() => setVendorInfoKey(null)}>
                            <View style={styles.vendorSheetBackdrop}>
                              <View style={styles.vendorSheet} accessibilityViewIsModal>
                              <View style={styles.vendorHeaderRow}>
                                <Text style={[styles.vendorGroupName, { flex: 1 }]}>{vendorBrandName}</Text>
                                <TouchableOpacity style={styles.vendorGroupControl} accessibilityRole="button"
                                  accessibilityLabel="Close vendor info" onPress={() => setVendorInfoKey(null)}>
                                  <Ionicons name="close" size={22} color={COLORS.primary} />
                                </TouchableOpacity>
                              </View>
                              <ScrollView>
                              <Text style={styles.detailsSectionTitle}>Vendor details</Text>

                              <DetailRow label="Brand name" value={vendorBrandName} />
                              <DetailRow label="Vendor name" value={vendorAccountName} />
                              <DetailRow label="Category" value={vendorCategory || 'N/A'} />
                              <DetailRow label="Service cities" value={vendorServiceCities || 'N/A'} />
                              <DetailRow label="Business city" value={vendorBusinessCity} />
                              <DetailRow label="Phone" value={vendorPhone} />

                              {!!vendorSecondaryPhone && (
                                <DetailRow label="Alternate phone" value={vendorSecondaryPhone} />
                              )}

                              <DetailRow label="Booking email" value={vendorBookingEmail} />
                              <DetailRow label="Website" value={vendorWebsite} />
                              <DetailRow label="Instagram" value={vendorInstagram} />

                              <View style={styles.detailBlock}>
                                <View style={styles.detailBlockHeader}>
                                  <Ionicons name="business-outline" size={13} color={COLORS.muted} />
                                  <Text style={styles.detailLabel}>Official office address</Text>
                                </View>
                                <Text style={styles.detailValueLeft}>{vendorOfficeAddress}</Text>
                              </View>

                              </ScrollView>
                              </View>
                            </View>
                            </Modal>
                          )}
                          {!!proposalBooking && (
                            <VendorScheduleProposal
                              key={proposalBooking.vendorScheduleProposal.id}
                              anchorId={proposalBooking._id}
                              proposal={proposalBooking.vendorScheduleProposal}
                              timeZone={timeZone}
                              onUpdated={fetchData}
                              canRespond
                            />
                          )}
                          {groupedDownPayment && packages.some(booking =>
                            String(booking.status).toLowerCase() === 'accepted' &&
                            ['PAYMENT_REQUIRED', 'PAYMENT_FAILED'].includes(String(booking.paymentStatus).toUpperCase()) &&
                            paymentBreakdowns[booking._id] === null
                          ) && (
                            <Text style={styles.packageText}>Payment status unavailable. Pull down to refresh.</Text>
                          )}
                        </>
                      );
                      const visiblePackages = packages;
                      if (!visiblePackages.length) return null;
                      const packageRows = visiblePackages.map((vendor, index) => {
                            const vendorStatus = String(vendor?.status || 'pending').toLowerCase();
                            const vendorData = vendor?.vendorId || {};
                            const vendorExpanded = !!expandedVendors[vendor._id];
                            const bookedPackage = Array.isArray(vendorData?.packages)
                              ? vendorData.packages.find(
                                  (pkg: any) => String(pkg?._id) === String(vendor?.packageId || ''),
                                )
                              : null;

                            const bookingType = String(
                              vendor?.bookingType || bookedPackage?.bookingType || 'DURATION_BASED',
                            ).toUpperCase();

                            const vStatus =
                              vendorStatusStyleMap[vendorStatus] || vendorStatusStyleMap.pending;

                            const paymentStatus = String(paymentBreakdowns[vendor._id]?.paymentStatus ?? vendor?.paymentStatus ?? 'UNPAID').toUpperCase();

                            const finalAmount = Number(vendor?.finalAmount ?? vendor?.price ?? 0);

                            const downPaymentAmount = Number(vendor?.downPaymentAmount ?? 0);

                            const { remainingAmount, remainingDue: isRemainingDue, pending: pendingPayment } = bookingPayment(vendor);
                            const paymentBreakdown = paymentBreakdowns[vendor._id];
                            const deadlineValue = isRemainingDue ? vendor?.remainingPaymentDeadline
                              : ['PAYMENT_REQUIRED', 'PAYMENT_FAILED'].includes(paymentStatus) ? (paymentBreakdown?.paymentDeadline ?? vendor?.paymentDeadline) : null;
                            const paymentDeadline = deadlineValue && Number.isFinite(new Date(deadlineValue).getTime())
                              ? new Date(deadlineValue) : null;
                            const paymentOverdue = !!paymentDeadline && paymentDeadline.getTime() <= paymentNow;

                            const hasPendingPayment = !!pendingPayment;

                            const successfulPayment = paymentBreakdown?.latestSuccessfulPayment;

                            const combinedReceipt = paymentBreakdown?.combinedDownPaymentReceipt;
                            const canCancel = vendorStatus === 'accepted' && paymentStatus === 'PARTIALLY_PAID';
                            const hasSuccessfulPayment = !!successfulPayment;

                            // The midpoint marks a confirmed down payment.
                            const paymentProgress =
                              paymentStatus === 'PAID' ? 100
                                : paymentStatus === 'PARTIALLY_PAID' && downPaymentAmount > 0 ? 50
                                  : 0;

                            const payChip = paymentChipMap[paymentStatus] || {
                              bg: COLORS.primarySoft,
                              text: COLORS.primary,
                            };

                            return (
                              <View key={vendor._id || index} style={styles.vendorCard}>
                                <View style={styles.vendorHeaderRow}>
                                <TouchableOpacity style={{ flex: 1 }} onPress={() => toggleVendorDetails(vendor._id)} accessibilityRole="button" accessibilityState={{ expanded: vendorExpanded }}>
                                  <View style={styles.vendorHeaderRow}>
                                    <View style={{ flex: 1 }}>
                                      <Text style={styles.vendorText}>{vendor.serviceName}</Text>
                                      <Text style={styles.packageText}>{formatMoney(finalAmount, currencyOf(vendor))}</Text>
                                    </View>
                                    <View style={[styles.statusPill, { backgroundColor: vStatus.bg }]}>
                                      <Text style={[styles.statusPillText, { color: vStatus.text, textTransform: 'capitalize' }]}>
                                        {vendor.confirmationTime && vendorStatus === 'accepted' ? 'Confirmed' : vendorStatus}
                                      </Text>
                                    </View>
                                    <Ionicons name={vendorExpanded ? 'chevron-up' : 'chevron-down'} size={18} color={COLORS.primary} />
                                  </View>
                                </TouchableOpacity>
                                {canCancel && <TouchableOpacity style={styles.vendorGroupControl} accessibilityRole="button"
                                  accessibilityLabel={`Options for ${vendor.serviceName}`}
                                  onPress={() => Alert.alert(vendor.serviceName || 'Package options', undefined, [
                                    { text: 'Close', style: 'cancel' },
                                    { text: 'Cancel booking', style: 'destructive', onPress: () => setCancellingBooking({ id: vendor._id, name: vendorBrandName }) },
                                  ])}>
                                  <Ionicons name="ellipsis-horizontal" size={16} color={COLORS.primary} />
                                </TouchableOpacity>}
                                </View>
                                {['accepted', 'completed'].includes(vendorStatus) && (
                                  <View style={styles.paymentBox}>
                                    <View style={styles.paymentHeaderRow}>
                                      <View style={styles.paymentTitleWrap}>
                                        <Ionicons name="wallet-outline" size={14} color={COLORS.primary} />
                                        <Text style={styles.paymentTitle}>Payment</Text>
                                      </View>

                                      <View style={[styles.paymentChip, { backgroundColor: payChip.bg }]}>
                                        <Text style={[styles.paymentStatusText, { color: payChip.text }]}>
                                          {paymentStatus.replace(/_/g, ' ')}
                                        </Text>
                                      </View>
                                    </View>

                                    <Text style={styles.packageText}>Paid {formatMoney(paidFor(vendor), currencyOf(vendor))} of {formatMoney(finalAmount, currencyOf(vendor))}</Text>
                                    <View style={styles.progressTrack}>
                                      <View style={[styles.progressFill, { width: `${paymentProgress}%` }]} />
                                    </View>
                                    <View style={styles.paymentFigures}>
                                      <View style={styles.paymentFigure}>
                                        <Text style={styles.paymentLabel}>Total</Text>
                                        <Text style={styles.paymentValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                                          {formatMoney(finalAmount, currencyOf(vendor))}
                                        </Text>
                                      </View>
                                      <View style={styles.downPaymentFigure}>
                                        <Text style={styles.paymentLabel}>Down payment</Text>
                                        <Text style={styles.paymentValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                                          {currencySymbol(currencyOf(vendor))} {downPaymentAmount.toLocaleString()}
                                        </Text>
                                      </View>

                                      <View style={[styles.paymentFigure, { alignItems: 'flex-end' }]}>
                                        <Text style={styles.paymentLabel}>Remaining</Text>
                                        <Text style={styles.paymentValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                                          {currencySymbol(currencyOf(vendor))} {remainingAmount.toLocaleString()}
                                        </Text>
                                      </View>
                                    </View>
                                    {hasSuccessfulPayment && !successfulPayment.checkoutGroupId && (
                                      <TouchableOpacity style={styles.vendorGroupControl} accessibilityRole="button"
                                        onPress={() => router.push({ pathname: '/paymentconfirmation', params: { vendorOrderId: vendor._id } })}>
                                        <Ionicons name="receipt-outline" size={14} color={COLORS.primary} />
                                        <Text style={styles.receiptButtonText}>Package receipt · {formatMoney(successfulPayment.amount, currencyOf(vendor))}</Text>
                                      </TouchableOpacity>
                                    )}
                                    {!hasSuccessfulPayment && !combinedReceipt && paidFor(vendor) > 0 &&
                                      <Text style={styles.packageText}>Receipt unavailable</Text>}
                                    {!!combinedReceipt && (
                                      <TouchableOpacity style={styles.vendorGroupControl} accessibilityRole="button"
                                        onPress={() => router.push({ pathname: '/paymentconfirmation', params: { vendorOrderId: String(vendor._id), combinedReceipt: 'true' } })}>
                                        <Ionicons name="receipt-outline" size={14} color={COLORS.primary} />
                                        <Text style={[styles.receiptButtonText, { flexShrink: 1 }]}>Shared down payment receipt · {formatMoney(combinedReceipt.amount, currencyOf(vendor))}</Text>
                                      </TouchableOpacity>
                                    )}
                                  {isRemainingDue && paymentDeadline && (
                                    <View style={styles.deadlineRow}>
                                      <Ionicons name="alarm-outline" size={12} color="#B8860B" />
                                      <Text style={styles.paymentDeadlineText}>
                                        {countdown(paymentDeadline.getTime())} · {paymentOverdue ? 'Remaining payment overdue since ' : 'Remaining payment due by '}
                                        {paymentDeadline.toLocaleString('en-GB', { timeZone, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })}
                                      </Text>
                                    </View>
                                  )}

                                  {vendorStatus === 'completed' && hasPendingPayment && (
                                    <View style={styles.paymentPendingBox}>
                                      <Text style={styles.paymentPendingText}>Remaining payment is awaiting confirmation.</Text>

                                      <Text style={styles.paymentPendingSubtext}>
                                        {currencySymbol(currencyOf(vendor))} {Number(pendingPayment?.amount || 0).toLocaleString()}
                                        {' • '}
                                        {String(pendingPayment?.method || '').toUpperCase()}
                                      </Text>
                                    </View>
                                  )}

                                  {isRemainingDue && !hasPendingPayment && (
                                      <TouchableOpacity
                                        style={styles.payNowButton}
                                        activeOpacity={0.85}
                                        onPress={() => goToPayment(vendor._id)}
                                      >
                                        <Ionicons name="card-outline" size={15} color="#fff" />
                                        <Text style={styles.payNowButtonText}>Pay Remaining Amount</Text>
                                      </TouchableOpacity>
                                    )}
                                  </View>
                                )}

                                {vendorExpanded && <>
                                {/* Price block */}
                                {vendor?.promotionCode && Number(vendor?.discountAmount || 0) > 0 ? (
                                  <View style={styles.promotionSnapshot}>
                                    <View style={styles.amountRow}>
                                      <Text style={styles.amountLabel}>Original Amount</Text>
                                      <Text style={styles.amountValueStrike}>
                                        {currencySymbol(currencyOf(vendor))}{' '}
                                        {Number(
                                          vendor?.originalAmount ?? vendor?.price ?? 0,
                                        ).toLocaleString()}
                                      </Text>
                                    </View>

                                    <View style={styles.amountRow}>
                                      <View style={styles.promoTag}>
                                        <Ionicons name="pricetag" size={10} color={COLORS.success} />
                                        <Text style={styles.discountLabel}>{vendor.promotionCode}</Text>
                                      </View>
                                      <Text style={styles.discountValue}>
                                        - {currencySymbol(currencyOf(vendor))} {Number(vendor?.discountAmount || 0).toLocaleString()}
                                      </Text>
                                    </View>

                                    <View style={styles.amountDivider} />

                                    <View style={styles.amountRow}>
                                      <Text style={styles.finalAmountLabel}>Final Amount</Text>
                                      <Text style={styles.finalAmountValue}>
                                        {currencySymbol(currencyOf(vendor))}{' '}
                                        {Number(vendor?.finalAmount ?? vendor?.price ?? 0).toLocaleString()}
                                      </Text>
                                    </View>
                                  </View>
                                ) : null}

                                <View style={styles.vendorDetailsPanel}>
                                    {vendor.quantity != null && <DetailRow label="Quantity" value={String(vendor.quantity)} />}
                                    <DeliveryDetails pkg={vendor} timeZone={timeZone} />

                                    {bookingType !== 'DELIVERY_BASED' && (
                                      <DetailRow
                                        label="Service date"
                                        value={vendor?.eventStartDateTime ? formatBookingDate(vendor.eventStartDateTime, timeZone) : formatCalendarDate(event.eventDate)}
                                      />
                                    )}

                                    {bookingType === 'DELIVERY_BASED' ? (vendor.delivery ? null : (
                                      <DetailRow
                                        label="Delivered at"
                                        value={
                                          vendor?.eventStartDateTime
                                            ? `${formatBookingDate(vendor.eventStartDateTime, timeZone)} • ${formatBookingTime(vendor.eventStartDateTime, timeZone)}`
                                            : 'N/A'
                                        }
                                      />
                                    )) : bookingType === 'SETUP_BASED' ? (
                                      <>
                                        <DetailRow
                                          label="Setup start"
                                          value={formatBookingTime(vendor.eventStartDateTime, timeZone)}
                                        />
                                        <DetailRow
                                          label="Setup end"
                                          value={formatBookingTime(vendor.eventEndDateTime, timeZone)}
                                        />
                                      </>
                                    ) : bookingType === 'TIME_SLOT_BASED' ? (
                                      <>
                                        <DetailRow
                                          label="Appointment start"
                                          value={formatBookingTime(vendor.eventStartDateTime, timeZone)}
                                        />
                                        <DetailRow
                                          label="Appointment end"
                                          value={formatBookingTime(vendor.eventEndDateTime, timeZone)}
                                        />
                                      </>
                                    ) : (
                                      <>
                                        <DetailRow
                                          label="Service start"
                                          value={formatBookingTime(vendor.eventStartDateTime, timeZone)}
                                        />
                                        <DetailRow
                                          label="Service end"
                                          value={formatBookingTime(vendor.eventEndDateTime, timeZone)}
                                        />
                                      </>
                                    )}
                                </View>

                                {!!vendor.laterTimeRequest && <CancellationReplacementActions event={event} booking={vendor} onUpdated={fetchData}
                                  canReschedule={!hasSuccessfulVendorPayment && !rescheduleRequests.some((request: any) => String(request.orderId) === String(event._id))} />}
                                <BookingActivity booking={vendor} timeZone={timeZone} cancellationDetailsVisible hideTimeZone />
                                {/* ───── Payment panel ───── */}
                                {(vendorStatus === 'accepted' || vendorStatus === 'completed') && (
                                  <View style={styles.paymentBox}>
                                    {paymentDeadline && !isRemainingDue && (
                                      <View style={styles.deadlineRow}>
                                        <Ionicons name="alarm-outline" size={12} color="#B8860B" />
                                        <Text style={styles.paymentDeadlineText}>
                                          {countdown(paymentDeadline.getTime())} · Down payment due by{' '}
                                          {paymentDeadline.toLocaleString('en-GB', { timeZone, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })}
                                        </Text>
                                      </View>
                                    )}

                                    {paymentOverdue && !isRemainingDue && !hasPendingPayment && (
                                      <View style={styles.paymentPendingBox}><Text style={styles.paymentPendingText}>The down-payment deadline has passed. This unpaid vendor booking is no longer available for payment.</Text></View>
                                    )}

                                    {hasPendingPayment && vendorStatus !== 'completed' && (
                                      <View style={styles.paymentPendingBox}>
                                        <Text style={styles.paymentPendingText}>
                                          {String(pendingPayment?.type || '').toUpperCase() === 'REMAINING'
                                            ? 'Remaining payment is awaiting confirmation.'
                                            : (paymentBreakdown?.paymentVerificationOverdue || vendor?.paymentVerificationOverdue || (paymentBreakdown?.paymentServiceCutoff && new Date(paymentBreakdown.paymentServiceCutoff).getTime() <= paymentNow)) ? 'Payment verification overdue — service not secured. Awaiting Admin review.' : 'Down payment is awaiting confirmation.'}
                                        </Text>

                                        <Text style={styles.paymentPendingSubtext}>
                                          {currencySymbol(currencyOf(vendor))} {Number(pendingPayment?.amount || 0).toLocaleString()}
                                          {' • '}
                                          {String(pendingPayment?.method || '').toUpperCase()}
                                        </Text>
                                      </View>
                                    )}

                                    {!groupedDownPayment && paymentStatus === 'PAYMENT_REQUIRED' && !paymentOverdue && !hasPendingPayment && !rescheduleRequests.some((request: any) => String(request.orderId) === String(event._id) && ['PENDING', 'REPLACEMENT_REQUIRED'].includes(String(request.resolutionStatus || 'PENDING'))) && (
                                      <TouchableOpacity
                                        style={styles.payNowButton}
                                        activeOpacity={0.85}
                                        onPress={() => goToPayment(vendor._id)}
                                      >
                                        <Ionicons name="card-outline" size={15} color="#fff" />
                                        <Text style={styles.payNowButtonText}>Pay Down Payment</Text>
                                      </TouchableOpacity>
                                    )}

                                    {paymentStatus === 'PAYMENT_FAILED' && !paymentOverdue && !hasPendingPayment && !rescheduleRequests.some((request: any) => String(request.orderId) === String(event._id) && ['PENDING', 'REPLACEMENT_REQUIRED'].includes(String(request.resolutionStatus || 'PENDING'))) && (
                                      <>
                                        <View style={styles.paymentFailedBox}>
                                          <Ionicons name="warning-outline" size={13} color="#DC3545" />
                                          <Text style={styles.paymentFailedText}>
                                            Previous payment attempt failed.
                                          </Text>
                                        </View>

                                        {!groupedDownPayment && <TouchableOpacity
                                          style={styles.payNowButton}
                                          activeOpacity={0.85}
                                          onPress={() => goToPayment(vendor._id)}
                                        >
                                          <Ionicons name="refresh" size={15} color="#fff" />
                                          <Text style={styles.payNowButtonText}>Retry Down Payment</Text>
                                        </TouchableOpacity>}
                                      </>
                                    )}

                                    {paymentStatus === 'PARTIALLY_PAID' && vendorStatus !== 'completed' && (
                                      <View style={styles.paidInfoBox}>
                                        <Ionicons name="information-circle-outline" size={14} color="#278A4B" />
                                        <Text style={styles.paidInfoText}>
                                          Down payment paid. Remaining amount will be due after service
                                          completion.
                                        </Text>
                                      </View>
                                    )}

                                    {paymentStatus === 'PAID' && (
                                      <View style={styles.paidInfoBox}>
                                        <Ionicons name="checkmark-circle" size={14} color="#278A4B" />
                                        <Text style={styles.paidInfoText}>Payment completed</Text>
                                      </View>
                                    )}

                                    {paymentStatus === 'PAYMENT_EXPIRED' && (
                                      <View style={styles.paymentExpiredBox}>
                                        <Ionicons name="time-outline" size={13} color="#9A6B00" />
                                        <Text style={styles.paymentExpiredText}>
                                          Payment window expired.
                                        </Text>
                                      </View>
                                    )}
                                  </View>
                                )}
                                </>}
                              </View>
                            );
                      });
                      const confirmed = visiblePackages.filter(booking => booking.confirmationTime ||
                        String(booking.status).toLowerCase() === 'completed').length;

                      return (
                        <View key={groupKey} style={styles.vendorGroup}>
                          <View style={styles.vendorHeaderRow}>
                            <View style={styles.vendorAvatar}>
                              <Text style={styles.vendorAvatarText}>{vendorBrandName.trim().charAt(0).toUpperCase()}</Text>
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.vendorGroupName}>{vendorBrandName}</Text>
                              <Text style={styles.packageText}>
                                {vendorCategory ? `${vendorCategory} · ` : ''}
                                {visiblePackages.length} {visiblePackages.length === 1 ? 'package' : 'packages'}
                                {confirmed > 0 ? ` · ${confirmed} confirmed` : ''}
                              </Text>
                            </View>
                          </View>
                          {packageRows}
                          <View style={styles.vendorHeaderRow}>
                            <TouchableOpacity style={styles.vendorGroupControl} accessibilityRole="button"
                              accessibilityLabel={`Message ${vendorBrandName}`} onPress={() => handleMessage(vendor, false, timeZone)}>
                              <Ionicons name="chatbubble-ellipses-outline" size={18} color={COLORS.primary} />
                              <Text style={styles.receiptButtonText}>Message</Text>
                            </TouchableOpacity>
                            <TouchableOpacity style={styles.vendorGroupControl} accessibilityRole="button"
                              accessibilityLabel={`Vendor info for ${vendorBrandName}`} onPress={() => setVendorInfoKey(groupKey)}>
                              <Ionicons name="information-circle-outline" size={18} color={COLORS.primary} />
                              <Text style={styles.receiptButtonText}>Vendor info</Text>
                            </TouchableOpacity>
                          </View>
                          {vendorDetails}
                        </View>
                      );
                    });
                    })()}

                    {inactiveVendorOrders.length > 0 && (
                      <View style={styles.inactiveHistoryBox}>
                        <View style={styles.inactiveHistoryHeader}>
                          <Ionicons name="time-outline" size={14} color={COLORS.muted} />
                          <Text style={styles.inactiveHistoryTitle}>Booking history</Text>
                        </View>
                        <Text style={styles.inactiveHistoryHint}>
                          These vendors are no longer part of the active event total.
                        </Text>
                        {inactiveVendorOrders.map((vendor: any, index: number) => {
                          const vendorCategory = getVendorBookingCategory(vendor);
                          const vendorData = vendor?.vendorId || {};
                          const vendorName =
                            vendorData?.contactDetails?.brandName ||
                            vendorData?.name ||
                            vendor?.serviceName ||
                            'Vendor';
                          const status = String(vendor?.status || '').toLowerCase();
                          const replacementOutcome = String(
                            vendor?.replacementOutcome || '',
                          ).toUpperCase();
                          const historyLabel =
                            replacementOutcome === 'NO_LONGER_ASSIGNED'
                              ? 'No longer assigned'
                              : ['cancelled', 'cancelled_by_vendor'].includes(status)
                                ? 'Cancelled'
                                : status === 'rejected'
                                  ? 'Rejected'
                                  : String(vendor?.paymentStatus || '').toUpperCase() === 'PAYMENT_EXPIRED' ? 'Payment Expired' : 'Request Expired';

                          return (
                            <View
                              key={vendor?._id || `inactive-${index}`}
                              style={{ paddingVertical: 10 }}
                            >
                              <View style={styles.inactiveHistoryRow}>
                                <View style={{ flex: 1 }}>
                                  <Text style={styles.inactiveHistoryVendor}>{vendorName}</Text>
                                  <Text style={styles.inactiveHistoryService}>
                                    {vendor?.serviceName || 'Service'}
                                  </Text>
                                  {!!vendorCategory && (
                                    <Text style={styles.vendorCategoryText} numberOfLines={1}>
                                      {vendorCategory}
                                    </Text>
                                  )}
                                </View>
                                <View style={styles.inactiveHistoryChip}>
                                  <Text style={styles.inactiveHistoryChipText}>{historyLabel}</Text>
                                </View>
                              </View>
                              {['Request Expired', 'Payment Expired'].includes(historyLabel) && <Text style={styles.inactiveHistoryHint}>{historyLabel === 'Payment Expired'
                                ? 'The vendor accepted, but the required down payment was not confirmed before the deadline. This booking is now closed.'
                                : 'The vendor did not accept before the service started. This request is now closed.'}</Text>}
                              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginVertical: 12 }}>
                                <TouchableOpacity style={styles.messageButton} onPress={() => handleMessage(vendor, true, timeZone)}>
                                  <Text style={styles.messageButtonText}>View chat history</Text>
                                </TouchableOpacity>
                                <TouchableOpacity style={styles.messageButton} onPress={() => router.push('/contactus')}>
                                  <Text style={styles.messageButtonText}>Contact Support</Text>
                                </TouchableOpacity>
                              </View>
                              <BookingActivity booking={vendor} timeZone={timeZone} cancellationDetailsVisible hideTimeZone />
                              <BookingCancellationDetails timeZone={timeZone} booking={vendor} refundState={{ record: refunds[String(vendor._id)], loading: refundLoading, error: refundError }} />
                              {!!vendor.vendorScheduleProposal && !vendorGroups.has(getBookingVendorId(vendor)) && (
                                <VendorScheduleProposal
                                  anchorId={vendor._id}
                                  proposal={vendor.vendorScheduleProposal}
                                  timeZone={timeZone}
                                  onUpdated={fetchData}
                                  canRespond
                                />
                              )}
                              <CancellationReplacementActions event={event} booking={vendor} onUpdated={fetchData} />
                            </View>
                          );
                        })}
                      </View>
                    )}

                    </>}
                  </View>
                </FadeInUp>
              );
            })}
          </>
        )}
      </ScrollView>

      {cancellingBooking && <ClientCancellationReview
        key={cancellingBooking.id}
        vendorOrderId={cancellingBooking.id}
        vendorName={cancellingBooking.name}
        onClose={() => setCancellingBooking(null)}
        onCancelled={fetchData}
      />}
      <BottomNavigationFinal />
    </View>
  );
};

export default MyEventsScreen;

const styles = StyleSheet.create({
  eventTabs: { flexDirection: 'row', gap: 8, marginHorizontal: 16, marginBottom: 12 },
  eventTab: { flex: 1, alignItems: 'center', paddingVertical: 10, paddingHorizontal: 4, borderRadius: 12, backgroundColor: '#FFFFFF' },
  eventTabText: { textAlign: 'center', flexShrink: 1 },
  eventTabSelected: { backgroundColor: COLORS.primary },
  eventTabSelectedText: { color: '#FFFFFF' },
  countdown: { color: COLORS.danger, fontWeight: '700', marginTop: 4 },
  eventPaymentStrip: { marginTop: 10, backgroundColor: COLORS.primarySoft, borderRadius: 12, padding: 10, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  vendorSheetBackdrop: { flex: 1, backgroundColor: '#0006', justifyContent: 'flex-end' },
  vendorSheet: { maxHeight: '75%', backgroundColor: '#FFF', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, paddingBottom: 30 },
  vendorGroup: { marginTop: 10, padding: 10, backgroundColor: '#FFFFFF', borderRadius: 14, borderWidth: 1, borderColor: COLORS.border },
  vendorGroupName: { color: COLORS.primary, fontSize: 16, fontWeight: '800' },
  vendorGroupControl: { minHeight: 44, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 6 },

  rescheduleButton: { marginTop: 16, backgroundColor: COLORS.primary, minHeight: 46, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  rescheduleButtonText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 },
  rescheduleStatusCard: { marginTop: 14, padding: 16, backgroundColor: '#FFF9FC', borderRadius: 20, borderWidth: 1, borderColor: '#E9D2E1', shadowColor: COLORS.primary, shadowOpacity: 0.08, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  rescheduleHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
  rescheduleHeaderIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center' },
  rescheduleStatusTitle: { color: COLORS.primaryDark, fontWeight: '800', fontSize: 15 },
  rescheduleStatusSubtitle: { color: COLORS.muted, fontSize: 11, marginTop: 2 },
  rescheduleSummary: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: COLORS.border },
  rescheduleSummaryItem: { flex: 1 },
  rescheduleSummaryLabel: { color: COLORS.muted, fontSize: 10.5, fontWeight: '700', marginBottom: 3 },
  rescheduleSummaryValue: { color: COLORS.text, fontSize: 11.5, fontWeight: '800', lineHeight: 17 },
  rescheduleMetaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 10 },
  rescheduleMetaPill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 6, paddingHorizontal: 9, borderRadius: 12, backgroundColor: COLORS.primarySoft },
  rescheduleMetaText: { color: COLORS.primary, fontSize: 10.5, fontWeight: '700' },
  rescheduleReasonBox: { marginTop: 10, padding: 11, borderRadius: 12, backgroundColor: '#FFFFFF', borderLeftWidth: 3, borderLeftColor: COLORS.primary },
  rescheduleReasonLabel: { color: COLORS.primary, fontSize: 10.5, fontWeight: '800', textTransform: 'uppercase' },
  rescheduleReasonText: { color: COLORS.text, fontSize: 12, lineHeight: 18, marginTop: 3 },
  rescheduleDecisionSummary: { flexDirection: 'row', gap: 10, marginTop: 12, marginBottom: 2 },
  rescheduleWaitingText: { color: '#8A6500', fontSize: 10.5, fontWeight: '800' },
  rescheduleAcceptedText: { color: COLORS.success, fontSize: 10.5, fontWeight: '800' },
  rescheduleRejectedText: { color: COLORS.danger, fontSize: 10.5, fontWeight: '800' },
  rescheduleStatusRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: '#F1E1EA' },
  rescheduleVendorAvatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: COLORS.primarySoft, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  rescheduleVendorAvatarText: { color: COLORS.primary, fontWeight: '800', fontSize: 13 },
  rescheduleVendorContent: { flex: 1, minWidth: 0 },
  rescheduleVendorTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rescheduleVendorName: { flex: 1, color: COLORS.text, fontWeight: '800', fontSize: 12.5 },
  rescheduleRequestedTime: { color: COLORS.muted, fontSize: 10.5, marginTop: 5 },
  rescheduleResponseMeta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5, marginTop: 7, paddingVertical: 6, paddingHorizontal: 8, borderRadius: 10, backgroundColor: '#FBF4F8', alignSelf: 'flex-start' },
  rescheduleResponseIcon: { width: 17, height: 17, borderRadius: 9, backgroundColor: '#F1DCE9', alignItems: 'center', justifyContent: 'center' },
  rescheduleResponseDot: { width: 3, height: 3, borderRadius: 2, backgroundColor: '#C9A8BC' },
  rescheduleResponseLabel: { color: COLORS.muted, fontSize: 9.5, fontWeight: '700' },
  rescheduleResponseDate: { color: COLORS.text, fontSize: 9.5, fontWeight: '700' },
  rescheduleChip: { maxWidth: 132, backgroundColor: '#FFF3CD', borderRadius: 20, paddingHorizontal: 10, paddingVertical: 6, flexShrink: 0 },
  rescheduleChipAccepted: { backgroundColor: '#E6F7EA' },
  rescheduleChipRejected: { backgroundColor: '#FDEAEC' },
  rescheduleChipExpired: { backgroundColor: '#F1F1F1' },
  rescheduleChipText: { color: '#8A6500', fontSize: 10, fontWeight: '800', textAlign: 'center' },
  rescheduleHelpBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 10, padding: 9, borderRadius: 10, backgroundColor: '#FDEAEC' },
  rescheduleHelp: { flex: 1, color: COLORS.danger, fontSize: 11, lineHeight: 16 },
  rescheduleActions: { marginTop: 12, padding: 12, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: COLORS.border },
  rescheduleActionTitle: { color: COLORS.primaryDark, fontSize: 13, fontWeight: '800' },
  rescheduleActionText: { color: COLORS.muted, fontSize: 11, lineHeight: 17, marginTop: 4, marginBottom: 10 },
  reschedulePrimaryAction: { minHeight: 42, borderRadius: 11, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  reschedulePrimaryActionText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  rescheduleSecondaryAction: { minHeight: 42, borderRadius: 11, borderWidth: 1, borderColor: COLORS.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, marginTop: 8 },
  rescheduleSecondaryActionText: { color: COLORS.primary, fontSize: 12, fontWeight: '800' },
  rescheduleTertiaryAction: { minHeight: 42, borderRadius: 11, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#FAFAFA', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, marginTop: 8 },
  rescheduleTertiaryActionText: { color: COLORS.primaryDark, fontSize: 12, fontWeight: '800' },
  findReplacementButton: { marginTop: 8, minHeight: 38, borderRadius: 10, backgroundColor: COLORS.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 10 },
  findReplacementButtonText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '800' },
  container: {
    flex: 1,
  },

  // ── Top bar
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 50,
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: COLORS.bg,
  },
  headerIconButtonSpacer: { width: 40 },
  headerIconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 3,
    shadowColor: COLORS.primary,
    shadowOpacity: 0.12,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  title: {
    fontSize: 21,
    fontWeight: '800',
    color: COLORS.primaryDark,
    textAlign: 'center',
    letterSpacing: 0.2,
  },

  // ── Hero summary
  hero: {
    marginHorizontal: 16,
    marginTop: 4,
    marginBottom: 18,
    padding: 20,
    borderRadius: 24,
    backgroundColor: COLORS.primary,
    elevation: 6,
    shadowColor: COLORS.primary,
    shadowOpacity: 0.3,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
  },
  heroClip: {
    ...StyleSheet.absoluteFill,
    borderRadius: 24,
    overflow: 'hidden',
  },
  heroCircleA: {
    position: 'absolute',
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: 'rgba(255,255,255,0.08)',
    top: -50,
    right: -30,
  },
  heroCircleB: {
    position: 'absolute',
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: 'rgba(255,255,255,0.06)',
    bottom: -30,
    left: 40,
  },
  heroGreeting: {
    fontSize: 14,
    fontWeight: '600',
    color: '#F1DDEB',
    marginBottom: 16,
  },
  heroStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  heroStat: {
    flex: 1,
    alignItems: 'flex-start',
  },
  heroStatValue: {
    fontSize: 28,
    fontWeight: '800',
    color: '#fff',
  },
  heroStatLabel: {
    fontSize: 12,
    color: '#F1DDEB',
    marginTop: 2,
    fontWeight: '600',
  },
  heroStatDivider: {
    width: 1,
    height: 36,
    backgroundColor: 'rgba(255,255,255,0.22)',
    marginHorizontal: 14,
  },

  // ── States
  tabEmptyCard: {
    marginHorizontal: 16,
    marginTop: 4,
    paddingVertical: 28,
    paddingHorizontal: 16,
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#EBDCE7',
  },
  tabEmptyIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F4E7F1',
  },
  tabEmptyTitle: {
    marginTop: 12,
    textAlign: 'center',
  },
  centerState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 90,
    paddingHorizontal: 40,
  },
  stateIconWrap: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
    shadowColor: COLORS.primary,
    shadowOpacity: 0.1,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#4A2140',
    marginTop: 18,
  },
  centerStateText: {
    fontSize: 13,
    color: COLORS.muted,
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 19,
  },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 18,
    backgroundColor: COLORS.primary,
    paddingVertical: 11,
    paddingHorizontal: 24,
    borderRadius: 24,
  },
  retryButtonText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },

  // ── Event card
  card: {
    backgroundColor: '#fff',
    borderRadius: 24,
    padding: 16,
    marginBottom: 20,
    marginHorizontal: 16,
    elevation: 4,
    shadowColor: COLORS.primary,
    shadowOpacity: 0.1,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  expandHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dateBadge: {
    width: 56,
    height: 62,
    borderRadius: 16,
    backgroundColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateBadgeDay: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.primary,
    lineHeight: 26,
  },
  dateBadgeMonth: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
    opacity: 0.8,
  },
  eventName: {
    fontSize: 18,
    fontWeight: '800',
    color: '#222',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    gap: 4,
  },
  info: {
    fontSize: 12.5,
    color: '#777',
    marginLeft: 2,
  },
  metaChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 3,
    paddingHorizontal: 9,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceTint,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  metaChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.primary,
  },
  chevronCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.surfaceTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  eventOptionsButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.primarySoft,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 10,
  },

  // ── Event details
  detailsPanel: {
    marginTop: 16,
    padding: 14,
    borderRadius: 18,
    backgroundColor: COLORS.surfaceTint,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  detailsSectionTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.primary,
    marginBottom: 12,
  },
  tileGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  infoTile: {
    flexBasis: '48%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 14,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  infoTileIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoTileLabel: {
    fontSize: 10.5,
    color: COLORS.muted,
    fontWeight: '600',
  },
  infoTileValue: {
    fontSize: 12.5,
    color: COLORS.text,
    fontWeight: '700',
    marginTop: 1,
  },

  // Timeline
  timeline: {
    marginTop: 14,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  timelineItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    minHeight: 40,
  },
  timelineDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: COLORS.primary,
    marginTop: 3,
  },
  timelineDotEnd: {
    backgroundColor: '#fff',
    borderWidth: 3,
    borderColor: COLORS.primary,
  },
  timelineLine: {
    position: 'absolute',
    left: 5,
    top: 17,
    bottom: -4,
    width: 2,
    backgroundColor: COLORS.primarySoft,
  },
  timelineContent: {
    marginLeft: 14,
    flex: 1,
  },
  timelineValue: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.text,
    marginTop: 1,
  },
  durationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    marginTop: 6,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: COLORS.primarySoft,
  },
  durationPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.primary,
  },

  detailBlock: {
    marginTop: 12,
    padding: 10,
    borderRadius: 12,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  detailBlockHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  detailLabel: {
    fontSize: 12,
    color: COLORS.muted,
    fontWeight: '600',
    flexShrink: 0,
  },
  detailValue: {
    flex: 1,
    fontSize: 12,
    color: COLORS.text,
    fontWeight: '700',
    textAlign: 'right',
  },
  detailValueLeft: {
    marginTop: 4,
    fontSize: 12.5,
    color: COLORS.text,
    fontWeight: '700',
    lineHeight: 18,
  },

  divider: {
    height: 1,
    backgroundColor: '#F0E4EE',
    marginVertical: 14,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#4A2140',
  },
  countBubble: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    backgroundColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBubbleText: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.primary,
  },

  // ── Vendor card
  vendorCard: {
    backgroundColor: COLORS.vendorSurface,
    borderRadius: 18,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#F3E3EC',
  },
  vendorHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  vendorAvatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: COLORS.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  vendorAvatarText: {
    color: '#fff',
    fontSize: 17,
    fontWeight: '800',
  },
  vendorText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#333',
  },
  vendorCategoryText: {
    color: COLORS.primary,
    fontSize: 11,
    fontWeight: '600',
    marginTop: 3,
  },
  packageText: {
    fontSize: 12,
    color: '#888',
    marginTop: 2,
  },
  priceText: {
    marginTop: 10,
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.primary,
  },
  vendorDetailsPanel: {
    marginTop: 12,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EFDCE9',
  },

  promotionSnapshot: {
    marginTop: 10,
    padding: 10,
    borderRadius: 12,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#EEDDE8',
  },
  amountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 3,
  },
  amountDivider: {
    height: 1,
    backgroundColor: '#F0E4EE',
    marginVertical: 6,
  },
  amountLabel: {
    fontSize: 12,
    color: '#777',
  },
  amountValueStrike: {
    fontSize: 12,
    color: '#999',
    textDecorationLine: 'line-through',
  },
  promoTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: 10,
    backgroundColor: '#E6F7EA',
  },
  discountLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.success,
  },
  discountValue: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.success,
  },
  finalAmountLabel: {
    fontSize: 13,
    fontWeight: '800',
    color: '#333',
  },
  finalAmountValue: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.success,
  },

  vendorFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingVertical: 5,
    paddingHorizontal: 11,
    borderRadius: 20,
    gap: 4,
  },
  statusPillText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  messageButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.primary,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 20,
    gap: 6,
    elevation: 2,
    shadowColor: COLORS.primary,
    shadowOpacity: 0.25,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
  messageButtonText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },

  // ── Payment panel
  paymentBox: {
    marginTop: 12,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EEDDE8',
  },
  paymentHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  paymentTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  paymentTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.primaryDark,
  },
  paymentChip: {
    paddingVertical: 3,
    paddingHorizontal: 9,
    borderRadius: 10,
  },
  paymentStatusText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.primarySoft,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 4,
    backgroundColor: COLORS.primary,
  },
  paymentFigures: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  paymentFigure: {
    flex: 1,
  },
  downPaymentFigure: {
    flex: 1,
    alignItems: 'center',
  },
  paymentLabel: {
    fontSize: 10.5,
    color: '#888',
    fontWeight: '600',
  },
  paymentValue: {
    fontSize: 12,
    fontWeight: '800',
    color: '#333',
    marginTop: 2,
  },
  deadlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 10,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: '#FFF8E7',
  },
  paymentDeadlineText: {
    fontSize: 10.5,
    color: '#B8860B',
    fontWeight: '600',
    flex: 1,
  },
  payNowButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    paddingVertical: 12,
    marginTop: 10,
    elevation: 3,
    shadowColor: COLORS.primary,
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  payNowButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  paidInfoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#E6F7EA',
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
  },
  paidInfoText: {
    flex: 1,
    fontSize: 11,
    color: '#278A4B',
    fontWeight: '700',
  },
  paymentFailedBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FDEAEC',
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
  },
  paymentFailedText: {
    flex: 1,
    fontSize: 11,
    color: '#DC3545',
    fontWeight: '700',
  },
  paymentExpiredBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFF3CD',
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
  },
  paymentExpiredText: {
    flex: 1,
    fontSize: 11,
    color: '#9A6B00',
    fontWeight: '700',
  },
  paymentPendingBox: {
    backgroundColor: '#FFF8E7',
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
    borderWidth: 1,
    borderColor: '#F7E6B5',
  },
  paymentPendingText: {
    fontSize: 11,
    color: '#9A6B00',
    fontWeight: '700',
    textAlign: 'center',
  },
  paymentPendingSubtext: {
    fontSize: 11,
    color: '#8A6D1F',
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 3,
  },
  receiptButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    borderRadius: 12,
    paddingVertical: 10,
    marginTop: 10,
  },
  receiptButtonText: {
    color: COLORS.primary,
    fontSize: 12,
    fontWeight: '800',
  },

  inactiveHistoryBox: {
    marginTop: 10,
    padding: 13,
    borderRadius: 16,
    backgroundColor: '#FFF9FC',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  inactiveHistoryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  inactiveHistoryTitle: {
    color: COLORS.primaryDark,
    fontSize: 12.5,
    fontWeight: '800',
  },
  inactiveHistoryHint: {
    color: COLORS.muted,
    fontSize: 10.5,
    marginTop: 3,
    marginBottom: 8,
  },
  inactiveHistoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    gap: 10,
  },
  inactiveHistoryVendor: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '700',
  },
  inactiveHistoryService: {
    color: COLORS.muted,
    fontSize: 10.5,
    marginTop: 2,
  },
  inactiveHistoryChip: {
    backgroundColor: '#FDEAEC',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  inactiveHistoryChipText: {
    color: COLORS.danger,
    fontSize: 10,
    fontWeight: '800',
  },

  // ── Total
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    padding: 14,
    borderRadius: 16,
    backgroundColor: COLORS.bg,
  },
  totalLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.primaryDark,
  },
  totalHint: {
    fontSize: 11,
    color: COLORS.muted,
    marginTop: 2,
  },
  totalPrice: {
    fontSize: 19,
    fontWeight: '800',
    color: COLORS.success,
  },
});