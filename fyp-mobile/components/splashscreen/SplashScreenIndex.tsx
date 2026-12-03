import { createElement, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { WebView } from 'react-native-webview';
import { restoreStartupSession } from '@/store';
import { weventSplashDocument } from './weventSplashDocument';

const routes = { onboarding: '/sandwich1', login: '/login', organizer: '/dashboard', vendor: '/vendordashboard' } as const;
const splashSource = { html: weventSplashDocument };

export default function SplashScreen() {
    const router = useRouter();
    const webFrame = useRef<HTMLIFrameElement>(null);
    const [attempt, setAttempt] = useState(0);
    const [showRetry, setShowRetry] = useState(false);
    const [animationFinished, setAnimationFinished] = useState(false);
    const [artworkFailed, setArtworkFailed] = useState(false);
    const [destination, setDestination] = useState<(typeof routes)[keyof typeof routes] | null>(null);

    useEffect(() => {
        let active = true;
        const controller = new AbortController();
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const deadline = new Promise<'retry'>(resolve => {
            timeout = setTimeout(() => {
                resolve('retry');
                controller.abort();
            }, 20_000);
        });
        const session = Promise.race([restoreStartupSession(controller.signal), deadline])
            .finally(() => clearTimeout(timeout));

        void session.then(result => {
            if (!active) return;
            if (result === 'retry' || result === 'cancelled') {
                setShowRetry(true);
                return;
            }
            setDestination(routes[result]);
        }).catch(() => {
            if (active) setShowRetry(true);
        });

        return () => {
            active = false;
            clearTimeout(timeout);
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
        if (destination && animationFinished) router.replace(destination);
    }, [animationFinished, destination, router]);

    return (
        <View style={styles.container}>
            {artworkFailed ? (
                <View style={styles.fallback}>
                    <Text style={styles.title}>Wevent</Text>
                    <Text style={styles.tagline}>Your event, your way.</Text>
                </View>
            ) : Platform.OS === 'web' ? (
                createElement('iframe', {
                    ref: webFrame,
                    title: 'Wevent splash screen',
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
                        setAnimationFinished(true);
                    }}
                />
            )}
            {showRetry && animationFinished && (
                <Pressable accessibilityRole="button" style={styles.retry} onPress={() => {
                    setShowRetry(false);
                    setAttempt(value => value + 1);
                }}>
                    <Text style={styles.retryText}>Could not verify session. Try again</Text>
                </Pressable>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#50083f' },
    artwork: { backgroundColor: '#50083f' },
    fallback: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    title: { color: '#fff', fontWeight: '800', fontSize: 44 },
    tagline: { color: '#ffdc72', marginTop: 10 },
    retry: { position: 'absolute', bottom: 48, alignSelf: 'center', padding: 14 },
    retryText: { color: '#fff', fontWeight: '700', textAlign: 'center' },
});
