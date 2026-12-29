import { createElement, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { WebView } from 'react-native-webview';
import { restoreStartupSession, STARTUP_SESSION_DEADLINE_MS, STARTUP_SLOW_HINT_MS, type StartupFailure } from '@/store';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { weventSplashDocument } from './weventSplashDocument';

const routes = { onboarding: '/sandwich1', login: '/login', organizer: '/dashboard', vendor: '/vendordashboard' } as const;
const splashSource = { html: weventSplashDocument };
const failureMessages: Record<StartupFailure | 'cancelled', string> = {
    offline: 'No internet connection. Reconnect and try again.',
    unreachable: 'Can’t reach WEncia. Check your connection or try again.',
    timeout: 'The server is taking too long to respond. Try again.',
    server: 'WEncia’s server is temporarily unavailable. Try again.',
    service: 'Could not verify your session. Try again shortly.',
    storage: 'Could not read your saved session. Try again.',
    cancelled: 'Session verification was interrupted. Try again.',
};

export default function SplashScreen() {
    const router = useRouter();
    const { bottom } = useSafeAreaInsets();
    const opacity = useRef(new Animated.Value(1)).current;
    const webFrame = useRef<HTMLIFrameElement>(null);
    const [attempt, setAttempt] = useState(0);
    const [failure, setFailure] = useState<StartupFailure | 'cancelled' | null>(null);
    const [waitingTooLong, setWaitingTooLong] = useState(false);
    const [animationFinished, setAnimationFinished] = useState(false);
    const [artworkFailed, setArtworkFailed] = useState(false);
    const [destination, setDestination] = useState<(typeof routes)[keyof typeof routes] | null>(null);

    useEffect(() => {
        let active = true;
        const controller = new AbortController();
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const slowHint = setTimeout(() => { if (active) setWaitingTooLong(true); }, STARTUP_SLOW_HINT_MS);
        const deadline = new Promise<'timeout'>(resolve => {
            timeout = setTimeout(() => {
                resolve('timeout');
                controller.abort();
            }, STARTUP_SESSION_DEADLINE_MS);
        });
        const session = Promise.race([restoreStartupSession(controller.signal), deadline])
            .finally(() => { clearTimeout(timeout); clearTimeout(slowHint); });

        void session.then(result => {
            if (!active) return;
            if (result === 'onboarding' || result === 'login' || result === 'organizer' || result === 'vendor') {
                setDestination(routes[result]);
            } else {
                setFailure(result);
            }
        }).catch(() => {
            if (active) setFailure('storage');
        });

        return () => {
            active = false;
            clearTimeout(timeout);
            clearTimeout(slowHint);
            controller.abort();
        };
    }, [attempt]);

    useEffect(() => {
        // Keep startup usable if the local rendering surface fails to report completion.
        const timeout = setTimeout(() => setAnimationFinished(true), 5000);
        const finishWebAnimation = (event: MessageEvent) => {
            if (event.source === webFrame.current?.contentWindow && event.data === 'wevent-splash-finished') {
                setAnimationFinished(true);
            }
        };
        if (Platform.OS === 'web') window.addEventListener('message', finishWebAnimation);
        return () => {
            clearTimeout(timeout);
            if (Platform.OS === 'web') window.removeEventListener('message', finishWebAnimation);
        };
    }, []);

    useEffect(() => {
        if (!destination || !animationFinished) return;

        const transition = Animated.timing(opacity, {
            toValue: 0,
            duration: 220,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: Platform.OS !== 'web',
        });
        transition.start(({ finished }) => {
            if (finished) router.replace(destination);
        });
        return () => transition.stop();
    }, [animationFinished, destination, opacity, router]);

    return (
        <View style={styles.container}>
            <Animated.View style={[styles.container, { opacity }]}>
                {artworkFailed ? (
                    <View style={styles.fallback}>
                        <Text style={styles.title}>WEncia</Text>
                        <Text style={styles.tagline}>We plan. You celebrate.</Text>
                    </View>
                ) : Platform.OS === 'web' ? (
                    createElement('iframe', {
                        ref: webFrame,
                        title: 'WEncia splash screen',
                        srcDoc: weventSplashDocument,
                        sandbox: 'allow-scripts',
                        style: { width: '100%', height: '100%', border: 0, position: 'absolute' },
                    })
                ) : (
                    <WebView
                        source={splashSource}
                        originWhitelist={['*']}
                        style={styles.artwork}
                        scrollEnabled={false}
                        bounces={false}
                        onMessage={({ nativeEvent }) => {
                            if (nativeEvent.data === 'wevent-splash-finished') setAnimationFinished(true);
                        }}
                        onError={() => {
                            setArtworkFailed(true);
                        }}
                    />
                )}
                {animationFinished && !destination && (
                    <View style={[styles.sessionStatus, { bottom: Math.max(24, bottom + 16) }]}>
                        {failure ? (
                            <>
                                <Text style={styles.sessionText} accessibilityLiveRegion="polite">
                                    {failureMessages[failure]}
                                </Text>
                                <Pressable accessibilityRole="button" style={styles.retry} onPress={() => {
                                    setFailure(null);
                                    setWaitingTooLong(false);
                                    setAttempt(value => value + 1);
                                }}>
                                    <Text style={styles.retryText}>Try again</Text>
                                </Pressable>
                            </>
                        ) : (
                            <>
                                <ActivityIndicator color="#fff" size="small" />
                                <Text style={styles.sessionText} accessibilityLiveRegion="polite">{waitingTooLong ? 'Still connecting to WEncia…' : 'Connecting to WEncia…'}</Text>
                            </>
                        )}
                    </View>
                )}
            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#50083f' },
    artwork: { backgroundColor: '#50083f' },
    fallback: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    title: { color: '#fff', fontWeight: '800', fontSize: 44 },
    tagline: { color: '#ffdc72', marginTop: 10 },
    sessionStatus: { position: 'absolute', left: 20, right: 20, alignItems: 'center', gap: 8 },
    sessionText: { color: '#fff', fontSize: 14, textAlign: 'center' },
    retry: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 18 },
    retryText: { color: '#fff', fontWeight: '700', textAlign: 'center' },
});
