import { createElement, useCallback, useEffect, useMemo, useRef } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { WebView } from 'react-native-webview';
import { weventOnboardingDocument } from './weventOnboardingDocument';

const finishedMessage = 'wevent-onboarding-finished';

export default function WeventOnboarding({ initialStep }: { initialStep: 0 | 1 | 2 }) {
    const router = useRouter();
    const webFrame = useRef<HTMLIFrameElement>(null);
    const finished = useRef(false);
    const source = useMemo(() => ({
        html: weventOnboardingDocument.replace('__INITIAL_STEP__', String(initialStep)),
    }), [initialStep]);

    const finish = useCallback(() => {
        if (finished.current) return;
        finished.current = true;
        router.replace('/intro');
    }, [router]);

    useEffect(() => {
        if (Platform.OS !== 'web') return;
        const handleMessage = (event: MessageEvent) => {
            if (event.source === webFrame.current?.contentWindow && event.data === finishedMessage) {
                finish();
            }
        };
        window.addEventListener('message', handleMessage);
        return () => window.removeEventListener('message', handleMessage);
    }, [finish]);

    return (
        <SafeAreaView style={styles.screen}>
            {Platform.OS === 'web' ? createElement('iframe', {
                ref: webFrame,
                title: 'Wencia onboarding',
                srcDoc: source.html,
                sandbox: 'allow-scripts',
                style: { flex: 1, width: '100%', border: 0 },
            }) : (
                <WebView
                    source={source}
                    originWhitelist={['*']}
                    style={styles.screen}
                    bounces={false}
                    onMessage={({ nativeEvent }) => {
                        if (nativeEvent.data === finishedMessage) finish();
                    }}
                />
            )}
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: '#f8e9f1' },
});
