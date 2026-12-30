import { createElement, useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Linking, Platform, Share, StyleSheet, Text, View } from 'react-native';
import { router, Stack, useFocusEffect } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import * as FileSystem from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import * as Clipboard from 'expo-clipboard';
import * as Sharing from 'expo-sharing';
import BottomNavigationFinal from '@/components/dashboard/BottomNavigationFinal';
import { API_BASE_URL } from '@/services/apiConfig';
import { getSecureData } from '@/store';
import { openPlannerGuestDialer } from '@/utils/plannerGuestCall';
import { isPlannerGuestShareLink, isPlannerMessageSource, isPlannerInvitationLink, isPlannerInvitationShareText, openPlannerWhatsApp, plannerWhatsAppUrls } from '@/utils/plannerShareLink';
import { createPlannerBrowserConnection } from '@/utils/plannerBrowserConnection';
import { handlePlannerHardwareBack } from '@/utils/plannerBack';

const plannerUrl = API_BASE_URL + '/public/planner-ui/index.html';
const plannerOrigin = new URL(plannerUrl).origin;

type PlannerMessage = {
    type?: string;
    requestId?: string;
    name?: string;
    mime?: string;
    data?: string;
    html?: string;
    text?: string;
    role?: string;
    eventName?: string;
    phone?: unknown;
    key?: unknown;
};

export type InvitationTarget = { plannerId: string; guestId: string; key: string };

export default function PlannerScreen({ invitationTarget }: { invitationTarget?: InvitationTarget } = {}) {
    const { bottom } = useSafeAreaInsets();
    const nativeFrame = useRef<WebView<object>>(null);
    const pageReady = useRef(false);
    const webFrame = useRef<HTMLIFrameElement>(null);
    const [token, setToken] = useState<string | null>();
    const [failed, setFailed] = useState(false);
    const [reload, setReload] = useState(0);

    useFocusEffect(useCallback(() => {
        let active = true;
        void getSecureData('token').then(value => {
            if (active) setToken(value ?? null);
        }).catch(() => { if (active) setToken(null); });
        return () => { active = false; };
    }, []));

    const handleMessage = useCallback(async (message: PlannerMessage): Promise<void | 'cancelled' | 'invalid'> => {
        switch (message.type) {
            case 'ready':
                if (!token) return;
                if (Platform.OS === 'web') {
                    webFrame.current?.contentWindow?.postMessage({ wenciaPlannerSession: token }, plannerOrigin);
                } else {
                    pageReady.current = true;
                    nativeFrame.current?.injectJavaScript(
                        'window.plannerPlatform=' + JSON.stringify(Platform.OS) + '; window.startWenciaPlanner?.(' + JSON.stringify(token) + ',' + JSON.stringify(invitationTarget ?? null) + '); true;',
                    );
                }
                return;
            case 'planner-exit':
                if (token && Platform.OS !== 'web') {
                    if (router.canGoBack()) router.back();
                    else router.replace('/dashboard');
                }
                return;
            case 'vendors':
                router.push({ pathname: '/vendorcategories', params: typeof message.eventName === 'string'
                    ? { plannerEvent: message.eventName.slice(0, 120) } : {} });
                return;
            case 'call-guest':
                if (token && Platform.OS !== 'web') {
                    try { await openPlannerGuestDialer(message.phone, url => Linking.openURL(url)); }
                    catch { Alert.alert('Call guest', 'Could not open the phone dialer on this device.'); }
                }
                return;
            case 'connect-browser': {
                if (!token || Platform.OS === 'web') return 'invalid';
                // Initialize from the current authenticated app session; never open a URL supplied by the page.
                const latestToken = await getSecureData('token');
                if (!latestToken || latestToken !== token) return 'invalid';
                const connection = await createPlannerBrowserConnection(plannerOrigin, latestToken, message.key);
                const consent = await new Promise<boolean>(resolve => Alert.alert(
                    'Connect your browser',
                    'Your one-time code: ' + connection.pin + '\nEnter this code in your browser within 5 minutes. Do not share it.',
                    [{ text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
                        { text: 'Open browser', onPress: () => resolve(true) }],
                    { cancelable: true, onDismiss: () => resolve(false) },
                ));
                if (!consent) return 'cancelled';
                await Linking.openURL(connection.url);
                return;
            }
            case 'whatsapp':
                if (typeof message.text !== 'string' || message.text.length >= 3000 ||
                    (message.requestId && (!token || !isPlannerInvitationShareText(message.text, plannerOrigin)))) {
                    if (message.requestId) return 'invalid';
                    throw new Error('Invalid invitation sharing request.');
                }
                if (Platform.OS === 'web') await Linking.openURL(plannerWhatsAppUrls(message.text, message.phone)[1]);
                else await openPlannerWhatsApp(message.text, url => Linking.openURL(url), message.phone);
                return;
            case 'share':
                if (typeof message.text !== 'string' || message.text.length >= 3000 || Platform.OS === 'web' ||
                    (message.requestId && (!token || !isPlannerInvitationShareText(message.text, plannerOrigin)))) {
                    if (message.requestId) return 'invalid';
                    throw new Error('Invalid invitation sharing request.');
                }
                const result = await Share.share({ message: message.text });
                return result.action === Share.dismissedAction ? 'cancelled' : undefined;
            case 'copy-invitation':
                if (!token || Platform.OS === 'web' || !isPlannerInvitationLink(message.text, plannerOrigin)) return 'invalid';
                if (!await Clipboard.setStringAsync(message.text)) throw new Error('Could not copy invitation link.');
                return;
            case 'copy-link':
                if (Platform.OS !== 'web' && isPlannerGuestShareLink(message.text, plannerOrigin, message.role)) {
                    const copied = await Clipboard.setStringAsync(message.text).catch(() => false);
                    nativeFrame.current?.injectJavaScript(
                        'window.plannerCopyResult?.(' + JSON.stringify(message.role) + ',' + JSON.stringify(copied) + '); true;',
                    );
                }
                return;
            case 'pdf':
                if (Platform.OS !== 'web' && typeof message.html === 'string' && message.html.length < 2_000_000) {
                    const { uri } = await Print.printToFileAsync({ html: message.html });
                    try {
                        if (await Sharing.isAvailableAsync()) {
                            await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
                        } else {
                            await Print.printAsync({ uri });
                        }
                    }
                    finally { await FileSystem.deleteAsync(uri, { idempotent: true }); }
                }
                return;
            case 'file':
                if (
                    Platform.OS === 'web' || !FileSystem.cacheDirectory ||
                    typeof message.name !== 'string' || !/^[a-z-]+\.(xlsx|png|zip|jpg|pdf)$/.test(message.name) ||
                    typeof message.data !== 'string' || message.data.length > 20_000_000 ||
                    (message.name.endsWith('.jpg') && message.mime !== 'image/jpeg') ||
                    (message.name.endsWith('.pdf') && message.mime !== 'application/pdf')
                ) throw new Error('Invalid export request.');
                if (!await Sharing.isAvailableAsync()) throw new Error('Sharing is not available.');
                const uri = FileSystem.cacheDirectory + Date.now() + '-' + message.name;
                try {
                    await FileSystem.writeAsStringAsync(uri, message.data, { encoding: FileSystem.EncodingType.Base64 });
                    await Sharing.shareAsync(uri, { mimeType: message.mime });
                } finally {
                    await FileSystem.deleteAsync(uri, { idempotent: true });
                }
        }
    }, [token, invitationTarget]);

    const dispatch = useCallback((message: PlannerMessage) => {
        if (!message || typeof message.type !== 'string') return;
        const requestId = typeof message.requestId === 'string' && /^[a-f0-9]{32}$/.test(message.requestId) &&
            ['whatsapp', 'share', 'copy-invitation', 'file', 'connect-browser'].includes(message.type) ? message.requestId : null;
        const reply = (result: 'ok' | 'failed' | 'cancelled' | 'invalid') => {
            if (requestId && Platform.OS !== 'web') nativeFrame.current?.injectJavaScript(
                'window.plannerInviteShareResult?.(' + JSON.stringify(requestId) + ',' + JSON.stringify(result) + '); true;',
            );
        };
        void handleMessage(message).then(result => reply(result || 'ok')).catch(() => {
            if (requestId) reply('failed');
            else Alert.alert('Planner', 'Could not open the share or export. Please try again.');
        });
    }, [handleMessage]);

    useEffect(() => {
        if (Platform.OS !== 'web') return;
        const receive = (event: MessageEvent) => {
            if (event.source === webFrame.current?.contentWindow && event.origin === plannerOrigin) {
                dispatch(event.data?.wenciaPlanner);
            }
        };
        window.addEventListener('message', receive);
        return () => window.removeEventListener('message', receive);
    }, [dispatch]);

    useFocusEffect(useCallback(() => {
        if (Platform.OS !== 'android') return;
        const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
            const frame = nativeFrame.current;
            return handlePlannerHardwareBack(Boolean(token && !failed && pageReady.current && frame),
                frame ? script => frame.injectJavaScript(script) : undefined);
        });
        return () => subscription.remove();
    }, [token, failed]));

    const source = token ? { uri: plannerUrl } : null;
    return (
        <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
            {/* The WebView handles internal edge swipes; do not pop the entire Planner route. */}
            <Stack.Screen options={{ gestureEnabled: !source || failed }} />
            <View style={[styles.content, { marginBottom: 82 + bottom }]}>
                {token === undefined ? <ActivityIndicator color="#780c60" style={styles.center} />
                    : !source || failed ? (
                        <View style={styles.center}>
                            <Text style={styles.message}>{failed ? 'Could not load Event Planner.' : 'Sign in to open Event Planner.'}</Text>
                            <Text accessibilityRole="button" style={styles.link} onPress={() => {
                                if (!source) router.push('/login');
                                else { setFailed(false); setReload(value => value + 1); }
                            }}>{failed ? 'Try again' : 'Sign in'}</Text>
                        </View>
                    ) : Platform.OS === 'web' ? createElement('iframe', {
                        ref: webFrame, title: 'Event Planner', src: plannerUrl, allow: 'clipboard-write',
                        style: { flex: 1, width: '100%', border: 0 },
                    }) : (
                        <WebView<object>
                            key={reload}
                            ref={nativeFrame}
                            source={source}
                            setBuiltInZoomControls={false}
                            setDisplayZoomControls={false}
                            originWhitelist={[plannerOrigin]}
                            onShouldStartLoadWithRequest={request => request.url === plannerUrl}
                            onLoadStart={() => { pageReady.current = false; }}
                            onLoadEnd={event => {
                                if (event.nativeEvent.url === plannerUrl) dispatch({ type: 'ready' });
                            }}
                            onMessage={event => {
                                if (!isPlannerMessageSource(event.nativeEvent.url, plannerUrl, plannerOrigin, Platform.OS === 'android', pageReady.current)) return;
                                try { dispatch(JSON.parse(event.nativeEvent.data)); } catch { /* Ignore unrelated messages. */ }
                            }}
                            onError={() => setFailed(true)}
                            onHttpError={event => { if (event.nativeEvent.url === plannerUrl) setFailed(true); }}
                            style={styles.content}
                        />
                    )}
            </View>
            <BottomNavigationFinal />
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: '#fff7fb' },
    content: { flex: 1, backgroundColor: '#fff7fb' },
    center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 18 },
    message: { color: '#321528', textAlign: 'center' },
    link: { padding: 12, color: '#780c60', fontWeight: '700' },
});
